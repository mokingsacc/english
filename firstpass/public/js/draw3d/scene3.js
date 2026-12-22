// The 3D view's scene: from the drawing's objects (each with its kind's shape) and the roundabout's curbs draped on the
// ground, the typed arrays both drawers use: surface triangles with normals and a level tint, contour lines, paths,
// points, the selection, grips and a faint ground grid sized to the drawing. Pure (no DOM), tested in
// tests/page/scene3.test.mjs. Every number is stored relative to scene.origin (the drawing's middle, in doubles), so
// state plane feet near 6.6 million keep their inches in 32-bit floats. Build it again only when the drawing or the
// selection changes; a camera move reuses it. Hover and hot grips are scene.marks, set by the page without a rebuild.
//
//   const scene = buildScene3([{ id, kind, shape, selected, color?, tint?, grips?, outline?, edges?, labels? (false: none) }], { drapes: [{ pts, tag, id?, color? }], ground?, span?, grid? })
//   scene.surf {pos, nrm, col, idx}  scene.lines.<group> {seg, col, wid, n}  scene.points  scene.grips  scene.labels
//   scene.pick (what pick3.js reads)  scene.bounds (true feet, for camera fit)  scene.origin  scene.span (tint levels)
// A level that is null (on a path, a point or a grip) is the ground under it: opts.ground there, else the highest surface
// there, else opts.base (0 when not given). scene.levelAt(x, y) answers that level, the one such a thing is drawn at.
// A new line group is one name in LINE_GROUPS (drawn in that order) and its colors below. color, when given, is what an
// item's lines and points (or a drape) are drawn in: its layer's; tint, when given, is the one color of its surface, in
// place of the level tint, and its levels then have no part in what the tint runs between. A text is one label at its
// place, its lines joined.
// A mesh's triangles may be a flat list of point indices, three per triangle (as engine/tin.js gives them), or a list of
// [i, j, k] triples.

import { LAYERS, GRIP, MODEL_BG } from '../draw/colors.js';

/** Line groups in drawing order. */
export const LINE_GROUPS = ['grid', 'edges', 'contours', 'majors', 'paths', 'sel'];

export const COLORS3 = {
  bg: MODEL_BG,
  path: '#e6ebf0',
  point: '#ffd54a',
  contour: 'rgba(20,24,30,0.55)', major: 'rgba(14,17,22,0.85)',
  edge: 'rgba(20,24,30,0.22)',
  selection: LAYERS.selection.color,
  grid: LAYERS.grid.color, gridMajor: LAYERS.grid.major,
  grip: GRIP.cool, gripHover: GRIP.hover, gripHot: GRIP.hot, gripEdge: GRIP.edge,
  label: '#e8edf2', halo: 'rgba(16,20,26,0.85)',
};
// The wire drawer has no shaded surface behind the lines, so these groups take lighter colors there.
export const WIRE_COLORS = {
  contours: 'rgba(160,196,224,0.55)', majors: 'rgba(214,232,246,0.9)', edges: 'rgba(110,140,170,0.26)',
};
export const WIDTHS = { grid: 1, gridMajor: 1, contour: 1, major: 1.6, edge: 1, path: 1.4, sel: 2.6 };
export const SIZES = { point: 7, pointSelected: 9, grip: GRIP.size };

// Level tint, low to high: blue, teal, green, yellow, light tan. Bright enough to read on the dark model space.
export const LEVEL_STOPS = [[0, [58, 112, 214]], [0.25, [40, 168, 182]], [0.5, [98, 184, 92]], [0.75, [218, 198, 88]], [1, [236, 214, 186]]];
const SEL_TINT = 0.32;
export const MAX_LABELS = 400;
const MAX_DRAPE_PTS = 20000;

let VERSION = 0;

/** The level tint for t from 0 (lowest) to 1 (highest), as [r, g, b] 0 to 255. */
export function levelRGB(t) { return levelInto(t, [0, 0, 0]); }

function levelInto(t, out) {
  const s = LEVEL_STOPS;
  let i = 1;
  if (!(t > 0)) t = 0;
  while (i < s.length - 1 && t > s[i][0]) i++;
  const ta = s[i - 1][0], ca = s[i - 1][1], tb = s[i][0], cb = s[i][1], k = Math.min(1, (t - ta) / (tb - ta));
  out[0] = ca[0] + (cb[0] - ca[0]) * k; out[1] = ca[1] + (cb[1] - ca[1]) * k; out[2] = ca[2] + (cb[2] - ca[2]) * k;
  return out;
}

