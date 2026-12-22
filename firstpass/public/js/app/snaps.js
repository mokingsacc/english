// Where a pick in the drawing lands, as in the CAD original: object snap first (an end, a middle, a center, a crossing),
// else Ortho or Polar about the last point, else the snap spacing, else the cursor itself. Pure maths in world feet;
// tests/page/snaps.test.mjs. The viewport hands it what is near the cursor and paints what it answers.
//
//   SNAP_MODES   the object snaps: { id, label, word, on } where word is what she types for one pick, on its first state
//   findSnap({ x, y, R, modes, base, items, view }) -> { x, y, z, kind, key } | null
//     R: how near the cursor must be, in ft; modes: the ids that are on; base: the last point (for Perpendicular and
//     Tangent); items: [{ key, snaps: [{ x, y, z, kind }], segs: [curves.js pieces], box?, round? }]; view: what is on
//     screen ({ minX, minY, maxX, maxY }), so a line's end out of sight is never taken
//   aim({ w, k, base, toggles, polarStep, spacing, snap }) -> { p, track }
//     k: screen px per ft; track: { angle, d } while Ortho or Polar holds the way from base
import { crossings, footOf, nearestOn } from '../engine/edit.js';

const fin = Number.isFinite;
const hyp = Math.hypot;
const DEG = Math.PI / 180;

export const SNAP_MODES = [
  { id: 'end', label: 'Endpoint', word: 'END', on: true, echo: 'endp of' },
  { id: 'mid', label: 'Midpoint', word: 'MID', on: true, echo: 'mid of' },
  { id: 'center', label: 'Center', word: 'CEN', on: true, echo: 'cen of' },
  { id: 'node', label: 'Node', word: 'NOD', on: true, echo: 'nod of' },
  { id: 'quadrant', label: 'Quadrant', word: 'QUA', on: true, echo: 'qua of' },
  { id: 'intersection', label: 'Intersection', word: 'INT', on: true, echo: 'int of' },
  { id: 'insert', label: 'Insertion', word: 'INS', on: true, echo: 'ins of' },
  { id: 'perpendicular', label: 'Perpendicular', word: 'PER', on: false, echo: 'per to' },
  { id: 'tangent', label: 'Tangent', word: 'TAN', on: false, echo: 'tan to' },
  { id: 'nearest', label: 'Nearest', word: 'NEA', on: false, echo: 'nea to' },
];
export const SNAPS_AT_FIRST = SNAP_MODES.filter((m) => m.on).map((m) => m.id);
export const snapLabel = (id) => (SNAP_MODES.find((m) => m.id === id) || {}).label || id;

const CROSS_MOST = 40;   // pieces near the cursor looked at for crossings, at most
const POINTED_MOST = 8;  // of those, how many have their own ends and middles looked at
// Pointing anywhere at a line, an arc or some words is enough, as in the CAD original: when no named point is in reach,
// the nearest of its ends, its middle, a foot, a tangent or a quadrant is taken, then its center, then the nearest place.
const LATER = { own: 1, arcCenter: 1.5, nearest: 2 };
const OWN = new Set(['end', 'mid', 'quadrant']);

/** The places on an arc where a line from p touches it. */
function tangents(s, p) {
  const dx = p.x - s.c.x, dy = p.y - s.c.y, d = hyp(dx, dy);
  if (d <= s.r) return [];
  const a = Math.atan2(dy, dx), b = Math.acos(s.r / d);
  return [a + b, a - b].map((t) => ({ x: s.c.x + s.r * Math.cos(t), y: s.c.y + s.r * Math.sin(t) })).filter((q) => nearestOn(s, q).d < 1e-6 * Math.max(1, s.r));
}
const along = (s, t) => (fin(s.a.z) && fin(s.b.z) ? s.a.z + (s.b.z - s.a.z) * t : null);

