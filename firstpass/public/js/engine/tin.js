// The triangulated ground surface (TIN) maths (docs/design.md, Phase 2): a Delaunay triangulation of points in plan, the
// level at any place, contour lines and the surface's measures. Pure and deterministic, no DOM and no Node APIs, and it
// never throws: points it cannot use are left out and listed.
//
//   triangulate(points) -> mesh = { pts, tris, unused }
//     points  [{ x, y, z }] in state plane feet, levels in feet.
//     pts     a copy of every point, in the same order, so index i in a triangle is points.<i> of the object; x and y to
//             the nearest 0.001 ft (the triangulation's grid, below), which leaves an object's points as they are.
//     tris    a flat list of point indices, three per triangle, each counterclockwise seen from above (x east, y north).
//     unused  the indices no triangle uses: a point within MERGE_FT in plan of an earlier one (the earlier one is kept,
//             with its level), a point without three finite numbers, or every point when they all lie on one line.
//   spans(points) -> whether three of them plainly make a triangle, told in a fraction of the time; false may still be one
//   sample(mesh, x, y) -> the level there, or null outside the triangles. sampler(mesh) -> (x, y) => level, for many
//     samples (it builds a grid of the triangles once). A mesh is never changed after it is made.
//   contours(mesh, interval) -> [{ z, pts: [{ x, y, z }], closed }]  every multiple of interval, joined into polylines,
//     each running with higher ground on its left. A level that only touches the surface at a point draws nothing.
//   boundary(mesh) -> [[index]]  the outer edge as closed loops of point indices, counterclockwise; round a hole, clockwise.
//   surfaceMeasures(mesh) -> { points, triangles, planArea, surfaceArea, lowest, highest, steepest }
//     square feet, feet, and the steepest slope as rise over run (0.02 is 2 percent).
//   volumeAbove(mesh, level) -> cubic feet of the surface above the level.
//
// How it stays exact: the plan coordinates are snapped to a grid of 0.001 ft (objects keep their points to 0.001 ft, so
// for them this changes nothing; points spread wider than about 6 miles take 0.01 ft, and so on) and counted in whole
// grid steps from a local origin in the middle of their box, which keeps every count under 2^24. On such whole numbers
// the orientation test is exact in floating point, and the in-circle test is exact through a filter with an exact
// fallback (each product split into two numbers and summed without rounding). The copy in pts holds the snapped
// coordinates, so every triangle is counterclockwise for exactly the numbers given back.
// The triangulation is Bowyer and Watson's, with ghost triangles outside the hull, inserting the points along a Hilbert
// curve with ties in input order, so the same points in the same order always give the same triangles.

export const MERGE_FT = 0.001;
export const MAX_CONTOUR_LEVELS = 2000;
const GRID = 16777216;          // 2^24: snapped coordinates stay within plus or minus this

const N1 = [1, 2, 0], N2 = [2, 0, 1];   // the next and the one after, round a triangle
const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ---------------------------------------------------------------- triangulate

/** The Delaunay triangulation of points in plan. See the head of this file. */
export function triangulate(points) {
  const list = Array.isArray(points) ? points : [];
  const n = list.length;
  const pts = new Array(n);
  const good = [];
  for (let i = 0; i < n; i++) {
    const p = list[i] !== null && typeof list[i] === 'object' ? list[i] : {};
    const x = finite(p.x), y = finite(p.y), z = finite(p.z);
    pts[i] = { x, y, z };
    if (x !== null && y !== null && z !== null) good.push(i);
  }
  let tris = [];
  if (good.length) {
    try { tris = triangulateGood(pts, good); } catch { tris = []; }
  }
  const used = new Uint8Array(n);
  for (const i of tris) used[i] = 1;
  const unused = [];
  for (let i = 0; i < n; i++) if (!used[i]) unused.push(i);
  return { pts, tris, unused };
}

/**
 * Whether three of the points plainly make a triangle, told without triangulating: the first, the one farthest from it, and the
 * one farthest from the line through those two. false: they may still (points nearly on one line), which triangulate() tells.
 */
