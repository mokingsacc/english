// The design vehicles whose turns First Pass can draw and check, with the sizes AASHTO gives them, and the way one
// follows the line its front axle is driven along.
//
// Every length is in feet. A vehicle is one body (a single-unit truck or a bus) or a tractor and its trailer:
//   base     from the front axle to the rear axle (of the tractor, when there is a trailer)
//   trailer  from the hitch, which sits over the tractor's rear axle, to the trailer's rear axle; null without one
//   front    body ahead of the front axle        rear   body behind the last axle
//   turn     the radius its front axle's middle can turn on with the wheels hard over
// apron: true when its trailer may use the truck apron; a bus or a single-unit truck should not need it.
//
// The sizes are Table 2-2 of the NJDOT Roadway Design Manual (from AASHTO, A Policy on Geometric Design of Highways and
// Streets); WB-67's axle spacing is its published length and overhangs behind the same tractor as WB-62. The turning
// radii are the Green Book's centerline turning radii.

import { DEG } from './geom.js';

export const TRAILER_NOSE = 3; // ft of trailer ahead of the hitch

export const VEHICLES = [
  { id: 'SU-30', what: 'single-unit truck', width: 8, front: 4, base: 20, trailer: null, rear: 6, turn: 38, apron: false },
  { id: 'SU-40', what: 'three-axle single-unit truck', width: 8, front: 4, base: 25, trailer: null, rear: 10.5, turn: 47.4, apron: false },
  { id: 'BUS-40', what: 'city bus', width: 8.5, front: 6.3, base: 25.3, trailer: null, rear: 9, turn: 37.8, apron: false },
  { id: 'WB-40', what: 'intermediate semitrailer', width: 8, front: 3, base: 12.5, trailer: 25.5, rear: 4.5, turn: 36, apron: true },
  { id: 'WB-50', what: 'large semitrailer', width: 8.5, front: 3, base: 14.6, trailer: 35.4, rear: 2, turn: 41, apron: true },
  { id: 'WB-62', what: 'interstate semitrailer, 48 ft trailer', width: 8.5, front: 4, base: 19.5, trailer: 41, rear: 4.5, turn: 41, apron: true },
  { id: 'WB-67', what: 'interstate semitrailer, 53 ft trailer', width: 8.5, front: 4, base: 19.5, trailer: 45.5, rear: 4.5, turn: 41, apron: true },
];

/** The vehicle with this id (any case, with or without the dash), or null. */
export function vehicleById(id) {
  const key = String(id ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return VEHICLES.find((v) => v.id.replace('-', '') === key) || null;
}

/** Bumper to bumper, ft. */
export const vehicleLength = (v) => v.front + v.base + (v.trailer || 0) + v.rear;

/** The most its front wheels can be turned, radians: what makes the front axle's middle run on a circle of radius turn. */
export const steerLimit = (v) => Math.asin(v.base / v.turn);

/**
 * How the angle between a towed axle's body and the way it is pulled closes: pulled in a straight line for `ds` feet by a
 * point `len` feet ahead of its axle, the angle psi falls so that tan(psi / 2) shrinks by exp(-ds / len) (the tractrix).
 */
export function towedAngle(psi, ds, len) {
  return 2 * Math.atan(Math.tan(psi / 2) * Math.exp(-ds / len));
}

const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/**
 * The vehicle with its front axle's middle driven along the points [{ x, y }] in order: at each point its place as
 * { x, y } (the front axle), a (the heading of the tractor or body, radians counterclockwise from east), b (the
 * trailer's heading, the same as a without one) and steer (how far the front wheels are turned from the body). It starts
 * straight, in line with the first piece. Points closer than a hundredth of a foot are taken as one.
 */
export function follow(points, v, headings = null) {
  const out = [];
  let a = 0, b = 0, last = null;
  for (let k = 0; k < points.length; k++) {
    const p = points[k];
    if (last === null) {
      const q = points.find((o) => Math.hypot(o.x - p.x, o.y - p.y) > 0.01);
      if (!q) return [];
      a = headings ? headings.a : Math.atan2(q.y - p.y, q.x - p.x);
      b = headings ? headings.b : a;
      out.push({ x: p.x, y: p.y, a, b, steer: 0 });
      last = p;
      continue;
    }
    const ds = Math.hypot(p.x - last.x, p.y - last.y);
    if (ds <= 0.01) continue;
    const way = Math.atan2(p.y - last.y, p.x - last.x);
    const psi = wrap(way - a);
    const hx = last.x - v.base * Math.cos(a), hy = last.y - v.base * Math.sin(a);
    a = way - towedAngle(psi, ds, v.base);
    if (v.trailer) {
      const nx = p.x - v.base * Math.cos(a), ny = p.y - v.base * Math.sin(a);
      const dh = Math.hypot(nx - hx, ny - hy);
      if (dh > 1e-9) {
        const pull = Math.atan2(ny - hy, nx - hx);
        b = pull - towedAngle(wrap(pull - b), dh, v.trailer);
      }
    } else b = a;
    out.push({ x: p.x, y: p.y, a, b, steer: wrap(way - a) });
    last = p;
  }
  return out;
}

/** Where the middles of its axles are at one place from follow(): [front, rear or drive axle, trailer axle]. */
export function axlesAt(s, v) {
  const drive = { x: s.x - v.base * Math.cos(s.a), y: s.y - v.base * Math.sin(s.a) };
  const out = [{ x: s.x, y: s.y }, drive];
  if (v.trailer) out.push({ x: drive.x - v.trailer * Math.cos(s.b), y: drive.y - v.trailer * Math.sin(s.b) });
  return out;
}

/** The corners of its bodies at one place, each front left, front right, back right, back left: one or two of them. */
export function bodiesAt(s, v) {
  const h = v.width / 2;
  const box = (x, y, t, ahead, behind) => {
    const c = Math.cos(t), n = Math.sin(t);
    const at = (f, l) => ({ x: x + f * c - l * n, y: y + f * n + l * c });
    return [at(ahead, h), at(ahead, -h), at(-behind, -h), at(-behind, h)];
  };
  if (!v.trailer) return [box(s.x, s.y, s.a, v.front, v.base + v.rear)];
  const [, d] = axlesAt(s, v);
  return [box(s.x, s.y, s.a, v.front, v.base), box(d.x, d.y, s.b, TRAILER_NOSE, v.trailer + v.rear)];
}

/** How far its wheels are turned, in degrees, for a sentence. */
export const steerDegrees = (rad) => Math.abs(rad) / DEG;
