// The plan of a road center line: straight pieces and circular curves set out from its points of intersection (PIs), and
// stations along it. Pure numbers in drawing feet, shared by the alignment kind (kinds/alignment.js), the profile
// (profile.js), the page's Profile window and commands, and the downloads.
//
//   layoutOf({ points, start }) -> { ok, problems, elements, curves, verts, length, start, end }   (kept with the object)
//     points     [{ x, y, radius? }], the PIs: the first and last are the ends, one between with a radius has a curve
//     elements   [{ type: 'line' | 'arc', a, b, d0, length, dir, c?, r?, sweep? }] in order; d0 is how far along it
//                starts, dir its heading at a in radians counterclockwise from east, sweep signed (left positive)
//     curves     [{ i, r, delta, tangent, length, external, pc, pt, mid, c, dPC, dPT, left }] for PI i; delta in radians
//     verts      the line as a polyline: [{ x, y, z: null, bulge? }], its curves as true arcs
//     problems   plain sentences: curves that do not fit between their points, a line that turns back on itself
//   pointAt(L, d) -> { x, y, dir }   d feet along (held to its ends)      headings are radians counterclockwise from east
//   nearestOn(L, P) -> { d, offset, x, y, dir, away }   the closest point; offset is positive to the right
//   roundCorners(points, r) -> the same points with a curve of radius r at each corner, or the largest that fits there
//   stationText(1050.25) -> '10+50.25'    parseStation('10+50.25') or ('1050.25') -> 1050.25 or null
import { arcBulge } from './curves.js';
import { signedAngle, wrap2Pi, TAU, DEG } from './geom.js';

const TINY = 1e-9;
const FIT = 0.002;      // ft: what rounding the points to a thousandth of a foot can take from a fit
const BACK = 175 * DEG; // a line that turns more than this has no curve worth the name

const f2 = (v) => v.toFixed(2);

/** A station the way plans write it: 1050.25 is 10+50.25, 80 is 0+80.00. */
export function stationText(s, places = 2) {
  if (!Number.isFinite(s)) return '';
  const k = 10 ** places, n = Math.round(Math.abs(s) * k), whole = Math.floor(n / (100 * k)), rest = ((n - whole * 100 * k) / k).toFixed(places);
  return `${s < 0 && n > 0 ? '-' : ''}${whole}+${rest.padStart(places ? places + 3 : 2, '0')}`;
}