export function spans(points) {
  const a = points[0];
  let b = null, far = 0.01, off = 0;
  for (const p of points) { const d = Math.hypot(p.x - a.x, p.y - a.y); if (d > far) { far = d; b = p; } }
  if (!b) return false;
  const ux = (b.x - a.x) / far, uy = (b.y - a.y) / far;
  for (const p of points) off = Math.max(off, Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux));
  return off > 0.01;
}

/**
 * The finest grid of 0.001 ft, 0.01 ft and so on (10^-d ft) that keeps every snapped coordinate within GRID of the middle
 * and every whole number of grid steps exact: {d, scale}.
 */
function gridFor(half, far) {
  let d = 3;
  while (d > -12 && (half * 10 ** d > GRID - 2 || far * 10 ** d > 2 ** 52)) d--;
  return { d, scale: 10 ** d };
}

// Snaps the good points to the grid in place (pts holds the snapped plan coordinates, so the triangles are exactly
// right for the numbers given back), merges near duplicates and triangulates. Returns the flat triangle list.
function triangulateGood(pts, good) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const i of good) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const half = Math.max(maxX - minX, maxY - minY) / 2 + 1;
  const { d, scale } = gridFor(half, Math.max(-minX, maxX, -minY, maxY));
  const back = (K) => (d >= 0 ? K / scale : K * 10 ** -d);
  const K0x = Math.round(((minX + maxX) / 2) * scale), K0y = Math.round(((minY + maxY) / 2) * scale);

  // Leave out a point within MERGE_FT of one kept before it (input order decides which is kept). On the 0.001 ft grid
  // that is the same grid point or the next one along x or y (a step apart diagonally is 0.0014 ft); on a coarser grid,
  // the same grid point.
  const near = MERGE_FT * scale >= 1;
  const n = good.length;
  let size = 16;
  while (size < 2 * n) size *= 2;
  const mask = size - 1, HX = new Int32Array(size), HY = new Int32Array(size), HU = new Uint8Array(size);
  const slot = (X, Y) => {
    let h = (Math.imul(X, 73856093) ^ Math.imul(Y, 19349663)) & mask;
    while (HU[h] && (HX[h] !== X || HY[h] !== Y)) h = (h + 1) & mask;
    return h;
  };
  const has = (X, Y) => HU[slot(X, Y)] === 1;
  const keep = new Int32Array(n), X = new Float64Array(n), Y = new Float64Array(n);
  let m = 0;
  for (const i of good) {
    const kx = Math.round(pts[i].x * scale), ky = Math.round(pts[i].y * scale);
    pts[i].x = back(kx);
    pts[i].y = back(ky);
    const px = kx - K0x, py = ky - K0y;
    if (has(px, py) || (near && (has(px + 1, py) || has(px - 1, py) || has(px, py + 1) || has(px, py - 1)))) continue;
    const h = slot(px, py);
    HU[h] = 1; HX[h] = px; HY[h] = py;
    keep[m] = i; X[m] = px; Y[m] = py; m++;
  }
  if (m < 3) return [];
  const Xm = X.subarray(0, m), Ym = Y.subarray(0, m);
  const local = delaunay(Xm, Ym, hilbertOrder(Xm, Ym));
  for (let k = 0; k < local.length; k++) local[k] = keep[local[k]];
  return local;
}

/** The point indices sorted along a Hilbert curve over their box; ties keep their order. */
function hilbertOrder(X, Y) {
  const m = X.length;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < m; i++) {
    if (X[i] < minX) minX = X[i];
    if (X[i] > maxX) maxX = X[i];
    if (Y[i] < minY) minY = Y[i];
    if (Y[i] > maxY) maxY = Y[i];
  }
  const s = 65535 / (Math.max(maxX - minX, maxY - minY) || 1);
  const keys = new Float64Array(m);
  for (let i = 0; i < m; i++) keys[i] = hilbert(Math.floor((X[i] - minX) * s), Math.floor((Y[i] - minY) * s));
  // The key (under 2^32) and the index packed in one number and sorted as numbers: the index breaks ties.
  let room = 1;
  while (room < m) room *= 2;
  if (room <= 2 ** 21) {
    const packed = new Float64Array(m);
    for (let i = 0; i < m; i++) packed[i] = keys[i] * room + i;
    packed.sort();
    const idx = new Array(m);
    for (let i = 0; i < m; i++) idx[i] = packed[i] % room;
    return idx;
  }
  const idx = new Array(m);
  for (let i = 0; i < m; i++) idx[i] = i;
  return idx.sort((a, b) => keys[a] - keys[b] || a - b);
}

