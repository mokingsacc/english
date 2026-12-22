// How high the roundabout lies (engine/roundabout/grading.js): the circle set on the ground, and each leg's profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { heights, profileOf } from '../../public/js/engine/roundabout/grading.js';
import { derive } from '../../public/js/engine/roundabout/derive.js';
import { resolveRules } from '../../public/js/engine/rules.js';
import { defaultRoundabout, validate } from '../../public/js/engine/roundabout/model.js';
import { shapes, rng } from './helpers.mjs';

const rr = resolveRules(null);
const set = (round, at) => { const R = validate(round).value; return heights(derive(R, rr), R, rr, at ? { at } : null); };
const near = (a, b, by, say) => assert.ok(Math.abs(a - b) <= by, `${say}: ${a}, not ${b}`);

test('with no ground the circle lies level at 0 and its roadway falls outward by the rule', () => {
  const H = set(defaultRoundabout(), null), G = derive(defaultRoundabout(), rr);
  assert.equal(H.known, false);
  assert.deepEqual([H.used.elevation, H.used.tilt], [0, 0]);
  near(H.top(G.Ri, 0), 0, 1e-9, 'the edge of the circle');
  // 2 percent over the 18 ft of roadway: the inner edge is 0.36 ft higher.
  near(H.top(G.Rc, 0), 0.02 * (G.Ri - G.Rc), 1e-9, 'the inner edge of the roadway');
});

test('on ground that slopes evenly the circle takes its height, its slope and the way it falls', () => {
  // Down 1.5 percent toward the east and up 1 toward the north: 1.803 percent down toward S 56 E (bearing 123.69).
  const at = (x, y) => 250 - 0.015 * x + 0.01 * y, H = set(defaultRoundabout(), at);
  near(H.used.elevation, 250, 0.005, 'elevation');
  near(H.used.tilt, 1.8, 0.01, 'tilt');
  near(H.used.tiltBearing, 123.69, 0.02, 'bearing');
  for (const [x, y] of [[65, 0], [0, 65], [-46, -46]]) near(H.plate(x, y), at(x, y), 0.02, `the plate at ${x}, ${y}`);
  // Steeper than the circle may lean: it leans as far as the rules let it, and the legs make up the rest.
  const S = set(defaultRoundabout(), (x) => 100 + 0.06 * x);
  near(S.used.tilt, rr.get('grade.circle.max') - rr.get('grade.circ'), 1e-9, 'the most tilt');
  near(S.used.tiltBearing, 270, 1e-9, 'down toward the west');
});

test('a number she gives is held, and the others are still worked out', () => {
  const r = defaultRoundabout();
  r.elevation = 104; r.tilt = 0; r.legs[0].grade = -1.25; r.legs[1].tieIn = 120;
  const H = set(r, () => 100);
  assert.deepEqual([H.used.elevation, H.used.tilt], [104, 0]);
  assert.equal(H.used.legs[0].grade, -1.25);
  assert.equal(H.used.legs[1].tieIn, 120);
  assert.equal(H.legs[1].length, H.legs[1].sTie - H.legs[1].s0);
  assert.ok(H.used.legs[2].grade < 0, 'a leg left to the ground goes down to it');
  assert.ok(H.used.legs[2].tieIn >= 50);
});

test('a profile: one line with two parabolas, no kink anywhere, ending on the ground at its slope', () => {
  const p = profileOf({ z0: 100, grade: 3, length: 520, landing: 50, end: { z: 92, grade: -1 } }, rr);
  near(p.at(0), 100, 1e-9, 'the start'); near(p.at(520), 92, 1e-6, 'the end');
  near(p.at(20), 100.6, 1e-9, 'the first two car lengths keep the grade');
  const slope = (d) => (p.at(d + 1e-4) - p.at(d - 1e-4)) / 2e-4;
  near(slope(0.01), 0.03, 1e-6, 'the grade beside the circle'); near(slope(519.99), -0.01, 1e-4, 'the grade at the tie-in');
  for (let d = 1; d < 519; d += 0.5) near(slope(d + 0.5), slope(d), 0.0008, `the grade at ${d}`);
  assert.equal(p.pvis.length, 2);
  assert.deepEqual(p.pvis.map((v) => v.kind), ['crest', 'sag']);
  // By hand: a vertical curve's K is its length over the change of grade, and its middle is A L / 800 off the PVI.
  for (const v of p.pvis) {
    const A = v.to - v.from;
    near(v.k, v.length / Math.abs(A), 1e-9, 'K');
    assert.ok(v.k >= v.need - 0.01, `${v.kind} K ${v.k}, needs ${v.need}`);
    near(p.at(v.d) - v.z, (A * v.length) / 800, 1e-6, 'the middle of the curve');
  }
  // The straight between them passes through both PVIs.
  near((p.pvis[1].z - p.pvis[0].z) / (p.pvis[1].d - p.pvis[0].d) * 100, p.grades[1], 1e-6, 'the grade between');
});

test('legs left to the ground meet it: level ground gives level legs at the shortest tie-in, a hill a longer one', () => {
  const flat = set(defaultRoundabout(), () => 88);
  for (const q of flat.legs) { near(q.grade, 0, 0.011, `${q.L.id} grade`); assert.equal(q.tieIn, 50); assert.equal(q.out, 0); }
  const hill = set({ ...defaultRoundabout(), elevation: 94 }, () => 88);
  for (const q of hill.legs) {
    assert.ok(q.tieIn > 50, 'a 6 ft drop takes longer');
    near(q.profile.at(q.length), 88, 1e-6, 'it ends on the ground');
    assert.ok(Math.abs(q.grade) <= rr.get('grade.entry.max') + 1e-9 && q.out === 0, `${q.L.id} keeps the limits`);
  }
});

test('the roadway has no step in it, wherever the ground leads it', () => {
  const rand = rng(5);
  for (const [name, round] of Object.entries(shapes())) {
    const R = validate(round).value, G = derive(R, rr);
    const H = heights(G, R, rr, { at: (x, y) => 100 + 5 * Math.sin(x / 80) + 4 * Math.cos(y / 65) + 0.02 * x });
    for (let k = 0; k < 400; k++) {
      const L = G.legs[Math.floor(rand() * G.legs.length)], s = G.Ri * 0.75 + rand() * 250, t = (rand() - 0.5) * 30, p = L.P(s, t), a = rand() * 7, h = 0.02;
      if (Math.abs(t) < 0.1) continue;     // the crown itself
      const step = Math.abs(H.top(p.x + h * Math.cos(a), p.y + h * Math.sin(a)) - H.top(p.x, p.y));
      assert.ok(step < 0.02, `${name}: ${step} ft in ${h} ft at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}`);
    }
  }
});
