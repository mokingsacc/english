// The Modify and clipboard commands on the page's own drawing (tests/page/command-page.mjs): "Select objects:" as the
// CAD original asks it, each prompt's words, what each command leaves, and one U for the whole command. ERASE, MOVE, COPY,
// ROTATE, SCALE, MIRROR, STRETCH, OFFSET, TRIM, EXTEND, FILLET, BREAK, EXPLODE, JOIN, PEDIT, REVERSE and the clipboard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commandPage, make, near } from './command-page.mjs';
import { segmentsOf, measuresOf } from '../../public/js/engine/objects.js';

const xy = (o) => o.points.map((p) => [p.x, p.y]);
const measure = (o, id) => measuresOf(o).find((m) => m.id === id).value;
const last = (p) => p.objects()[p.objects().length - 1];
const lines = () => [make.line('L1', [[0, 0], [100, 0]]), make.line('L2', [[0, 50], [100, 50]]), make.line('L3', [[50, -20], [50, 80]])];

test('"Select objects:" adds, takes away with Shift, counts as the CAD original does, and knows ALL, Last, Previous, Window, Crossing, Remove, Undo and names', async () => {
  const p = await commandPage({ objects: lines() });
  await p.type('COPY');
  assert.equal(p.asks(), 'Select objects:');
  await p.on('obj:L1', 50, 0);
  assert.equal(p.said('prompt'), 'Select objects: 1 found');
  await p.on('obj:L1', 50, 0);
  assert.equal(p.said('prompt'), 'Select objects: 1 found (1 duplicate), 1 total');
  await p.type('ALL');
  assert.equal(p.said('prompt'), 'Select objects: 3 found (1 duplicate), 3 total');
  await p.on('obj:L2', 50, 50, { shift: true });
  assert.equal(p.said('prompt'), 'Select objects: 1 found, 1 removed, 2 total');
  await p.type('U');
  await p.type('R');
  assert.equal(p.asks(), 'Remove objects:');
  await p.type('L1', '');
  assert.deepEqual(p.selection().sort(), ['obj:L2', 'obj:L3']);
  await p.esc();
  assert.deepEqual(p.selection(), [], 'nothing stays selected after a command');
  await p.type('COPY');
  await p.window(40, -30, 60, 90);
  assert.equal(p.said('prompt'), 'Select objects: Specify opposite corner: 1 found', 'a window takes what is wholly inside');
  await p.window(60, 10, 40, -10);
  assert.match(p.said('prompt'), /2 found \(1 duplicate\), 2 total/, 'a crossing window what it touches');
  await p.type('W -10,40 #110,60');
  assert.match(p.said('prompt'), /1 found, 3 total/);
  await p.type('');
  await p.esc();
  await p.type('SELECT P', '');
  assert.equal(p.selection().length, 3, 'Previous is the last set a command used, and SELECT leaves it selected');
  await p.type('SELECT NOSUCH');
  assert.match(p.said('error'), /^\*Invalid selection\*/);
  await p.esc();
});

test('ERASE waits for Enter, so a wrong pick can be taken out; what was selected first is used at once', async () => {
  const p = await commandPage({ objects: lines() });
  await p.type('E');
  await p.on('obj:L1', 50, 0);
  await p.on('obj:L2', 50, 50);
  assert.equal(p.objects().length, 3, 'nothing goes until Enter');
  await p.on('obj:L1', 50, 0, { shift: true });
  await p.enter();
  assert.deepEqual(p.objects().map((o) => o.id), ['L1', 'L3']);
  p.app.select(['obj:L3']);
  await p.type('E');
  assert.deepEqual(p.objects().map((o) => o.id), ['L1']);
  assert.equal(p.asks(), null);
  await p.undo();
  await p.undo();
  assert.equal(p.objects().length, 3);
});

test('ERASE: legs go, never below three; the roundabout itself is not erased', async () => {
  const p = await commandPage();
  await p.type('E N', '');
  assert.equal(p.app.round().legs.length, 3);
  await p.type('E E', '');
  assert.match(p.said('error'), /keeps at least 3 legs/);
  assert.equal(p.app.round().legs.length, 3);
  await p.type('E ROUNDABOUT', '');
  assert.match(p.said(), /The roundabout itself is not erased/);
  await p.undo();
  assert.equal(p.app.round().legs.length, 4);
});

