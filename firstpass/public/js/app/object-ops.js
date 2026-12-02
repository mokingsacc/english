// The four object changes (docs/design.md, Phase 2, Changes), shared by the page (app/ops.js) and the server
// (src/worker/store/ops.js) as placeSite is, so a change shown at once on the page is the very change the server keeps.
//
//   add_object    {object: {kind, name?, ...fields}, id?, name?, index?, near?: {x, y}}
//   remove_object {object: id}
//   set_object    {object: id, path, value}   path: name, a field (points, closed, interval, at), one point (points.3,
//                                             at) or one number of it (points.3.z, at.z, and .x or .y); points count from 0
//   put_object    {object: id, value: {...fields, name?}}   the whole object replaced; a field left out keeps its value;
//                                                          the kind and the id cannot change
// Every value goes through the kind's validate (add and put through its create first, for the defaults). A change that
// names an unknown kind, object or path is refused in a plain sentence that lists what there is.
//
//   resolveObjectOp(doc, raw, state) -> {ok: true, ops} | {ok: false, error}. The resolved ops are explicit and carry was:
//     {op: 'add_object', object, index}            {op: 'remove_object', object: id, index, was}
//     {op: 'set_object', object: id, path, value, was}   {op: 'put_object', object: id, value, was}
//     state.ids: the ids added or removed earlier in the same change, so no id is used twice inside one change.
//   applyObjectOp(doc, op) -> null, or {conflict: true} when the drawing no longer holds op.was (doc is changed in place)
//   invertObjectOp(op)  objectTouchKeys(op)  objectOpWords(doc, op)  objectSummary(doc, ops)
//   shiftObjects(doc, {dx, dy}) moves every object by a shift in whole thousandths of a foot (set_site); the opposite
//     shift gives back the same numbers exactly, since every coordinate is kept to 0.001 ft.
//
// project.objects is left out of the document while it is empty: the first object adds the field (at the end of the
// document, its stored place) and removing the last takes it away, so a project from before objects keeps its text and
// every undo gives back the same JSON, in any order.
import { KINDS, kindOf, kindList, objectsOf, fieldsOf, nextId, idNumber, cleanName, pathInfo, getPath, setPath, NAME_MAX } from '../engine/objects.js';
import { r3, ft, pointWords, unknownFields } from '../engine/kinds/fields.js';

export const OBJECT_OPS = ['add_object', 'remove_object', 'set_object', 'put_object'];
export const OBJECT_LIMITS = { objects: 500, docChars: 1_500_000, nameMax: NAME_MAX };
export const TOO_LARGE = 'The project would be too large to keep: at most 1,500,000 characters. Remove an object or an option first.';