function hilbert(x, y) {
  let d = 0;
  for (let s = 32768; s > 0; s >>= 1) {
    const rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) { x = 65535 - x; y = 65535 - y; }
      const t = x; x = y; y = t;
    }
  }
  return d;
}

// Exact sign of a1*b1 + a2*b2 + a3*b3 for whole numbers under 2^51: each product split into two doubles (Dekker), the six
// summed as a nonoverlapping expansion (Shewchuk's grow-expansion), the sign read from its largest part.
const SPLIT = 134217729;   // 2^27 + 1
const TERMS = new Float64Array(6), EXP = new Float64Array(8), NEXT = new Float64Array(8);
function twoProduct(a, b, k) {
  const x = a * b;
  let c = SPLIT * a;
  const ah = c - (c - a), al = a - ah;
  c = SPLIT * b;
  const bh = c - (c - b), bl = b - bh;
  TERMS[k] = al * bl - (((x - ah * bh) - al * bh) - ah * bl);
  TERMS[k + 1] = x;
}
function exactSign(a1, b1, a2, b2, a3, b3) {
  twoProduct(a1, b1, 0);
  twoProduct(a2, b2, 2);
  twoProduct(a3, b3, 4);
  let hn = 0;
  for (let i = 0; i < 6; i++) {
    let q = TERMS[i], gn = 0;
    for (let j = 0; j < hn; j++) {
      const e = EXP[j], s = q + e, bv = s - q, av = s - bv;
      const err = (q - av) + (e - bv);
      if (err !== 0) NEXT[gn++] = err;
      q = s;
    }
    if (q !== 0 || gn === 0) NEXT[gn++] = q;
    for (let j = 0; j < gn; j++) EXP[j] = NEXT[j];
    hn = gn;
  }
  for (let i = hn - 1; i >= 0; i--) if (EXP[i] !== 0) return EXP[i] > 0 ? 1 : -1;
  return 0;
}

/**
 * Bowyer and Watson on distinct whole-number points, in the order given. Returns a flat list of local indices, three per
 * triangle, counterclockwise; [] when every point lies on one line.
 */
