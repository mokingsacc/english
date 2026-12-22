// The roundabout as a solid in the 3D view (public/js/app/round3.js, with app/view3-scene.js): its finished surface in
// parts, every triangle once, each in its material; the plan's lines on the roadway's own height, never up a curb; the
// ground with the roundabout's own ground cut away, so a click there finds the roundabout; a surface that is out of date
// kept, with its own lines, until the new one is there; lifted to the drawing's level when nothing gives it one; and the
// trucks standing on the road, the driven one drawn without building the rest again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { roundItems, roadLevel, truckItems, truckBody } from '../../public/js/app/round3.js';
import { createScene3Feeder, roundDrapes } from '../../public/js/app/view3-scene.js';
import { createShapeCache } from '../../public/js/app/shapes.js';
import { evaluate, defaultRoundabout, shownTurns, turnShape } from '../../public/js/engine/index.js';
import { surfaceMeasures, sampler } from '../../public/js/engine/tin.js';
import { shapeOf, validateObject } from '../../public/js/engine/objects.js';
import { createCamera3 } from '../../public/js/draw3d/camera3.js';
import { pick3 } from '../../public/js/draw3d/pick3.js';
import { layerView, OFF_AT_FIRST, TRUCK_LAYERS } from '../../public/js/draw/layer-view.js';
import { MATERIALS } from '../../public/js/draw/colors.js';

const round = defaultRoundabout(), C = round.center;
const points = [];
for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) points.push({ x: C.x + 45 * i, y: C.y + 45 * j, z: Math.round((312 + 0.9 * i - 0.4 * j + 2 * Math.sin(i / 2)) * 100) / 100 });
const ground = validateObject({ id: 'S1', kind: 'surface', name: 'Ground', points }).value;
const project = { id: 'p1', name: 'Test', epsg: 2226, rules: {}, options: [{ id: 'A', name: 'Option A', round }], objects: [ground] };
const R = evaluate(round, {}, { objects: [ground], trucks: true, grading: true }), D = R.grading;
const layers = layerView(project, OFF_AT_FIRST), withTrucks = layerView(project, OFF_AT_FIRST.filter((n) => !TRUCK_LAYERS.includes(n)));
const graded = { D, stale: false, of: R };
const meshOf = (items) => items.filter((o) => o.shape.mesh);

test('the finished surface in parts: every triangle once, each part in the color of what it is made of', () => {
  const items = meshOf(roundItems(D, { layers }));
  assert.ok(items.length >= 7 && items.every((o) => o.id === 'round' && Object.values(MATERIALS).includes(o.tint)));
  assert.equal(items.reduce((n, o) => n + o.shape.mesh.tris.length, 0), D.mesh.tris.length);
  assert.ok(Math.abs(items.reduce((a, o) => a + surfaceMeasures(o.shape.mesh).planArea, 0) - D.area) < 0.5);
  assert.equal(roundItems(D, { layers }), roundItems(D, { layers }), 'made once');
  assert.ok(roundItems(D, { layers, contoursOn: false }).every((o) => !o.shape.contours.length));
});

test('the plan\'s lines lie on the roadway: a curb line at the edge of pavement, never up the curb', () => {
  const level = roadLevel(D), gutters = D.lines.filter((l) => l.what === 'gutter' || l.what === 'splitter');
  let n = 0;
  for (const d of roundDrapes(R, layers).filter((q) => q.tag === 'curb' || q.tag === 'splitter')) for (const p of d.pts) {
    let best = Infinity, z = null;
    for (const l of gutters) l.pts.forEach((a, i) => {
      const b = l.pts[(i + 1) % l.pts.length];
      if (!l.closed && i === l.pts.length - 1) return;
      const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))), q = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
      if (q < best) { best = q; z = a.z + (b.z - a.z) * t; }
    });
    if (best > 0.3) continue;     // the crosswalk passes through the island there, or the line runs on past the surface
    n++;
    assert.ok(Math.abs(level(p.x, p.y) - z) < 0.04, `${level(p.x, p.y)} where the edge of pavement is at ${z}`);
  }
  assert.ok(n > 300, `${n} places looked at`);
  assert.equal(level(C.x + 5000, C.y), null);
});

