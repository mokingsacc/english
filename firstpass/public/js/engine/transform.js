// Moving, turning, scaling and mirroring drawn objects: each maker gives a T that a kind's transform (kinds/<kind>.js)
// applies to its own fields, so a new kind works with every command that moves things. Angles are in degrees
// counterclockwise from east, as the CAD original gives them.
//
//   moveBy(dx, dy, dz)  rotateAbout(base, degrees)  scaleAbout(base, factor)  mirrorAcross(p, q)  -> T
//   T = { point(p) -> a new point, elevation kept (moveBy adds dz, scaleAbout scales it from the base's own when it has
//         one), angle(deg) -> deg, scale, flip }   coordinates rounded to 0.001 ft
//   transformed(obj, T) -> the object with its fields changed, or null when its kind cannot be   (never throws)
import { kindOf } from './objects.js';
import { r3 } from './kinds/fields.js';
import { DEG } from './geom.js';

const fin = Number.isFinite;

function make(map, { angle = (a) => a, scale = 1, flip = false, level = (z) => z } = {}) {
  return {
    point(p) { const q = map(p); return { x: r3(q.x), y: r3(q.y), z: fin(p.z) ? r3(level(p.z)) : null }; },
    angle, scale, flip,
  };
}

export const moveBy = (dx, dy, dz = 0) => make((p) => ({ x: p.x + dx, y: p.y + dy }), { level: (z) => z + dz });

export function rotateAbout(base, degrees) {
  const quarter = ((degrees % 360) + 360) % 360;
  // A quarter turn is exact, so a square stays square to the last thousandth.
  const c = { 0: 1, 90: 0, 180: -1, 270: 0 }[quarter] ?? Math.cos(degrees * DEG);
  const s = { 0: 0, 90: 1, 180: 0, 270: -1 }[quarter] ?? Math.sin(degrees * DEG);
  return make((p) => { const x = p.x - base.x, y = p.y - base.y; return { x: base.x + x * c - y * s, y: base.y + x * s + y * c }; }, { angle: (a) => a + degrees });
}

export function scaleAbout(base, factor) {
  return make((p) => ({ x: base.x + (p.x - base.x) * factor, y: base.y + (p.y - base.y) * factor }),
    { scale: factor, level: (z) => (fin(base.z) ? base.z + (z - base.z) * factor : z) });
}

export function mirrorAcross(p, q) {
  const dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy;
  const axis = Math.atan2(dy, dx) / DEG;
  return make((a) => {
    const t = ((a.x - p.x) * dx + (a.y - p.y) * dy) / d2;
    return { x: 2 * (p.x + t * dx) - a.x, y: 2 * (p.y + t * dy) - a.y };
  }, { angle: (a) => 2 * axis - a, flip: true });
}

export function transformed(obj, T) {
  const kind = kindOf(obj);
  if (!kind || typeof kind.transform !== 'function') return null;
  try { return { ...obj, ...kind.transform(obj, T) }; } catch { return null; }
}
