// Where a pick lands and what a grip does (app/snaps.js, commands/grips.js, app/object-drag.js), and the small helpers of
// the panels: object snaps by kind and by nearness, crossings and feet on lines and arcs, Ortho, Polar and the snap
// spacing; a clicked grip's Stretch, Move, Rotate, Scale and Mirror; what a copy holds and what a paste takes; the
// shortcut menus' rows; the Layer Properties Manager's search and names; the ids that group one command's changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findSnap, aim, SNAP_MODES, SNAPS_AT_FIRST } from '../../public/js/app/snaps.js';
import { snapsOf, segmentsOf, boundsOf } from '../../public/js/engine/objects.js';
import { GRIPS_COMMAND } from '../../public/js/commands/grips.js';
import { clipOf, clipText, readClip, pastedLines } from '../../public/js/ui/clipboard.js';
import { tidy } from '../../public/js/ui/context-menu.js';
import { nextLayerName, layerMatches } from '../../public/js/ui/layer-manager.js';
import { newChangeId, newGroup, commandOf, stepOf, inGroup } from '../../public/js/app/api.js';
import { commandPage, make, near, tick } from './command-page.mjs';

const items = (...objs) => objs.map((o) => ({ key: `obj:${o.id}`, box: boundsOf(o), snaps: snapsOf(o), segs: segmentsOf(o) }));
const at = (list, x, y, modes, more = {}) => findSnap({ x, y, R: 1, modes, items: list, ...more });
const place = (s) => (s ? [Math.round(s.x * 1000) / 1000, Math.round(s.y * 1000) / 1000, s.kind] : null);

test('object snap: the end, middle, center, quadrant and node near the cursor, with their elevation; the nearest one wins', () => {
  const list = items(make.line('L1', [[0, 0, 100], [20, 0, 110]]), make.circle('C1', 50, 0, 10), make.point('P1', 20.5, 0.3, 99));
  assert.deepEqual(place(at(list, 0.4, 0.3, SNAPS_AT_FIRST)), [0, 0, 'end']);
  assert.equal(at(list, 0.4, 0.3, SNAPS_AT_FIRST).z, 100);
  const mid = at(list, 10.2, 0.1, SNAPS_AT_FIRST);
  assert.deepEqual([...place(mid), mid.z], [10, 0, 'mid', 105]);
  assert.deepEqual(place(at(list, 50.3, 9.6, SNAPS_AT_FIRST)), [50, 10, 'quadrant']);
  assert.deepEqual(place(at(list, 50.2, 0.2, SNAPS_AT_FIRST)), [50, 0, 'center'], 'the center, though nothing is drawn there');
  assert.deepEqual(place(at(list, 20.45, 0.3, SNAPS_AT_FIRST)), [20.5, 0.3, 'node'], 'nearer than the end of the line');
  assert.equal(at(list, 5, 3, SNAPS_AT_FIRST), null, 'nothing in reach');
  // Pointing anywhere at a line is enough: its nearer end or its middle, though out of reach themselves.
  assert.deepEqual(place(at(list, 4, 0.2, SNAPS_AT_FIRST)), [0, 0, 'end']);
  assert.deepEqual(place(at(list, 6, 0.2, SNAPS_AT_FIRST)), [10, 0, 'mid']);
  assert.deepEqual(place(at(list, 4, 0.2, ['mid'])), [10, 0, 'mid']);
  assert.deepEqual(place(at(list, 54, 9.2, ['quadrant'])), [50, 10, 'quadrant']);
  assert.equal(at(list, 0.4, 0.3, ['center']), null, 'a mode that is off');
  // An end off the screen is not taken.
  assert.equal(at(list, 4, 0.2, ['end'], { view: { minX: 2, minY: -5, maxX: 9, maxY: 5 } }), null);
});

