// The geometry behind the editing commands and the object snaps: where lines and arcs cross, the nearest and the
// perpendicular point on them, and the offset, trim, extend, fillet, explode, join and stretch of drawn objects. Pure:
// each function takes objects as they are stored and answers the fields of the new ones, so a command only asks and the
// change goes through the usual ops. Everything is plan geometry in feet; an elevation is kept where a point was and
// shared out along a piece where a new point falls on it.
//
//   crossings(s, t, { extS, extT }) -> [{ x, y, s, t }]   where two pieces (curves.js segments) meet, with how far along
//     each (0 to 1); extS or extT also takes places beyond that piece's ends
//   nearestOn(seg, p) -> { x, y, t, d }                   footOf(seg, p) -> [{ x, y, t }] square to the piece
//   offsetObject(obj, dist, side) -> { fields } | { error }        side: a point on the side wanted, or null to use +dist
//     (left of the way it runs, or outwards) and -dist
//   trimObject(obj, edges, at) -> { parts: [{ kind, fields }] } | { error }      edges: segments that cut it
//   extendObject(obj, edges, at) -> { fields } | { error }
//   filletLines(a, atA, b, atB, r) -> { a, b, arc } | { error }    filletCorner(obj, i, r)  filletAll(obj, r)
//   explodeObject(obj) -> [{ kind, fields }]              joinObjects([obj]) -> { fields, used: [id], left: [id] } | { error }
//   stretchObject(obj, box, dx, dy) -> fields | null      the points inside the box moved
import { arcAt, arcParam, arcBulge, segLength, segmentsOf as piecesOf } from './curves.js';
import { segmentsOf } from './objects.js';
import { arcFields, arcOf } from './kinds/arc.js';
import { r3, r7 } from './kinds/fields.js';
import { TAU, wrap2Pi } from './geom.js';

const EPS = 1e-9;
const fin = Number.isFinite;
const hyp = Math.hypot;

// ---------------------------------------------------------------- places on a piece

const linePoint = (s, t) => ({ x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t });
export const segAt = (s, t) => (s.type === 'arc' ? arcAt(s, t) : linePoint(s, t));

/** How far along an arc a place on its circle is: 0 to 1 on it, else beyond the nearer end (under 0 or over 1). */
function arcT(s, p) {
  const t = arcParam(s, Math.atan2(p.y - s.c.y, p.x - s.c.x));
  const whole = TAU / Math.abs(s.sweep);
  if (t <= 1 + 1e-9) return t;
  return t - 1 <= whole - t ? t : t - whole;   // past the end, or before the start
}

/** Where two pieces meet. See the head of this file. */
export function crossings(s, t, { extS = false, extT = false } = {}) {
  // Worked from s's own start, so state plane coordinates lose nothing in the squares.
  const o = s.type === 'arc' ? s.c : s.a;
  const rel = (p) => ({ x: p.x - o.x, y: p.y - o.y });
  let pts = [];
  if (s.type === 'line' && t.type === 'line') {
    const a = rel(s.a), b = rel(s.b), c = rel(t.a), d = rel(t.b);
    const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y;
    const det = ux * vy - uy * vx;
    if (Math.abs(det) > 1e-12 * hyp(ux, uy) * hyp(vx, vy)) {
      const k = ((c.x - a.x) * vy - (c.y - a.y) * vx) / det;
      pts = [{ x: a.x + ux * k, y: a.y + uy * k }];
    }
  } else if (s.type === 'arc' && t.type === 'arc') {
    const c1 = rel(s.c), c2 = rel(t.c);
    const dx = c2.x - c1.x, dy = c2.y - c1.y, d = hyp(dx, dy);
    if (d > EPS && d <= s.r + t.r + 1e-7 && d >= Math.abs(s.r - t.r) - 1e-7) {
      const k = (d * d + s.r * s.r - t.r * t.r) / (2 * d);
      const h = Math.sqrt(Math.max(0, s.r * s.r - k * k));
      const mx = c1.x + (dx * k) / d, my = c1.y + (dy * k) / d;
      pts = [{ x: mx - (dy * h) / d, y: my + (dx * h) / d }];
      if (h > 1e-7) pts.push({ x: mx + (dy * h) / d, y: my - (dx * h) / d });
    }
  } else {
    const [L, A] = s.type === 'line' ? [s, t] : [t, s];
    const a = rel(L.a), b = rel(L.b), c = rel(A.c);
    const ux = b.x - a.x, uy = b.y - a.y, len = hyp(ux, uy);
    const k = ((c.x - a.x) * ux + (c.y - a.y) * uy) / (len * len);
    const fx = a.x + ux * k, fy = a.y + uy * k, off = hyp(fx - c.x, fy - c.y);
    if (off <= A.r + 1e-7) {
      const h = Math.sqrt(Math.max(0, A.r * A.r - off * off)) / len;
      pts = [{ x: fx + ux * h, y: fy + uy * h }];
      if (h * len > 1e-7) pts.push({ x: fx - ux * h, y: fy - uy * h });
    }
  }
  const at = (q, p) => (q.type === 'arc' ? arcT(q, p) : ((p.x - q.a.x) * (q.b.x - q.a.x) + (p.y - q.a.y) * (q.b.y - q.a.y)) / ((q.b.x - q.a.x) ** 2 + (q.b.y - q.a.y) ** 2));
  const slack = (q) => 1e-6 / Math.max(segLength(q), 1e-3);
  return pts.map((p) => { const q = { x: p.x + o.x, y: p.y + o.y }; return { ...q, s: at(s, q), t: at(t, q) }; })
    .filter((q) => (extS || (q.s >= -slack(s) && q.s <= 1 + slack(s))) && (extT || (q.t >= -slack(t) && q.t <= 1 + slack(t))));
}

