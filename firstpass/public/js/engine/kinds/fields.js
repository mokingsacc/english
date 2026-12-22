// Shared checks for the kinds' fields (public/js/engine/kinds/): a point, a list of points, a number, a yes or no, a
// choice, a text and the unknown fields, each refused in plain words with the label and unit, and never throwing. Not a
// kind itself: the kinds are listed in kinds/index.js. Every coordinate and elevation is kept to 0.001 ft, so the stored
// text stays short and a shift by a whole number of thousandths of a foot can always be taken back exactly.
//
// A field's type (kind.fields[].type): 'point', 'points' (with bulge: true a point may carry the bulge of the arc that
// starts there, curves.js; with radius: true the radius of the curve that rounds the corner there, alignment.js; with flat: true its points
// never have an elevation of their own),
// 'number', 'bool', 'text', 'choice' (options: [{ value, label }], null for none), 'profile' (profile.js). A field
// marked optional is left out of the stored object while it is empty, so a drawing from before it reads the same.
import { paramFor } from '../roundabout/params.js';
import { whole } from '../format.js';

/** Eastings and northings: the same range as the roundabout's center. Elevations: below sea level to above any summit. */
export const COORD = { min: paramFor('center.x').min, max: paramFor('center.x').max };
export const LEVEL = { min: -1000, max: 20000 };
export const RADIUS_MAX = 1000000;                       // ft: the largest radius of a road curve
export const BULGE_MAX = 1000;                           // a sweep within half a degree of a whole turn
export const COMMON = ['id', 'kind', 'name', 'layer'];   // the keys an object has besides its kind's fields

/** To the nearest 0.001 ft. */
export const r3 = (v) => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};

/** A number as she reads it: up to three decimals, no trailing zeros, no thousands separators ("6638894.89", "102.5"). */
export const ft = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(r3(v)) : String(v));

/** "point 4": in her words the points count from 1, so points.3 is point 4. */
export const pointWords = (i) => `point ${i + 1}`;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** A bulge as kept: to ten million, small enough that a 1,000 ft chord's arc keeps its place to a thousandth of a foot. */
export const r7 = (v) => { const r = Math.round(v * 1e7) / 1e7; return r === 0 ? 0 : r; };
/** "A" or "An" before a word. */
export const aOrAn = (word) => (/^[aeiou]/i.test(word) ? 'An' : 'A');
const range = (label, whose, lim, v, unit = 'ft') =>
  `${label} of ${whose} must be between ${whole(lim.min)} and ${whole(lim.max)} ${unit}; ${ft(v)} ${unit} is outside that range.`;

/**
 * One point, given as {x, y, z} or [x, y, z]: { value: {x, y, z}, problems }. needZ: the elevation must be a number (a
 * surface); otherwise a missing one is kept as null. withBulge or withRadius: a fourth value, bulge or radius, is kept
 * when it is not 0.
 */
export function cleanPoint(raw, whose, { needZ = false, withBulge = false, withRadius = false } = {}) {
  let x, y, z, bulge, radius;
  if (Array.isArray(raw)) [x, y, z, bulge] = raw;
  else if (raw !== null && typeof raw === 'object') ({ x, y, z, bulge, radius } = raw);
  else return { value: null, problems: [`Give ${whose} as x (easting), y (northing) and z (elevation), in feet.`] };
  const problems = [];
  const coord = (v, label) => {
    if (!isNum(v)) { problems.push(`${label} of ${whose} must be a number in ft.`); return null; }
    if (v < COORD.min || v > COORD.max) { problems.push(range(label, whose, COORD, v)); return null; }
    return r3(v);
  };
  const cx = coord(x, 'Easting'), cy = coord(y, 'Northing');
  let cz = null;
  if (z === undefined || z === null) {
    if (needZ) problems.push(`Elevation of ${whose} must be a number in ft. Every point of a surface needs an elevation.`);
  } else if (!isNum(z)) problems.push(`Elevation of ${whose} must be a number in ft${needZ ? '' : ', or left empty'}.`);
  else if (z < LEVEL.min || z > LEVEL.max) problems.push(range('Elevation', whose, LEVEL, z));
  else cz = r3(z);
  let cb = 0;
  if (!withRadius && bulge !== undefined && bulge !== null && bulge !== 0) {
    if (!withBulge) problems.push(`${whose.charAt(0).toUpperCase()}${whose.slice(1)} cannot have a bulge: only the points of a polyline can.`);
    else if (!isNum(bulge) || Math.abs(bulge) > BULGE_MAX) problems.push(`Bulge of ${whose} must be a number between -${BULGE_MAX} and ${BULGE_MAX}: the tangent of a quarter of the arc's angle, positive to the left.`);
    else cb = r7(bulge);
  }
  let cr = 0;
  if (withRadius && Array.isArray(raw)) { radius = bulge; }
  if (radius !== undefined && radius !== null && radius !== 0) {
    if (!withRadius) problems.push(`${whose.charAt(0).toUpperCase()}${whose.slice(1)} cannot have a radius: only the points of an alignment can.`);
    else if (!isNum(radius) || radius < 0 || radius > RADIUS_MAX) problems.push(`Radius at ${whose} must be a number from 0 to ${whole(RADIUS_MAX)} ft; 0 is no curve.`);
    else cr = r3(radius);
  }
  return { value: problems.length ? null : { x: cx, y: cy, z: cz, ...(cb ? { bulge: cb } : {}), ...(cr ? { radius: cr } : {}) }, problems };
}

