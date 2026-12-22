// The outer curbs of a roundabout piece by piece, each with the words it is known by in an answer: the entry curb or the
// exit curb of a leg, or the outer curb of the circle.
//
//   outerCurbs(G) -> [{ prims: [prim], names: [{ what, leg }], flares: [bool] }]   one for each corner, in the order
//     traffic circulates; flares marks the straight pieces beside an island's taper, where the lane widens
//   islandName(L) -> { what, leg }

import { theLeg } from '../format.js';

const CIRCLE = { what: 'the outer curb of the circle', leg: null };

export const islandName = (L) => ({ what: `the splitter island of ${theLeg(L.name)}`, leg: L.id });

export function outerCurbs(G) {
  return G.corners.map((c) => {
    const A = G.legs[c.from], B = G.legs[c.to];
    const entry = { what: `the entry curb of ${theLeg(A.name)}`, leg: A.id }, exit = { what: `the exit curb of ${theLeg(B.name)}`, leg: B.id };
    const prims = c.chain.filter((p) => p.tag === 'curb');
    // The circle's own arc, centered on the roundabout, parts one leg's entry curb from the next leg's exit curb.
    const mid = prims.findIndex((p) => p.type === 'arc' && p.c.x === 0 && p.c.y === 0);
    const names = prims.map((p, k) => {
      if (k === mid) return CIRCLE;
      return (mid >= 0 ? k < mid : p === A.entryArc || p.b === A.T1 || p.a === A.F) ? entry : exit;
    });
    return { prims, names, flares: prims.map((p) => p.a === A.F || p.b === B.Fx) };
  });
}