test('object snap: a crossing of two lines, a foot from the last point, a tangent, the nearest place on a line', () => {
  const list = items(make.line('L1', [[0, 0], [20, 0]]), make.line('L2', [[5, -10], [5, 10]]), make.circle('C1', 50, 0, 10));
  assert.deepEqual(place(at(list, 5.4, 0.4, ['intersection'])), [5, 0, 'intersection']);
  assert.deepEqual(place(at(list, 12, 0.3, ['perpendicular'], { base: { x: 13, y: 40 } })), [13, 0, 'perpendicular'], 'though the foot itself is out of reach');
  assert.equal(at(list, 12, 0.3, ['perpendicular']), null, 'a foot needs a last point');
  const t = at(list, 46, 9.2, ['tangent'], { base: { x: 25, y: 10 } });
  assert.ok(t && t.kind === 'tangent' && near(Math.hypot(t.x - 50, t.y), 10, 1e-6), 'on the circle');
  assert.ok(near((t.x - 50) * (t.x - 25) + t.y * (t.y - 10), 0, 1e-6), 'square to the radius');
  assert.deepEqual(place(at(list, 12, 0.3, ['nearest'])), [12, 0, 'nearest']);
  assert.deepEqual(place(at(list, 0.3, 0.3, ['nearest', 'end'])), [0, 0, 'end'], 'a named point before the nearest place');
  assert.equal(new Set(SNAP_MODES.map((m) => m.word)).size, SNAP_MODES.length);
});

test('Ortho holds straight across or up, Polar near its angles, Snap to its spacing; an object snap beats them all', () => {
  const base = { x: 100, y: 100 };
  assert.deepEqual(aim({ w: { x: 140, y: 112 }, k: 5, base, toggles: { ortho: true } }), { p: { x: 140, y: 100 }, track: { angle: 0, d: 40, ortho: true } });
  assert.deepEqual(aim({ w: { x: 96, y: 60 }, k: 5, base, toggles: { ortho: true } }).p, { x: 100, y: 60 });
  const pol = aim({ w: { x: 140, y: 100.8 }, k: 5, base, toggles: { polar: true }, polarStep: 45 });
  assert.ok(near(pol.p.y, 100, 1e-9) && pol.track.angle === 0);
  const deg45 = aim({ w: { x: 140, y: 140.6 }, k: 5, base, toggles: { polar: true }, polarStep: 45 });
  assert.ok(near(deg45.p.x - 100, deg45.p.y - 100, 1e-9) && deg45.track.angle === 45);
  assert.equal(aim({ w: { x: 140, y: 125 }, k: 5, base, toggles: { polar: true }, polarStep: 45 }).track, null, 'between two angles the cursor is free');
  assert.deepEqual(aim({ w: { x: 143, y: 118 }, k: 5, toggles: { snap: true }, spacing: 10 }).p, { x: 140, y: 120 });
  assert.deepEqual(aim({ w: { x: 143, y: 118 }, k: 5, base, toggles: { snap: true, ortho: true }, spacing: 10, snap: { x: 141, y: 119, z: 7 } }), { p: { x: 141, y: 119, z: 7 }, track: null });
});

// ---------------------------------------------------------------- a clicked grip

const grip = async (p, id, path, x, y, z) => { p.app.runner.run(GRIPS_COMMAND, [], { id, path, at: { x, y, ...(z === undefined ? {} : { z }) } }); await tick(); };
const pts = (o) => o.points.map((q) => [Math.round(q.x * 1000) / 1000, Math.round(q.y * 1000) / 1000]);

test('a clicked grip stretches its point; Enter goes on to Move, Rotate, Scale and Mirror; their letters go straight there', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0, 5], [20, 0, 6]]), make.circle('C1', 50, 0, 10)], selection: ['obj:L1'] });
  await grip(p, 'L1', 'points.1', 20, 0, 6);
  assert.equal(p.asks(), 'Specify stretch point or [Base point/Copy/Undo/eXit]:');
  await p.at(30, 10);
  assert.deepEqual(pts(p.object('L1')), [[0, 0], [30, 10]]);
  assert.equal(p.object('L1').points[1].z, 6, 'its elevation stays');
  await p.undo();
  await grip(p, 'L1', 'points.1', 20, 0);
  await p.enter();
  assert.equal(p.asks(), 'Specify move point or [Base point/Copy/Undo/eXit]:');
  await p.at(25, 5);
  assert.deepEqual(pts(p.object('L1')), [[5, 5], [25, 5]]);
  await p.undo();
  await grip(p, 'L1', 'points.0', 0, 0);
  await p.type('RO');
  assert.equal(p.asks(), 'Specify rotation angle or [Base point/Copy/Undo/Reference/eXit]:');
  await p.type('90');
  assert.deepEqual(pts(p.object('L1')), [[0, 0], [0, 20]]);
  await p.undo();
  await grip(p, 'L1', 'points.0', 0, 0);
  await p.type('SC', '2');
  assert.deepEqual(pts(p.object('L1')), [[0, 0], [40, 0]]);
  await p.undo();
  await grip(p, 'L1', 'points.0', 0, 0);
  await p.type('MI');
  await p.at(0, 10);
  assert.deepEqual(pts(p.object('L1')), [[0, 0], [-20, 0]]);
  await p.undo();
  assert.deepEqual(pts(p.object('L1')), [[0, 0], [20, 0]]);
});

