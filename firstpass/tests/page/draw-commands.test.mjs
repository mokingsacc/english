// The Draw commands on the page's own drawing (tests/page/command-page.mjs): each prompt's words, as the CAD original
// asks them, what is drawn, what Esc keeps, and one U for the whole command. LINE, PLINE, 3DPOLY, FEATURELINE, RECTANG,
// POLYGON, ARC, CIRCLE, TEXT, MTEXT, POINT, DIVIDE, MEASURE, CREATESURFACE, EDITELEVATIONS and RAISELOWERFEATURES.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commandPage, make, near } from './command-page.mjs';
import { levelPoints, gridPoints, gridCount } from '../../public/js/commands/surface.js';
import { pointPaths, everyPointOps } from '../../public/js/commands/elevation.js';
import { op } from '../../public/js/app/ops.js';
import { segmentsOf, measuresOf } from '../../public/js/engine/objects.js';

const xy = (o) => o.points.map((p) => [p.x, p.y]);
const zs = (o) => o.points.map((p) => p.z);
const measure = (o, id) => measuresOf(o).find((m) => m.id === id).value;
const last = (p) => p.objects()[p.objects().length - 1];

test('LINE: each piece is its own line, C closes, U takes a point back, and one U takes back the command', async () => {
  const p = await commandPage();
  await p.type('L');
  assert.equal(p.asks(), 'Specify first point:');
  await p.type('0,0');
  assert.equal(p.asks(), 'Specify next point or [Undo]:');
  await p.type('100,0');
  assert.equal(p.asks(), 'Specify next point or [eXit/Undo]:');
  await p.type('@0,50');
  assert.equal(p.asks(), 'Specify next point or [Close/eXit/Undo]:');
  await p.type('@999,999', 'U');
  assert.equal(p.objects().length, 0, 'nothing is made until the command ends');
  await p.type('C');
  assert.deepEqual(p.objects().map((o) => [o.kind, xy(o), o.closed]), [['line', [[0, 0], [100, 0]], false], ['line', [[100, 0], [100, 50]], false], ['line', [[100, 50], [0, 0]], false]]);
  await p.undo();
  assert.equal(p.objects().length, 0, 'one U takes back every line of the command');
  await p.redo();
  assert.equal(p.objects().length, 3);
});

test('LINE: Esc keeps what was drawn; Enter at the first prompt goes on from the last end; after an arc it asks only the length', async () => {
  const p = await commandPage();
  await p.type('L 0,0 10,0');
  await p.esc();
  assert.equal(p.objects().length, 1);
  await p.type('L', '');
  assert.equal(p.asks(), 'Specify next point or [Undo]:');
  await p.type('@0,5', '');
  assert.deepEqual(xy(last(p)), [[10, 0], [10, 5]]);
  await p.type('A 0,0 E 10,0 A 180');
  assert.equal(last(p).kind, 'arc');
  await p.type('L', '');
  assert.equal(p.asks(), 'Length of line:');
  await p.type('7', '');
  // A half circle from 0,0 to 10,0 counterclockwise dips under the line and comes up at 10,0: the line goes straight up.
  assert.deepEqual(xy(last(p)), [[10, 0], [10, 7]]);
});

test('a distance alone goes the way the cursor shows; with dynamic input on, x,y is a step from the last point; # is absolute', async () => {
  const p = await commandPage();
  await p.type('L 10,10');
  p.point(10, 60);
  await p.type('25');
  await p.type('5,0');
  await p.type('#0,0', '');
  assert.deepEqual(p.objects().map(xy), [[[10, 10], [10, 35]], [[10, 35], [15, 35]], [[15, 35], [0, 0]]]);
  p.app.toggle('dyn');
  await p.type('L 10,10 5,0', '');
  assert.deepEqual(xy(last(p)), [[10, 10], [5, 0]], 'with dynamic input off x,y is a place');
});

