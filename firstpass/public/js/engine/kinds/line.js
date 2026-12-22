// The line kind: a line or a polyline through 2 to 2,000 points, open or closed, each point with an optional elevation
// and, where an arc starts there, its bulge (curves.js; docs/design.md, Phase 2).
//   line = { id: 'L1', kind: 'line', name: 'Line 1', points: [{ x, y, z, bulge? }], closed: false, use?: 'right_of_way' }
// use says what a line means to the design beyond being drawn: the right of way the design has to stay inside
// (engine/checks/right-of-way.js), or the path a truck is steered along (engine/truck.js).
import { cleanPoints, cleanBool, cleanChoice, unknownFields, nearOf, objectOf, r3, r7 } from './fields.js';
import { whole } from '../format.js';
import { flatten, segmentsOf, segLength, arcMid, bulgeArc, bulgeThrough } from '../curves.js';

const MAX = 2000;
const POINTS = {
  path: 'points', label: 'Points', unit: 'ft', type: 'points', min: 2, max: MAX, bulge: true,
  help: 'The points in order, each with easting, northing and elevation in feet. An elevation may be left empty.',
};
const CLOSED = {
  path: 'closed', label: 'Closed', unit: null, type: 'bool', min: null, max: null,
  help: 'Yes joins the last point back to the first, making a closed shape.',
  words: { true: 'Closed', false: 'Opened' },   // "Closed Line 1", "Opened Line 1" in the history
};
export const USES = [
  { value: null, label: 'Drawing only' },
  { value: 'right_of_way', label: 'Right of way' },
  { value: 'truck_path', label: 'Truck path' },
];
const USE = {
  path: 'use', label: 'Use as', unit: null, type: 'choice', options: USES, optional: true,
  help: 'Right of way: the design must stay inside this line, and a check says so. Truck path: a truck can be steered along it.',
};

const MID_GRIPS = 200;   // a line with more points shows its vertices only
const xyz = (p) => (Array.isArray(p) ? { x: p[0], y: p[1], z: p[2] ?? null } : p && typeof p === 'object' ? { x: p.x, y: p.y, z: p.z ?? null } : null);
const r2 = (v) => Math.round(v * 100) / 100;
const xyzOf = (p) => ({ x: p.x, y: p.y, z: p.z });
const sameLevel = (pts) => pts.every((p) => p.z === pts[0].z);

