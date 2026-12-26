// The changes to objects and layers (docs/design.md, Phase 2, Changes), shared by the page (app/ops.js) and the server
// (src/worker/store/ops.js) as placeSite is, so a change shown at once on the page is the very change the server keeps.
//
//   add_object    {object: {kind, name?, layer?, ...fields}, id?, name?, index?, near?: {x, y}}
//   remove_object {object: id}
//   set_object    {object: id, path, value}   path: name, layer, a field (points, closed, interval, at), one point
//                                             (points.3, at) or one number of it (points.3.z, at.z, .x, .y, .bulge or .radius);
//                                             points count from 0; layer null puts it back on its kind's own layer
//   put_object    {object: id, value: {...fields, name?, layer?}}   the whole object replaced; a field left out keeps its
//                                                          value; the kind and the id cannot change
//   put_layer     {layer: {name, color?, linetype?}}   adds a layer, or gives one of that name another color or linetype
//                                             (one of the drawing's own, such as FP-CURB, too)
//   remove_layer  {layer: name}   one of her own with nothing on it, or a drawing's own back to its standard color
//   rename_layer  {layer: name, name: new name}   one of her own; the objects on it go with it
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
//     Marking a surface as the existing ground gives one op more, which takes the mark off the surface that had it.
//   applyObjectOp(doc, op) -> null, or {conflict: true} when the drawing no longer holds op.was (doc is changed in place)
//   invertObjectOp(op)  objectTouchKeys(op)  objectOpWords(doc, op)  objectSummary(doc, ops)
//   shiftObjects(doc, {dx, dy}) moves every object by a shift in whole thousandths of a foot (set_site); the opposite
//     shift gives back the same numbers exactly, since every coordinate is kept to 0.001 ft.
//
// project.objects and project.layers are left out of the document while they are empty: the first object (or layer) adds
// the field and removing the last takes it away, so a project from before them keeps its text and every undo gives back
// the same JSON, in any order. Stored order: ..., options, layers, objects.
import { KINDS, kindOf, kindList, objectsOf, fieldsOf, nextId, idNumber, cleanName, pathInfo, getPath, setPath, objectWith, setLayer, typeNameOf, NAME_MAX } from '../engine/objects.js';
import { r3, ft, pointWords, unknownFields, aOrAn } from '../engine/kinds/fields.js';
import { layersOf, layerNamed, cleanLayer, cleanLayerName, isBuiltIn, sameName, colorName, LAYER_LIMITS } from '../engine/layers.js';
import { whole } from '../engine/format.js';
import { stationText } from '../engine/alignment.js';

export const LAYER_OPS = ['put_layer', 'remove_layer', 'rename_layer'];
export const OBJECT_OPS = ['add_object', 'remove_object', 'set_object', 'put_object', 'move_object', ...LAYER_OPS];
export const OBJECT_LIMITS = { objects: 2000, docChars: 1_500_000, nameMax: NAME_MAX };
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

/** The name a new object gets: what the CAD original calls it, without its longer words, and its number ("Line 4"). */
const plainName = (type, n) => `${type.replace(/^(COGO|TIN|3D) /, '')} ${n}`;

/** Where a new object goes when it gives no position: near, or the first option's center. */
function nearFor(doc, raw) {
  const n = raw.near;
  if (isObj(n) && Number.isFinite(n.x) && Number.isFinite(n.y)) return { x: n.x, y: n.y };
  const c = doc.options && doc.options[0] && doc.options[0].round && doc.options[0].round.center;
  return c && Number.isFinite(c.x) && Number.isFinite(c.y) ? { x: c.x, y: c.y } : { x: 0, y: 0 };
}

/** The layer an op names, as the drawing spells it: { value } (null for the kind's own), or { error }. */
function layerFor(doc, raw) {
  if (raw === undefined || raw === null || raw === '') return { value: null };
  if (typeof raw !== 'string') return { error: 'Give the layer by its name.' };
  const l = layerNamed(doc, raw.trim());
  if (l) return { value: l.name };
  const mine = layersOf(doc).filter((x) => x.own).map((x) => x.name);
  return { error: `There is no layer called "${raw.trim().slice(0, LAYER_LIMITS.nameMax)}" in this project. Add it first.${mine.length ? ` The layers added so far are ${andList(mine.slice(0, 12))}${mine.length > 12 ? ` and ${mine.length - 12} more` : ''}.` : ''}` };
}