function delaunay(X, Y, order) {
  const m = X.length, G = m;   // G: the ghost vertex, outside the hull
  const orient = (a, b, c) => (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]);
  const inCircle = (a, b, c, d) => {   // > 0 when d is strictly inside the circle through a, b, c (counterclockwise)
    const adx = X[a] - X[d], ady = Y[a] - Y[d], bdx = X[b] - X[d], bdy = Y[b] - Y[d], cdx = X[c] - X[d], cdy = Y[c] - Y[d];
    const al = adx * adx + ady * ady, bl = bdx * bdx + bdy * bdy, cl = cdx * cdx + cdy * cdy;
    const bc = bdx * cdy - cdx * bdy, ca = cdx * ady - adx * cdy, ab = adx * bdy - bdx * ady;
    const t1 = al * bc, t2 = bl * ca, t3 = cl * ab;
    const det = t1 + t2 + t3;
    const bound = 1e-15 * (Math.abs(t1) + Math.abs(t2) + Math.abs(t3));
    if (det > bound) return 1;
    if (det < -bound) return -1;
    return exactSign(al, bc, bl, ca, cl, ab);
  };

  const a0 = order[0], a1 = order[1];
  let a2 = -1;
  for (let k = 2; k < m; k++) if (orient(a0, a1, order[k]) !== 0) { a2 = order[k]; break; }
  if (a2 < 0) return [];

  let cap = 2 * m + 16;
  let tv = new Int32Array(3 * cap), tn = new Int32Array(3 * cap), dead = new Uint8Array(cap), stamp = new Int32Array(cap);
  let count = 0;
  const free = [];
  const grow = () => {
    cap *= 2;
    const v = new Int32Array(3 * cap); v.set(tv); tv = v;
    const nn = new Int32Array(3 * cap); nn.set(tn); tn = nn;
    const d = new Uint8Array(cap); d.set(dead); dead = d;
    const s = new Int32Array(cap); s.set(stamp); stamp = s;
  };
  const make = (a, b, c) => {
    let t;
    if (free.length) t = free.pop();
    else { if (count === cap) grow(); t = count++; }
    const o = 3 * t;
    tv[o] = a; tv[o + 1] = b; tv[o + 2] = c;
    tn[o] = tn[o + 1] = tn[o + 2] = -1;
    dead[t] = 0; stamp[t] = 0;
    return t;
  };
  // Sets t's neighbor across its edge x-y (the one opposite its third vertex).
  const across = (t, x, y, n) => {
    const o = 3 * t, v0 = tv[o], v1 = tv[o + 1];
    tn[o + (v0 !== x && v0 !== y ? 0 : v1 !== x && v1 !== y ? 1 : 2)] = n;
  };
  // Whether p lies in t's circumcircle. A ghost (a, b, G) has the open half plane left of a to b, and the open edge.
  const conflict = (t, p) => {
    const o = 3 * t, a = tv[o], b = tv[o + 1], c = tv[o + 2];
    if (c !== G) return inCircle(a, b, c, p) > 0;
    const s = orient(a, b, p);
    if (s !== 0) return s > 0;
    const dx = X[b] - X[a], dy = Y[b] - Y[a];
    const along = (X[p] - X[a]) * dx + (Y[p] - Y[a]) * dy;
    return along > 0 && along < dx * dx + dy * dy;
  };
  // A triangle whose circumcircle holds p: walk toward p from start; a ghost when p is outside the hull.
  const locate = (start, p) => {
    let t = tv[3 * start + 2] === G ? tn[3 * start + 2] : start;
    const steps = 4 * count + 64;
    for (let s = 0; s < steps; s++) {
      const o = 3 * t;
      let next = -1;
      for (let j = 0, e = s % 3; j < 3; j++, e = N1[e]) {
        if (orient(tv[o + N1[e]], tv[o + N2[e]], p) < 0) { next = tn[o + e]; break; }
      }
      if (next < 0) return t;
      if (tv[3 * next + 2] === G) return next;
      t = next;
    }
    for (let t2 = 0; t2 < count; t2++) if (!dead[t2] && conflict(t2, p)) return t2;
    return -1;
  };

  let b0 = a0, b1 = a1, b2 = a2;
  if (orient(b0, b1, b2) < 0) { const s = b1; b1 = b2; b2 = s; }
  const t0 = make(b0, b1, b2);
  const g0 = make(b1, b0, G), g1 = make(b2, b1, G), g2 = make(b0, b2, G);
  across(t0, b0, b1, g0); across(g0, b0, b1, t0);
  across(t0, b1, b2, g1); across(g1, b1, b2, t0);
  across(t0, b2, b0, g2); across(g2, b2, b0, t0);
  across(g0, b0, G, g2); across(g2, b0, G, g0);
  across(g0, b1, G, g1); across(g1, b1, G, g0);
  across(g1, b2, G, g2); across(g2, b2, G, g1);

  const startAt = new Int32Array(m + 1), endAt = new Int32Array(m + 1);
  const cav = [], bu = [], bv = [], bn = [], made = [];
  let last = t0, now = 0;
  for (let k = 0; k < m; k++) {
    const p = order[k];
    if (p === b0 || p === b1 || p === b2) continue;
    const t = locate(last, p);
    if (t < 0) continue;
    now++;
    cav.length = 0; bu.length = 0; bv.length = 0; bn.length = 0; made.length = 0;
    cav.push(t);
    stamp[t] = now;
    for (let i = 0; i < cav.length; i++) {
      const c = cav[i], o = 3 * c;
      for (let e = 0; e < 3; e++) {
        const nb = tn[o + e];
        if (stamp[nb] === now) continue;
        if (conflict(nb, p)) { stamp[nb] = now; cav.push(nb); } else { bu.push(tv[o + N1[e]]); bv.push(tv[o + N2[e]]); bn.push(nb); }
      }
    }
    for (const c of cav) { dead[c] = 1; free.push(c); }
    let real = -1;
    for (let i = 0; i < bu.length; i++) {
      const u = bu[i], v = bv[i];
      const t2 = u === G ? make(v, p, G) : v === G ? make(p, u, G) : make(u, v, p);
      if (real < 0 && u !== G && v !== G) real = t2;
      made.push(t2);
      startAt[u] = t2; endAt[v] = t2;
      across(t2, u, v, bn[i]); across(bn[i], u, v, t2);
    }
    for (let i = 0; i < made.length; i++) {
      across(made[i], bv[i], p, startAt[bv[i]]);
      across(made[i], p, bu[i], endAt[bu[i]]);
    }
    last = real >= 0 ? real : made[0];
  }

  const out = [];
  for (let t = 0; t < count; t++) if (!dead[t] && tv[3 * t + 2] !== G) out.push(tv[3 * t], tv[3 * t + 1], tv[3 * t + 2]);
  return out;
}

