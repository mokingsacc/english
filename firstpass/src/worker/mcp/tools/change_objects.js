// Connector tool change_objects: changes to objects as one change she can undo, with Claude's reason as its step name.
// Each change is one part of an object ({object, path, value}: the set_object op) or several fields at once ({object,
// value: {fields}}: put_object). The paths come from the kinds registry (mcp/kinds.js), so a new kind needs no edit here.
// Her edits are never undone by a change built from an old read: seq (the project's seq Claude read) goes to the store as
// base_seq, so a later change of hers to the same parts is refused as a conflict; a whole list of points is refused
// without it; and more than ONE_BY_ONE changes are made from each object as it is now, one put_object per object (each part set
// on its own checks the whole object again).
import { PROJECT_ARG, REASON_ARG, projectFor, parseDoc, storeRefusal, refuse } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { pathsText } from '../kinds.js';
import { changedAnswer, pickObjects } from '../objects.js';
import { dropNullFields } from '../args.js';
import { applyChange } from '../../store/change.js';
import { LIMITS } from '../../store/ops.js';
import { kindOf, objectsOf, pathInfo, setPath } from '../../engine.js';

export const CHANGES_MAX = 1000;   // changes in one call
const ONE_BY_ONE = 60;             // of them made part by part; more are made one object at a time

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = v => JSON.parse(JSON.stringify(v));

/** A field that is a list she may have changed since: of points, or a profile. */
const isList = f => f.type === 'points' || f.type === 'profile';

/** The kind's list that a change replaces whole, or null: a {fields} value with it, or its own path. */
function wholeList(doc, c) {
  const obj = objectsOf(doc).find(o => o.id === c.object);
  const kind = obj ? kindOf(obj) : null;
  if (!kind) return null;
  if (c.path == null) return isObj(c.value) ? kind.fields.find(f => isList(f) && c.value[f.path] !== undefined) || null : null;
  const info = pathInfo(obj, c.path);
  return info.ok && info.part === 'field' && isList(info.field) ? info.field : null;
}

/**
 * A point as the kinds store it: [x, y, z, fourth?] becomes {x, y, z, bulge or radius}, so a later change to one of its
 * numbers finds it. The field says which of the two its fourth number is.
 */
const asPoint = (v, f) => (Array.isArray(v) ? { x: v[0], y: v[1], z: v[2] ?? null, ...(v[3] ? { [f && f.radius ? 'radius' : 'bulge']: v[3] } : {}) } : v);
/** A value for a path, with any point in it in the stored form. */
function stored(info, value) {
  const v = clone(value);
  if (info.part === 'point' || (info.part === 'field' && info.field.type === 'point')) return asPoint(v, info.field);
  if (info.part === 'field' && info.field.type === 'points' && Array.isArray(v)) return v.map(p => asPoint(p, info.field));
  return v;
}

/**
 * The changes made from each object as it is now: every change to one object applied in order to a copy of it, then one
 * put_object per object, in the order the objects were first named. The store checks each object whole, in its words.
 */
function fold(doc, changes) {
  const work = new Map();
  for (const c of changes) {
    const [obj] = pickObjects(doc, [c.object]);
    let w = work.get(obj.id);
    if (!w) { w = clone(obj); work.set(obj.id, w); }
    const kind = kindOf(w);
    if (c.path == null) {
      if (!isObj(c.value)) refuse(`Give the new fields of ${obj.name} in value.`);
      for (const [k, v] of Object.entries(c.value)) {
        const f = kind && kind.fields.find(x => x.path === k);
        w[k] = f ? stored({ part: 'field', field: f }, v) : clone(v);
      }
    } else {
      const info = pathInfo(w, c.path);
      if (!info.ok) refuse(info.error);
      if (!setPath(w, info.path, stored(info, c.value))) {
        refuse(`${obj.name} cannot take that. An earlier change in this list left ${info.path.replace(/\.([xyz]|bulge|radius)$/, '')} without x, y and z, so ${info.path} cannot be set.`);
      }
    }
  }
  if (work.size > LIMITS.opsPerChange) refuse(`Those changes touch ${work.size} objects; one step changes at most ${LIMITS.opsPerChange}. Make it in two steps.`);
  return [...work.values()].map(w => ({ op: 'put_object', object: w.id, value: w }));
}

export default {
  name: 'change_objects',
  title: 'Change objects',
  get description() {
    return 'Change objects as one step she can undo, with your reason as its name. Each change is {object, path, value} for '
      + `one part, or {object, value: {fields}}. Paths: ${pathsText()} For many points give one change per point (up to `
      + `${CHANGES_MAX}), made from the points as they are now. A whole list (points or profile) needs seq (from the answer you read them `
      + 'in), so a change of hers since is refused, not undone. Answers with what changed and the measures after. Whole '
      + 'objects: move_objects.';
  },
  get inputSchema() {
    return {
      type: 'object',
      properties: {
        project: PROJECT_ARG,
        changes: {
          type: 'array', minItems: 1, maxItems: CHANGES_MAX,
          items: {
            type: 'object',
            properties: {
              object: { type: 'string', maxLength: 20, description: 'Its id, such as S1.' },
              path: { type: 'string', maxLength: 40 },
              value: { description: 'The new value: a number, {x, y, z}, true or false, text, or null to take an elevation away. Without path: {fields}.' },
            },
            required: ['object', 'value'],
            additionalProperties: false,
          },
        },
        seq: { type: 'integer', minimum: 0, description: 'The project\'s seq in the answer you read these objects from (get_objects, get_project or your last change).' },
        reason: REASON_ARG,
      },
      required: ['changes', 'reason'],
      additionalProperties: false,
    };
  },
  annotations: UNDOABLE_WRITE,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    const before = parseDoc(row);
    if (args.seq != null && args.seq > row.seq) {
      refuse(`seq ${args.seq} is ahead of this project, which is at change ${row.seq}. Give the seq from the answer you read the objects from.`);
    }
    // A field sent as null in {fields} counts as left out; a value null with a path takes an elevation away, as before.
    const changes = args.changes.map(c => (c.path == null ? { ...c, value: dropNullFields(c.value) } : c));
    if (args.seq == null) {
      for (const c of changes) {
        const f = wholeList(before, c);
        if (f) {
          const [obj] = pickObjects(before, [c.object]);
          refuse(`Give seq: the project's seq in the get_objects answer you read the ${f.path} of ${obj.name} from. A whole list replaces all of it, so without it a change she made since would be undone.${f.type === 'points' ? ` Or change the points one by one (${f.path}.N), which keeps the rest as they are now.` : ''}`);
        }
      }
    }
    const many = changes.length > ONE_BY_ONE;
    const ops = many ? fold(before, changes) : changes.map(c => (c.path != null
      ? { op: 'set_object', object: c.object, path: c.path, value: c.value }
      : { op: 'put_object', object: c.object, value: c.value }));
    // Folded changes were made from the project as read here, so a change of hers that lands meanwhile is a conflict too.
    const base = args.seq ?? (many ? row.seq : null);
    const r = await applyChange(ctx.db, row, { ops, actor: 'claude', summary: args.reason, ...(base != null ? { base_seq: base } : {}) });
    if (!r.ok) storeRefusal(r);
    if (r.nothing) return { text: 'Nothing changed: the objects already have those values.', data: { project: { id: row.id, seq: r.seq }, nothing: true } };
    return changedAnswer(row, r, before, [...new Set(r.change.ops.map(o => o.object))]);
  },
};