const clone = (v) => JSON.parse(JSON.stringify(v));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const CONFLICT = { conflict: true };
const refuse = (error) => ({ ok: false, error });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "A", "A and B", "A, B and C". */
export function andList(items) {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
/** Names as she reads them: up to three by name, then a count. */
function namesList(names) {
  return names.length <= 3 ? andList(names) : `${names.length} objects: ${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
}
function problemsText(problems) {
  const more = problems.length - 3;
  return `${problems.slice(0, 3).join(' ')}${more > 0 ? ` And ${plural(more, 'more problem')}.` : ''}`;
}
function objectsWords(objects) {
  if (!objects.length) return ' It has no objects yet.';
  const ids = objects.map((o) => o.id);
  return ` The objects are ${ids.length <= 12 ? andList(ids) : `${ids.slice(0, 12).join(', ')} and ${ids.length - 12} more`}.`;
}
/** The kind an id belongs to, by its prefix. */
const kindOfId = (id) => KINDS.find((k) => idNumber(id, k) !== null) || null;

function needObject(doc, id) {
  if (typeof id !== 'string' || !id) return { error: 'Say which object: its id, such as S1.' };
  const objects = objectsOf(doc);
  const index = objects.findIndex((o) => o.id === id);
  if (index < 0) return { error: `There is no object ${id.slice(0, 20)} in this project.${objectsWords(objects)}` };
  return { obj: objects[index], index };
}

/** Where a new object goes when it gives no position: near, or the first option's centre. */
function nearFor(doc, raw) {
  const n = raw.near;
  if (isObj(n) && Number.isFinite(n.x) && Number.isFinite(n.y)) return { x: n.x, y: n.y };
  const c = doc.options && doc.options[0] && doc.options[0].round && doc.options[0].round.center;
  return c && Number.isFinite(c.x) && Number.isFinite(c.y) ? { x: c.x, y: c.y } : { x: 0, y: 0 };
}

// ---------------------------------------------------------------- resolve

function resolveAdd(doc, raw, state) {
  const objects = objectsOf(doc);
  if (objects.length >= OBJECT_LIMITS.objects) return refuse(`A project holds at most ${OBJECT_LIMITS.objects} objects. Remove some first.`);
  const spec = raw.object;
  if (!isObj(spec)) return refuse(`Give the new object as object, with its kind (${kindList('or')}) and its fields.`);
  const kind = kindOf(spec.kind);
  if (!kind) {
    return refuse(typeof spec.kind === 'string'
      ? `There is no kind of object called "${spec.kind.slice(0, 30)}". The kinds are ${kindList()}.`
      : `Say what kind of object to add: ${kindList('or')}.`);
  }
  const idIn = raw.id ?? spec.id;
  let id;
  if (idIn != null) {
    if (idNumber(idIn, kind) === null) return refuse(`An id for a ${kind.kind} is ${kind.prefix} and a number, such as ${kind.prefix}1.`);
    if (objects.some((o) => o.id === idIn)) return refuse(`There is already an object ${idIn}. Give the new one another id, or leave the id out.`);
    if (state.ids.has(idIn)) return refuse(`${idIn} is used earlier in this change. Give the new object another id, or leave the id out.`);
    id = idIn;
  } else id = nextId(objects, kind, state.ids);
  const nameIn = raw.name ?? spec.name;
  let name = `${kind.title} ${idNumber(id, kind)}`;
  if (nameIn != null) {
    const c = cleanName(nameIn);
    if (c.problem) return refuse(c.problem);
    name = c.value;
  }
  const extra = unknownFields(spec, kind);
  if (extra) return refuse(`${name} cannot be added. ${extra}`);
  const v = kind.validate(kind.create(fieldsOf(spec), { near: nearFor(doc, raw) }));
  if (!v.ok) return refuse(`${name} cannot be added. ${problemsText(v.problems)}`);
  let index = objects.length;
  if (raw.index != null) {
    if (!Number.isInteger(raw.index) || raw.index < 0 || raw.index > objects.length) return refuse(`The place of the new object must be a whole number from 0 to ${objects.length}.`);
    index = raw.index;
  }
  state.ids.add(id);
  return { ok: true, ops: [{ op: 'add_object', object: { id, kind: kind.kind, name, ...v.value }, index }] };
}

function resolveRemove(doc, raw, state) {
  const r = needObject(doc, raw.object);
  if (r.error) return refuse(r.error);
  state.ids.add(r.obj.id);
  return { ok: true, ops: [{ op: 'remove_object', object: r.obj.id, index: r.index, was: clone(r.obj) }] };
}

function resolveSet(doc, raw) {
  const r = needObject(doc, raw.object);
  if (r.error) return refuse(r.error);
  const obj = r.obj;
  const info = pathInfo(obj, raw.path);
  if (!info.ok) return refuse(info.error);
  if (raw.value === undefined) return refuse(`Give the new value for ${info.path} of ${obj.name} in value.`);
  let value;
  if (info.part === 'name') {
    const c = cleanName(raw.value);
    if (c.problem) return refuse(c.problem);
    value = c.value;
  } else {
    const kind = kindOf(obj);
    const next = clone(obj);
    setPath(next, info.path, clone(raw.value));
    const v = kind.validate(fieldsOf(next));
    if (!v.ok) return refuse(`${obj.name} cannot take that. ${problemsText(v.problems)}`);
    value = getPath({ id: obj.id, kind: obj.kind, name: obj.name, ...v.value }, info.path);
  }
  const was = getPath(obj, info.path);
  if (same(was, value)) return { ok: true, ops: [] };
  return { ok: true, ops: [{ op: 'set_object', object: obj.id, path: info.path, value: clone(value), was: clone(was) }] };
}

function resolvePut(doc, raw) {
  const r = needObject(doc, raw.object);
  if (r.error) return refuse(r.error);
  const obj = r.obj;
  const kind = kindOf(obj);
  const given = raw.value;
  if (!isObj(given)) return refuse(`Give the new fields of ${obj.name} in value.`);
  if (given.kind != null && given.kind !== obj.kind) {
    return refuse(`${obj.name} is a ${obj.kind} and cannot become a ${String(given.kind).slice(0, 20)}. Remove it and add a new one instead.`);
  }
  if (given.id != null && given.id !== obj.id) return refuse(`An object keeps its id: ${obj.id} cannot become ${String(given.id).slice(0, 20)}.`);
  const extra = unknownFields(given, kind);
  if (extra) return refuse(`${obj.name} cannot take that. ${extra}`);
  let name = obj.name;
  if (given.name != null) {
    const c = cleanName(given.name);
    if (c.problem) return refuse(c.problem);
    name = c.value;
  }
  const v = kind.validate(kind.create({ ...fieldsOf(obj), ...fieldsOf(given) }, { near: nearFor(doc, raw) }));
  if (!v.ok) return refuse(`${obj.name} cannot take that. ${problemsText(v.problems)}`);
  const value = { id: obj.id, kind: obj.kind, name, ...v.value };
  if (same(value, obj)) return { ok: true, ops: [] };
  return { ok: true, ops: [{ op: 'put_object', object: obj.id, value, was: clone(obj) }] };
}

const RESOLVE = { add_object: resolveAdd, remove_object: resolveRemove, set_object: resolveSet, put_object: resolvePut };

/** One raw object op resolved against doc. See the head of this file. Never throws. */
export function resolveObjectOp(doc, raw, state = { ids: new Set() }) {
  const fn = RESOLVE[raw && raw.op];
  if (!fn) return refuse(`There is no change called "${String(raw && raw.op).slice(0, 30)}".`);
  try { return fn(doc, raw, state); } catch { return refuse('That change to the objects cannot be read.'); }
}

// ---------------------------------------------------------------- apply, invert, touch

/** Applies one resolved object op to doc in place: null, or {conflict: true} when the drawing no longer holds op.was. */
export function applyObjectOp(doc, op) {
  const objects = objectsOf(doc);
  const at = (id) => objects.findIndex((o) => o.id === id);
  switch (op && op.op) {
    case 'add_object': {
      if (!isObj(op.object) || at(op.object.id) >= 0 || objects.length >= OBJECT_LIMITS.objects) return CONFLICT;
      if (!Array.isArray(doc.objects)) doc.objects = [];
      doc.objects.splice(Math.min(op.index ?? doc.objects.length, doc.objects.length), 0, clone(op.object));
      return null;
    }
    case 'remove_object': {
      const i = at(op.object);
      if (i < 0 || !same(objects[i], op.was)) return CONFLICT;
      doc.objects.splice(i, 1);
      if (!doc.objects.length) delete doc.objects;
      return null;
    }
    case 'set_object': {
      const i = at(op.object);
      if (i < 0 || !pathInfo(objects[i], op.path).ok || !same(getPath(objects[i], op.path), op.was) || op.value === undefined) return CONFLICT;
      setPath(objects[i], op.path, clone(op.value));
      return null;
    }
    case 'put_object': {
      const i = at(op.object);
      if (i < 0 || !same(objects[i], op.was) || !isObj(op.value)) return CONFLICT;
      doc.objects[i] = clone(op.value);
      return null;
    }
    default: return CONFLICT;
  }
}

/** The exact inverse of one resolved object op. */
export function invertObjectOp(op) {
  switch (op.op) {
    case 'add_object': return { op: 'remove_object', object: op.object.id, index: op.index, was: op.object };
    case 'remove_object': return { op: 'add_object', object: op.was, index: op.index };
    case 'set_object': return { op: 'set_object', object: op.object, path: op.path, value: op.was, was: op.value };
    case 'put_object': return { op: 'put_object', object: op.object, value: op.was, was: op.value };
    default: throw new Error(`no inverse for ${op && op.op}`);
  }
}

/** The parts of the drawing an object op touches: '#objects/S1', '#objects/S1/points.3.z' (no option id starts with #). */
export function objectTouchKeys(op) {
  switch (op.op) {
    case 'add_object': return [`#objects/${op.object.id}`];
    case 'set_object': return [`#objects/${op.object}/${op.path}`];
    default: return [`#objects/${op.object}`];
  }
}

