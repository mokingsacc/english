// The 3D view's picking and grip dragging, pure maths on a scene3 scene and a camera3 camera (tests/page/pick3.test.mjs).
// pick3 finds what is under the cursor: first the nearest grip within a few pixels (one hidden behind a surface, or in
// a set too crowded on screen to show, does not count), else the object: lines and points by distance on screen,
// surfaces by the ray under the cursor; when several are there the one nearest the eye wins, and a line lying on a
// surface wins over that surface. The two drag helpers:
// levelPoint (a grip moved level with the ground: where the cursor's ray meets the grip's own level) and levelChange
// (Alt drag: the change of level for a drag up or down). Both stay sensible when the ray runs nearly flat or straight
// down, and every answer is a finite number or null.
//
// promptPoint answers a command's point prompt from a click, taking a level only where the point has one (a surface, or
// an object's point that has a level), as the plan view does.
//
//   pick3(scene, cam, sx, sy) -> { type: 'grip', id, path, index, point, depth } | { type: 'object', id, part, point, depth } | null
//   hitSurface(scene, cam, sx, sy) -> { id, point, depth } | null      levelPoint(cam, sx, sy, level, anchor) -> { x, y, z }
//   levelChange(cam, anchor, from, to) -> feet up (from and to are screen points {x, y})
//   promptPoint(scene, cam, sx, sy, { snap, nodesOf }) -> { kind: 'grip' | 'node' | 'surface' | 'line', id, point } | null

import { gripSetsShown } from './scene3.js';

export const PICK_PX = 6;      // a line or point within this many CSS px is under the cursor
export const GRIP_PX = 7;      // a grip within this many CSS px
export const SNAP_PX = 10;     // an object's point within this many CSS px is snapped to at a point prompt (as in plan)
const FLAT = Math.sin(4 * Math.PI / 180);   // a ray closer than 4 degrees to level is too flat to meet a level plane well

const fin = Number.isFinite;

/** The grip or object under the screen point (CSS px), or null. objects: false looks for grips only (hover). */
export function pick3(scene, camera, sx, sy, { tol = PICK_PX, gripTol = GRIP_PX, grips = true, objects = true } = {}) {
  if (!scene || !camera || !fin(sx) || !fin(sy)) return null;
  const pr = camera.projector(scene.origin);
  const o = scene.origin;
  const out = {};

  // Grips first: nearest on screen, then nearest the eye; one behind a surface is skipped.
  if (grips && scene.grips && scene.grips.n) {
    const pos = scene.grips.pos, cands = [], shown = gripSetsShown(scene, camera);
    (scene.grips.sets || []).forEach((set, k) => {
      if (!shown[k]) return;
      for (let i = set.first; i < set.first + set.count; i++) {
        if (!pr.project(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], out)) continue;
        const d = Math.hypot(out.x - sx, out.y - sy);
        if (d <= gripTol) cands.push({ i, d, depth: out.depth, x: out.x, y: out.y });
      }
    });
    cands.sort((a, b) => (Math.abs(a.d - b.d) > 0.75 ? a.d - b.d : a.depth - b.depth));
    for (const c of cands.slice(0, 12)) {
      const h = hitSurface(scene, camera, c.x, c.y);
      if (h && h.depth < c.depth - pr.soft(c.depth) * 0.005 - 0.1) continue;
      const g = scene.grips.list[c.i];
      return { type: 'grip', id: g.id, path: g.path, index: g.index, grip: c.i, point: { x: g.x, y: g.y, z: g.z }, level: g.level, depth: c.depth, screen: { x: c.x, y: c.y } };
    }
  }

  if (!objects) return null;

  // Lines and points by screen distance.
  const hit = hitSurface(scene, camera, sx, sy);
  let best = null;
  const nearer = (a, b) => a.depth < b.depth - pr.soft(b.depth) * 0.01 - 0.05;
  const better = (a, b) => !b || nearer(a, b) || (a.depth <= b.depth + pr.soft(b.depth) * 0.01 + 0.05 && a.d < b.d);
  const consider = (c) => {
    if (hit && c.depth > hit.depth + pr.soft(hit.depth) * 0.02 + 1) return;   // behind the surface the cursor is on
    if (better(c, best)) best = c;
  };
  const va = {}, vb = {};
  for (const item of (scene.pick && scene.pick.lines) || []) {
    const s = item.seg;
    let mine = null;
    for (let i = 0; i < s.length; i += 6) {
      const r = segScreen(pr, s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5], sx, sy, va, vb);
      if (r && r.d <= tol && better(r, mine)) mine = r;
    }
    if (mine) consider({ id: item.id, part: 'line', d: mine.d, depth: mine.depth, local: mine.local });
  }
  for (const item of (scene.pick && scene.pick.points) || []) {
    const p = item.pos;
    for (let i = 0; i < p.length; i += 3) {
      if (!pr.project(p[i], p[i + 1], p[i + 2], out)) continue;
      const d = Math.hypot(out.x - sx, out.y - sy);
      if (d <= tol + 2) consider({ id: item.id, part: 'point', d, depth: out.depth, local: [p[i], p[i + 1], p[i + 2]] });
    }
  }
  if (best) {
    const [x, y, z] = best.local;
    return { type: 'object', id: best.id, part: best.part, point: { x: o.x + x, y: o.y + y, z: o.z + z }, depth: best.depth };
  }
  if (hit) return { type: 'object', id: hit.id, part: 'surface', point: hit.point, depth: hit.depth };
  return null;
}

