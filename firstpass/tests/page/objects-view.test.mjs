// The plan view's objects, as pure parts (docs/design.md Phase 2): the shape cache (one object's change rebuilds that
// object only), what is drawn for each kind (triangle edges once each, border, minor and major contours, point labels),
// labels that never overlap, the drag preview of a surface meeting the kept contours exactly, grips thinned to the room
// on screen, picking (points, lines, a surface by its contours or inside its border) and selection windows, the scene a
// view draws from, the object drag (one set_object on release, Claude's change mid drag not moving the point), the
// selection kept across changes, the first view and zoom extents taking in every object, the Properties rows of each
// kind, and the watch for a project Claude made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createShapeCache, shapeKey } from '../../public/js/app/shapes.js';
import { meshList, pathList, pointList, contourLabels, pointLabels, starOf, starPreview, thinGrips, levelText, LABEL_CHAR_PX, LABEL_HALF_H } from '../../public/js/draw/object-paint.js';
import { pickData, objectNear, areaUnder, windowObjects, insideLoops } from '../../public/js/draw/object-hit.js';
import { createObjectScene, gripOf, gripKey, boxWithObjects } from '../../public/js/app/object-scene.js';
import { createObjectDrag, draftObject, gripWords } from '../../public/js/app/object-drag.js';
import { keepSelection, selectedObjects, objKey, objIdOf } from '../../public/js/app/selection.js';
import { objectRows, VARIES } from '../../public/js/ui/object-rows.js';
import { createNewerWatch } from '../../public/js/app/newer.js';
import { createCamera } from '../../public/js/draw/camera.js';
import { boxRegion } from '../../public/js/draw/region.js';
import { createStore, initialState } from '../../public/js/app/store.js';
import { op, applyOps } from '../../public/js/app/ops.js';
import { shapeOf, measuresOf } from '../../public/js/engine/objects.js';
import { sampleProject } from '../../public/js/app/sample.js';

const X0 = 6638000, Y0 = 1987000;   // state plane feet, as her drawings are
const point = (id, x, y, z = null, name = `Point ${id.slice(1)}`) => ({ id, kind: 'point', name, at: { x, y, z } });
const line = (id, pts, closed = false) => ({ id, kind: 'line', name: `Line ${id.slice(1)}`, points: pts.map(([x, y, z = null]) => ({ x, y, z })), closed });
function surface(id, n = 6, step = 20, f = (i, j) => 100 + i * 1.3 + j * 0.7) {
  const points = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) points.push({ x: X0 + i * step, y: Y0 + j * step, z: Math.round(f(i, j) * 1000) / 1000 });
  return { id, kind: 'surface', name: `Surface ${id.slice(1)}`, points, interval: 1 };
}

// ---------------------------------------------------------------- the shape cache

test('the shape cache: the same entries while nothing changes; one changed object is the only one built again', () => {
  const cache = createShapeCache();
  const objs = [point('P1', X0, Y0, 100), line('L1', [[X0, Y0], [X0 + 50, Y0 + 10]]), surface('S1')];
  const a = cache.entries(objs);
  assert.equal(a.length, 3);
  assert.equal(cache.stats.builds, 3);
  const v = cache.version;
  // A fresh copy of the same project (every change copies it): nothing is built, the same array comes back.
  const copy = JSON.parse(JSON.stringify(objs));
  assert.equal(cache.entries(copy), a);
  assert.equal(cache.stats.builds, 3);
  assert.equal(cache.version, v);
  // A rename keeps the shape; a moved point builds that object only.
  const renamed = copy.map((o) => (o.id === 'S1' ? { ...o, name: 'Ground' } : o));
  const b = cache.entries(renamed);
  assert.equal(cache.stats.builds, 3, 'a rename builds nothing');
  assert.equal(b[2].shape, a[2].shape);
  assert.equal(b[2].obj.name, 'Ground', 'the newest object rides along');
  const moved = renamed.map((o) => (o.id === 'L1' ? { ...o, points: [o.points[0], { x: X0 + 60, y: Y0 + 10, z: null }] } : o));
  const c = cache.entries(moved);
  assert.equal(cache.stats.builds, 4);
  assert.notEqual(c[1], b[1]);
  assert.equal(c[0], b[0]);
  assert.equal(c[2], b[2]);
  assert.ok(cache.version > v);
  // Measures are worked out once, from the kept shape.
  const m = cache.measures(c[2]);
  assert.equal(m, cache.measures(c[2]));
  assert.deepEqual(m, measuresOf(moved[2], shapeOf(moved[2])));
  // An object that goes is forgotten: back again (as Claude's undo brings it, a fresh copy), it is built again.
  cache.entries(moved.slice(0, 1));
  cache.entries(JSON.parse(JSON.stringify(moved)));
  assert.equal(cache.stats.builds, 6, 'the line and the surface were built again after they had gone');
  assert.match(shapeKey(objs[0]), /^point\|/);
});