test('MOVE: objects first, then a base point and a second point; nothing picked moves nothing (the roundabout stays)', async () => {
  const p = await commandPage({ objects: lines() });
  const c = { ...p.app.round().center };
  await p.type('M');
  assert.equal(p.asks(), 'Select objects:');
  await p.enter();
  assert.equal(p.asks(), null);
  assert.deepEqual(p.app.round().center, c);
  await p.type('M L1', '');
  assert.equal(p.asks(), 'Specify base point or [Displacement] <Displacement>:');
  await p.at(0, 0);
  assert.equal(p.asks(), 'Specify second point or <use first point as displacement>:');
  await p.at(10, 5);
  assert.deepEqual(xy(p.object('L1')), [[10, 5], [110, 5]]);
  await p.type('M L1', '', 'D -10,-5');
  assert.deepEqual(xy(p.object('L1')), [[0, 0], [100, 0]]);
  await p.type('M L1', '', '3,4', '');
  assert.deepEqual(xy(p.object('L1')), [[3, 4], [103, 4]], 'Enter makes a typed first point the step');
  await p.type('M L1', '', '');
  assert.equal(p.asks(), 'Specify displacement <-10.0000, -5.0000, 0.0000>:');
  await p.enter();
  assert.deepEqual(xy(p.object('L1')), [[-7, -1], [93, -1]]);
});

test('MOVE takes the roundabout whole, on thousandths of a foot, and never a thousand miles', async () => {
  const p = await commandPage();
  const c = { ...p.app.round().center };
  await p.type('M ROUNDABOUT', '');
  await p.at(c.x, c.y);
  await p.enter();
  assert.match(p.said('error'), /would move it a thousand miles/);
  await p.at(c.x + 10.00049, c.y - 5);
  assert.deepEqual(p.app.round().center, { x: c.x + 10, y: c.y - 5 });
  await p.undo();
  assert.deepEqual(p.app.round().center, c);
});

test('COPY goes on placing copies until Enter; Array spaces them; Undo takes back the last; one U takes back all', async () => {
  const p = await commandPage({ objects: [make.circle('C1', 0, 0, 5)] });
  await p.type('CO C1', '');
  assert.equal(p.said('note'), 'Current settings:  Copy mode = Multiple');
  await p.type('0,0');
  assert.equal(p.asks(), 'Specify second point or [Array] <use first point as displacement>:');
  await p.type('10,0');
  assert.equal(p.asks(), 'Specify second point or [Array/Exit/Undo] <Exit>:');
  await p.type('20,0', 'U', 'A 4 @0,10', '');
  assert.deepEqual(p.objects().map((o) => [o.center.x, o.center.y]), [[0, 0], [10, 0], [0, 10], [0, 20], [0, 30]]);
  await p.undo();
  assert.equal(p.objects().length, 1);
  await p.type('CO C1', '', '0,0', 'A 3 F 40,0', '');
  assert.deepEqual(p.objects().map((o) => o.center.x), [0, 20, 40], 'Fit puts the last at the point');
});

test('ROTATE turns what is picked about the base point, counterclockwise; Copy; Reference', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [10, 0]]), make.arc('A1', 0, 0, 5, 0, 90)] });
  await p.type('RO L1 A1', '');
  await p.type('0,0');
  assert.equal(p.asks(), 'Specify rotation angle or [Copy/Reference] <0>:');
  await p.type('90');
  assert.deepEqual(xy(p.object('L1')), [[0, 0], [0, 10]]);
  assert.deepEqual([p.object('A1').start, p.object('A1').end], [90, 180]);
  await p.type('RO L1', '', '0,0', 'C 90');
  assert.deepEqual(xy(last(p)), [[0, 0], [-10, 0]]);
  assert.deepEqual(xy(p.object('L1')), [[0, 0], [0, 10]], 'the original stays');
  await p.type('RO L1', '', '0,0', 'R 90 30');
  assert.ok(near(xy(p.object('L1'))[1][1], 5), 'from 90 to 30 degrees');
});