export function nearestOn(s, p) {
  let t;
  if (s.type === 'arc') {
    t = arcT(s, p);
    if (t < 0 || t > 1) { const a = arcAt(s, 0), b = arcAt(s, 1); t = hyp(p.x - a.x, p.y - a.y) <= hyp(p.x - b.x, p.y - b.y) ? 0 : 1; }
  } else {
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
    t = Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / (dx * dx + dy * dy)));
  }
  const q = segAt(s, t);
  return { ...q, t, d: hyp(q.x - p.x, q.y - p.y) };
}

/** The places on a piece where a line from p meets it square: one for a line (none when it falls past the ends), up to two for an arc. */
export function footOf(s, p) {
  if (s.type === 'line') {
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
    const t = ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / (dx * dx + dy * dy);
    return t >= 0 && t <= 1 ? [{ ...linePoint(s, t), t }] : [];
  }
  const d = hyp(p.x - s.c.x, p.y - s.c.y);
  if (d < EPS) return [];
  return [1, -1].map((k) => ({ x: s.c.x + (k * s.r * (p.x - s.c.x)) / d, y: s.c.y + (k * s.r * (p.y - s.c.y)) / d }))
    .map((q) => ({ ...q, t: arcT(s, q) })).filter((q) => q.t >= 0 && q.t <= 1);
}

/** The piece of an object nearest a point: { seg, t, d, x, y }, or null for an object made of none. */
export function nearestPiece(obj, p, segs = segmentsOf(obj)) {
  let best = null;
  for (const seg of segs) { const q = nearestOn(seg, p); if (!best || q.d < best.d) best = { ...q, seg }; }
  return best;
}

// ---------------------------------------------------------------- parts of an object

const samePlace = (a, b, tol = 5e-4) => hyp(a.x - b.x, a.y - b.y) <= tol;
const elevationAt = (a, b, t) => (fin(a.z) && fin(b.z) ? r3(a.z + (b.z - a.z) * t) : null);
const vertex = (p, z, bulge = 0) => ({ x: r3(p.x), y: r3(p.y), z: fin(z) ? r3(z) : null, ...(bulge ? { bulge: r7(bulge) } : {}) });

/** A polyline's vertices from place s0 to place s1, where a place is its piece's number and how far along that it is. */
function between(obj, s0, s1) {
  const P = obj.points, n = P.length;
  const at = (s) => {
    const i = Math.min(Math.floor(s + 1e-12), Infinity), t = s - i, a = P[((i % n) + n) % n], b = P[(((i + 1) % n) + n) % n];
    if (t < 1e-12) return { p: a, z: a.z };
    const seg = piecesOf([{ ...a }, { ...b, bulge: 0 }])[0];
    return { p: seg ? segAt(seg, t) : a, z: elevationAt(a, b, t) };
  };
  const out = [];
  let s = s0;
  while (s < s1 - 1e-12) {
    const i = Math.floor(s + 1e-12), next = Math.min(i + 1, s1);
    const b = P[((i % n) + n) % n].bulge || 0;
    const { p, z } = at(s);
    out.push(vertex(p, z, b ? Math.tan(Math.atan(b) * (next - s)) : 0));
    s = next;
  }
  const end = at(s1);
  out.push(vertex(end.p, end.z));
  return out.filter((v, k) => k === 0 || !samePlace(v, out[k - 1]) || k === out.length - 1);
}