/** Every object moved by {dx, dy}, whole thousandths of a foot (set_site). Kind-blind: it reads the fields table. */
export function shiftObjects(doc, shift) {
  if (!shift || (!shift.dx && !shift.dy)) return;
  const move = (p) => { if (isObj(p)) { p.x = r3(p.x + shift.dx); p.y = r3(p.y + shift.dy); } };
  for (const obj of objectsOf(doc)) {
    const kind = kindOf(obj);
    if (!kind) continue;
    for (const f of kind.fields) {
      if (f.type === 'point') move(obj[f.path]);
      else if (f.type === 'points' && Array.isArray(obj[f.path])) obj[f.path].forEach(move);
    }
  }
}

// ---------------------------------------------------------------- words (the step names in her history)

function levelWords(whose, value, was) {
  if (value === null) return `Level of ${whose} taken away (was ${ft(was)} ft)`;
  if (was === null || was === undefined) return `Level of ${whose} set to ${ft(value)} ft (had no level)`;
  return `Level of ${whose} set to ${ft(value)} ft (was ${ft(was)} ft)`;
}
function coordWords(whose, coord, value, was) {
  if (coord === 'z') return levelWords(whose, value, was);
  return `${coord === 'x' ? 'Easting' : 'Northing'} of ${whose} set to ${ft(value)} ft (was ${ft(was)} ft)`;
}
function moveWords(whose, was, value) {
  if (!isObj(was) || !isObj(value)) return `Changed ${whose}`;
  const d = Math.hypot(value.x - was.x, value.y - was.y);
  const lev = value.z !== was.z;
  if (!d) return lev ? levelWords(whose, value.z, was.z) : `Changed ${whose}`;
  if (!lev) return `Moved ${whose} by ${ft(d)} ft`;
  return `Moved ${whose} by ${ft(d)} ft and ${value.z === null ? 'took its level away' : `set its level to ${ft(value.z)} ft${was.z === null ? '' : ` (was ${ft(was.z)} ft)`}`}`;
}