// ---------------------------------------------------------------- resolve

/** The ids of a drawing and the highest number of each kind, looked through once for a change and kept up by its ops. */
function idsOf(doc, state) {
  if (!state.known) {
    state.known = new Set();
    state.top = new Map();
    for (const o of objectsOf(doc)) seen(state, o.id);
    for (const id of state.ids) top(state, id);
  }
  return state;
}
function top(state, id) { const k = kindOfId(id); if (k) state.top.set(k.prefix, Math.max(state.top.get(k.prefix) || 0, idNumber(id, k))); }
function seen(state, id) { state.known.add(id); top(state, id); }

function resolveAdd(doc, raw, state) {
  const objects = objectsOf(doc);
  if (objects.length >= OBJECT_LIMITS.objects) return refuse(`A project holds at most ${whole(OBJECT_LIMITS.objects)} objects. Remove some first.`);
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
    if (idNumber(idIn, kind) === null) return refuse(`An id for ${aOrAn(kind.kind).toLowerCase()} ${kind.kind} is ${kind.prefix} and a number, such as ${kind.prefix}1.`);
    if (idsOf(doc, state).known.has(idIn)) return refuse(`There is already an object ${idIn}. Give the new one another id, or leave the id out.`);
    if (state.ids.has(idIn)) return refuse(`${idIn} is used earlier in this change. Give the new object another id, or leave the id out.`);
    id = idIn;
  } else id = `${kind.prefix}${(idsOf(doc, state).top.get(kind.prefix) || 0) + 1}`;
  const nameIn = raw.name ?? spec.name;
  let name = `${kind.title} ${idNumber(id, kind)}`;
  if (nameIn != null) {
    const c = cleanName(nameIn);
    if (c.problem) return refuse(c.problem);
    name = c.value;
  }
  const layer = layerFor(doc, raw.layer ?? spec.layer);
  if (layer.error) return refuse(layer.error);
  const extra = unknownFields(spec, kind);
  if (extra) return refuse(`${name} cannot be added. ${extra}`);
  const v = kind.validate(kind.create(fieldsOf(spec), { near: nearFor(doc, raw) }));
  if (!v.ok) return refuse(`${name} cannot be added. ${problemsText(v.problems)}`);
  if (nameIn == null) name = plainName(typeNameOf({ kind: kind.kind, ...v.value }), idNumber(id, kind));
  let index = objects.length;
  if (raw.index != null) {
    if (!Number.isInteger(raw.index) || raw.index < 0 || raw.index > objects.length) return refuse(`The place of the new object must be a whole number from 0 to ${objects.length}.`);
    index = raw.index;
  }
  state.ids.add(id);
  seen(idsOf(doc, state), id);
  return { ok: true, ops: [{ op: 'add_object', object: objectWith({ id, kind: kind.kind, name, layer: layer.value }, v.value), index }] };
}

function resolveRemove(doc, raw, state) {
  const r = needObject(doc, raw.object);
  if (r.error) return refuse(r.error);
  state.ids.add(r.obj.id);
  if (state.known) state.known.delete(r.obj.id);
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
  } else if (info.part === 'layer') {
    const l = layerFor(doc, raw.value);
    if (l.error) return refuse(l.error);
    value = l.value;
  } else {
    const kind = kindOf(obj);
    const next = clone(obj);
    setPath(next, info.path, clone(raw.value));
    const v = kind.validate(fieldsOf(next));
    if (!v.ok) return refuse(`${obj.name} cannot take that. ${problemsText(v.problems)}`);
    value = getPath(objectWith(obj, v.value), info.path);
  }
  const was = getPath(obj, info.path);
  if (same(was, value)) return { ok: true, ops: [] };
  const ops = [{ op: 'set_object', object: obj.id, path: info.path, value: clone(value), was: clone(was) }];
  // An alignment given another start station: its profile keeps its place on the road, so its stations go with it.
  if (obj.kind === 'alignment' && info.path === 'start' && obj.profile.length) {
    ops.push({ op: 'set_object', object: obj.id, path: 'profile', value: obj.profile.map((p) => ({ ...clone(p), s: Math.round((p.s + value - was) * 1000) / 1000 })), was: clone(obj.profile) });
  }
  return { ok: true, ops };
}

