// The crosswalk of one leg: two stages square to the leg, across the entry lane and the exit lane, with the refuge cut
// through the splitter island between them. Its near edge lies the setback from where the splitter island meets the
// circle, measured along the leg.
//
//   crosswalkOf(L) -> null when the leg has none, else { s1, s2 (its edges along the leg), entry, exit (each stage's
//     length across the lane, the longer of its two edges), refuge (the island's least width there), short (true when the
//     island ends before the crosswalk does), lines (its edges), bars (the painted bars, each four corners), at (the
//     middle of each stage), corners }        lengths in ft, points in the roundabout's own coordinates

import { line } from '../geom.js';

const BAR = 2;   // ft; a painted bar and the gap beside it

export function crosswalkOf(L) {
  if (!(L.crosswalkSetback > 0)) return null;
  const s1 = Math.max(L.entrySide.sS, L.exitSide.sS) + L.crosswalkSetback, s2 = s1 + L.crosswalkWidth;
  const at = [s1, (s1 + s2) / 2, s2];
  const stage = (islandQ, curbQ) => ({ islandQ, curbQ, long: Math.max(...at.map((s) => curbQ(s) - islandQ(s))) });
  const entry = stage(L.entryIslandQ, L.entryCurbQ), exit = stage(L.exitIslandQ, L.exitCurbQ);
  const refuge = Math.max(0, Math.min(...at.map((s) => L.entryIslandQ(s) + L.exitIslandQ(s))));
  const lines = [], bars = [];
  for (const [side, sg] of [[entry, 1], [exit, -1]]) {
    for (const s of [s1, s2]) lines.push(line(L.P(s, sg * side.islandQ(s)), L.P(s, sg * side.curbQ(s)), 'crossing'));
    // Bars along the way traffic goes, evenly spread, none overlapping the island or the curb.
    const from = Math.max(...at.map(side.islandQ)), to = Math.min(...at.map(side.curbQ));
    const n = Math.max(1, Math.floor((to - from + BAR) / (2 * BAR)));
    const gap = (to - from - n * BAR) / (n + 1);
    if (gap < 0) continue;
    for (let k = 0; k < n; k++) {
      const q = from + gap + k * (BAR + gap);
      bars.push([[s1, q], [s1, q + BAR], [s2, q + BAR], [s2, q]].map(([s, t]) => L.P(s, sg * t)));
    }
  }
  if (refuge > 0.5) for (const s of [s1, s2]) lines.push(line(L.P(s, L.entryIslandQ(s)), L.P(s, -L.exitIslandQ(s)), 'crossing'));
  const mid = at[1];
  return {
    s1, s2, entry: entry.long, exit: exit.long, refuge, short: s2 > L.sNose - 1e-6, lines, bars,
    at: { entry: L.P(mid, (entry.islandQ(mid) + entry.curbQ(mid)) / 2), exit: L.P(mid, -(exit.islandQ(mid) + exit.curbQ(mid)) / 2) },
    corners: [L.P(s1, entry.curbQ(s1)), L.P(s2, entry.curbQ(s2)), L.P(s2, -exit.curbQ(s2)), L.P(s1, -exit.curbQ(s1))],
  };
}
