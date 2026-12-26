// The commands that bring her files in (public/js/commands/import.js, fit-legs.js, surface.js) on the page's own drawing: a LandXML
// file, a point file and a DXF drawing as objects, one Undo for all of it, the roundabout moved to where the roads cross
// with its legs along them; a drawing attached under the design, copied from, traced by its layer and kept for next time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commandPage, make, memoryKeep, near } from './command-page.mjs';
import { siteFiles } from '../site-files.mjs';
import { createImport } from '../../public/js/app/import-session.js';

const X = 6638900, Y = 1987300, F = siteFiles(X, Y), P = { x: X, y: Y };
/** The Import window's answer for a file, as she would leave its choices: every part, the roundabout moved to the roads. */
const answers = (name, text, { move = true, how = 'insert', roads = true, choice = {}, epsg = 2230 } = {}) => async () => {
  const s = createImport(), r = s.read({ name, bytes: new TextEncoder().encode(text), near: P });
  assert.ok(r.ok, r.error);
  const all = { landxml: { surfaces: (r.surfaces || []).map((_, i) => i), ground: 0, alignments: (r.alignments || []).map((_, i) => i), points: true, lines: true }, points: { points: false, surface: true, surfaceName: 'Existing Ground', ground: true }, dxf: { how, layers: (r.layers || []).filter((l) => l.on && l.n).map((l) => l.name) } }[r.type];
  const t = s.take({ ...all, ...choice, near: P, reach: null });
  assert.ok(t.ok, t.error);
  return { name, type: r.type, how: r.type === 'dxf' ? how : 'insert', objects: t.objects, layers: t.layers, notes: t.notes, sheet: t.sheet || null, core: r.look.core, move: move ? { x: r.look.spot.x, y: r.look.spot.y, epsg } : null, roads: roads && r.look.roads.length ? r.look.roads : null };
};
const page = (name, text, more, opts = {}) => commandPage({ dialogs: { importFile: answers(name, text, more) }, ...opts });
const kinds = (p) => p.objects().reduce((n, o) => ({ ...n, [o.kind]: (n[o.kind] || 0) + 1 }), {});
const legs = (p) => p.app.round().legs.map((l) => [l.name, Math.round(l.bearing)]);

test('LANDXMLIN: the surface, the alignments and the points come in, the roundabout moves to the crossing, and one Undo takes it all back', async () => {
  const p = await page('site.xml', F.xml), was = JSON.stringify(p.store.get().project);
  await p.type('LANDXMLIN');
  assert.deepEqual(kinds(p), { surface: 1, alignment: 2, point: 4 });
  assert.equal(p.object('S1').use, 'ground');
  assert.deepEqual(p.object('P101').description, 'EP');
  const c = p.app.round().center;
  assert.ok(near(c.x, X, 0.02) && near(c.y, Y, 0.02), JSON.stringify(c));
  assert.equal(p.app.project().epsg, 2230);
  assert.deepEqual(legs(p), [['Oak Hill Dr north leg', 4], ['Lake Wohlford Rd east leg', 74], ['Oak Hill Dr south leg', 184], ['Lake Wohlford Rd west leg', 254]]);
  assert.ok(p.lines.some(([k, t]) => k === 'done' && t === 'Imported 1 surface, 2 alignments and 4 points from site.xml'), JSON.stringify(p.lines));
  assert.ok(p.calls.some(([n]) => n === 'zoomBox'), 'the view goes to it');
  await p.undo();
  assert.equal(JSON.stringify(p.store.get().project), was);
  await p.redo();
  assert.equal(p.objects().length, 7);
});

test('a file brought in twice gets new point numbers and names, and what the window is told to leave stays', async () => {
  const p = await page('site.xml', F.xml, { move: false, roads: false });
  await p.type('LANDXMLIN');
  const c = { ...p.app.round().center };
  await p.type('LANDXMLIN');
  assert.equal(p.objects().filter((o) => o.kind === 'point').length, 8);
  assert.equal(new Set(p.objects().map((o) => o.id)).size, 14);
  assert.match(p.lines.map(([, t]) => t).join('\n'), /4 of the points have numbers already used in this drawing, so they got new ones\./);
  assert.deepEqual(p.app.round().center, c, 'the roundabout stayed');
});

