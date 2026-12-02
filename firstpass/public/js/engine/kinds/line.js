// The line kind: a polyline through 2 to 2,000 points, open or closed into a shape, each point with an optional level
// (docs/design.md, Phase 2).
//   line = { id: 'L1', kind: 'line', name: 'Line 1', points: [{ x, y, z }], closed: false }   z in ft or null
import { cleanPoints, cleanBool, unknownFields, nearOf, objectOf, r3 } from './fields.js';
import { whole } from '../format.js';

const MAX = 2000;
const POINTS = {
  path: 'points', label: 'Points', unit: 'ft', type: 'points', min: 2, max: MAX,
  help: 'The points in order, each with easting, northing and level in feet. A level may be left empty.',
};
const CLOSED = {
  path: 'closed', label: 'Closed', unit: null, type: 'bool', min: null, max: null,
  help: 'Yes joins the last point back to the first, making a closed shape.',
  words: { true: 'Closed', false: 'Opened' },   // "Closed Line 1", "Opened Line 1" in the history
};

const xyz = (p) => (Array.isArray(p) ? { x: p[0], y: p[1], z: p[2] ?? null } : p && typeof p === 'object' ? { x: p.x, y: p.y, z: p.z ?? null } : null);
const r2 = (v) => Math.round(v * 100) / 100;

const kind = {
  kind: 'line',
  title: 'Line',
  plural: 'lines',
  prefix: 'L',
  order: 20,
  fields: [POINTS, CLOSED],
  describe: `A line through 2 to ${whole(MAX)} points in order, each with x (easting), y (northing) and z (level) in `
    + 'feet; z may be null. Set closed to true for a closed shape, such as a pad, a parcel or a building outline.',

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
    return { points, closed };
  },

  validate(raw) {
    try {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: null, problems: ['There is no line to check.'] };
      const extra = unknownFields(raw, kind);
      if (extra) return { ok: false, value: null, problems: [extra] };
      const pts = cleanPoints(raw.points, { what: 'line', min: POINTS.min, max: POINTS.max });
      const closed = cleanBool(raw.closed, CLOSED, 'the line', false);
      const problems = [...pts.problems, ...closed.problems];
      if (!problems.length && closed.value && pts.value.length < 3) problems.push(`A closed shape needs at least 3 points; this one has ${pts.value.length}.`);
      return problems.length ? { ok: false, value: null, problems } : { ok: true, value: { points: pts.value, closed: closed.value }, problems: [] };
    } catch {
      return { ok: false, value: null, problems: ['That line cannot be read.'] };
    }
  },

  shape(obj) {
    return { paths: [{ pts: obj.points.map((p) => ({ x: p.x, y: p.y, z: p.z })), closed: obj.closed, tag: obj.closed ? 'shape' : 'line' }],
      points: [], mesh: null, contours: [] };
  },

  grips(obj) {
    return obj.points.map((p, i) => ({ path: `points.${i}`, x: p.x, y: p.y, z: p.z }));
  },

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
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      plan += d;
      if (a.z !== null && b.z !== null) {
        along += Math.hypot(d, b.z - a.z);
        if (d > 0) steep = Math.max(steep ?? 0, Math.abs(b.z - a.z) / d);
      }
      area += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
    }
    const out = [
      { id: 'points', label: 'Points', value: n, unit: null },
      { id: 'length', label: obj.closed ? 'Perimeter' : 'Length', value: r3(plan), unit: 'ft' },
    ];
    if (allLevels) out.push({ id: 'length3d', label: obj.closed ? 'Perimeter along the slope' : 'Length along the slope', value: r3(along), unit: 'ft' });
    if (obj.closed) out.push({ id: 'area', label: 'Area', value: r2(Math.abs(area) / 2), unit: 'sq ft' });
    out.push(
      { id: 'lowest', label: 'Lowest level', value: lo === Infinity ? null : lo, unit: 'ft' },
      { id: 'highest', label: 'Highest level', value: hi === -Infinity ? null : hi, unit: 'ft' },
      { id: 'steepest', label: 'Steepest grade', value: steep === null ? null : r2(steep * 100), unit: 'percent' },
    );
    return out;
  },
};

export default kind;