function resolvePut(doc, raw) {
  const r = needObject(doc, raw.object);
  if (r.error) return refuse(r.error);
  const obj = r.obj;
  const kind = kindOf(obj);
  const given = raw.value;
  if (!isObj(given)) return refuse(`Give the new fields of ${obj.name} in value.`);
  if (given.kind != null && given.kind !== obj.kind) {
    return refuse(`${obj.name} is ${aOrAn(obj.kind).toLowerCase()} ${obj.kind} and cannot become ${aOrAn(String(given.kind)).toLowerCase()} ${String(given.kind).slice(0, 20)}. Remove it and add a new one instead.`);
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
  let layer = obj.layer ?? null;
  if (given.layer !== undefined) {
    const l = layerFor(doc, given.layer);
    if (l.error) return refuse(l.error);
    layer = l.value;
  }
  const v = kind.validate(kind.create({ ...fieldsOf(obj), ...fieldsOf(given) }, { near: nearFor(doc, raw) }));
  if (!v.ok) return refuse(`${obj.name} cannot take that. ${problemsText(v.problems)}`);
  const value = objectWith({ id: obj.id, kind: obj.kind, name, layer }, v.value);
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
    if ((f.type === 'points' || f.type === 'profile') && Array.isArray(v) && v.some((p) => isObj(p) && Number.isFinite(p.z))) return true;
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
    else if (f.type === 'profile' && Array.isArray(out[f.path])) for (const p of out[f.path]) if (Number.isFinite(p.z)) p.z = r3(p.z + s.dz);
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

// ---------------------------------------------------------------- layers

const mineOf = (doc) => (Array.isArray(doc.layers) ? doc.layers : []);
const layerIndex = (doc, name) => mineOf(doc).findIndex((l) => sameName(l.name, name));

/** Puts the document's list of layers in place, taken away when it is empty and always just before the objects. */
function putLayers(doc, list) {
  const objects = doc.objects;
  delete doc.layers;
  if (!list.length) return;
  delete doc.objects;
  doc.layers = list;
  if (objects !== undefined) doc.objects = objects;
}

function resolvePutLayer(doc, raw) {
  const given = isObj(raw.layer) ? raw.layer : { name: raw.layer };
  const was = typeof given.name === 'string' ? layerNamed(doc, given.name.trim()) : null;
  const c = cleanLayer(was ? { color: was.color, linetype: was.linetype, ...given, name: was.name } : given);
  if (!c.ok) return refuse(c.problem);
  const i = layerIndex(doc, c.value.name);
  if (i < 0 && !was && mineOf(doc).length >= LAYER_LIMITS.layers) return refuse(`A project holds at most ${LAYER_LIMITS.layers} layers of its own. Remove some first.`);
  if (i < 0 && was && was.color === c.value.color && was.linetype === c.value.linetype) return { ok: true, ops: [] };
  const old = i < 0 ? null : clone(mineOf(doc)[i]);
  if (same(old, c.value)) return { ok: true, ops: [] };
  return { ok: true, ops: [{ op: 'put_layer', layer: c.value, index: i < 0 ? mineOf(doc).length : i, was: old }] };
}

function resolveRemoveLayer(doc, raw) {
  const name = isObj(raw.layer) ? raw.layer.name : raw.layer;
  const l = typeof name === 'string' ? layerNamed(doc, name.trim()) : null;
  if (!l) return refuse(`There is no layer called "${String(name ?? '').slice(0, LAYER_LIMITS.nameMax)}" in this project.`);
  const i = layerIndex(doc, l.name);
  if (i < 0) return refuse(`${l.name} is one of the drawing's own layers, so it cannot be removed.`);
  if (!isBuiltIn(l.name)) {
    const on = objectsOf(doc).filter((o) => o.layer && sameName(o.layer, l.name));
    if (on.length) return refuse(`${l.name} still has ${plural(on.length, 'object')} on it: ${namesList(on.map((o) => o.name))}. Move ${on.length === 1 ? 'it' : 'them'} to another layer first.`);
  }
  return { ok: true, ops: [{ op: 'remove_layer', layer: l.name, index: i, was: clone(mineOf(doc)[i]) }] };
}

function resolveRenameLayer(doc, raw) {
  const l = typeof raw.layer === 'string' ? layerNamed(doc, raw.layer.trim()) : null;
  if (!l) return refuse(`There is no layer called "${String(raw.layer ?? '').slice(0, LAYER_LIMITS.nameMax)}" in this project.`);
  if (isBuiltIn(l.name)) return refuse(`${l.name} is one of the drawing's own layers, so its name stays. Give it another color instead, or add a layer.`);
  const c = cleanLayerName(raw.name);
  if (c.problem) return refuse(c.problem);
  if (c.value === l.name) return { ok: true, ops: [] };
  const other = layerNamed(doc, c.value);
  if (other && !sameName(other.name, l.name)) return refuse(`There is already a layer called ${other.name}.`);
  return { ok: true, ops: [{ op: 'rename_layer', layer: l.name, name: c.value }] };
}

const RESOLVE = { add_object: resolveAdd, remove_object: resolveRemove, set_object: resolveSet, put_object: resolvePut, move_object: resolveMove,
  put_layer: resolvePutLayer, remove_layer: resolveRemoveLayer, rename_layer: resolveRenameLayer };

/** One raw object op resolved against doc. See the head of this file. Never throws. */
export function resolveObjectOp(doc, raw, state = { ids: new Set() }) {
  const fn = RESOLVE[raw && raw.op];
  if (!fn) return refuse(`There is no change called "${String(raw && raw.op).slice(0, 30)}".`);
  try {
    const r = fn(doc, raw, state);
    return r.ok ? { ...r, ops: [...oneGround(doc, r.ops), ...r.ops] } : r;
  } catch { return refuse('That change to the objects cannot be read.'); }
}

/** A drawing has one existing ground: marking a surface as it takes the mark off the one that had it, in the same change. */
function oneGround(doc, ops) {
  const marked = ops.find((o) => (o.op === 'set_object' && o.path === 'use' && o.value === 'ground') || (o.op === 'add_object' && o.object.kind === 'surface' && o.object.use === 'ground')
    || (o.op === 'put_object' && o.value.kind === 'surface' && o.value.use === 'ground' && o.was.use !== 'ground'));
  if (!marked) return [];
  const id = marked.op === 'add_object' ? marked.object.id : marked.object;
  return objectsOf(doc).filter((o) => o.kind === 'surface' && o.use === 'ground' && o.id !== id).map((o) => ({ op: 'set_object', object: o.id, path: 'use', value: null, was: 'ground' }));
}

// ---------------------------------------------------------------- apply, invert, touch

// An object is never changed in place where another drawing may still hold it: a drawing being changed shares every object with
// the one before it until an op changes that object, and then it gets its own copy. So the drawing before a change stays as it
// was, a change costs what it touches however large the drawing is, and an object that did not change is still the very same
// one (the shape cache and sameDrawing know it by that).
const OWN = new WeakMap();   // a drawing being changed: the objects made for it
/** A copy of a drawing to change. */
export function copyDrawing(doc) {
  const out = { ...doc };
  if (doc.options) out.options = clone(doc.options);
  if (doc.rules) out.rules = { ...doc.rules };
  for (const k of ['layers', 'objects']) if (Array.isArray(doc[k])) out[k] = doc[k].slice();
  OWN.set(out, new WeakSet());
  return out;
}
/** The object at i, the drawing's own to change. */
function ownOne(doc, i) {
  if (!OWN.has(doc)) OWN.set(doc, new WeakSet());
  const mine = OWN.get(doc), o = doc.objects[i];
  if (mine.has(o)) return o;
  const c = clone(o);
  mine.add(c);
  doc.objects[i] = c;
  return c;
}

const LENGTH = new WeakMap();
/** How many characters a drawing takes kept as text; each object is counted once in its life. */
export function drawingChars(drawing) {
  const list = objectsOf(drawing);
  let n = JSON.stringify({ ...drawing, objects: [] }).length + Math.max(0, list.length - 1);
  for (const o of list) { if (!LENGTH.has(o)) LENGTH.set(o, JSON.stringify(o).length); n += LENGTH.get(o); }
  return n;
}
/** Whether two lists hold the same objects. */
export const sameObjects = (a, b) => a === b || (a.length === b.length && a.every((o, i) => o === b[i] || same(o, b[i])));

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
      setPath(ownOne(doc, i), op.path, clone(op.value));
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
    case 'put_layer': {
      const i = layerIndex(doc, op.layer.name);
      if (!same(i < 0 ? null : mineOf(doc)[i], op.was)) return CONFLICT;
      const list = mineOf(doc).slice();
      if (i < 0) list.splice(Math.min(op.index ?? list.length, list.length), 0, clone(op.layer)); else list[i] = clone(op.layer);
      putLayers(doc, list);
      return null;
    }
    case 'remove_layer': {
      const i = layerIndex(doc, op.layer);
      if (i < 0 || !same(mineOf(doc)[i], op.was)) return CONFLICT;
      if (!isBuiltIn(op.layer) && objects.some((o) => o.layer && sameName(o.layer, op.layer))) return CONFLICT;
      putLayers(doc, mineOf(doc).filter((_, k) => k !== i));
      return null;
    }
    case 'rename_layer': {
      const i = layerIndex(doc, op.layer);
      const other = layerIndex(doc, op.name);
      if (i < 0 || mineOf(doc)[i].name !== op.layer || (other >= 0 && other !== i)) return CONFLICT;
      doc.layers[i] = { ...doc.layers[i], name: op.name };
      objects.forEach((o, k) => { if (o.layer === op.layer) setLayer(ownOne(doc, k), op.name); });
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
    case 'put_layer': return op.was ? { op: 'put_layer', layer: op.was, index: op.index, was: op.layer } : { op: 'remove_layer', layer: op.layer.name, index: op.index, was: op.layer };
    case 'remove_layer': return { op: 'put_layer', layer: op.was, index: op.index, was: null };
    case 'rename_layer': return { op: 'rename_layer', layer: op.name, name: op.layer };
    default: throw new Error(`no inverse for ${op && op.op}`);
  }
}

/** The parts of the drawing an object op touches: '#objects/S1', '#objects/S1/points.3.z' (no option id starts with #). */
export function objectTouchKeys(op) {
  switch (op.op) {
    case 'add_object': return [`#objects/${op.object.id}`];
    case 'set_object': return [`#objects/${op.object}/${op.path}`];
    case 'put_layer': return [`#layers/${op.layer.name.toLowerCase()}`];
    case 'remove_layer': return [`#layers/${op.layer.toLowerCase()}`];
    case 'rename_layer': return [`#layers/${op.layer.toLowerCase()}`, `#layers/${op.name.toLowerCase()}`, '#objects'];
    default: return [`#objects/${op.object}`];
  }
}

/** Every object moved by {dx, dy}, whole thousandths of a foot (set_site). Kind-blind: it reads the fields table. */
export function shiftObjects(doc, shift) {
  if (!shift || (!shift.dx && !shift.dy)) return;
  const move = (p) => { if (isObj(p)) { p.x = r3(p.x + shift.dx); p.y = r3(p.y + shift.dy); } };
  for (let i = 0; i < objectsOf(doc).length; i++) {
    const kind = kindOf(doc.objects[i]);
    if (!kind) continue;
    const obj = ownOne(doc, i);
    for (const f of kind.fields) {
      if (f.type === 'point') move(obj[f.path]);
      else if (f.type === 'points' && Array.isArray(obj[f.path])) obj[f.path].forEach(move);
    }
  }
}

// ---------------------------------------------------------------- words (the step names in her history)

function levelWords(whose, value, was) {
  if (value === null) return `Elevation of ${whose} taken away (was ${ft(was)} ft)`;
  if (was === null || was === undefined) return `Elevation of ${whose} set to ${ft(value)} ft (had none)`;
  return `Elevation of ${whose} set to ${ft(value)} ft (was ${ft(was)} ft)`;
}
function coordWords(whose, coord, value, was) {
  if (coord === 'z') return levelWords(whose, value, was);
  if (coord === 'bulge') return value ? `Bent the piece after ${whose} into an arc` : `Straightened the piece after ${whose}`;
  if (coord === 'radius') return value ? `Radius of the curve at ${whose} set to ${ft(value)} ft (${was ? `was ${ft(was)} ft` : 'had none'})` : `Took the curve at ${whose} away`;
  return `${coord === 'x' ? 'Easting' : 'Northing'} of ${whose} set to ${ft(value)} ft (was ${ft(was)} ft)`;
}
function moveWords(whose, was, value) {
  if (!isObj(was) || !isObj(value)) return `Changed ${whose}`;
  const d = Math.hypot(value.x - was.x, value.y - was.y);
  const lev = value.z !== was.z;
  if (!d) return lev ? levelWords(whose, value.z, was.z) : `Changed ${whose}`;
  if (!lev) return `Moved ${whose} by ${ft(d)} ft`;
  return `Moved ${whose} by ${ft(d)} ft and ${value.z === null ? 'took its elevation away' : `set its elevation to ${ft(value.z)} ft${was.z === null ? '' : ` (was ${ft(was.z)} ft)`}`}`;
}

/**
 * Every point pair of two objects of one kind, when only their points differ and none was added or taken out; else null.
 * A profile's PVIs count by their elevation alone: a third value says so.
 */
function pointPairs(a, b) {
  const kind = kindOf(a);
  if (!kind || kindOf(b) !== kind) return null;
  const pairs = [];
  for (const f of kind.fields) {
    const p = a[f.path], q = b[f.path];
    if (f.type === 'point') pairs.push([p, q]);
    else if (f.type === 'points') {
      if (f.optional && !p && !q) continue;
      if (!Array.isArray(p) || !Array.isArray(q) || p.length !== q.length) return null;
      p.forEach((x, i) => pairs.push([x, q[i]]));
      if (p.some((x, i) => (x.radius || 0) !== (q[i].radius || 0))) return null;
    } else if (f.type === 'profile' && Array.isArray(p) && Array.isArray(q)) {
      if (p.length !== q.length || p.some((x, i) => x.s !== q[i].s || (x.length || 0) !== (q[i].length || 0))) return null;
      p.forEach((x, i) => pairs.push([x, q[i], true]));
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
  for (const [p, q, level] of pairs) {
    if (!level && (r3(q.x - p.x) !== dx || r3(q.y - p.y) !== dy)) return null;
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
  const moved = [], levelled = [], bent = [], curved = [];
  a.forEach((p, i) => {
    const q = b[i];
    if (p.x !== q.x || p.y !== q.y) moved.push(i);
    else if (p.z !== q.z) levelled.push(i);
    if ((p.bulge || 0) !== (q.bulge || 0)) bent.push(i);
    if ((p.radius || 0) !== (q.radius || 0)) curved.push(i);
  });
  if (curved.length && !moved.length) return curved.length === 1 ? coordWords(`${pointWords(curved[0])} of ${name}`, 'radius', b[curved[0]].radius || 0, a[curved[0]].radius || 0) : `Changed ${curved.length} curves of ${name}`;
  if (bent.length && !moved.length && !levelled.length) return `Changed ${plural(bent.length, 'arc')} of ${name}`;
  if (moved.length === 1 && !levelled.length) return moveWords(`${pointWords(moved[0])} of ${name}`, a[moved[0]], b[moved[0]]);
  if (!moved.length && levelled.length === 1) return levelWords(`${pointWords(levelled[0])} of ${name}`, b[levelled[0]].z, a[levelled[0]].z);
  if (!levelled.length) return `Moved ${moved.length} points of ${name}`;
  if (!moved.length) return `Changed the elevation of ${levelled.length} points of ${name}`;
  return `Moved ${plural(moved.length, 'point')} of ${name} and changed the elevation of ${levelled.length} more`;
}
/** What changed in a profile: its first and last PVIs, how many there are, or one of them. */
function profileWords(name, was, value) {
  const a = Array.isArray(was) ? was : [], b = Array.isArray(value) ? value : [];
  if (!b.length) return `Took the profile of ${name} away`;
  if (!a.length) return `Gave ${name} a profile with ${plural(b.length, 'PVI')}`;
  if (a.length !== b.length) return b.length > a.length ? `Added ${plural(b.length - a.length, 'PVI')} to the profile of ${name}` : `Took ${plural(a.length - b.length, 'PVI')} out of the profile of ${name}`;
  const at = a.map((p, i) => i).filter((i) => a[i].s !== b[i].s || a[i].z !== b[i].z || (a[i].length || 0) !== (b[i].length || 0));
  if (at.length !== 1) return `Changed ${at.length} PVIs of the profile of ${name}`;
  const p = a[at[0]], q = b[at[0]], who = `PVI ${at[0] + 1} of ${name}`;
  if (p.s === q.s && p.z === q.z) return q.length ? `Vertical curve at ${who} set to ${ft(q.length)} ft (${p.length ? `was ${ft(p.length)} ft` : 'had none'})` : `Took the vertical curve at ${who} away`;
  if (p.s === q.s) return `Elevation of ${who} set to ${ft(q.z)} ft (was ${ft(p.z)} ft)`;
  return `Moved ${who} to station ${stationText(q.s)}, elevation ${ft(q.z)} ft`;
}
function fieldWords(name, field, was, value) {
  if (field.type === 'profile') return profileWords(name, was, value);
  if (field.optional && field.words && !Array.isArray(was) !== !Array.isArray(value)) return field.words[value ? 'given' : 'taken'].replace('NAME', name);
  if (field.type === 'points' && field.words && field.words.changed && value) return field.words.changed.replace('NAME', name);
  if (field.type === 'points') return pointsWords(name, was, value);
  if (field.type === 'point') return moveWords(name, was, value);
  if (field.type === 'bool') return field.words ? `${field.words[String(value)]} ${name}` : `${field.label} of ${name} set to ${value ? 'yes' : 'no'}`;
  if (field.type === 'choice') { const o = field.options.find((x) => x.value === (value ?? null)); return `${field.label} of ${name} set to ${o ? o.label : value}`; }
  if (field.type === 'text') return value ? `${field.label} of ${name} set to "${String(value).replace(/\s*\n\s*/g, ' / ').slice(0, 60)}"` : `${field.label} of ${name} taken away`;
  if (field.type === 'number' && field.optional && !value) return `${field.label} of ${name} taken away`;
  if (field.type === 'number') return `${field.label} of ${name} set to ${ft(value)}${field.unit ? ` ${field.unit}` : ''} (${Number.isFinite(was) ? `was ${ft(was)}${field.unit ? ` ${field.unit}` : ''}` : 'had none'})`;
  return `${field.label} of ${name} changed`;
}
const layerWords = (name, layer) => (layer ? `Put ${name} on layer ${layer}` : `Put ${name} back on its own layer`);
function putWords(was, value) {
  const name = was.name;
  const renamed = was.name !== value.name;
  const s = (was.layer ?? null) === (value.layer ?? null) ? shiftOf(was, value) : null;
  let text;
  if (s) text = shiftWords(name, s);
  else {
    const kind = kindOf(was);
    const phrases = kind ? kind.fields.filter((f) => !same(was[f.path], value[f.path])).map((f) => fieldWords(name, f, was[f.path], value[f.path])) : [];
    if ((was.layer ?? null) !== (value.layer ?? null)) phrases.push(layerWords(name, value.layer));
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
    case 'put_layer': return op.was || isBuiltIn(op.layer.name) ? `Layer ${op.layer.name} set to color ${colorName(op.layer.color)}, ${op.layer.linetype.toLowerCase()} lines` : `Added layer ${op.layer.name}`;
    case 'remove_layer': return isBuiltIn(op.layer) ? `Layer ${op.layer} put back to its standard color` : `Removed layer ${op.layer}`;
    case 'rename_layer': return `Renamed layer ${op.layer} to ${op.name}`;
    case 'put_object': return putWords(op.was, op.value);
    case 'move_object': {
      const obj = objectsOf(doc).find((o) => o.id === op.object);
      return shiftWords(obj ? obj.name : op.object, op);
    }
    case 'set_object': {
      const obj = objectsOf(doc).find((o) => o.id === op.object);
      const name = obj ? obj.name : op.object;
      if (op.path === 'name') return `Renamed ${op.was} to "${op.value}"`;
      if (op.path === 'layer') return layerWords(name, op.value);
      const kind = obj ? kindOf(obj) : kindOfId(op.object);
      let m = /^([A-Za-z]+)\.(\d+)\.([xyz]|bulge|radius)$/.exec(op.path);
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
  if (ops.every((o) => o.op === 'set_object' && o.path === 'layer' && same(o.value, ops[0].value))) {
    const objects = objectsOf(doc);
    return layerWords(namesList(ops.map((o) => { const x = objects.find((y) => y.id === o.object); return x ? x.name : o.object; })), ops[0].value).replace(' back on its own layer', ' back on their own layers');
  }
  // A layer made for what is drawn on it in the same change: the drawing is what she did.
  const drawn = ops.filter((o) => !LAYER_OPS.includes(o.op));
  if (drawn.length && drawn.length < ops.length) return objectSummary(doc, drawn);
  if (ops.every((o) => o.op === 'put_layer' && !o.was)) return `Added layers ${namesList(ops.map((o) => o.layer.name)).replace(' objects:', ' layers:')}`;
  return `${objectOpWords(doc, ops[0])} and ${plural(ops.length - 1, 'more change')}`;
}
