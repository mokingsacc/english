// A sample drawing for the 3D view's demo page (public/dev/view3.html) and its browser test, built here with no engine:
// a 5,000 point surface (100 by 50 points over 400 by 200 ft, falling 2% to the east with a 5 ft mound in the middle),
// its 1 ft contours worked out here by marching triangles, a closed pad outline at a fixed level, an open ditch line
// with no levels (it lies on the ground), six survey points, and a roundabout's three rings draped on the mound. Each
// object has a stand-in for its kind's shape() and grips(), with the same shapes the kinds give (docs/design.md).
//   const objects = fixtureObjects();  shapeOf(obj)  gripsOf(obj)  moveGrip(obj, path, {x, y, z})  drapes()

export const BASE = { x: 6636000, y: 1976700 };   // state plane feet, as on a real job
export const NX = 100, NY = 50, WIDTH = 400, DEPTH = 200;
const MOUND = { x: 200, y: 100, h: 5, sigma: 42 };
const RING = { x: 200, y: 100, radii: [[65, 'curb'], [47, 'island'], [37, 'apron']] };

/** The ground of the sample: 120 ft at the west edge, falling 2% east, plus the mound. x and y are local feet. */
export function groundLevel(x, y) {
  const r2 = (x - MOUND.x) ** 2 + (y - MOUND.y) ** 2;
  return 120 - 0.02 * x + MOUND.h * Math.exp(-r2 / (2 * MOUND.sigma ** 2));
}

/** A small repeatable shake, so the points are not a perfect grid (as surveyed points are not). */
function shake(i) { const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return s - Math.floor(s) - 0.5; }

export function fixtureObjects() {
  const points = [];
  const dx = WIDTH / (NX - 1), dy = DEPTH / (NY - 1);
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const k = j * NX + i;
      const edge = i === 0 || j === 0 || i === NX - 1 || j === NY - 1;
      const x = i * dx + (edge ? 0 : shake(k) * dx * 0.5), y = j * dy + (edge ? 0 : shake(k + 7919) * dy * 0.5);
      points.push({ x: BASE.x + x, y: BASE.y + y, z: Math.round(groundLevel(x, y) * 1000) / 1000 });
    }
  }
  const at = (x, y, z) => ({ x: BASE.x + x, y: BASE.y + y, z });
  return [
    { id: 'S1', kind: 'surface', name: 'Surface 1', points },
    { id: 'L1', kind: 'line', name: 'Pad', closed: true, points: [at(30, 30, 126), at(110, 30, 126), at(110, 80, 126), at(30, 80, 126)] },
    { id: 'L2', kind: 'line', name: 'Ditch', closed: false, points: [at(10, 185, null), at(90, 172, null), at(170, 168, null), at(250, 174, null), at(330, 160, null), at(390, 150, null)] },
    { id: 'P1', kind: 'point', name: 'CP1', at: at(20, 20, 119.62) },
    { id: 'P2', kind: 'point', name: 'CP2', at: at(380, 20, 112.41) },
    { id: 'P3', kind: 'point', name: 'CP3', at: at(380, 180, 112.38) },
    { id: 'P4', kind: 'point', name: 'CP4', at: at(20, 180, 119.55) },
    { id: 'P5', kind: 'point', name: 'Top', at: at(200, 100, 121.0) },
    { id: 'P6', kind: 'point', name: 'Tree', at: at(300, 60, null) },
  ];
}

/** The roundabout's rings as the page would give them: closed polylines with no levels, laid on the ground. */
export function drapes() {
  return RING.radii.map(([r, tag]) => ({
    tag, closed: true,
    pts: Array.from({ length: 96 }, (_, i) => ({ x: BASE.x + RING.x + r * Math.cos((i / 96) * 2 * Math.PI), y: BASE.y + RING.y + r * Math.sin((i / 96) * 2 * Math.PI) })),
  }));
}

let gridTris = null;
/** The triangles of the sample grid (the engine would triangulate; this grid's are fixed). */
export function trisOf() {
  if (gridTris) return gridTris;
  gridTris = [];
  for (let j = 0; j < NY - 1; j++) {
    for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i, b = a + 1, c = a + NX, d = c + 1;
      gridTris.push([a, b, d], [a, d, c]);
    }
  }
  return gridTris;
}

