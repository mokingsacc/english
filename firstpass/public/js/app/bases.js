// The drawings attached under the design (XATTACH): a DXF of hers shown faded beneath it, snapped to and copied from, but no
// part of the project. Each is kept in this browser's own store for its project (app/keep.js) and is never sent anywhere,
// so Claude does not see it and another computer has to attach it again.
//   const B = createBases({ keep, request });   await B.open(project id)        the project's own, from the store
//   B.list() -> [{ id, name, on, added, sheet, index, off: Set of layer names, core }]    B.version  goes up with every change
//   await B.attach({ name, sheet, core }) -> { base, kept }    B.detach(id)    B.show(id, on)    B.showLayer(id, layer, on)
//   B.near(x, y, R) -> items for findSnap (app/snaps.js), their keys 'base:<id>:<path>'
//   B.pick(x, y, R, first?) -> that key of the nearest line, or null; one on a layer for which first(name) is true goes before
//     every other within R      B.at(key) -> { base, i, layer }      B.objects(key) -> it as the drawing's own objects, to light up or to copy
//   B.extents() -> the box most of what shows lies in, or null     B.sheets() -> [{ sheet, index, shown }], what shows, to print
//   B.face: { on, key, paint, late } for draw/layers.js
import { createSheetIndex } from '../engine/import/sheet-index.js';
import { pathObjects } from '../engine/import/as-objects.js';
import { paintSheet } from '../draw/paint-base.js';

export function createBases({ keep, request = () => {}, now = () => Date.now() }) {
  let project = null, list = [], version = 0, turn = 0;
  const changed = () => { version++; request('bases'); };
  const loaded = (r) => ({ id: r.id, name: r.name, added: r.added, on: r.on !== false, off: new Set(r.off || []), core: r.core, sheet: r.sheet, index: createSheetIndex(r.sheet) });
  const record = (b) => ({ id: b.id, project, name: b.name, added: b.added, on: b.on, off: [...b.off], core: b.core, sheet: b.sheet });
  const shown = (b) => { const on = b.sheet.layers.map((l) => !b.off.has(l.name)); return (i) => on[i]; };
  const get = (id) => list.find((b) => b.id === id) || null;

  const B = {
    get version() { return version; },
    list: () => list,
    async open(id) {
      if (id === project) return;
      project = id; list = [];
      const mine = ++turn;
      changed();
      const got = await keep.all(id);
      if (mine !== turn || !got.length) return;
      list = got.sort((a, b) => a.added - b.added).map(loaded);
      changed();
    },
    async attach({ name, sheet, core }) {
      const id = `${project}/${now()}-${list.length}`, off = sheet.layers.filter((l) => !l.on).map((l) => l.name);
      const b = loaded({ id, name, added: now(), on: true, off, core: core || sheet.bounds, sheet });
      list = [...list, b];
      changed();
      return { base: b, kept: await keep.put(record(b)) };
    },
    detach(id) { const b = get(id); if (!b) return null; list = list.filter((x) => x !== b); keep.remove(id); changed(); return b; },
    show(id, on) { const b = get(id); if (b && b.on !== on) { b.on = on; keep.put(record(b)); changed(); } },
    showLayer(id, layer, on) { const b = get(id); if (!b) return; for (const l of [layer].flat()) { if (on) b.off.delete(l); else b.off.add(l); } keep.put(record(b)); changed(); },
    near(x, y, R) {
      const out = [];
      for (const b of list) if (b.on) { const see = shown(b); for (const i of b.index.within(x - R, y - R, x + R, y + R)) if (see(b.sheet.p[i * 5 + 2])) out.push({ key: `base:${b.id}:${i}`, ...b.index.item(i) }); }
      return out;
    },
    pick(x, y, R, first = null) {
      const nearest = (fits) => {
        let best = null;
        for (const b of list) if (b.on) { const see = shown(b), q = b.index.nearest(x, y, R, fits ? (l) => see(l) && fits(b.sheet.layers[l].name) : see); if (q && (!best || q.d < best.d)) best = { key: `base:${b.id}:${q.i}`, d: q.d }; }
        return best && best.key;
      };
      return (first && nearest(first)) || nearest(null);
    },
    at(key) { const m = /^base:(.*):(\d+)$/.exec(key || ''), b = m && get(m[1]); return b && Number(m[2]) < b.index.n ? { base: b, i: Number(m[2]), layer: b.sheet.layers[b.sheet.p[Number(m[2]) * 5 + 2]].name } : null; },
    objects(key) { const at = B.at(key); return at ? pathObjects(at.base.sheet, at.i).map((o, k) => ({ id: `n${k}`, name: '', ...o })) : []; },
    sheets: () => list.filter((b) => b.on).map((b) => ({ sheet: b.sheet, index: b.index, shown: shown(b) })),
    extents() {
      const boxes = list.filter((b) => b.on && b.core).map((b) => b.core);
      return boxes.length ? { x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) } : null;
    },
    face: {
      on: () => list.some((b) => b.on),
      key: () => version,
      paint(ctx, cam) { for (const b of list) if (b.on) paintSheet(ctx, cam, b.sheet, b.index, { shown: shown(b) }); },
    },
  };
  return B;
}
