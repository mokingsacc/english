// The two angles an entry is judged by, worked out as the guides measure them on the drawing.
//
// Entry angle (phi), after the WisDOT method that Michigan and Maryland print: line a-b leaves the middle of the entry
// lane where the lane crosses the edge of the circle (point a), along the lane's own direction there. Where the next
// exit is less than 100 ft on, line c-d does the same in the middle of that exit's lane (point d), and the angle between
// the two is twice phi. Where it is farther, or there is none, a-b runs on to the middle of the circulatory roadway
// (point c) and phi is the angle it makes there with the way traffic circulates.
//
// View angle (NCHRP Research Report 1043, section 9.5.4 and A.2): from a car at the yield line, how far left its driver
// has to look to see a car as far upstream as the intersection sight distance.

import { dist, dot, signedAngle, unit, sub, DEG } from '../geom.js';

/** Where the middle of a side's lane crosses the circle of radius Ri, and which way traffic goes there: { p, dir }. */
export function laneAtCircle(L, side, Ri) {
  const { sg, hw, sO, O, R, W, exit } = side;
  const q = sg * (hw + W / 2);
  const straight = L.P(sO, q);
  if (dist(straight, { x: 0, y: 0 }) < Ri) {
    // The circle is reached while the lane is still straight beside the island.
    const b2 = Ri * Ri - (q - L.offset) ** 2;
    if (!(b2 > 0)) return null;
    return { p: L.P(Math.sqrt(b2), q), dir: exit ? { ...L.u } : { x: -L.u.x, y: -L.u.y } };
  }
  // On the lane's middle arc, concentric with the curb: the crossing on the island's side.
  const r = R + W / 2, d = dist(O, { x: 0, y: 0 });
  const a = (r * r - Ri * Ri + d * d) / (2 * d), h2 = r * r - a * a;
  if (!(h2 >= 0) || !(d > 0)) return null;
  const h = Math.sqrt(h2), ex = -O.x / d, ey = -O.y / d;
  const at = [1, -1].map((s) => ({ x: O.x + a * ex - s * h * ey, y: O.y + a * ey + s * h * ex }));
  // The one nearer the leg's own axis, which is the island's side of the lane.
  const p = Math.abs(L.alpha(at[0])) < Math.abs(L.alpha(at[1])) ? at[0] : at[1];
  const v = unit(sub(p, O));
  return { p, dir: { x: v.y, y: -v.x } }; // both curb curves turn right
}

/**
 * The entry angle of leg i: { phi (degrees), method: 1 | 2, a, b, c, d } with the points of the construction, or null.
 * `near` is the distance between the splitter island's edge and the next exit below which method 1 is used.
 */
export function entryAngle(G, i, near) {
  const A = G.legs[i], B = G.legs[G.ccw[(G.pos[i] + 1) % G.legs.length]];
  const from = laneAtCircle(A, A.entrySide, G.Ri), out = laneAtCircle(B, B.exitSide, G.Ri);
  if (!from) return null;
  if (out && B !== A) {
    const v = unit(sub(out.p, B.exitO));
    const curb = { x: B.exitO.x + v.x * B.exitSide.R, y: B.exitO.y + v.y * B.exitSide.R };
    const apart = dist(A.Se, curb);
    if (apart < near) {
      const long = Math.max(20, 0.8 * apart);
      return {
        phi: -0.5 * signedAngle(from.dir, out.dir) / DEG, method: 1, apart, a: from.p, b: { x: from.p.x + from.dir.x * long, y: from.p.y + from.dir.y * long },
        c: { x: out.p.x - out.dir.x * long, y: out.p.y - out.dir.y * long }, d: out.p,
      };
    }
  }
  // On to the middle of the circulatory roadway.
  const b = dot(from.p, from.dir), k = dot(from.p, from.p) - G.Rm * G.Rm, h2 = b * b - k;
  if (!(h2 >= 0)) return null;
  const t = -b - Math.sqrt(h2);
  if (!(t > 0)) return null;
  const c = { x: from.p.x + from.dir.x * t, y: from.p.y + from.dir.y * t };
  const way = unit({ x: -c.y, y: c.x });
  return {
    phi: -signedAngle(from.dir, way) / DEG, method: 2, apart: null, a: from.p, b: { x: c.x + from.dir.x * 15, y: c.y + from.dir.y * 15 },
    c, d: { x: c.x + way.x * 25, y: c.y + way.y * 25 },
  };
}

/** The view angle of a leg's entry: { angle (degrees to the left), at, to } from the car at the yield line, or null. */
export function viewAngle(G, i, upstream) {
  const from = laneAtCircle(G.legs[i], G.legs[i].entrySide, G.Ri);
  if (!from || !upstream) return null;
  return { angle: signedAngle(from.dir, sub(upstream, from.p)) / DEG, at: from.p, dir: from.dir, to: upstream };
}
