// What the finished surface (graded.js) shows on a plan, the same on screen, on the printed sheet and in the DXF: its
// contours, the line where the side slopes meet the ground, the ticks of the slopes, spot elevations, and the grade arrows.
//
//   gradeMarks(grading) -> { contours: [{ z, major, closed, pts }], every, daylight: [{ pts, closed }], cut, fill: [{ a, b }],
//     spots: [{ x, y, z, text }], arrows: [{ a, b, text, of, leg }] } or null when it lies at no real elevation
//     every     ft between contours: 1, or the ground's own when that is less; each fifth one is major
//     cut, fill the ticks across the slopes, from the top of each slope, long and short in turn
//     a, b      points { x, y, z }; an arrow points from a to b, downhill
// Worked out once for each answer and kept with it.

import { contours } from '../tin.js';

const MAJOR = 5;                 // every fifth contour, as on a surface of her own (kinds/surface.js)
const LEAST_SLOPE = 1.5;         // ft in plan; a shorter side slope gets no ticks

const kept = new WeakMap();
export function gradeMarks(D) {
  if (!D || !D.placed) return null;
  let m = kept.get(D);
  if (!m) { m = work(D); kept.set(D, m); }
  return m;
}

const two = (v) => (Math.round(v * 100) / 100).toFixed(2).replace(/^-0\.00$/, '0.00');

function work(D) {
  const every = D.ground && D.ground.interval > 0 ? Math.min(1, D.ground.interval) : 1;
  const lines = contours(D.mesh, every).map((c) => ({ z: c.z, major: Math.abs(c.z / (MAJOR * every) - Math.round(c.z / (MAJOR * every))) < 1e-6, closed: !!c.closed, pts: c.pts }));
  const cut = [], fill = [];
  let n = 0;
  for (const c of D.catches) {
    const long = Math.hypot(c.x - c.from.x, c.y - c.from.y);
    if (long < LEAST_SLOPE) { n = 0; continue; }
    // From the top down: a cut's top is where it meets the ground, a fill's is the back of the strip.
    const [a, z] = c.cut ? [c, c.from] : [c.from, c], f = n++ % 2 ? 0.5 : 1;
    (c.cut ? cut : fill).push({ a: { x: a.x, y: a.y, z: a.z }, b: { x: a.x + (z.x - a.x) * f, y: a.y + (z.y - a.y) * f, z: a.z + (z.z - a.z) * f } });
  }
  const spots = [];
  const spot = (p, before = '') => {
    const there = before && spots.find((s) => Math.hypot(s.x - p.x, s.y - p.y) < 4);   // the same place: one label says both
    if (there) there.text = `${before}${there.text}`; else spots.push({ x: p.x, y: p.y, z: p.z, text: `${before}${two(p.z)}` });
  };
  for (const L of D.legs) { spot(L.start); if (L.met) spot(L.tie); }
  if (D.circle.high.z - D.circle.low.z > 0.05) { spot(D.circle.high, 'HP '); spot(D.circle.low, 'LP '); }
  return {
    contours: lines, every, cut, fill, spots,
    daylight: D.lines.filter((l) => l.what === 'catch').map((l) => ({ pts: l.pts, closed: l.closed })),
    arrows: D.arrows.filter((a) => a.grade >= 0.05).map((a) => ({ a: a.a, b: a.b, of: a.of, leg: a.leg, text: `${(Math.round(a.grade * 10) / 10).toFixed(1)}%` })),
  };
}
