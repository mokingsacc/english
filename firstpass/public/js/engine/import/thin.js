// Fits a surface from a file into a drawing: the part round the roundabout, with few enough points to edit and draw, and the
// difference that makes measured and told. A survey's surface can hold hundreds of thousands of points; a drawing's holds up
// to 5,000. Pure; runs in the page's import worker.
//   fitSurface({ pts, tris }, { near, reach, most, close, step }) -> { ok, error?, points, boundary, from, kept, whole, worst, worstAt, mean, holes, parts }
//     pts, tris   as readLandXmlFile gives them (tris null: Delaunay's own)
//     near, reach the part to keep: every triangle with a corner within reach (ft) of near; without them, all of it
//     most        the most points to keep; close: the difference in elevation (ft) that is let be
//     from, kept  how many points the part had, and how many are left; whole: true when nothing was left out of the part
//     worst       the largest difference in elevation (ft) between the file's surface and the one these points make, looked at in
//                 every corner, the middle of every side and the middle of every triangle; worstAt where, mean the average
//     holes       how many holes inside it are filled in; parts: how many separate pieces were left out (the largest is kept)
// How it chooses: the edge and a coarse grid first, then, round after round, the place in each square of a grid where the file's
// surface and the new one differ most, corners and the middles of sides both, so the line of a curb or a ditch is held.
import { triangulate, sampler, boundary } from '../tin.js';
import { insideOf } from '../breaklines.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
const EDGE_MAX = 900;   // corners of the outer boundary
const ROUNDS = 40;

const areaOf = (loop) => { let a = 0; for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) a += (loop[j].x - loop[0].x) * (loop[i].y - loop[0].y) - (loop[i].x - loop[0].x) * (loop[j].y - loop[0].y); return a / 2; };

/** A closed loop with fewer corners, none of the left out ones farther from it than tol. */
export function fewer(loop, tol) {
  const n = loop.length;
  if (n < 5) return loop;
  let far = 0, fd = -1;
  for (let i = 1; i < n; i++) { const d = Math.hypot(loop[i].x - loop[0].x, loop[i].y - loop[0].y); if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n + 1), at = (i) => loop[i % n], stack = [[0, far], [far, n]];
  keep[0] = keep[far] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(), p = at(a), q = at(b), dx = q.x - p.x, dy = q.y - p.y, L = dx * dx + dy * dy;
    let worst = tol, w = -1;
    for (let i = a + 1; i < b; i++) { const c = at(i), t = L ? Math.max(0, Math.min(1, ((c.x - p.x) * dx + (c.y - p.y) * dy) / L)) : 0, d = Math.hypot(c.x - p.x - dx * t, c.y - p.y - dy * t); if (d > worst) { worst = d; w = i; } }
    if (w > 0) { keep[w] = 1; stack.push([a, w], [w, b]); }
  }
  return loop.filter((_, i) => keep[i]);
}

