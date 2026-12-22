// The 3D view's scene on the page (public/js/app/view3-scene.js): the roundabout's lines draped on the highest surface
// under them and, off every surface, at the level of the nearest surface's edge (with no surface, at the drawing's lowest
// level, or 0 when nothing has a level), keyed so a click selects the roundabout or a leg; the display layers; the kinds'
// colors and point names; the scene built again only when something it shows changed (a camera move or a poll that
// changed nothing builds nothing); and a grip drag that builds the drawing once and only the moving piece each frame,
// a piece that meets the rest of the surface exactly (with the point back where it was, rest and piece together are the
// whole surface: every triangle once, every contour line's length), measured on a 5,000 point surface.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createScene3Feeder, roundDrapes, primPoints, splitSurface, shape3, groundOf, TAG3 } from '../../public/js/app/view3-scene.js';
import { createShapeCache } from '../../public/js/app/shapes.js';
import { evaluate } from '../../public/js/engine/index.js';
import { plainRound } from '../engine/helpers.mjs';
import { sample, boundary } from '../../public/js/engine/tin.js';
import { shapeOf } from '../../public/js/engine/objects.js';
import { createCamera3 } from '../../public/js/draw3d/camera3.js';
import { pick3 } from '../../public/js/draw3d/pick3.js';
import { indexOf } from '../../public/js/app/model-index.js';
import { layerView, OFF_AT_FIRST } from '../../public/js/draw/layer-view.js';

const round = plainRound();
const C = round.center;
const result = evaluate(round, {});
const display = { contours: true, mesh: true };
/** The layers on screen with these turned off too. */
const without = (...names) => layerView(null, [...OFF_AT_FIRST, ...names]);
const CURB_ONLY = ['FP-EDGE', 'FP-CENTERLINE', 'FP-ISLAND', 'FP-APRON', 'FP-SPLITTER', 'FP-INSCRIBED', 'FP-YIELD', 'FP-EXIT', 'FP-CROSSWALK'];