// ---------------------------------------------------------------- reading a mesh

const partsOf = (mesh) => {
  const pts = mesh && Array.isArray(mesh.pts) ? mesh.pts : [];
  const tris = mesh && Array.isArray(mesh.tris) && mesh.tris.length % 3 === 0 ? mesh.tris : [];
  return { pts, tris };
};

/** The level of the surface at (x, y), or null outside it (or for a broken mesh). */
const SAMPLERS = new WeakMap();
export function sample(mesh, x, y) {
  if (!mesh || typeof mesh !== 'object') return null;
  let at = SAMPLERS.get(mesh);
  if (!at) { at = sampler(mesh); SAMPLERS.set(mesh, at); }
  return at(x, y);
}

/** A function (x, y) -> level or null, with the triangles put in a grid once, for sampling many places. */
export function sampler(mesh) {
  const { pts, tris } = partsOf(mesh);
  const nt = tris.length / 3;
  if (!nt) return () => null;
  const o = pts[tris[0]];
  const ox = o.x, oy = o.y;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const i of tris) {
    const lx = pts[i].x - ox, ly = pts[i].y - oy;
    if (lx < minX) minX = lx;
    if (lx > maxX) maxX = lx;
    if (ly < minY) minY = ly;
    if (ly > maxY) maxY = ly;
  }
  const side = Math.max(1, Math.ceil(Math.sqrt(nt)));
  const cw = (maxX - minX) / side || 1, ch = (maxY - minY) / side || 1;
  const cellOf = (v, lo, size) => Math.min(side - 1, Math.max(0, Math.floor((v - lo) / size)));
  const buckets = Array.from({ length: side * side }, () => []);
  for (let t = 0; t < nt; t++) {
    const a = pts[tris[3 * t]], b = pts[tris[3 * t + 1]], c = pts[tris[3 * t + 2]];
    const x0 = cellOf(Math.min(a.x, b.x, c.x) - ox, minX, cw), x1 = cellOf(Math.max(a.x, b.x, c.x) - ox, minX, cw);
    const y0 = cellOf(Math.min(a.y, b.y, c.y) - oy, minY, ch), y1 = cellOf(Math.max(a.y, b.y, c.y) - oy, minY, ch);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) buckets[j * side + i].push(t);
  }
  const slackX = (maxX - minX) * 1e-12 + 1e-9, slackY = (maxY - minY) * 1e-12 + 1e-9;
  return (x, y) => {
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    const px = x - ox, py = y - oy;
    if (px < minX - slackX || px > maxX + slackX || py < minY - slackY || py > maxY + slackY) return null;
    for (const t of buckets[cellOf(py, minY, ch) * side + cellOf(px, minX, cw)]) {
      const a = pts[tris[3 * t]], b = pts[tris[3 * t + 1]], c = pts[tris[3 * t + 2]];
      const ax = a.x - ox, ay = a.y - oy, bx = b.x - ox, by = b.y - oy, cx = c.x - ox, cy = c.y - oy;
      const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (!(d > 0)) continue;
      const wa = (bx - px) * (cy - py) - (by - py) * (cx - px);
      const wb = (px - ax) * (cy - ay) - (py - ay) * (cx - ax);
      const wc = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
      const eps = -1e-9 * d;
      if (wa < eps || wb < eps || wc < eps) continue;
      if (wb === 0 && wc === 0) return a.z;
      if (wa === 0 && wc === 0) return b.z;
      if (wa === 0 && wb === 0) return c.z;
      return a.z + (wb * (b.z - a.z) + wc * (c.z - a.z)) / d;
    }
    return null;
  };
}

