// The circle kind: a center with an optional elevation, and a radius.
//   circle = { id: 'C1', kind: 'circle', name: 'Circle 1', center: { x, y, z }, radius: 65 }
import { cleanPoint, cleanNumber, unknownFields, nearOf, objectOf, pointProps, r3 } from './fields.js';
import { flattenArc } from '../curves.js';
import { TAU } from '../geom.js';

const CENTER = {
  path: 'center', label: 'Center', unit: 'ft', type: 'point', min: null, max: null,
  help: 'Easting, northing and elevation of the center in feet. The elevation may be left empty.',
};
export const RADIUS = { path: 'radius', label: 'Radius', unit: 'ft', type: 'number', min: 0.01, max: 100000, default: 50, help: 'From the center to the line.' };
const QUADS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const r2 = (v) => Math.round(v * 100) / 100;

const kind = {
  kind: 'circle',
  title: 'Circle',
  plural: 'circles',
  prefix: 'C',
  order: 22,
  fields: [CENTER, RADIUS],
  describe: 'A circle: center with x (easting), y (northing) and z (elevation, or null), and radius, in feet.',
  typeName: () => 'Circle',

  create(partial = {}, ctx = {}) {
    const p = objectOf(partial);
    const near = nearOf(ctx);
    return { center: p.center === undefined ? { x: near.x, y: near.y, z: null } : p.center, radius: p.radius === undefined ? RADIUS.default : p.radius };
  },

  validate(raw) {
    try {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: null, problems: ['There is no circle to check.'] };
      const extra = unknownFields(raw, kind);
      if (extra) return { ok: false, value: null, problems: [extra] };
      const c = cleanPoint(raw.center, 'the center of the circle');
      const r = cleanNumber(raw.radius, RADIUS, 'the circle');
      const problems = [...c.problems, ...r.problems];
      return problems.length ? { ok: false, value: null, problems } : { ok: true, value: { center: c.value, radius: r.value }, problems: [] };
    } catch {
      return { ok: false, value: null, problems: ['That circle cannot be read.'] };
    }
  },

  shape(obj) {
    const c = { x: obj.center.x, y: obj.center.y };
    return { paths: [{ pts: flattenArc({ c, r: obj.radius }, obj.center.z), closed: true, tag: 'curve', circle: { c, r: obj.radius, z: obj.center.z } }], points: [], mesh: null, contours: [] };
  },
  segments(obj) {
    const c = { x: obj.center.x, y: obj.center.y }, p = { x: c.x + obj.radius, y: c.y };
    return [{ type: 'arc', a: p, b: p, i: 0, c, r: obj.radius, a0: 0, sweep: TAU }];
  },

  grips(obj) {
    const c = obj.center;
    return [{ path: 'center', x: c.x, y: c.y, z: c.z },
      ...QUADS.map(([dx, dy], i) => ({ path: `quad.${i}`, x: c.x + dx * obj.radius, y: c.y + dy * obj.radius, z: c.z, virtual: 'quadrant' }))];
  },
  dragGrip: (obj, path, P) => ({ radius: Math.max(RADIUS.min, r3(Math.hypot(P.x - obj.center.x, P.y - obj.center.y))) }),
  snaps(obj) {
    const c = obj.center;
    return [{ x: c.x, y: c.y, z: c.z, kind: 'center' }, ...QUADS.map(([dx, dy]) => ({ x: c.x + dx * obj.radius, y: c.y + dy * obj.radius, z: c.z, kind: 'quadrant' }))];
  },
  bounds: (obj) => QUADS.map(([dx, dy]) => ({ x: obj.center.x + dx * obj.radius, y: obj.center.y + dy * obj.radius, z: obj.center.z })),
  transform: (obj, T) => ({ center: T.point(obj.center), radius: r3(obj.radius * T.scale) }),

  props: (obj) => [
    ...pointProps('Geometry', 'Center', 'center', obj.center),
    { cat: 'Geometry', label: 'Radius', value: obj.radius, path: 'radius', type: 'number', min: 0 },
    { cat: 'Geometry', label: 'Diameter', value: 2 * obj.radius, type: 'number', min: 0, to: (v) => ({ radius: r3(v / 2) }) },
    { cat: 'Geometry', label: 'Circumference', value: TAU * obj.radius, type: 'number', min: 0, to: (v) => ({ radius: r3(v / TAU) }) },
    { cat: 'Geometry', label: 'Area', value: Math.PI * obj.radius * obj.radius, type: 'number', min: 0, to: (v) => ({ radius: r3(Math.sqrt(v / Math.PI)) }) },
  ],
  measures(obj) {
    return [
      { id: 'radius', label: 'Radius', value: obj.radius, unit: 'ft' },
      { id: 'diameter', label: 'Diameter', value: r3(2 * obj.radius), unit: 'ft' },
      { id: 'length', label: 'Circumference', value: r3(TAU * obj.radius), unit: 'ft' },
      { id: 'area', label: 'Area', value: r2(Math.PI * obj.radius * obj.radius), unit: 'sq ft' },
    ];
  },
};

export default kind;
