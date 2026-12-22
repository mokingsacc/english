// The arc kind: a center, a radius and two directions from the center, in degrees counterclockwise from east, as the CAD
// original gives them; the arc runs counterclockwise from start to end.
//   arc = { id: 'A1', kind: 'arc', name: 'Arc 1', center: { x, y, z }, radius: 120, start: 30, end: 95 }
import { cleanPoint, cleanNumber, unknownFields, nearOf, objectOf, pointProps, r3 } from './fields.js';
import { RADIUS } from './circle.js';
import { arcAt, arcThrough, flattenArc } from '../curves.js';
import { DEG, TAU, wrap2Pi } from '../geom.js';

const CENTER = {
  path: 'center', label: 'Center', unit: 'ft', type: 'point', min: null, max: null,
  help: 'Easting, northing and elevation of the center in feet. The elevation may be left empty.',
};
const angle = (path, label, def) => ({ path, label, unit: 'degrees', type: 'number', min: -360, max: 360, default: def, help: 'Degrees counterclockwise from east.' });
const START = angle('start', 'Start angle', 0);
const END = angle('end', 'End angle', 90);

const r2 = (v) => Math.round(v * 100) / 100;
/** An angle as kept: 0 up to 360 degrees, to a millionth. */
const turn = (d) => { const a = Math.round((((d % 360) + 360) % 360) * 1e6) / 1e6; return a >= 360 ? 0 : a; };
/** The arc as curves.js has it. A start and an end the same make a whole circle. */
export function arcOf(obj) {
  const sweep = wrap2Pi((obj.end - obj.start) * DEG);
  return { c: { x: obj.center.x, y: obj.center.y }, r: obj.radius, a0: obj.start * DEG, sweep: sweep < 1e-9 ? TAU : sweep };
}
/** The kind's fields for an arc of curves.js, whichever way it turns. */
export function arcFields(arc, z = null) {
  const a = arc.a0 / DEG, b = (arc.a0 + arc.sweep) / DEG;
  const [start, end] = arc.sweep >= 0 ? [a, b] : [b, a];
  return { center: { x: r3(arc.c.x), y: r3(arc.c.y), z }, radius: r3(arc.r), start: turn(start), end: turn(end) };
}

const kind = {
  kind: 'arc',
  title: 'Arc',
  plural: 'arcs',
  prefix: 'A',
  order: 21,
  fields: [CENTER, RADIUS, START, END],
  describe: 'An arc: center with x, y and z (or null), radius in feet, and start and end in degrees counterclockwise from east; it runs counterclockwise from start to end.',
  typeName: () => 'Arc',

  create(partial = {}, ctx = {}) {
    const p = objectOf(partial);
    const near = nearOf(ctx);
    return { center: p.center === undefined ? { x: near.x, y: near.y, z: null } : p.center, radius: p.radius === undefined ? RADIUS.default : p.radius,
      start: p.start === undefined ? START.default : p.start, end: p.end === undefined ? END.default : p.end };
  },

  validate(raw) {
    try {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: null, problems: ['There is no arc to check.'] };
      const extra = unknownFields(raw, kind);
      if (extra) return { ok: false, value: null, problems: [extra] };
      const c = cleanPoint(raw.center, 'the center of the arc');
      const r = cleanNumber(raw.radius, RADIUS, 'the arc');
      const s = cleanNumber(raw.start, START, 'the arc'), e = cleanNumber(raw.end, END, 'the arc');
      const problems = [...c.problems, ...r.problems, ...s.problems, ...e.problems];
      return problems.length ? { ok: false, value: null, problems } : { ok: true, value: { center: c.value, radius: r.value, start: turn(raw.start), end: turn(raw.end) }, problems: [] };
    } catch {
      return { ok: false, value: null, problems: ['That arc cannot be read.'] };
    }
  },

  shape(obj) {
    const a = arcOf(obj);
    return { paths: [{ pts: flattenArc(a, obj.center.z), closed: false, tag: 'curve', arc: { ...a, z: obj.center.z } }], points: [], mesh: null, contours: [] };
  },
  segments(obj) {
    const a = arcOf(obj);
    return [{ type: 'arc', a: arcAt(a, 0), b: arcAt(a, 1), i: 0, ...a }];
  },

  grips(obj) {
    const a = arcOf(obj), z = obj.center.z;
    return [...[0, 0.5, 1].map((t, i) => ({ path: ['from.0', 'mid.0', 'to.0'][i], ...arcAt(a, t), z, virtual: t === 0.5 ? 'mid' : 'end' })),
      { path: 'center', x: obj.center.x, y: obj.center.y, z }];
  },
  /** An end dragged keeps the other end and the middle; the middle dragged keeps both ends. */
  dragGrip(obj, path, P) {
    const a = arcOf(obj);
    const p = [arcAt(a, 0), arcAt(a, 0.5), arcAt(a, 1)];
    p[{ 'from.0': 0, 'mid.0': 1, 'to.0': 2 }[path]] = P;
    const next = arcThrough(...p);
    return next && next.r <= RADIUS.max && next.r >= RADIUS.min ? arcFields(next, obj.center.z) : {};
  },
  snaps(obj) {
    const a = arcOf(obj), z = obj.center.z;
    return [{ ...arcAt(a, 0), z, kind: 'end' }, { ...arcAt(a, 0.5), z, kind: 'mid' }, { ...arcAt(a, 1), z, kind: 'end' }, { x: obj.center.x, y: obj.center.y, z, kind: 'center' }];
  },
  bounds: (obj) => flattenArc(arcOf(obj), obj.center.z),
  transform(obj, T) {
    const s = T.angle(obj.start), e = T.angle(obj.end);
    return { center: T.point(obj.center), radius: r3(obj.radius * T.scale), start: turn(T.flip ? e : s), end: turn(T.flip ? s : e) };
  },

  props(obj) {
    const a = arcOf(obj), z = obj.center.z, g = 'Geometry';
    return [
      ...pointProps(g, 'Start', null, { ...arcAt(a, 0), z }),
      ...pointProps(g, 'Center', 'center', obj.center),
      ...pointProps(g, 'End', null, { ...arcAt(a, 1), z }),
      { cat: g, label: 'Radius', value: obj.radius, path: 'radius', type: 'number', min: 0 },
      { cat: g, label: 'Start angle', value: obj.start, path: 'start', type: 'number', unit: 'degrees' },
      { cat: g, label: 'End angle', value: obj.end, path: 'end', type: 'number', unit: 'degrees' },
      { cat: g, label: 'Total angle', value: a.sweep / DEG, unit: 'degrees' },
      { cat: g, label: 'Arc length', value: a.r * a.sweep },
      { cat: g, label: 'Area', value: (a.r * a.r * (a.sweep - Math.sin(a.sweep))) / 2 },
    ];
  },
  measures(obj) {
    const a = arcOf(obj);
    return [
      { id: 'radius', label: 'Radius', value: obj.radius, unit: 'ft' },
      { id: 'length', label: 'Arc length', value: r3(a.r * a.sweep), unit: 'ft' },
      { id: 'total', label: 'Total angle', value: r2(a.sweep / DEG), unit: 'degrees' },
      { id: 'chord', label: 'Chord', value: r3(2 * a.r * Math.abs(Math.sin(a.sweep / 2))), unit: 'ft' },
    ];
  },
};

export default kind;