test('ROTATE: one leg to a bearing; the roundabout with every leg', async () => {
  const p = await commandPage();
  const bearing = (id) => p.app.round().legs.find((l) => l.id === id).bearing;
  const was = bearing('E');
  await p.type('RO E', '');
  assert.match(p.asks(), /^Specify bearing of the East leg or \[Angle\] </);
  await p.type('100');
  assert.equal(bearing('E'), 100);
  await p.undo();
  const all = p.app.round().legs.map((l) => l.bearing), c = p.app.round().center;
  await p.type('RO ROUNDABOUT', '', `${c.x},${c.y}`, '10');
  assert.deepEqual(p.app.round().legs.map((l) => Math.round(l.bearing * 100) / 100), all.map((b) => Math.round(((b - 10 + 360) % 360) * 100) / 100), 'counterclockwise is less bearing');
  assert.deepEqual(p.app.round().center, c);
  await p.undo();
  assert.equal(bearing('E'), was);
});

test('SCALE by a factor or a reference; MIRROR keeps the original unless told to erase it', async () => {
  const p = await commandPage({ objects: [make.circle('C1', 10, 0, 5), make.line('L1', [[0, 0, 0], [10, 0, 0]].map(([x, y]) => [x, y, 7]))] });
  await p.type('SC C1 L1', '', '0,0');
  assert.equal(p.asks(), 'Specify scale factor or [Copy/Reference]:');
  await p.type('2');
  assert.deepEqual([p.object('C1').center.x, p.object('C1').radius, xy(p.object('L1'))[1], p.object('L1').points[1].z], [20, 10, [20, 0], 7]);
  await p.type('SC C1', '', '0,0', 'R 10 5');
  assert.equal(p.object('C1').radius, 5);
  await p.type('SC C1', '', '0,0', '0');
  assert.equal(p.said('error'), 'Value must be positive and nonzero.');
  await p.esc();
  await p.type('MI C1', '', '0,0', '#0,10');
  assert.equal(p.asks(), 'Erase source objects? [Yes/No] <No>:');
  await p.enter();
  assert.deepEqual(p.objects().filter((o) => o.kind === 'circle').map((o) => o.center.x), [10, -10]);
  await p.type('MI C1', '', '0,0', '#0,10', 'Y');
  assert.deepEqual(p.objects().filter((o) => o.kind === 'circle').map((o) => o.center.x), [-10, -10]);
});

test('STRETCH moves only the points inside the crossing window; what was clicked moves whole', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [100, 0]]), make.line('L2', [[0, 10], [100, 10]])] });
  await p.type('S');
  await p.window(110, 5, 90, -5);
  await p.on('obj:L2', 50, 10);
  await p.enter();
  await p.type('0,0', '@20,0');
  assert.deepEqual([xy(p.object('L1')), xy(p.object('L2'))], [[[0, 0], [120, 0]], [[20, 10], [120, 10]]]);
  await p.type('S');
  await p.window(110, 5, 90, -5);
  await p.enter();
  await p.type('D 5,0');
  assert.deepEqual(xy(p.object('L1')), [[0, 0], [120, 0]], 'nothing of it lies in that window any more');
  // Over ground: the window takes the end of the line, and the survey points in it stay where they were measured.
  const points = []; for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) points.push({ x: i * 20 - 20, y: j * 20 - 80, z: 100 + i });
  const g = await commandPage({ objects: [{ id: 'S1', kind: 'surface', name: 'Existing Ground', points, interval: 1 }, make.line('L1', [[0, 0], [100, 0]])] });
  await g.type('S');
  await g.window(110, 5, 90, -5);
  await g.enter();
  await g.type('0,0', '@20,0');
  assert.deepEqual(xy(g.object('L1')), [[0, 0], [120, 0]]);
  assert.deepEqual(g.object('S1').points, points);
});

