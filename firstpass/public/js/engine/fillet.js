// The rounding of corners: the geometry of FILLET, and of a circle that touches two things (CIRCLE Ttr). Pure, like
// edit.js: objects go in as they are stored and the fields of the changed ones come out.
//
//   tangentCircle(s, atS, t, atT, r) -> { c, a, b } | null     the circle of radius r that touches two pieces (curves.js
//     segments, run on past their ends) nearest the places picked: its center and where it touches each
//   filletObjects(A, atA, B, atB, r, { trim }) -> { a, b, arc } | { error }     lines, arcs, circles and the end pieces of
//     polylines rounded together, or with r 0 brought to a corner. a, b: new fields, or null where the object stays as it
//     is; arc: { kind, fields } or null; joined: the fields of the one polyline that A, the arc and B make, when either
//     was a polyline (B then goes)
//   filletCorner(obj, i, r) -> { fields } | { error }     the corner at point i of a polyline
//   filletAll(obj, r) -> { fields, done, left, inLine }   every corner that has one; left: too tight for this radius
//   filletSides(obj, i, j, r) -> { fields } | { error }     two sides (pieces i and j) of one polyline: neighbours, or two
//     with an arc between them, which the new one takes the place of (with r 0 they meet in a corner)
import { crossings, nearestPiece, joinObjects, elevationAt, vertex } from './edit.js';
import { arcParam, arcBulge, segLength, segmentsOf as piecesOf } from './curves.js';
import { segmentsOf } from './objects.js';
import { arcFields } from './kinds/arc.js';
import { r7 } from './kinds/fields.js';
import { TAU } from './geom.js';

const hyp = Math.hypot;
const fin = Number.isFinite;
const WHAT = 'FILLET takes lines, arcs, circles and polylines.';
const half = (a) => { const t = a % TAU; return t > Math.PI ? t - TAU : t <= -Math.PI ? t + TAU : t; };
const wholeTurn = (s) => s.type === 'arc' && Math.abs(s.sweep) >= TAU - 1e-9;

/** How far along a piece a place on its line or its circle is; an arc's runs from 0 up to a whole turn. */
function along(s, p) {
  if (s.type === 'arc') return arcParam(s, Math.atan2(p.y - s.c.y, p.x - s.c.x));
  const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
  return ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / (dx * dx + dy * dy);
}
/** The way a piece runs at a place on it. */
function wayAt(s, p) {
  if (s.type === 'line') return { x: s.b.x - s.a.x, y: s.b.y - s.a.y };
  const k = Math.sign(s.sweep);
  return { x: -(p.y - s.c.y) * k, y: (p.x - s.c.x) * k };
}

/** The two lines, or circles, r away from a piece, each with where a center on it touches the piece. */
function besides(s, r) {
  if (s.type === 'line') {
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, n = hyp(dx, dy), ox = (-dy / n) * r, oy = (dx / n) * r;
    const foot = (c) => { const t = ((c.x - s.a.x) * dx + (c.y - s.a.y) * dy) / (n * n); return { x: s.a.x + dx * t, y: s.a.y + dy * t }; };
    return [1, -1].map((k) => ({ seg: { type: 'line', a: { x: s.a.x + k * ox, y: s.a.y + k * oy }, b: { x: s.b.x + k * ox, y: s.b.y + k * oy } }, foot }));
  }
  return [s.r + r, s.r - r].filter((q) => Math.abs(q) > 1e-9).map((q) => {
    // Inside a circle smaller than itself, a fillet touches it on the far side.
    const k = q < 0 ? -1 : 1, R = Math.abs(q);
    const at = (a) => ({ x: s.c.x + R * Math.cos(a), y: s.c.y + R * Math.sin(a) });
    return { seg: { type: 'arc', c: s.c, r: R, a0: 0, sweep: TAU, a: at(0), b: at(0) },
      foot: (c) => { const d = hyp(c.x - s.c.x, c.y - s.c.y); return { x: s.c.x + (k * s.r * (c.x - s.c.x)) / d, y: s.c.y + (k * s.r * (c.y - s.c.y)) / d }; } };
  });
}

/** Every circle of radius r that touches both pieces, run on past their ends: [{ c, a, b }]. */
function touching(s, t, r) {
  const out = [];
  for (const p of besides(s, r)) for (const q of besides(t, r)) {
    for (const h of crossings(p.seg, q.seg, { extS: true, extT: true })) { const c = { x: h.x, y: h.y }; out.push({ c, a: p.foot(c), b: q.foot(c) }); }
  }
  return out;
}
const farFrom = (g, atS, atT) => hyp(g.a.x - atS.x, g.a.y - atS.y) + hyp(g.b.x - atT.x, g.b.y - atT.y);
const nearestOf = (list, atS, atT) => list.reduce((best, g) => (!best || farFrom(g, atS, atT) < farFrom(best, atS, atT) - 1e-9 ? g : best), null);