/** The nearest surface under the screen point: { id, point (true feet), depth } or null. Ray and triangle, both faces. */
export function hitSurface(scene, camera, sx, sy) {
  if (!scene || !scene.pick || !scene.pick.meshes || !scene.pick.meshes.length) return null;
  const ray = camera.ray(sx, sy), o = scene.origin;
  const ox = ray.origin.x - o.x, oy = ray.origin.y - o.y, oz = ray.origin.z - o.z;
  const dx = ray.dir.x, dy = ray.dir.y, dz = ray.dir.z;
  if (![ox, oy, oz, dx, dy, dz].every(fin)) return null;
  let bestT = Infinity, bestId = null;
  for (const m of scene.pick.meshes) {
    if (!rayBox(ox, oy, oz, dx, dy, dz, m.box, bestT)) continue;
    const p = m.pos, ix = m.idx;
    for (let k = 0; k < ix.length; k += 3) {
      const a = ix[k] * 3, b = ix[k + 1] * 3, c = ix[k + 2] * 3;
      const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
      const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det;
      const tx = ox - p[a], ty = oy - p[a + 1], tz = oz - p[a + 2];
      const u = (tx * px + ty * py + tz * pz) * inv;
      if (u < -1e-7 || u > 1 + 1e-7) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * inv;
      if (v < -1e-7 || u + v > 1 + 1e-7) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t > 1e-6 && t < bestT) { bestT = t; bestId = m.id; }
    }
  }
  if (bestId === null) return null;
  const lx = ox + dx * bestT, ly = oy + dy * bestT, lz = oz + dz * bestT;
  const pr = camera.projector(o), out = {};
  pr.project(lx, ly, lz, out);
  return { id: bestId, point: { x: o.x + lx, y: o.y + ly, z: o.z + lz }, depth: out.depth };
}

/**
 * A click answering a command's point prompt, by the plan view's rule (ui/viewport.js snapped): a level is taken only
 * from a surface or from an object's point that has one. Never the level something is drawn at (a line or a point with
 * no level, or the roundabout, drawn on the ground). Answers { kind, id, point } or null on empty space:
 *   'grip'     a selected object's grip: its exact place, with its own level (none when it has none)
 *   'node'     with snap on, a point of the object under the cursor within SNAP_PX (nodesOf(id) lists them, as the kind's
 *              grips): exact, with its own level
 *   'surface'  a point on a surface, with the surface's level there (to 0.001 ft)
 *   'line'     a point on a line, a point object or the roundabout (id 'round' or 'leg:<id>'): its plan place only
 */
