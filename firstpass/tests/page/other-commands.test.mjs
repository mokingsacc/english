// The Inquiry, layer and display commands, and the answers a prompt takes by itself (tests/page/command-page.mjs): DIST,
// AREA, LIST, ID, UNITS, LAYER and its family, MATCHPROP, SHOW, QSELECT's kind, the transparent point words ('BD, 'NE,
// 'PN), object snaps typed at a prompt, and the grips' own Stretch, Move, Rotate, Scale and Mirror.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commandPage, make, near } from './command-page.mjs';
import { quadrantBearing, areaOf } from '../../public/js/commands/inquiry.js';
import { layersNamed, matchedProps } from '../../public/js/commands/layer.js';

const done = (p) => p.lines.filter(([k]) => k === 'done').map(([, t]) => t);
const xy = (o) => o.points.map((q) => [q.x, q.y]);
const last = (p) => p.objects()[p.objects().length - 1];

test('DIST: distance, angles, deltas, quadrant bearing and grade; several points add up', async () => {
  const p = await commandPage();
  await p.type('DI');
  assert.equal(p.asks(), 'Specify first point:');
  await p.at(0, 0, 100);
  assert.equal(p.asks(), 'Specify second point or [Multiple points]:');
  await p.at(30, 40, 102);
  assert.deepEqual(done(p), [
    'Distance = 50.0400,  Angle in XY Plane = 53.1301,  Angle from XY Plane = 2.2906',
    'Delta X = 30.0000,  Delta Y = 40.0000,  Delta Z = 2.0000',
    'Bearing = N 36\u00b052\'12" E,  Grade = 4.00%',
  ]);
  await p.type('DI 0,0 M 10,0');
  assert.equal(p.said('note'), 'Distance = 10.0000');
  await p.type('0,10');
  assert.equal(p.asks(), 'Specify next point or [Close/Undo/Total] <Total>:');
  await p.type('');
  assert.equal(p.said('done'), 'Distance = 20.0000');
  assert.equal(quadrantBearing(-Math.PI / 4), 'S 45\u00b000\'00" E');
  assert.equal(quadrantBearing(Math.PI), 'N 90\u00b000\'00" W');
});

test('AREA: points, objects, adding and taking away; a curb of the roundabout; an open line has no area', async () => {
  const p = await commandPage({ objects: [make.circle('C1', 0, 0, 10), make.line('L1', [[0, 0], [20, 0], [20, 10], [0, 10]], { closed: true }), make.line('L2', [[0, 0], [5, 0]])] });
  await p.type('AA');
  assert.equal(p.asks(), 'Specify first corner point or [Object/Add area/Subtract area] <Object>:');
  await p.type('0,0 #100,0 #100,50 #0,50', '');
  assert.equal(done(p)[0], 'Area = 5000.0000 (0.1148 acres), Perimeter = 300.0000');
  await p.type('AA', '');
  assert.equal(p.asks(), 'Select objects:');
  await p.on('obj:L2', 1, 0);
  assert.equal(p.said('error'), 'Selected object does not have an area.');
  await p.on('obj:C1', 10, 0);
  assert.equal(p.said('done'), 'Area = 314.1593, Circumference = 62.8319');
  await p.type('AA A O');
  await p.on('obj:L1', 10, 0);
  await p.enter();
  assert.equal(p.asks(), 'Specify first corner point or [Object/Subtract area/eXit]:');
  await p.type('S O');
  await p.on('obj:C1', 10, 0);
  await p.type('', 'X');
  assert.equal(p.said('done'), 'Total area = -114.1593');
  const c = p.app.round().center, r = p.app.round().icd / 2;
  await p.type('AA', '');
  await p.on('round', c.x + r, c.y);
  assert.match(p.said('done') + p.said('error'), /Area = |does not have an area/);
  // Half a circle on a 20 ft line: the area of the shape its arc closes.
  assert.ok(near(areaOf(make.line('L9', [[0, 0, null, 1], [20, 0], [20, 10], [0, 10]], { closed: true })).area, 200 + (Math.PI * 100) / 2));
});