test('a surface brought in as the ground takes the place of the one there, and says so; one that is not leaves it', async () => {
  const p = await page('site.xml', F.xml, { move: false, roads: false });
  await p.type('LANDXMLIN');
  assert.ok(!p.lines.some(([, t]) => /is now the existing ground/.test(t)), 'the first one is simply the ground');
  await p.type('LANDXMLIN');
  const [a, b] = p.objects().filter((o) => o.kind === 'surface');
  assert.deepEqual([a.use ?? null, b.use], [null, 'ground']);
  assert.ok(p.lines.some(([k, t]) => k === 'note' && t === `${b.name} is now the existing ground. ${a.name} stays in the drawing but is not used: to go back, set Use as to Existing ground in its Properties.`), JSON.stringify(p.lines.slice(-5)));
  const q = await page('site.xml', F.xml, { move: false, roads: false, choice: { ground: null } });
  await q.type('CREATESURFACE', '');
  await q.type('LANDXMLIN');
  assert.ok(!q.lines.some(([, t]) => /is now the existing ground/.test(t)));
});

test('IMPORTPOINTS makes a surface, DXFIN the lines on their own layers with their colors, and Cancel nothing', async () => {
  const p = await page('shots.csv', F.csv, { roads: false });
  await p.type('IMPORTPOINTS');
  assert.deepEqual(kinds(p), { surface: 1 });
  assert.equal(p.object('S1').points.length, 289);
  const d = await page('base.dxf', F.dxf);
  await d.type('DXFIN');
  assert.deepEqual(kinds(d), { line: 11, text: 1 });
  assert.ok(d.objects().some((o) => o.layer === 'V-PROP-ROW' && o.closed));
  assert.deepEqual(d.app.project().layers.find((l) => l.name === 'V-ROAD-CNTR').color, 1);
  assert.equal(d.app.project().layers.some((l) => l.name === 'X-OFF'), false, 'a layer that is off was not chosen');
  assert.deepEqual(legs(d).map(([, b]) => b), [4, 74, 184, 254]);
  await d.undo();
  assert.deepEqual([d.objects().length, (d.app.project().layers || []).length], [0, 0]);
  const none = await commandPage({ dialogs: { importFile: async () => null } });
  await none.type('IMPORT');
  assert.equal(none.said('cancel'), '*Cancel*');
  assert.equal(none.objects().length, 0);
});

test('a file whose layers do not fit is refused whole, with nothing changed', async () => {
  const layers = Array.from({ length: 98 }, (_, i) => ({ name: `OWN-${i}`, color: 3, linetype: 'Continuous', use: null }));
  const p = await page('base.dxf', F.dxf, {}, { layers }), was = JSON.stringify(p.store.get().project);
  await p.type('DXFIN');
  assert.match(p.said('error'), /Not imported: that needs 5 new layers, and a project holds at most 100\. Choose fewer layers, or attach the drawing with XATTACH\./);
  assert.equal(JSON.stringify(p.store.get().project), was);
});