test('PLINE: one flat polyline of lines and arcs that leave along the way it runs; Close; Length; Undo', async () => {
  const p = await commandPage();
  await p.type('PL');
  assert.equal(p.asks(), 'Specify start point:');
  await p.type('0,0');
  assert.equal(p.asks(), 'Specify next point or [Arc/Length/Undo]:');
  await p.type('100,0');
  assert.equal(p.asks(), 'Specify next point or [Arc/Close/Length/Undo]:');
  await p.type('A');
  assert.equal(p.asks(), 'Specify endpoint of arc or [Angle/CEnter/CLose/Direction/Line/Radius/Second pt/Undo]:');
  await p.type('@0,40', 'L', 'L 100', '');
  const o = last(p);
  assert.equal(p.objects().length, 1);
  assert.deepEqual(xy(o), [[0, 0], [100, 0], [100, 40], [0, 40]]);
  assert.ok(near(o.points[1].bulge, 1), 'a half circle, tangent to the line before it');
  assert.ok(near(measure(o, 'length'), 200 + Math.PI * 20, 1e-2));
  await p.undo();
  await p.type('PL 0,0 100,0 100,100 C');
  assert.equal(last(p).closed, true);
  await p.type('PL 0,0 C', '');
  assert.equal(p.objects().length, 1, 'a start point alone makes nothing');
});

test('PLINE arcs: by angle, by center and angle, by radius, by three points', async () => {
  const p = await commandPage();
  const arcs = async (words) => { await p.type(`PL 0,0 A ${words}`, ''); const s = segmentsOf(last(p))[0]; return { r: s.r, sweep: (s.sweep * 180) / Math.PI, end: xy(last(p))[1] }; };
  let a = await arcs('A 90 10,10');
  assert.ok(near(a.r, 10) && near(a.sweep, 90, 1e-2), JSON.stringify(a));
  a = await arcs('CE 0,10 A 90');
  assert.ok(near(a.r, 10) && near(a.end[0], 10) && near(a.end[1], 10), JSON.stringify(a));
  a = await arcs('R 25 30,0');
  assert.ok(near(a.r, 25, 1e-2), JSON.stringify(a));
  a = await arcs('S 5,5 @5,-5');
  assert.ok(near(a.r, 5, 1e-2) && near(a.end[0], 10), JSON.stringify(a));
});

test('3DPOLY keeps each elevation; without them it says so; FEATURELINE asks by grade, slope, elevation or difference', async () => {
  const p = await commandPage();
  await p.type('3P');
  assert.equal(p.asks(), 'Specify start point of polyline:');
  await p.type('0,0,100');
  assert.equal(p.asks(), 'Specify endpoint of line or [Undo]:');
  await p.type('#50,0,101', '#50,50,99');
  assert.equal(p.asks(), 'Specify endpoint of line or [Close/Undo]:');
  await p.type('C');
  assert.deepEqual([zs(last(p)), last(p).closed], [[100, 101, 99], true]);
  await p.type('3P 0,0 #10,0', '');
  assert.match(p.said(), /^Its vertices have no elevation yet/);

  await p.type('FEATURELINE 0,0');
  assert.equal(p.asks(), 'Specify elevation <0.00>:');
  await p.type('100', '#100,0');
  assert.equal(p.asks(), 'Specify grade or [SLope/Elevation/Difference] <0.00>:');
  await p.type('2', '#200,0', 'SL', '4', '#200,50', 'E 90', '#200,60', 'D -1.5', '');
  assert.deepEqual(zs(last(p)), [100, 102, 127, 90, 88.5]);
});

