// The parts under the Import window and the attached drawings that need no page: which zone a file's numbers are in and what
// moves with the roundabout (app/import-place.js), what the small picture finds in a file (app/import-look.js), what is painted
// of an attached drawing (draw/paint-base.js), how crowded points are; and a big change: made whole or not at all, its
// objects shared with the drawing before it, called by one name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commandPage, make, near } from './command-page.mjs';
import { siteFiles, dxfText, entity } from '../site-files.mjs';
import { FAR_FT, apart, zonesAt, likelyZone, moveOps, staysPut } from '../../public/js/app/import-place.js';
import { lookOf, sheetLook, everyFew, centerLayer } from '../../public/js/app/import-look.js';
import { applyOps, op, partWords, stepWords, OPS_PER_CHANGE } from '../../public/js/app/ops.js';
import { copyDrawing, applyObjectOp, resolveObjectOp } from '../../public/js/app/object-ops.js';
import { readDxfFile } from '../../public/js/engine/import/dxf-file.js';
import { createSheetIndex } from '../../public/js/engine/import/sheet-index.js';
import { fromLatLon } from '../../public/js/engine/crs.js';
import { createCamera } from '../../public/js/draw/camera.js';
import { paintSheet } from '../../public/js/draw/paint-base.js';
import { usualGap } from '../../public/js/draw/object-paint.js';
import { resolveAndApply } from '../../src/worker/store/ops.js';
import { sampleProject } from '../../public/js/app/sample.js';

const X = 6638900, Y = 1987300, F = siteFiles(X, Y);

test('a file\'s numbers are a place in California in some zones only, and the county\'s own zone is offered first', () => {
  const ESCONDIDO = fromLatLon(2230, 33.1192, -117.0865), all = zonesAt(ESCONDIDO);
  assert.ok(all.length > 1, 'the zones share their false origin, so the numbers alone do not say');
  assert.ok(all.find((z) => z.epsg === 2230).own);
  assert.equal(likelyZone(ESCONDIDO, [2230]).epsg, 2230, 'what the file says');
  assert.equal(likelyZone(ESCONDIDO, []).own, true);
  assert.deepEqual(zonesAt({ x: 5000, y: 5000 }), [], 'local coordinates are on no grid');
  assert.equal(likelyZone({ x: 5000, y: 5000 }, [2230]), null);
  const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
  assert.deepEqual([apart({ x: 5, y: 5 }, box), apart({ x: 13, y: 14 }, box)], [0, 5]);
  assert.ok(FAR_FT >= 5000);
});

test('what is drawn goes with the roundabout, unless it is already nearer the new place', () => {
  const project = sampleProject(), from = project.options[0].round.center, to = { x: from.x + 40000, y: from.y };
  project.id = 'p';
  const beside = make.line('L1', [[from.x + 50, from.y], [from.x + 90, from.y]]), there = make.line('L2', [[to.x + 50, to.y], [to.x + 90, to.y]]);
  assert.deepEqual([staysPut([beside], from, to), staysPut([there], from, to)], [false, true]);
  project.objects = [beside];
  const grid = applyOps(project, moveOps({ op, project, option: project.options[0], to, epsg: null }).flat());
  assert.deepEqual([grid.options[0].round.center.x, grid.objects[0].points[0].x], [to.x, to.x + 50]);
  // With the zone known it is a site, which the server makes the same way; what lies at the new place stays there.
  for (const [o, x] of [[beside, null], [there, there.points[0].x]]) {
    const p = { ...project, objects: [o] }, ops = moveOps({ op, project: p, option: p.options[0], to, epsg: 2226 }).flat();
    assert.deepEqual([ops.length, ops[0].op], [1, 'set_site']);
    const here = applyOps(p, ops), server = resolveAndApply(structuredClone(p), ops).doc;
    assert.ok(near(here.options[0].round.center.x, to.x, 0.02), String(here.options[0].round.center.x));
    assert.ok(near(here.objects[0].points[0].x, x ?? to.x + 50, 0.02));
    assert.deepEqual(JSON.parse(JSON.stringify(server.objects)), JSON.parse(JSON.stringify(here.objects)));
    assert.deepEqual(server.options[0].round, here.options[0].round);
  }
});