export function tangentCircle(s, atS, t, atT, r) {
  return r > 0 ? nearestOf(touching(s, t, r), atS, atT) : null;
}

/** The arc of a circle from where it touches one piece to where it touches the other, the short way. */
function between(g, r) {
  const a0 = Math.atan2(g.a.y - g.c.y, g.a.x - g.c.x);
  return { c: g.c, r, a0, sweep: half(Math.atan2(g.b.y - g.c.y, g.b.x - g.c.x) - a0) };
}
/** The way the arc runs at one of its ends. */
const arcWay = (arc, p) => { const k = Math.sign(arc.sweep); return { x: -(p.y - arc.c.y) * k, y: (p.x - arc.c.x) * k }; };

/**
 * How far along a piece a place is when the piece is run on to it: under 0 before its start, over 1 past its end; an
 * arc is run on from the end that is nearer.
 */
function runOn(s, p) {
  const t = along(s, p);
  if (s.type !== 'arc' || t <= 1) return t;
  const turns = TAU / Math.abs(s.sweep);
  return turns - t < t - 1 ? t - turns : t;
}
/**
 * The part of a piece that is kept when it is cut, or run on, to a place on it: [from, to] along it. forward: the kept
 * part comes before the place on the piece's own way. Null when nothing would be left.
 */
function kept(p, forward) {
  if (forward) return p > 1e-9 ? [0, p] : null;
  return p < 1 - 1e-9 ? [p, 1] : null;
}

/** An object with only a span of one of its pieces kept at that end: its new fields, or null when it cannot be cut so. */
function cutTo(obj, seg, span) {
  const [from, to] = span;
  if (obj.kind === 'arc') return arcFields({ c: seg.c, r: seg.r, a0: seg.a0 + seg.sweep * from, sweep: seg.sweep * (to - from) }, obj.center.z);
  const n = obj.points.length;
  const atEnd = from === 0;
  if (obj.closed || (atEnd ? seg.i !== n - 2 : seg.i !== 0)) return null;
  const A = obj.points[seg.i], B = obj.points[seg.i + 1];
  const place = atEnd ? to : from;
  const p = seg.type === 'arc' ? { x: seg.c.x + seg.r * Math.cos(seg.a0 + seg.sweep * place), y: seg.c.y + seg.r * Math.sin(seg.a0 + seg.sweep * place) }
    : { x: A.x + (B.x - A.x) * place, y: A.y + (B.y - A.y) * place };
  const v = vertex(p, elevationAt(A, B, place));
  const points = obj.points.map((q) => ({ ...q }));
  const bulge = seg.type === 'arc' ? r7(Math.tan(Math.atan(A.bulge) * (to - from))) : 0;
  if (atEnd) { points[n - 1] = v; if (bulge) points[n - 2].bulge = bulge; } else points[0] = bulge ? { ...v, bulge } : v;
  return { points };
}
const EDITABLE = new Set(['line', 'arc', 'circle']);
const isPoly = (o) => o.kind === 'line' && (o.points.length > 2 || !!o.points[0].bulge);
/** The elevation an object has at one end of its fields, for the arc between two of them. */
function levelNear(obj, fields, p) {
  if (obj.kind !== 'line') return obj.center.z;
  const q = (fields || obj).points.reduce((best, v) => (!best || hyp(v.x - p.x, v.y - p.y) < hyp(best.x - p.x, best.y - p.y) ? v : best), null);
  return q.z;
}