/** A surface n by n points, step ft apart, centered on (cx, cy), levels from f(x, y) in local feet. */
function surface(id, { n = 12, step = 40, cx = C.x, cy = C.y, f = (x) => 100 + 0.02 * x, name = `Surface ${id.slice(1)}` } = {}) {
  const points = [];
  const h = ((n - 1) * step) / 2;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * step - h, y = j * step - h;
    points.push({ x: cx + x, y: cy + y, z: Math.round(f(x, y) * 1000) / 1000 });
  }
  return { id, kind: 'surface', name, points, interval: 1 };
}
const project = (objects) => ({ id: 'p1', name: 'Test', epsg: 2226, rules: {}, options: [{ id: 'A', name: 'Option A', round }], ...(objects.length ? { objects } : {}) });
const segs = (L) => Array.from({ length: L.n }, (_, i) => L.seg.subarray(i * 6, i * 6 + 6));
const len = (s) => Math.hypot(s[3] - s[0], s[4] - s[1], s[5] - s[2]);
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} is not within ${tol} of ${b}`);

test('an arc becomes points on its circle, ends included, either way round and whole', () => {
  const c = { x: 10, y: 20 };
  const ccw = primPoints({ type: 'arc', a: { x: 20, y: 20 }, b: { x: 10, y: 30 }, c, r: 10, ccw: true });
  assert.deepEqual(ccw[0], { x: 20, y: 20 });
  assert.deepEqual(ccw[ccw.length - 1], { x: 10, y: 30 });
  for (const p of ccw) assert.ok(Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - 10) < 1e-9);
  assert.ok(ccw.every((p) => p.x >= 10 - 1e-9 && p.y >= 20 - 1e-9), 'the short way, counterclockwise');
  const cw = primPoints({ type: 'arc', a: { x: 20, y: 20 }, b: { x: 10, y: 30 }, c, r: 10, ccw: false });
  assert.ok(cw.some((p) => p.y < 15), 'clockwise goes the long way round');
  const whole = primPoints({ type: 'arc', a: { x: 20, y: 20 }, b: { x: 20, y: 20 }, c, r: 10, ccw: true });
  assert.ok(whole.length > 20 && whole.some((p) => p.x < 1));
  assert.deepEqual(primPoints({ type: 'line', a: { x: 1, y: 2 }, b: { x: 3, y: 4 } }), [{ x: 1, y: 2 }, { x: 3, y: 4 }]);
  assert.deepEqual(primPoints(null), []);
});

test('the roundabout drapes: each line keyed to the roundabout or its leg, joined into runs, the parts whose layer is on', () => {
  const all = roundDrapes(result, without(), ['leg:N']);
  assert.ok(all.length > 8);
  const keys = new Set(all.map((d) => d.id));
  assert.ok(keys.has('round'));
  for (const l of round.legs) assert.ok(keys.has(`leg:${l.id}`), l.id);
  assert.ok(all.filter((d) => d.selected).every((d) => d.id === 'leg:N') && all.some((d) => d.selected), 'the selected leg');
  const tags = new Set(all.map((d) => d.tag));
  for (const t of ['curb', 'splitter', 'island', 'edge', 'centerline']) assert.ok(tags.has(t), t);
  const curbsOnly = roundDrapes(result, without(...CURB_ONLY), []);
  assert.ok(curbsOnly.length && curbsOnly.every((d) => d.tag === 'curb'));
  assert.deepEqual(roundDrapes(result, without('FP-CURB', ...CURB_ONLY)), []);
  assert.deepEqual(roundDrapes(null, without()), [], 'a roundabout that cannot be built drapes nothing');
});

/** The level of the nearest point on any of the meshes' outer edges, worked out the slow way (every edge). */
function nearestEdgeLevel(meshes, x, y) {
  let best = Infinity, z = null;
  for (const m of meshes) for (const loop of boundary(m)) for (let i = 0; i < loop.length; i++) {
    const a = m.pts[loop[i]], b = m.pts[loop[(i + 1) % loop.length]];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)) : 0;
    const d = Math.hypot(a.x + dx * t - x, a.y + dy * t - y);
    if (d < best) { best = d; z = a.z + (b.z - a.z) * t; }
  }
  return z;
}

test('the curbs lie on the highest surface under them and, off every surface, at the level of the nearest surface edge', () => {
  // A surface under the north half of the roundabout, and a higher one under its north-east corner.
  const low = surface('S1', { n: 10, step: 30, cy: C.y + 140, f: (x, y) => 100 + 0.05 * y });
  const high = surface('S2', { n: 4, step: 30, cx: C.x + 45, cy: C.y + 45, f: () => 130 });
  const shapes = createShapeCache();
  const scene = createScene3Feeder(shapes).build({ project: project([low, high]), result, display });
  const o = scene.origin;
  const drapes = scene.pick.lines.filter((q) => q.id === 'round' || String(q.id).startsWith('leg:'));
  const P = { n: drapes.reduce((n, q) => n + q.seg.length / 6, 0), seg: Float32Array.from(drapes.flatMap((q) => [...q.seg])) };
  const lowMesh = shapeOf(low).mesh, highMesh = shapeOf(high).mesh;
  let onLow = 0, onHigh = 0, atZero = 0;
  for (const s of segs(P)) {
    const x = o.x + s[3], y = o.y + s[4], z = o.z + s[5];
    const zl = sample(lowMesh, x, y), zh = sample(highMesh, x, y);
    const want = zh !== null ? zh : zl !== null ? zl : nearestEdgeLevel([lowMesh, highMesh], x, y);
    assert.ok(Math.abs(z - want) < 0.01, `a curb point at ${z.toFixed(3)} ft where the ground is ${want}`);
    if (zh !== null) onHigh++; else if (zl !== null) onLow++; else atZero++;
  }
  assert.ok(onLow > 20 && onHigh > 5 && atZero > 20, `${onLow} on the lower surface, ${onHigh} on the higher, ${atZero} off both`);
  assert.ok(scene.bounds.z0 >= 100 - 0.05 * 135 - 1e-6, `nothing is drawn below the ground: lowest ${scene.bounds.z0}`);
  // With no surface at all, the roundabout lies flat at 0.
  const flat = createScene3Feeder(createShapeCache()).build({ project: project([]), result, display });
  assert.ok(segs(flat.lines.paths).every((s) => Math.abs(flat.origin.z + s[2]) < 1e-6 && Math.abs(flat.origin.z + s[5]) < 1e-6));
  const g = groundOf(shapes.entries([low, high]), shapes);
  assert.equal(g(C.x + 45, C.y + 45), 130);
  // Far off to the south west: the level of the lower surface's south west corner, the nearest edge point.
  near(g(C.x - 500, C.y - 500), nearestEdgeLevel([lowMesh, highMesh], C.x - 500, C.y - 500), 1e-9);
  near(g(C.x - 500, C.y - 500), lowMesh.pts.reduce((m, q) => Math.min(m, q.z), Infinity), 1e-9);
  // Due east of the lower surface: the level of its east edge level with her, so the line runs on flat from the edge.
  near(g(C.x + 400, C.y + 140), sample(lowMesh, C.x + 135, C.y + 140), 1e-6);
});

test('ground at a real site level: the roundabout stays on it past its edge, never falling to level 0 (the review\'s case)', () => {
  // A 300 by 300 ft ground at 1,480 to 1,495 ft over the circle; the legs run 250 ft past it, off the ground.
  const ground = surface('S1', { n: 16, step: 20, f: (x, y) => 1487.5 + 0.025 * x + 0.025 * y });
  const shapes = createShapeCache();
  const scene = createScene3Feeder(shapes).build({ project: project([ground]), result, display });
  assert.ok(scene.bounds.z0 >= 1480 && scene.bounds.z1 <= 1495.001, `levels drawn from ${scene.bounds.z0} to ${scene.bounds.z1} ft`);
  const o = scene.origin;
  const mesh = shapeOf(ground).mesh;
  let off = 0;
  for (const q of scene.pick.lines) for (const s of segs({ n: q.seg.length / 6, seg: q.seg })) {
    const x = o.x + s[3], y = o.y + s[4], z = o.z + s[5];
    assert.ok(z >= 1480 - 1e-3 && z <= 1495 + 1e-3, `a line point at ${z} ft`);
    if (sample(mesh, x, y) === null) { off++; near(z, nearestEdgeLevel([mesh], x, y), 0.01); }
  }
  assert.ok(off > 50, `${off} points of the legs past the ground's edge`);
  // The first view frames the ground, not a column from 0 up: as ui/view3.js places it, the roundabout's own box
  // (model-index.js firstView) with the scene's levels. Before, levels 0 to 1,495 ft gave the ground 96 by 35 px here.
  const cam = createCamera3({ w: 864, h: 375 });
  cam.view('corner', { ...indexOf(result).firstView, z0: scene.bounds.z0, z1: scene.bounds.z1 });
  assert.ok(cam.target.z > 1480 && cam.target.z < 1495, `the camera looks at ${cam.target.z} ft`);
  const corners = [mesh.pts[0], mesh.pts[15], mesh.pts[240], mesh.pts[255]].map((p) => cam.project(p));
  const w = Math.max(...corners.map((p) => p.x)) - Math.min(...corners.map((p) => p.x));
  const h = Math.max(...corners.map((p) => p.y)) - Math.min(...corners.map((p) => p.y));
  assert.ok(w > 180 && h > 100, `the ground is ${w.toFixed(0)} by ${h.toFixed(0)} px in an 864 by 375 px view`);
  // A point and a line with no level, off the ground, are drawn at the edge's level too, not at 0.
  const objs = [ground, { id: 'P1', kind: 'point', name: 'Tree', at: { x: C.x + 600, y: C.y, z: null } },
    { id: 'L1', kind: 'line', name: 'Fence', closed: false, points: [{ x: C.x + 600, y: C.y + 10, z: null }, { x: C.x + 700, y: C.y + 10, z: null }] }];
  const s2 = createScene3Feeder(createShapeCache()).build({ project: project(objs), result: null, display });
  assert.ok(s2.bounds.z0 >= 1480, `lowest drawn level ${s2.bounds.z0}`);
  near(s2.levelAt(C.x + 600, C.y), nearestEdgeLevel([mesh], C.x + 600, C.y), 1e-9);
});