/** Every point pair of two objects of one kind, when only their points differ and none was added or taken out; else null. */
function pointPairs(a, b) {
  const kind = kindOf(a);
  if (!kind || kindOf(b) !== kind) return null;
  const pairs = [];
  for (const f of kind.fields) {
    const p = a[f.path], q = b[f.path];
    if (f.type === 'point') pairs.push([p, q]);
    else if (f.type === 'points') {
      if (!Array.isArray(p) || !Array.isArray(q) || p.length !== q.length) return null;
      p.forEach((x, i) => pairs.push([x, q[i]]));
    } else if (!same(p, q)) return null;
  }
  return pairs;
}
/** The one shift {dx, dy, dz} that takes every point of a to b, or null. dz is 0 when no point has a level. */
function shiftOf(a, b) {
  const pairs = pointPairs(a, b);
  if (!pairs || !pairs.length) return null;
  const [p0, q0] = pairs[0];
  const dx = r3(q0.x - p0.x), dy = r3(q0.y - p0.y);
  let dz = null;
  for (const [p, q] of pairs) {
    if (r3(q.x - p.x) !== dx || r3(q.y - p.y) !== dy) return null;
    if ((p.z === null) !== (q.z === null)) return null;
    if (p.z !== null) {
      const d = r3(q.z - p.z);
      if (dz === null) dz = d; else if (d !== dz) return null;
    }
  }
  return dx || dy || dz ? { dx, dy, dz: dz || 0 } : null;
}
function shiftWords(names, s) {
  const parts = [];
  if (s.dx) parts.push(`${ft(Math.abs(s.dx))} ft ${s.dx > 0 ? 'east' : 'west'}`);
  if (s.dy) parts.push(`${ft(Math.abs(s.dy))} ft ${s.dy > 0 ? 'north' : 'south'}`);
  if (!parts.length) return `${s.dz > 0 ? 'Raised' : 'Lowered'} ${names} by ${ft(Math.abs(s.dz))} ft`;
  if (s.dz) parts.push(`${ft(Math.abs(s.dz))} ft ${s.dz > 0 ? 'up' : 'down'}`);
  return `Moved ${names} by ${andList(parts)}`;
}
function pointsWords(name, a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return `Changed ${name}`;
  if (a.length !== b.length) {
    const d = b.length - a.length;
    return d > 0 ? `Added ${plural(d, 'point')} to ${name}` : `Took ${plural(-d, 'point')} out of ${name}`;
  }
  const moved = [], levelled = [];
  a.forEach((p, i) => {
    const q = b[i];
    if (p.x !== q.x || p.y !== q.y) moved.push(i);
    else if (p.z !== q.z) levelled.push(i);
  });
  if (moved.length === 1 && !levelled.length) return moveWords(`${pointWords(moved[0])} of ${name}`, a[moved[0]], b[moved[0]]);
  if (!moved.length && levelled.length === 1) return levelWords(`${pointWords(levelled[0])} of ${name}`, b[levelled[0]].z, a[levelled[0]].z);
  if (!levelled.length) return `Moved ${moved.length} points of ${name}`;
  if (!moved.length) return `Changed the level of ${levelled.length} points of ${name}`;
  return `Moved ${plural(moved.length, 'point')} of ${name} and changed the level of ${levelled.length} more`;
}
function fieldWords(name, field, was, value) {
  if (field.type === 'points') return pointsWords(name, was, value);
  if (field.type === 'point') return moveWords(name, was, value);
  if (field.type === 'bool') return field.words ? `${field.words[String(value)]} ${name}` : `${field.label} of ${name} set to ${value ? 'yes' : 'no'}`;
  if (field.type === 'number') return `${field.label} of ${name} set to ${ft(value)}${field.unit ? ` ${field.unit}` : ''} (was ${ft(was)}${field.unit ? ` ${field.unit}` : ''})`;
  return `${field.label} of ${name} changed`;
}
function putWords(was, value) {
  const name = was.name;
  const renamed = was.name !== value.name;
  const s = shiftOf(was, value);
  let text;
  if (s) text = shiftWords(name, s);
  else {
    const kind = kindOf(was);
    const phrases = kind ? kind.fields.filter((f) => !same(was[f.path], value[f.path])).map((f) => fieldWords(name, f, was[f.path], value[f.path])) : [];
    if (!phrases.length) return renamed ? `Renamed ${name} to "${value.name}"` : `Changed ${name}`;
    text = phrases.length === 1 ? phrases[0] : `${phrases[0]}, and ${plural(phrases.length - 1, 'more change')} to it`;
  }
  return renamed ? `${text}, and renamed it "${value.name}"` : text;
}