/** The whole numbers and places of a trimmed object as new objects: [{ kind, fields }]. */
function partsOf(obj, spans) {
  if (obj.kind === 'line') {
    return spans.map(([a, b]) => between(obj, a, b)).filter((pts) => pts.length >= 2 && !(pts.length === 2 && samePlace(pts[0], pts[1])))
      .map((points) => ({ kind: 'line', fields: { points, closed: false, ...(obj.use ? { use: obj.use } : {}) } }));
  }
  const arc = segmentsOf(obj)[0];
  return spans.filter(([a, b]) => (b - a) * segLength(arc) > 5e-4)
    .map(([a, b]) => ({ kind: 'arc', fields: arcFields({ c: arc.c, r: arc.r, a0: arc.a0 + arc.sweep * a, sweep: arc.sweep * (b - a) }, obj.center.z) }));
}

/** Every place an object is cut by the edges, as places along it (a piece's number plus how far along), in order. */
function cutsOf(obj, edges, opts) {
  const cuts = [];
  for (const seg of segmentsOf(obj)) {
    for (const e of edges) for (const q of crossings(seg, e, opts)) cuts.push((seg.i ?? 0) + Math.max(0, Math.min(1, q.s)));
  }
  cuts.sort((a, b) => a - b);
  return cuts.filter((c, i) => i === 0 || c - cuts[i - 1] > 1e-7);
}

const EDITABLE = new Set(['line', 'arc', 'circle']);

export function trimObject(obj, edges, at) {
  if (!EDITABLE.has(obj.kind)) return { error: 'Cannot TRIM this object.' };
  const near = nearestPiece(obj, at);
  if (!near) return { error: 'Cannot TRIM this object.' };
  const here = (near.seg.i ?? 0) + near.t;
  const closed = obj.kind === 'circle' || (obj.kind === 'line' && obj.closed);
  const total = obj.kind === 'line' ? (obj.closed ? obj.points.length : obj.points.length - 1) : 1;
  let cuts = cutsOf(obj, edges);
  if (closed) {
    cuts = [...new Set(cuts.map((c) => (c >= total - 1e-9 ? 0 : c)))].sort((a, b) => a - b);
    if (cuts.length < 2) return { error: 'Object does not intersect an edge.' };
    // The piece picked lies between two cuts; what is left runs from the second on round to the first.
    let after = cuts.find((c) => c > here), before = [...cuts].reverse().find((c) => c <= here);
    if (after === undefined) after = cuts[0] + total;
    if (before === undefined) before = cuts[cuts.length - 1] - total;
    return { parts: partsOf(obj, [[after - (after >= total ? total : 0), before + (before >= after - (after >= total ? total : 0) ? 0 : total)]]) };
  }
  cuts = cuts.filter((c) => c > 1e-7 && c < total - 1e-7);
  const after = cuts.find((c) => c > here), before = [...cuts].reverse().find((c) => c <= here);
  if (after === undefined && before === undefined) return { error: 'Object does not intersect an edge.' };
  const spans = [];
  if (before !== undefined) spans.push([0, before]);
  if (after !== undefined) spans.push([after, total]);
  return { parts: partsOf(obj, spans) };
}

