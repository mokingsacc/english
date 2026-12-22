// A hole cut in a surface (engine/tin.js) along a closed line, as the 3D view needs it: the ground with the finished
// surface's own ground taken out, so a road in a cut is not hidden under the ground it was cut from.
//
//   cutHole(mesh, loop) -> { pts, tris, unused }
//     mesh   any triangles, { pts: [{ x, y, z }], tris: [three indices per triangle] }; it is not changed
//     loop   [{ x, y, z? }], a closed line; what lies inside it is taken out
//     pts    the mesh's own points first, by their own numbers, then the ones made along the line
// Only the triangles the line runs through are made again, each inside its own three corners, so everything else stays
// exactly as it was. Along the line a point takes the line's own elevation where that is within CLOSE of the surface, so
// the two meet with no gap to see through; further off, as where a slope never reached the ground, it keeps the surface's.

import { triangulate } from './tin.js';
import { withBreaklines, insideOf, isInside } from './breaklines.js';

const CLOSE = 0.5;               // ft
const GRID = 1000;               // the triangulation's own grid: places nearer than this are one place

export function cutHole(mesh, loop) {
  const { pts, tris } = mesh, n = loop ? loop.length : 0;
  if (!tris || !tris.length || n < 3) return { pts, tris, unused: mesh.unused || [] };
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
  for (const p of loop) { X0 = Math.min(X0, p.x); X1 = Math.max(X1, p.x); Y0 = Math.min(Y0, p.y); Y1 = Math.max(Y1, p.y); }
  // The line's pieces by the band of y they cross, so a triangle asks only the ones beside it.
  const bands = Math.max(1, Math.min(256, Math.round(Math.sqrt(n) * 4))), tall = (Y1 - Y0) / bands || 1, band = (y) => Math.max(0, Math.min(bands - 1, Math.floor((y - Y0) / tall)));
  const inBand = Array.from({ length: bands }, () => []);
  for (let k = 0; k < n; k++) { const a = loop[k], b = loop[(k + 1) % n]; for (let i = band(Math.min(a.y, b.y)); i <= band(Math.max(a.y, b.y)); i++) inBand[i].push(k); }

  const outPts = pts.slice(), out = [];
  const asked = new Int32Array(n).fill(-1);
  for (let t = 0; t < tris.length; t += 3) {
    const ids = [tris[t], tris[t + 1], tris[t + 2]], [a, b, c] = ids.map((i) => pts[i]);
    const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), y0 = Math.min(a.y, b.y, c.y), y1 = Math.max(a.y, b.y, c.y);
    if (x1 <= X0 || x0 >= X1 || y1 <= Y0 || y0 >= Y1) { out.push(...ids); continue; }
    const pieces = [];
    for (let i = band(y0); i <= band(y1); i++) for (const k of inBand[i]) {
      if (asked[k] === t) continue;
      asked[k] = t;
      const p = loop[k], q = loop[(k + 1) % n];
      if (Math.max(p.x, q.x) < x0 || Math.min(p.x, q.x) > x1 || Math.max(p.y, q.y) < y0 || Math.min(p.y, q.y) > y1) continue;
      const s = within(p, q, a, b, c);
      if (s) pieces.push([p, q, ...s]);
    }
    if (!pieces.length) { if (!isInside(loop, (a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3)) out.push(...ids); continue; }
    // This one triangle again, with the line's pieces as edges of it.
    const D = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const level = (x, y) => { const f = ((x - a.x) * (c.y - a.y) - (y - a.y) * (c.x - a.x)) / D, g = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / D; return a.z + (b.z - a.z) * f + (c.z - a.z) * g; };
    const local = [], number = [], known = new Map();
    const place = (x, y, z, id) => {
      const key = `${Math.round((x - a.x) * GRID)},${Math.round((y - a.y) * GRID)}`;
      let i = known.get(key);
      if (i === undefined) { i = local.length; local.push({ x, y, z }); number.push(id); known.set(key, i); }
      return i;
    };
    ids.forEach((id, k) => place([a, b, c][k].x, [a, b, c][k].y, [a, b, c][k].z, id));
    const runs = [];
    for (const [p, q, from, to] of pieces) {
      const end = (f) => { const x = p.x + (q.x - p.x) * f, y = p.y + (q.y - p.y) * f, g = level(x, y), z = p.z + (q.z - p.z) * f; return place(x, y, Math.abs(z - g) <= CLOSE ? z : g, -1); };
      const i = end(from), j = end(to);
      if (i !== j) runs.push([i, j]);
    }
    const made = withBreaklines(triangulate(local), runs), kept = insideOf(made, [loop]).tris, gone = new Set();
    for (let k = 0; k < kept.length; k += 3) gone.add(`${kept[k]},${kept[k + 1]},${kept[k + 2]}`);
    for (let k = 0; k < made.tris.length; k += 3) {
      const three = [made.tris[k], made.tris[k + 1], made.tris[k + 2]];
      if (gone.has(three.join())) continue;
      for (const i of three) { if (number[i] < 0) { number[i] = outPts.length; outPts.push(local[i]); } out.push(number[i]); }
    }
  }
  return { pts: outPts, tris: out, unused: mesh.unused || [] };
}

/** The part of p to q inside the triangle a, b, c (counterclockwise), as the two shares of the way along it, or null. */
function within(p, q, a, b, c) {
  let from = 0, to = 1;
  for (const [u, v] of [[a, b], [b, c], [c, a]]) {
    const side = (r) => (v.x - u.x) * (r.y - u.y) - (v.y - u.y) * (r.x - u.x), s = side(p), e = side(q);
    if (s < 0 && e < 0) return null;
    if (s < 0) from = Math.max(from, s / (s - e)); else if (e < 0) to = Math.min(to, s / (s - e));
    if (from >= to) return null;
  }
  return Math.hypot(q.x - p.x, q.y - p.y) * (to - from) > 1e-6 ? [from, to] : null;
}