// ---------------------------------------------------------------- what is drawn

test('a surface is drawn as each triangle edge once, its border, and minor and major contours in feet from its middle', () => {
  const s = surface('S1');
  const shape = shapeOf(s);
  const L = meshList(shape);
  const tris = shape.mesh.tris.length / 3;
  // Every edge two triangles share is drawn once; an edge on the border may be left to the border line.
  const uses = new Map();
  for (let t = 0; t < shape.mesh.tris.length; t += 3) for (let e = 0; e < 3; e++) { const a = shape.mesh.tris[t + e], b = shape.mesh.tris[t + (e + 1) % 3]; const k = a < b ? `${a},${b}` : `${b},${a}`; uses.set(k, (uses.get(k) || 0) + 1); }
  const P = shape.mesh.pts, drawn = new Map();
  for (let i = 0; i < L.edges.length; i += 4) {
    const a = P.findIndex((p) => p.x - L.origin.x === L.edges[i] && p.y - L.origin.y === L.edges[i + 1]);
    const b = P.findIndex((p) => p.x - L.origin.x === L.edges[i + 2] && p.y - L.origin.y === L.edges[i + 3]);
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    drawn.set(k, (drawn.get(k) || 0) + 1);
  }
  for (const [k, n] of uses) if (n === 2) assert.equal(drawn.get(k), 1, `edge ${k} drawn once`);
  assert.ok([...drawn.values()].every((n) => n === 1));
  assert.ok(tris > 0 && L.border.length === 1);
  assert.deepEqual(L.origin, { x: X0 + 50, y: Y0 + 50 });
  assert.ok(Math.max(...Array.from(L.edges).map(Math.abs)) <= 51, 'kept as small numbers from the middle');
  assert.equal(L.minor.length + L.major.length, shape.contours.length);
  assert.ok(L.major.length >= 1 && L.majors.every((c) => c.z % 5 === 0), 'every fifth level is major');
  assert.equal(L.every, 1);
  assert.equal(L.majorEvery, 5);
  assert.ok(Math.abs(L.meanEdge - 22) < 6);
  assert.equal(pathList(shape), null, 'a surface has no plain lines');
});

test('lines and closed shapes keep their points; a point is written with its number, elevation and description', () => {
  const l = pathList(shapeOf(line('L1', [[X0, Y0], [X0 + 100, Y0 + 40], [X0 + 30, Y0 + 90]], true)));
  assert.equal(l.paths.length, 1);
  assert.equal(l.paths[0].closed, true);
  assert.equal(l.paths[0].tag, 'shape');
  assert.deepEqual(Array.from(l.paths[0].pts), [-50, -45, 50, -5, -20, 45]);
  assert.deepEqual(pointList(shapeOf(point('P1', X0, Y0, 104.25))), [{ x: X0, y: Y0, z: 104.25, lines: ['1', '104.25'] }]);
  assert.deepEqual(pointList(shapeOf({ ...point('P2', X0, Y0, null), description: 'EP' }))[0].lines, ['2', 'EP'], 'no elevation: its number and description');
  assert.equal(levelText(102.5), '102.5');
  assert.equal(levelText(105), '105');
  assert.equal(levelText(null), '');
});

test('contour labels run along their line, never upside down, never over another label or off the screen', () => {
  const s = surface('S1', 12, 25, (i) => 100 + i * 2.5);
  const shape = shapeOf(s);
  const L = meshList(shape);
  const cam = createCamera({ cx: X0 + 137, cy: Y0 + 137, k: 2.6, w: 900, h: 800 });
  const taken = [];
  const labels = contourLabels(L.majors, cam, taken, { spacing: 160 });
  assert.ok(labels.length >= 4, `${labels.length} labels`);
  for (const l of labels) {
    assert.ok(l.angle >= -Math.PI / 2 && l.angle <= Math.PI / 2, 'never upside down');
    assert.ok(l.x > 0 && l.x < cam.w && l.y > 0 && l.y < cam.h);
    assert.match(l.text, /^(105|110|115|120|125)$/);
  }
  for (let i = 0; i < taken.length; i++) {
    for (let j = i + 1; j < taken.length; j++) {
      const a = taken[i], b = taken[j];
      assert.ok(!(a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]), 'no two labels overlap');
    }
  }
  // Point labels keep clear of those and of each other: two points on top of each other get one label.
  const pts = [{ x: X0 + 10, y: Y0 + 10, lines: ['1', '101'] }, { x: X0 + 10.5, y: Y0 + 10, lines: ['2', '102'] }];
  assert.equal(pointLabels(pts, cam, []).length, 1);
});