export function extendObject(obj, edges, at) {
  if ((obj.kind !== 'line' && obj.kind !== 'arc') || obj.closed) return { error: 'Cannot EXTEND this object.' };
  const segs = segmentsOf(obj);
  const near = nearestPiece(obj, at, segs);
  if (!near) return { error: 'Cannot EXTEND this object.' };
  const total = segs.reduce((s, q) => s + segLength(q), 0);
  let along = near.t * segLength(near.seg);
  for (const q of segs) { if (q === near.seg) break; along += segLength(q); }
  const atEnd = along > total / 2;
  const seg = atEnd ? segs[segs.length - 1] : segs[0];
  let best = null;
  for (const e of edges) {
    for (const q of crossings(seg, e, { extS: true })) {
      const past = atEnd ? q.s - 1 : -q.s;
      if (past * segLength(seg) > 1e-4 && (!best || past < best.past)) best = { past, x: q.x, y: q.y, s: q.s };
    }
  }
  if (!best) return { error: 'Object does not intersect an edge.' };
  if (obj.kind === 'arc') {
    const a = arcOf(obj);
    return { fields: arcFields(atEnd ? { ...a, sweep: a.sweep * best.s } : { ...a, a0: a.a0 + a.sweep * best.s, sweep: a.sweep * (1 - best.s) }, obj.center.z) };
  }
  // The end point moves along its own piece; an arc grows, and the elevation goes on at the piece's grade.
  const points = obj.points.map((p) => ({ ...p }));
  const i = atEnd ? points.length - 1 : 0, j = atEnd ? seg.i : 0;
  const A = points[seg.i], B = points[seg.i + 1];
  const z = seg.type === 'line' ? elevationAt(A, B, best.s) : points[i].z;
  if (seg.type === 'arc') points[j].bulge = r7(Math.tan(Math.atan(A.bulge) * (atEnd ? best.s : 1 - best.s)));
  points[i] = { ...points[i], x: r3(best.x), y: r3(best.y), z };
  return { fields: { points } };
}

// ---------------------------------------------------------------- offset

/** One piece moved d to its left (an arc's radius changes), or null when an arc closes up. */
function offsetPiece(s, d) {
  if (s.type === 'arc') {
    const r = s.r - Math.sign(s.sweep) * d;
    if (r <= 1e-6) return null;
    const k = r / s.r;
    const move = (p) => ({ x: s.c.x + (p.x - s.c.x) * k, y: s.c.y + (p.y - s.c.y) * k });
    return { ...s, r, a: move(s.a), b: move(s.b) };
  }
  const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, n = hyp(dx, dy);
  const ox = (-dy / n) * d, oy = (dx / n) * d;
  return { ...s, a: { x: s.a.x + ox, y: s.a.y + oy }, b: { x: s.b.x + ox, y: s.b.y + oy } };
}

const backwards = (was, a, b) => (b.x - a.x) * (was.b.x - was.a.x) + (b.y - a.y) * (was.b.y - was.a.y) < 0;

/** Where two moved neighbours meet: their crossing nearest the old corner, else the middle of their ends. */
function meet(p, q) {
  const hits = crossings(p, q, { extS: true, extT: true });
  const c = { x: (p.b.x + q.a.x) / 2, y: (p.b.y + q.a.y) / 2 };
  let best = null;
  for (const h of hits) { const d = hyp(h.x - c.x, h.y - c.y); if (!best || d < best.d) best = { x: h.x, y: h.y, d }; }
  // Two pieces nearly in line meet far away or nowhere: their ends are already together.
  if (!best || (hyp(p.b.x - q.a.x, p.b.y - q.a.y) < 1e-6)) return c;
  return { x: best.x, y: best.y };
}

function offsetPolyline(obj, d) {
  const closed = obj.closed;
  let pieces = piecesOf(obj.points, closed).map((s) => ({ was: s, now: offsetPiece(s, d) })).filter((p) => p.now);
  // A piece that would run backwards after its corners are cut has closed up: it goes, and its neighbours meet.
  for (let round = 0; round < obj.points.length; round++) {
    const n = pieces.length;
    if (n < (closed ? 2 : 1)) return null;
    const joint = (i) => meet(pieces[i].now, pieces[(i + 1) % n].now);
    let worst = -1;
    const ends = pieces.map((p, i) => ({
      a: i === 0 && !closed ? p.now.a : joint((i - 1 + n) % n),
      b: i === n - 1 && !closed ? p.now.b : joint(i),
    }));
    for (let i = 0; i < n && worst < 0; i++) if (n > (closed ? 2 : 1) && backwards(pieces[i].was, ends[i].a, ends[i].b) && !(pieces[i].was.type === 'arc' && Math.abs(pieces[i].was.sweep) > Math.PI)) worst = i;
    if (worst >= 0) { pieces.splice(worst, 1); continue; }
    const pts = pieces.map((p, i) => {
      const P = obj.points[p.was.i];
      let bulge = 0;
      if (p.now.type === 'arc') {
        const a0 = Math.atan2(ends[i].a.y - p.now.c.y, ends[i].a.x - p.now.c.x), a1 = Math.atan2(ends[i].b.y - p.now.c.y, ends[i].b.x - p.now.c.x);
        bulge = arcBulge({ sweep: p.now.sweep >= 0 ? wrap2Pi(a1 - a0) : -wrap2Pi(a0 - a1) });
      }
      return vertex(ends[i].a, P.z, bulge);
    });
    if (!closed) { const last = pieces[n - 1]; pts.push(vertex(ends[n - 1].b, obj.points[last.was.i + 1].z)); }
    return pts;
  }
  return null;
}