const colorCache = new Map();
/** '#rrggbb', '#rgb' or 'rgb(a)(r, g, b, a)' as [r, g, b, a], each 0 to 255. */
export function rgba(c) {
  if (Array.isArray(c)) return c;
  let v = colorCache.get(c);
  if (v) return v;
  const s = String(c || '').trim();
  let m;
  if ((m = /^#([0-9a-f]{6})$/i.exec(s))) { const n = parseInt(m[1], 16); v = [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255]; }
  else if ((m = /^#([0-9a-f]{3})$/i.exec(s))) v = [...m[1]].map((h) => parseInt(h + h, 16)).concat(255);
  else if ((m = /^rgba?\(([^)]+)\)$/i.exec(s))) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    v = [p[0] || 0, p[1] || 0, p[2] || 0, Number.isFinite(p[3]) ? Math.round(p[3] * 255) : 255];
  } else v = [230, 235, 240, 255];
  colorCache.set(c, v);
  return v;
}

/** A growable list of line segments: 6 floats each (two local points), a color (4 bytes) and a width (CSS px). */
function segList() {
  let cap = 256, n = 0, seg = new Float32Array(cap * 6), col = new Uint8Array(cap * 4), wid = new Float32Array(cap);
  const grow = () => {
    cap *= 2;
    const s = new Float32Array(cap * 6); s.set(seg); seg = s;
    const c = new Uint8Array(cap * 4); c.set(col); col = c;
    const w = new Float32Array(cap); w.set(wid); wid = w;
  };
  return {
    push(ax, ay, az, bx, by, bz, c, w) {
      if (n === cap) grow();
      const i = n * 6;
      seg[i] = ax; seg[i + 1] = ay; seg[i + 2] = az; seg[i + 3] = bx; seg[i + 4] = by; seg[i + 5] = bz;
      col[n * 4] = c[0]; col[n * 4 + 1] = c[1]; col[n * 4 + 2] = c[2]; col[n * 4 + 3] = c[3];
      wid[n] = w;
      n++;
    },
    get n() { return n; },
    done() { return { seg: seg.slice(0, n * 6), col: col.slice(0, n * 4), wid: wid.slice(0, n), n }; },
  };
}

/** A growable list of screen-sized markers (points or grips): a local point, a color and a size in CSS px. */
function markList() {
  const pos = [], col = [], size = [];
  return {
    push(x, y, z, c, s) { pos.push(x, y, z); col.push(c[0], c[1], c[2], c[3]); size.push(s); },
    done() { return { pos: new Float32Array(pos), col: new Uint8Array(col), size: new Float32Array(size), n: size.length }; },
  };
}

const fin = Number.isFinite;

/** A mesh's triangles as one flat list of point indices (three per triangle), or null when it has none to read. */
export function flatTris(tris) {
  if (ArrayBuffer.isView(tris)) return tris;
  if (!Array.isArray(tris)) return null;
  if (!tris.length || typeof tris[0] === 'number') return tris;
  const out = new Int32Array(tris.length * 3).fill(-1);
  tris.forEach((t, i) => { if (t) { out[i * 3] = t[0]; out[i * 3 + 1] = t[1]; out[i * 3 + 2] = t[2]; } });
  return out;
}

/**
 * The ground under (x, y) from a list of meshes ({pts: [{x, y, z}], tris}): the highest surface there, or null where
 * there is none. Built once per scene; a uniform grid of buckets keeps each look-up to a few triangles.
 */
export function groundSampler(meshes) {
  let total = 0;
  const usable = [];
  for (const m of meshes || []) {
    const f = m && Array.isArray(m.pts) ? flatTris(m.tris) : null;
    if (f) { usable.push({ pts: m.pts, f }); total += Math.floor(f.length / 3); }
  }
  // Each usable triangle as 9 numbers (x, y, z of its corners) and its box.
  const T = new Float64Array(total * 9), box = new Float64Array(total * 4);
  let nt = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const m of usable) {
    for (let q = 0; q + 2 < m.f.length; q += 3) {
      const a = m.pts[m.f[q]], b = m.pts[m.f[q + 1]], c = m.pts[m.f[q + 2]];
      if (!a || !b || !c || !fin(a.z) || !fin(b.z) || !fin(c.z) || !fin(a.x) || !fin(b.x) || !fin(c.x) || !fin(a.y) || !fin(b.y) || !fin(c.y)) continue;
      const k = nt * 9;
      T[k] = a.x; T[k + 1] = a.y; T[k + 2] = a.z; T[k + 3] = b.x; T[k + 4] = b.y; T[k + 5] = b.z; T[k + 6] = c.x; T[k + 7] = c.y; T[k + 8] = c.z;
      const tx0 = Math.min(a.x, b.x, c.x), tx1 = Math.max(a.x, b.x, c.x), ty0 = Math.min(a.y, b.y, c.y), ty1 = Math.max(a.y, b.y, c.y);
      box[nt * 4] = tx0; box[nt * 4 + 1] = ty0; box[nt * 4 + 2] = tx1; box[nt * 4 + 3] = ty1;
      if (tx0 < x0) x0 = tx0; if (tx1 > x1) x1 = tx1; if (ty0 < y0) y0 = ty0; if (ty1 > y1) y1 = ty1;
      nt++;
    }
  }
  if (!nt) return () => null;
  // Buckets on a grid about sqrt(triangles) cells a side, stored flat: start[cell] .. start[cell + 1] in list.
  const side = Math.max(1, Math.min(512, Math.round(Math.sqrt(nt))));
  const cw = Math.max(1e-6, (x1 - x0) / side), ch = Math.max(1e-6, (y1 - y0) / side);
  const ci = (v, lo, c) => Math.min(side - 1, Math.max(0, Math.floor((v - lo) / c)));
  const start = new Int32Array(side * side + 1);
  const span = (t, fn) => {
    const i0 = ci(box[t * 4], x0, cw), i1 = ci(box[t * 4 + 2], x0, cw), j0 = ci(box[t * 4 + 1], y0, ch), j1 = ci(box[t * 4 + 3], y0, ch);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * side + i);
  };
  for (let t = 0; t < nt; t++) span(t, (cell) => { start[cell + 1]++; });
  for (let c = 0; c < side * side; c++) start[c + 1] += start[c];
  const fill = start.slice(0, side * side), list = new Int32Array(start[side * side]);
  for (let t = 0; t < nt; t++) span(t, (cell) => { list[fill[cell]++] = t; });
  const eps = 1e-9;
  return (x, y) => {
    if (!fin(x) || !fin(y) || x < x0 - 1e-6 || x > x1 + 1e-6 || y < y0 - 1e-6 || y > y1 + 1e-6) return null;
    const cell = ci(y, y0, ch) * side + ci(x, x0, cw);
    let best = null;
    for (let q = start[cell]; q < start[cell + 1]; q++) {
      const t = list[q];
      if (x < box[t * 4] - 1e-6 || x > box[t * 4 + 2] + 1e-6 || y < box[t * 4 + 1] - 1e-6 || y > box[t * 4 + 3] + 1e-6) continue;
      const k = t * 9, ax = T[k], ay = T[k + 1], bx = T[k + 3], by = T[k + 4], cx = T[k + 6], cy = T[k + 7];
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue;
      const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
      const l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
      const l3 = 1 - l1 - l2;
      if (l1 < -eps || l2 < -eps || l3 < -eps) continue;
      const z = l1 * T[k + 2] + l2 * T[k + 5] + l3 * T[k + 8];
      if (best === null || z > best) best = z;
    }
    return best;
  };
}