test('a clicked grip: Copy leaves the original and goes on, its Undo takes the last copy, Esc puts a stretch back', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [20, 0]])], selection: ['obj:L1'] });
  await grip(p, 'L1', 'points.0', 0, 0);
  await p.type('MO', 'C');
  await p.at(0, 10);
  await p.at(0, 20);
  assert.equal(p.objects().length, 3);
  await p.type('U');
  assert.equal(p.objects().length, 2);
  await p.enter();
  assert.equal(p.asks(), null, 'Enter after a copy ends it');
  assert.deepEqual(pts(p.object('L1')), [[0, 0], [20, 0]]);
  await grip(p, 'L1', 'points.1', 20, 0);
  p.app.runner.waiting().follow({ x: 40, y: 40 });
  assert.ok(p.store.get().objectDraft, 'the point follows the hand');
  await p.esc();
  assert.equal(p.store.get().objectDraft, null);
  assert.deepEqual(pts(p.object('L1')), [[0, 0], [20, 0]]);
});

// ---------------------------------------------------------------- the clipboard

test('a copy holds the objects without ids or names, the layers of hers they need, and the corner they are held by', () => {
  const project = { epsg: 2226, layers: [{ name: 'C-ROAD', color: 1, linetype: 'Dashed' }] };
  const d = clipOf([make.line('L1', [[10, 20], [30, 5]], { layer: 'C-ROAD' }), make.circle('C1', 0, 0, 3)], project);
  assert.deepEqual(d.base, { x: -3, y: -3 });
  assert.deepEqual(d.layers, [{ name: 'C-ROAD', color: 1, linetype: 'Dashed' }]);
  assert.ok(d.objects.every((o) => o.id === undefined && o.name === undefined));
  assert.deepEqual(readClip(clipText(d)), d, 'read back from the text on the clipboard');
  for (const bad of ['', 'hello', 'First Pass objects: {', 'First Pass objects: {"v":2}', `First Pass objects: ${JSON.stringify({ ...d, objects: [] })}`, `First Pass objects: ${JSON.stringify({ ...d, base: null })}`]) assert.equal(readClip(bad), null, bad);
});

test('lines pasted into the drawing: a spreadsheet\'s columns become points, everything else stays as typed', () => {
  assert.deepEqual(pastedLines('PL\r\n6,638,000.5\t1,987,000\n10\t20\t30\n\n@5,5\n'), ['PL', '6638000.5,1987000', '10,20,30', '', '@5,5']);
  assert.deepEqual(pastedLines('Point\tName'), ['Point\tName']);
});

// ---------------------------------------------------------------- menus, layers, ids

test('a menu has no separator first, last or twice; new layers are numbered; the layer search takes patterns', () => {
  const sep = { sep: true }, a = { label: 'A' }, b = { label: 'B' };
  assert.deepEqual(tidy([sep, a, sep, sep, b, sep]), [a, sep, b]);
  assert.deepEqual(tidy([sep]), []);
  assert.equal(nextLayerName([{ name: '0' }, { name: 'layer1' }]), 'Layer2');
  assert.ok(layerMatches('C-ROAD', 'road') && layerMatches('C-ROAD', 'C-*') && !layerMatches('C-ROAD', 'R*') && layerMatches('FP-CURB', ''));
});

test('the ids of one command\'s changes begin with the command and its step, so they can be taken back together', () => {
  const g = newGroup(), a = newChangeId(`${g}-1`), b = newChangeId(`${g}-1`), c = newChangeId(`${g}-2`), alone = newChangeId();
  assert.equal(new Set([a, b, c, alone]).size, 4);
  assert.deepEqual([a, b, c, alone].map(commandOf), [g, g, g, null]);
  assert.deepEqual([stepOf(a), stepOf(c), stepOf(alone)], [`${g}-1`, `${g}-2`, null]);
  assert.ok(inGroup(a, g) && inGroup(a, `${g}-1`) && !inGroup(c, `${g}-1`) && !inGroup(alone, g));
  assert.ok(!inGroup(`${g}-12-1`, `${g}-1`), 'step 1 is not step 12');
  for (const id of [a, alone]) assert.match(id, /^[A-Za-z0-9_-]{4,64}$/, 'as the server takes them');
});