test('with no surface, things with no level and the roundabout lie at the drawing\'s lowest level (0 when nothing has one)', () => {
  const objs = [{ id: 'P1', kind: 'point', name: 'Spot', at: { x: C.x + 50, y: C.y, z: 1482.25 } },
    { id: 'L1', kind: 'line', name: 'Curb', closed: false, points: [{ x: C.x, y: C.y + 80, z: 1490 }, { x: C.x + 60, y: C.y + 80, z: 1491 }] },
    { id: 'P2', kind: 'point', name: 'Tree', description: 'Tree', at: { x: C.x - 50, y: C.y, z: null } }];
  const scene = createScene3Feeder(createShapeCache()).build({ project: project(objs), result, display });
  assert.equal(scene.bounds.z0, 1482.25);
  const o = scene.origin;
  for (const q of scene.pick.lines.filter((l) => l.id === 'round' || String(l.id).startsWith('leg:'))) {
    for (const s of segs({ n: q.seg.length / 6, seg: q.seg })) near(o.z + s[5], 1482.25, 1e-6);
  }
  near(scene.levelAt(C.x - 50, C.y), 1482.25, 1e-9);
  assert.ok(scene.labels.some((l) => l.text === '2 Tree' && Math.abs(o.z + l.z - 1482.25) < 1e-6), 'the tree with no elevation sits at that level');
});