export function filletObjects(A, atA, B, atB, r, { trim = true } = {}) {
  if (!EDITABLE.has(A.kind) || !EDITABLE.has(B.kind)) return { error: WHAT };
  const na = nearestPiece(A, atA), nb = nearestPiece(B, atB);
  if (!na || !nb) return { error: WHAT };
  const s = na.seg, t = nb.seg, roundA = wholeTurn(s), roundB = wholeTurn(t);
  const finish = (spanA, spanB, arc, ends) => {
    let a = null, b = null;
    if (trim) {
      if (spanA) { a = cutTo(A, s, spanA); if (!a) return { error: 'Only the first or last piece of a polyline can be filleted with another object.' }; }
      if (spanB) { b = cutTo(B, t, spanB); if (!b) return { error: 'Only the first or last piece of a polyline can be filleted with another object.' }; }
    }
    if (!arc) return { a, b, arc: null };
    const za = levelNear(A, a, ends.a), zb = levelNear(B, b, ends.b), z = fin(za) && za === zb ? za : null;
    const piece = { kind: 'arc', fields: arcFields(arc, z) };
    if (!trim || roundA || roundB || (!isPoly(A) && !isPoly(B))) return { a, b, arc: piece };
    const j = joinObjects([{ ...A, ...a, id: 'a' }, { ...piece.fields, kind: 'arc', id: 'arc' }, { ...B, ...b, id: 'b' }], 0.02);
    return j.error || j.left.length ? { a, b, arc: piece } : { a, b, arc: null, joined: j.fields };
  };

  if (!(r > 0)) {
    if (roundA || roundB) return { error: 'A circle has no end to bring to a corner. Enter a radius first.' };
    let best = null;
    for (const X of crossings(s, t, { extS: true, extT: true })) {
      const pa = runOn(s, X), pb = runOn(t, X);
      const ka = kept(pa, pa > na.t), kb = kept(pb, pb > nb.t);
      if (!ka || !kb) continue;
      const d = farFrom({ a: X, b: X }, atA, atB);
      if (!best || d < best.d) best = { d, ka, kb };
    }
    if (!best) return { error: s.type === 'line' && t.type === 'line' ? 'The lines are parallel, so they make no corner.' : 'Those do not meet, so they make no corner.' };
    return finish(best.ka, best.kb, null);
  }

  // Two parallel lines are rounded by a half circle between them, whatever the radius, from the first one's nearer end.
  if (s.type === 'line' && t.type === 'line') {
    const u = wayAt(s), v = wayAt(t), L = hyp(u.x, u.y);
    if (Math.abs(u.x * v.y - u.y * v.x) <= 1e-9 * L * hyp(v.x, v.y)) {
      const end = na.t > 0.5, a = end ? s.b : s.a, q = along(t, a);
      const b = { x: t.a.x + (t.b.x - t.a.x) * q, y: t.a.y + (t.b.y - t.a.y) * q }, d = hyp(b.x - a.x, b.y - a.y);
      if (d < 1e-6) return { error: 'Those lines are in one line, so there is no corner to round.' };
      const out = { x: (end ? u.x : -u.x) / L, y: (end ? u.y : -u.y) / L }, c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const left = (a.x - c.x) * out.y - (a.y - c.y) * out.x > 0;
      const same = (out.x * v.x + out.y * v.y) > 0;
      const kb = same ? [0, q] : [q, 1];
      if (!(kb[1] - kb[0] > 1e-9)) return { error: 'Those lines do not lie beside each other there.' };
      return finish([0, 1], kb, { c, r: d / 2, a0: Math.atan2(a.y - c.y, a.x - c.x), sweep: left ? Math.PI : -Math.PI }, { a, b });
    }
  }

  // Of all the circles that touch both, the one nearest the places picked; the part of each that runs smoothly into the
  // arc is kept.
  const g = nearestOf(touching(s, t, r).filter((q) => Math.abs(between(q, r).sweep) > 1e-9), atA, atB);
  if (!g) return { error: 'No arc of that radius touches both.' };
  const arc = between(g, r);
  const into = arcWay(arc, g.a), out = arcWay(arc, g.b), ws = wayAt(s, g.a), wt = wayAt(t, g.b);
  const ka = roundA ? null : kept(runOn(s, g.a), ws.x * into.x + ws.y * into.y > 0);
  const kb = roundB ? null : kept(runOn(t, g.b), wt.x * out.x + wt.y * out.y < 0);
  if ((!ka && !roundA) || (!kb && !roundB)) return { error: 'Radius is too large.' };
  return finish(ka, kb, arc, g);
}

