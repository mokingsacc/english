// What every object shares, whatever its kind (docs/design.md, Phase 2: any object, and 3D): the kinds registry, an object
// checked whole, its shape, grips, measures and bounds (never throwing), ids, and paths into it.
//
//   object = { id: 'S1', kind: 'surface', name: 'Surface 1', layer?, ...the kind's own fields }   project.objects, [] when missing
//   kindOf(kind name or object) -> the kind (kinds/<kind>.js) or null.  kindList('and' | 'or') -> 'point, line and surface'
//   validateObject(raw) -> { ok, value, problems }  id, kind, name and the kind's fields cleaned, in stored order
//   shapeOf(obj) -> { paths, points, mesh, contours, texts }   measuresOf(obj, shape?) -> [{ id, label, value, unit }]
//   gripsOf(obj) -> [{ path, x, y, z, virtual? }]       boundsOf(obj or [obj]) -> { minX, minY, maxX, maxY, minZ, maxZ } | null
//   snapsOf(obj) -> [{ x, y, z, kind }]                 segmentsOf(obj) -> its lines and arcs (curves.js), [] when it has none
//   typeNameOf(obj) -> what the CAD original calls it: 'Line', 'Polyline', 'COGO Point', 'TIN Surface'
//   propsOf(obj, { vertex, shape }) -> its property sheet, as the Properties palette and LIST show it, in order:
//     [{ cat, label, value, type?, path?, to?, unit?, min?, options?, of?, count?, empty? }]   type 'number' | 'elevation' (may
//     be none) | 'text' | 'lines' | 'yesno' | 'choice' (options) | 'station' (written 10+00.00) | 'vertex' (of: how many).
//     path: what set_object changes;
//     to(v): the fields a new value gives instead (put_object); neither: a figure. count: a whole number.
//   nextId(objects, kind, taken?) -> 'S3'  the prefix and one more than the highest number of that kind in use or taken
//   pathInfo(obj, path) -> { ok, path, part, field?, index?, coord? } | { ok: false, error }
//     path: name; layer; a field (points, closed, interval, at); one point (points.<i>, counting from 0, or at); one
//     number of it (points.<i>.z, at.z, and .x or .y, .bulge in a line, .radius in an alignment). part: 'name' | 'layer' | 'field' | 'point' |
//     'coord'. path comes back canonical.
//   getPath(obj, path) -> the value or undefined.  setPath(obj, path, value) -> true when set (obj is changed in place).
// A field marked optional, a layer and a bulge are left out of the object while they are empty: getPath gives null for
// one that is not there (0 for a bulge) and setPath takes it away again when it is set to that. So a change and its undo
// give back the same text, and a drawing from before the field reads the same.
// The box of an object is its shape's, or its kind's bounds(obj) when it has one (a circle's, a text's).
import { KINDS, kindByName } from './kinds/index.js';
import { COMMON, aOrAn } from './kinds/fields.js';
import { cleanLayerName } from './layers.js';

export { KINDS };
export const NAME_MAX = 60;
const ID = /^([A-Z]+)([1-9][0-9]{0,5})$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const EMPTY = () => ({ paths: [], points: [], mesh: null, contours: [], texts: [] });

/** The objects of a project document: its list, or [] for a project made before objects. */
export const objectsOf = (doc) => (doc && Array.isArray(doc.objects) ? doc.objects : []);

/** The kind of an object, or of a kind name; null when there is no such kind. */
export function kindOf(x) {
  try {
    if (typeof x === 'string') return kindByName(x);
    if (isObj(x) && typeof x.kind === 'string') return kindByName(x.kind);
  } catch { /* an object whose kind cannot be read has none */ }
  return null;
}

