// The 3D view's camera: an orbit camera about a target point, its matrices, a point to the screen and the ray under the
// cursor, orbit, pan, zoom about the cursor, fit, the named views (Top, the four sides, the four isometrics), a parallel
// or a perspective picture, and the vertical scale (1, 2, 5 or 10 times, applied in the view only: the numbers she reads
// stay true). Pure maths, no DOM, so tests/page/camera3.test.mjs checks it. Worked in doubles; the drawers get matrices
// relative to the scene's local origin, so state plane numbers near 6.6 million never reach a 32-bit float.
//
//   const cam = createCamera3();  cam.resize(w, h);  cam.fit(scene.bounds);  cam.orbit(dx, dy);  cam.pan(dx, dy)
//   cam.zoomAt(sx, sy, factor, point?)  cam.view('sw')  cam.setVScale(5)  cam.setParallel(true)  cam.named() -> 'sw'
//   cam.project(p) -> {x, y, depth, ok}
//   cam.ray(sx, sy) -> {origin, dir}  cam.matrices(origin) -> {mv, proj, near, far}  cam.save() / cam.restore(v)
//
// Angles: yaw is the compass bearing the camera faces (degrees clockwise from north), pitch how far it looks down
// (0 level, 90 straight down). The view space is the world with every level stretched about zRef by vscale.
// dist is what is on the screen in both pictures: the target is drawn at the size it has from dist feet away. In a
// parallel picture everything else is too, and the eye itself stands farther back (reach), behind the whole drawing.
// Every change is checked: a step that would leave a number that is not finite is undone, so the camera cannot get lost.

// Front is seen from the south, Left from the west, and SW Isometric from the south-west, looking down at the corner of
// a cube, as in the CAD original. There is no view from below: the ground hides everything there.
const ISO = 35.264;
export const VIEWS = {
  top: { label: 'Top', yaw: 0, pitch: 90 },
  left: { label: 'Left', yaw: 90, pitch: 0 },
  right: { label: 'Right', yaw: 270, pitch: 0 },
  front: { label: 'Front', yaw: 0, pitch: 0 },
  back: { label: 'Back', yaw: 180, pitch: 0 },
  sw: { label: 'SW Isometric', yaw: 45, pitch: ISO },
  se: { label: 'SE Isometric', yaw: 315, pitch: ISO },
  ne: { label: 'NE Isometric', yaw: 225, pitch: ISO },
  nw: { label: 'NW Isometric', yaw: 135, pitch: ISO },
};
export const VSCALES = [1, 2, 5, 10];
export const MIN_PITCH = 0, MAX_PITCH = 90;
export const MIN_DIST = 0.5, MAX_DIST = 2e6;   // ft from the eye to the target
export const MIN_FOV = 10, MAX_FOV = 90;       // degrees, top to bottom of the screen
export const ORBIT_RATE = 0.3;                 // degrees per pixel of drag
const MAX_PX = 32768;                          // the largest screen side taken

const RAD = Math.PI / 180;
const fin = Number.isFinite;