/** A polyline with the corner at point i rounded; its sides may be straight or arcs. */
export function filletCorner(obj, i, r) {
  const P = obj.points, n = P ? P.length : 0;
  if (obj.kind !== 'line' || (!obj.closed && (i <= 0 || i >= n - 1))) return { error: 'That is not a corner of a polyline.' };
  if (!(r > 0)) return { error: 'Enter a radius above 0 first.' };
  const h = (i - 1 + n) % n, p = P[h], c = P[i], q = P[(i + 1) % n];
  const s = piecesOf([p, { ...c, bulge: 0 }])[0], t = piecesOf([c, { ...q, bulge: 0 }])[0];
  if (!s || !t) return { error: 'Those sides are in one line, so there is no corner to round.' };
  const u = wayAt(s, c), v = wayAt(t, c);
  if (Math.abs(u.x * v.y - u.y * v.x) < 1e-7 * hyp(u.x, u.y) * hyp(v.x, v.y) && u.x * v.x + u.y * v.y > 0) return { error: 'Those sides are in one line, so there is no corner to round.' };
  const slack = (seg) => 1e-9 + 1e-7 / segLength(seg);
  const good = touching(s, t, r).map((g) => {
    const arc = between(g, r), a = along(s, g.a), b = along(t, g.b), into = arcWay(arc, g.a), out = arcWay(arc, g.b), ws = wayAt(s, g.a), wt = wayAt(t, g.b);
    const on = a > -slack(s) && a < 1 && b > 0 && b < 1 + slack(t);
    return on && ws.x * into.x + ws.y * into.y > 0 && wt.x * out.x + wt.y * out.y > 0 ? { ...g, arc, ta: Math.max(0, a), tb: Math.min(1, b) } : null;
  }).filter(Boolean);
  const g = nearestOf(good, c, c);
  if (!g) return { error: 'Radius is too large.' };
  const points = P.map((w) => ({ ...w }));
  const part = (bulge, share) => r7(Math.tan(Math.atan(bulge) * share));
  if (p.bulge) points[h].bulge = part(p.bulge, g.ta);
  const first = vertex(g.a, elevationAt(p, c, g.ta), arcBulge(g.arc)), second = vertex(g.b, elevationAt(c, q, g.tb), c.bulge ? part(c.bulge, 1 - g.tb) : 0);
  points.splice(i, 1, first, second);
  return { fields: { points } };
}

/** Every corner of a polyline rounded that can be. left counts the corners too tight for r, inLine those that are none. */
export function filletAll(obj, r) {
  let o = { ...obj, points: obj.points.map((p) => ({ ...p })) }, done = 0, left = 0, inLine = 0;
  for (let i = o.closed ? 0 : 1; i < o.points.length - (o.closed ? 0 : 1); i++) {
    const got = filletCorner(o, i, r);
    if (got.error) { if (got.error === 'Radius is too large.') left++; else inLine++; continue; }
    o = { ...o, points: got.fields.points }; done++; i++;
  }
  return { fields: { points: o.points }, done, left, inLine };
}

export function filletSides(obj, i, j, r) {
  const P = obj.points, n = P.length;
  if (obj.kind !== 'line' || i === j) return { error: 'Pick two different sides.' };
  const next = (k) => (k + 1) % n;
  const [lo, hi] = i < j ? [i, j] : [j, i];
  // The side the polyline comes to first: across the start of a closed one the higher number does.
  const [a, b] = hi - lo <= 2 && !(obj.closed && lo === 0 && hi === n - 1 && n > 2) ? [lo, hi] : [hi, lo];
  if (next(a) === b) return r > 0 ? filletCorner(obj, b, r) : { error: 'Those sides already meet in a corner.' };
  const m = next(a);
  if (next(m) !== b || !P[m].bulge) return { error: 'Pick two sides that meet, or two with one arc between them.' };
  const s = piecesOf([P[a], { ...P[m], bulge: 0 }])[0], t = piecesOf([P[b], { ...P[next(b)], bulge: 0 }])[0];
  const mid = { x: (P[m].x + P[b].x) / 2, y: (P[m].y + P[b].y) / 2 };
  const X = s && t ? crossings(s, t, { extS: true, extT: true }).reduce((best, q) => { const d = hyp(q.x - mid.x, q.y - mid.y); return !best || d < best.d ? { x: q.x, y: q.y, d } : best; }, null) : null;
  if (!X) return { error: 'Those sides are parallel, so they make no corner.' };
  // Both sides run on to where they meet; the arc between them goes.
  const share = (seg, p) => runOn(seg, p), pa = share(s, X), pb = share(t, X);
  if (!(pa > 0) || !(pb < 1)) return { error: 'Those sides do not run on to a corner.' };
  const part = (bulge, k) => (bulge ? r7(Math.tan(Math.atan(bulge) * k)) : 0);
  const points = P.map((q) => ({ ...q }));
  if (P[a].bulge) points[a].bulge = part(P[a].bulge, pa);
  const corner = vertex(X, fin(P[m].z) && P[m].z === P[b].z ? P[m].z : elevationAt(P[a], P[m], pa), part(P[b].bulge, 1 - pb));
  points[m] = corner;
  points.splice(b, 1);
  const o = { ...obj, points };
  return r > 0 ? filletCorner(o, b === 0 ? points.length - 1 : m, r) : { fields: { points } };
}