/** A station as she types it: 10+50.25, 1050.25 or 10+50. Null when it is none. */
export function parseStation(text) {
  const t = String(text ?? '').trim().replace(/\s*(ft|')$/i, '').replace(/,/g, '');
  const m = /^([-+])?(\d+)\s*\+\s*(\d{1,2}(?:\.\d*)?)$/.exec(t);
  if (m) return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 100 + Number(m[3]));
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
}

const kept = new WeakMap();

export function layoutOf(obj) {
  const had = kept.get(obj.points);
  if (had && had.start === (obj.start || 0)) return had;
  const L = layout(obj.points, obj.start || 0);
  if (Object.isExtensible(obj.points)) kept.set(obj.points, L);
  return L;
}

function layout(points, start) {
  const n = points.length, problems = [], u = [], len = [];
  for (let i = 0; i + 1 < n; i++) {
    const dx = points[i + 1].x - points[i].x, dy = points[i + 1].y - points[i].y, d = Math.hypot(dx, dy);
    len.push(d);
    u.push(d > 0 ? { x: dx / d, y: dy / d } : { x: 1, y: 0 });
    if (!(d > 0.01)) problems.push(`Points ${i + 1} and ${i + 2} are in the same place.`);
  }
  const curves = [];
  for (let i = 1; i + 1 < n; i++) {
    const r = points[i].radius || 0;
    if (!(r > 0) || problems.length) continue;
    const delta = signedAngle(u[i - 1], u[i]), a = Math.abs(delta);
    if (a < 1e-7) continue;                       // straight on: no curve is needed
    if (a > BACK) { problems.push(`The line turns back on itself at point ${i + 1}, so no curve fits there.`); continue; }
    const tangent = r * Math.tan(a / 2), left = delta > 0, p = points[i];
    const pc = { x: p.x - u[i - 1].x * tangent, y: p.y - u[i - 1].y * tangent }, pt = { x: p.x + u[i].x * tangent, y: p.y + u[i].y * tangent };
    const c = { x: pc.x + (left ? -u[i - 1].y : u[i - 1].y) * r, y: pc.y + (left ? u[i - 1].x : -u[i - 1].x) * r };
    const external = r * (1 / Math.cos(a / 2) - 1), w = Math.hypot(p.x - c.x, p.y - c.y);
    curves.push({ i, r, delta, tangent, length: r * a, external, pc, pt, c, left, mid: { x: c.x + ((p.x - c.x) / w) * r, y: c.y + ((p.y - c.y) / w) * r } });
  }
  // Each straight piece has to hold the tangents of the curves at its two ends.
  const at = new Map(curves.map((c) => [c.i, c]));
  for (let i = 0; i + 1 < n && !problems.length; i++) {
    const a = at.get(i), b = at.get(i + 1), want = (a ? a.tangent : 0) + (b ? b.tangent : 0);
    if (want <= len[i] + FIT) continue;
    problems.push(a && b
      ? `The curves at points ${i + 1} and ${i + 2} do not fit: they need ${f2(want)} ft between the points and have ${f2(len[i])} ft. Use smaller radii, or move the points apart.`
      : `The curve at point ${(a || b).i + 1} does not fit: it needs ${f2(want)} ft of straight and has ${f2(len[i])} ft. A radius of ${Math.floor((len[i] / want) * (a || b).r)} ft or less fits.`);
  }
  const elements = [], verts = [];
  const vert = (p, bulge = 0) => {
    const z = verts[verts.length - 1];
    if (z && Math.hypot(z.x - p.x, z.y - p.y) < FIT) { if (bulge) z.bulge = bulge; return; }
    verts.push({ x: p.x, y: p.y, z: null, ...(bulge ? { bulge } : {}) });
  };
  let d = 0, from = points[0];
  const straight = (to, dir) => {
    const l = Math.hypot(to.x - from.x, to.y - from.y);
    if (l > FIT) { elements.push({ type: 'line', a: { x: from.x, y: from.y }, b: { x: to.x, y: to.y }, d0: d, length: l, dir }); d += l; }
  };
  vert(points[0]);
  for (let i = 1; i < n; i++) {
    const c = at.get(i), dir = Math.atan2(u[i - 1].y, u[i - 1].x);
    if (!c || problems.length) { straight(points[i], dir); vert(points[i]); from = points[i]; continue; }
    straight(c.pc, dir);
    c.dPC = d;
    elements.push({ type: 'arc', a: c.pc, b: c.pt, d0: d, length: c.length, dir, c: c.c, r: c.r, sweep: c.delta, curve: c.i });
    d += c.length;
    c.dPT = d;
    vert(c.pc, arcBulge({ sweep: c.delta }));
    vert(c.pt);
    from = c.pt;
  }
  return { ok: !problems.length, problems, elements, curves: problems.length ? [] : curves, verts, length: d, start, end: start + d };
}

/** The point d feet along, and the way the line heads there. */
export function pointAt(L, d) {
  const es = L.elements;
  if (!es.length) return null;
  let e = es[0];
  for (const x of es) { if (x.d0 <= d + TINY) e = x; else break; }
  const t = Math.max(0, Math.min(e.length, d - e.d0));
  if (e.type === 'line') return { x: e.a.x + Math.cos(e.dir) * t, y: e.a.y + Math.sin(e.dir) * t, dir: e.dir };
  const turn = Math.sign(e.sweep) * (t / e.r), a = Math.atan2(e.a.y - e.c.y, e.a.x - e.c.x) + turn;
  return { x: e.c.x + e.r * Math.cos(a), y: e.c.y + e.r * Math.sin(a), dir: e.dir + turn };
}

/** The closest point of the line to P: how far along, and how far off it (right positive). */
export function nearestOn(L, P) {
  let best = null;
  for (const e of L.elements) {
    let t;
    if (e.type === 'line') t = (P.x - e.a.x) * Math.cos(e.dir) + (P.y - e.a.y) * Math.sin(e.dir);
    else {
      const a0 = Math.atan2(e.a.y - e.c.y, e.a.x - e.c.x), a = Math.atan2(P.y - e.c.y, P.x - e.c.x), s = Math.sign(e.sweep);
      const turn = wrap2Pi(s * (a - a0)), all = Math.abs(e.sweep);
      t = e.r * (turn <= all ? turn : turn - all < TAU - turn ? all : 0);
    }
    t = Math.max(0, Math.min(e.length, t));
    const q = pointAt({ elements: [e] }, e.d0 + t), away = Math.hypot(P.x - q.x, P.y - q.y);
    if (!best || away < best.away - TINY) best = { d: e.d0 + t, x: q.x, y: q.y, dir: q.dir, away };
  }
  if (!best) return null;
  const side = (P.x - best.x) * Math.sin(best.dir) - (P.y - best.y) * Math.cos(best.dir);
  return { ...best, offset: side < 0 ? -best.away : best.away };
}

/** The line pushed sideways: d feet along and offset feet to the right. */
export function beside(L, d, offset) {
  const q = pointAt(L, d);
  return q && { x: q.x + Math.sin(q.dir) * offset, y: q.y - Math.cos(q.dir) * offset, dir: q.dir };
}

/**
 * A curve at every corner that has none: of radius r, or the largest whole foot that fits where the pieces are short.
 * Curves already there keep their radius and their room. -> [{ x, y, radius? }]
 */
export function roundCorners(points, r) {
  const n = points.length, len = [], half = [], t = new Array(n).fill(0), own = points.map((p) => p.radius > 0);
  for (let i = 0; i + 1 < n; i++) len.push(Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y));
  for (let i = 1; i + 1 < n; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1], turn = Math.abs(signedAngle({ x: b.x - a.x, y: b.y - a.y }, { x: c.x - b.x, y: c.y - b.y }));
    half[i] = turn > 1e-6 && turn <= BACK ? Math.tan(turn / 2) : 0;
    t[i] = half[i] * (own[i] ? points[i].radius : r);
  }
  // Two curves that ask for more than the piece between them has share it in the proportion they ask.
  for (let k = 0; k < 40; k++) {
    let over = false;
    for (let i = 0; i + 1 < n; i++) {
      const fixed = (own[i] ? t[i] : 0) + (own[i + 1] ? t[i + 1] : 0), free = (own[i] ? 0 : t[i]) + (own[i + 1] ? 0 : t[i + 1]), room = Math.max(0, len[i] - fixed);
      if (free <= room + 1e-9 || !free) continue;
      over = true;
      for (const j of [i, i + 1]) if (!own[j]) t[j] *= room / free;
    }
    if (!over) break;
  }
  return points.map((p, i) => {
    const { radius, ...q } = p;
    if (own[i]) return { ...q, radius };
    if (!half[i]) return q;
    const R = t[i] / half[i], fit = R >= r - 1e-6 ? r : R >= 10 ? Math.floor(R) : Math.floor(R * 100) / 100;
    return fit > 0 ? { ...q, radius: fit } : q;
  });
}