export function findSnap({ x, y, R, modes, base = null, items, view = null }) {
  const on = new Set(modes);
  const seen = (q) => !view || (q.x >= view.minX && q.x <= view.maxX && q.y >= view.minY && q.y <= view.maxY);
  let best = null;
  const offer = (q, kind, key, later = 0) => {
    const d = hyp(q.x - x, q.y - y);
    if (!later && d > R) return;
    const score = later ? R * (1 + later) + d / R * 1e-3 : d;
    // Two names for one place (the end of a line on another's middle): the first in SNAP_MODES wins.
    const rank = SNAP_MODES.findIndex((m) => m.id === kind);
    if (!best || score < best.score - 1e-9 || (score < best.score + 1e-9 && rank < best.rank)) best = { x: q.x, y: q.y, z: fin(q.z) ? q.z : null, kind, key, score, rank };
  };
  const near = [];
  for (const it of items) {
    const b = it.box;
    // The box is of the drawn lines; an arc's center can lie outside it, so snaps have their own look.
    for (const s of it.snaps) if (on.has(s.kind) && Math.abs(s.x - x) <= R && Math.abs(s.y - y) <= R) offer(s, s.kind, it.key);
    if (b && (x < b.minX - R || x > b.maxX + R || y < b.minY - R || y > b.maxY + R)) continue;
    if (b && !it.segs.length && on.has('insert')) for (const s of it.snaps) if (s.kind === 'insert' && seen(s)) offer(s, 'insert', it.key, LATER.own);
    for (const seg of it.segs) {
      if (seg.type === 'line' && (Math.max(seg.a.x, seg.b.x) < x - R || Math.min(seg.a.x, seg.b.x) > x + R || Math.max(seg.a.y, seg.b.y) < y - R || Math.min(seg.a.y, seg.b.y) > y + R)) continue;
      const n = nearestOn(seg, { x, y });
      if (n.d <= R) near.push({ seg, key: it.key, round: it.round, n, snaps: it.snaps });
    }
  }
  near.sort((a, b) => a.n.d - b.n.d);
  if (on.has('intersection')) {
    const list = near.slice(0, CROSS_MOST);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) for (const q of crossings(list[i].seg, list[j].seg)) offer({ ...q, z: null }, 'intersection', list[i].key);
  }
  // The piece's own ends, middle and quadrants: those of the object's named points that lie on it.
  if (!best && (on.has('end') || on.has('mid') || on.has('quadrant'))) {
    for (const { seg, key, snaps } of near.slice(0, POINTED_MOST)) for (const s of snaps) if (OWN.has(s.kind) && on.has(s.kind) && seen(s) && nearestOn(seg, s).d < 1e-6) offer(s, s.kind, key, LATER.own);
  }
  for (const { seg, key, round, n } of near.slice(0, CROSS_MOST)) {
    if (on.has('perpendicular') && base) for (const q of footOf(seg, base)) if (hyp(q.x - base.x, q.y - base.y) > 1e-6) offer({ ...q, z: along(seg, q.t) }, 'perpendicular', key, LATER.own);
    if (on.has('tangent') && base && seg.type === 'arc') for (const q of tangents(seg, base)) offer(q, 'tangent', key, LATER.own);
    if (on.has('center') && seg.type === 'arc' && !round) offer({ ...seg.c, z: seg.a.z }, 'center', key, LATER.arcCenter);
    if (on.has('nearest')) offer({ ...n, z: along(seg, n.t) }, 'nearest', key, LATER.nearest);
  }
  return best ? { x: best.x, y: best.y, z: best.z, kind: best.kind, key: best.key } : null;
}

const POLAR_PX = 7;      // this near a tracking line on screen, and within POLAR_DEG of it, the cursor holds to it
const POLAR_DEG = 5;

export function aim({ w, k, base = null, toggles = {}, polarStep = 90, spacing = 0, snap = null }) {
  if (snap) return { p: { x: snap.x, y: snap.y, ...(fin(snap.z) ? { z: snap.z } : {}) }, track: null };
  let p = { x: w.x, y: w.y };
  if (toggles.snap && spacing > 0) p = { x: Math.round(p.x / spacing) * spacing, y: Math.round(p.y / spacing) * spacing };
  if (!base) return { p, track: null };
  const dx = p.x - base.x, dy = p.y - base.y, d = hyp(dx, dy);
  if (toggles.ortho) {
    const flat = Math.abs(dx) >= Math.abs(dy);
    p = flat ? { x: p.x, y: base.y } : { x: base.x, y: p.y };
    return { p, track: { angle: flat ? (dx >= 0 ? 0 : 180) : dy >= 0 ? 90 : 270, d: flat ? Math.abs(dx) : Math.abs(dy), ortho: true } };
  }
  if (toggles.polar && d > 0) {
    const a = Math.atan2(dy, dx) / DEG, n = Math.round(a / polarStep) * polarStep;
    const off = (a - n) * DEG;
    if (Math.abs(a - n) <= POLAR_DEG && Math.abs(Math.sin(off)) * d * k <= POLAR_PX && d * k > POLAR_PX) {
      const len = d * Math.cos(off), q = ((n % 360) + 360) % 360;
      const c = q === 90 || q === 270 ? 0 : Math.cos(n * DEG), s = q === 0 || q === 180 ? 0 : Math.sin(n * DEG);
      return { p: { x: base.x + len * c, y: base.y + len * s }, track: { angle: q, d: len } };
    }
  }
  return { p, track: null };
}
