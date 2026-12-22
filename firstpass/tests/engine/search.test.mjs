// Tests for the search behind Find a Design (public/js/engine/search.js): what it finds keeps every limit, is made of
// whole steps inside the ranges asked for, comes out the same for the same seed, and when nothing can keep a limit it says
// so with the nearest shape instead of claiming one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearch, variablesOf, eigen, VARY, GOALS, varyLabel } from '../../public/js/engine/search.js';
import { evaluate, defaultRoundabout, resolveRules, paramFor } from '../../public/js/engine/index.js';
import { limitId, judge, limitsOf, parseLimit } from '../../public/js/engine/limits.js';
import { measuresOfShape, measureById } from '../../public/js/engine/measures.js';

const ROUND = ['icd', 'legs.*.entryRadius', 'legs.*.entryWidth', 'legs.*.offsetLeft', 'legs.*.splitterWidth'];
const some = (paths) => VARY.filter((v) => paths.includes(v.path)).map(({ path, min, max }) => ({ path, min, max }));
/** Runs a search for at most so many rounds, then to its last step. */
function run(problem, rounds) {
  const s = createSearch({ round: defaultRoundabout(), rules: {}, trucks: false, ...problem });
  let last = null;
  for (let i = 0; i < rounds && !s.done(); i++) last = s.next();
  s.finish();
  for (let i = 0; i < 60 && !s.settled(); i++) last = s.next();
  return { s, last, answers: s.answers(3) };
}

test('eigen gives back the matrix: V w V transposed, with V square to itself', () => {
  const M = [[4, 1, 0.5, 0], [1, 3, 0.2, -0.4], [0.5, 0.2, 2, 0.1], [0, -0.4, 0.1, 1]], { V, w } = eigen(M);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const back = w.reduce((a, x, k) => a + V[i][k] * x * V[j][k], 0), square = V.reduce((a, r) => a + r[i] * r[j], 0);
    assert.ok(Math.abs(back - M[i][j]) < 1e-9, `row ${i}, column ${j}: ${back}`);
    assert.ok(Math.abs(square - (i === j ? 1 : 0)) < 1e-9);
  }
});

test('every row of the list names a real parameter, inside its own range, and every goal a real figure', () => {
  for (const v of VARY) {
    assert.ok(varyLabel(v.path) && varyLabel(v.path) !== v.path, v.path);
    const p = paramFor(v.path);
    if (v.path === 'center') continue;
    assert.ok(v.min >= p.min && v.max <= p.max && v.min < v.max, `${v.path}: ${v.min} to ${v.max} outside ${p.min} to ${p.max}`);
  }
  for (const g of GOALS) assert.ok(g.id === 'closest' || measureById(g.id), g.id);
});

test('a value for all legs, a value for each, and the center are different variables', () => {
  const R = defaultRoundabout();
  assert.equal(variablesOf(R, some(['legs.*.entryRadius'])).length, 1);
  assert.equal(variablesOf(R, some(['legs.*.entryRadius']), true).length, R.legs.length);
  const [x, y] = variablesOf(R, [{ path: 'center', max: 12 }]), r = structuredClone(R);
  x.put(r, 5); y.put(r, -3.5);
  assert.deepEqual([r.center.x - R.center.x, r.center.y - R.center.y].map((v) => Math.round(v * 1000) / 1000), [5, -3.5]);
  assert.throws(() => createSearch({ round: R, vary: [] }), /Tick at least one thing/);
});

