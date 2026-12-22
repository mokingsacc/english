// Dragging one point of an object by its grip, for every view: the plan view (ui/viewport.js) hands it plan points, the
// 3D view points with an elevation (draw3d/pick3.js levelPoint and levelChange give them). While the hand moves,
// the point's new place is kept as the store's objectDraft ({ id, path, at, base }), which every view draws instead of
// the object as saved; on release ONE change is made, a set_object of that point, so one undo takes it back.
// A grip that is no point of the object (the middle of a line, an arc's end, a circle's edge: `virtual` in the kind's
// grips) changes the object through its kind's dragGrip(obj, path, P), and the release is a put_object of the whole.
// A change from Claude (or another window) can reach the object while she holds its point. follow(project), called on
// every new copy of the project, and commit() both hold the drag against the object as it is now (holdOver): when his
// change left her point alone the drag goes on over his object (his other changes show, and her release keeps them);
// when he changed only the point's elevation and she had not, she keeps his; when he moved her point, changed an
// elevation she was changing, added or took out points (their numbers may have moved) or removed the object, the drag
// stops and nothing of hers is sent, with one plain line saying why. So her release never puts back a value he set.
//
//   const drag = createObjectDrag(app);
//   drag.start({ id: 'S1', path: 'points.3' }) -> state | null    drag.move({ x, y }) or drag.move({ x, y, z })
//   drag.fields() the dynamic input box's fields (Easting, Northing, Elevation; a circle's edge its Radius)
//   drag.enter(values) moves the point to typed values, in the order of fields()    drag.shown() their values now
//   drag.follow(project) -> null | { stopped, text }   drag.commit() -> { ok, nothing?, summary?, error? }
//   drag.cancel()   drag.active()   drag.state()
//   draftObject(base, path, at) -> the object with that one point moved (pure; its other points are shared, not copied)
//   holdOver(held, obj) -> { ok: true, base, from, now, words, note? } | { ok: false, why }   (pure)
import { kindOf, objectsOf, pathInfo, getPath, gripsOf } from '../engine/objects.js';
import { r3, ft, pointWords } from '../engine/kinds/fields.js';
import { shapeKey } from './shapes.js';

const fin = Number.isFinite;

/** Whether a path names one whole point: points.3 of a line or a surface, or a point object's at. */
const isPoint = (info) => info.ok && (info.part === 'point' || (info.part === 'field' && info.field.type === 'point'));
/** Whether a path is a grip that is no point of the object, such as the middle of a line's piece: 'mid.2'. */
const VIRTUAL = /^(mid|quad|from|to|curve)\.\d+$/;
export const isVirtual = (path) => VIRTUAL.test(String(path));

/** The object with the point at path replaced by at. Only the list holding that point is copied. */
export function draftObject(base, path, at) {
  if (isVirtual(path)) {
    const kind = kindOf(base);
    try { return kind && kind.dragGrip ? { ...base, ...kind.dragGrip(base, path, at) } : base; } catch { return base; }
  }
  const info = pathInfo(base, path);
  if (!isPoint(info)) return base;
  const f = info.field.path;
  if (info.index === null || info.index === undefined) return { ...base, [f]: at };
  const list = base[f].slice();
  list[info.index] = keepShape(at, base[f][info.index]);
  return { ...base, [f]: list };
}
/** A polyline's point keeps the arc that starts there when it moves, and an alignment's its curve. */
const keepShape = (at, was) => ({ ...at, ...(was && was.bulge && at.bulge === undefined ? { bulge: was.bulge } : {}), ...(was && was.radius && at.radius === undefined ? { radius: was.radius } : {}) });