/** The level lines at every multiple of interval, joined into polylines with higher ground on their left. */
export function contours(mesh, interval) {
  const { pts, tris } = partsOf(mesh);
  if (!tris.length || typeof interval !== 'number' || !(interval > 0) || !Number.isFinite(interval)) return [];
  let lo = Infinity, hi = -Infinity;
  for (const i of tris) { const z = pts[i].z; if (z < lo) lo = z; if (z > hi) hi = z; }
  const k0 = Math.floor(lo / interval), k1 = Math.ceil(hi / interval);
  if (!Number.isFinite(k0) || !Number.isFinite(k1) || k1 - k0 > MAX_CONTOUR_LEVELS) return [];
  const nL = k1 - k0 + 1;
  const levelOf = (k) => Math.round(k * interval * 1e9) / 1e9;
  const levels = new Float64Array(nL);
  for (let k = k0; k <= k1; k++) levels[k - k0] = levelOf(k);

  // Each triangle crosses a run of levels (lowest < L <= highest); its pieces are numbered in that order.
  const nT = tris.length / 3;
  const kFirst = new Int32Array(nT), first = new Int32Array(nT + 1);
  for (let t = 0; t < nT; t++) {
    const z0 = pts[tris[3 * t]].z, z1 = pts[tris[3 * t + 1]].z, z2 = pts[tris[3 * t + 2]].z;
    const tlo = Math.min(z0, z1, z2), thi = Math.max(z0, z1, z2);
    let ka = Math.max(k0, Math.floor(tlo / interval)), kb = Math.min(k1, Math.ceil(thi / interval));
    while (ka <= kb && !(levels[ka - k0] > tlo)) ka++;
    while (kb >= ka && !(levels[kb - k0] <= thi)) kb--;
    kFirst[t] = ka;
    first[t + 1] = first[t] + (kb >= ka ? kb - ka + 1 : 0);
  }
  const ns = first[nT];
  if (!ns) return [];

  // The pieces in flat arrays: level, the half edge it ends on, its two ends.
  const sl = new Int32Array(ns), sUp = new Int32Array(ns);
  const sax = new Float64Array(ns), say = new Float64Array(ns), sbx = new Float64Array(ns), sby = new Float64Array(ns);
  // Where level L crosses edge i-j, worked out from the lower index so both triangles get the very same numbers.
  let cx = 0, cy = 0;
  const cross = (i, j, L) => {
    const a = i < j ? pts[i] : pts[j], b = i < j ? pts[j] : pts[i];
    const t = (L - a.z) / (b.z - a.z);
    cx = a.x + t * (b.x - a.x);
    cy = a.y + t * (b.y - a.y);
  };
  for (let t = 0; t < nT; t++) {
    const o = 3 * t, v0 = tris[o], v1 = tris[o + 1], v2 = tris[o + 2];
    const z0 = pts[v0].z, z1 = pts[v1].z, z2 = pts[v2].z;
    for (let s = first[t], k = kFirst[t]; s < first[t + 1]; s++, k++) {
      const L = levels[k - k0];
      // Going round the triangle: the edge that goes down through L starts the piece, the edge that goes up ends it,
      // so the higher ground is on the piece's left.
      const b0 = z0 < L, b1 = z1 < L, b2 = z2 < L;
      if (!b0 && b1) cross(v0, v1, L); else if (!b1 && b2) cross(v1, v2, L); else cross(v2, v0, L);
      sax[s] = cx; say[s] = cy;
      let up;
      if (b0 && !b1) { up = 0; cross(v0, v1, L); } else if (b1 && !b2) { up = 1; cross(v1, v2, L); } else { up = 2; cross(v2, v0, L); }
      sbx[s] = cx; sby[s] = cy;
      sl[s] = k - k0;
      sUp[s] = o + up;
    }
  }

  // Join: the piece after s lies in the triangle across the edge s ends on, at the same level.
  const twin = twins(tris);
  const next = new Int32Array(ns).fill(-1), hasPrev = new Uint8Array(ns), done = new Uint8Array(ns);
  for (let s = 0; s < ns; s++) {
    const h = twin[sUp[s]];
    if (h < 0) continue;
    const t2 = (h - h % 3) / 3, k = sl[s] + k0;
    const s2 = first[t2] + (k - kFirst[t2]);
    if (k >= kFirst[t2] && s2 < first[t2 + 1]) { next[s] = s2; hasPrev[s2] = 1; }
  }
  // The pieces of each level, in the order they were made.
  const counts = new Int32Array(nL + 1);
  for (let s = 0; s < ns; s++) counts[sl[s] + 1]++;
  for (let l = 0; l < nL; l++) counts[l + 1] += counts[l];
  const byLevel = new Int32Array(ns), fill = counts.slice(0, nL);
  for (let s = 0; s < ns; s++) byLevel[fill[sl[s]]++] = s;

  const out = [];
  const walk = (first, closed, L) => {
    const line = [{ x: sax[first], y: say[first], z: L }];
    let px = sax[first], py = say[first];
    for (let s = first; s >= 0 && !done[s]; s = next[s]) {
      done[s] = 1;
      if (sbx[s] !== px || sby[s] !== py) { px = sbx[s]; py = sby[s]; line.push({ x: px, y: py, z: L }); }
    }
    if (closed && line.length > 1) {
      const f = line[0], l = line[line.length - 1];
      if (f.x === l.x && f.y === l.y) line.pop();
    }
    if (line.length >= 2) out.push({ z: L, pts: line, closed: closed && line.length >= 3 });
  };
  for (let l = 0; l < nL; l++) {
    const L = levels[l];
    for (let i = counts[l]; i < counts[l + 1]; i++) { const s = byLevel[i]; if (!hasPrev[s] && !done[s]) walk(s, false, L); }
    for (let i = counts[l]; i < counts[l + 1]; i++) { const s = byLevel[i]; if (!done[s]) walk(s, true, L); }
  }
  return out;
}

