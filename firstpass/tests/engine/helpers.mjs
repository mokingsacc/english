// Shared shapes and helpers for the engine tests (not a test file itself).

import { defaultRoundabout, defaultLeg } from '../../public/js/engine/roundabout/model.js';

// The sizes the engine tests were worked out on. They are held here, apart from the ones a new design starts from
// (roundabout/params.js), so that their numbers stay put when that starting design is improved.
const PLAIN = { entryWidth: 16, entryRadius: 60, exitWidth: 17, exitRadius: 80, splitterLength: 110, splitterWidth: 14 };
export const plainLeg = (...of) => ({ ...defaultLeg(...of), ...PLAIN });
export function plainRound() {
  const r = defaultRoundabout();
  r.legs.forEach((l) => Object.assign(l, PLAIN));
  return r;
}

export function shapes() {
  const def = plainRound();

  const t = plainRound();
  t.legs = [0, 90, 270].map((b) => plainLeg(b));

  // The literal skew from the first brief, at the default sizes. Its legs 75 and 105 degrees apart leave too
  // little circle at the two close corners, so those corners are built with shorter curb radii (a warning).
  const skew = plainRound();
  skew.legs = [0, 75, 180, 255].map((b) => plainLeg(b));

  // The default with the North leg turned 15 degrees: the corner it closes up is built with shorter radii.
  const turned = plainRound();
  turned.legs[0].bearing = 15;

  const big = plainRound();
  big.icd = 300; big.circWidth = 24; big.apronWidth = 16;
  big.legs.forEach((l) => { Object.assign(l, { entryRadius: 120, exitRadius: 200, splitterLength: 150, splitterWidth: 20, entryWidth: 20, exitWidth: 22 }); });

  const small = plainRound();
  small.icd = 90; small.circWidth = 20; small.apronWidth = 10;
  small.legs.forEach((l) => { Object.assign(l, { entryRadius: 35, exitRadius: 45, splitterWidth: 6, entryWidth: 14.5, exitWidth: 15.5, splitterLength: 45 }); });

  const offset = plainRound();
  offset.icd = 150;
  offset.legs.forEach((l) => { Object.assign(l, { entryWidth: 20, exitWidth: 21 }); });
  Object.assign(offset.legs[0], { offsetLeft: 12 });
  Object.assign(offset.legs[1], { offsetLeft: -8, bearing: 95, exitWidth: 23 });
  Object.assign(offset.legs[2], { approachSpeed: 30, entryRadius: 100, entryWidth: 22.5 });
  Object.assign(offset.legs[3], { entryWidth: 20, splitterWidth: 20 });

  const six = plainRound();
  six.icd = 200; six.circWidth = 20;
  six.legs = [0, 60, 120, 180, 240, 300].map((b, i) => ({
    ...plainLeg(b, `L${i + 1}`, `Leg ${i + 1}`), entryRadius: 50, exitRadius: 80, splitterWidth: 10, entryWidth: 19, exitWidth: 21.5,
  }));

  return { default: def, t, skew, turned, big, small, offset, six };
}

/** A small deterministic random number generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
}

/** The quickest of up to 120 rounds, each a function that gives its own ms: stops at the first under the limit, and waits a
 * little between them, so a speed test measures our code and not what else the computer is doing at that moment. */
export async function quickest(round, limit) {
  let best = Infinity;
  for (let i = 0; i < 120; i++) {
    best = Math.min(best, round());
    if (best < limit) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  return best;
}
