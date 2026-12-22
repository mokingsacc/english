// The connector's description of the kinds of object, built from the kinds registry (public/js/engine/kinds/) every time
// it is read, so a kind added there is offered to Claude with no edit to the connector: the kinds with their describe
// text and fields (add_objects), the paths into an object (change_objects), and the schema of one new object.
import { KINDS } from '../engine.js';
import { OBJECT_LIMITS } from '../../../public/js/app/object-ops.js';

const commas = v => (Number.isFinite(v) && Math.abs(v) >= 1000 ? String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : String(v));
const list = (items, word = 'and') => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`);

/** One field in words: its path, its label when that says more, its range and unit. */
export function fieldText(f) {
  const unit = f.unit ? ` ${f.unit}` : '';
  const label = f.label && f.label.toLowerCase() !== String(f.path).toLowerCase() ? `${f.label}, ` : '';
  switch (f.type) {
    case 'number': {
      const range = Number.isFinite(f.min) && Number.isFinite(f.max) ? `${commas(f.min)} to ${commas(f.max)}${unit}` : `a number${unit ? ` in${unit}` : ''}`;
      return `${f.path} (${label}${range}${f.default !== undefined && f.default !== null ? `, default ${f.default}` : ''}${f.optional ? ', may be left out' : ''})`;
    }
    case 'bool': return `${f.path} (${label}true or false)`;
    case 'text': return `${f.path} (${label}text${f.optional ? ', may be left out' : ''})`;
    case 'choice': return `${f.path} (${list(f.options.filter(o => o.value !== null).map(o => o.value), 'or')}, may be left out)`;
    case 'point': return `${f.path} (${label}a point)`;
    case 'points': return `${f.path} (${label}${commas(f.min)} to ${commas(f.max)} points${f.optional ? ', may be left out' : ''})`;
    case 'profile': return `${f.path} (${label}up to ${commas(f.max)} PVIs {s, z, length}, or [] for none)`;
    default: return `${f.path} (${label}${unit ? `in${unit}` : 'a value'})`.replace(', )', ')');
  }
}

/** One kind in words: its name, ids, describe text and fields. */
export function kindText(k) {
  return `${k.kind} (ids ${k.prefix}1, ${k.prefix}2 ...): ${k.describe} Fields: ${k.fields.map(fieldText).join('; ')}.`;
}

/** Every kind, one line each, in the registry's order. */
export const kindsText = () => KINDS.map(kindText).join('\n');

/** The kind names: ['point', 'line', 'arc', ...]. */
export const kindNames = () => KINDS.map(k => k.kind);

/** Every field of every kind once, by path (the first kind's field when two kinds share a path). */
function allFields() {
  const seen = new Map();
  for (const k of KINDS) for (const f of k.fields) if (!seen.has(f.path)) seen.set(f.path, f);
  return [...seen.values()];
}

/** The paths into an object, in words, for change_objects. */
export function pathsText() {
  const fields = allFields();
  const one = [], num = [];
  for (const f of fields) {
    if (f.type === 'points') { one.push(`${f.path}.N`); if (!f.flat) num.push(`${f.path}.N.z`); }
    else if (f.type === 'point') { one.push(f.path); num.push(`${f.path}.z`); }
  }
  const parts = ['name', 'layer (null for its own)', `a whole field (${list(fields.map(f => f.path), 'or')})`];
  if (one.length) parts.push(`one point (${list(one, 'or')}), as {x, y, z}`, `one number of a point (${list(num, 'or')}, or .x or .y; points.N.bulge in a line, points.N.radius in an alignment)`);
  return `${parts.join('; ')}. N counts from 0, so her "point 4" is points.3.`;
}

/** The JSON schema of a field's value, from its type (any value when the type is one the connector does not know). */
function fieldSchema(f) {
  switch (f.type) {
    case 'number': return { type: 'number' };
    case 'bool': return { type: 'boolean' };
    case 'text': return { type: 'string' };
    case 'choice': return { type: 'string', enum: f.options.filter(o => o.value !== null).map(o => o.value) };
    case 'point': return { type: ['object', 'array'] };
    case 'points':
    case 'profile': return { type: 'array', items: { type: ['object', 'array'] } };
    default: return {};
  }
}

/**
 * The schema of one new object: its kind (one of the registry's), an optional name and layer, and every kind's fields. Which fields
 * a kind takes, and their ranges, are checked by the kind itself, which says so in her words.
 */
export function objectSchema() {
  const properties = { kind: { type: 'string', enum: kindNames() }, name: { type: 'string', maxLength: OBJECT_LIMITS.nameMax }, layer: { type: 'string', maxLength: 60 } };
  for (const k of KINDS) {
    for (const f of k.fields) {
      const s = fieldSchema(f);
      if (!(f.path in properties)) properties[f.path] = s;
      else if (JSON.stringify(properties[f.path]) !== JSON.stringify(s)) properties[f.path] = {};   // two kinds, two types
    }
  }
  return { type: 'object', properties, required: ['kind'], additionalProperties: false };
}