test('the picture of a drawing: center lines by their layer, the crossing, and a title block miles away left out', () => {
  for (const n of ['V-ROAD-CNTR', 'C-ROAD-CNTR-E', 'CL', 'EX CL', 'Centerline', 'PROP_CENTERLINE', 'C-ALIGN']) assert.ok(centerLayer(n), n);
  for (const n of ['CLASS', 'V-ROAD-EDGE', 'INCLINE', 'CLOUD', 'C-TOPO']) assert.ok(!centerLayer(n), n);
  const sheet = readDxfFile(F.dxf).sheet, look = sheetLook(sheet);
  assert.deepEqual([look.roads.length, look.spot.crossing], [2, true]);
  assert.ok(near(look.spot.x, X, 0.01) && near(look.spot.y, Y, 0.01));
  const grid = Array.from({ length: 400 }, (_, i) => ({ x: (i % 20) * 10, y: Math.floor(i / 20) * 10 })), line = (pts) => ({ pts, closed: false });
  const L = lookOf([{ part: 'site', lines: [line(grid)] }, { part: 'title', lines: [line([{ x: 90000, y: 90000 }, { x: 90100, y: 90000 }])] }]);
  assert.ok(L.core.x1 <= 200 && L.core.y1 <= 200, JSON.stringify(L.core));
  assert.deepEqual([L.spot.crossing, L.spot.x > 80 && L.spot.x < 110], [false, true]);
  assert.equal(lookOf([]), null);
  const few = everyFew(Float64Array.from({ length: 30000 }, (_, i) => i), 1000);
  assert.ok(few.length <= 2000 && few[0] === 0 && few[1] === 1);
});

