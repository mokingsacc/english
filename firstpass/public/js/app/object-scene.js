// What a view needs to draw the objects in one frame (docs/design.md Phase 2): each object's entry from the shape cache
// (app/shapes.js), which ones are selected and under the cursor, the one being dragged with its cheap preview, and the
// grips of the selected objects that have room on screen. Shared by the plan view (app/frame.js) and, later, the 3D
// view; no DOM, so tests/page/objects-view.test.mjs checks it.
//
//   const objects = createObjectScene(shapes);
//   objects.build(state, cam, hoverKey) -> { list, dragId, drag, selected, hover, grips, gripsHidden }
//     drag: { entry, preview } for a surface (only the triangles round the moved point are worked out again, never the
//     whole surface), { shape } for any other kind (its shape is cheap); null when nothing is dragged.
//     grips: [{ key: 'obj:S1:points.3', obj: 'S1', path, x, y, z, sx, sy }] in screen order, thinned so a grip shows
//     only where there is room for it (GRIP.room px); gripsHidden counts the ones on screen left out.
import { objectsOf, pathInfo, shapeOf } from '../engine/objects.js';
import { selectedObjectIds, objIdOf } from './selection.js';
import { draftObject } from './object-drag.js';
import { meshList, starOf, starPreview, thinGrips } from '../draw/object-paint.js';
import { GRIP } from '../draw/colors.js';

export const gripKey = (id, path) => `obj:${id}:${path}`;

/**
 * A view box ({ x0, y0, x1, y1 }, or null) grown to take in every object, from their boxes in the shape cache; the
 * first view and zoom extents use it, so an object far from the roundabout is on screen too.
 */
export function boxWithObjects(box, objects, shapes) {
  let out = box ? { ...box } : null;
  for (const o of objects || []) {
    const e = shapes.entry(o), b = e && e.bounds;
    if (!b || ![b.minX, b.minY, b.maxX, b.maxY].every(Number.isFinite)) continue;
    if (!out) out = { x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY };
    else out = { x0: Math.min(out.x0, b.minX), y0: Math.min(out.y0, b.minY), x1: Math.max(out.x1, b.maxX), y1: Math.max(out.y1, b.maxY) };
  }
  return out;
}

/** The object id and path of an object grip's key ('obj:S1:points.3'), or null for a roundabout grip. */
export function gripOf(key) {
  const m = typeof key === 'string' ? /^obj:([A-Z]+[0-9]+):(.+)$/.exec(key) : null;
  return m ? { id: m[1], path: m[2] } : null;
}

export function createObjectScene(shapes) {
  let thinKey = '', thinned = { shown: [], hidden: 0 };
  let dragFor = null, dragPart = null;

  /** The drawing of the object being dragged, worked out once per draft (the store makes a new draft on each move). */
  function dragOf(d) {
    if (d === dragFor) return dragPart;
    dragFor = d;
    const base = shapes.entry(d.base);
    dragPart = null;
    if (base && base.shape.mesh) {
      const info = pathInfo(d.base, d.path);
      const L = shapes.memo(base, 'mesh2d', (x) => meshList(x.shape));
      if (info.ok && Number.isInteger(info.index) && L) {
        const v = info.index;
        const star = shapes.memo(base, `star:${v}`, (x) => starOf(x.shape.mesh, v));
        dragPart = { entry: base, preview: starPreview(base.shape.mesh, star, v, d.at, L.every, L.majorEvery) };
      }
    }
    if (!dragPart) dragPart = { shape: shapeOf(draftObject(d.base, d.path, d.at)) };
    return dragPart;
  }

  function gripList(e) {
    return shapes.memo(e, 'gripList', (x) => x.grips.map((g) => ({ key: gripKey(x.id, g.path), obj: x.id, path: g.path, x: g.x, y: g.y, z: Number.isFinite(g.z) ? g.z : null })));
  }

  function build(st, cam, hoverKey = null) {
    const list = shapes.entries(objectsOf(st.project));
    const byId = new Map(list.map((e) => [e.id, e]));
    const ids = selectedObjectIds(st.selection).filter((id) => byId.has(id));
    const d = st.objectDraft && byId.has(st.objectDraft.id) ? st.objectDraft : null;
    const hot = d ? gripKey(d.id, d.path) : null;
    // Thinning looks at every grip of the selection, so it is done again only when the view, the objects or the
    // selection change; the dragged grip is kept (first) and drawn where the hand has it.
    const key = `${cam.version}|${cam.w}x${cam.h}|${shapes.version}|${ids.join(',')}|${hot || ''}`;
    if (key !== thinKey) {
      thinKey = key;
      const all = [];
      for (const id of ids) for (const g of gripList(byId.get(id))) all.push(g);
      thinned = thinGrips(all, cam, GRIP.room, hot ? new Set([hot]) : null);
    }
    let grips = thinned.shown;
    if (hot) {
      grips = grips.map((g) => (g.key === hot ? { ...g, x: d.at.x, y: d.at.y, z: d.at.z, sx: cam.sx(d.at.x), sy: cam.sy(d.at.y) } : g));
    }
    return {
      list,
      dragId: d ? d.id : null,
      drag: d ? dragOf(d) : null,
      selected: new Set(ids),
      hover: objIdOf(hoverKey),
      grips,
      gripsHidden: thinned.hidden,
    };
  }

  return { build };
}
