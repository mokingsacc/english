// How long the 3D view's scene takes with a surface of 5,000 points (the most a surface holds): the whole of it, built again
// when something changed, and what is built on every frame while she drags one of its points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScene3 } from '../../public/js/draw3d/scene3.js';
import { createScene3Feeder } from '../../public/js/app/view3-scene.js';
import { createShapeCache } from '../../public/js/app/shapes.js';
import { evaluate } from '../../public/js/engine/index.js';
import { plainRound, quickest } from '../engine/helpers.mjs';

const round = plainRound(), C = round.center;
/** Ground falling east with a mound in it: nx by ny points, step ft apart, round the roundabout. */
function ground(nx, ny, step) {
  const pts = [], x0 = ((nx - 1) * step) / 2, y0 = ((ny - 1) * step) / 2;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = i * step - x0, y = j * step - y0;
    pts.push({ x: C.x + x, y: C.y + y, z: Math.round((120 - 0.02 * x + 5 * Math.exp(-(x * x + y * y) / 3500)) * 1000) / 1000 });
  }
  return pts;
}

test('a 5,000 point surface with a line on it is built in under 250 ms', async () => {
  const nx = 100, ny = 50, tris = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; tris.push([a, a + 1, a + nx + 1], [a, a + nx + 1, a + nx]); }
  const items = [{ id: 'S1', kind: 'surface', selected: true, shape: { paths: [], points: [], mesh: { pts: ground(nx, ny, 4), tris }, contours: [] } }];
  const drapes = [{ tag: 'curb', closed: true, pts: Array.from({ length: 96 }, (_, i) => ({ x: C.x + 65 * Math.cos(i / 15.28), y: C.y + 65 * Math.sin(i / 15.28) })) }];
  const built = () => { const t0 = performance.now(), s = buildScene3(items, { drapes }), ms = performance.now() - t0; assert.deepEqual([s.counts.verts, s.counts.tris], [5000, 99 * 49 * 2]); return ms; };
  built();
  const ms = await quickest(built, 250);
  assert.ok(ms < 250, `built in ${ms.toFixed(1)} ms`);
});

test('dragging a point of a 5,000 point surface: nine frames in ten build their few triangles in under 4 ms', async () => {
  const s = { id: 'S1', kind: 'surface', name: 'Ground', points: ground(71, 71, 6), interval: 1 };
  assert.ok(s.points.length >= 5000);
  const project = { id: 'p1', name: 'Test', epsg: 2226, rules: {}, options: [{ id: 'A', name: 'Option A', round }], objects: [s] };
  const feeder = createScene3Feeder(createShapeCache()), rest = { project, selection: ['obj:S1'], result: evaluate(round, {}), display: { contours: true, mesh: true } };
  const v = 2500, p = s.points[v];
  const frame = (i) => feeder.build({ ...rest, draft: { id: 'S1', path: `points.${v}`, at: { ...p, x: p.x + i * 0.1, z: p.z + i * 0.2 }, base: s } });
  feeder.build(rest);
  frame(0);
  const ms = await quickest(() => {
    const times = [];
    for (let i = 1; i <= 60; i++) { const t0 = performance.now(); frame(i); times.push(performance.now() - t0); }
    return times.sort((a, b) => a - b)[54];
  }, 4);
  assert.ok(ms < 4, `a drag frame's piece takes ${ms.toFixed(2)} ms`);
});