/** An object offset by a distance towards a point (side), or by a signed distance when side is null. */
export function offsetObject(obj, dist, side = null) {
  if (!EDITABLE.has(obj.kind)) return { error: 'Cannot offset that object.' };
  let d = dist;
  if (side) {
    const segs = segmentsOf(obj), near = nearestPiece(obj, side, segs);
    if (!near) return { error: 'Cannot offset that object.' };
    if (obj.kind !== 'line') d = hyp(side.x - obj.center.x, side.y - obj.center.y) >= obj.radius ? Math.abs(dist) : -Math.abs(dist);
    else d = leftOf(obj, segs, near, side) ? Math.abs(dist) : -Math.abs(dist);
  }
  if (obj.kind !== 'line') {
    const radius = r3(obj.radius + d);
    return radius > 0 ? { fields: { radius } } : { error: 'Offset distance is too large for this object.' };
  }
  const points = offsetPolyline(obj, d);
  if (!points || points.length < 2 || (obj.closed && points.length < 3 && !points.some((p) => p.bulge))) return { error: 'Offset distance is too large for this object.' };
  return { fields: { points } };
}

/** Whether a point lies to the left of a polyline, judged at the nearest place (at a corner, by the corner's turn). */
function leftOf(obj, segs, near, p) {
  const k = segs.indexOf(near.seg), n = segs.length;
  const dir = (s, end) => {
    if (s.type === 'line') return { x: s.b.x - s.a.x, y: s.b.y - s.a.y };
    const q = end ? s.b : s.a, w = Math.sign(s.sweep);
    return { x: -(q.y - s.c.y) * w, y: (q.x - s.c.x) * w };
  };
  const left = (v, q) => v.x * (p.y - q.y) - v.y * (p.x - q.x) > 0;
  const atA = near.t <= 1e-9, atB = near.t >= 1 - 1e-9;
  const other = atA ? segs[k - 1] || (obj.closed ? segs[n - 1] : null) : atB ? segs[k + 1] || (obj.closed ? segs[0] : null) : null;
  if (near.seg.type === 'arc' && !other) return (hyp(p.x - near.seg.c.x, p.y - near.seg.c.y) < near.seg.r) === (near.seg.sweep > 0);
  if (!other) return left(dir(near.seg), near.seg.a);
  const [first, second] = atA ? [dir(other, true), dir(near.seg, false)] : [dir(near.seg, true), dir(other, false)];
  const at = atA ? near.seg.a : near.seg.b;
  const turnsLeft = first.x * second.y - first.y * second.x > 0;
  // Inside a left turn is left of both pieces; outside a right turn is left of either.
  return turnsLeft ? left(first, at) && left(second, at) : left(first, at) || left(second, at);
}

// ---------------------------------------------------------------- fillet, explode, join, stretch

/** The arc of radius r tangent to two straight ways that meet at c, going out along u and v: its ends, or null. */
function cornerArc(c, u, v, r) {
  const cos = u.x * v.x + u.y * v.y, half = Math.acos(Math.max(-1, Math.min(1, cos))) / 2;
  if (half < 1e-6 || Math.PI / 2 - half < 1e-9) return null;
  const back = r / Math.tan(half);
  const a = { x: c.x + u.x * back, y: c.y + u.y * back }, b = { x: c.x + v.x * back, y: c.y + v.y * back };
  // From a to b the arc turns by 180 degrees less the corner's angle, to the side the corner lies on.
  const turn = Math.PI - 2 * half, left = u.x * v.y - u.y * v.x < 0;
  return { a, b, back, bulge: Math.tan(turn / 4) * (left ? 1 : -1) };
}

const straight = (o) => o.kind === 'line' && o.points.length === 2 && !o.points[0].bulge;