/** A nice grid spacing (1, 2 or 5 times a power of ten) near v. */
export function niceStep(v) {
  if (!(v > 0) || !fin(v)) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

/** A selected object's grips show (and can be caught) only when, on average, there is this many grip sizes of room
 * between them on screen: a 5,000 point surface seen whole would be a carpet of squares, so its grips appear as she
 * zooms in. A set seen from inside its box (a corner behind the eye) shows. */
export const GRIP_ROOM = 2.5;

/** For each of scene.grips.sets, whether it shows with this camera. Shared by both drawers and pick3. */
export function gripSetsShown(scene, camera) {
  const sets = (scene && scene.grips && scene.grips.sets) || [];
  if (!sets.length) return [];
  const pr = camera.projector(scene.origin), out = {};
  return sets.map((s) => {
    if (s.count <= 1) return true;
    const b = s.box;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let c = 0; c < 8; c++) {
      if (!pr.project(c & 1 ? b.x1 : b.x0, c & 2 ? b.y1 : b.y0, c & 4 ? b.z1 : b.z0, out)) return true;
      if (out.x < x0) x0 = out.x; if (out.x > x1) x1 = out.x; if (out.y < y0) y0 = out.y; if (out.y > y1) y1 = out.y;
    }
    const w = x1 - x0, h = y1 - y0;
    const room = Math.max(Math.sqrt((w * h) / s.count), Math.hypot(w, h) / s.count);
    return room >= GRIP_ROOM * SIZES.grip;
  });
}