test('RECTANG: two corners, by dimensions, by area, turned; POLYGON: inscribed, circumscribed, by an edge', async () => {
  const p = await commandPage();
  await p.type('REC');
  assert.equal(p.asks(), 'Specify first corner point or [Elevation]:');
  await p.type('10,10');
  assert.equal(p.asks(), 'Specify other corner point or [Area/Dimensions/Rotation]:');
  await p.type('@40,-20');
  assert.deepEqual([xy(last(p)), last(p).closed], [[[10, 10], [50, 10], [50, -10], [10, -10]], true]);
  await p.type('REC 0,0 D 30 20');
  await p.at(-5, 5);
  assert.deepEqual(xy(last(p)), [[0, 0], [-30, 0], [-30, 20], [0, 20]], 'the last click only says which way');
  await p.type('REC 0,0 A 200 L 10');
  await p.at(1, 1);
  assert.ok(near(measure(last(p), 'area'), 200));
  await p.type('REC E 105 0,0 @10,10');
  assert.deepEqual(zs(last(p)), [105, 105, 105, 105]);

  await p.type('POL');
  assert.equal(p.asks(), 'Enter number of sides <4>:');
  await p.type('6 0,0');
  assert.equal(p.asks(), 'Enter an option [Inscribed in circle/Circumscribed about circle] <I>:');
  await p.type('', '10');
  assert.equal(last(p).points.length, 6);
  assert.ok(last(p).points.every((q) => near(Math.hypot(q.x, q.y), 10)));
  await p.type('POL 4 0,0 C 10');
  assert.ok(last(p).points.every((q) => near(Math.hypot(q.x, q.y), 10 * Math.SQRT2)), 'its sides touch the circle');
  await p.type('POL 3 E 0,0 #10,0');
  assert.deepEqual(xy(last(p)).slice(0, 2), [[0, 0], [10, 0]]);
  assert.ok(near(last(p).points[2].y, 10 * Math.sin(Math.PI / 3)));
  await p.type('POL 2');
  assert.match(p.said('error'), /Requires an integer between 3 and 1024/);
  await p.esc();
});

test('ARC: every way of drawing one gives the arc it says', async () => {
  const p = await commandPage();
  const arc = async (line, data) => { if (data) { await p.app.runCommand('ARC', line.split(' '), data); } else await p.type(line); const o = last(p); assert.equal(o.kind, 'arc', `${line}: ${p.said()}`); return o; };
  let a = await arc('A 10,0 #0,10 #-10,0');
  assert.deepEqual([a.center.x, a.center.y, a.radius, a.start, a.end], [0, 0, 10, 0, 180]);
  a = await arc('A 10,0 C #0,0 #0,10');
  assert.deepEqual([a.radius, a.start, a.end], [10, 0, 90]);
  a = await arc('A 10,0 C #0,0 A 45');
  assert.deepEqual([a.start, a.end], [0, 45]);
  a = await arc('A 10,0 C #0,0 L 10');
  assert.deepEqual([a.start, near(a.end, 60)], [0, true]);
  a = await arc('A 0,0 E #10,0 A 180');
  assert.deepEqual([a.center.x, a.center.y, a.radius], [5, 0, 5]);
  a = await arc('A 0,0 E #10,0 R 5');
  assert.ok(near(a.radius, 5));
  a = await arc('A 0,0 E #10,0 R -10');
  assert.ok(near(a.radius, 10) && ((a.end - a.start + 360) % 360) > 180, 'a radius under 0 goes the long way round');
  a = await arc('A 0,0 E #10,0 D 90');
  assert.ok(near(a.radius, 5) && a.center.y === 0, 'it leaves straight up');
  a = await arc('A C 0,0 #10,0 #0,10');
  assert.deepEqual([a.start, a.end], [0, 90]);
  p.point(20, 0);
  a = await arc('0,0 #10,0 90', { how: 'SCA' });
  assert.deepEqual([a.center.x, a.radius, near(((a.end - a.start) + 360) % 360, 90)], [10, 10, true]);
  await p.type('A 0,0 E #10,0 R 2');
  assert.match(p.said(), /Invalid radius/);
  await p.type('A 0,0 #5,0 #10,0');
  assert.equal(p.said(), 'Invalid arc.');
});

test('CIRCLE: center and radius or diameter, 2P, 3P, and Ttr touching two things; the last radius is offered', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0], [100, 0]]), make.line('L2', [[0, 0], [0, 100]])] });
  await p.type('C');
  assert.equal(p.asks(), 'Specify center point for circle or [3P/2P/Ttr (tan tan radius)]:');
  await p.type('5,5');
  assert.equal(p.asks(), 'Specify radius of circle or [Diameter]:');
  await p.type('12');
  assert.deepEqual([last(p).center.x, last(p).center.y, last(p).radius], [5, 5, 12]);
  await p.type('C 0,0');
  assert.equal(p.asks(), 'Specify radius of circle or [Diameter] <12.0000>:');
  await p.type('D 30');
  assert.equal(last(p).radius, 15);
  await p.type('C 2P 0,0 #10,0');
  assert.deepEqual([last(p).center.x, last(p).radius], [5, 5]);
  await p.type('C 3P 10,0 #0,10 #-10,0');
  assert.deepEqual([last(p).center.x, last(p).center.y, last(p).radius], [0, 0, 10]);
  await p.type('C T');
  assert.equal(p.asks(), 'Specify point on object for first tangent of circle:');
  await p.on('obj:L1', 30, 0);
  await p.on('obj:L2', 0, 30);
  assert.equal(p.asks(), "Specify radius of circle <10.0000>:");
  await p.type('20');
  assert.deepEqual([last(p).center.x, last(p).center.y, last(p).radius], [20, 20, 20]);
  await p.type('C 0,0 -5');
  assert.equal(p.said('error'), 'Value must be positive and nonzero.');
});

