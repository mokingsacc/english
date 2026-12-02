// Shared checks for the kinds' fields (public/js/engine/kinds/): a point, a list of points, a number, a yes or no and the
// unknown fields, each refused in plain words with the label and unit, and never throwing. Not a kind itself: the kinds
// are listed in kinds/index.js. Every coordinate and level is kept to 0.001 ft, so the stored text stays short and a
// shift by a whole number of thousandths of a foot can always be taken back exactly.
import { paramFor } from '../roundabout/params.js';
import { whole } from '../format.js';

/** Eastings and northings: the same range as the roundabout's centre. Levels: below sea level to above any summit. */
export const COORD = { min: paramFor('center.x').min, max: paramFor('center.x').max };
export const LEVEL = { min: -1000, max: 20000 };
export const COMMON = ['id', 'kind', 'name'];   // the keys every object has besides its kind's fields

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
const range = (label, whose, lim, v, unit = 'ft') =>
  `${label} of ${whose} must be between ${whole(lim.min)} and ${whole(lim.max)} ${unit}; ${ft(v)} ${unit} is outside that range.`;

/**
 * One point, given as {x, y, z} or [x, y, z]: { value: {x, y, z}, problems }. needZ: the level must be a number (a
 * surface); otherwise a missing level is kept as null.
 */
export function cleanPoint(raw, whose, { needZ = false } = {}) {
  let x, y, z;
  if (Array.isArray(raw)) [x, y, z] = raw;
  else if (raw !== null && typeof raw === 'object') ({ x, y, z } = raw);
  else return { value: null, problems: [`Give ${whose} as x (easting), y (northing) and z (level), in feet.`] };
  const problems = [];
  const coord = (v, label) => {
    if (!isNum(v)) { problems.push(`${label} of ${whose} must be a number in ft.`); return null; }
    if (v < COORD.min || v > COORD.max) { problems.push(range(label, whose, COORD, v)); return null; }
    return r3(v);
  };
  const cx = coord(x, 'Easting'), cy = coord(y, 'Northing');
  let cz = null;
  if (z === undefined || z === null) {
    if (needZ) problems.push(`Level of ${whose} must be a number in ft. Every point of a surface needs a level.`);
  } else if (!isNum(z)) problems.push(`Level of ${whose} must be a number in ft${needZ ? '' : ', or left empty'}.`);
  else if (z < LEVEL.min || z > LEVEL.max) problems.push(range('Level', whose, LEVEL, z));
  else cz = r3(z);
  return { value: problems.length ? null : { x: cx, y: cy, z: cz }, problems };
}

/**
 * A list of points: { value: [{x, y, z}], problems }. At most three points' problems are spelled out, then a count.
 * what: the kind's title in lower case ("surface"), for the count sentences.
 */
export function cleanPoints(raw, { what, min, max, needZ = false }) {
  if (!Array.isArray(raw)) return { value: null, problems: [`The points of a ${what} must be a list, each point with x, y and z in feet.`] };
  if (raw.length < min) return { value: null, problems: [`A ${what} needs at least ${whole(min)} points; this one has ${whole(raw.length)}.`] };
  if (raw.length > max) return { value: null, problems: [`A ${what} has at most ${whole(max)} points; this one has ${whole(raw.length)}.`] };
  const value = new Array(raw.length);
  const problems = [];
  let bad = 0;
  for (let i = 0; i < raw.length; i++) {
    const p = cleanPoint(raw[i], pointWords(i), { needZ });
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

/** The fields raw has that the kind does not: a sentence naming the first and listing the kind's fields, or null. */
export function unknownFields(raw, kind) {
  const known = new Set([...COMMON, ...kind.fields.map((f) => f.path)]);
  const extra = Object.keys(raw).filter((k) => !known.has(k));
  if (!extra.length) return null;
  const names = kind.fields.map((f) => f.path);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `A ${kind.title.toLowerCase()} has no field called "${String(extra[0]).slice(0, 30)}". Its field${names.length === 1 ? ' is' : 's are'} ${list}.`;
}

/** Where a new object goes when none is given: ctx.near, a point {x, y} in state plane feet, or the origin. */
export function nearOf(ctx) {
  const n = ctx && ctx.near;
  return n && isNum(n.x) && isNum(n.y) ? { x: r3(n.x), y: r3(n.y) } : { x: 0, y: 0 };
}

/** A plain object to read fields from: raw itself, or {} for anything else. */
export const objectOf = (raw) => (raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});