/** "point 4 of Surface 1", "the middle of segment 2 of Line 1", or the object's name for a one-point object. */
export function gripWords(obj, path) {
  if (isVirtual(path)) {
    const [what, i] = String(path).split('.');
    const many = Array.isArray(obj.points);
    return { mid: many ? `the middle of segment ${Number(i) + 1} of ${obj.name}` : `the middle of ${obj.name}`, quad: `the edge of ${obj.name}`, from: `the start of ${obj.name}`, to: `the end of ${obj.name}` }[what];
  }
  const info = pathInfo(obj, path);
  if (!info.ok) return obj && obj.name ? obj.name : 'the point';
  if (info.part === 'field' && info.field.path === 'center') return `the center of ${obj.name}`;
  return info.index === null || info.index === undefined ? obj.name : `${pointWords(info.index)} of ${obj.name}`;
}

const clean = (p, z) => ({ x: r3(p.x), y: r3(p.y), z: z === null || z === undefined ? null : r3(z) });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const elevationOf = (p) => (p && fin(p.z) ? p.z : null);

/**
 * The drag held against the object as it is now (obj; undefined when it is gone). held: { id, path, base, from, now,
 * words }. Answers how the drag goes on, or why it stops:
 *   { ok: true, base: obj, from, now, words, note? }  her point is as she took it (or only its elevation changed and she
 *     had not changed it: she keeps his, and note says so); the drag goes on drawn over obj
 *   { ok: false, why }  the object went, it has more or fewer points than when she took one, her point was moved, or its
 *     elevation changed while she was changing it
 */
export function holdOver(held, obj) {
  const words = held.words;
  if (!obj) return { ok: false, why: `${held.base.name} was removed while you were moving its point, so nothing was moved.` };
  if (obj === held.base) return { ok: true, base: obj, from: held.from, now: held.now, words };
  if (isVirtual(held.path)) {
    // The whole object is written on release, so any other change to it ends the drag.
    if (shapeKey(obj) === shapeKey(held.base)) return { ok: true, base: obj, from: held.from, now: held.now, words: gripWords(obj, held.path) };
    return { ok: false, why: `${obj.name} was changed by another change while you held it, so your move was not made. Take its grip again to move it from where it is now.` };
  }
  const info = pathInfo(obj, held.path);
  const was = pathInfo(held.base, held.path);
  const list = (o, i) => (i.ok && i.index !== null && i.index !== undefined && Array.isArray(o[i.field.path]) ? o[i.field.path].length : -1);
  if (!isPoint(info) || list(obj, info) !== list(held.base, was)) {
    return { ok: false, why: `While you held ${words}, points were added to it or taken out, so its points are numbered differently and your move was not made. Take the grip again to move it.` };
  }
  const cur = getPath(obj, held.path);
  if (!cur || cur.x !== held.from.x || cur.y !== held.from.y) {
    return { ok: false, why: `${cap(words)} was moved by another change while you held it, so your move was not made. Take its grip again to move it from where it is now.` };
  }
  const z = elevationOf(cur);
  const after = { base: obj, words: gripWords(obj, held.path) };
  if (z === held.from.z) return { ok: true, ...after, from: held.from, now: held.now };
  if (held.now.z !== held.from.z) {
    return { ok: false, why: `The elevation of ${words} was changed by another change while you were changing it, so your change was not made. Take its grip again to change it from where it is now.` };
  }
  const note = z === null
    ? `${cap(after.words)} had its elevation taken away by another change while you held it. Your move keeps it without one.`
    : `${cap(after.words)} was given an elevation of ${ft(z)} ft by another change while you held it. Your move keeps that elevation.`;
  return { ok: true, ...after, from: { ...held.from, z }, now: { ...held.now, z }, note };
}