test('a click on a draped curb picks its leg or the roundabout, so the selection is the plan view\'s', () => {
  const scene = createScene3Feeder(createShapeCache()).build({ project: project([]), result, display, layers: without(...CURB_ONLY) });
  const cam = createCamera3({ w: 1000, h: 800 });
  cam.view('top', scene.bounds);
  const N = result.geometry.legs.find((l) => l.id === 'N');
  const curb = result.geometry.layers.curb.find((p) => p.type === 'line' && [p.a, p.b].some((q) => Math.hypot(q.x - N.far.x, q.y - N.far.y) < 400) && Math.abs(p.a.x - C.x) < 60);
  const mid = { x: (curb.a.x + curb.b.x) / 2, y: (curb.a.y + curb.b.y) / 2, z: 0 };
  const s = cam.project(mid);
  const hit = pick3(scene, cam, s.x, s.y);
  assert.equal(hit && hit.id, 'leg:N');
});

test('a point is named by its number, description and elevation; a text and a line keep their own marks', () => {
  const shapes = createShapeCache();
  const objs = [
    { id: 'P1', kind: 'point', name: 'Spot', at: { x: C.x, y: C.y, z: 104.25 }, description: 'EP' },
    { id: 'P2', kind: 'point', name: 'Tree', at: { x: C.x + 10, y: C.y, z: null } },
    { id: 'L1', kind: 'line', name: 'Edge', closed: true, points: [{ x: C.x, y: C.y, z: 1 }, { x: C.x + 9, y: C.y, z: 1 }, { x: C.x, y: C.y + 9, z: 1 }] },
  ];
  const es = shapes.entries(objs);
  assert.equal(shape3(es[0]).points[0].label, '1 EP');
  assert.equal(shape3(es[1]).points[0].label, '2');
  assert.equal(shape3(shapes.entries([surface('S9', { n: 3 })])[0]).paths[0].tag, TAG3.boundary);
  const scene = createScene3Feeder(shapes).build({ project: project(objs), result: null, display });
  assert.deepEqual(scene.labels.map((l) => l.text).sort(), ['1 EP 104.25', '2']);
});