test('XATTACH keeps the drawing beside the project, not in it, and it is there again when the project is opened', async () => {
  const keep = memoryKeep(), p = await page('base.dxf', F.dxf, { how: 'attach' }, { keep });
  await p.type('XATTACH');
  assert.equal(p.objects().length, 0);
  const [b] = p.app.bases.list();
  const off = (q) => q.sheet.layers.filter((l) => l.n && q.off.has(l.name)).map((l) => l.name);
  assert.deepEqual([b.name, b.on, off(b)], ['base', true, ['X-OFF']]);
  assert.ok(near(p.app.round().center.x, X, 0.02), 'the roundabout went to it');
  assert.ok(p.lines.some(([k, t]) => k === 'done' && /^Attached base under the design\./.test(t)));
  assert.match(p.lines.map(([, t]) => t).join('\n'), /kept on this computer only: Claude does not see it/);
  p.app.bases.showLayer(b.id, 'V-TOPO-MINR', false);
  p.app.bases.show(b.id, false);
  const again = await commandPage({ keep });
  const [c] = again.app.bases.list();
  assert.deepEqual([c.name, c.on, off(c).sort(), c.index.n], ['base', false, ['V-TOPO-MINR', 'X-OFF'], b.index.n]);
  again.app.bases.detach(c.id);
  assert.deepEqual([(await commandPage({ keep })).app.bases.list().length, keep.rows.size], [0, 0]);
  // A browser that keeps nothing says so.
  const lost = await page('base.dxf', F.dxf, { how: 'attach' }, { keep: memoryKeep({ works: false }) });
  await lost.type('XATTACH');
  assert.match(lost.said('error'), /would not keep it, so it is here until the page closes/);
});

test('NCOPY copies the picked line of an attached drawing at the same place, on the current layer, or as right of way', async () => {
  const p = await page('base.dxf', F.dxf, { how: 'attach', move: false, roads: false }), B = p.app.bases;
  await p.type('NCOPY');
  assert.match(p.said('error'), /No drawing is attached/);
  await p.type('XATTACH', 'NCOPY');
  assert.match(p.asks(), /Select nested objects to copy or \[Rightofway\]/);
  const c = F.on(F.roads[0], 400, 12), key = B.pick(c.x, c.y, 4);
  assert.equal(B.at(key).layer, 'V-ROAD-EDGE');
  await p.on(key, c.x, c.y);
  assert.match(p.said('done'), /^Copied 1 line from base, layer V-ROAD-EDGE$/);
  await p.type('R');
  const e = F.corner(0), row = B.pick(e.x + 100, e.y, 4);
  await p.on(row, e.x + 100, e.y);
  await p.enter();
  const [edge, way] = p.objects();
  assert.deepEqual([edge.kind, edge.points.length, edge.layer], ['line', 2, undefined]);
  assert.deepEqual([way.use, way.closed, way.points.map((q) => [q.x, q.y])], ['right_of_way', true, [0, 1, 2, 3].map((i) => [F.corner(i).x, F.corner(i).y])]);
  await p.undo(); await p.undo();
  assert.equal(p.objects().length, 0, 'the attached drawing itself is untouched');
  assert.equal(B.list().length, 1);
});

test('FITLEGS on an attached drawing takes the center line and not a contour that crosses it nearer the click', async () => {
  const p = await page('base.dxf', F.dxf, { how: 'attach', roads: false }), B = p.app.bases;
  await p.type('XATTACH');
  // The sample's own roads, still.
  assert.deepEqual(legs(p).map(([, b]) => b), [1, 91, 181, 271]);
  await p.type('FITLEGS');
  const spec = p.runner.waiting(), c = F.on(F.roads[0], 299, 1.2);
  assert.deepEqual([B.at(B.pick(c.x, c.y, 4)).layer, B.at(B.pick(c.x, c.y, 4, spec.first)).layer], ['V-TOPO-MINR', 'V-ROAD-CNTR']);
  await p.on(B.pick(c.x, c.y, 4, spec.first), c.x, c.y);
  assert.equal(p.said('note'), 'Line on layer V-ROAD-CNTR of base.');
  const d = F.on(F.roads[1], -300);
  await p.on(B.pick(d.x, d.y, 4, spec.first), d.x, d.y);
  await p.on(B.pick(d.x, d.y, 4, spec.first), d.x, d.y);
  assert.equal(p.said('note'), 'That one is picked already.');
  await p.enter();
  assert.deepEqual(legs(p).map(([, b]) => b), [4, 74, 184, 254]);
  assert.match(p.said('done'), /^Pointed 4 legs along the roads$/);
  // Away from the layers of center lines, whatever is nearest answers.
  const e = F.on(F.roads[0], 400, 12);
  assert.equal(B.at(B.pick(e.x, e.y, 4, spec.first)).layer, 'V-ROAD-EDGE');
});