/** The kind names in words: 'point, line and surface' (word 'or': 'point, line or surface'). */
export function kindList(word = 'and') {
  const names = KINDS.map((k) => k.kind);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`;
}

/** An object's own fields: everything but id, kind and name. */
export function fieldsOf(obj) {
  const out = {};
  if (isObj(obj)) for (const k of Object.keys(obj)) if (!COMMON.includes(k)) out[k] = obj[k];
  return out;
}

/** The number of an id of this kind ('S3' gives 3), or null when id is not one (any kind's when kind is left out). */
export function idNumber(id, kind = null) {
  const m = typeof id === 'string' ? ID.exec(id) : null;
  if (!m || (kind && m[1] !== kind.prefix)) return null;
  return Number(m[2]);
}

/** The next id for a new object of this kind: its prefix and one more than the highest number in use or taken. */
export function nextId(objects, kind, taken = []) {
  let max = 0;
  for (const o of Array.isArray(objects) ? objects : []) { const n = isObj(o) ? idNumber(o.id, kind) : null; if (n > max) max = n; }
  for (const id of taken || []) { const n = idNumber(id, kind); if (n > max) max = n; }
  return `${kind.prefix}${max + 1}`;
}

/** A name checked: { value, problem }. Control characters become spaces, runs of spaces one. */
export function cleanName(raw, what = 'An object name') {
  if (typeof raw !== 'string') return { value: null, problem: `${what} must be text.` };
  const s = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return { value: null, problem: `${what} cannot be empty.` };
  if (s.length > NAME_MAX) return { value: null, problem: `${what} can be at most ${NAME_MAX} characters.` };
  return { value: s, problem: null };
}

/** An object from its head (id, kind, name, layer) and its fields, in stored order; no layer when it is on its kind's own. */
export function objectWith({ id, kind, name, layer }, fields) {
  return { id, kind, name, ...(layer ? { layer } : {}), ...fields };
}

/** A whole object checked: { ok, value: { id, kind, name, ...fields }, problems }. Never throws. */
export function validateObject(raw) {
  try {
    if (!isObj(raw)) return { ok: false, value: null, problems: ['There is no object to check.'] };
    const kind = kindOf(raw.kind);
    if (!kind) {
      return { ok: false, value: null, problems: [typeof raw.kind === 'string'
        ? `There is no kind of object called "${raw.kind.slice(0, 30)}". The kinds are ${kindList()}.`
        : `Say what kind of object it is: ${kindList('or')}.`] };
    }
    const problems = [];
    if (idNumber(raw.id, kind) === null) problems.push(`An id for ${aOrAn(kind.kind).toLowerCase()} ${kind.kind} is ${kind.prefix} and a number, such as ${kind.prefix}1.`);
    const name = cleanName(raw.name);
    if (name.problem) problems.push(name.problem);
    const layer = raw.layer === undefined || raw.layer === null ? { value: null, problem: null } : cleanLayerName(raw.layer);
    if (layer.problem) problems.push(layer.problem);
    const v = kind.validate(fieldsOf(raw));
    problems.push(...v.problems);
    if (problems.length) return { ok: false, value: null, problems };
    return { ok: true, value: objectWith({ id: raw.id, kind: kind.kind, name: name.value, layer: layer.value }, v.value), problems: [] };
  } catch {
    return { ok: false, value: null, problems: ['That object cannot be read.'] };
  }
}

/** The words beside a point of a shape, a line each: its number, elevation and description, those it has. */
export const pointWords = (p) => [p.number, p.label, p.description].filter((s) => typeof s === 'string' && s.trim());

/** The one geometry everything draws, picks and exports from. An object that cannot be drawn gives an empty shape. */
export function shapeOf(obj) {
  const kind = kindOf(obj);
  if (!kind) return EMPTY();
  try { return kind.shape(obj); } catch { return EMPTY(); }
}

/** What the CAD original calls the object: 'Line', 'Polyline', 'Arc', 'COGO Point', 'TIN Surface'. */
export function typeNameOf(obj) {
  const kind = kindOf(obj);
  if (!kind) return 'Object';
  try { return typeof kind.typeName === 'function' ? kind.typeName(obj) : kind.title; } catch { return kind.title; }
}

/** The points object snap catches on the object: [{ x, y, z, kind }]; its grips when its kind names none. */
export function snapsOf(obj) {
  const kind = kindOf(obj);
  if (!kind) return [];
  try { return typeof kind.snaps === 'function' ? kind.snaps(obj) : kind.grips(obj).map((g) => ({ x: g.x, y: g.y, z: g.z, kind: 'node' })); } catch { return []; }
}

/** The object's lines and arcs (curves.js segmentsOf); [] for a kind made of none. */
export function segmentsOf(obj) {
  const kind = kindOf(obj);
  if (!kind || typeof kind.segments !== 'function') return [];
  try { return kind.segments(obj); } catch { return []; }
}

/** The object's measures, from its kind's table. shape: one already made, so a surface is not triangulated twice. */
export function measuresOf(obj, shape = null) {
  const kind = kindOf(obj);
  if (!kind) return [];
  try { return kind.measures(obj, shape); } catch { return []; }
}

/** The object's property sheet, from its kind (see the head of this file). shape: one already made. */
export function propsOf(obj, opts = {}) {
  const kind = kindOf(obj);
  if (!kind || typeof kind.props !== 'function') return [];
  try { return kind.props(obj, opts); } catch { return []; }
}

/** The object's grips: each a path whose value is a point. */
export function gripsOf(obj) {
  const kind = kindOf(obj);
  if (!kind) return [];
  try { return kind.grips(obj); } catch { return []; }
}

/** The box round an object or a list of objects, levels included (minZ and maxZ null when nothing has a level). */
export function boundsOf(x) {
  const list = Array.isArray(x) ? x : [x];
  let b = null;
  for (const obj of list) {
    const kind = kindOf(obj);
    if (!kind) continue;
    let pts;
    try { pts = typeof kind.bounds === 'function' ? kind.bounds(obj) : boxPoints(kind, obj); } catch { pts = []; }
    for (const p of pts || []) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      if (!b) b = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y, minZ: null, maxZ: null };
      b.minX = Math.min(b.minX, p.x); b.maxX = Math.max(b.maxX, p.x);
      b.minY = Math.min(b.minY, p.y); b.maxY = Math.max(b.maxY, p.y);
      if (Number.isFinite(p.z)) {
        b.minZ = b.minZ === null ? p.z : Math.min(b.minZ, p.z);
        b.maxZ = b.maxZ === null ? p.z : Math.max(b.maxZ, p.z);
      }
    }
  }
  return b;
}

/** The points an object's box is round: a list of points as they are, or its shape's where an arc bulges past them. */
function boxPoints(kind, obj) {
  const f = kind.fields.find((x) => x.type === 'points');
  if (!f || !Array.isArray(obj[f.path])) return kind.grips(obj);
  return f.bulge && obj[f.path].some((p) => p && p.bulge) ? kind.shape(obj).paths.flatMap((p) => p.pts) : obj[f.path];
}

/** What a path names in an object. See the head of this file. Never throws. */
export function pathInfo(obj, path) {
  try { return pathInfoOf(obj, path); } catch { return { ok: false, error: 'That object cannot be read.' }; }
}

function pathInfoOf(obj, path) {
  const kind = kindOf(obj);
  if (!kind) return { ok: false, error: 'That object is not of a kind First Pass knows.' };
  const who = typeof obj.name === 'string' && obj.name ? obj.name : String(obj.id);
  const parts = () => {
    const list = ['name', 'layer'];
    for (const f of kind.fields) {
      if (f.type === 'points') list.push(f.flat ? `${f.path} (one point is ${f.path}.1${f.radius ? `, the radius of its curve ${f.path}.1.radius` : ''})` : `${f.path} (one point is ${f.path}.0, its elevation ${f.path}.0.z)`);
      else if (f.type === 'point') list.push(`${f.path} (its elevation is ${f.path}.z)`);
      else list.push(f.path);
    }
    return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
  };
  const counting = kind.fields.some((f) => f.type === 'points') ? ' Points count from 0.' : '';
  const bad = () => ({ ok: false, error: `${who} has no part called "${String(path).slice(0, 40)}". Its parts are ${parts()}.${counting}` });
  if (typeof path !== 'string' || !path || path.length > 40) return bad();
  if (path === 'name') return { ok: true, path, part: 'name' };
  if (path === 'layer') return { ok: true, path, part: 'layer' };
  const direct = kind.fields.find((f) => f.path === path);
  if (direct) return { ok: true, path, part: 'field', field: direct };
  const m = /^([A-Za-z]+)\.(\d{1,6})(?:\.([xyz]|bulge|radius))?$/.exec(path);
  if (m) {
    const field = kind.fields.find((f) => f.path === m[1] && f.type === 'points');
    if (field && (m[3] !== 'bulge' || field.bulge) && (m[3] !== 'radius' || field.radius) && (m[3] !== 'z' || !field.flat)) {
      const i = Number(m[2]);
      const list = Array.isArray(obj[field.path]) ? obj[field.path] : [];
      if (i >= list.length) {
        return { ok: false, error: `There is no ${field.path}.${i}: ${who} has ${list.length} points, ${field.path}.0 to ${field.path}.${list.length - 1}.` };
      }
      return { ok: true, path: `${field.path}.${i}${m[3] ? `.${m[3]}` : ''}`, part: m[3] ? 'coord' : 'point', field, index: i, coord: m[3] || null };
    }
  }
  const c = /^([A-Za-z]+)\.([xyz])$/.exec(path);
  if (c) {
    const field = kind.fields.find((f) => f.path === c[1] && f.type === 'point');
    if (field) return { ok: true, path, part: 'coord', field, index: null, coord: c[2] };
  }
  return bad();
}

/** The value at a path in an object, or undefined when the path names nothing there. */
export function getPath(obj, path) {
  const info = pathInfo(obj, path);
  if (!info.ok) return undefined;
  if (info.part === 'name') return obj.name;
  if (info.part === 'layer') return obj.layer ?? null;
  if (info.part === 'field') return info.field.optional ? obj[info.field.path] ?? null : obj[info.field.path];
  const pt = info.index === null ? obj[info.field.path] : obj[info.field.path][info.index];
  if (info.part === 'point') return pt;
  if (!isObj(pt)) return undefined;
  return info.coord === 'bulge' || info.coord === 'radius' ? pt[info.coord] || 0 : pt[info.coord];
}

/** Puts value at a path in obj (in place). False when the path names nothing there. */
export function setPath(obj, path, value) {
  const info = pathInfo(obj, path);
  if (!info.ok) return false;
  if (info.part === 'name') obj.name = value;
  else if (info.part === 'layer') setLayer(obj, value);
  else if (info.part === 'field') putField(obj, kindOf(obj), info.field, value);
  else if (info.part === 'point') obj[info.field.path][info.index] = value;
  else {
    const pt = info.index === null ? obj[info.field.path] : obj[info.field.path][info.index];
    if (!isObj(pt)) return false;
    if ((info.coord === 'bulge' || info.coord === 'radius') && !value) delete pt[info.coord];
    else pt[info.coord] = value;
  }
  return true;
}

/** Puts obj's keys in the order given, dropping the ones whose value is undefined (obj is changed in place). */
function reorder(obj, entries) {
  for (const k of Object.keys(obj)) delete obj[k];
  for (const [k, v] of entries) if (v !== undefined) obj[k] = v;
}
/** An optional field set, or taken out when it is empty, in its place in the stored order. */
function putField(obj, kind, field, value) {
  if (!field.optional) { obj[field.path] = value; return; }
  const old = { ...obj };
  const v = value === null || value === undefined ? undefined : value;
  reorder(obj, [...COMMON.map((k) => [k, old[k]]), ...kind.fields.map((f) => [f.path, f === field ? v : old[f.path]])]);
}
/** The object's layer set, or taken away (null: back on its kind's own), in its stored place. */
export function setLayer(obj, value) {
  const { id, kind, name, layer, ...rest } = obj;
  void layer;
  reorder(obj, [['id', id], ['kind', kind], ['name', name], ['layer', value || undefined], ...Object.entries(rest)]);
}