test('OFFSET: a distance and a side, one after another; Through; Multiple; the curbs of the roundabout', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [100, 0]]), make.circle('C1', 0, 100, 10)] });
  await p.type('O');
  assert.equal(p.said('note'), 'Current settings: Erase source=No  Layer=Source  OFFSETGAPTYPE=0');
  assert.equal(p.asks(), 'Specify offset distance or [Through/Erase/Layer] <Through>:');
  await p.type('12');
  assert.equal(p.asks(), 'Select object to offset or [Exit/Undo] <Exit>:');
  await p.on('obj:L1', 50, 0);
  assert.equal(p.asks(), 'Specify point on side to offset or [Exit/Multiple/Undo] <Exit>:');
  await p.at(50, 5);
  assert.deepEqual(xy(last(p)), [[0, 12], [100, 12]]);
  await p.on('obj:C1', 10, 100);
  await p.at(0, 100);
  assert.equal(p.said('error') !== null, true, 'a circle of 10 cannot go 12 inside');
  await p.on('obj:C1', 10, 100);
  await p.at(50, 100);
  assert.equal(last(p).radius, 22);
  await p.type('');
  assert.equal(p.asks(), null);
  await p.type('O');
  assert.equal(p.asks(), 'Specify offset distance or [Through/Erase/Layer] <12.0000>:');
  await p.type('T');
  await p.on('obj:L1', 50, 0);
  assert.equal(p.asks(), 'Specify through point or [Exit/Multiple/Undo] <Exit>:');
  await p.at(50, -7);
  assert.deepEqual(xy(last(p)), [[0, -7], [100, -7]]);
  await p.on('obj:L1', 50, 0);
  await p.type('M');
  await p.at(50, 20);
  await p.at(50, 40);
  assert.deepEqual(xy(last(p)), [[0, 40], [100, 40]]);
  await p.type('U', '', '');
  // The inscribed circle, 5 ft outside: a right of way line in two clicks.
  const c = p.app.round().center, r = p.app.round().icd / 2;
  await p.type('O 5');
  await p.on('round', c.x + r, c.y);
  await p.at(c.x + r + 50, c.y);
  assert.ok(['circle', 'line', 'arc'].includes(last(p).kind), 'the picked line of the roundabout was copied');
  assert.ok(!last(p).layer || last(p).layer.startsWith('FP-'), last(p).layer);
});

test('TRIM (Quick): cuts back to what crosses, erases what crosses nothing, a fence takes several, Shift extends', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [100, 0]]), make.line('L2', [[0, 50], [100, 50]]), make.line('L3', [[40, -20], [40, 80]]), make.line('L4', [[60, -20], [60, 80]]), make.line('L5', [[200, 0], [210, 0]])] });
  await p.type('TR');
  assert.equal(p.said('note'), 'Current settings: Projection=UCS, Edge=None, Mode=Quick');
  assert.equal(p.asks(), 'Select object to trim or shift-select to extend or [cuTting edges/Crossing/eRase]:');
  await p.on('obj:L1', 50, 0);
  assert.deepEqual(p.objects().filter((o) => o.id === 'L1' || o.id === 'L6').map(xy), [[[0, 0], [40, 0]], [[60, 0], [100, 0]]]);
  assert.equal(p.asks(), 'Select object to trim or shift-select to extend or [cuTting edges/Crossing/eRase/Undo]:');
  await p.type('U');
  assert.deepEqual(xy(p.object('L1')), [[0, 0], [100, 0]]);
  await p.on('obj:L5', 205, 0);
  assert.equal(p.object('L5'), undefined);
  await p.fence([50, 10], [50, -10]);
  assert.deepEqual(xy(p.object('L1')), [[0, 0], [40, 0]]);
  await p.fence([70, 60], [70, -60]);
  assert.deepEqual(xy(p.object('L2')), [[0, 50], [60, 50]]);
  await p.enter();
  await p.undo();
  assert.equal(p.objects().length, 5, 'one U takes back the whole TRIM');
});

test('EXTEND runs an end on to the next thing it meets; boundary edges can be chosen; Shift trims', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [30, 0]]), make.line('L3', [[40, -20], [40, 80]]), make.line('L4', [[60, -20], [60, 80]])] });
  await p.type('EX');
  assert.equal(p.asks(), 'Select object to extend or shift-select to trim or [Boundary edges/Crossing]:');
  await p.on('obj:L1', 29, 0);
  assert.deepEqual(xy(p.object('L1')), [[0, 0], [40, 0]]);
  await p.on('obj:L1', 39, 0);
  assert.deepEqual(xy(p.object('L1')), [[0, 0], [60, 0]]);
  await p.on('obj:L1', 50, 0, { shift: true });
  assert.deepEqual(xy(p.object('L1')), [[0, 0], [40, 0]]);
  await p.enter();
  await p.undo();
  await p.type('EX B L4', '');
  await p.on('obj:L1', 29, 0);
  assert.deepEqual(xy(p.object('L1')), [[0, 0], [60, 0]], 'past L3, which was not chosen');
  await p.enter();
});