const shapes = new WeakMap();
/** The kind's shape for one object: { paths, points, mesh, contours }. */
export function shapeOf(obj) {
  let s = shapes.get(obj);
  if (s) return s;
  if (obj.kind === 'surface') {
    const tris = trisOf();
    s = { paths: [], points: [], mesh: { pts: obj.points, tris }, contours: contoursOf(obj.points, tris, 1) };
  } else if (obj.kind === 'line') {
    s = { paths: [{ pts: obj.points, closed: !!obj.closed, tag: 'line' }], points: [], mesh: null, contours: [] };
  } else {
    s = { paths: [], points: [{ x: obj.at.x, y: obj.at.y, z: obj.at.z, label: obj.name }], mesh: null, contours: [] };
  }
  shapes.set(obj, s);
  return s;
}

/** The kind's grips: one per point, named by the path whose value is that point. */
export function gripsOf(obj) {
  if (obj.kind === 'point') return [{ path: 'at', ...obj.at }];
  return obj.points.map((p, i) => ({ path: `points.${i}`, x: p.x, y: p.y, z: p.z }));
}

/** A copy of obj with the point at path ('at' or 'points.3') moved to p. */
export function moveGrip(obj, path, p) {
  if (path === 'at') return { ...obj, at: { x: p.x, y: p.y, z: p.z } };
  const i = Number(String(path).split('.')[1]);
  if (!(i >= 0 && i < obj.points.length)) return obj;
  const points = obj.points.slice();
  points[i] = { x: p.x, y: p.y, z: p.z };
  return { ...obj, points };
}

/**
 * Contour lines of a triangulated surface every `interval` ft: [{ z, pts }], each a joined polyline. Marching triangles:
 * a level crosses an edge where one end is below it and the other is not, so every triangle gives none or one piece,
 * and pieces of neighbouring triangles meet on their shared edge.
 */
export function contoursOf(pts, tris, interval = 1) {
  const n = pts.length;
  const byLevel = new Map();
  for (const [a, b, c] of tris) {
    const A = pts[a], B = pts[b], C = pts[c];
    const lo = Math.min(A.z, B.z, C.z), hi = Math.max(A.z, B.z, C.z);
    for (let k = Math.ceil(lo / interval); k * interval <= hi; k++) {
      const z = k * interval;
      const cuts = [];
      for (const [i, j, P, Q] of [[a, b, A, B], [b, c, B, C], [c, a, C, A]]) {
        if ((P.z < z) === (Q.z < z)) continue;
        const t = (z - P.z) / (Q.z - P.z);
        cuts.push({ key: i < j ? i * n + j : j * n + i, p: { x: P.x + (Q.x - P.x) * t, y: P.y + (Q.y - P.y) * t } });
      }
      if (cuts.length !== 2) continue;
      let list = byLevel.get(z);
      if (!list) byLevel.set(z, (list = []));
      list.push({ ka: cuts[0].key, kb: cuts[1].key, pa: cuts[0].p, pb: cuts[1].p });
    }
  }
  const out = [];
  for (const [z, segs] of [...byLevel].sort((p, q) => p[0] - q[0])) for (const line of chain(segs)) out.push({ z, pts: line });
  return out;
}

/** Joins pieces that share an edge into polylines. */
function chain(segs) {
  const by = new Map();
  segs.forEach((s, i) => { for (const k of [s.ka, s.kb]) { const l = by.get(k); if (l) l.push(i); else by.set(k, [i]); } });
  const used = new Uint8Array(segs.length), lines = [];
  const walk = (k, into) => {
    for (;;) {
      const next = (by.get(k) || []).find((j) => !used[j]);
      if (next === undefined) return;
      used[next] = 1;
      const t = segs[next];
      if (t.ka === k) { into.push(t.pb); k = t.kb; } else { into.push(t.pa); k = t.ka; }
    }
  };
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const fwd = [segs[i].pa, segs[i].pb], back = [];
    walk(segs[i].kb, fwd);
    walk(segs[i].ka, back);
    lines.push([...back.reverse(), ...fwd]);
  }
  return lines;
}