/** The words for one resolved object op, read against the drawing before it ("Added Surface 1"). */
export function objectOpWords(doc, op) {
  switch (op.op) {
    case 'add_object': return `Added ${op.object.name}`;
    case 'remove_object': return `Removed ${op.was.name}`;
    case 'put_object': return putWords(op.was, op.value);
    case 'set_object': {
      const obj = objectsOf(doc).find((o) => o.id === op.object);
      const name = obj ? obj.name : op.object;
      if (op.path === 'name') return `Renamed ${op.was} to "${op.value}"`;
      const kind = obj ? kindOf(obj) : kindOfId(op.object);
      let m = /^([A-Za-z]+)\.(\d+)\.([xyz])$/.exec(op.path);
      if (m) return coordWords(`${pointWords(Number(m[2]))} of ${name}`, m[3], op.value, op.was);
      m = /^([A-Za-z]+)\.(\d+)$/.exec(op.path);
      if (m) return moveWords(`${pointWords(Number(m[2]))} of ${name}`, op.was, op.value);
      m = /^([A-Za-z]+)\.([xyz])$/.exec(op.path);
      if (m) return coordWords(name, m[2], op.value, op.was);
      const field = kind ? kind.fields.find((f) => f.path === op.path) : null;
      return field ? fieldWords(name, field, op.was, op.value) : `Changed ${name}`;
    }
    default: return 'Changed the drawing';
  }
}

/** The step name for a change made only of resolved object ops, read against the drawing before them. */
export function objectSummary(doc, ops) {
  if (!ops.length) return 'Nothing changed';
  if (ops.length === 1) return objectOpWords(doc, ops[0]);
  if (ops.every((o) => o.op === 'add_object')) return `Added ${namesList(ops.map((o) => o.object.name))}`;
  if (ops.every((o) => o.op === 'remove_object')) return `Removed ${namesList(ops.map((o) => o.was.name))}`;
  if (ops.every((o) => o.op === 'put_object' && o.was.name === o.value.name)) {
    const shifts = ops.map((o) => shiftOf(o.was, o.value));
    if (shifts.every((s) => s && same(s, shifts[0]))) return shiftWords(namesList(ops.map((o) => o.was.name)), shifts[0]);
  }
  return `${objectOpWords(doc, ops[0])} and ${plural(ops.length - 1, 'more change')}`;
}