test('a contour label turned along its line stays wholly on the screen, at any angle, near any edge', () => {
  // The skeptic's case (2 Dec 2026): a north-south major contour crossing the top edge put a "105" turned 90 degrees at
  // y 8, its ends reaching y -4.3. Every label's turned box (its width along the line, LABEL_HALF_H across) must fit.
  const cam = createCamera({ cx: X0, cy: Y0, k: 1, w: 800, h: 600 });
  const inside = (l) => {
    const w = l.text.length * LABEL_CHAR_PX + 6, c = Math.abs(Math.cos(l.angle)), s = Math.abs(Math.sin(l.angle));
    const hx = c * w / 2 + s * LABEL_HALF_H, hy = s * w / 2 + c * LABEL_HALF_H;
    return l.x - hx >= -1e-9 && l.x + hx <= cam.w + 1e-9 && l.y - hy >= -1e-9 && l.y + hy <= cam.h + 1e-9;
  };
  let seen = 0;
  for (let off = 0; off < 300; off++) {
    // Lines at 90, 60, 30 and 0 degrees through every edge of the view, slid along so a label lands at each place.
    for (const [ux, uy] of [[0, 1], [0.5, 0.866], [0.866, 0.5], [1, 0]]) {
      for (const [px, py] of [[X0, Y0 + 300], [X0, Y0 - 300], [X0 - 400, Y0], [X0 + 400, Y0], [X0 - 400, Y0 + 300]]) {
        const a = { x: px - ux * (450 - off / 10), y: py - uy * (450 - off / 10) }, b = { x: px + ux * 600, y: py + uy * 600 };
        for (const l of contourLabels([{ z: 105.5, pts: [a, b] }], cam, [], { spacing: 300 })) {
          seen++;
          assert.ok(inside(l), `the label at ${l.x.toFixed(1)}, ${l.y.toFixed(1)} turned ${(l.angle * 180 / Math.PI).toFixed(0)} degrees is wholly on the screen`);
        }
      }
    }
  }
  assert.ok(seen > 1000, `${seen} labels looked at`);
  // A long vertical line still gets its labels, kept clear of the top and bottom by half the label's width.
  const tall = contourLabels([{ z: 105, pts: [{ x: X0, y: Y0 + 400 }, { x: X0, y: Y0 - 400 }] }], cam, [], { spacing: 150 });
  assert.ok(tall.length >= 3);
  assert.ok(tall.every((l) => l.y >= (3 * LABEL_CHAR_PX + 6) / 2 && l.y <= cam.h - (3 * LABEL_CHAR_PX + 6) / 2));
});

test('the drag preview of a surface works out only the triangles round the point, and its contours meet the kept ones', () => {
  const s = surface('S1', 8, 20, (i, j) => 100 + i * 1.7 + Math.sin(j) * 2);
  const shape = shapeOf(s);
  const v = 27;
  const star = starOf(shape.mesh, v);
  assert.ok(star.length >= 4 && star.length <= 8);
  for (const t of star) assert.ok([0, 1, 2].some((k) => shape.mesh.tris[t + k] === v));
  const at = { x: s.points[v].x + 6, y: s.points[v].y - 4, z: s.points[v].z + 3 };
  const pv = starPreview(shape.mesh, star, v, at, 1, 5);
  assert.equal(pv.clip.length, star.length * 6, 'the old triangles are left out of the kept drawing');
  // Every contour end on the star's outside edges lies on a kept contour: the drawing has no break at the seam.
  const kept = shape.contours.flatMap((c) => c.pts);
  const outer = [];
  for (const t of star) {
    const ids = [0, 1, 2].map((k) => shape.mesh.tris[t + k]);
    for (let e = 0; e < 3; e++) { const a = ids[e], b = ids[(e + 1) % 3]; if (a !== v && b !== v) outer.push([shape.mesh.pts[a], shape.mesh.pts[b]]); }
  }
  let seams = 0;
  for (const segs of [pv.minor, pv.major]) {
    for (let i = 0; i < segs.length; i += 2) {
      const q = { x: segs[i], y: segs[i + 1] };
      const onOuter = outer.some(([a, b]) => Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) < 1e-6 * Math.hypot(b.x - a.x, b.y - a.y) * 50);
      if (!onOuter) continue;
      seams++;
      assert.ok(kept.some((k) => Math.hypot(k.x - q.x, k.y - q.y) < 1e-6), `contour end ${q.x},${q.y} meets a kept contour`);
    }
  }
  assert.ok(seams >= 2, `${seams} contour ends on the seam`);
  // The moved point's edges go to where the hand is.
  const ends = [];
  for (let i = 0; i < pv.edges.length; i += 2) ends.push(`${pv.edges[i]},${pv.edges[i + 1]}`);
  assert.ok(ends.includes(`${at.x},${at.y}`));
});