export function createCamera3({ target = { x: 0, y: 0, z: 0 }, yaw = VIEWS.sw.yaw, pitch = VIEWS.sw.pitch, dist = 500, fov = 45,
  w = 800, h = 600, vscale = 1, parallel = false } = {}) {
  const cam = {
    target: { x: num(target.x, 0), y: num(target.y, 0), z: num(target.z, 0) },
    yaw: wrap(num(yaw, 0)), pitch: clamp(num(pitch, 35), MIN_PITCH, MAX_PITCH),
    dist: clamp(num(dist, 500), MIN_DIST, MAX_DIST), fov: clamp(num(fov, 45), MIN_FOV, MAX_FOV),
    w: clamp(Math.round(num(w, 800)), 1, MAX_PX), h: clamp(Math.round(num(h, 600)), 1, MAX_PX),
    vscale: VSCALES.includes(vscale) ? vscale : 1,
    parallel: !!parallel,
    zRef: 0,          // the level the vertical scale stretches about (fit sets it to the middle of the drawing)
    radius: 500,      // half the drawing's size in ft (fit sets it); sets the far plane and how far she can wander
    home: null,       // the drawing's box from the last fit: the target is kept near it
    version: 0,

    resize(nw, nh) {
      nw = clamp(Math.round(num(nw, cam.w)), 1, MAX_PX); nh = clamp(Math.round(num(nh, cam.h)), 1, MAX_PX);
      if (nw === cam.w && nh === cam.h) return false;
      cam.w = nw; cam.h = nh;
      return bump();
    },

    /** The camera's axes in view space: d toward the eye, r to the right, u up the screen, f forward. */
    basis() {
      const cy = Math.cos(cam.yaw * RAD), sy = Math.sin(cam.yaw * RAD);
      const cp = Math.cos(cam.pitch * RAD), sp = Math.sin(cam.pitch * RAD);
      const d = { x: -sy * cp, y: -cy * cp, z: sp };
      const r = { x: cy, y: -sy, z: 0 };
      const u = cross(d, r);
      return { d, r, u, f: { x: -d.x, y: -d.y, z: -d.z } };
    },
    /** A true world point in view space (its level stretched by the vertical scale). */
    toView(p) { return { x: p.x, y: p.y, z: cam.zRef + (zOf(p) - cam.zRef) * cam.vscale }; },
    fromView(p) { return { x: p.x, y: p.y, z: cam.zRef + (p.z - cam.zRef) / cam.vscale }; },
    /** The eye in view space. */
    eyeView() {
      const t = cam.toView(cam.target), { d } = cam.basis(), e = cam.eyeDist();
      return { x: t.x + d.x * e, y: t.y + d.y * e, z: t.z + d.z * e };
    },
    /** How far behind the target the eye of a parallel picture stands: past everything drawn, wherever she has panned. */
    reach() { return 1000 + 8 * cam.radius * Math.max(1, cam.vscale); },
    /** Feet (view space) from the eye to the target. */
    eyeDist() { return cam.parallel ? cam.dist + cam.reach() : cam.dist; },
    /** The eye in true world feet. */
    eye() { return cam.fromView(cam.eyeView()); },
    near() { return cam.parallel ? 0.01 : clamp(cam.dist * 0.01, 0.01, 50); },
    far() { if (cam.parallel) return cam.dist + 2 * cam.reach(); const re = cam.radius * Math.max(1, cam.vscale); return Math.max(cam.dist * 4, cam.dist + 4 * re, cam.near() * 100); },
    /** Pixels per foot of the vertical field of view, as the screen sees it. */
    focalPx() { return (cam.h / 2) / Math.tan((cam.fov * RAD) / 2); },
    /** Feet (view space) across one CSS pixel at a given depth in front of the eye. */
    worldPerPixel(depth = cam.dist) { return Math.max(1e-9, cam.parallel ? cam.dist : depth) / cam.focalPx(); },

    /** A true world point to the screen (CSS px, y down) with its depth in front of the eye; ok is false behind it. */
    project(p) {
      const pr = cam.projector({ x: 0, y: 0, z: 0 });
      const out = { x: 0, y: 0, depth: 0, ok: false };
      out.ok = pr.project(p.x, p.y, zOf(p), out);
      return out;
    },
    /** A fast projector for points given relative to an origin (the scene's local coordinates): project(x, y, z, out)
     * writes out.x, out.y (CSS px) and out.depth, and answers whether the point is in front of the near plane. */
    projector(origin) {
      const o = origin || { x: 0, y: 0, z: 0 };
      const { r, u, f } = cam.basis();
      const e = cam.eyeView(), oz = cam.zRef + (zOf(o) - cam.zRef) * cam.vscale;
      const ex = e.x - o.x, ey = e.y - o.y, ez = e.z - oz, s = cam.vscale;
      const fp = cam.focalPx(), cx = cam.w / 2, cy = cam.h / 2, near = cam.near();
      const flat = cam.parallel, dist = cam.dist;
      return {
        r, u, f, s, near, cx, cy, flat, eye: { x: ex, y: ey, z: ez },
        /** CSS px a foot at a depth takes up: the same at every depth in a parallel picture. */
        k(depth) { return fp / (flat ? dist : depth > near ? depth : near); },
        /** The size depths are compared by (what counts as "just behind"): the depth itself, or dist in a parallel picture. */
        soft(depth) { return flat ? dist : depth; },
        /** View space numbers of a local point: xc right, yc up, depth forward. */
        view(x, y, z, out) {
          const dx = x - ex, dy = y - ey, dz = z * s - ez;
          out.xc = r.x * dx + r.y * dy + r.z * dz;
          out.yc = u.x * dx + u.y * dy + u.z * dz;
          out.depth = f.x * dx + f.y * dy + f.z * dz;
          return out.depth > near;
        },
        project(x, y, z, out) {
          const dx = x - ex, dy = y - ey, dz = z * s - ez;
          const xc = r.x * dx + r.y * dy + r.z * dz, yc = u.x * dx + u.y * dy + u.z * dz;
          const depth = f.x * dx + f.y * dy + f.z * dz;
          out.depth = depth;
          const k = fp / (flat ? dist : depth > near ? depth : near);
          out.x = cx + xc * k; out.y = cy - yc * k;
          return depth > near;
        },
      };
    },
    /** The ray under a screen point, in true world feet: {origin (the eye), dir (unit length)}. */
    ray(sx, sy) {
      const v = cam.rayView(sx, sy);
      const dir = norm({ x: v.dir.x, y: v.dir.y, z: v.dir.z / cam.vscale });
      return { origin: cam.fromView(v.origin), dir };
    },
    /** The same ray in view space (levels stretched). */
    rayView(sx, sy) {
      const { r, u, f } = cam.basis(), fp = cam.focalPx();
      const a = (num(sx, cam.w / 2) - cam.w / 2) / fp, b = (cam.h / 2 - num(sy, cam.h / 2)) / fp;
      if (cam.parallel) {
        // Every ray runs the same way, each from its own place on the plane through the eye.
        const e = cam.eyeView(), p = a * cam.dist, q = b * cam.dist;
        return { origin: { x: e.x + r.x * p + u.x * q, y: e.y + r.y * p + u.y * q, z: e.z + r.z * p + u.z * q }, dir: f };
      }
      return { origin: cam.eyeView(), dir: norm({ x: f.x + r.x * a + u.x * b, y: f.y + r.y * a + u.y * b, z: f.z + r.z * a + u.z * b }) };
    },

    /** The model-view matrix for vertices given relative to origin (true feet), with the vertical scale in it, and the
     * projection, both column-major Float32Array(16) for WebGL. Built in doubles; only small numbers are stored. */
    matrices(origin) {
      const o = origin || { x: 0, y: 0, z: 0 };
      const { r, u, d } = cam.basis(), s = cam.vscale, e = cam.eyeView();
      const c = { x: o.x - e.x, y: o.y - e.y, z: cam.zRef + (zOf(o) - cam.zRef) * s - e.z };
      const mv = new Float32Array([
        r.x, u.x, d.x, 0,
        r.y, u.y, d.y, 0,
        r.z * s, u.z * s, d.z * s, 0,
        dot(r, c), dot(u, c), dot(d, c), 1,
      ]);
      const near = cam.near(), far = cam.far();
      const t = 1 / Math.tan((cam.fov * RAD) / 2), aspect = cam.w / cam.h;
      const proj = cam.parallel ? new Float32Array([
        t / (aspect * cam.dist), 0, 0, 0,
        0, t / cam.dist, 0, 0,
        0, 0, 2 / (near - far), 0,
        0, 0, (far + near) / (near - far), 1,
      ]) : new Float32Array([
        t / aspect, 0, 0, 0,
        0, t, 0, 0,
        0, 0, (far + near) / (near - far), -1,
        0, 0, (2 * far * near) / (near - far), 0,
      ]);
      return { mv, proj, near, far, vscale: s, toEye: d, parallel: cam.parallel, dist: cam.dist };
    },

    /** Turn about the target by a drag of (dx, dy) pixels: right turns the drawing with the hand, down looks more from above. */
    orbit(dx, dy, rate = ORBIT_RATE) {
      if (!fin(dx) || !fin(dy) || (!dx && !dy)) return false;
      return guard(() => {
        cam.yaw = wrap(cam.yaw + dx * rate);
        cam.pitch = clamp(cam.pitch + dy * rate, MIN_PITCH, MAX_PITCH);
      });
    },
    /** Set the angles outright (degrees). */
    orbitTo(yaw, pitch) {
      if (!fin(yaw) || !fin(pitch)) return false;
      return guard(() => { cam.yaw = wrap(yaw); cam.pitch = clamp(pitch, MIN_PITCH, MAX_PITCH); });
    },
    /** Move the drawing with the hand by (dx, dy) screen pixels; the point at the target's depth follows the cursor. */
    pan(dx, dy) {
      if (!fin(dx) || !fin(dy) || (!dx && !dy)) return false;
      return guard(() => {
        const { r, u } = cam.basis(), k = cam.worldPerPixel(cam.dist);
        const t = cam.toView(cam.target);
        const nt = { x: t.x + (-r.x * dx + u.x * dy) * k, y: t.y + (-r.y * dx + u.y * dy) * k, z: t.z + (-r.z * dx + u.z * dy) * k };
        cam.target = keepNear(cam.fromView(nt));
      });
    },
    /** Zoom by factor (above 1 zooms in) keeping the point under (sx, sy) where it is on screen. point: the true world
     * point there when known (a surface under the cursor); otherwise the ray meets the target's level, or the target's
     * depth when it runs nearly flat. */
    zoomAt(sx, sy, factor, point = null) {
      if (!fin(sx) || !fin(sy) || !(factor > 0) || !fin(factor)) return false;
      const nd = clamp(cam.dist / factor, MIN_DIST, cam.maxDist());
      const k = cam.dist / nd;
      if (Math.abs(k - 1) < 1e-12) return false;
      return guard(() => {
        const rv = cam.rayView(sx, sy), e = rv.origin;
        let P = null;
        if (point && fin(point.x) && fin(point.y) && fin(zOf(point))) {
          P = cam.toView(point);
          const { f } = cam.basis();
          if (dot(f, sub(P, e)) <= cam.near()) P = null;
        }
        if (!P) {
          const tz = cam.toView(cam.target).z;
          const t = Math.abs(rv.dir.z) > 1e-6 ? (tz - e.z) / rv.dir.z : -1, away = cam.eyeDist();
          if (t > 0 && t < away + cam.dist * 19) P = add(e, scale(rv.dir, t));
          else { const { f } = cam.basis(); const tt = away / Math.max(0.05, dot(rv.dir, f)); P = add(e, scale(rv.dir, tt)); }
        }
        const t = cam.toView(cam.target);
        const nt = add(P, scale(sub(t, P), 1 / k));
        cam.dist = nd;
        cam.target = keepNear(cam.fromView(nt));
      });
    },
    maxDist() { return clamp(Math.max(2000, cam.radius * 40), MIN_DIST, MAX_DIST); },

    /** Show a world box {x0, y0, z0, x1, y1, z1} (z may be missing) whole, with pad CSS px each side. Keeps the angles. */
    fit(box, pad = 24) {
      if (!box || !fin(box.x0) || !fin(box.x1) || !fin(box.y0) || !fin(box.y1)) return false;
      return guard(() => {
        const z0 = fin(box.z0) ? box.z0 : 0, z1 = fin(box.z1) ? box.z1 : z0;
        cam.home = { x0: Math.min(box.x0, box.x1), y0: Math.min(box.y0, box.y1), z0: Math.min(z0, z1), x1: Math.max(box.x0, box.x1), y1: Math.max(box.y0, box.y1), z1: Math.max(z0, z1) };
        const b = cam.home;
        cam.zRef = (b.z0 + b.z1) / 2;
        cam.target = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, z: cam.zRef };
        cam.radius = Math.max(1, 0.5 * Math.hypot(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0));
        const re = 0.5 * Math.hypot(b.x1 - b.x0, b.y1 - b.y0, (b.z1 - b.z0) * cam.vscale);
        const half = (cam.fov * RAD) / 2;
        const halfX = Math.atan(Math.tan(half) * (cam.w / cam.h));
        const room = Math.max(0.2, (Math.min(cam.w, cam.h) - 2 * pad) / Math.min(cam.w, cam.h));
        if (cam.parallel) {
          // The box as it stands on the screen: half its width and height there, from its three half sides.
          const { r, u } = cam.basis(), hx = (b.x1 - b.x0) / 2, hy = (b.y1 - b.y0) / 2, hz = ((b.z1 - b.z0) / 2) * cam.vscale;
          const wide = Math.abs(r.x) * hx + Math.abs(r.y) * hy + Math.abs(r.z) * hz, tall = Math.abs(u.x) * hx + Math.abs(u.y) * hy + Math.abs(u.z) * hz;
          const d = Math.max(wide / Math.tan(halfX), tall / Math.tan(half), 1);
          cam.dist = clamp(d / room, MIN_DIST, cam.maxDist());
          return;
        }
        cam.dist = clamp((Math.max(1, re) / Math.sin(Math.min(half, halfX))) / room, MIN_DIST, cam.maxDist());
      });
    },
    /** One of the named views (VIEWS); with a box, fits it too. */
    view(name, box = null) {
      const v = VIEWS[String(name || '').toLowerCase()];
      if (!v) return false;
      const turned = cam.orbitTo(v.yaw, v.pitch);
      const fitted = box ? cam.fit(box) : false;
      return turned || fitted;
    },
    /** The named view she looks from ('top', 'sw', ...), or null once the view was turned by hand. */
    named() {
      const close = (a, b) => Math.abs(((a - b + 540) % 360) - 180) < 0.05;
      return Object.keys(VIEWS).find((n) => close(cam.yaw, VIEWS[n].yaw) && Math.abs(cam.pitch - VIEWS[n].pitch) < 0.05) || null;
    },
    /** A parallel picture (lines that are parallel stay so, sizes do not shrink with distance) or a perspective one. */
    setParallel(on) {
      if (!!on === cam.parallel) return false;
      return guard(() => { cam.parallel = !!on; });
    },
    /** The vertical scale: 1, 2, 5 or 10 times. The target keeps its true place. */
    setVScale(s) {
      s = Number(s);
      if (!VSCALES.includes(s) || s === cam.vscale) return false;
      return guard(() => { cam.vscale = s; });
    },

    save() { return { target: { ...cam.target }, yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, fov: cam.fov, vscale: cam.vscale, parallel: cam.parallel }; },
    restore(v) {
      if (!v || !v.target || !fin(v.target.x) || !fin(v.target.y) || !fin(v.yaw) || !fin(v.pitch) || !(v.dist > 0)) return false;
      return guard(() => {
        cam.target = keepNear({ x: v.target.x, y: v.target.y, z: num(v.target.z, 0) });
        cam.yaw = wrap(v.yaw); cam.pitch = clamp(v.pitch, MIN_PITCH, MAX_PITCH);
        cam.dist = clamp(v.dist, MIN_DIST, cam.maxDist());
        if (fin(v.fov)) cam.fov = clamp(v.fov, MIN_FOV, MAX_FOV);
        if (VSCALES.includes(v.vscale)) cam.vscale = v.vscale;
        if (typeof v.parallel === 'boolean') cam.parallel = v.parallel;
      });
    },
  };

  function bump() { cam.version++; return true; }
  /** Runs a change; if any number came out not finite, puts everything back and answers false. */
  function guard(fn) {
    const was = { target: { ...cam.target }, yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, fov: cam.fov, vscale: cam.vscale, parallel: cam.parallel, zRef: cam.zRef, radius: cam.radius, home: cam.home };
    fn();
    const ok = fin(cam.target.x) && fin(cam.target.y) && fin(cam.target.z) && fin(cam.yaw) && fin(cam.pitch) && fin(cam.dist) && cam.dist > 0
      && fin(cam.zRef) && fin(cam.radius) && cam.radius > 0;
    if (!ok) { Object.assign(cam, was); return false; }
    return bump();
  }
  /** The target stays within a few drawing sizes of the drawing, so she can always get back. */
  function keepNear(t) {
    const b = cam.home;
    if (!b) return t;
    const g = Math.max(500, 4 * cam.radius);
    return { x: clamp(t.x, b.x0 - g, b.x1 + g), y: clamp(t.y, b.y0 - g, b.y1 + g), z: clamp(t.z, b.z0 - g, b.z1 + g) };
  }
  return cam;
}

/** A box around true world points ({x, y, z}; z may be null), or null when there are none. */
export function box3(points) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const p of points || []) {
    if (!p || !fin(p.x) || !fin(p.y)) continue;
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
    if (fin(p.z)) { if (p.z < z0) z0 = p.z; if (p.z > z1) z1 = p.z; }
  }
  if (x0 === Infinity) return null;
  if (z0 === Infinity) { z0 = 0; z1 = 0; }
  return { x0, y0, z0, x1, y1, z1 };
}

const zOf = (p) => (fin(p.z) ? p.z : 0);
const num = (v, d) => (fin(v) ? v : d);
const wrap = (a) => ((a % 360) + 360) % 360;
export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
function norm(a) { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; }