/**
 * The PIs of a polyline with arcs in it ({ x, y, bulge? } points): each arc between two straight pieces becomes the
 * point where they meet and its radius, so the alignment runs along the very same line. Arcs that a straight piece does
 * not leave on their tangent keep their own ends as points. -> [{ x, y, radius? }]
 */
export function pisOf(points) {
  const out = [], n = points.length;
  out.push({ x: points[0].x, y: points[0].y });
  for (let i = 0; i + 1 < n; i++) {
    const a = points[i], b = points[i + 1], bulge = a.bulge || 0;
    if (!bulge) { out.push({ x: b.x, y: b.y }); continue; }
    const sweep = 4 * Math.atan(bulge), chord = Math.hypot(b.x - a.x, b.y - a.y), r = chord / (2 * Math.sin(Math.abs(sweep) / 2));
    if (Math.abs(sweep) >= Math.PI * 0.97) {
      // Too far round for its tangents to meet: two curves of half the turn each.
      const half = Math.tan(sweep / 8), m = { x: (a.x + b.x) / 2 + ((b.y - a.y) / 2) * bulge, y: (a.y + b.y) / 2 - ((b.x - a.x) / 2) * bulge };
      out.push(...pisOf([{ x: a.x, y: a.y, bulge: half }, { ...m, bulge: half }, { x: b.x, y: b.y }]).slice(1));
      continue;
    }
    const dir = Math.atan2(b.y - a.y, b.x - a.x) - sweep / 2, t = r * Math.tan(Math.abs(sweep) / 2);
    out.push({ x: a.x + Math.cos(dir) * t, y: a.y + Math.sin(dir) * t, radius: r }, { x: b.x, y: b.y });
  }
  // A point in the middle of a straight run (the end of one arc and the start of the next piece) is no corner.
  return out.filter((p, i) => {
    if (i === 0 || i === out.length - 1 || p.radius) return true;
    const q = out[i - 1], s = out[i + 1], turn = Math.abs(signedAngle({ x: p.x - q.x, y: p.y - q.y }, { x: s.x - p.x, y: s.y - p.y }));
    return Number.isFinite(turn) && turn > 2e-4;
  });
}
