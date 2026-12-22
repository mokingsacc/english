// Small parts the Draw commands share (draw-lines.js, draw-curves.js, text.js, point.js): a picked place as an object's
// point, and the end of the last line or arc drawn, which LINE and ARC go on from when Enter answers their first prompt.
import { r3 } from '../engine/kinds/fields.js';
import { arcAt } from '../engine/curves.js';
import { segmentsOf } from '../engine/objects.js';

export { r3 };
const fin = Number.isFinite;
export const DEG = 180 / Math.PI;
export const isPt = (v) => !!v && typeof v === 'object' && fin(v.x) && fin(v.y);
/** A place as an object's point: to 0.001 ft, with an elevation only when it was typed or snapped to. */
export const placed = (v) => ({ x: r3(v.x), y: r3(v.y), z: fin(v.z) ? r3(v.z) : null });
export const samePlace = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y;
export const away = (p, angle, d) => ({ x: p.x + d * Math.cos(angle), y: p.y + d * Math.sin(angle), ...(fin(p.z) ? { z: p.z } : {}) });
/** An angle in radians brought to between minus and plus half a turn. */
export const halfTurn = (a) => { const t = a % (2 * Math.PI); return t > Math.PI ? t - 2 * Math.PI : t <= -Math.PI ? t + 2 * Math.PI : t; };

/** The way a piece (engine/curves.js) runs at its far end, or its near end, in radians counterclockwise from east. */
export function wayOf(seg, atEnd = true) {
  if (seg.type === 'arc') { const p = arcAt(seg, atEnd ? 1 : 0); return Math.atan2(p.y - seg.c.y, p.x - seg.c.x) + (Math.sign(seg.sweep) * Math.PI) / 2; }
  return Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x);
}

/** Remembers where a line, a polyline or an arc just drawn ended, and which way it ran there. */
export function keepEnd(app, obj) {
  const segs = segmentsOf(obj), last = segs[segs.length - 1];
  if (!last) return;
  const p = obj.kind === 'line' ? obj.points[obj.points.length - 1] : { ...arcAt(last, 1), z: obj.center.z };
  app.drawn = { p: placed(p), way: wayOf(last), arc: last.type === 'arc' };
}
