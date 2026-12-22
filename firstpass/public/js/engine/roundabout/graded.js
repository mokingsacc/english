// The design surface (design-surface.js) as evaluate() hands it out: in the drawing's own coordinates, volumes in cubic
// yards, with each leg's profile and the room its side slopes leave to the right of way.
//
//   gradeDesign(G, round, rr, surface, lines) -> {
//     ground        { id, name, interval, covers (false when it does not reach under the whole circle) } or null when none is drawn
//     placed        whether it lies at a real elevation: set on a ground, or given one of these numbers by her
//     used          { elevation, tilt, tiltBearing, legs: { N: { grade, tieIn } } }: the numbers it is built with, those left
//                   to the ground included
//     circle        { high, low: { x, y, z }, outward (percent) }
//     legs          [{ leg, name, start, tie: { x, y, z }, length, grade, tieIn, grades: [beside the circle, between, the
//                   ground's at the tie-in], steepest, met, pvis: [{ d, x, y, z, length, from, to, k, need, kind }],
//                   profile: { d, z, ground } }]
//     mesh, parts, lines, catches, outline, open       as in design-surface.js
//     arrows        [{ a, b, grade (percent, never below 0), of: 'leg' | 'between' | 'across', leg }]: which way each stretch of
//                   roadway falls: beside the circle, between the two curves of a leg, and across the circle's roadway
//     cut, fill, net (fill less cut), area (sq ft), deepest, highest: { depth, x, y } or null
//     unknown       sq ft of the surface with no ground under it
//     room          the end of a side slope nearest to a right of way line: { gap, at, on, line, leg } or null
//     rooms         the same for each leg, and for the circle (leg null)
//   }                                                                lines: limitLines() of the right of way lines

import { designSurface } from './design-surface.js';
import { leastRoom } from './right-of-way.js';
import { groundAt } from '../ground.js';
import { wrap2Pi } from '../geom.js';

const YARD = 27;                 // cubic feet
const STEP = 5, BEYOND = 60;     // ft between the points of a profile, and how far past the tie-in the ground is shown
const ARROW = 24;                // ft

export function gradeDesign(G, round, rr, surface, lines = []) {
  const { x: cx, y: cy } = round.center, near = surface ? groundAt(surface) : null;
  const D = designSurface(G, round, rr, near ? { at: (x, y) => near(x + cx, y + cy) } : null);
  const W = (p) => ({ x: r3(p.x + cx), y: r3(p.y + cy), z: r4(p.z) });
  const known = !!near && D.known;

  const legs = D.legs.map((q) => {
    const at = (d) => { const p = q.L.P(q.s0 + d, 0); return W({ x: p.x, y: p.y, z: q.profile.at(d) }); };
    const d = [], z = [], ground = [];
    for (let k = 0; k * STEP <= q.length + BEYOND; k++) { const v = k * STEP; d.push(v); z.push(v <= q.length ? r3(q.profile.at(v)) : null); const g = q.groundAt(v); ground.push(g === null ? null : r3(g)); }
    const own = q.end ? q.profile.grades.slice(0, 2) : [q.grade];
    return {
      leg: q.L.id, name: q.L.name, start: at(0), tie: at(q.length), length: q.length, grade: q.grade, tieIn: q.tieIn, grades: q.profile.grades,
      steepest: own.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)), met: !!q.end, pvis: q.profile.pvis.map((v) => ({ ...v, ...at(v.d), z: r3(v.z) })), profile: { d, z, ground },
    };
  });

  const rooms = [];
  let room = null;
  if (lines.length && known) {
    for (const id of [...G.legs.map((L) => L.id), null]) {
      const r = leastRoom(lines, D.catches.filter((c) => c.leg === id));
      if (r) rooms.push({ gap: r.gap, at: { x: r.at.x + cx, y: r.at.y + cy }, on: { x: r.on.x + cx, y: r.on.y + cy }, line: r.line, leg: id, cut: r.place.cut });
    }
    room = rooms.reduce((a, b) => (a === null || b.gap < a.gap - 1e-9 ? b : a), null);
  }
  // The arrows lie in the middle of a lane: the entry lane of a leg, and halfway between two legs on the circle. Each says
  // how the lane itself falls from one end of the arrow to the other: beside the circle, where the roadway turns from the
  // circle's slope to the leg's, that is not quite the grade of the leg's center line.
  const arrows = [], point = (from, to, grade, of, leg) => arrows.push(grade >= 0 ? { a: W(to), b: W(from), grade, of, leg } : { a: W(from), b: W(to), grade: -grade, of, leg });
  for (const q of D.legs) {
    const L = q.L, along = (d, of) => {
      const at = (e) => { const s = q.s0 + e, p = L.P(s, (L.entryIslandQ(s) + L.entryCurbQ(s)) / 2); return { x: p.x, y: p.y, z: D.top(p.x, p.y) }; };
      const p = at(d - ARROW / 2), o = at(d + ARROW / 2);
      point(p, o, (100 * (o.z - p.z)) / Math.hypot(o.x - p.x, o.y - p.y), of, L.id);
    };
    along(Math.min(26, q.length / 3), 'leg');
    const [one, two] = q.profile.pvis;
    if (one && two && Math.abs(q.profile.grades[1] - q.profile.grades[0]) > 0.2 && two.d - one.d > 2 * ARROW) along((one.d + two.d) / 2, 'between');
  }
  for (const [k, i] of G.ccw.entries()) {
    const A = G.legs[i], B = G.legs[G.ccw[(k + 1) % G.ccw.length]], a = A.theta + wrap2Pi(B.theta - A.theta) / 2;
    const at = (r) => { const x = r * Math.cos(a), y = r * Math.sin(a); return { x, y, z: D.top(x, y) }; }, p = at(G.Rc + 2), q = at(G.Ri - 2);
    point(p, q, (100 * (q.z - p.z)) / (G.Ri - G.Rc - 4), 'across', null);
  }
  const spot = (s) => (s ? { depth: s.depth, x: s.x + cx, y: s.y + cy } : null);
  return {
    ground: surface ? { id: surface.id, name: surface.name, interval: surface.interval, covers: D.known } : null,
    placed: known || round.elevation !== null || round.tilt !== null || round.legs.some((L) => L.grade !== null),
    used: { elevation: D.used.elevation, tilt: D.used.tilt, tiltBearing: D.used.tiltBearing, legs: Object.fromEntries(G.legs.map((L, i) => [L.id, D.used.legs[i]])) },
    circle: { high: W(D.circle.high), low: W(D.circle.low), outward: D.circle.outward },
    legs,
    mesh: { pts: D.mesh.pts.map(W), tris: D.mesh.tris }, parts: D.parts,
    lines: D.lines.map((l) => ({ ...l, pts: l.pts.map(W) })),
    catches: D.catches.map((c) => ({ ...c, ...W(c), from: W(c.from) })), outline: D.outline.map(W), open: D.open, arrows,
    cut: known ? D.cut / YARD : null, fill: known ? D.fill / YARD : null, net: known ? (D.fill - D.cut) / YARD : null, area: D.area, unknown: D.unknown,
    deepest: spot(D.deepest), highest: spot(D.highest), room, rooms,
  };
}
const r3 = (v) => Math.round(v * 1000) / 1000;
const r4 = (v) => Math.round(v * 10000) / 10000;
