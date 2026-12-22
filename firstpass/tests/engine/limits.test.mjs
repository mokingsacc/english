// Limits of her own (engine/limits.js) and the check that judges them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, defaultRoundabout, ruleById, resolveRules, ruleWords } from '../../public/js/engine/index.js';
import { limitId, parseLimit, limitsOf, limitWords, standardLimits, judge, limitChoices } from '../../public/js/engine/limits.js';
import { MEASURES, designMeasures } from '../../public/js/engine/measures.js';

const run = (rules, site = { trucks: true }) => evaluate(defaultRoundabout(), rules, site);
const check = (r) => r.checks.find((c) => c.id === 'limits');

test('an id says the figure, which way and where; anything else is no limit', () => {
  assert.equal(limitId('max', 'speed.entry', 'N'), 'own.max.speed.entry@N');
  for (const m of MEASURES) for (const dir of ['min', 'max']) { const p = parseLimit(limitId(dir, m.id)); assert.equal(p.measure, m.id); assert.equal(p.dir, dir); assert.ok(ruleById(limitId(dir, m.id)).own); }
  for (const id of ['own.max.nothing.here', 'own.mid.speed.entry', 'own.max.size.land@N', 'own.max.speed.entry@', '', null, 'speed.entry.max']) assert.equal(parseLimit(id), null, String(id));
  assert.equal(ruleById('own.max.nothing.here'), null);
  assert.deepEqual(limitChoices().flatMap((g) => g.items).map((i) => i.id), MEASURES.map((m) => m.id));
});

test('the words of a limit, for the history and the checks', () => {
  assert.equal(ruleWords('own.max.speed.entry', 22), 'Your limit: the fastest entry of every leg at most 22 mph');
  assert.equal(ruleWords('own.min.truck.gap@WB-50', 2), 'Your limit: the closest tire to a curb of the WB-50 at least 2 ft');
  assert.equal(ruleWords('own.max.size.land', null), 'Your limit was removed: the land take');
  assert.equal(limitWords({ dir: 'min', measure: 'angle.entry', leg: 'N', value: 22.25 }, new Map([['N', 'North leg']])), 'the entry angle of the North leg at least 22.25\u00b0');
});

test('the check judges each limit by the worst leg or truck, and says the figure', () => {
  assert.equal(check(run({})).status, 'info');
  const r = run({ 'own.max.speed.entry': 24, 'own.min.truck.gap@WB-50': 1, 'own.max.size.land': 50000 });
  const c = check(r);
  assert.equal(c.status, 'fail');
  assert.equal(c.value, 1);
  assert.match(c.items[0].text, /^The fastest entry of every leg at most 24 mph: the \w+ leg has 24\.6 mph\.$/);
  assert.ok(c.items.some((i) => i.status === 'pass' && /WB-50/.test(i.text)));
  assert.ok(c.items.some((i) => i.status === 'pass' && /land take at most 50,000 sq ft: it is 39,857 sq ft/.test(i.text)));
  assert.equal(r.headline.fails, 1, 'a limit she set counts like any check that fails');
  assert.equal(check(run({ 'own.max.speed.entry': 24.6 })).status, 'pass');
});

test('a limit on a leg that is gone, on trucks not steered yet, or on no line is not judged, never failed', () => {
  assert.equal(check(run({ 'own.max.speed.entry@NE': 20 })).status, 'info');
  assert.equal(check(run({ 'own.min.row.gap': 5 })).status, 'info');
  assert.equal(check(run({ 'own.min.truck.gap': 1 }, { trucks: 'later' })).status, 'info');
  assert.match(check(run({ 'own.min.row.gap': 5 })).items[0].text, /not judged, no right of way line/);
});

test('limits on grades and earthwork wait for the surface, and need a ground', () => {
  const c = defaultRoundabout().center, points = [];
  for (let x = -480; x <= 480; x += 60) for (let y = -480; y <= 480; y += 60) points.push({ x: c.x + x, y: c.y + y, z: 100 + 0.03 * x });
  const objects = [{ id: 'g', kind: 'surface', name: 'Ground', points, interval: 1 }], rules = { 'own.max.earth.cut': 50, 'own.max.grade.entry@E': 3 };
  const on = check(run(rules, { objects, grading: true }));
  assert.equal(on.status, 'fail');
  assert.match(on.items[0].text, /^The cut at most 50 cu yd: it is [\d,]+ cu yd\.$/);
  assert.ok(on.items.some((i) => i.status === 'pass' && /grade beside the circle of the East leg at most 3%: the East leg has 2\.0%/.test(i.text)), JSON.stringify(on.items));
  assert.equal(check(run(rules, { objects, grading: 'later' })).status, 'info');
  assert.match(check(run({ 'own.max.earth.cut': 50 }, { grading: true })).items[0].text, /not judged/);
});

test('a limit outside what its unit allows stops the shape with a plain sentence, as any bad setting does', () => {
  const r = run({ 'own.max.speed.entry': 500 });
  assert.equal(r.ok, false);
  assert.match(r.problems[0], /fastest entry of every leg at most is 500 mph, which is outside/);
  assert.deepEqual(resolveRules({ 'own.max.speed.entry': 22 }).own, { 'own.max.speed.entry': 22 });
  assert.deepEqual(limitsOf({ 'own.max.speed.entry': 22, 'speed.entry.max': 20, 'own.min.row.leg@N': 5 }).map((l) => l.id), ['own.min.row.leg@N', 'own.max.speed.entry']);
});

test('the standards as limits agree with their checks on the starting design', () => {
  const r = run({}), figures = designMeasures(r, {});
  for (const l of standardLimits(resolveRules({}))) assert.notEqual(judge(l, figures).status, 'fail', l.id);
});