/** Two lines rounded together (r 0: brought to a corner), each keeping the part she picked. */
export function filletLines(A, atA, B, atB, r) {
  if (!straight(A) || !straight(B)) return { error: 'FILLET takes two lines, or two neighbouring sides of one polyline.' };
  const [s] = segmentsOf(A), [t] = segmentsOf(B);
  const X = s && t ? crossings(s, t, { extS: true, extT: true })[0] : null;
  if (!X) return { error: 'The lines are parallel, so they cannot be filleted.' };
  const keep = (obj, seg, at) => {
    // The end on the picked side of the corner stays; the other comes to it.
    const q = nearestOn(seg, at), far = (p) => (p.x - X.x) * (q.x - X.x) + (p.y - X.y) * (q.y - X.y) > 0;
    const i = far(obj.points[0]) && (!far(obj.points[1]) || hyp(obj.points[0].x - X.x, obj.points[0].y - X.y) >= hyp(obj.points[1].x - X.x, obj.points[1].y - X.y)) ? 0 : 1;
    const p = obj.points[i], d = hyp(p.x - X.x, p.y - X.y);
    return d > 1e-6 ? { i, d, u: { x: (p.x - X.x) / d, y: (p.y - X.y) / d } } : null;
  };
  const ka = keep(A, s, atA), kb = keep(B, t, atB);
  if (!ka || !kb) return { error: 'The lines are parallel, so they cannot be filleted.' };
  const arc = r > 0 ? cornerArc(X, ka.u, kb.u, r) : null;
  if (r > 0 && (!arc || arc.back > ka.d + 1e-9 || arc.back > kb.d + 1e-9)) return { error: 'Radius is too large.' };
  const cut = (obj, k, seg, to) => {
    const t1 = seg.type === 'line' ? ((to.x - seg.a.x) * (seg.b.x - seg.a.x) + (to.y - seg.a.y) * (seg.b.y - seg.a.y)) / segLength(seg) ** 2 : 0;
    const points = obj.points.map((p) => ({ ...p }));
    points[1 - k.i] = vertex(to, elevationAt(obj.points[0], obj.points[1], t1));
    return { points };
  };
  const a = cut(A, ka, s, arc ? arc.a : X), b = cut(B, kb, t, arc ? arc.b : X);
  if (!arc) return { a, b, arc: null };
  const [seg] = piecesOf([{ ...arc.a, bulge: arc.bulge }, arc.b]);
  const za = a.points[1 - ka.i].z, zb = b.points[1 - kb.i].z;
  return { a, b, arc: { kind: 'arc', fields: arcFields(seg, fin(za) && za === zb ? za : null) } };
}

/** A polyline with the corner at point i rounded (r 0 leaves it). */
export function filletCorner(obj, i, r) {
  const P = obj.points, n = P.length;
  if (obj.kind !== 'line' || (!obj.closed && (i <= 0 || i >= n - 1))) return { error: 'FILLET takes two lines, or two neighbouring sides of one polyline.' };
  const p = P[(i - 1 + n) % n], c = P[i], q = P[(i + 1) % n];
  if (p.bulge || c.bulge) return { error: 'Only a corner between two straight sides can be filleted.' };
  const dp = hyp(p.x - c.x, p.y - c.y), dq = hyp(q.x - c.x, q.y - c.y);
  const arc = r > 0 && dp > 0 && dq > 0 ? cornerArc(c, { x: (p.x - c.x) / dp, y: (p.y - c.y) / dp }, { x: (q.x - c.x) / dq, y: (q.y - c.y) / dq }, r) : null;
  if (!arc) return { error: r > 0 ? 'Those sides are in one line, so there is no corner to round.' : 'Enter a radius above 0 first.' };
  if (arc.back > dp + 1e-9 || arc.back > dq + 1e-9) return { error: 'Radius is too large.' };
  const points = P.map((v) => ({ ...v }));
  points.splice(i, 1, vertex(arc.a, elevationAt(c, p, arc.back / dp), arc.bulge), vertex(arc.b, elevationAt(c, q, arc.back / dq)));
  return { fields: { points } };
}

/** Every corner of a polyline rounded that can be: { fields, done, left } where left counts the corners too tight for r. */
export function filletAll(obj, r) {
  let o = { ...obj, points: obj.points.map((p) => ({ ...p })) }, done = 0, left = 0;
  for (let i = o.closed ? 0 : 1; i < o.points.length - (o.closed ? 0 : 1); i++) {
    const got = filletCorner(o, i, r);
    if (got.error) { if (got.error === 'Radius is too large.') left++; continue; }
    o = { ...o, points: got.fields.points }; done++; i++;
  }
  return { fields: { points: o.points }, done, left };
}

