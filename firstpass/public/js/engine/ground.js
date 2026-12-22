// The ground a design is set on: the surface marked Existing ground, else the first one that is not marked Drawing only.
//
//   groundOf(objects) -> the surface object, or null       groundAt(surface) -> (x, y) => elevation, or null outside it
// Finding the triangle under a place needs them sorted once; that is kept with the surface.

import { shapeOf } from './objects.js';
import { sampler } from './tin.js';

export function groundOf(objects) {
  const surfaces = (objects || []).filter((o) => o && o.kind === 'surface');
  return surfaces.find((o) => o.use === 'ground') || surfaces.find((o) => o.use !== 'other') || null;
}

const samplers = new WeakMap();
export function groundAt(surface) {
  let at = samplers.get(surface);
  if (!at) { at = sampler(shapeOf(surface).mesh); samplers.set(surface, at); }
  return at;
}
