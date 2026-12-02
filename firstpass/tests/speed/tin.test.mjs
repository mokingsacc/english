// A surface of 5,000 points (the most a surface holds) is triangulated, contoured and measured in under 60 ms once warmed
// up, so the page can redraw it as she drags one of its points (docs/design.md, Phase 2). Smooth ground in state plane
// feet, and rough ground whose every triangle crosses contour lines, the worst case for the contours. Best of three
// rounds, as in budget.test.mjs, so it measures the engine and not whatever else the machine is doing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeOf, measuresOf } from '../../public/js/engine/index.js';
import { median, rng } from '../engine/helpers.mjs';

const BUDGET = 60;

function surface(seed, rough) {
  const r = rng(seed);
  const points = [];
  for (let i = 0; i < 5000; i++) {
    const x = r() * 1500, y = r() * 1500;
    const smooth = 100 + 12 * Math.sin(x / 260) + 9 * Math.cos(y / 190) + x / 150;
    points.push({ x: Math.round((6638000 + x) * 1000) / 1000, y: Math.round((1987000 + y) * 1000) / 1000,
      z: Math.round((rough ? 100 + r() * 20 : smooth) * 1000) / 1000 });
  }
  return { id: 'S1', kind: 'surface', name: 'Ground', points, interval: 1 };
}

function best(obj) {
  const run = () => { const s = shapeOf(obj); measuresOf(obj, s); return s; };
  for (let i = 0; i < 5; i++) run();
  let b = Infinity;
  for (let round = 0; round < 3; round++) {
    const times = [];
    for (let i = 0; i < 9; i++) {
      const t0 = performance.now();
      run();
      times.push(performance.now() - t0);
    }
    b = Math.min(b, median(times));
    if (b < BUDGET / 2) break;
  }
  return b;
}

test('a 5,000 point surface of smooth ground is shaped and measured in under 60 ms', () => {
  const obj = surface(7, false);
  const s = shapeOf(obj);
  assert.ok(s.mesh.tris.length / 3 > 9900 && s.contours.length > 20);
  const ms = best(obj);
  assert.ok(ms < BUDGET, `median ${ms.toFixed(2)} ms`);
});

test('a 5,000 point surface of rough ground, contours crossing every triangle, is shaped in under 60 ms', () => {
  const obj = surface(11, true);
  const ms = best(obj);
  assert.ok(ms < BUDGET, `median ${ms.toFixed(2)} ms`);
});