test('FILLET rounds a corner, trims both lines, joins into a polyline side, and a radius of 0 makes a corner', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [100, 0]]), make.line('L2', [[120, 20], [120, 100]]), make.line('L3', [[0, 200], [50, 200], [50, 250], [0, 250]], { closed: true })] });
  await p.type('F');
  assert.match(p.said('note'), /^Current settings: Mode = TRIM, Radius = 0\.0000$/);
  assert.equal(p.asks(), 'Select first object or [Undo/Polyline/Radius/Trim/Multiple]:');
  await p.type('R');
  assert.equal(p.asks(), 'Specify fillet radius <0.0000>:');
  await p.type('30');
  await p.on('obj:L1', 50, 0);
  assert.equal(p.asks(), 'Select second object or shift-select to apply corner or [Radius]:');
  await p.on('obj:L2', 120, 60);
  assert.deepEqual([xy(p.object('L1'))[1], xy(p.object('L2'))[0]], [[90, 0], [120, 30]]);
  const a = last(p);
  assert.deepEqual([a.kind, a.center.x, a.center.y, a.radius], ['arc', 90, 30, 30]);
  await p.type('F P');
  await p.on('obj:L3', 25, 200);
  assert.equal(p.said('note'), '2 corners were filleted; 2 were too short.');
  await p.undo();
  await p.type('F R 10 P');
  await p.on('obj:L3', 25, 200);
  assert.equal(p.said('note'), '4 corners were filleted.');
  assert.ok(near(measure(p.object('L3'), 'area'), 2500 - (4 - Math.PI) * 100, 0.1));
  await p.type('F');
  await p.on('obj:L1', 50, 0);
  await p.on('obj:L2', 120, 60, { shift: true });
  assert.deepEqual([xy(p.object('L1'))[1], xy(p.object('L2'))[0]], [[120, 0], [120, 0]], 'Shift brings them to a corner');
});

test('BREAK between two points, at one point; EXPLODE a polyline; JOIN them again; REVERSE', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [100, 0]]), make.line('L2', [[0, 50], [50, 50, null, 1], [100, 50], [100, 90]], { layer: 'C-ROAD' })], layers: [{ name: 'C-ROAD', color: 1, linetype: 'Continuous' }] });
  await p.type('BR');
  await p.on('obj:L1', 20, 0);
  assert.equal(p.asks(), 'Specify second break point or [First point]:');
  await p.at(40, 3);
  assert.deepEqual(p.objects().filter((o) => o.kind === 'line' && o.id !== 'L2').map(xy), [[[0, 0], [20, 0]], [[40, 0], [100, 0]]]);
  await p.undo();
  await p.type('BREAKATPOINT');
  await p.on('obj:L1', 20, 0);
  await p.at(60, 0);
  assert.deepEqual(p.objects().filter((o) => o.id !== 'L2').map(xy), [[[0, 0], [60, 0]], [[60, 0], [100, 0]]]);
  await p.undo();
  await p.type('X L2', '');
  assert.deepEqual(p.objects().slice(1).map((o) => [o.kind, o.layer]), [['line', 'C-ROAD'], ['arc', 'C-ROAD'], ['line', 'C-ROAD']]);
  p.app.select(p.objects().slice(1).map((o) => `obj:${o.id}`));
  await p.type('J');
  assert.equal(p.objects().length, 2);
  assert.equal(segmentsOf(last(p)).length, 3);
  assert.equal(last(p).layer, 'C-ROAD');
  const was = xy(last(p));
  p.app.select([`obj:${last(p).id}`]);
  await p.type('REVERSE');
  assert.deepEqual(xy(last(p)), was.reverse());
  assert.equal(p.said('note'), "Object's direction has been reversed.");
  await p.type('X L1', '');
  assert.match(p.said('note'), /only polylines with more than one piece, and alignments, can be exploded/);
  await p.esc();
});

