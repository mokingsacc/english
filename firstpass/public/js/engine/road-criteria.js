// What a road's design speed asks of its center line: the least radius of a curve, the stopping sight distance, and how
// long a vertical curve must be. The tables by speed are here with the page each was read from; the single numbers (the
// superelevation, the steepest and flattest grades) are design criteria (rules.js, align.*), so a project can change them.
//   minRadius(speed, e)          ft; e the superelevation in percent
//   stopping(speed)              ft
//   curveNeed(change, speed)     { length, forSight, k, sight, why } for a change of grade in percent, crests negative, sags
//                                positive: length what it should be, forSight what the sight distance alone takes; length 0
//                                when the change is too small to need a curve
//   roadCriteria(rr, speed)      { speed, radius, sight, gradeMax, gradeMin, kCrest, kSag } from a rules reader
const HDM = 'Caltrans Highway Design Manual, July 1, 2020';

/** The speed a new road starts with, and what one with no design speed is fitted for. */
export const USUAL_SPEED = 45;
/** Stopping sight distance, ft, by design speed. */
export const STOPPING = {
  source: `${HDM}, Table 201.1 (page 200-2)`,
  rows: [[10, 50], [15, 100], [20, 125], [25, 150], [30, 200], [35, 250], [40, 300], [45, 360], [50, 430], [55, 500], [60, 580], [65, 660], [70, 750], [75, 840], [80, 930]],
};
/** The side friction the least radii are worked out with, by design speed: R = V^2 / (15 (e + f)). */
export const FRICTION = {
  source: `${HDM}, Tables 202.2A to 202.2E (pages 200-13 to 200-17)`,
  rows: [[15, 0.32], [20, 0.27], [25, 0.23], [30, 0.2], [35, 0.18], [40, 0.16], [45, 0.15], [50, 0.14], [55, 0.13], [60, 0.12], [65, 0.11], [70, 0.1], [75, 0.09], [80, 0.08]],
};
/** Eye and object heights as they enter the crest formula, headlights in the sag's, and the shortest curves. */
export const VERTICAL = {
  source: `${HDM}, Figures 201.4 and 201.5 (pages 200-6 and 200-7) and Index 204.4 (page 200-27)`,
  crest: 1329, sag: 400, sagPer: 3.5, short: 200, perMph: 10, fromMph: 40, fromChange: 2, none: 0.5,
};
/** Where a road turns: up to `none` degrees no curve is needed; under `few` degrees it should be `long` ft, or it looks like a kink. */
export const TURNING = { source: `${HDM}, Index 203.4 (page 200-24)`, none: 0.5, few: 10, long: 800 };
export const SPEEDS = { min: 15, max: 80 };

/** A value read off a table by speed, straight between its rows and held at its ends. */
function read(rows, v) {
  if (v <= rows[0][0]) return rows[0][1];
  for (let i = 1; i < rows.length; i++) {
    const [a, x] = rows[i - 1], [b, y] = rows[i];
    if (v <= b) return x + ((y - x) * (v - a)) / (b - a);
  }
  return rows[rows.length - 1][1];
}

export const stopping = (speed) => read(STOPPING.rows, speed);
export const minRadius = (speed, e) => (speed * speed) / (15 * (e / 100 + read(FRICTION.rows, speed)));

export function curveNeed(change, speed) {
  const A = Math.abs(change), S = stopping(speed), V = VERTICAL;
  if (A <= V.none + 1e-9) return { length: 0, forSight: 0, k: 0, sight: S, why: 'none' };
  const C = change < 0 ? V.crest : V.sag + V.sagPer * S;
  const across = (A * S * S) / C, sight = across >= S ? across : Math.max(0, 2 * S - C / A);
  const least = A >= V.fromChange && speed >= V.fromMph ? V.perMph * speed : V.short;
  return { length: Math.max(sight, least), forSight: sight, k: (S * S) / C, sight: S, why: sight >= least ? 'sight' : 'least' };
}

export function roadCriteria(rr, speed) {
  const S = stopping(speed);
  return {
    speed, sight: S, radius: minRadius(speed, rr.get('align.e')), gradeMax: rr.get('align.grade.max'), gradeMin: rr.get('align.grade.min'),
    kCrest: (S * S) / VERTICAL.crest, kSag: (S * S) / (VERTICAL.sag + VERTICAL.sagPer * S),
  };
}