test('grips show only where there is room for them; the dragged grip always shows; off-screen grips do not count', () => {
  const cam = createCamera({ cx: 0, cy: 0, k: 1, w: 400, h: 300 });
  const grips = [];
  for (let i = 0; i < 40; i++) grips.push({ key: `g${i}`, x: -100 + i * 5, y: 0 });   // 5 px apart
  grips.push({ key: 'far', x: 5000, y: 0 });
  const t = thinGrips(grips, cam, 20);
  assert.equal(t.shown.length, 10, 'one in four, 20 px apart');
  assert.equal(t.hidden, 30);
  assert.ok(t.shown.every((g) => typeof g.sx === 'number'));
  const hot = thinGrips(grips, cam, 20, new Set(['g7']));
  assert.ok(hot.shown.some((g) => g.key === 'g7'));
  // Zoomed in four times, every grip has room.
  cam.zoomAt(200, 150, 4);
  const near = thinGrips(grips.slice(10, 20), cam, 20);
  assert.equal(near.hidden, 0);
});

// ---------------------------------------------------------------- picking

test('picking: a point beats a line just as near; a surface is picked near its contours or border, or by its area', () => {
  const objs = [point('P1', X0 + 10, Y0 + 10, 101), line('L1', [[X0, Y0 + 10.5], [X0 + 100, Y0 + 10.5]]), surface('S1', 6, 20, (i) => 100 + i * 2)];
  const items = objs.map((o) => ({ id: o.id, pick: pickData(shapeOf(o)) }));
  assert.equal(objectNear(items, X0 + 10, Y0 + 10.3, 2).id, 'P1', 'the point wins a near tie');
  assert.equal(objectNear(items, X0 + 65, Y0 + 11, 2).id, 'L1');
  assert.equal(objectNear(items, X0 + 300, Y0 + 300, 2), null);
  // Contours of S1 run north and south (the level rises to the east), at whole feet: x = X0 + 10 * (L - 100) / 2.
  const c = objectNear(items, X0 + 50.3, Y0 + 70, 1);
  assert.equal(c && c.id, 'S1', 'near a contour');
  assert.equal(areaUnder(items, X0 + 53, Y0 + 77), 'S1');
  assert.equal(areaUnder(items, X0 - 20, Y0 + 77), null);
  assert.ok(insideLoops(items[2].pick.loops, X0 + 1, Y0 + 1));
});

test('a window takes what lies wholly inside it; a crossing window takes what it touches, a surface by its contours or border', () => {
  const objs = [point('P1', X0 + 10, Y0 + 10), line('L1', [[X0, Y0 + 200], [X0 + 100, Y0 + 200]]), surface('S1', 6, 20)];
  const items = objs.map((o) => ({ id: o.id, pick: pickData(shapeOf(o)) }));
  const box = (x0, y0, x1, y1) => boxRegion({ x0: X0 + x0, y0: Y0 + y0, x1: X0 + x1, y1: Y0 + y1 });
  assert.deepEqual(windowObjects(items, box(-5, -5, 20, 20), false), ['P1']);
  assert.deepEqual(windowObjects(items, box(-5, -5, 120, 120), false), ['P1', 'S1']);
  assert.deepEqual(windowObjects(items, box(50, 190, 60, 210), false), []);
  assert.deepEqual(windowObjects(items, box(50, 190, 60, 210), true), ['L1']);
  assert.deepEqual(windowObjects(items, box(41.5, 41.5, 41.6, 41.6), true), [], 'a small crossing between two contours');
  assert.deepEqual(windowObjects(items, box(95, 41, 105, 42), true), ['S1'], 'one over its border');
});

// ---------------------------------------------------------------- the scene, the drag, the selection

function fakeApp(project) {
  const store = createStore({ ...initialState(), project, optionId: project.options[0].id });
  const sent = [];
  const app = {
    store, op,
    change(ops) {
      const before = store.get().project;
      const after = applyOps(before, ops);
      sent.push(ops);
      store.set({ project: after }, 'change');
      return { ok: true, summary: 'changed' };
    },
  };
  return { app, store, sent };
}
const projectWith = (objects) => ({ ...sampleProject(), id: 'p_1', seq: 0, objects });