export function promptPoint(scene, camera, sx, sy, { snap = true, nodesOf = null } = {}) {
  const hit = pick3(scene, camera, sx, sy);
  if (!hit) return null;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const own = (x, y, z) => ({ x, y, ...(fin(z) ? { z } : {}) });
  if (hit.type === 'grip') return { kind: 'grip', id: hit.id, point: own(hit.point.x, hit.point.y, hit.level) };
  const nodes = snap && typeof nodesOf === 'function' ? nodesOf(hit.id) : null;
  if (Array.isArray(nodes) && nodes.length) {
    const drawn = typeof scene.levelAt === 'function' ? scene.levelAt : () => 0;
    let best = null, bd = SNAP_PX;
    for (const q of nodes) {
      if (!q || !fin(q.x) || !fin(q.y)) continue;
      const s = camera.project({ x: q.x, y: q.y, z: fin(q.z) ? q.z : drawn(q.x, q.y) });
      if (!s.ok) continue;
      const d = Math.hypot(s.x - sx, s.y - sy);
      if (d < bd) { bd = d; best = q; }
    }
    if (best) return { kind: 'node', id: hit.id, point: own(best.x, best.y, best.z) };
  }
  if (hit.part === 'surface') return { kind: 'surface', id: hit.id, point: { x: r3(hit.point.x), y: r3(hit.point.y), z: r3(hit.point.z) } };
  return { kind: 'line', id: hit.id, part: hit.part, point: { x: r3(hit.point.x), y: r3(hit.point.y) } };
}

/** The true world point under the cursor for zooming about it: a surface there, else null (the camera then uses the
 * target's level). */
export function pointUnder(scene, camera, sx, sy) {
  const h = hitSurface(scene, camera, sx, sy);
  return h ? h.point : null;
}

/**
 * Moving a point level with the ground: where the cursor's ray meets the level plane z = level. When that plane is seen
 * nearly edge on (the ray within 4 degrees of level, or meeting it behind the eye or very far off), the point moves in
 * the upright plane through anchor that faces the camera instead, keeping its level, so a drag in Front view still
 * moves it sideways. Always { x, y, z: level } with finite numbers (the anchor itself when nothing fits).
 * Worked in view space (levels stretched by the vertical scale), where the ray is the one she sees: the plane meets it at
 * the same x and y as in true feet, and "seen edge on" is judged by the angle on her screen, so at 10 times a ray that
 * meets the ground at 20 degrees there is not taken for a flat one.
 */
export function levelPoint(camera, sx, sy, level, anchor) {
  const a = anchor && fin(anchor.x) && fin(anchor.y) ? anchor : { ...camera.target };
  const z = fin(level) ? level : (fin(a.z) ? a.z : 0);
  const zv = camera.toView({ x: a.x, y: a.y, z }).z;
  const ray = camera.rayView(sx, sy), o = ray.origin, d = ray.dir;
  const far = Math.max(camera.far(), 10 * camera.radius * Math.max(1, camera.vscale));
  if (Math.abs(d.z) > FLAT) {
    const t = (zv - o.z) / d.z;
    if (t > 0 && t < far) {
      const x = o.x + d.x * t, y = o.y + d.y * t;
      if (fin(x) && fin(y)) return { x, y, z };
    }
  }
  const { f } = camera.basis();
  const fl = Math.hypot(f.x, f.y);
  if (fl > 1e-6) {
    const nx = f.x / fl, ny = f.y / fl;
    const den = d.x * nx + d.y * ny;
    if (Math.abs(den) > 1e-9) {
      const t = ((a.x - o.x) * nx + (a.y - o.y) * ny) / den;
      if (t > 0 && t < far) {
        const x = o.x + d.x * t, y = o.y + d.y * t;
        if (fin(x) && fin(y)) return { x, y, z };
      }
    }
  }
  return { x: a.x, y: a.y, z };
}

/**
 * Alt drag: how many feet the level of anchor changes when the cursor moves from screen point `from` to `to`. Read off
 * the upright line through anchor (the point on it nearest each ray). Looking nearly straight down that line is too
 * short on screen to read, so a pixel up then counts as one pixel's worth of feet at that depth, divided by the
 * vertical scale. Up the screen is up. Always a finite number, limited to a sane size.
 */