test('LIST tells everything of an object; ID and UNITS', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[1, 2, 3], [4, 6]], { use: 'right_of_way' })] });
  await p.type('LI L1', '');
  const all = p.lines.map(([, t]) => t);
  assert.ok(all.some((t) => /^3D POLYLINE {3}Line 1 {3}Layer: "FP-LINE" {3}Color: .* \(ByLayer\) {3}Linetype: \w+ {3}Id: L1$|^LINE {3}Line 1/.test(t)), all.join('\n'));
  assert.ok(all.includes('     at point 1  X= 1.0000  Y= 2.0000  Z= 3.0000'));
  assert.ok(all.includes('     at point 2  X= 4.0000  Y= 6.0000'));
  await p.type('ID');
  await p.at(1, 2, 3);
  assert.equal(p.said('done'), 'X = 1.0000     Y = 2.0000     Z = 3.0000');
  await p.type('UNITS');
  assert.match(p.said('done'), /^Coordinates: .*SITE changes the place\.$/);
});

test('LAYER on the command line: new, color, linetype, set, off, rename, delete; what is drawn follows', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [5, 0]])] });
  await p.type('LA');
  assert.deepEqual(p.calls.pop(), ['layers']);
  await p.type('LA N C-ROAD-CURB', 'LA C 3 C-ROAD-CURB', 'LA S C-ROAD-CURB');
  assert.deepEqual(p.app.project().layers, [{ name: 'C-ROAD-CURB', color: 3, linetype: 'Continuous' }]);
  await p.type('L 0,0 @5,5', '');
  assert.equal(last(p).layer, 'C-ROAD-CURB');
  await p.type('LA OFF C-*');
  assert.equal(p.app.layerView().on('C-ROAD-CURB'), false);
  await p.type('LAYON');
  assert.equal(p.app.layerView().on('C-ROAD-CURB'), true);
  await p.type('LA R C-ROAD-CURB C-CURB');
  assert.equal(last(p).layer, 'C-CURB', 'its objects go with it');
  await p.type('LA D C-CURB');
  assert.match(p.said('error'), /C-CURB/);
  await p.type('LA T', 'L 0,0 @5,5', '');
  assert.equal(last(p).layer, undefined, 'each kind on its own layer again');
  assert.deepEqual(layersNamed(p.app.project(), 'fp-path*'), ['FP-PATH', 'FP-PATH-TEXT']);
});

test('LAYOFF, LAYISO and LAYUNISO work from a pick; LAYMCUR and LAYMCH from another object', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [5, 0]], { layer: 'C-A' }), make.line('L2', [[0, 5], [5, 5]], { layer: 'C-B' })], layers: [{ name: 'C-A', color: 1, linetype: 'Continuous' }, { name: 'C-B', color: 2, linetype: 'Continuous' }] });
  await p.type('LAYOFF');
  assert.equal(p.asks(), 'Select an object on the layer to be turned off or [Undo]:');
  await p.on('obj:L1', 1, 0);
  assert.equal(p.said('done'), 'Layer "C-A" has been turned off.');
  await p.type('U', '');
  assert.ok(p.app.layerView().on('C-A'));
  const off = p.store.get().layersOff.slice();
  await p.type('LAYISO L2', '');
  assert.deepEqual([p.app.layerView().on('C-B'), p.app.layerView().on('C-A'), p.app.layerView().on('FP-CURB')], [true, false, false]);
  await p.type('LAYUNISO');
  assert.deepEqual(p.store.get().layersOff, off);
  await p.type('LAYMCUR');
  await p.on('obj:L2', 1, 5);
  assert.equal(p.app.currentLayer(), 'C-B');
  await p.type('LAYMCH L1', '');
  await p.on('obj:L2', 1, 5);
  assert.equal(p.object('L1').layer, 'C-B');
});

test('MATCHPROP copies the layer, and between two of one kind what they share', async () => {
  const p = await commandPage({ objects: [make.text('T1', 0, 0, 'A', { height: 8, rotation: 30, layer: 'C-A' }), make.text('T2', 9, 0, 'B'), make.line('L1', [[0, 5], [5, 5]])], layers: [{ name: 'C-A', color: 1, linetype: 'Continuous' }] });
  assert.deepEqual(matchedProps(p.object('T1'), p.object('T2')), { layer: 'C-A', height: 8, rotation: 30 });
  await p.type('MA');
  assert.equal(p.asks(), 'Select source object:');
  await p.on('obj:T1', 0, 0);
  assert.equal(p.asks(), 'Select destination object(s):');
  await p.type('T2', 'L1', '');
  assert.deepEqual([p.object('T2').height, p.object('T2').rotation, p.object('T2').layer, p.object('T2').text, p.object('L1').layer], [8, 30, 'C-A', 'B', 'C-A']);
});

test('SHOW turns the paths, the speed labels, the triangles and the photo on and off', async () => {
  const p = await commandPage();
  const on = () => p.app.layerView().on('FP-PATH');
  const was = on();
  await p.type('SHOW P');
  assert.equal(on(), !was);
  await p.type('SHOW P');
  assert.equal(on(), was);
  const photo = p.store.get().display.photo;
  await p.type('SHOW H');
  assert.equal(p.store.get().display.photo, !photo);
});

