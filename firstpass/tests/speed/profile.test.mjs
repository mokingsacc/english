// How long the Profile window's work takes: a grade line fitted to 6,000 ft of rolling ground when she presses Fit to
// Ground, and what is worked out on every move while she drags a PVI. Run on its own (npm test does), like the others here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitProfile, profileOf, levelAt } from '../../public/js/engine/profile.js';
import { curveNeed } from '../../public/js/engine/road-criteria.js';
import { roadCheck } from '../../public/js/engine/road-checks.js';
import { median, quickest } from '../engine/helpers.mjs';

const ground = Array.from({ length: 601 }, (_, i) => ({ s: i * 10, z: 200 + 9 * Math.sin(i / 42) + 4 * Math.sin(i / 17 + 1) }));
const fit = () => fitProfile(ground, { gradeMax: 6, need: (a) => curveNeed(a, 45).length });
const timed = (f, n) => { const t = []; for (let i = 0; i < n; i++) { const a = performance.now(); f(); t.push(performance.now() - a); } return median(t); };

test('6,000 ft of rolling ground is fitted in under 400 ms', async () => {
  fit();
  const ms = await quickest(() => timed(fit, 5), 400);
  assert.ok(ms < 400, `the middle fit takes ${ms.toFixed(0)} ms`);
});

test('a dragged PVI is judged and drawn from in under 2 ms', async () => {
  const profile = fit(), road = (i) => ({ id: 'AL1', kind: 'alignment', name: 'Road', start: 0, speed: 45, labels: 0, points: [{ x: 0, y: 0, z: null }, { x: 6000, y: i * 1e-6, z: null }], profile });
  let k = 0;
  const step = () => { const o = road(++k), P = profileOf(o.profile); roadCheck(o, {}); for (let s = 0; s <= 6000; s += 10) levelAt(P, s); };
  timed(step, 50);
  const ms = await quickest(() => timed(step, 50), 2);
  assert.ok(ms < 2, `the middle step takes ${ms.toFixed(2)} ms`);
});