export function levelChange(camera, anchor, from, to) {
  if (!anchor || !from || !to || ![anchor.x, anchor.y, from.x, from.y, to.x, to.y].every(fin)) return 0;
  const az = fin(anchor.z) ? anchor.z : 0;
  const A = camera.project({ x: anchor.x, y: anchor.y, z: az });
  const U = camera.project({ x: anchor.x, y: anchor.y, z: az + 1 });
  const pxPerFt = A.ok && U.ok ? Math.hypot(U.x - A.x, U.y - A.y) : 0;
  const ftPerPx = camera.worldPerPixel(A.ok ? A.depth : camera.dist) / camera.vscale;
  let dz;
  if (pxPerFt * ftPerPx > 0.08) {
    const z0 = levelOnUpright(camera, from.x, from.y, anchor), z1 = levelOnUpright(camera, to.x, to.y, anchor);
    dz = z0 !== null && z1 !== null ? z1 - z0 : null;
  }
  if (!fin(dz)) dz = -(to.y - from.y) * ftPerPx;
  const lim = Math.max(1000, 10 * camera.radius);
  return fin(dz) ? Math.max(-lim, Math.min(lim, dz)) : 0;
}

/** The level on the upright line through anchor nearest the ray under (sx, sy), or null when the ray runs along it. */
export function levelOnUpright(camera, sx, sy, anchor) {
  const ray = camera.ray(sx, sy), o = ray.origin, d = ray.dir;
  const hh = d.x * d.x + d.y * d.y;
  if (hh < 1e-10) return null;
  const t = ((anchor.x - o.x) * d.x + (anchor.y - o.y) * d.y) / hh;
  if (!(t > 0)) return null;
  const z = o.z + d.z * t;
  return fin(z) ? z : null;
}

/** A segment (local points) on screen nearest (sx, sy), clipped at the near plane: { d, depth, local } or null. */
function segScreen(pr, ax, ay, az, bx, by, bz, sx, sy, va, vb) {
  const ina = pr.view(ax, ay, az, va), inb = pr.view(bx, by, bz, vb);
  if (!ina && !inb) return null;
  let s0 = 0, s1 = 1;
  const lim = pr.near * 1.001;
  if (!ina) s0 = (lim - va.depth) / (vb.depth - va.depth);
  if (!inb) s1 = (lim - va.depth) / (vb.depth - va.depth);
  const at = (s) => ({ xc: va.xc + (vb.xc - va.xc) * s, yc: va.yc + (vb.yc - va.yc) * s, depth: va.depth + (vb.depth - va.depth) * s });
  const p = at(s0), q = at(s1), pk = pr.k(p.depth), qk = pr.k(q.depth);
  const px = pr.cx + p.xc * pk, py = pr.cy - p.yc * pk;
  const qx = pr.cx + q.xc * qk, qy = pr.cy - q.yc * qk;
  const ex = qx - px, ey = qy - py, l2 = ex * ex + ey * ey;
  let u = l2 > 1e-12 ? ((sx - px) * ex + (sy - py) * ey) / l2 : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const d = Math.hypot(px + ex * u - sx, py + ey * u - sy);
  // The place along the segment: 1/depth runs straight on the screen, or the depth itself in a parallel picture.
  const wp = pr.flat ? 1 : 1 / p.depth, wq = pr.flat ? 1 : 1 / q.depth, w = (1 - u) * wp + u * wq;
  const v = (u * wq) / w, s = s0 + (s1 - s0) * v;
  const depth = pr.flat ? p.depth + (q.depth - p.depth) * v : 1 / w;
  if (!fin(d) || !fin(depth)) return null;
  return { d, depth, local: [ax + (bx - ax) * s, ay + (by - ay) * s, az + (bz - az) * s] };
}

/** Does the ray (local) meet the box before maxT? */
function rayBox(ox, oy, oz, dx, dy, dz, b, maxT) {
  if (!b) return true;
  let t0 = 0, t1 = maxT;
  for (const [o, d, lo, hi] of [[ox, dx, b.x0, b.x1], [oy, dy, b.y0, b.y1], [oz, dz, b.z0, b.z1]]) {
    if (Math.abs(d) < 1e-15) { if (o < lo - 1e-6 || o > hi + 1e-6) return false; continue; }
    let ta = (lo - 1e-6 - o) / d, tb = (hi + 1e-6 - o) / d;
    if (ta > tb) { const t = ta; ta = tb; tb = t; }
    if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return true;
}
