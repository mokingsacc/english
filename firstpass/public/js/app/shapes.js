// The per object shape cache, shared by the plan view and the 3D view: each object's kind shape (engine/objects.js
// shapeOf), its grips, its box and, when asked, its measures, worked out once and kept until that object changes. A
// change to one object (hers, or Claude's arriving through the poll) rebuilds that object only; a project copied whole
// (every change makes a fresh copy) or a rename keeps every shape, since an entry is matched by its id and the text of
// its own fields, not by the object's place in memory. Pure (no DOM); tests/page/objects-view.test.mjs checks it.
//
//   const shapes = createShapeCache();
//   shapes.entries(objects) -> [entry]   one per object, in order; the same array back while nothing changed
//   shapes.entry(obj) -> entry           entry = { id, kind, obj, shape, grips, bounds, ms, memo }
//   shapes.measures(entry)               the kind's measures, worked out the first time they are asked for
//   shapes.memo(entry, name, make)       a value made once per entry by another part (paint lists, pick data, 3D buffers)
//   shapes.version                       goes up whenever the list of entries changes
// An entry's shape is never changed after it is made, so a part may keep anything it builds from it in memo.
import { kindOf, shapeOf, measuresOf, gripsOf, boundsOf, fieldsOf } from '../engine/objects.js';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** The text that decides whether an object's shape must be worked out again: its kind and its own fields. */
export function shapeKey(obj) {
  try { return `${obj.kind}|${JSON.stringify(fieldsOf(obj))}`; } catch { return `${obj && obj.kind}|?`; }
}

export function createShapeCache() {
  const byRef = new WeakMap();   // the object as it sits in the project: its entry, with no text compared
  const byId = new Map();        // id: the last entry made for it
  const stats = { builds: 0, lastBuildMs: 0 };
  let lastList = null, lastEntries = [], version = 0;

  function build(obj, key) {
    const t0 = now();
    const shape = shapeOf(obj);
    const e = {
      id: obj.id, kind: obj.kind, key, obj, shape, grips: gripsOf(obj), bounds: boundsOf(obj),
      has: kindOf(obj) !== null, ms: 0, memo: Object.create(null), _measures: null,
    };
    e.ms = now() - t0;
    stats.builds++;
    stats.lastBuildMs = e.ms;
    return e;
  }

  function entry(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const known = byRef.get(obj);
    if (known) return known;
    const key = shapeKey(obj);
    let e = byId.get(obj.id);
    if (!e || e.key !== key) {
      e = build(obj, key);
      byId.set(obj.id, e);
    } else e.obj = obj;   // the same shape: the newest object (its name may differ) rides along
    byRef.set(obj, e);
    return e;
  }

  function entries(objects) {
    const list = Array.isArray(objects) ? objects : [];
    if (list === lastList) return lastEntries;
    const out = list.map(entry).filter(Boolean);
    const same = out.length === lastEntries.length && out.every((e, i) => e === lastEntries[i] && e.obj === list[i]);
    // Entries of objects no longer in the drawing go, so a removed surface's points are not kept.
    const ids = new Set(out.map((e) => e.id));
    for (const id of byId.keys()) if (!ids.has(id)) byId.delete(id);
    lastList = list;
    if (!same) { lastEntries = out; version++; }
    return lastEntries;
  }

  return {
    entry,
    entries,
    measures(e) {
      if (!e) return [];
      if (!e._measures) e._measures = measuresOf(e.obj, e.shape);
      return e._measures;
    },
    memo(e, name, make) {
      if (!(name in e.memo)) e.memo[name] = make(e);
      return e.memo[name];
    },
    get version() { return version; },
    stats,
    /** Every entry goes (a project opened afresh). */
    clear() { byId.clear(); lastList = null; lastEntries = []; version++; },
  };
}