test('what is drawn goes on the current layer; points and surfaces keep their own', async () => {
  const p = await commandPage({ layers: [{ name: 'C-ROAD', color: 1, linetype: 'Continuous' }] });
  await p.type('CLAYER C-ROAD', 'L 0,0 #10,0', '', 'C 0,0 5', 'PO 5,5', '', '');
  await p.esc();
  assert.deepEqual(p.objects().map((o) => [o.kind, o.layer || null]), [['line', 'C-ROAD'], ['circle', 'C-ROAD'], ['point', null]]);
});

test('TEXT asks height, rotation and its lines; MTEXT and TEXTEDIT use the small window', async () => {
  const answers = [{ text: 'R = 120 ft\nsecond line', height: 6 }, { text: 'R = 130 ft', height: 6 }, { text: '', height: 6 }];
  const seen = [];
  const p = await commandPage({ dialogs: { textEditor: async (q) => { seen.push(q); return answers.shift(); } } });
  await p.type('DT');
  assert.equal(p.asks(), 'Specify start point of text:');
  await p.type('10,10');
  assert.equal(p.asks(), 'Specify height <4.0000>:');
  await p.type('5');
  assert.equal(p.asks(), 'Specify rotation angle of text <0>:');
  await p.type('30', 'Right of way', 'second', '');
  assert.deepEqual([last(p).text, last(p).height, last(p).rotation, last(p).at.x], ['Right of way\nsecond', 5, 30, 10]);
  await p.type('MT 0,100 #50,50');
  assert.deepEqual([last(p).text, last(p).height, last(p).at.y], ['R = 120 ft\nsecond line', 6, 94], 'its top left corner is the window\'s');
  const id = last(p).id;
  await p.type('ED');
  await p.on(`obj:${id}`, 1, 95);
  assert.equal(p.object(id).text, 'R = 130 ft');
  assert.equal(seen[1].text, 'R = 120 ft\nsecond line');
  p.app.select([`obj:${id}`]);
  await p.type('ED');
  assert.match(p.said('error'), /cannot be empty/);
  assert.equal(p.object(id).text, 'R = 130 ft');
});

test('POINT: description, then elevation, one after another; each is one step for U', async () => {
  const p = await commandPage();
  await p.type('PO');
  assert.equal(p.asks(), 'Please specify a location for the new point:');
  await p.type('0,0');
  assert.equal(p.asks(), 'Enter a point description <.>:');
  await p.type('EP');
  assert.equal(p.asks(), 'Specify a point elevation <.>:');
  await p.type('101.25');
  await p.type('10,0');
  assert.equal(p.asks(), 'Enter a point description <EP>:');
  await p.type('');
  assert.equal(p.asks(), 'Specify a point elevation <101.25>:');
  await p.type('.');
  await p.at(20, 0, 99.5);
  await p.type('BC EP');
  assert.equal(p.asks(), 'Specify a point elevation <99.50>:', 'a snapped elevation is offered');
  await p.type('');
  await p.esc();
  assert.deepEqual(p.objects().map((o) => [o.at.x, o.at.z, o.description || '']), [[0, 101.25, 'EP'], [10, null, 'EP'], [20, 99.5, 'BC EP']]);
});

