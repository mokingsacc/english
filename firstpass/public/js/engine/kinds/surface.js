// The surface kind: ground made from 3 to 5,000 points, each with an elevation; the triangles (Delaunay, engine/tin.js) and the
// contour lines are worked out from the points every time and never stored (docs/design.md, Phase 2).
//   surface = { id: 'S1', kind: 'surface', name: 'Surface 1', points: [{ x, y, z }], interval: 1, use?: 'ground',
//     boundary?: [{ x, y }], longest?: 60 }
// use says whether the design is set on it (engine/ground.js). boundary is the outer edge of the ground that is known: triangles
// whose middle lies outside it are left out. longest leaves out the triangles that hang on the edge by a longer side, so points far
// apart along a crooked edge are not joined. Every reader of a surface takes its triangles from surfaceMesh().
// interval is the contour interval in ft (added to the design's fields on 2 Dec 2026: contours need one, and she sets
// it as she would on a surface style). A surface with a lot of relief for its interval draws every 2nd, 5th, 10th ...
// elevation so at most MAX_LEVELS are drawn; shape(obj).interval says which.
import { cleanPoints, cleanNumber, cleanChoice, unknownFields, nearOf, objectOf, r3, COORD } from './fields.js';
import { whole } from '../format.js';
import { triangulate, contours, boundary, trimLong, spans, surfaceMeasures, volumeAbove } from '../tin.js';
import { insideOf } from '../breaklines.js';

const MAX = 5000;
export const MAX_LEVELS = 200;
const POINTS = {
  path: 'points', label: 'Points', unit: 'ft', type: 'points', min: 3, max: MAX,
  help: 'The points the ground is made from, each with easting, northing and elevation in feet.',
};
const INTERVAL = {
  path: 'interval', label: 'Contour interval', unit: 'ft', type: 'number', min: 0.1, max: 100, default: 1,
  help: 'The difference in elevation between contour lines. Every fifth line is a major one.',
};
export const USES = [
  { value: null, label: 'Automatic' },
  { value: 'ground', label: 'Existing ground' },
  { value: 'other', label: 'Drawing only' },
];
const USE = {
  path: 'use', label: 'Use as', unit: null, type: 'choice', options: USES, optional: true,
  help: 'Existing ground: the design is set on this surface, and its cut and fill are counted from it. Automatic: the same, while no other surface is marked as the ground. Drawing only: never.',
};

const BOUNDARY = {
  path: 'boundary', label: 'Outer boundary', unit: 'ft', type: 'points', min: 3, max: 1000, flat: true, optional: true,
  words: { given: 'Gave NAME an outer boundary', taken: 'Took the outer boundary of NAME away', changed: 'Changed the outer boundary of NAME' },
  help: 'The edge of the ground that is known, as easting and northing in feet. The surface stops there.',
};
const LONGEST = {
  path: 'longest', label: 'Maximum triangle length', unit: 'ft', type: 'number', min: 1, max: COORD.max, optional: true,
  help: 'Points along the edge of the surface that are farther apart than this are not joined.',
};

/** A surface's triangles: worked out from its points, less those outside its boundary and the long ones along its edge. */
export function surfaceMesh(obj) {
  let mesh = triangulate(obj.points);
  if (obj.boundary) mesh = insideOf(mesh, [obj.boundary]);
  return obj.longest ? trimLong(mesh, obj.longest) : mesh;
}

const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;

/** The interval the contours are drawn at: the one asked for, or a multiple of it so at most MAX_LEVELS are drawn. */
export function contourStep(interval, lowest, highest) {
  const relief = highest - lowest, asked = interval > 0 ? interval : INTERVAL.default;
  if (!(relief > 0) || !Number.isFinite(relief) || relief / asked <= MAX_LEVELS) return asked;
  for (let k = 1; ; k *= 10) {
    for (const m of [2, 5, 10]) if (relief / (asked * m * k) <= MAX_LEVELS) return r3(asked * m * k);
  }
}

/** A surface's contour lines at every multiple of a step, each fifth one marked as a major one. */
export function contourLines(mesh, every) {
  const major = every * 5;
  return contours(mesh, every).map((c) => ({ ...c, major: Math.abs(c.z / major - Math.round(c.z / major)) < 1e-9 }));
}