test('object snaps and transparent point words answer a point prompt: END, \'BD, \'PN, \'NE', async () => {
  const p = await commandPage({ objects: [make.point('P7', 200, 300, 12)] });
  await p.type('L');
  await p.type('END');
  assert.deepEqual(p.calls.pop(), ['snapOnce', 'end']);
  assert.equal(p.said('prompt'), 'Specify first point: _endp of');
  await p.at(0, 0);
  await p.type("'BD");
  assert.match(p.asks(), /quadrant|Quadrant|bearing/i);
  await p.type('1 45', '100');
  await p.type('');
  assert.deepEqual(xy(last(p)).map(([x, y]) => [Math.round(x), Math.round(y)]), [[0, 0], [71, 71]]);
  await p.type('L', "'PN 7", '');
  await p.esc();
  await p.type('L', "'PN 7", '@10,0', '');
  assert.deepEqual([xy(last(p))[0], last(p).points[0].z], [[200, 300], 12]);
});

test('ZOOM takes a scale, a window, an object, a center and a height, and Previous', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [5, 0]])] });
  await p.type('Z');
  assert.equal(p.asks(), 'Specify corner of window, enter a scale factor (nX or nXP), or [All/Center/Extents/Previous/Scale/Window/Object] <real time>:');
  await p.type('2X');
  assert.deepEqual(p.calls.pop(), ['zoomBy', 2]);
  await p.type('Z E');
  assert.deepEqual(p.calls.pop(), ['zoomExtents']);
  await p.type('Z P');
  assert.deepEqual(p.calls.pop(), ['zoomPrevious']);
  await p.type('Z 0,0 #10,10');
  assert.equal(p.calls.pop()[0], 'zoomBox');
  await p.type('Z O L1', '');
  assert.deepEqual(p.calls.pop(), ['zoomToKeys', ['obj:L1']]);
  assert.deepEqual(p.selection(), [], 'what it zoomed to is not left selected');
  await p.type('Z C 5,5 40');
  assert.deepEqual(p.calls.pop(), ['zoomCenter', { x: 5, y: 5 }, 40]);
  await p.type('Z C 5,5');
  assert.equal(p.asks(), 'Enter magnification or height <200.0000>:');
  await p.type('2x');
  assert.deepEqual(p.calls.pop(), ['zoomCenter', { x: 5, y: 5 }, 100], 'twice as large: half the height');
  await p.type('Z S .9');
  assert.deepEqual(p.calls.slice(-2), [['zoomExtents'], ['zoomBy', 0.9]], 'a plain number is of the whole drawing');
  await p.type('Z', '');
  assert.deepEqual(p.calls.pop(), ['panMode', 'zoom']);
  await p.esc();
  assert.deepEqual(p.calls.pop(), ['panMode', null]);
});

test('-LAYER asks on the command line until Enter: Make sets the current layer, New takes a list, and one U takes one back', async () => {
  const p = await commandPage({});
  const layers = () => (p.app.store.get().project.layers || []).map((l) => l.name);
  await p.type('-LAYER');
  assert.match(p.asks(), /^Enter an option or a layer name or \[\?\/Make\/New\/Set/);
  await p.type('N'); await p.type('EX-CURB, EX-EDGE');
  assert.deepEqual(layers(), ['EX-CURB', 'EX-EDGE']);
  assert.match(p.asks(), /^Enter an option or a layer name/, 'it asks again');
  await p.type('M'); await p.type('PR-CURB');
  assert.deepEqual(layers(), ['EX-CURB', 'EX-EDGE', 'PR-CURB']);
  assert.equal(p.app.currentLayer(), 'PR-CURB');
  // Color and Ltype offer the current layer, so M, C, 30 and Enter gives the new layer its color.
  await p.type('C', '30');
  assert.match(p.asks(), /<PR-CURB>:?$/);
  await p.enter();
  await p.type('L', 'Hidden');
  assert.match(p.asks(), /<PR-CURB>:?$/);
  await p.enter();
  const made = p.app.store.get().project.layers.find((l) => l.name === 'PR-CURB');
  assert.deepEqual([made.color, made.linetype], [30, 'Hidden']);
  await p.enter();
  assert.equal(p.asks(), null, 'Enter ends it');
  await p.type('U', 'U', 'U');
  assert.ok(layers().length < 3, 'one step back at a time');
});