test('built again only when something it shows changed: not for the same inputs, nor for a fresh copy of the same drawing', () => {
  const shapes = createShapeCache();
  const feeder = createScene3Feeder(shapes);
  const p = project([surface('S1'), { id: 'P1', kind: 'point', name: 'Spot', at: { x: C.x, y: C.y, z: 101 } }]);
  const a = feeder.build({ project: p, selection: [], result, display });
  assert.equal(feeder.build({ project: p, selection: [], result, display }), a, 'the same scene back');
  assert.equal(feeder.stats.builds, 1);
  // The poll brings a copy of the same drawing (every change copies the project): nothing to build.
  const copy = JSON.parse(JSON.stringify(p));
  assert.equal(feeder.build({ project: copy, selection: [], result, display }), a);
  assert.equal(feeder.stats.builds, 1);
  // Claude moves the point: built again, the surface's shape is kept.
  const builds = shapes.stats.builds;
  const moved = { ...copy, objects: copy.objects.map((o) => (o.id === 'P1' ? { ...o, at: { ...o.at, z: 103 } } : o)) };
  const b = feeder.build({ project: moved, selection: [], result, display });
  assert.notEqual(b, a);
  assert.equal(shapes.stats.builds, builds + 1, 'only the point was worked out again');
  // The selection, a display layer: built again.
  const c = feeder.build({ project: moved, selection: ['obj:S1'], result, display });
  assert.notEqual(c, b);
  assert.equal(c.grips.n, 144, 'the surface\'s grips');
  assert.ok(c.counts.sel > 0, 'and its outline');
  const d = feeder.build({ project: moved, selection: ['obj:S1'], result, display: { ...display, contours: false } });
  assert.equal(d.counts.contours + d.counts.majors, 0);
  assert.ok(c.counts.contours + c.counts.majors > 0);
});

test('a surface split round a point: rest and piece make the whole surface again, every triangle and contour once', () => {
  const s = surface('S1', { n: 9, step: 25, f: (x, y) => 100 + 0.03 * x + 3 * Math.exp(-(x * x + y * y) / 3000) });
  const shapes = createShapeCache();
  const e = shapes.entries([s])[0];
  const s3 = shape3(e);
  const total = s3.mesh.tris.length / 3;
  const length = (cs) => cs.reduce((n, c) => n + c.pts.slice(1).reduce((m, p, i) => m + Math.hypot(p.x - c.pts[i].x, p.y - c.pts[i].y), 0)
    + (c.closed && c.pts.length > 2 ? Math.hypot(c.pts[0].x - c.pts[c.pts.length - 1].x, c.pts[0].y - c.pts[c.pts.length - 1].y) : 0), 0);
  for (const v of [40, 0, 4, 80]) {   // the middle, a corner and two edge points
    const sp = splitSurface(s3, v, e.shape.interval);
    const piece = sp.piece(s.points[v]);
    assert.equal(sp.rest.mesh.tris.length / 3 + piece.mesh.tris.length / 3, total, `point ${v + 1}: every triangle once`);
    const whole = length(s3.contours), parts = length(sp.rest.contours) + length(piece.contours);
    assert.ok(Math.abs(whole - parts) < 1e-6 * Math.max(1, whole), `point ${v + 1}: contours ${whole} ft whole, ${parts} ft in two parts`);
    const border = length(s3.paths), borderParts = length(sp.rest.paths) + length(piece.paths);
    assert.ok(Math.abs(border - borderParts) < 1e-6, `point ${v + 1}: border ${border} ft whole, ${borderParts} ft in two parts`);
  }
  // Raised, the piece's contours ring the point at every level up to it.
  const sp = splitSurface(s3, 40, 1);
  const up = sp.piece({ ...s.points[40], z: s.points[40].z + 6.5 });
  const levels = new Set(up.contours.map((c) => c.z));
  for (let L = Math.ceil(s.points[40].z + 0.5); L <= s.points[40].z + 6; L++) assert.ok(levels.has(L), `level ${L}`);
  assert.ok(up.contours.some((c) => c.major) && up.contours.some((c) => !c.major));
});