test('the scene: the selected objects\' grips, a surface dragged from a cheap preview with nothing triangulated', () => {
  const shapes = createShapeCache();
  const scene = createObjectScene(shapes);
  const s = surface('S1', 10, 20);
  const { app, store } = fakeApp(projectWith([s, point('P1', X0 - 50, Y0, 99)]));
  const cam = createCamera({ cx: X0 + 90, cy: Y0 + 90, k: 2, w: 800, h: 600 });
  store.set({ selection: [objKey('S1')] });
  let sc = scene.build(store.get(), cam, 'obj:P1');
  assert.equal(sc.list.length, 2);
  assert.equal(sc.grips.length, 100, 'every point of the surface has a grip at this zoom');
  assert.equal(sc.gripsHidden, 0);
  assert.equal(sc.hover, 'P1');
  assert.deepEqual(gripOf(sc.grips[12].key), { id: 'S1', path: 'points.12' });
  assert.equal(gripKey('S1', 'points.12'), 'obj:S1:points.12');
  const builds = shapes.stats.builds;
  const drag = createObjectDrag(app);
  drag.start({ id: 'S1', path: 'points.45' });
  drag.move({ x: X0 + 107, y: Y0 + 83 });
  sc = scene.build(store.get(), cam, null);
  assert.equal(sc.dragId, 'S1');
  assert.ok(sc.drag.preview && sc.drag.entry, 'a surface is drawn from its preview');
  assert.equal(shapes.stats.builds, builds, 'nothing was triangulated while dragging');
  assert.deepEqual(sc.grips.find((g) => g.key === 'obj:S1:points.45') && { x: sc.grips.find((g) => g.key === 'obj:S1:points.45').x }, { x: X0 + 107 });
  // Zoomed far out, grips without room wait; the dragged one still shows.
  cam.zoomAt(400, 300, 0.05);
  sc = scene.build(store.get(), cam, null);
  assert.ok(sc.gripsHidden > 90);
  assert.ok(sc.grips.some((g) => g.key === 'obj:S1:points.45'));
  drag.cancel();
  // A line's drag is its whole (cheap) shape with the point moved.
  store.set({ selection: [objKey('P1')] });
  drag.start({ id: 'P1', path: 'at' });
  drag.move({ x: X0 - 40, y: Y0 + 5 });
  sc = scene.build(store.get(), cam, null);
  assert.deepEqual(sc.drag.shape.points[0], { x: X0 - 40, y: Y0 + 5, z: 99, label: '99', number: '1', description: '' });
});

test('dragging a point makes one set_object on release; Esc makes none; Claude\'s change meanwhile does not move it', () => {
  const s = surface('S1', 5, 20);
  const { app, store, sent } = fakeApp(projectWith([s]));
  const drag = createObjectDrag(app);
  assert.equal(drag.start({ id: 'S1', path: 'points.99' }), null, 'there is no point 100');
  const d = drag.start({ id: 'S1', path: 'points.7' });
  assert.equal(d.words, 'point 8 of Surface 1');
  assert.deepEqual(drag.fields().map((f) => f.label), ['Easting', 'Northing', 'Elevation']);
  drag.move({ x: X0 + 41.23456, y: Y0 + 22.1 });
  drag.move({ x: X0 + 45.0004, y: Y0 + 25 });
  assert.deepEqual(store.get().objectDraft.at, { x: X0 + 45, y: Y0 + 25, z: s.points[7].z }, 'to the thousandth; the elevation kept');
  // Claude raises point 1 while she holds point 8: her draft stays as it was.
  const claude = applyOps(store.get().project, [op.setObject('S1', 'points.0.z', 90)]);
  store.set({ project: claude }, 'remote');
  assert.deepEqual(store.get().objectDraft.at, { x: X0 + 45, y: Y0 + 25, z: s.points[7].z });
  assert.deepEqual(drag.shown().values.slice(0, 2), [String(X0 + 45), String(Y0 + 25)]);
  const r = drag.commit();
  assert.ok(r.ok);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], [{ op: 'set_object', object: 'S1', path: 'points.7', value: { x: X0 + 45, y: Y0 + 25, z: s.points[7].z } }]);
  const after = store.get().project.objects[0];
  assert.equal(after.points[0].z, 90, 'Claude\'s change is kept');
  assert.equal(store.get().objectDraft, null);
  drag.start({ id: 'S1', path: 'points.3' });
  drag.move({ x: X0 + 1, y: Y0 + 1, z: 120 });
  assert.equal(drag.cancel(), true);
  assert.equal(sent.length, 1, 'Esc changes nothing');
  drag.start({ id: 'S1', path: 'points.3' });
  assert.deepEqual(drag.commit(), { ok: true, nothing: true }, 'a grip let go where it was changes nothing');
  assert.equal(gripWords({ id: 'P1', kind: 'point', name: 'Spot', at: { x: 0, y: 0, z: null } }, 'at'), 'Spot');
  assert.deepEqual(draftObject(s, 'points.2', { x: 1, y: 2, z: 3 }).points[2], { x: 1, y: 2, z: 3 });
  assert.equal(draftObject(s, 'points.2', { x: 1, y: 2, z: 3 }).points[3], s.points[3], 'the other points are shared');
});

