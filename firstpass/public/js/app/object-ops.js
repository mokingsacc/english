// The four object changes (docs/design.md, Phase 2, Changes), shared by the page (app/ops.js) and the server
// (src/worker/store/ops.js) as placeSite is, so a change shown at once on the page is the very change the server keeps.
//
//   add_object    {object: {kind, name?, ...fields}, id?, name?, index?, near?: {x, y}}
//   remove_object {object: id}
//   set_object    {object: id, path, value}   path: name, a field (points, closed, interval, at), one point (points.3,
//                                             at) or one number of it (points.3.z, at.z, and .x or .y); points count from 0
//   put_object    {object: id, value: {...fields, name?}}   the whole object replaced; a field left out keeps its value;
//                                                          the kind and the id cannot change
//   move_object   {object: id, dx?, dy?, dz?}   every point of the object moved by one shift in ft (added 2 Dec 2026 for
//                                             Claude's move_objects): stored small, see "move_object" below
// Every value goes through the kind's validate (add and put through its create first, for the defaults). A change that
// names an unknown kind, object or path is refused in a plain sentence that lists what there is.
//
//   resolveObjectOp(doc, raw, state) -> {ok: true, ops} | {ok: false, error}. The resolved ops are explicit and carry was:
//     {op: 'add_object', object, index}            {op: 'remove_object', object: id, index, was}
//     {op: 'set_object', object: id, path, value, was}   {op: 'put_object', object: id, value, was}
//     {op: 'move_object', object: id, dx, dy, dz, was, now}   was and now: fingerprints of the object before and after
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

export const OBJECT_OPS = ['add_object', 'remove_object', 'set_object', 'put_object', 'move_object'];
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

// ---------------------------------------------------------------- move_object: a move kept small
// move_object {object: id, dx?, dy?, dz?} moves every point of one object by one shift (dz moves only the levels it has;
// an empty level stays empty). put_object would keep the whole object twice in the change and twice in its undo (about
// 900,000 bytes for a 5,000 point surface, so two such surfaces could not move in one step). This op is resolved as
//   {op: 'move_object', object: id, dx, dy, dz, was, now}
// where dx, dy and dz are whole thousandths of a foot and was and now are fingerprints of the object's JSON before and
// after (its length and a 53 bit hash), about 100 bytes whatever its size. Its inverse is the opposite shift with was and
// now swapped. Since every coordinate is kept to 0.001 ft, the opposite shift gives back the very same numbers, and
// applying either first checks the fingerprint (a conflict when the object was changed since) and then that the result
// matches (so a move that would not give back the same JSON is refused, never stored).

/** A short fingerprint of a value's JSON: "<length>:<53 bit hash in base 36>". Same text, same fingerprint. */
export function fingerprint(value) {
  const s = JSON.stringify(value ?? null);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${s.length}:${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

/** Whether any point of the object has a level. Kind-blind: it reads the fields table. */
function hasLevel(obj, kind) {
  for (const f of kind.fields) {
    const v = obj[f.path];
    if (f.type === 'point' && isObj(v) && Number.isFinite(v.z)) return true;
    if (f.type === 'points' && Array.isArray(v) && v.some((p) => isObj(p) && Number.isFinite(p.z))) return true;
  }
  return false;
}

/** A copy of obj with every point moved by {dx, dy, dz} to the nearest 0.001 ft (levels only where there is one). */
export function movedObject(obj, s) {
  const kind = kindOf(obj);
  if (!kind) return null;
  const out = clone(obj);
  const move = (p) => {
    if (!isObj(p)) return;
    p.x = r3(p.x + s.dx);
    p.y = r3(p.y + s.dy);
    if (Number.isFinite(p.z)) p.z = r3(p.z + s.dz);
  };
  for (const f of kind.fields) {
    if (f.type === 'point') move(out[f.path]);
    else if (f.type === 'points' && Array.isArray(out[f.path])) out[f.path].forEach(move);
  }
  return out;
}

const MOVE_WORDS = { dx: 'east', dy: 'north', dz: 'up' };

function resolveMove(doc, raw) {
  const r = needObject(doc, raw.object);
  if (r.error) return refuse(r.error);
  const obj = r.obj;
  const kind = kindOf(obj);
  const s = {};
  for (const k of ['dx', 'dy', 'dz']) {
    const v = raw[k] ?? 0;
    if (typeof v !== 'number' || !Number.isFinite(v)) return refuse(`The move ${MOVE_WORDS[k]} (${k}) must be a number in ft.`);
    s[k] = r3(v);
  }
  if (!hasLevel(obj, kind)) s.dz = 0;
  if (!s.dx && !s.dy && !s.dz) return { ok: true, ops: [] };
  const moved = movedObject(obj, s);
  const v = kind.validate(fieldsOf(moved));
  if (!v.ok) return refuse(`${obj.name} cannot be moved there. ${problemsText(v.problems)}`);
  const was = fingerprint(obj), now = fingerprint(moved);
  if (was === now) return { ok: true, ops: [] };
  return { ok: true, ops: [{ op: 'move_object', object: obj.id, dx: s.dx, dy: s.dy, dz: s.dz, was, now }] };
}

const RESOLVE = { add_object: resolveAdd, remove_object: resolveRemove, set_object: resolveSet, put_object: resolvePut, move_object: resolveMove };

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
    case 'move_object': {
      const i = at(op.object);
      if (i < 0 || fingerprint(objects[i]) !== op.was) return CONFLICT;
      const moved = movedObject(objects[i], { dx: op.dx || 0, dy: op.dy || 0, dz: op.dz || 0 });
      if (!moved || fingerprint(moved) !== op.now) return CONFLICT;
      doc.objects[i] = moved;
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
    case 'move_object': return { op: 'move_object', object: op.object, dx: r3(-op.dx), dy: r3(-op.dy), dz: r3(-op.dz), was: op.now, now: op.was };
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
    case 'move_object': {
      const obj = objectsOf(doc).find((o) => o.id === op.object);
      return shiftWords(obj ? obj.name : op.object, op);
    }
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
  // One move for several objects: the same shift, except that an object with no levels was not moved up or down.
  const dz = (ops.find((o) => o.op === 'move_object' && o.dz) || { dz: 0 }).dz;
  if (ops.every((o) => o.op === 'move_object' && o.dx === ops[0].dx && o.dy === ops[0].dy && (o.dz === dz || o.dz === 0))) {
    const objects = objectsOf(doc);
    const nameOf = (id) => { const o = objects.find((x) => x.id === id); return o ? o.name : id; };
    return shiftWords(namesList(ops.map((o) => nameOf(o.object))), { dx: ops[0].dx, dy: ops[0].dy, dz });
  }
  return `${objectOpWords(doc, ops[0])} and ${plural(ops.length - 1, 'more change')}`;
}