test('a slower entry than the drawing has: it is found, in whole steps, inside the ranges, and the limit holds', () => {
  const rules = { [limitId('max', 'speed.entry')]: 23.5 }, vary = some(ROUND);
  const before = evaluate(defaultRoundabout(), rules, { trucks: 'later' });
  assert.equal(judge(limitsOf(rules)[0], measuresOfShape(before, resolveRules(rules))).status, 'fail', 'the drawing breaks the limit to begin with');
  const { answers } = run({ rules, vary }, 14);
  assert.ok(answers.length && answers[0].ok, 'no shape was found');
  for (const a of answers) {
    assert.ok(a.result.ok);
    assert.equal(judge(limitsOf(rules)[0], measuresOfShape(a.result, resolveRules(rules))).status, 'pass');
    for (const v of vary) {
      const p = paramFor(v.path), values = v.path === 'icd' ? [a.round.icd] : a.round.legs.map((L) => L[v.path.split('.')[2]]);
      for (const x of values) { assert.ok(x >= v.min && x <= v.max, `${v.path} ${x}`); assert.ok(Math.abs(x / p.step - Math.round(x / p.step)) < 1e-6, `${v.path} ${x} is not a step of ${p.step}`); }
    }
    // What may not change has not.
    assert.equal(a.round.circWidth, defaultRoundabout().circWidth);
    assert.deepEqual(a.round.legs.map((L) => L.exitRadius), defaultRoundabout().legs.map((L) => L.exitRadius));
  }
});

test('the same search gives the same answer', () => {
  const problem = { rules: { [limitId('max', 'speed.entry')]: 23.5 }, vary: some(ROUND), seed: 7 };
  const a = run(problem, 8), b = run(problem, 8);
  assert.equal(a.s.tried(), b.s.tried());
  assert.deepEqual(a.answers.map((x) => x.round), b.answers.map((x) => x.round));
});

test('least land: smaller than the drawing, and every check it was told to keep still passes', () => {
  const was = evaluate(defaultRoundabout(), {}, { trucks: 'later' }).geometry.landTake.sqft;
  const { answers } = run({ vary: some(ROUND), goal: 'size.land' }, 14);
  assert.ok(answers[0].ok);
  assert.ok(answers[0].result.geometry.landTake.sqft < was, `${answers[0].result.geometry.landTake.sqft} against ${was}`);
  assert.equal(answers[0].result.checks.filter((c) => c.status === 'fail').length, 0);
});

test('a drawing that keeps every limit is its own answer when the fewest changes are asked for', () => {
  const s = createSearch({ round: defaultRoundabout(), rules: {}, trucks: false, vary: some(ROUND), goal: 'closest' });
  assert.ok(s.done());
  const [a] = s.answers(1);
  assert.ok(a.ok);
  assert.deepEqual(a.round, defaultRoundabout());
});

test('no shape can keep the limit: the nearest one comes back, marked, with the limit it breaks', () => {
  const rules = { [limitId('max', 'size.icd')]: 110, [limitId('min', 'size.icd')]: 140 };
  const { answers } = run({ rules, vary: some(['icd']) }, 12);
  assert.ok(answers.length);
  assert.equal(answers[0].ok, false);
  assert.ok(answers[0].broken.some((l) => parseLimit(l.id)));
});

test('a limit on cut and fill is judged on the answers, set in the ground, and one that breaks it says so', () => {
  const c = defaultRoundabout().center, points = [];
  for (let x = -480; x <= 480; x += 60) for (let y = -480; y <= 480; y += 60) points.push({ x: c.x + x, y: c.y + y, z: 100 + 0.03 * x });
  const lines = [{ id: 'g', kind: 'surface', name: 'Ground', points, interval: 1 }];
  const id = limitId('max', 'earth.cut');
  const ask = (most) => run({ rules: { [id]: most }, vary: some(['icd']), lines, goal: 'size.land' }, 2).answers;
  const easy = ask(5000), hard = ask(5);
  assert.ok(easy[0].ok && easy[0].result.grading.cut > 5 && easy[0].result.grading.cut < 5000);
  assert.ok(hard.length && !hard[0].ok, 'shown, but marked');
  assert.deepEqual(hard[0].broken.map((l) => l.id), [id]);
});

test('a truck that has to fit is steered through the answers', () => {
  const { answers } = run({ round: defaultRoundabout(), vary: some(['icd']), trucks: true, goal: 'truck.gap' }, 1);
  assert.ok(answers[0].result.trucks && answers[0].result.trucks.turns.length);
});