/** A canvas that keeps what is drawn on it: the strokes as lists of places, and the words. */
function recorder() {
  const out = { lines: [], words: [], colors: new Set() };
  let path = [];
  const ctx = new Proxy({ font: '' }, {
    get(t, k) {
      if (k === 'moveTo') return (x, y) => path.push([[x, y]]);
      if (k === 'lineTo') return (x, y) => path[path.length - 1].push([x, y]);
      if (k === 'arc') return (x, y, r) => path[path.length - 1].push(['arc', x, y, r]);
      if (k === 'beginPath') return () => { path = []; };
      if (k === 'stroke') return () => { out.colors.add(t.strokeStyle); out.lines.push(...path); path = []; };
      if (k === 'fillText') return (s) => out.words.push(s);
      return k in t ? t[k] : () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return { ctx, out };
}

test('an attached drawing is painted where it is in view, its layers in their colors, each point where it lies', () => {
  const sheet = readDxfFile(dxfText({
    layers: [['A', 1], ['B', 3], ['T', 7]],
    entities: [entity('LINE', 'A', 10, X, 20, Y, 11, X + 100, 21, Y), entity('LINE', 'B', 10, X, 20, Y + 40, 11, X + 100, 21, Y + 40), entity('LINE', 'A', 10, X + 9000, 20, Y, 11, X + 9100, 21, Y),
      entity('ARC', 'B', 10, X, 20, Y, 40, 30, 50, 0, 51, 90), entity('CIRCLE', 'A', 10, X + 20, 20, Y - 60, 40, 0.05), entity('TEXT', 'T', 10, X, 20, Y + 60, 40, 8, 1, 'EDGE OF PAVEMENT')],
  })).sheet, index = createSheetIndex(sheet), cam = createCamera({ cx: X, cy: Y, k: 2, w: 800, h: 600 });
  const paint = (opts = {}) => { const { ctx, out } = recorder(); paintSheet(ctx, cam, sheet, index, opts); return out; };
  const all = paint();
  assert.equal(all.lines.length, 3, 'the line 9,000 ft away and the circle smaller than a pixel are left out');
  assert.deepEqual(all.lines.find((l) => l.length === 2 && l[0][1] === 300 && typeof l[1][0] === 'number'), [[400, 300], [600, 300]]);
  const arc = all.lines.find((l) => l[1][0] === 'arc')[1];
  assert.ok(near(arc[1], 400, 1e-6) && near(arc[2], 300, 1e-6) && near(arc[3], 60, 1e-6), JSON.stringify(arc));
  assert.deepEqual(all.words, ['EDGE OF PAVEMENT']);
  assert.equal(all.colors.size, 2);
  const b = sheet.layers.findIndex((l) => l.name === 'B'), some = paint({ shown: (i) => i !== b });
  assert.deepEqual([some.lines.length, some.colors.size], [1, 1]);
});

test('how crowded points are is told by the middle of their gaps, however few or many', () => {
  const grid = Array.from({ length: 900 }, (_, i) => ({ x: (i % 30) * 25, y: Math.floor(i / 30) * 25 }));
  assert.equal(usualGap(grid), 25);
  assert.equal(usualGap([{ x: 0, y: 0 }]), Infinity);
  assert.equal(usualGap([]), Infinity);
  assert.equal(usualGap([{ x: 0, y: 0 }, { x: 30, y: 40 }]), 50);
  assert.equal(usualGap([...grid, { x: 50000, y: 0 }]), 25, 'one far away changes nothing');
  assert.equal(usualGap([{ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 1 }]), 0);
});

test('the parts of one big change are called by its one name, and what goes with it is counted', () => {
  assert.equal(partWords('Imported 900 points', 2, 3), 'Imported 900 points (part 3 of 3)');
  assert.equal(partWords('Imported 900 points', 0, 1), 'Imported 900 points');
  assert.equal(stepWords('Imported 900 points (part 3 of 3)', 3), 'Imported 900 points');
  assert.equal(stepWords('Imported 900 points (part 3 of 3)', 5), 'Imported 900 points, and 2 more with it');
  assert.equal(stepWords('Moved Line 1', 1), 'Moved Line 1');
  assert.equal(stepWords('Moved Line 1', 3), 'Moved Line 1, and 2 more with it');
});

test('a change of more than one part is made whole or not at all, and one Undo takes it back', async () => {
  const p = await commandPage(), c = p.app.round().center, was = JSON.stringify(p.store.get().project);
  const items = Array.from({ length: OPS_PER_CHANGE + 50 }, (_, i) => op.addObject({ kind: 'point', at: { x: c.x + i, y: c.y, z: null } }, { name: `P ${i}` }));
  const bad = p.app.changeAll([...items, op.setObject('L99', 'name', 'x')], 'Nothing of this');
  assert.equal(bad.ok, false);
  assert.equal(JSON.stringify(p.store.get().project), was, 'the first part was not made either');
  const r = p.app.changeAll(items, 'Added a row of points');
  assert.deepEqual([r.ok, r.summary, p.objects().length], [true, 'Added a row of points', OPS_PER_CHANGE + 50]);
  await p.type('U');
  assert.equal(JSON.stringify(p.store.get().project), was);
  assert.match(p.said(), /Added a row of points/);
  assert.equal(p.app.changeAll([], 'x').ok, true);
});

test('a changed drawing shares every object it did not touch, and the drawing before it stays as it was', () => {
  const project = { ...sampleProject(), objects: [make.line('L1', [[0, 0], [10, 0]]), make.line('L2', [[0, 5], [10, 5]])], layers: [] }, was = JSON.stringify(project);
  const next = applyOps(project, [op.moveObject('L1', 3, 0)]);
  assert.equal(JSON.stringify(project), was);
  assert.equal(next.objects[1], project.objects[1], 'the very same object');
  assert.deepEqual([next.objects[0].points[0].x, project.objects[0].points[0].x], [3, 0]);
  // Two changes to one copy: the second finds the first's own object, not the old drawing's.
  const doc = copyDrawing(project), state = { ids: new Set() };
  for (let i = 0; i < 2; i++) { const r = resolveObjectOp(doc, op.moveObject('L2', 1, 0), state); assert.ok(r.ok, r.error); r.ops.forEach((o) => applyObjectOp(doc, o)); }
  assert.deepEqual([doc.objects[1].points[0].x, project.objects[1].points[0].x], [2, 0]);
});