/**
 * Builds the scene. items: [{ id, kind, shape, selected, grips?, outline? }] where shape is the kind's shape(obj) and
 * grips the kind's grips(obj) ([{ path, x, y, z }]; without it a selected object gets a grip on every point of its
 * shape); outline: false leaves out a selected mesh's outer edge (a piece of a surface, drawn beside the rest of it);
 * edges: false leaves out the edges of its triangles.
 * opts.drapes: [{ pts: [{x, y}], tag, id?, closed?, selected? }] lines laid on the ground (the roundabout's curbs);
 * opts.ground(x, y): the level there or null (by default the highest surface among the items); opts.drapeStep: ft
 * between draped points; opts.span: { lo, hi } the levels the tint runs between (by default the items' own lowest and
 * highest), so a piece built apart is tinted as the whole; opts.grid: false leaves out the ground grid; opts.base: the
 * level where opts.ground (or the items' surfaces) gives none (0 when left out).
 */
export function buildScene3(items, opts = {}) {
  const list = (Array.isArray(items) ? items : []).filter((it) => it && it.shape);
  const drapes = Array.isArray(opts.drapes) ? opts.drapes : [];
  const meshes = [];
  for (const it of list) {
    const m = it.shape.mesh;
    const f = m && Array.isArray(m.pts) && m.pts.length >= 3 ? flatTris(m.tris) : null;
    if (f) meshes.push({ it, m: { pts: m.pts, f } });
  }
  // The ground sampler is made the first time a level is missing (most drawings without drapes never need it).
  let sampler = typeof opts.ground === 'function' ? opts.ground : null;
  const sample = (x, y) => (sampler ||= groundSampler(meshes.map((q) => ({ pts: q.m.pts, tris: q.m.f }))))(x, y);
  const base = fin(opts.base) ? opts.base : 0;
  const groundAt = (x, y) => { const z = sample(x, y); return fin(z) ? z : base; };
  const zAt = (p) => (fin(p.z) ? p.z : groundAt(p.x, p.y));

  // Bounds of everything, true feet.
  const B = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  const grow = (x, y, z) => {
    if (!fin(x) || !fin(y)) return;
    if (x < B.x0) B.x0 = x; if (x > B.x1) B.x1 = x; if (y < B.y0) B.y0 = y; if (y > B.y1) B.y1 = y;
    if (fin(z)) { if (z < B.z0) B.z0 = z; if (z > B.z1) B.z1 = z; }
  };
  let zmin = Infinity, zmax = -Infinity;
  for (const { it, m } of meshes) for (const p of m.pts) if (p && fin(p.z)) { grow(p.x, p.y, p.z); if (it.tint) continue; if (p.z < zmin) zmin = p.z; if (p.z > zmax) zmax = p.z; }
  for (const it of list) {
    for (const path of it.shape.paths || []) for (const p of (path && path.pts) || []) if (p) grow(p.x, p.y, zAt(p));
    for (const p of it.shape.points || []) if (p) grow(p.x, p.y, zAt(p));
    for (const t of it.shape.texts || []) if (t) grow(t.x, t.y, zAt(t));
  }
  for (const d of drapes) for (const p of (d && d.pts) || []) if (p) grow(p.x, p.y, groundAt(p.x, p.y));
  if (B.x0 === Infinity) Object.assign(B, { x0: -50, y0: -50, x1: 50, y1: 50 });
  if (B.z0 === Infinity) { B.z0 = base; B.z1 = base; }
  const origin = { x: (B.x0 + B.x1) / 2, y: (B.y0 + B.y1) / 2, z: B.z0 };
  const L = (x, y, z) => [x - origin.x, y - origin.y, z - origin.z];

  // Surfaces: one shared index list; normals face up; one level ramp for the whole drawing so levels compare.
  let nv = 0, ni = 0;
  for (const { m } of meshes) { nv += m.pts.length; ni += m.f.length - (m.f.length % 3); }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Uint8Array(nv * 4), idx = new Uint32Array(ni);
  if (opts.span && fin(opts.span.lo) && fin(opts.span.hi) && opts.span.hi >= opts.span.lo) { zmin = opts.span.lo; zmax = opts.span.hi; }
  const span = zmax - zmin > 1e-6 ? zmax - zmin : 0;
  const lines = Object.fromEntries(LINE_GROUPS.map((g) => [g, segList()]));
  const ranges = [], pickMeshes = [];
  const selC = rgba(COLORS3.selection);
  let vo = 0, io = 0;
  const tint = [0, 0, 0];
  const eC = rgba(COLORS3.edge);
  for (const { it, m } of meshes) {
    const n = m.pts.length, first = vo, firstIdx = io, s = it.selected ? SEL_TINT : 0, outline = s && it.outline !== false;
    const own = it.tint ? rgba(it.tint) : null;
    if (own) { tint[0] = own[0]; tint[1] = own[1]; tint[2] = own[2]; }
    for (let i = 0; i < n; i++) {
      const p = m.pts[i] || {}, z = fin(p.z) ? p.z : fin(zmin) ? zmin : base;
      const k = (vo + i) * 3;
      pos[k] = (p.x || 0) - origin.x; pos[k + 1] = (p.y || 0) - origin.y; pos[k + 2] = z - origin.z;
      if (!own) levelInto(span ? (z - zmin) / span : 0.5, tint);
      const q = (vo + i) * 4;
      col[q] = tint[0] + (selC[0] - tint[0]) * s; col[q + 1] = tint[1] + (selC[1] - tint[1]) * s; col[q + 2] = tint[2] + (selC[2] - tint[2]) * s; col[q + 3] = 255;
    }
    const ntMax = Math.floor(m.f.length / 3);
    const local = new Uint32Array(ntMax * 3);
    const keys = new Float64Array(ntMax * 3);
    let nt = 0;
    for (let q = 0; q < ntMax * 3; q += 3) {
      const a = m.f[q], b = m.f[q + 1], c = m.f[q + 2];
      if (!(a >= 0 && b >= 0 && c >= 0 && a < n && b < n && c < n) || a === b || b === c || a === c) continue;
      local[nt * 3] = a; local[nt * 3 + 1] = b; local[nt * 3 + 2] = c;
      idx[io++] = vo + a; idx[io++] = vo + b; idx[io++] = vo + c;
      keys[nt * 3] = a < b ? a * n + b : b * n + a;
      keys[nt * 3 + 1] = b < c ? b * n + c : c * n + b;
      keys[nt * 3 + 2] = c < a ? c * n + a : a * n + c;
      nt++;
      // Face normal (length is twice the area, so bigger faces count more), turned to face up.
      const pa = (vo + a) * 3, pb = (vo + b) * 3, pc = (vo + c) * 3;
      const ux = pos[pb] - pos[pa], uy = pos[pb + 1] - pos[pa + 1], uz = pos[pb + 2] - pos[pa + 2];
      const wx = pos[pc] - pos[pa], wy = pos[pc + 1] - pos[pa + 1], wz = pos[pc + 2] - pos[pa + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      nrm[pa] += nx; nrm[pa + 1] += ny; nrm[pa + 2] += nz;
      nrm[pb] += nx; nrm[pb + 1] += ny; nrm[pb + 2] += nz;
      nrm[pc] += nx; nrm[pc + 1] += ny; nrm[pc + 2] += nz;
    }
    for (let i = first; i < first + n; i++) {
      const k = i * 3, l = Math.hypot(nrm[k], nrm[k + 1], nrm[k + 2]);
      if (l > 0) { nrm[k] /= l; nrm[k + 1] /= l; nrm[k + 2] /= l; } else { nrm[k] = 0; nrm[k + 1] = 0; nrm[k + 2] = 1; }
    }
    // Triangle edges, each once (the wire view and an optional faint overlay); when selected, the outline: the edges
    // that only one triangle has. Each edge is listed under its lower corner, so a corner's few edges are counted alone.
    const edged = it.edges !== false;
    const startAt = new Int32Array(n + 1);
    for (let k = 0; k < nt * 3; k++) startAt[Math.floor(keys[k] / n) + 1]++;
    for (let i = 0; i < n; i++) startAt[i + 1] += startAt[i];
    const fillAt = startAt.slice(0, n), other = new Int32Array(nt * 3);
    for (let k = 0; k < nt * 3; k++) { const i = Math.floor(keys[k] / n); other[fillAt[i]++] = keys[k] - i * n; }
    if (edged || outline) for (let i = 0; i < n; i++) {
      const lo = startAt[i], hi = startAt[i + 1];
      for (let q = lo + 1; q < hi; q++) { const v = other[q]; let r = q - 1; while (r >= lo && other[r] > v) { other[r + 1] = other[r]; r--; } other[r + 1] = v; }
      for (let q = lo; q < hi;) {
        const j = other[q];
        let count = 1;
        while (q + count < hi && other[q + count] === j) count++;
        q += count;
        const a = (vo + i) * 3, b = (vo + j) * 3;
        if (edged) lines.edges.push(pos[a], pos[a + 1], pos[a + 2], pos[b], pos[b + 1], pos[b + 2], eC, WIDTHS.edge);
        if (outline && count === 1) lines.sel.push(pos[a], pos[a + 1], pos[a + 2], pos[b], pos[b + 1], pos[b + 2], selC, WIDTHS.sel);
      }
    }
    const mpos = pos.subarray(first * 3, (first + n) * 3);
    pickMeshes.push({ id: it.id, pos: mpos, idx: local.slice(0, nt * 3), box: boxOf(mpos) });
    ranges.push({ id: it.id, firstVertex: first, vertexCount: n, firstIndex: firstIdx, indexCount: io - firstIdx });
    vo += n;
  }

  // Contours: minor and major (every fifth interval), from each shape's own list.
  for (const it of list) {
    const cs = Array.isArray(it.shape.contours) ? it.shape.contours : [];
    if (!cs.length) continue;
    const step = contourInterval(cs);
    const minorC = rgba(COLORS3.contour), majorC = rgba(COLORS3.major);
    for (const c of cs) {
      if (!c || !fin(c.z) || !Array.isArray(c.pts)) continue;
      const major = typeof c.major === 'boolean' ? c.major : step > 0 && Math.abs(c.z / (5 * step) - Math.round(c.z / (5 * step))) < 1e-6;
      const g = major ? lines.majors : lines.contours;
      const cc = major ? majorC : minorC, w = major ? WIDTHS.major : WIDTHS.contour;
      for (let i = 1; i < c.pts.length; i++) {
        const a = c.pts[i - 1], b = c.pts[i];
        if (!a || !b || !fin(a.x) || !fin(b.x)) continue;
        g.push(a.x - origin.x, a.y - origin.y, c.z - origin.z, b.x - origin.x, b.y - origin.y, c.z - origin.z, cc, w);
      }
    }
  }

  // Paths: each object's lines and shapes, and the draped curbs. A step with a missing level follows the ground.
  const step = opts.drapeStep > 0 ? opts.drapeStep : drapeStepFor(meshes, B);
  const hasGround = meshes.length > 0 || typeof opts.ground === 'function';
  const pickLines = [];
  const addPath = (id, pts, closed, tag, selected, drape, color = null) => {
    const layer = LAYERS[tag];
    const c = rgba(color || (layer && layer.color) || COLORS3.path), w = (layer && layer.width) || WIDTHS.path;
    const own = segList();
    const ring = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
    let budget = MAX_DRAPE_PTS;
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      if (!a || !b || !fin(a.x) || !fin(a.y) || !fin(b.x) || !fin(b.y)) continue;
      const follow = drape || (!fin(a.z) && !fin(b.z));
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const k = follow && hasGround ? Math.max(1, Math.min(budget, Math.ceil(len / step))) : 1;
      budget = Math.max(1, budget - k);
      let pa = L(a.x, a.y, drape ? groundAt(a.x, a.y) : zAt(a));
      for (let j = 1; j <= k; j++) {
        const t = j / k, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        const z = j === k ? (drape ? groundAt(b.x, b.y) : zAt(b)) : follow ? groundAt(x, y) : 0;
        const pb = L(x, y, z);
        own.push(pa[0], pa[1], pa[2], pb[0], pb[1], pb[2], c, w);
        pa = pb;
      }
    }
    const done = own.done();
    for (let s = 0; s < done.n; s++) {
      const i = s * 6;
      lines.paths.push(done.seg[i], done.seg[i + 1], done.seg[i + 2], done.seg[i + 3], done.seg[i + 4], done.seg[i + 5], c, w);
      if (selected) lines.sel.push(done.seg[i], done.seg[i + 1], done.seg[i + 2], done.seg[i + 3], done.seg[i + 4], done.seg[i + 5], selC, WIDTHS.sel);
    }
    if (id != null && done.n) pickLines.push({ id, seg: done.seg });
  };
  for (const it of list) for (const p of it.shape.paths || []) if (p && Array.isArray(p.pts)) addPath(it.id, p.pts, !!p.closed, p.tag, !!it.selected, false, LAYERS[p.tag] ? null : it.color);
  for (const d of drapes) if (d && Array.isArray(d.pts)) addPath(d.id ?? null, d.pts, !!d.closed, d.tag, !!d.selected, true, d.color);

  // Points, their labels, and grips.
  const points = markList(), labels = [], pickPoints = [];
  const ptC = rgba(COLORS3.point);
  for (const it of list) {
    const own = [];
    for (const p of it.shape.points || []) {
      if (!p || !fin(p.x) || !fin(p.y)) continue;
      const q = L(p.x, p.y, zAt(p));
      points.push(q[0], q[1], q[2], it.selected ? selC : it.color ? rgba(it.color) : ptC, it.selected ? SIZES.pointSelected : SIZES.point);
      own.push(q[0], q[1], q[2]);
      const text = it.labels === false ? '' : [p.label, fin(p.z) ? p.z.toFixed(2) : ''].filter(Boolean).join(' ');
      if (text && labels.length < MAX_LABELS) labels.push({ x: q[0], y: q[1], z: q[2], text });
    }
    // Words stand at their place as a label, and a click on that place takes them.
    for (const t of it.shape.texts || []) {
      if (!t || !fin(t.x) || !fin(t.y)) continue;
      const q = L(t.x, t.y, zAt(t));
      own.push(q[0], q[1], q[2]);
      if (labels.length < MAX_LABELS) labels.push({ x: q[0], y: q[1], z: q[2], text: (t.lines || []).join(' '), color: it.selected ? COLORS3.selection : it.color || undefined });
    }
    if (own.length) pickPoints.push({ id: it.id, pos: new Float32Array(own) });
  }
  const grips = markList(), gripList = [], gripSets = [];
  const gC = rgba(COLORS3.grip);
  for (const it of list) {
    if (!it.selected) continue;
    const gs = Array.isArray(it.grips) ? it.grips : gripsFromShape(it.shape);
    const first = gripList.length;
    const box = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
    gs.forEach((g, index) => {
      if (!g || !fin(g.x) || !fin(g.y)) return;
      const z = zAt(g), q = L(g.x, g.y, z);
      grips.push(q[0], q[1], q[2], gC, SIZES.grip);
      gripList.push({ id: it.id, path: g.path ?? null, index, x: g.x, y: g.y, z, level: fin(g.z) ? g.z : null });
      if (q[0] < box.x0) box.x0 = q[0]; if (q[0] > box.x1) box.x1 = q[0]; if (q[1] < box.y0) box.y0 = q[1]; if (q[1] > box.y1) box.y1 = q[1];
      if (q[2] < box.z0) box.z0 = q[2]; if (q[2] > box.z1) box.z1 = q[2];
    });
    if (gripList.length > first) gripSets.push({ id: it.id, first, count: gripList.length - first, box });
  }

  // A faint ground grid at the lowest level, a little larger than the drawing, about a dozen cells across.
  const size = Math.max(B.x1 - B.x0, B.y1 - B.y0, 10);
  const gs = niceStep(size / 10);
  const half = Math.ceil((size * 0.65) / gs) * gs;
  const gx0 = Math.round(origin.x / gs) * gs - half, gy0 = Math.round(origin.y / gs) * gs - half;
  const lines_ = opts.grid === false ? -1 : Math.round((2 * half) / gs);
  const gMin = rgba(COLORS3.grid), gMaj = rgba(COLORS3.gridMajor), gz = B.z0 - origin.z;
  for (let i = 0; i <= lines_; i++) {
    const x = gx0 + i * gs, y = gy0 + i * gs;
    const mx = Math.round(x / gs) % 5 === 0, my = Math.round(y / gs) % 5 === 0;
    lines.grid.push(x - origin.x, gy0 - origin.y, gz, x - origin.x, gy0 + 2 * half - origin.y, gz, mx ? gMaj : gMin, WIDTHS.grid);
    lines.grid.push(gx0 - origin.x, y - origin.y, gz, gx0 + 2 * half - origin.x, y - origin.y, gz, my ? gMaj : gMin, WIDTHS.grid);
  }

  const out = Object.fromEntries(LINE_GROUPS.map((g) => [g, lines[g].done()]));
  const ptsDone = points.done(), gripsDone = grips.done();
  const radius = 0.5 * Math.hypot(B.x1 - B.x0, B.y1 - B.y0, B.z1 - B.z0);
  return {
    version: ++VERSION,
    origin,
    bounds: { ...B },
    radius,
    grid: { step: gs, level: B.z0 },
    drapeStep: step,
    surf: { pos, nrm, col, idx, vertexCount: nv, indexCount: io, ranges },
    lines: out,
    points: ptsDone,
    grips: { ...gripsDone, list: gripList, sets: gripSets },
    labels,
    marks: { hover: -1, hot: -1 },
    pick: { meshes: pickMeshes, lines: pickLines, points: pickPoints },
    ground: sample,
    // The level a thing with no level is drawn at (x, y in true feet), and the level used where there is no ground.
    levelAt: groundAt,
    base,
    // The levels the surface tint runs between (opts.span for a piece built apart, so it is tinted the same).
    span: { lo: fin(zmin) ? zmin : 0, hi: fin(zmax) ? zmax : 0 },
    counts: {
      verts: nv, tris: io / 3, points: ptsDone.n, grips: gripsDone.n, labels: labels.length,
      ...Object.fromEntries(LINE_GROUPS.map((g) => [g, out[g].n])),
    },
  };
}

