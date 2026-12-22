// Dragging one point of an object by its grip, for every view: the plan view (ui/viewport.js) hands it plan points, the
// 3D view will hand it points with a level (draw3d/pick3.js levelPoint and levelChange give them). While the hand moves,
// the point's new place is kept as the store's objectDraft ({ id, path, at, base }), which every view draws instead of
// the object as saved; on release ONE change is made, a set_object of that point, so one undo takes it back.
// A change from Claude (or another window) can reach the object while she holds its point. follow(project), called on
// every new copy of the project, and commit() both hold the drag against the object as it is now (holdOver): when his
// change left her point alone the drag goes on over his object (his other changes show, and her release keeps them);
// when he changed only the point's level and she had not, she keeps his level; when he moved her point, changed a level
// she was changing, added or took out points (their numbers may have moved) or removed the object, the drag stops and
// nothing of hers is sent, with one plain line saying why. So her release never puts back a value he set.
//
//   const drag = createObjectDrag(app);
//   drag.start({ id: 'S1', path: 'points.3' }) -> state | null    drag.move({ x, y }) or drag.move({ x, y, z })
//   drag.fields() the dynamic input box's fields (Easting, Northing, Level)   drag.shown() their values now
//   drag.follow(project) -> null | { stopped, text }   drag.commit() -> { ok, nothing?, summary?, error? }
//   drag.cancel()   drag.active()   drag.state()
//   draftObject(base, path, at) -> the object with that one point moved (pure; its other points are shared, not copied)
//   holdOver(held, obj) -> { ok: true, base, from, now, words, note? } | { ok: false, why }   (pure)
import { objectsOf, pathInfo, getPath } from '../engine/objects.js';
import { r3, ft, pointWords } from '../engine/kinds/fields.js';

const fin = Number.isFinite;

/** Whether a path names one whole point: points.3 of a line or a surface, or a point object's at. */
const isPoint = (info) => info.ok && (info.part === 'point' || (info.part === 'field' && info.field.type === 'point'));

/** The object with the point at path replaced by at. Only the list holding that point is copied. */
export function draftObject(base, path, at) {
  const info = pathInfo(base, path);
  if (!isPoint(info)) return base;
  const f = info.field.path;
  if (info.index === null || info.index === undefined) return { ...base, [f]: at };
  const list = base[f].slice();
  list[info.index] = at;
  return { ...base, [f]: list };
}

/** "point 4 of Surface 1", or the object's name for a one-point object. */
export function gripWords(obj, path) {
  const info = pathInfo(obj, path);
  if (!info.ok) return obj && obj.name ? obj.name : 'the point';
  return info.index === null || info.index === undefined ? obj.name : `${pointWords(info.index)} of ${obj.name}`;
}

const clean = (p, z) => ({ x: r3(p.x), y: r3(p.y), z: z === null || z === undefined ? null : r3(z) });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const levelOf = (p) => (p && fin(p.z) ? p.z : null);

/**
 * The drag held against the object as it is now (obj; undefined when it is gone). held: { id, path, base, from, now,
 * words }. Answers how the drag goes on, or why it stops:
 *   { ok: true, base: obj, from, now, words, note? }  her point is as she took it (or only its level changed and she had
 *     not changed the level: she keeps his, and note says so); the drag goes on drawn over obj
 *   { ok: false, why }  the object went, it has more or fewer points than when she took one, her point was moved, or its
 *     level changed while she was changing it
 */
export function holdOver(held, obj) {
  const words = held.words;
  if (!obj) return { ok: false, why: `${held.base.name} was removed while you were moving its point, so nothing was moved.` };
  if (obj === held.base) return { ok: true, base: obj, from: held.from, now: held.now, words };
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
  const z = levelOf(cur);
  const after = { base: obj, words: gripWords(obj, held.path) };
  if (z === held.from.z) return { ok: true, ...after, from: held.from, now: held.now };
  if (held.now.z !== held.from.z) {
    return { ok: false, why: `The level of ${words} was changed by another change while you were changing it, so your change was not made. Take its grip again to change it from where it is now.` };
  }
  const note = z === null
    ? `${cap(after.words)} had its level taken away by another change while you held it. Your move keeps it without a level.`
    : `${cap(after.words)} was given a level of ${ft(z)} ft by another change while you held it. Your move keeps that level.`;
  return { ok: true, ...after, from: { ...held.from, z }, now: { ...held.now, z }, note };
}

export function createObjectDrag(app) {
  let d = null;

  function publish() {
    app.store.set({ objectDraft: d ? { id: d.id, path: d.path, at: d.now, base: d.base } : null }, 'objdraft');
  }

  return {
    /** Takes the grip at path of object id: its point as it stands now. Null when there is no such point. */
    start({ id, path }) {
      const obj = objectsOf(app.store.get().project).find((o) => o.id === id);
      if (!obj) return null;
      const info = pathInfo(obj, path);
      const v = getPath(obj, path);
      if (!isPoint(info) || !v || !fin(v.x) || !fin(v.y)) return null;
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
    /** Moves the point: { x, y } keeps its level; { x, y, z } sets the level too (null takes it away). */
    move(p) {
      if (!d || !p || !fin(p.x) || !fin(p.y)) return false;
      const next = clean(p, 'z' in p ? p.z : d.now.z);
      if (next.x === d.now.x && next.y === d.now.y && next.z === d.now.z) return false;
      d.now = next;
      publish();
      return true;
    },
    /** The dynamic input box's fields: the point's easting and northing, and its level (left empty for no level). */
    fields() {
      if (!d) return [];
      return [
        { label: 'Easting', unit: 'ft', text: ft(d.now.x) },
        { label: 'Northing', unit: 'ft', text: ft(d.now.y) },
        { label: 'Level', unit: 'ft', text: d.now.z === null ? '' : ft(d.now.z), optional: true },
      ];
    },
    /** The box's values now, in the order of fields(). */
    shown() { return d ? { values: [ft(d.now.x), ft(d.now.y), d.now.z === null ? '' : ft(d.now.z)], note: '' } : null; },
    /** Ends the drag with one change: the point where it now is, held against the object as it is now first. */
    commit() {
      if (!d) return { ok: true, nothing: true };
      const h = holdOver(d, objectsOf(app.store.get().project).find((o) => o.id === d.id));
      const s = h.ok ? { ...d, ...h } : d;
      d = null;
      publish();
      if (!h.ok) return { ok: false, error: h.why };
      if (s.now.x === s.from.x && s.now.y === s.from.y && s.now.z === s.from.z) return { ok: true, nothing: true };
      return app.change([app.op.setObject(s.id, s.path, { ...s.now })]);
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
}