const kind = {
  kind: 'line',
  title: 'Polyline',
  plural: 'lines',
  prefix: 'L',
  order: 20,
  fields: [POINTS, CLOSED, USE],
  describe: `A line through 2 to ${whole(MAX)} points in order, each with x (easting), y (northing) and z (elevation) in `
    + 'feet; z may be null. A fourth number of a point is the bulge of an arc from it to the next: the tangent of a quarter '
    + 'of the arc\'s angle, positive to the left. Set closed to true for a closed shape. use may be right_of_way (the '
    + 'design is checked against it) or truck_path.',
  typeName(obj) {
    if (!sameLevel(obj.points)) return '3D Polyline';
    return obj.points.length === 2 && !obj.closed && !obj.points[0].bulge ? 'Line' : 'Polyline';
  },

  create(partial = {}, ctx = {}) {
    const p = objectOf(partial);
    const near = nearOf(ctx);
    let points = p.points === undefined ? [{ x: near.x, y: near.y, z: null }, { x: r3(near.x + 100), y: near.y, z: null }] : p.points;
    const closed = p.closed === undefined ? false : p.closed;
    // A closed shape given with its first point again at the end: the repeat is left out.
    if (closed === true && Array.isArray(points) && points.length > 3) {
      const a = xyz(points[0]), b = xyz(points[points.length - 1]);
      if (a && b && a.x === b.x && a.y === b.y && a.z === b.z) points = points.slice(0, -1);
    }
    return { points, closed, ...(p.use ? { use: p.use } : {}) };
  },

  validate(raw) {
    try {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: null, problems: ['There is no polyline to check.'] };
      const extra = unknownFields(raw, kind);
      if (extra) return { ok: false, value: null, problems: [extra] };
      const pts = cleanPoints(raw.points, { what: 'polyline', min: POINTS.min, max: POINTS.max, withBulge: true });
      const closed = cleanBool(raw.closed, CLOSED, 'the polyline', false);
      const use = cleanChoice(raw.use, USE, 'the polyline');
      const problems = [...pts.problems, ...closed.problems, ...use.problems];
      const arcs = !problems.length && pts.value.some((p) => p.bulge);
      if (!problems.length && closed.value && pts.value.length < 3 && !arcs) problems.push(`A closed shape needs at least 3 points; this one has ${pts.value.length}.`);
      if (problems.length) return { ok: false, value: null, problems };
      // An arc starts at a point and ends at the next, so the last point of an open line has none.
      if (!closed.value) { const last = pts.value[pts.value.length - 1]; delete last.bulge; }
      return { ok: true, value: { points: pts.value, closed: closed.value, ...(use.value ? { use: use.value } : {}) }, problems: [] };
    } catch {
      return { ok: false, value: null, problems: ['That polyline cannot be read.'] };
    }
  },

  shape(obj) {
    const arcs = obj.points.some((p) => p.bulge);
    const pts = arcs ? flatten(obj.points, obj.closed).pts : obj.points.map(xyzOf);
    return { paths: [{ pts, closed: obj.closed, tag: obj.closed ? 'shape' : 'line', ...(arcs ? { verts: obj.points } : {}) }],
      points: [], mesh: null, contours: [] };
  },

  segments: (obj) => segmentsOf(obj.points, obj.closed),

  /** Every point, and the middle of every piece: dragging a middle moves its piece, or bends its arc. */
  grips(obj) {
    const out = obj.points.map((p, i) => ({ path: `points.${i}`, x: p.x, y: p.y, z: p.z }));
    const n = obj.points.length;
    if (n > MID_GRIPS) return out;
    for (let i = 0; i < (obj.closed ? n : n - 1); i++) {
      const a = obj.points[i], b = obj.points[(i + 1) % n];
      if (a.x === b.x && a.y === b.y) continue;
      out.push({ path: `mid.${i}`, ...arcMid(a, b, a.bulge), virtual: 'mid' });
    }
    return out;
  },
  dragGrip(obj, path, P) {
    const i = Number(/^mid\.(\d+)$/.exec(path)[1]), n = obj.points.length, j = (i + 1) % n;
    const a = obj.points[i], b = obj.points[j];
    if (a.bulge) return { points: obj.points.map((p, k) => (k === i ? { ...xyzOf(a), bulge: r7(bulgeThrough(a, P, b)) } : p)) };
    const dx = P.x - (a.x + b.x) / 2, dy = P.y - (a.y + b.y) / 2;
    return { points: obj.points.map((p, k) => (k === i || k === j ? { ...p, x: r3(p.x + dx), y: r3(p.y + dy) } : p)) };
  },
  snaps(obj) {
    const out = obj.points.map((p) => ({ ...xyzOf(p), kind: 'end' }));
    const n = obj.points.length;
    for (let i = 0; i < (obj.closed ? n : n - 1); i++) {
      const a = obj.points[i], b = obj.points[(i + 1) % n];
      out.push({ ...arcMid(a, b, a.bulge), kind: 'mid' });
      const arc = bulgeArc(a, b, a.bulge);
      if (arc) out.push({ x: arc.c.x, y: arc.c.y, z: a.z, kind: 'center' });
    }
    return out;
  },
  transform: (obj, T) => ({ points: obj.points.map((p) => ({ ...T.point(p), ...(p.bulge ? { bulge: T.flip ? -p.bulge : p.bulge } : {}) })) }),

  measures(obj) {
    const pts = obj.points;
    const n = pts.length;
    const o = pts[0];
    const segs = obj.closed ? n : n - 1;
    let plan = 0, along = 0, area = 0, steep = null;
    let allLevels = true, lo = Infinity, hi = -Infinity;
    for (const p of pts) {
      if (p.z === null) allLevels = false;
      else { lo = Math.min(lo, p.z); hi = Math.max(hi, p.z); }
    }
    for (let i = 0; i < segs; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const arc = bulgeArc(a, b, a.bulge);
      const d = arc ? segLength({ type: 'arc', ...arc }) : Math.hypot(b.x - a.x, b.y - a.y);
      plan += d;
      if (a.z !== null && b.z !== null) {
        along += Math.hypot(d, b.z - a.z);
        if (d > 0) steep = Math.max(steep ?? 0, Math.abs(b.z - a.z) / d);
      }
      area += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
      if (arc) area += arc.r * arc.r * (arc.sweep - Math.sin(arc.sweep));
    }
    const only = n === 2 && !obj.closed ? bulgeArc(pts[0], pts[1], pts[0].bulge) : null;
    const out = [
      { id: 'points', label: 'Points', value: n, unit: null },
      { id: 'length', label: obj.closed ? 'Perimeter' : 'Length', value: r3(plan), unit: 'ft' },
    ];
    if (only) out.push({ id: 'radius', label: 'Radius', value: r3(only.r), unit: 'ft' });
    if (allLevels) out.push({ id: 'length3d', label: obj.closed ? 'Perimeter along the slope' : 'Length along the slope', value: r3(along), unit: 'ft' });
    if (obj.closed) out.push({ id: 'area', label: 'Area', value: r2(Math.abs(area) / 2), unit: 'sq ft' });
    out.push(
      { id: 'lowest', label: 'Lowest elevation', value: lo === Infinity ? null : lo, unit: 'ft' },
      { id: 'highest', label: 'Highest elevation', value: hi === -Infinity ? null : hi, unit: 'ft' },
      { id: 'steepest', label: 'Steepest grade', value: steep === null ? null : r2(steep * 100), unit: 'percent' },
    );
    return out;
  },
};

export default kind;