test('PEDIT closes, opens, joins and reverses one polyline until Enter; its Undo takes back one step', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [100, 0], [100, 100]]), make.line('L2', [[100, 100], [0, 100]])] });
  await p.type('PE');
  assert.equal(p.asks(), 'Select polyline:');
  await p.on('obj:L1', 50, 0);
  assert.equal(p.asks(), 'Enter an option [Close/Join/Reverse/Undo]:');
  await p.type('J');
  await p.on('obj:L2', 50, 100);
  await p.enter();
  assert.deepEqual([p.objects().length, xy(p.object('L1')).length], [1, 4]);
  await p.type('C');
  assert.equal(p.asks(), 'Enter an option [Open/Join/Reverse/Undo]:');
  assert.equal(p.object('L1').closed, true);
  await p.type('U', '');
  assert.equal(p.object('L1').closed, false);
  await p.undo();
  assert.equal(p.objects().length, 2, 'U after PEDIT takes back the join');
});

test('the clipboard: copy, cut, paste at a point or at the original coordinates; a layer the other project lacks goes along', async () => {
  const layers = [{ name: 'C-ROAD', color: 1, linetype: 'Continuous' }];
  const p = await commandPage({ objects: [make.line('L1', [[10, 10], [20, 10]], { layer: 'C-ROAD' }), make.circle('C1', 30, 10, 5)], layers });
  let held = null;
  p.app.clip = { get: () => held, write: async (c) => { held = c; } };
  await p.type('PASTECLIP');
  assert.match(p.said('error'), /nothing to paste/);
  await p.type('COPYCLIP L1 C1', '');
  assert.equal(held.objects.length, 2);
  await p.type('PASTECLIP');
  assert.equal(p.asks(), 'Specify insertion point:');
  await p.type('110,5');
  assert.equal(p.objects().length, 4);
  assert.deepEqual(xy(p.object('L2')), [[110, 10], [120, 10]], 'the lower left corner of what was copied goes to the point');
  assert.equal(p.object('L2').layer, 'C-ROAD');
  assert.equal(p.selection().length, 2, 'what was pasted is selected');
  await p.undo();
  await p.type('CUTCLIP C1', '');
  assert.deepEqual(p.objects().map((o) => o.id), ['L1']);
  await p.type('PASTEORIG');
  assert.equal(last(p).center.x, 30);
  p.app.select([]);   // what was pasted is selected, and COPYBASE would take that
  await p.type('COPYBASE 10,10 L1', '', 'PASTECLIP 0,0');
  assert.deepEqual(xy(last(p)), [[0, 0], [10, 0]]);

  const q = await commandPage();
  q.app.clip = p.app.clip;
  await q.type('PASTECLIP 0,0');
  assert.equal(last(q).layer, 'C-ROAD');
  assert.equal(q.app.project().layers.length, 1);
});

test('a corner typed at "Select objects:" starts a window, to the left a crossing one', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [100, 0]]), make.line('L2', [[40, 10], [60, 10]])] });
  await p.type('E', '30,20');
  assert.equal(p.asks(), 'Specify opposite corner:');
  await p.type('#70,-10');
  assert.deepEqual(p.selection(), ['obj:L2'], 'a window takes what is wholly inside');
  await p.type('110,5', '#90,-5');
  assert.deepEqual(p.selection(), ['obj:L2', 'obj:L1'], 'a crossing one what it touches');
  await p.enter();
  assert.deepEqual(p.objects(), []);
  await p.undo();
  await p.type('E', '30;20');
  assert.match(p.said('error'), /^\*Invalid selection\* There is no object called "30;20"/);
});

test('a crossing window leaves the ground the design stands on; a window round all of it takes it, and other surfaces are taken by both', async () => {
  const grid = (id, use, x0) => { const points = []; for (let i = 0; i <= 5; i++) for (let j = 0; j <= 5; j++) points.push({ x: x0 + i * 10, y: j * 10, z: 100 + i }); return { id, kind: 'surface', name: `Surface ${id.slice(1)}`, points, interval: 1, use }; };
  const p = await commandPage({ objects: [grid('S1', 'ground', 0), grid('S2', 'other', 100), make.line('L1', [[20, 25], [30, 25]])] });
  await p.type('SELECT', 'C', '35,35', '#5,5');
  assert.deepEqual(p.selection(), ['obj:L1']);
  await p.type('C', '140,40', '#110,10');
  assert.deepEqual(p.selection(), ['obj:L1', 'obj:S2']);
  await p.type('W', '-5,-5', '#55,55');
  assert.deepEqual(p.selection().sort(), ['obj:L1', 'obj:S1', 'obj:S2']);
});