/**
 * The lowest and highest level drawn inside a plan box ({x0, y0, x1, y1}, true feet): surface corners, line points and
 * the parts of lines crossing it, points, and the ground (scene.levelAt) at the box's middle and corners, so a window over
 * a few big triangles or over open ground still has its levels. { z0, z1 } in true feet, or null. ZOOM Window and
 * Object frame a box with these, not every level of the drawing.
 */
export function levelsIn(scene, box) {
  if (!scene || !scene.pick || !box || ![box.x0, box.y0, box.x1, box.y1].every(fin)) return null;
  const o = scene.origin;
  const X0 = Math.min(box.x0, box.x1) - o.x, X1 = Math.max(box.x0, box.x1) - o.x;
  const Y0 = Math.min(box.y0, box.y1) - o.y, Y1 = Math.max(box.y0, box.y1) - o.y;
  let lo = Infinity, hi = -Infinity;
  const take = (z) => { if (fin(z)) { if (z < lo) lo = z; if (z > hi) hi = z; } };
  const inside = (x, y) => x >= X0 && x <= X1 && y >= Y0 && y <= Y1;
  for (const m of scene.pick.meshes || []) {
    const b = m.box;
    if (b && (b.x1 < X0 || b.x0 > X1 || b.y1 < Y0 || b.y0 > Y1)) continue;
    for (let i = 0; i + 2 < m.pos.length; i += 3) if (inside(m.pos[i], m.pos[i + 1])) take(m.pos[i + 2]);
  }
  for (const l of scene.pick.lines || []) {
    const g = l.seg;
    for (let i = 0; i + 5 < g.length; i += 6) {
      // The part of the segment inside the box (Liang and Barsky's clip, in plan), its levels at both ends of that part.
      const ax = g[i], ay = g[i + 1], dx = g[i + 3] - ax, dy = g[i + 4] - ay;
      let t0 = 0, t1 = 1, ok = true;
      for (const [p, q] of [[-dx, ax - X0], [dx, X1 - ax], [-dy, ay - Y0], [dy, Y1 - ay]]) {
        if (Math.abs(p) < 1e-12) { if (q < 0) { ok = false; break; } continue; }
        const t = q / p;
        if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
      }
      if (!ok) continue;
      const dz = g[i + 5] - g[i + 2];
      take(g[i + 2] + dz * t0); take(g[i + 2] + dz * t1);
    }
  }
  for (const pt of scene.pick.points || []) for (let i = 0; i + 2 < pt.pos.length; i += 3) if (inside(pt.pos[i], pt.pos[i + 1])) take(pt.pos[i + 2]);
  const levelAt = typeof scene.levelAt === 'function' ? scene.levelAt : null;
  if (levelAt) for (const [x, y] of [[(X0 + X1) / 2, (Y0 + Y1) / 2], [X0, Y0], [X1, Y0], [X0, Y1], [X1, Y1]]) take(levelAt(o.x + x, o.y + y) - o.z);
  if (lo === Infinity) return null;
  return { z0: o.z + lo, z1: o.z + hi };
}