test('the scene: the ground is cut away under it, so a click finds the roundabout there and the ground beside it', () => {
  const shapes = createShapeCache(), feeder = createScene3Feeder(shapes), scene = feeder.build({ project, result: R, grading: graded, layers });
  const cam = createCamera3({ w: 1000, h: 700 });
  cam.view('top', { x0: C.x - 200, y0: C.y - 200, x1: C.x + 200, y1: C.y + 200, z0: 300, z1: 330 });
  const at = (dx, dy, z) => { const s = cam.project({ x: C.x + dx, y: C.y + dy, z }); return pick3(scene, cam, s.x, s.y); };
  assert.equal(at(3, 4, 312).id, 'round');
  assert.equal(at(150, 150, 315).id, 'S1');
  const under = scene.pick.meshes.find((m) => m.id === 'S1'), o = scene.origin, mesh = { pts: [], tris: Array.from(under.idx) };
  for (let i = 0; i < under.pos.length; i += 3) mesh.pts.push({ x: o.x + under.pos[i], y: o.y + under.pos[i + 1], z: o.z + under.pos[i + 2] });
  assert.equal(sampler(mesh)(C.x, C.y), null, 'no ground over the roundabout');
  // A line with no elevation of its own lies on the finished surface where that is the ground now.
  assert.ok(Math.abs(scene.levelAt(C.x + 50, C.y + 3) - roadLevel(D)(C.x + 50, C.y + 3)) < 1e-9);
  assert.ok(Math.abs(scene.levelAt(C.x + 300, C.y + 300) - sampler(shapeOf(ground).mesh)(C.x + 300, C.y + 300)) < 1e-9);
  // Selected, it is tinted.
  const lit = feeder.build({ project, result: R, grading: graded, layers, selection: ['round'] });
  assert.notDeepEqual([...lit.surf.col.slice(-40)], [...scene.surf.col.slice(-40)]);
});

test('while a new surface is worked out, the last one stands with its own lines, and nothing is built again', () => {
  const feeder = createScene3Feeder(createShapeCache()), a = feeder.build({ project, result: R, grading: graded, layers });
  const next = evaluate({ ...round, icd: 150 }, {}, { objects: [ground] });
  assert.equal(feeder.build({ project, result: next, grading: { D, stale: true, of: R }, layers }), a);
  assert.equal(feeder.stats.builds, 1);
  assert.notEqual(feeder.build({ project, result: next, grading: null, layers }), a);
});

test('with no ground and no elevation of its own it stands at the level of what is drawn, and with nothing drawn at 0', () => {
  const flat = evaluate(round, {}, { grading: true }), g = { D: flat.grading, stale: false, of: flat };
  const post = validateObject({ id: 'L1', kind: 'line', name: 'Pole', points: [{ x: C.x, y: C.y, z: 1480 }, { x: C.x + 9, y: C.y, z: 1492 }] }).value;
  const at = (objects) => { const s = createScene3Feeder(createShapeCache()).build({ project: { ...project, objects }, result: flat, grading: g, layers }); return [s.bounds.z0, s.bounds.z1]; };
  const [a, b] = at([post]), [c, d] = at([]);
  assert.ok(a > 1470 && b < 1496, `${a} to ${b}`);
  assert.ok(c > -12 && d < 6, `${c} to ${d}`);
});

test('the trucks stand on the road, and the one being driven moves without the rest being built again', () => {
  const turns = shownTurns(R), level = roadLevel(D), { items, drapes } = truckItems(turns, { level, layers: withTrucks });
  assert.ok(drapes.length >= turns.length * 6 && items.length >= 8);
  for (const t of turns) for (const o of truckBody(t, turnShape(t).tight, level)) {
    const zs = o.shape.mesh.pts.map((p) => p.z - level(p.x, p.y));
    assert.ok(Math.min(...zs) > -0.6 && Math.max(...zs) < 14.2, `${Math.min(...zs)} to ${Math.max(...zs)} ft above the road`);
  }
  assert.deepEqual(truckItems(turns, { level, layers: withTrucks }).items.length, items.length);
  const feeder = createScene3Feeder(createShapeCache()), say = { project, result: R, grading: graded, layers: withTrucks, turns };
  const s1 = feeder.build({ ...say, drive: { turn: turns[0], d: 20 } }), e1 = s1.extra, s2 = feeder.build({ ...say, drive: { turn: turns[0], d: 60 } });
  assert.equal(s1, s2);
  assert.equal(feeder.stats.builds, 1);
  assert.notEqual(e1, s2.extra);
  assert.ok(Math.hypot(e1.bounds.x0 - s2.extra.bounds.x0, e1.bounds.y0 - s2.extra.bounds.y0) > 15, 'it moved');
  assert.equal(feeder.build(say).extra, null);
});