export function createObjectDrag(app) {
  let d = null;

  function publish() {
    app.store.set({ objectDraft: d ? { id: d.id, path: d.path, at: d.now, base: d.base } : null }, 'objdraft');
  }
  const isEdge = () => !!d && /^quad\./.test(d.path);
  const radiusNow = () => { const o = draftObject(d.base, d.path, d.now); return ft(o.radius); };

  const api = {
    /** Takes the grip at path of object id: its point as it stands now. Null when there is no such point. */
    start({ id, path }) {
      const obj = objectsOf(app.store.get().project).find((o) => o.id === id);
      if (!obj) return null;
      const own = isVirtual(path);
      const info = own ? { path } : pathInfo(obj, path);
      const v = own ? gripsOf(obj).find((g) => g.path === path) : getPath(obj, path);
      if ((!own && !isPoint(info)) || !v || !fin(v.x) || !fin(v.y)) return null;
      const from = { x: v.x, y: v.y, z: fin(v.z) ? v.z : null };
      d = { id, path: info.path, base: obj, from, now: { ...from }, words: gripWords(obj, info.path) };
      publish();
      return d;
    },
    /**
     * A new copy of the project arrived (Claude's change, another window's, her own saved): the drag goes on over the
     * object as it is now, or stops. Null when there is nothing to say; { stopped, text } otherwise (text is her line).
     */
    follow(project) {
      if (!d) return null;
      const obj = objectsOf(project).find((o) => o.id === d.id);
      if (obj === d.base) return null;
      const h = holdOver(d, obj);
      if (!h.ok) { d = null; publish(); return { stopped: true, text: h.why }; }
      d.base = h.base; d.from = h.from; d.now = h.now; d.words = h.words;
      publish();
      return h.note ? { stopped: false, text: h.note } : null;
    },
    /** Moves the point: { x, y } keeps its elevation; { x, y, z } sets that too (null takes it away). */
    move(p) {
      if (!d || !p || !fin(p.x) || !fin(p.y)) return false;
      const next = clean(p, 'z' in p && !isVirtual(d.path) ? p.z : d.now.z);
      if (next.x === d.now.x && next.y === d.now.y && next.z === d.now.z) return false;
      d.now = next;
      publish();
      return true;
    },
    /** The dynamic input box's fields: the point's easting, northing and elevation (left empty for none), or a radius. */
    fields() {
      if (!d) return [];
      if (isEdge()) return [{ label: 'Radius', unit: 'ft', text: radiusNow() }];
      return [
        { label: 'Easting', unit: 'ft', text: ft(d.now.x) },
        { label: 'Northing', unit: 'ft', text: ft(d.now.y) },
        ...(isVirtual(d.path) ? [] : [{ label: 'Elevation', unit: 'ft', text: d.now.z === null ? '' : ft(d.now.z), optional: true }]),
      ];
    },
    /** The values typed in the box, in the order of fields(). */
    enter(vals) {
      if (!d) return false;
      if (!isEdge()) return api.move(vals.length > 2 ? { x: vals[0], y: vals[1], z: vals[2] } : { x: vals[0], y: vals[1] });
      const c = d.base.center, u = Math.hypot(d.from.x - c.x, d.from.y - c.y) || 1;
      return api.move({ x: c.x + ((d.from.x - c.x) / u) * vals[0], y: c.y + ((d.from.y - c.y) / u) * vals[0] });
    },
    /** The box's values now, in the order of fields(). */
    shown() { return d ? { values: api.fields().map((f) => f.text), note: '' } : null; },
    /** Ends the drag with one change: the point where it now is, held against the object as it is now first. */
    commit() {
      if (!d) return { ok: true, nothing: true };
      const h = holdOver(d, objectsOf(app.store.get().project).find((o) => o.id === d.id));
      const s = h.ok ? { ...d, ...h } : d;
      d = null;
      publish();
      if (!h.ok) return { ok: false, error: h.why };
      if (s.now.x === s.from.x && s.now.y === s.from.y && s.now.z === s.from.z) return { ok: true, nothing: true };
      if (isVirtual(s.path)) return app.change([app.op.putObject(s.id, draftObject(s.base, s.path, s.now))]);
      return app.change([app.op.setObject(s.id, s.path, keepShape({ ...s.now }, getPath(s.base, s.path)))]);
    },
    /** Puts the point back: no change is made. */
    cancel() {
      if (!d) return false;
      d = null;
      publish();
      return true;
    },
    active: () => !!d,
    state: () => d,
  };
  return api;
}