test('DIVIDE and MEASURE put points along a line, an arc or a curb', async () => {
  const p = await commandPage({ objects: [make.line('L1', [[0, 0, 100], [100, 0, 110]]), make.circle('C1', 0, 200, 10)] });
  await p.type('DIV');
  assert.equal(p.asks(), 'Select object to divide:');
  await p.on('obj:L1', 10, 0);
  assert.equal(p.asks(), 'Enter the number of segments:');
  await p.type('4');
  assert.deepEqual(p.objects().filter((o) => o.kind === 'point').map((o) => [o.at.x, o.at.z]), [[25, 102.5], [50, 105], [75, 107.5]]);
  await p.undo();
  await p.type('DIV C1 4');
  assert.equal(p.objects().filter((o) => o.kind === 'point').length, 4, 'a circle has one at each division');
  await p.undo();
  await p.type('ME');
  await p.on('obj:L1', 90, 0);
  assert.equal(p.asks(), 'Specify length of segment:');
  await p.type('30');
  assert.deepEqual(p.objects().filter((o) => o.kind === 'point').map((o) => o.at.x), [70, 40, 10], 'from the end nearest the pick');
});

test('CREATESURFACE: from the points and lines picked, each place once; from a grid; a point with no elevation is left out', async () => {
  const pts = [make.point('P1', 0, 0, 10), make.point('P2', 100, 0, 12), make.point('P3', 0, 100, 14), make.point('P4', 50, 50), make.line('L1', [[0, 0, 10], [100, 100, 16]])];
  assert.deepEqual(levelPoints(pts), { points: [{ x: 0, y: 0, z: 10 }, { x: 100, y: 0, z: 12 }, { x: 0, y: 100, z: 14 }, { x: 100, y: 100, z: 16 }], noLevel: 1 });
  const p = await commandPage({ objects: pts });
  await p.type('SURF O');
  assert.equal(p.asks(), 'Select objects:');
  await p.type('ALL', '');
  assert.equal(p.said('note'), '1 point has no elevation, so it was left out.');
  assert.match(p.asks(), /^Specify contour interval </);
  await p.type('2');
  assert.deepEqual([last(p).kind, last(p).points.length, last(p).interval], ['surface', 4, 2]);
  assert.equal(gridCount(200, 50), 25);
  assert.equal(gridPoints({ x: 0, y: 0 }, 20, 10, 5).length, 9);
  await p.type('SURF G 0,0 200 50 101.5 1');
  assert.deepEqual([last(p).points.length, last(p).points[0].x, last(p).points[0].z], [25, -100, 101.5]);
});

test('EDITELEVATIONS and RAISELOWERFEATURES: one point, every point, one of many, up or down; arcs in a line stay arcs', async () => {
  const p = await commandPage({ objects: [make.point('P1', 0, 0, 10), make.line('L1', [[0, 0, 1, 0.5], [10, 0, 2], [20, 0]])] });
  assert.deepEqual(pointPaths(p.object('L1')), ['points.0', 'points.1', 'points.2']);
  assert.deepEqual(everyPointOps(op, p.object('L1'), 7)[0].value[0], { x: 0, y: 0, z: 7, bulge: 0.5 });
  await p.type('LEVEL P1', '');
  assert.equal(p.asks(), 'Specify elevation of Point 1 or [None/Raise] <10.00>:');
  await p.type('12.5');
  assert.equal(p.object('P1').at.z, 12.5);
  await p.type('EDITELEVATIONS P1', '', 'N');
  assert.equal(p.object('P1').at.z, null);
  await p.type('EDITELEVATIONS L1', '');
  assert.equal(p.asks(), 'Edit elevations of Line 1 [Every point/one Point/Raise or lower] <Raise or lower>:');
  await p.type('P 3 9');
  assert.deepEqual(zs(p.object('L1')), [1, 2, 9]);
  await p.type('RAISELOWERFEATURES L1', '');
  assert.equal(p.asks(), 'Specify elevation difference <1.00>:');
  await p.type('-0.5');
  assert.deepEqual([zs(p.object('L1')), p.object('L1').points[0].bulge], [[0.5, 1.5, 8.5], 0.5]);
  assert.equal(p.said('done'), 'Lowered Line 1 by 0.5 ft');
  await p.type('EDITELEVATIONS L1', '', 'E 4');
  assert.deepEqual([zs(p.object('L1')), p.object('L1').points[0].bulge], [[4, 4, 4], 0.5]);
});