/**
 * Each half edge's twin: half edge 3t + e runs from tris[3t + e] to the next corner of triangle t; its twin runs back
 * along the same edge in the triangle beside it, or is -1 on the outer edge.
 */
function twins(tris) {
  const H = tris.length;
  let size = 16;
  while (size < 2 * H) size *= 2;
  const mask = size - 1, KA = new Int32Array(size), KB = new Int32Array(size), KV = new Int32Array(size).fill(-1);
  const slot = (a, b) => {
    let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) & mask;
    while (KV[h] >= 0 && (KA[h] !== a || KB[h] !== b)) h = (h + 1) & mask;
    return h;
  };
  for (let h = 0; h < H; h++) {
    const a = tris[h], b = tris[h - h % 3 + N1[h % 3]], s = slot(a, b);
    KA[s] = a; KB[s] = b; KV[s] = h;
  }
  const tw = new Int32Array(H);
  for (let h = 0; h < H; h++) tw[h] = KV[slot(tris[h - h % 3 + N1[h % 3]], tris[h])];
  return tw;
}

/** The edge of the triangles as closed loops of point indices: the ground on the left, so counterclockwise round the outside. */
export function boundary(mesh) {
  const { tris } = partsOf(mesh), tw = twins(tris), seen = new Uint8Array(tris.length), loops = [];
  const after = (h) => h - h % 3 + N1[h % 3];
  for (let s = 0; s < tris.length; s++) {
    if (tw[s] >= 0 || seen[s]) continue;
    const loop = [];
    // From an edge with nothing beside it, round its end from triangle to triangle to the next such edge: where two
    // parts of the surface only touch at a point, each keeps to its own side.
    for (let h = s; !seen[h];) {
      seen[h] = 1;
      loop.push(tris[h]);
      h = after(h);
      while (tw[h] >= 0) h = after(tw[h]);
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

/** The mesh without the triangles that hang on its outer edge by a side longer than this (ft), one after another inward. */
export function trimLong(mesh, longest) {
  const { pts, tris } = partsOf(mesh), tw = twins(tris), gone = new Uint8Array(tris.length / 3), queue = [];
  const long = (h) => { const a = pts[tris[h]], b = pts[tris[h - h % 3 + N1[h % 3]]]; return Math.hypot(b.x - a.x, b.y - a.y) > longest; };
  for (let h = 0; h < tris.length; h++) if (tw[h] < 0 && long(h)) queue.push(h);
  while (queue.length) {
    const h = queue.pop(), t = (h - h % 3) / 3;
    if (gone[t]) continue;
    gone[t] = 1;
    for (let e = 0; e < 3; e++) { const k = tw[3 * t + e]; if (k >= 0 && !gone[(k - k % 3) / 3] && long(k)) queue.push(k); }
  }
  return { pts, tris: tris.filter((_, h) => !gone[(h - h % 3) / 3]), unused: mesh.unused };
}

/** Plan and surface area (sq ft), lowest and highest level (ft), steepest slope (rise over run), counts. */
export function surfaceMeasures(mesh) {
  const { pts, tris } = partsOf(mesh);
  const out = { points: 0, triangles: tris.length / 3, planArea: 0, surfaceArea: 0, lowest: null, highest: null, steepest: null };
  if (!tris.length) return out;
  const used = new Set(tris);
  out.points = used.size;
  let lo = Infinity, hi = -Infinity, steep = 0;
  for (const i of used) { const z = pts[i].z; if (z < lo) lo = z; if (z > hi) hi = z; }
  for (let t = 0; t < tris.length; t += 3) {
    const a = pts[tris[t]], b = pts[tris[t + 1]], c = pts[tris[t + 2]];
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    out.planArea += nz / 2;
    out.surfaceArea += Math.sqrt(nx * nx + ny * ny + nz * nz) / 2;
    if (nz > 0) steep = Math.max(steep, Math.sqrt(nx * nx + ny * ny) / nz);
  }
  out.lowest = lo; out.highest = hi; out.steepest = steep;
  return out;
}

/** The volume between the surface and a level, where the surface is above it (cu ft). */
export function volumeAbove(mesh, level) {
  const { pts, tris } = partsOf(mesh);
  if (!tris.length || typeof level !== 'number' || !Number.isFinite(level)) return 0;
  let v = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = pts[tris[t]], b = pts[tris[t + 1]], c = pts[tris[t + 2]];
    const area = ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
    const h = [a.z - level, b.z - level, c.z - level].sort((p, q) => q - p);
    v += area * meanAbove(h[0], h[1], h[2]);
  }
  return v;
}

// The mean over a triangle of max(h, 0), h linear with corner values p >= q >= r.
function meanAbove(p, q, r) {
  if (r >= 0) return (p + q + r) / 3;
  if (p <= 0) return 0;
  if (q <= 0) return (p * p * p) / (3 * (p - q) * (p - r));
  return (p + q + r) / 3 + (-r * r * r) / (3 * (q - r) * (p - r));
}