export function explodeObject(obj) {
  if (obj.kind !== 'line' || (obj.points.length === 2 && !obj.points[0].bulge && !obj.closed)) return [];
  return segmentsOf(obj).map((s) => (s.type === 'arc'
    ? { kind: 'arc', fields: arcFields(s, fin(s.a.z) && s.a.z === s.b.z ? s.a.z : null) }
    : { kind: 'line', fields: { points: [vertex(s.a, s.a.z), vertex(s.b, s.b.z)], closed: false } }));
}

/** An open object's vertices, for joining. */
function chainOf(o) {
  if (o.kind === 'line' && !o.closed) return o.points.map((p) => ({ ...p }));
  if (o.kind === 'arc') { const a = arcOf(o); return [vertex(arcAt(a, 0), o.center.z, arcBulge(a)), vertex(arcAt(a, 1), o.center.z)]; }
  return null;
}
function turned(pts) {
  return pts.map((p, i) => { const { bulge, ...q } = pts[pts.length - 1 - i]; void bulge; const b = i < pts.length - 1 ? pts[pts.length - 2 - i].bulge : 0; return b ? { ...q, bulge: -b } : q; });
}

/** Objects that touch end to end as one polyline, growing from the first. */
export function joinObjects(objects, tol = 0.01) {
  const chains = objects.map((o) => ({ id: o.id, pts: chainOf(o) }));
  if (!chains.length || !chains[0].pts) return { error: 'Lines, arcs and open polylines can be joined.' };
  let pts = chains[0].pts;
  const used = [chains[0].id];
  let rest = chains.slice(1).filter((c) => c.pts);
  for (let grew = true; grew && rest.length;) {
    grew = false;
    for (const c of rest) {
      const a = pts[0], b = pts[pts.length - 1], p = c.pts[0], q = c.pts[c.pts.length - 1];
      let add = null;
      if (samePlace(b, p, tol)) add = [pts, c.pts];
      else if (samePlace(b, q, tol)) add = [pts, turned(c.pts)];
      else if (samePlace(a, q, tol)) add = [c.pts, pts];
      else if (samePlace(a, p, tol)) add = [turned(c.pts), pts];
      if (!add) continue;
      const [first, second] = add;
      const { bulge } = second[0];
      const corner = { ...first[first.length - 1], ...(first[first.length - 1].z === null ? { z: second[0].z } : {}) };
      pts = [...first.slice(0, -1), bulge ? { ...corner, bulge } : corner, ...second.slice(1)];
      used.push(c.id);
      rest = rest.filter((x) => x !== c);
      grew = true;
      break;
    }
  }
  if (used.length < 2) return { error: 'No ends touch, so nothing was joined.' };
  const closed = pts.length > 2 && samePlace(pts[0], pts[pts.length - 1], tol);
  return { fields: { points: closed ? pts.slice(0, -1) : pts, closed }, used, left: objects.map((o) => o.id).filter((id) => !used.includes(id)) };
}

/** The points of an object inside a box moved: its new fields, or null when none is. */
export function stretchObject(obj, box, dx, dy) {
  const inside = (p) => p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1;
  const move = (p) => (inside(p) ? { ...p, x: r3(p.x + dx), y: r3(p.y + dy) } : p);
  if (obj.kind === 'line' || obj.kind === 'surface') return obj.points.some(inside) ? { points: obj.points.map(move) } : null;
  if (obj.kind === 'arc') {
    const a = arcOf(obj), p = [arcAt(a, 0), arcAt(a, 1)];
    const hit = p.map(inside);
    if (hit[0] && hit[1]) return { center: { ...obj.center, x: r3(obj.center.x + dx), y: r3(obj.center.y + dy) } };
    if (!hit[0] && !hit[1]) return null;
    // One end goes and the bulge of the arc stays, as a polyline's would.
    const [seg] = piecesOf([{ ...move(p[0]), bulge: arcBulge(a) }, move(p[1])]);
    return arcFields(seg, obj.center.z);
  }
  const key = obj.kind === 'circle' ? 'center' : 'at';
  return obj[key] && inside(obj[key]) ? { [key]: move(obj[key]) } : null;
}