/**
 * A list of points: { value: [{x, y, z}], problems }. At most three points' problems are spelled out, then a count.
 * what: the kind's title in lower case ("surface"), for the count sentences.
 */
export function cleanPoints(raw, { what, min, max, needZ = false, withBulge = false, withRadius = false }) {
  const a = aOrAn(what);
  if (!Array.isArray(raw)) return { value: null, problems: [`The points of ${a.toLowerCase()} ${what} must be a list, each point with x, y and z in feet.`] };
  if (raw.length < min) return { value: null, problems: [`${a} ${what} needs at least ${whole(min)} points; this one has ${whole(raw.length)}.`] };
  if (raw.length > max) return { value: null, problems: [`${a} ${what} has at most ${whole(max)} points; this one has ${whole(raw.length)}.`] };
  const value = new Array(raw.length);
  const problems = [];
  let bad = 0;
  for (let i = 0; i < raw.length; i++) {
    const p = cleanPoint(raw[i], pointWords(i), { needZ, withBulge, withRadius });
    if (p.problems.length) {
      bad++;
      if (bad <= 3) problems.push(...p.problems);
    } else value[i] = p.value;
  }
  if (bad > 3) problems.push(`${whole(bad - 3)} more point${bad - 3 === 1 ? ' has' : 's have'} problems too.`);
  return { value: problems.length ? null : value, problems };
}

/** A number field within its min and max: { value, problems }. A missing value takes fallback when one is given. */
export function cleanNumber(raw, field, whose, fallback = undefined) {
  if ((raw === undefined || raw === null) && fallback !== undefined) return { value: fallback, problems: [] };
  if (!isNum(raw)) return { value: null, problems: [`${field.label} of ${whose} must be a number${field.unit ? ` in ${field.unit}` : ''}.`] };
  if (raw < field.min || raw > field.max) {
    return { value: null, problems: [`${field.label} of ${whose} must be between ${ft(field.min)} and ${ft(field.max)} ${field.unit}; ${ft(raw)} ${field.unit} is outside that range.`] };
  }
  return { value: r3(raw), problems: [] };
}

/** A yes or no field: { value, problems }. A missing value takes fallback. */
export function cleanBool(raw, field, whose, fallback = false) {
  if (raw === undefined || raw === null) return { value: fallback, problems: [] };
  if (typeof raw !== 'boolean') return { value: null, problems: [`${field.label} of ${whose} must be true or false.`] };
  return { value: raw, problems: [] };
}

/** One of a field's options, by its value: { value, problems }. A missing one takes fallback (null for none). */
export function cleanChoice(raw, field, whose, fallback = null) {
  if (raw === undefined || raw === null || raw === '') return { value: fallback, problems: [] };
  const o = field.options.find((x) => x.value === raw) || field.options.find((x) => typeof raw === 'string' && x.label.toLowerCase() === raw.trim().toLowerCase());
  if (o) return { value: o.value, problems: [] };
  const names = field.options.filter((x) => x.value !== null).map((x) => x.value);
  return { value: null, problems: [`${field.label} of ${whose} must be one of ${names.join(', ')}, or left empty.`] };
}

/** A text field, one or more lines: { value, problems }. Control characters go, except the ends of lines. */
export function cleanTextField(raw, field, whose) {
  if (typeof raw !== 'string') return { value: null, problems: [`${field.label} of ${whose} must be text.`] };
  const s = raw.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/^\n+|\n+$/g, '');
  if (!s.trim()) return { value: null, problems: [`${field.label} of ${whose} cannot be empty.`] };
  if (s.length > field.max) return { value: null, problems: [`${field.label} of ${whose} can be at most ${field.max} characters.`] };
  return { value: s, problems: [] };
}

/**
 * A point's three rows for the property sheet (kind.props, objects.js propsOf): "Center X", "Center Y", "Center Z", each
 * with the path that changes it (none when path is null: a figure, not a field).
 */
export function pointProps(cat, word, path, p, { names = ['X', 'Y', 'Z'], needZ = false } = {}) {
  return ['x', 'y', 'z'].map((c, i) => ({ cat, label: `${word ? `${word} ` : ''}${names[i]}`, value: p[c] ?? null, type: c === 'z' && !needZ ? 'elevation' : 'number', ...(path ? { path: `${path}.${c}` } : {}) }));
}

/** The fields raw has that the kind does not: a sentence naming the first and listing the kind's fields, or null. */
export function unknownFields(raw, kind) {
  const known = new Set([...COMMON, ...kind.fields.map((f) => f.path)]);
  const extra = Object.keys(raw).filter((k) => !known.has(k));
  if (!extra.length) return null;
  const names = kind.fields.map((f) => f.path);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${aOrAn(kind.title)} ${kind.title.toLowerCase()} has no field called "${String(extra[0]).slice(0, 30)}". Its field${names.length === 1 ? ' is' : 's are'} ${list}.`;
}

/** Where a new object goes when none is given: ctx.near, a point {x, y} in state plane feet, or the origin. */
export function nearOf(ctx) {
  const n = ctx && ctx.near;
  return n && isNum(n.x) && isNum(n.y) ? { x: r3(n.x), y: r3(n.y) } : { x: 0, y: 0 };
}

/** A plain object to read fields from: raw itself, or {} for anything else. */
export const objectOf = (raw) => (raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});