const kind = {
  kind: 'surface',
  title: 'Surface',
  plural: 'surfaces',
  prefix: 'S',
  order: 30,
  fields: [POINTS, INTERVAL, USE, BOUNDARY, LONGEST],
  describe: `Ground made from 3 to ${whole(MAX)} points, each with x (easting), y (northing) and z (elevation) in feet; the `
    + 'triangles and contour lines are worked out from them. The design is set on the first surface; use may be ground (this one) '
    + 'or other (never this one). boundary and longest keep it from joining points across ground that is not known.',

  create(partial = {}, ctx = {}) {
    const p = objectOf(partial);
    let points = p.points;
    if (points === undefined) {
      // A flat 100 ft square of 5 by 5 points at elevation 0, centered where she is looking.
      const near = nearOf(ctx);
      points = [];
      for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) points.push({ x: r3(near.x - 50 + 25 * i), y: r3(near.y - 50 + 25 * j), z: 0 });
    }
    return { points, interval: p.interval === undefined || p.interval === null ? INTERVAL.default : p.interval, ...(p.use ? { use: p.use } : {}), ...(p.boundary ? { boundary: p.boundary } : {}), ...(p.longest ? { longest: p.longest } : {}) };
  },

  validate(raw) {
    try {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: null, problems: ['There is no surface to check.'] };
      const extra = unknownFields(raw, kind);
      if (extra) return { ok: false, value: null, problems: [extra] };
      const pts = cleanPoints(raw.points, { what: 'surface', min: POINTS.min, max: POINTS.max, needZ: true });
      const interval = cleanNumber(raw.interval, INTERVAL, 'the surface', INTERVAL.default);
      const use = cleanChoice(raw.use, USE, 'the surface');
      const edge = raw.boundary === undefined || raw.boundary === null ? { value: null, problems: [] } : cleanPoints(raw.boundary, { what: 'boundary', min: BOUNDARY.min, max: BOUNDARY.max });
      const longest = cleanNumber(raw.longest, LONGEST, 'the surface', null);
      const problems = [...pts.problems, ...interval.problems, ...use.problems, ...edge.problems, ...longest.problems];
      const value = { points: pts.value, interval: interval.value, ...(use.value ? { use: use.value } : {}), ...(edge.value ? { boundary: edge.value.map((p) => ({ x: p.x, y: p.y, z: null })) } : {}), ...(longest.value ? { longest: longest.value } : {}) };
      if (!problems.length && !(!value.boundary && !value.longest && spans(value.points)) && !surfaceMesh(value).tris.length) {
        problems.push(triangulate(value.points).tris.length ? 'No ground is left inside that boundary and maximum triangle length.' : 'A surface needs at least 3 points that are not all on one line, and not on top of each other.');
      }
      return problems.length ? { ok: false, value: null, problems } : { ok: true, value, problems: [] };
    } catch {
      return { ok: false, value: null, problems: ['That surface cannot be read.'] };
    }
  },

  shape(obj) {
    const mesh = surfaceMesh(obj);
    const s = surfaceMeasures(mesh);
    const every = contourStep(obj.interval, s.lowest, s.highest);
    const lines = contourLines(mesh, every);
    const paths = boundary(mesh).map((loop) => ({ pts: loop.map((i) => ({ x: mesh.pts[i].x, y: mesh.pts[i].y, z: mesh.pts[i].z })), closed: true, tag: 'boundary' }));
    return { paths, points: [], mesh, contours: lines, interval: every };
  },

  typeName: () => 'TIN Surface',

  grips(obj) {
    return obj.points.map((p, i) => ({ path: `points.${i}`, x: p.x, y: p.y, z: p.z }));
  },
  snaps: (obj) => obj.points.map((p) => ({ x: p.x, y: p.y, z: p.z, kind: 'node' })),
  transform: (obj, T) => ({ points: obj.points.map((p) => T.point(p)), ...(obj.boundary ? { boundary: obj.boundary.map((p) => T.point(p)) } : {}), ...(obj.longest ? { longest: r3(obj.longest * T.scale) } : {}) }),

  props(obj, { shape = null } = {}) {
    const m = Object.fromEntries(kind.measures(obj, shape).map((x) => [x.id, x.value]));
    return [
      { cat: 'Surface style', label: 'Contour interval', value: obj.interval, path: 'interval', type: 'number', min: 0 },
      { cat: 'Statistics', label: 'Number of points', value: m.points, count: true },
      { cat: 'Statistics', label: 'Number of triangles', value: m.triangles, count: true },
      { cat: 'Statistics', label: 'Minimum elevation', value: m.lowest },
      { cat: 'Statistics', label: 'Maximum elevation', value: m.highest },
      { cat: 'Statistics', label: '2D surface area', value: m.planArea, unit: 'sq ft' },
      { cat: 'Statistics', label: '3D surface area', value: m.surfaceArea, unit: 'sq ft' },
      { cat: 'Statistics', label: 'Maximum grade/slope', value: m.steepest, unit: 'percent' },
      { cat: 'Statistics', label: 'Volume above its minimum elevation', value: m.volume, unit: 'cu yd' },
      ...(m.unused ? [{ cat: 'Statistics', label: 'Points on top of another', value: m.unused, count: true }] : []),
      { cat: 'Definition', label: 'Outer boundary', value: obj.boundary ? `${whole(obj.boundary.length)} points` : 'None' },
      { cat: 'Definition', label: 'Maximum triangle length', value: obj.longest ?? null, path: 'longest', type: 'number', min: 0, empty: true },
      { cat: 'Design', label: 'Use as', value: obj.use ?? null, path: 'use', type: 'choice', options: USES },
    ];
  },
  /** shape: the shape already made for this object, so the triangles are not worked out twice. */
  measures(obj, shape = null) {
    const mesh = shape && shape.mesh ? shape.mesh : surfaceMesh(obj);
    const s = surfaceMeasures(mesh);
    const out = [
      { id: 'points', label: 'Points', value: obj.points.length, unit: null },
      { id: 'triangles', label: 'Triangles', value: s.triangles, unit: null },
      { id: 'planArea', label: 'Plan area', value: r2(s.planArea), unit: 'sq ft' },
      { id: 'acres', label: 'Plan area in acres', value: r4(s.planArea / 43560), unit: 'acres' },
      { id: 'surfaceArea', label: 'Surface area', value: r2(s.surfaceArea), unit: 'sq ft' },
      { id: 'lowest', label: 'Minimum elevation', value: s.lowest, unit: 'ft' },
      { id: 'highest', label: 'Maximum elevation', value: s.highest, unit: 'ft' },
      { id: 'steepest', label: 'Steepest slope', value: s.steepest === null ? null : r2(s.steepest * 100), unit: 'percent' },
      { id: 'volume', label: 'Volume above its minimum elevation', value: s.lowest === null ? null : Math.round(volumeAbove(mesh, s.lowest) / 27 * 10) / 10, unit: 'cu yd' },
    ];
    if (mesh.unused.length) out.push({ id: 'unused', label: 'Points left out, on top of another point', value: mesh.unused.length, unit: null });
    return out;
  },
};

export default kind;