export function fitSurface({ pts, tris }, { near = null, reach = Infinity, most = 4000, close = 0.05 } = {}) {
  const N = pts.length / 3, all = new Array(N);
  for (let i = 0; i < N; i++) all[i] = { x: r3(pts[i * 3]), y: r3(pts[i * 3 + 1]), z: r3(pts[i * 3 + 2]) };
  let T = tris ? Array.from(tris) : triangulate(all).tris;
  if (!T.length) return { ok: false, error: 'Its points all lie on one line, so there is no surface.' };
  // Every triangle counterclockwise, and none without an area.
  const turned = [];
  for (let t = 0; t < T.length; t += 3) { const a = all[T[t]], b = all[T[t + 1]], c = all[T[t + 2]], s = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); if (s > 1e-9) turned.push(T[t], T[t + 1], T[t + 2]); else if (s < -1e-9) turned.push(T[t], T[t + 2], T[t + 1]); }
  T = turned;
  if (near && Number.isFinite(reach)) {
    const inn = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (Math.hypot(all[i].x - near.x, all[i].y - near.y) <= reach) inn[i] = 1;
    const cut = [];
    for (let t = 0; t < T.length; t += 3) if (inn[T[t]] || inn[T[t + 1]] || inn[T[t + 2]]) cut.push(T[t], T[t + 1], T[t + 2]);
    T = cut;
    if (!T.length) return { ok: false, far: true, error: 'None of it lies near the roundabout.' };
  }
  // Only the points these triangles use, numbered afresh.
  const to = new Int32Array(N).fill(-1), P = [];
  T = T.map((i) => { if (to[i] < 0) { to[i] = P.length; P.push(all[i]); } return to[i]; });
  const mesh = { pts: P, tris: T, unused: [] }, loops = boundary(mesh).map((l) => l.map((i) => P[i])).map((l) => ({ l, a: areaOf(l) })), outer = loops.filter((q) => q.a > 0).sort((a, b) => b.a - a.a);
  if (!outer.length) return { ok: false, error: 'Its triangles do not make a surface.' };
  const parts = outer.length - 1, main = parts ? insideOf(mesh, [outer[0].l]) : mesh, holes = loops.filter((q) => q.a < 0).length;
  const used = [...new Set(main.tris)];

  let edge = outer[0].l;
  for (let tol = 0.01; edge.length > EDGE_MAX; tol *= 2) edge = fewer(outer[0].l, tol);
  const kept = [], at = new Set(), add = (p) => { const k = `${p.x},${p.y}`; if (at.has(k)) return false; at.add(k); kept.push({ x: p.x, y: p.y, z: p.z }); return true; };
  // What is known of the file's surface: its corners, the middles of its sides, and (to measure, not to choose) of its triangles.
  const known = used.map((i) => P[i]), sides = new Set(), middles = [];
  const n = P.length;
  for (let t = 0; t < main.tris.length; t += 3) {
    const v = [main.tris[t], main.tris[t + 1], main.tris[t + 2]].map((i) => P[i]);
    middles.push({ x: (v[0].x + v[1].x + v[2].x) / 3, y: (v[0].y + v[1].y + v[2].y) / 3, z: (v[0].z + v[1].z + v[2].z) / 3 });
    for (let e = 0; e < 3; e++) { const i = main.tris[t + e], j = main.tris[t + ((e + 1) % 3)], k = i < j ? i * n + j : j * n + i; if (!sides.has(k)) { sides.add(k); known.push({ x: r3((P[i].x + P[j].x) / 2), y: r3((P[i].y + P[j].y) / 2), z: r3((P[i].z + P[j].z) / 2) }); } }
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of known) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
  /** The likeliest of these places in each square of a grid with about this many squares, the most telling first. */
  const oneEach = (list, squares, score) => {
    const s = Math.sqrt(Math.max(1, (x1 - x0) * (y1 - y0)) / Math.max(1, squares)), best = new Map();
    for (const p of list) { const v = score(p); if (!(v > 0)) continue; const k = `${Math.floor((p.x - x0) / s)},${Math.floor((p.y - y0) / s)}`, b = best.get(k); if (!b || v > b.v) best.set(k, { p, v }); }
    return [...best.values()].sort((a, b) => b.v - a.v).map((b) => b.p);
  };
  const whole = used.length <= most;
  if (whole) used.forEach((i) => add(P[i]));
  else { edge.forEach(add); for (const p of oneEach(used.map((i) => P[i]), Math.min(400, most / 8), (q) => { const s = Math.sqrt(((x1 - x0) * (y1 - y0)) / Math.min(400, most / 8)); return 1 / (1 + Math.hypot(((q.x - x0) / s) % 1 - 0.5, ((q.y - y0) / s) % 1 - 0.5)); })) if (kept.length < most) add(p); }
  const outline = edge.map((p) => ({ x: p.x, y: p.y }));
  const off = () => { const m = insideOf(triangulate(kept), [outline]), z = sampler(m); return (p) => { const v = z(p.x, p.y); return v === null ? 0 : Math.abs(v - p.z); }; };
  let gap = off(), list = known;
  for (let r = 0; r < ROUNDS && kept.length < most; r++) {
    // Places that were close enough stay out of the next rounds until none is left to add; then all are looked at again.
    const left = list.filter((p) => gap(p) > close), room = most - kept.length;
    if (!left.length) { if (list === known) break; list = known; continue; }
    list = left;
    let more = 0;
    for (const p of oneEach(left, room * (0.5 + r / 3), gap).slice(0, Math.max(60, Math.ceil(room / 3)))) if (kept.length < most && add(p)) more++;
    if (!more) break;
    gap = off();
  }
  let worst = 0, worstAt = null, sum = 0, count = 0;
  for (const list of [known, middles]) for (const p of list) { const d = gap(p); sum += d; count++; if (d > worst) { worst = d; worstAt = { x: p.x, y: p.y }; } }
  // A boundary is only needed where the surface is not simply everything between its points.
  const hull = boundary(triangulate(kept)).map((l) => areaOf(l.map((i) => kept[i]))).reduce((a, b) => a + b, 0), full = Math.abs(areaOf(outline)) > 0.9995 * hull;
  return { ok: true, points: kept, boundary: full ? null : outline, from: used.length, kept: kept.length, whole, worst: r3(worst), worstAt, mean: r3(sum / Math.max(1, count)), holes, parts };
}
