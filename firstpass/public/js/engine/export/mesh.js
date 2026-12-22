// What the DXF and LandXML writers share about a surface's triangles: the points to write (her own, as she stored them)
// and an exact test of which way three points turn in plan, which checkLandXml uses too. Pure: no DOM, no Node APIs.
//
//   exportMesh(obj, mesh) -> { pts, tris, shift, place(p) }
//     The triangulation (engine/tin.js) snaps the points to a grid: 0.001 ft, which leaves her points as they are, but
//     0.01 ft for points spread wider than about 6.35 miles, 0.1 ft beyond about 63 miles, and so on. A file should hold
//     her points as she stored them, so pts are the object's own points (index for index with mesh.pts) whenever every
//     triangle still turns counterclockwise, exactly, with them. When one would not (a long thin triangle on a very wide
//     surface), the grid's points are kept so the file stays valid, and shift says how far the furthest one is from hers
//     (0 when her own points are written). place(p) gives the written point for a point of the mesh, such as a corner of
//     the outer edge. A mesh that is not made from the object's points (another kind's own) is written as it is.
//   turn(ax, ay, bx, by, cx, cy) -> 1 counterclockwise, -1 clockwise, 0 on one line
//     Each value is a number or the decimal text a file holds; the answer is exact for the decimal numbers as written
//     (a number counts as the shortest text that reads back as it, which is what the writers write). A quick test in
//     floating point settles nearly every case; when the triangle is too thin for that to be sure, the numbers are
//     compared exactly as whole numbers (BigInt), however long and thin the triangle.

const DEC = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;

/** A decimal number's text as a whole number and a power of ten: { m: BigInt, k } for m * 10^k, or null. */
function decimal(v) {
  const s = typeof v === 'string' ? v.trim() : String(v);
  const g = DEC.exec(s);
  if (!g || !(g[2] || g[3])) return null;
  const frac = g[3] || '';
  const digits = (g[2] + frac).replace(/^0+/, '') || '0';
  const k = Number(g[4] || 0) - frac.length;
  if (!Number.isSafeInteger(k)) return null;
  return { m: BigInt(g[1] === '-' ? `-${digits}` : digits), k };
}

/** The sign of (b - a) x (c - a) worked out exactly from the decimal text of the six numbers, or null when a number's
 * text is not a decimal number (or its powers of ten are too far apart to compare). */
function exactTurn(vals) {
  const d = vals.map(decimal);
  if (d.some((x) => !x)) return null;
  let lo = Infinity, hi = -Infinity;
  for (const x of d) { if (x.k < lo) lo = x.k; if (x.k > hi) hi = x.k; }
  if (hi - lo > 1200) return null;
  const [ax, ay, bx, by, cx, cy] = d.map((x) => x.m * 10n ** BigInt(x.k - lo));
  const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return det > 0n ? 1 : det < 0n ? -1 : 0;
}

/** Which way a, b, c turn in plan: 1 counterclockwise, -1 clockwise, 0 on one line (see the head of this file). */
export function turn(ax, ay, bx, by, cx, cy) {
  const v = [ax, ay, bx, by, cx, cy];
  const [x0, y0, x1, y1, x2, y2] = v.map(Number);
  const ux = x1 - x0, uy = y1 - y0, wx = x2 - x0, wy = y2 - y0;
  const l = ux * wy, r = uy * wx, det = l - r;
  // A bound on the error of det: each number read is within a part in 2^53 of its text, and each step rounds once.
  const m = Math.max(Math.abs(x0), Math.abs(y0), Math.abs(x1), Math.abs(y1), Math.abs(x2), Math.abs(y2));
  const bound = 1e-14 * ((Math.abs(ux) + Math.abs(uy) + Math.abs(wx) + Math.abs(wy)) * m + Math.abs(l) + Math.abs(r)) + 1e-28 * m * m;
  if (Number.isFinite(det) && Number.isFinite(bound)) {
    if (det > bound) return 1;
    if (det < -bound) return -1;
  }
  const exact = exactTurn(v);
  if (exact !== null) return exact;
  return det > 0 ? 1 : det < 0 ? -1 : 0;
}

/** A value snapped as the triangulation snaps it, to a grid of 10^-d ft (engine/tin.js gridFor and back). */
const snapTo = (v, d) => (d >= 0 ? Math.round(v * 10 ** d) / 10 ** d : Math.round(v * 10 ** d) * 10 ** -d);

/** The grid (10^-d ft) that turns her point p into the mesh's point q, or null when none does. */
function gridOf(p, q) {
  for (let d = 3; d >= -12; d--) if (snapTo(p.x, d) === q.x && snapTo(p.y, d) === q.y) return d;
  return null;
}

/** The points and triangles an export writes for an object's mesh (see the head of this file). */
export function exportMesh(obj, mesh) {
  const tris = mesh && Array.isArray(mesh.tris) ? mesh.tris : [];
  const grid = mesh && Array.isArray(mesh.pts) ? mesh.pts : [];
  const as = { pts: grid, tris, shift: 0, place: (p) => p };
  const own = obj && Array.isArray(obj.points) ? obj.points : null;
  if (!own || own.length !== grid.length || !tris.length) return as;
  const used = new Uint8Array(grid.length);
  for (const i of tris) used[i] = 1;
  // Her points, if the mesh is made from them: each the same, or snapped to one grid; otherwise the mesh as it is.
  let d = null, most = 0;
  for (let i = 0; i < grid.length; i++) {
    if (!used[i]) continue;
    const p = own[i], q = grid[i];
    if (!p || typeof p.x !== 'number' || typeof p.y !== 'number' || p.z !== q.z) return as;
    if (p.x === q.x && p.y === q.y) continue;
    if (d === null) d = gridOf(p, q);
    if (d === null || snapTo(p.x, d) !== q.x || snapTo(p.y, d) !== q.y) return as;
    most = Math.max(most, Math.abs(p.x - q.x), Math.abs(p.y - q.y));
  }
  if (!most) return as;
  const pts = grid.map((q, i) => (used[i] ? { x: own[i].x, y: own[i].y, z: q.z } : q));
  for (let t = 0; t + 2 < tris.length; t += 3) {
    const a = pts[tris[t]], b = pts[tris[t + 1]], c = pts[tris[t + 2]];
    if (turn(a.x, a.y, b.x, b.y, c.x, c.y) !== 1) return { ...as, shift: Math.max(0.001, Math.round(most * 1000) / 1000), grid: 10 ** -d };
  }
  const byPlace = new Map();
  for (let i = 0; i < grid.length; i++) {
    const key = `${grid[i].x} ${grid[i].y}`;
    if (used[i] && !byPlace.has(key)) byPlace.set(key, pts[i]);
  }
  return { pts, tris, shift: 0, place: (p) => (p ? byPlace.get(`${p.x} ${p.y}`) || p : p) };
}

/** The plain sentence a file and the page give when a surface is written with the grid's points, not hers. */
export function shiftNote(name, em) {
  const step = em.grid >= 1 ? `${em.grid} ft` : `${em.grid.toFixed(Math.max(0, Math.round(-Math.log10(em.grid))))} ft`;
  return `${name} is written with its points to the nearest ${step}, the grid its triangles were worked out on, so every triangle stays valid. The largest move is ${em.shift} ft.`;
}
