// What she has selected, as keys every view shares: 'round' (the roundabout on screen), 'leg:<id>' (one of its legs) and
// 'obj:<id>' (an object of the project, docs/design.md Phase 2). The store keeps the list (store.js selection); the plan
// view and the 3D view both read and write it through app.select, so selecting in one view selects in the other. Pure.
//   objKey('S1') -> 'obj:S1'   objIdOf('obj:S1') -> 'S1'   selectedObjects(state) -> [object]
//   keepSelection(selection, project, optionId) -> the keys whose leg or object is still there (after any change)
import { objectsOf } from '../engine/objects.js';

export const objKey = (id) => `obj:${id}`;
export const objIdOf = (key) => (typeof key === 'string' && key.startsWith('obj:') ? key.slice(4) : null);
export const isObjKey = (key) => objIdOf(key) !== null;

/** The ids of the selected objects, in the order she picked them. */
export function selectedObjectIds(selection) {
  return (selection || []).map(objIdOf).filter(Boolean);
}

/** The selected objects of the project, in the order she picked them. */
export function selectedObjects(state) {
  const objects = objectsOf(state && state.project);
  if (!objects.length) return [];
  const byId = new Map(objects.map((o) => [o.id, o]));
  return selectedObjectIds(state.selection).map((id) => byId.get(id)).filter(Boolean);
}

/** The keys still naming something in this project and option: the roundabout, its legs and the objects. */
export function keepSelection(selection, project, optionId) {
  const opt = project && project.options ? project.options.find((o) => o.id === optionId) || project.options[0] : null;
  const legs = new Set(opt ? opt.round.legs.map((l) => l.id) : []);
  const objects = new Set(objectsOf(project).map((o) => o.id));
  return (selection || []).filter((k) => k === 'round' || (k.startsWith('leg:') && legs.has(k.slice(4))) || objects.has(objIdOf(k)));
}