test('FITLEGS on alignments: Enter takes every one, the roundabout goes to where they meet, and a road that misses is refused', async () => {
  const road = (id, name, x0, y0, x1, y1) => ({ id, kind: 'alignment', name, points: [{ x: x0, y: y0 }, { x: x1, y: y1 }], start: 0, speed: 45, labels: true, profile: [] });
  const p = await commandPage({}), c = p.app.round().center, at = { x: c.x + 700, y: c.y + 300 };
  p.store.set({ project: { ...p.app.project(), objects: [road('AL1', 'Main St', at.x - 600, at.y - 80, at.x + 600, at.y + 80), road('AL2', 'Alignment 2', at.x, at.y - 600, at.x, at.y + 600)] } }, 'load');
  await p.type('FITLEGS');
  assert.match(p.asks(), /Select the center line of a road or \[Alignments\] <Alignments>/);
  await p.enter();
  assert.match(p.lines.map(([, t]) => t).join('\n'), /The roads meet 762 ft from the circle, so the roundabout moves there\./);
  const r = p.app.round();
  assert.ok(near(r.center.x, at.x, 0.02) && near(r.center.y, at.y, 0.02));
  assert.deepEqual(legs(p), [['North leg', 0], ['Main St east leg', 82], ['South leg', 180], ['Main St west leg', 262]]);
  await p.type('FITLEGS', '');
  assert.equal(p.said('note'), 'The legs already lie along these roads.');
  await p.undo();
  assert.deepEqual(p.app.round().center, c);
  const far = await commandPage({ objects: [make.line('L1', [[c.x + 900, c.y - 100], [c.x + 900, c.y + 100]])], selection: ['obj:L1'] });
  await far.type('FITLEGS');
  assert.match(far.said('error'), /None of these roads comes to the circle\. Move the roundabout onto one of them first\./);
});

test('ADDSURFACEBOUNDARIES: a closed line of the drawing or of an attached one holds the surface in; Remove lets it go', async () => {
  const p = await page('shots.csv', F.csv, { roads: false });
  await p.type('IMPORTPOINTS');
  const c = [[-200, -200], [200, -200], [200, 200], [-200, 200]].map(([x, y]) => [X + x, Y + y]);
  await p.type(`PLINE ${c.map(([x, y]) => `${x},${y}`).join(' ')} C`);
  p.store.set({ selection: ['obj:S1'] }, 'select');
  await p.type('ADDSURFACEBOUNDARIES');
  assert.match(p.asks(), /Select objects for the boundary of Existing Ground/);
  const open = p.objects().find((o) => o.kind === 'line');
  await p.on(`obj:${open.id}`, X - 200, Y);
  assert.equal(p.said('done'), 'Gave Existing Ground an outer boundary');
  assert.equal(p.object('S1').boundary.length, 4);
  p.app.ui.dialogs.importFile = answers('base.dxf', F.dxf, { how: 'attach', move: false, roads: false });
  await p.type('XATTACH');
  p.store.set({ selection: ['obj:S1'] }, 'select');
  await p.type('ADDSURFACEBOUNDARIES');
  assert.match(p.asks(), /\[Remove\]/);
  const line = F.on(F.roads[0], 400, 12), e = F.corner(1);
  await p.on(p.app.bases.pick(line.x, line.y, 4), line.x, line.y);
  assert.match(p.said('error'), /A boundary needs a closed line/);
  await p.on(p.app.bases.pick(e.x, e.y + 100, 4), e.x, e.y + 100);
  assert.equal(p.said('done'), 'Changed the outer boundary of Existing Ground');
  p.store.set({ selection: ['obj:S1'] }, 'select');
  await p.type('ADDSURFACEBOUNDARIES', 'R');
  assert.equal(p.said('done'), 'Took the outer boundary of Existing Ground away');
  assert.equal(p.object('S1').boundary ?? null, null);
});
