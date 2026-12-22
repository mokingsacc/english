// Arcs of drawn objects: a polyline's bulged segments, arcs and circles, as plain numbers. Shared by the kinds
// (kinds/line.js, arc.js, circle.js), the object snaps, the editing commands (edit.js) and the drawing file reader.
//
// A bulge is how a drawing file keeps an arc inside a polyline: the tangent of a quarter of the arc's sweep, positive
// when the arc turns left (counterclockwise) from the first point to the second, 1 for a half circle, 0 for a straight
// piece. An arc here is { c, r, a0, sweep }: its center, radius, the angle of its first point in radians
// counterclockwise from east, and the signed sweep from there.
//
//   bulgeArc(a, b, bulge) -> arc | null          arcBulge(arc) -> bulge
//   arcAt(arc, t) -> the point a fraction t along      arcMid(a, b, bulge) -> the middle of a polyline segment
//   arcThrough(p, q, s) -> the arc from p through q to s, or null when they lie on one line
//   bulgeThrough(a, m, b) -> the bulge that takes a to b through m
//   flatten(points, closed) -> { pts, seg }  the polyline as straight pieces close to its arcs, levels shared out along
//     them; seg[i] is the segment of the polyline that piece i (from pts[i]) belongs to
//   segmentsOf(points, closed) -> [{ type: 'line', a, b } | { type: 'arc', a, b, c, r, a0, sweep }]
//   segLength(seg)  segMid(seg)  angleOn(arc, angle) -> whether a direction from the center meets the arc
import { TAU, wrap2Pi } from './geom.js';

export const FLAT_FT = 0.01;       // a flattened arc stays this close to the true one
const MAX_TURN = Math.PI / 30;     // and turns at most 6 degrees a piece, so a small arc still looks round
const MAX_PIECES = 360;

/** The arc of a polyline segment from a to b with this bulge, or null when it is straight or has no length. */
export function bulgeArc(a, b, bulge) {
  if (!bulge || !Number.isFinite(bulge)) return null;
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  if (!(d > 0)) return null;
  const k = (1 - bulge * bulge) / (4 * bulge);
  const c = { x: (a.x + b.x) / 2 - dy * k, y: (a.y + b.y) / 2 + dx * k };
  return { c, r: (d * (1 + bulge * bulge)) / (4 * Math.abs(bulge)), a0: Math.atan2(a.y - c.y, a.x - c.x), sweep: 4 * Math.atan(bulge) };
}

export const arcBulge = (arc) => Math.tan(arc.sweep / 4);

export function arcAt(arc, t) {
  const a = arc.a0 + arc.sweep * t;
  return { x: arc.c.x + arc.r * Math.cos(a), y: arc.c.y + arc.r * Math.sin(a) };
}

/** The middle of a polyline segment, on its arc when it has one, its level half way. */
export function arcMid(a, b, bulge) {
  const arc = bulgeArc(a, b, bulge);
  const p = arc ? arcAt(arc, 0.5) : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return { ...p, z: Number.isFinite(a.z) && Number.isFinite(b.z) ? (a.z + b.z) / 2 : null };
}

/** The arc from p through q to s, or null when the three lie on one line. */
export function arcThrough(p, q, s) {
  // Measured from q, so large eastings and northings lose nothing.
  const ax = p.x - q.x, ay = p.y - q.y, bx = s.x - q.x, by = s.y - q.y;
  const d = 2 * (ax * by - ay * bx);
  const size = Math.max(Math.hypot(ax, ay), Math.hypot(bx, by), 1e-12);
  if (Math.abs(d) < 1e-9 * size * size) return null;
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by;
  const ux = (by * a2 - ay * b2) / d, uy = (ax * b2 - bx * a2) / d;
  const c = { x: q.x + ux, y: q.y + uy };
  const r = Math.hypot(ux, uy);
  const a0 = Math.atan2(p.y - c.y, p.x - c.x), a1 = Math.atan2(s.y - c.y, s.x - c.x);
  // q lies to the right of the way from p to s when the arc turns left.
  const left = (s.x - p.x) * (q.y - p.y) - (s.y - p.y) * (q.x - p.x) < 0;
  const sweep = left ? wrap2Pi(a1 - a0) : -wrap2Pi(a0 - a1);
  return { c, r, a0, sweep };
}

export function bulgeThrough(a, m, b) {
  const arc = arcThrough(a, m, b);
  return arc ? arcBulge(arc) : 0;
}

/** How many straight pieces an arc is drawn with. */
export function piecesOf(r, sweep) {
  const s = Math.abs(sweep);
  const turn = r > FLAT_FT ? Math.min(MAX_TURN, 2 * Math.acos(Math.max(-1, 1 - FLAT_FT / r))) : MAX_TURN;
  return Math.max(2, Math.min(MAX_PIECES, Math.ceil(s / turn)));
}

export function flatten(points, closed = false) {
  const pts = [], seg = [];
  const n = points.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    pts.push({ x: a.x, y: a.y, z: a.z ?? null });
    if (i >= last) continue;
    seg.push(i);
    const b = points[(i + 1) % n];
    const arc = bulgeArc(a, b, a.bulge);
    if (!arc) continue;
    const k = piecesOf(arc.r, arc.sweep);
    const levels = Number.isFinite(a.z) && Number.isFinite(b.z);
    for (let j = 1; j < k; j++) {
      const p = arcAt(arc, j / k);
      pts.push({ x: p.x, y: p.y, z: levels ? a.z + ((b.z - a.z) * j) / k : null });
      seg.push(i);
    }
  }
  return { pts, seg };
}

/** A whole circle, or an arc, as points. */
export function flattenArc({ c, r, a0 = 0, sweep = TAU }, z = null) {
  const k = piecesOf(r, sweep);
  const full = Math.abs(sweep) >= TAU - 1e-12;
  const out = [];
  for (let j = 0; j <= (full ? k - 1 : k); j++) out.push({ ...arcAt({ c, r, a0, sweep }, j / k), z });
  return out;
}

export function segmentsOf(points, closed = false) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = points[i], b = points[(i + 1) % n];
    const arc = bulgeArc(a, b, a.bulge);
    if (arc) out.push({ type: 'arc', a, b, i, ...arc });
    else if (a.x !== b.x || a.y !== b.y) out.push({ type: 'line', a, b, i });
  }
  return out;
}

export const segLength = (s) => (s.type === 'arc' ? s.r * Math.abs(s.sweep) : Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y));

/** Whether the direction angle (radians) from the center lies on the arc, with a hair to spare. */
export function angleOn(arc, angle, slack = 1e-9) {
  if (Math.abs(arc.sweep) >= TAU - 1e-12) return true;
  const d = arc.sweep >= 0 ? wrap2Pi(angle - arc.a0) : wrap2Pi(arc.a0 - angle);
  return d <= Math.abs(arc.sweep) + slack || d >= TAU - slack;
}

/** How far along the arc (0 to 1, or beyond) the direction angle is, from its first point. */
export function arcParam(arc, angle) {
  const d = arc.sweep >= 0 ? wrap2Pi(angle - arc.a0) : wrap2Pi(arc.a0 - angle);
  return d / Math.abs(arc.sweep);
}