test('Claude changing the object she drags: her release never puts back his value or moves another point', () => {
  // The skeptic's four cases (2 Dec 2026), on a 5 by 5 surface with levels 100 + i + j; she holds point 13 (points.12).
  const s = surface('S1', 5, 50, (i, j) => 100 + i + j);
  const held = s.points[12];
  const claudeDoes = (ops) => {
    const { app, store, sent } = fakeApp(projectWith([s]));
    const drag = createObjectDrag(app);
    drag.start({ id: 'S1', path: 'points.12' });
    drag.move({ x: held.x + 7, y: held.y - 3 });
    const project = applyOps(store.get().project, ops);
    store.set({ project }, 'remote');
    return { app, store, sent, drag, project };
  };

  // 1. He raises the whole surface 2 ft: she keeps his level (106), her place; one set_object; the rest stays raised.
  let t = claudeDoes([{ op: 'move_object', object: 'S1', dx: 0, dy: 0, dz: 2 }]);
  let f = t.drag.follow(t.project);
  assert.equal(f.stopped, false);
  assert.equal(f.text, 'Point 13 of Surface 1 was given an elevation of 106 ft by another change while you held it. Your move keeps that elevation.');
  assert.equal(t.store.get().objectDraft.at.z, 106, 'the draft has his level');
  assert.equal(t.store.get().objectDraft.base, t.project.objects[0], 'drawn over his object');
  assert.deepEqual(t.drag.shown().values[2], '106');
  assert.ok(t.drag.commit().ok);
  assert.deepEqual(t.sent[0], [op.setObject('S1', 'points.12', { x: held.x + 7, y: held.y - 3, z: 106 })]);
  const after1 = t.store.get().project.objects[0];
  assert.equal(after1.points[12].z, 106, 'no dip: her point keeps the raised level');
  assert.equal(after1.points[11].z, s.points[11].z + 2);

  // The same without follow (the change arrived just before her release): commit holds it against the object too.
  t = claudeDoes([{ op: 'move_object', object: 'S1', dx: 0, dy: 0, dz: 2 }]);
  assert.ok(t.drag.commit().ok);
  assert.equal(t.sent[0][0].value.z, 106);

  // 2. He sets that point's level to 120: she keeps 120.
  t = claudeDoes([op.setObject('S1', 'points.12.z', 120)]);
  assert.ok(t.drag.commit().ok);
  assert.equal(t.store.get().project.objects[0].points[12].z, 120);
  assert.equal(t.store.get().project.objects[0].points[12].x, held.x + 7);

  // ... but when she was changing the elevation herself (the box's Elevation, or Alt in 3D), his and hers clash: stopped.
  {
    const { app, store, sent } = fakeApp(projectWith([s]));
    const drag = createObjectDrag(app);
    drag.start({ id: 'S1', path: 'points.12' });
    drag.move({ x: held.x, y: held.y, z: 110 });
    const project = applyOps(store.get().project, [op.setObject('S1', 'points.12.z', 120)]);
    store.set({ project }, 'remote');
    const r = drag.commit();
    assert.equal(r.ok, false);
    assert.equal(r.error, 'The elevation of point 13 of Surface 1 was changed by another change while you were changing it, so your change was not made. Take its grip again to change it from where it is now.');
    assert.equal(sent.length, 0);
    assert.equal(store.get().project.objects[0].points[12].z, 120, 'his level stands');
  }

  // 3. He takes out point 1 (a whole list): the numbers moved, so nothing of hers is sent; point 14 (now points.12) keeps its place.
  t = claudeDoes([op.putObject('S1', { points: s.points.slice(1) })]);
  f = t.drag.follow(t.project);
  assert.equal(f.stopped, true);
  assert.equal(f.text, 'While you held point 13 of Surface 1, points were added to it or taken out, so its points are numbered differently and your move was not made. Take the grip again to move it.');
  assert.equal(t.drag.active(), false);
  assert.equal(t.store.get().objectDraft, null);
  assert.deepEqual(t.drag.commit(), { ok: true, nothing: true });
  assert.equal(t.sent.length, 0);
  assert.deepEqual(t.store.get().project.objects[0].points[12], s.points[13]);

  // 4. He moves the surface 100 ft east: her point moved under her hand, so nothing of hers is sent.
  t = claudeDoes([{ op: 'move_object', object: 'S1', dx: 100, dy: 0, dz: 0 }]);
  const r4 = t.drag.commit();
  assert.equal(r4.ok, false);
  assert.equal(r4.error, 'Point 13 of Surface 1 was moved by another change while you held it, so your move was not made. Take its grip again to move it from where it is now.');
  assert.equal(t.sent.length, 0);
  assert.equal(t.store.get().project.objects[0].points[12].x, held.x + 100);

  // Removed: stopped with the line that says so.
  t = claudeDoes([op.removeObject('S1')]);
  assert.deepEqual(t.drag.follow(t.project), { stopped: true, text: 'Surface 1 was removed while you were moving its point, so nothing was moved.' });

  // Her own change saved (a new copy, equal values): the drag goes on, nothing said.
  {
    const { app, store } = fakeApp(projectWith([s]));
    const drag = createObjectDrag(app);
    drag.start({ id: 'S1', path: 'points.12' });
    drag.move({ x: held.x + 1, y: held.y + 1 });
    const copy = JSON.parse(JSON.stringify(store.get().project));
    assert.equal(drag.follow(copy), null);
    assert.equal(drag.active(), true);
    assert.equal(store.get().objectDraft.base, copy.objects[0]);
    // A point object's level given by him while she drags it in plan: kept, in its own words.
    const p = point('P9', X0, Y0, 99, 'Spot');
    const q = fakeApp(projectWith([p]));
    const pd = createObjectDrag(q.app);
    pd.start({ id: 'P9', path: 'at' });
    pd.move({ x: X0 + 5, y: Y0 });
    const pp = applyOps(q.store.get().project, [op.setObject('P9', 'at.z', null)]);
    q.store.set({ project: pp }, 'remote');
    assert.equal(pd.follow(pp).text, 'Spot had its elevation taken away by another change while you held it. Your move keeps it without one.');
    assert.ok(pd.commit().ok);
    assert.deepEqual(q.store.get().project.objects[0].at, { x: X0 + 5, y: Y0, z: null });
  }
});