/** Grips when the kind gives none: every point of the shape (its points, its paths' points, its mesh's points). */
function gripsFromShape(shape) {
  const out = [];
  for (const p of shape.points || []) if (p) out.push({ x: p.x, y: p.y, z: p.z });
  for (const path of shape.paths || []) for (const p of (path && path.pts) || []) if (p) out.push({ x: p.x, y: p.y, z: p.z });
  if (shape.mesh && Array.isArray(shape.mesh.pts)) for (const p of shape.mesh.pts) if (p) out.push({ x: p.x, y: p.y, z: p.z });
  return out;
}

/** The contour interval: the smallest gap between the levels given. */
function contourInterval(cs) {
  const zs = [...new Set(cs.map((c) => c && c.z).filter(fin).map((z) => Math.round(z * 1e6) / 1e6))].sort((a, b) => a - b);
  let step = Infinity;
  for (let i = 1; i < zs.length; i++) if (zs[i] - zs[i - 1] > 1e-6) step = Math.min(step, zs[i] - zs[i - 1]);
  return fin(step) ? step : 0;
}

/** Feet between draped points: about half a triangle's size, so a curb follows the ground between them. */
function drapeStepFor(meshes, B) {
  let tris = 0, area = 0;
  for (const { m } of meshes) tris += Math.floor(m.f.length / 3);
  if (!tris) return 10;
  area = Math.max(1, (B.x1 - B.x0) * (B.y1 - B.y0));
  return Math.max(0.5, Math.min(20, 0.5 * Math.sqrt((2 * area) / tris)));
}

function boxOf(pos) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return { x0, y0, z0, x1, y1, z1 };
}
