// Grip: a leg's crosswalk, taken by its middle on the splitter island. Moving it out along the leg sets it further back
// from the circle by the distance moved, and in toward the circle brings it nearer. A leg with no crosswalk has none.
import { legGeom, dot, sub, unit } from './frame.js';

const axisOf = (L) => (L && L.nose && L.far ? unit(sub(L.far, L.nose)) : null);

export default {
  id: 'crosswalk',
  on: 'leg',
  path: 'legs.*.crosswalkSetback',
  points(g) {
    const L = legGeom(g.result, g.leg.id), u = axisOf(L), C = u && (g.result.geometry.crosswalks || []).find((c) => c.leg === g.leg.id);
    if (!C) return [];
    const d = dot(sub(C.entry, L.nose), u);
    return [{ x: L.nose.x + u.x * d, y: L.nose.y + u.y * d }];
  },
  start(g) {
    const [p] = this.points(g);
    return p ? { p, u: axisOf(legGeom(g.result, g.leg.id)), was: g.leg.crosswalkSetback } : null;
  },
  value: (g, P, s) => (s ? Math.max(1, s.was + dot(sub(P, s.p), s.u)) : g.leg.crosswalkSetback),
};