test('the selection keeps objects that are still there, across options; selectedObjects reads them in her order', () => {
  const p = projectWith([point('P1', X0, Y0), point('P2', X0 + 1, Y0)]);
  const sel = ['round', 'leg:N', objKey('P2'), objKey('P9'), objKey('P1')];
  assert.deepEqual(keepSelection(sel, p, 'A'), ['round', 'leg:N', 'obj:P2', 'obj:P1']);
  assert.deepEqual(selectedObjects({ project: p, selection: sel }).map((o) => o.id), ['P2', 'P1']);
  assert.equal(objIdOf('obj:S12'), 'S12');
  assert.equal(objIdOf('leg:N'), null);
});

test('the first view and zoom extents take in every object, as far from the roundabout as it is', () => {
  const shapes = createShapeCache();
  const round = { x0: X0 - 100, y0: Y0 - 100, x1: X0 + 100, y1: Y0 + 100 };
  const far = [point('P1', X0 + 900, Y0 - 40, 100), line('L1', [[X0 - 300, Y0 + 20], [X0 - 250, Y0 + 450]])];
  assert.deepEqual(boxWithObjects(round, far, shapes), { x0: X0 - 300, y0: Y0 - 100, x1: X0 + 900, y1: Y0 + 450 });
  assert.deepEqual(boxWithObjects(round, [], shapes), round, 'no objects: the roundabout alone');
  assert.deepEqual(boxWithObjects(null, [point('P1', X0, Y0)], shapes), { x0: X0, y0: Y0, x1: X0, y1: Y0 }, 'no roundabout: the objects alone');
  assert.equal(boxWithObjects(null, [], shapes), null);
});

// ---------------------------------------------------------------- Properties