test('a grip drag: the drawing is built once, the moving piece each frame, with the grip under her hand', () => {
  const shapes = createShapeCache();
  const feeder = createScene3Feeder(shapes);
  const s = surface('S1');
  const p = project([s, { id: 'L1', kind: 'line', name: 'Edge', closed: false, points: [{ x: C.x, y: C.y, z: null }, { x: C.x + 90, y: C.y + 20, z: null }] }]);
  const sel = ['obj:S1', 'obj:L1'];
  const base = feeder.build({ project: p, selection: sel, result, display });
  const builds = feeder.stats.builds;
  const obj = p.objects[0];
  const v = 66;
  for (let i = 1; i <= 5; i++) {
    const draft = { id: 'S1', path: `points.${v}`, at: { ...obj.points[v], z: obj.points[v].z + i }, base: obj };
    const scene = feeder.build({ project: p, selection: sel, draft, result, display });
    assert.notEqual(scene, base);
    assert.ok(scene.extra, 'the moving piece');
    assert.equal(scene.marks.hot, -1);
    const g = scene.extra.grips.list[scene.extra.marks.hot];
    assert.equal(g.path, `points.${v}`);
    assert.ok(Math.abs(g.z - (obj.points[v].z + i)) < 1e-9, 'the grip at the level under her hand');
    assert.equal(scene.grips.list.filter((q) => q.id === 'S1').length, 143, 'the moving grip is not left behind');
    assert.equal(scene.counts.tris + scene.extra.counts.tris, base.counts.tris);
  }
  assert.equal(feeder.stats.builds, builds + 1, 'the drawing was built once for the whole drag');
  assert.equal(feeder.stats.extras, 5);
  // A line is drawn whole as the moving piece, draped on the surface where it has no level.
  const ld = { id: 'L1', path: 'points.1', at: { x: C.x + 100, y: C.y + 30, z: null }, base: p.objects[1] };
  const ls = feeder.build({ project: p, selection: sel, draft: ld, result, display });
  assert.ok(ls.extra.counts.paths > 1);
  assert.ok(ls.pick.lines.every((q) => q.id !== 'L1'), 'not in the drawing while it moves');
  const end = ls.extra.grips.list[ls.extra.marks.hot];
  assert.equal(end.x, C.x + 100);
  // Released: the drawing as it now is.
  const after = feeder.build({ project: p, selection: sel, result, display });
  assert.equal(after.extra, null);
});

test('dragging a point of a 5,000 point surface: each frame builds only a few triangles', () => {
  const s = surface('S1', { n: 71, step: 6, f: (x, y) => 120 - 0.02 * x + 5 * Math.exp(-(x * x + y * y) / 3500) });
  assert.ok(s.points.length >= 5000);
  const shapes = createShapeCache();
  const feeder = createScene3Feeder(shapes);
  const p = project([s]);
  const t0 = performance.now();
  feeder.build({ project: p, selection: ['obj:S1'], result, display });
  const whole = performance.now() - t0;
  const v = 2500, obj = p.objects[0];
  const t1 = performance.now();
  feeder.build({ project: p, selection: ['obj:S1'], draft: { id: 'S1', path: `points.${v}`, at: obj.points[v], base: obj }, result, display });
  const start = performance.now() - t1;
  const times = [];
  for (let i = 1; i <= 60; i++) {
    const t = performance.now();
    feeder.build({ project: p, selection: ['obj:S1'], draft: { id: 'S1', path: `points.${v}`, at: { ...obj.points[v], x: obj.points[v].x + i * 0.1, z: obj.points[v].z + i * 0.2 }, base: obj }, result, display });
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const p50 = times[30], p90 = times[54];
  console.log(`5,000 point surface in 3D: whole scene ${whole.toFixed(1)} ms, drag start ${start.toFixed(1)} ms, each drag frame p50 ${p50.toFixed(2)} p90 ${p90.toFixed(2)} ms`);
  assert.ok(p90 < 4, `a drag frame's piece takes ${p90.toFixed(2)} ms`);
});