test('Properties rows: General, then the sheet of the object: a COGO point, a polyline with its vertex, a surface', () => {
  const sent = [];
  const change = (ops) => { sent.push(ops); return { ok: true }; };
  const P = point('P1', X0 + 1.234, Y0, 104.25, 'Spot');
  let spec = objectRows([P], { op, change, layers: ['0', 'FP-POINT', 'C-ROAD'], epsg: 2226 });
  const row = (key) => spec.rows.find((r) => r.key === key);
  const of = (cat) => spec.rows.filter((r) => r.cat === cat).map((r) => [r.label, r.get()]);
  assert.deepEqual(of('General'), [['Color', 'ByLayer'], ['Layer', 'FP-POINT'], ['Linetype', 'ByLayer'], ['Name', 'Spot'], ['Id', 'P1']]);
  assert.deepEqual(of('Information'), [['Point Number', '1'], ['Easting', `${X0 + 1}.2340`], ['Northing', `${Y0}.0000`], ['Point Elevation', '104.2500'], ['Raw Description', ''],
    ['Latitude', row('o-lat').get()], ['Longitude', row('o-lon').get()]]);
  assert.ok(Math.abs(Number(row('o-lat').get()) - 38.6) < 0.5 && Number(row('o-lon').get()) < -120);
  const z = row('o-information-point-elevation');
  assert.deepEqual(z.parse('none'), { ok: true, value: null });
  assert.deepEqual(z.parse('106.5 ft'), { ok: true, value: 106.5 });
  assert.match(z.parse('high').error, /^Point Elevation must be a number, or <none> for no elevation\.$/);
  assert.match(z.parse('30000').error, /between -1000 and 20000 ft/);
  z.set(106.5);
  row('o-name').set('Spot 2');
  row('o-layer').set('C-ROAD');
  row('o-layer').set('FP-POINT');
  assert.deepEqual(sent, [[op.setObject('P1', 'at.z', 106.5)], [op.setObject('P1', 'name', 'Spot 2')], [op.setObject('P1', 'layer', 'C-ROAD')], [op.setObject('P1', 'layer', null)]]);

  const L = line('L1', [[X0, Y0, 100], [X0 + 30, Y0, null], [X0 + 30, Y0 + 40, 102]], true);
  const at = (vertex) => { spec = objectRows([L], { op, change, vertex }); };
  at(2);
  const labels = spec.rows.map((r) => r.label);
  for (const l of ['Current Vertex', 'Vertex X', 'Vertex Y', 'Vertex Z', 'Closed', 'Area', 'Length']) assert.ok(labels.includes(l), `${l} in ${labels}`);
  const vz = spec.rows.find((r) => r.label === 'Vertex Z');
  assert.equal(vz.get(), '102.0000');
  sent.length = 0;
  vz.set(103);
  assert.deepEqual(sent, [[op.setObject('L1', 'points.2.z', 103)]]);
  at(1);
  assert.equal(spec.rows.find((r) => r.label === 'Vertex Z').get(), '<none>');
  const closed = spec.rows.find((r) => r.label === 'Closed');
  assert.equal(closed.get(), 'Yes');
  assert.deepEqual(closed.options.map((o) => o.label), ['Yes', 'No']);

  const S = surface('S1', 4), S2 = { ...surface('S2', 4), name: 'Other' };
  spec = objectRows([S], { op, change, shapeOf });
  assert.ok(spec.rows.length < 40, 'a surface gives its figures, not a row for each of its points');
  assert.ok(spec.rows.some((r) => /elevation/i.test(r.label) && /^\d/.test(r.get())));
  spec = objectRows([S, S2], { op, change, shapeOf });
  assert.equal(row('o-name').get(), VARIES);
  assert.equal(row('o-name').set, undefined, 'several objects are not given one name');
  assert.equal(row('o-count').get(), '2');
  const every = spec.rows.find((r) => /interval/i.test(r.label));
  sent.length = 0;
  every.set(0.5);
  assert.deepEqual(sent[0], [op.setObject('S1', 'interval', 0.5), op.setObject('S2', 'interval', 0.5)]);
  // A road's design speed: None for an existing one, and None (or nothing) typed takes it away.
  const road = (speed) => ({ id: 'AL1', kind: 'alignment', name: 'Elm Ave', points: [{ x: 0, y: 0, z: null }, { x: 900, y: 0, z: null }], start: 0, speed, labels: 6, profile: [] });
  spec = objectRows([road(0)], { op, change, shapeOf });
  const speed = () => spec.rows.find((r) => /design speed/i.test(r.label));
  assert.equal(speed().get(), 'None');
  assert.deepEqual(speed().parse('none'), { ok: true, value: 0 });
  assert.deepEqual(speed().parse('35'), { ok: true, value: 35 });
  spec = objectRows([road(35)], { op, change, shapeOf });
  assert.match(speed().get(), /^35/);

  spec = objectRows([P, S], { op, change });
  assert.deepEqual(spec.rows.map((r) => r.cat), ['General', 'General', 'General', 'General', 'General'], 'two kinds share the General rows only');
  assert.equal(row('o-layer').get(), VARIES);
});

// ---------------------------------------------------------------- a project Claude made

test('a project that appears after the page opened is offered once; the one on screen and ones opened here never are', async () => {
  let list = [{ id: 'p1', name: 'First' }];
  const offered = [];
  let cur = 'p1';
  const api = { hasKey: () => true, listProjects: async () => ({ ok: true, data: { projects: list } }) };
  const clock = { now: () => 0, setInterval: () => 1, clearInterval: () => {} };
  const w = createNewerWatch({ api, current: () => cur, onNew: (p) => offered.push(p.name), doc: null, win: null, clock });
  w.seen('p0');
  await w.check();
  assert.deepEqual(offered, [], 'the first answer is the list as it was');
  list = [{ id: 'p2', name: 'Elm and 5th' }, ...list];
  await w.check();
  assert.deepEqual(offered, ['Elm and 5th']);
  await w.check();
  assert.deepEqual(offered, ['Elm and 5th'], 'offered once');
  w.seen('p3');
  list = [{ id: 'p3', name: 'Made here' }, { id: 'p4', name: 'Opened' }, ...list];
  cur = 'p4';
  await w.check();
  assert.deepEqual(offered, ['Elm and 5th'], 'one made here or on screen is not offered');
  w.stop();
});
