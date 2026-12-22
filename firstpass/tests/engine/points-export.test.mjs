// The point file (public/js/engine/export/points.js): her points under their numbers and the roundabout's layout points after them,
// each where the drawing has it and at the finished surface's own level there; the orders of the columns; what the check
// refuses; and the file read back by the page's own reader (engine/import/points-file.js) as the points that went in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toPoints, layoutPoints, checkPoints, pointsRefusal, POINT_ORDERS } from '../../public/js/engine/export/points.js';
import { readPoints } from '../../public/js/engine/import/points-file.js';
import { evaluate } from '../../public/js/engine/index.js';
import { sampleProject } from '../../public/js/app/sample.js';
import { sample } from '../../public/js/engine/tin.js';

const project = sampleProject(), round = project.options[0].round, C = round.center, near = (a, b, t, w = '') => assert.ok(Math.abs(a - b) <= t, `${w} ${a} is not within ${t} of ${b}`);
const level = (x, y) => 312 + 0.012 * (x - C.x) - 0.008 * (y - C.y);
const ground = { id: 'S1', kind: 'surface', name: 'EG', use: 'ground', interval: 1, points: Array.from({ length: 289 }, (_, i) => { const x = C.x + ((i % 17) - 8) * 70, y = C.y + (Math.floor(i / 17) - 8) * 70; return { x, y, z: Math.round(level(x, y) * 1000) / 1000 }; }) };
const mine = [{ id: 'P12', kind: 'point', name: 'Point 12', at: { x: C.x + 10.1234, y: C.y - 4, z: 311.98 }, description: 'EP, north side' }, { id: 'P7', kind: 'point', name: 'Point 7', at: { x: C.x, y: C.y + 1, z: null } }];
const whole = evaluate(round, {}, { objects: [ground], grading: true }), flat = evaluate(round, {}, { grading: true });
const rows = (t) => t.trimEnd().split('\r\n').map((l) => l.split(','));

test('her points keep their numbers, and the layout points follow from the next thousand at the finished surface\'s level', () => {
  const notes = [], t = toPoints(whole, { objects: [ground, ...mine], notes }), r = rows(t);
  assert.deepEqual(r.slice(0, 2), [['7', (C.y + 1).toFixed(4), C.x.toFixed(4), '', ''], ['12', (C.y - 4).toFixed(4), '6638905.0134', '311.980', 'EP north side']]);
  assert.deepEqual([r[2][0], r[2][4]], ['1001', 'CENTER']);
  assert.equal(r.length, 2 + 1 + 9 * 4);
  assert.deepEqual(notes, ['37 layout points of the roundabout are numbered 1001 to 1037.']);
  assert.ok(checkPoints(t).ok);
  // The entry curve starts where the drawn curb does, on its gutter line; the center is on the island's top.
  const N = whole.geometry.legs[0], pc = r.find((v) => v[4] === 'NORTH LEG ENTRY CURB PC');
  near(Number(pc[1]), N.T1.y, 1e-4); near(Number(pc[2]), N.T1.x, 1e-4);
  const gutters = whole.grading.lines.filter((l) => l.what === 'gutter').flatMap((l) => l.pts), q = gutters.reduce((a, b) => (Math.hypot(b.x - N.T1.x, b.y - N.T1.y) < Math.hypot(a.x - N.T1.x, a.y - N.T1.y) ? b : a));
  near(Number(pc[3]), q.z, 0.02, 'the gutter there');
  near(Number(r[2][3]), sample(whole.grading.mesh, C.x, C.y), 6e-4);
  for (const v of r.slice(2)) assert.ok(v[3] !== '' && Math.abs(Number(v[3]) - level(Number(v[2]), Number(v[1]))) < 6, `${v[4]} ${v[3]}`);
});

test('with no ground the layout points have no elevation, and the file says so', () => {
  const notes = [], t = toPoints(flat, { objects: [], notes });
  assert.ok(rows(t).every((v) => v[3] === ''));
  assert.match(notes[0], /They have no elevation, because there is no ground under it\./);
  assert.deepEqual(layoutPoints({ ok: false }), []);
});

test('the other orders of columns, one sort of points alone, and what cannot be made', () => {
  const at = (format, which = 'mine') => rows(toPoints(whole, { objects: mine, points: { format, which } }))[1];
  assert.deepEqual(POINT_ORDERS.map((f) => at(f)), [['12', (C.y - 4).toFixed(4), '6638905.0134', '311.980', 'EP north side'], ['12', '6638905.0134', (C.y - 4).toFixed(4), '311.980', 'EP north side'], [(C.y - 4).toFixed(4), '6638905.0134', '311.980'], ['6638905.0134', (C.y - 4).toFixed(4), '311.980']]);
  for (const f of POINT_ORDERS) assert.ok(checkPoints(toPoints(whole, { objects: mine, points: { format: f, which: 'all' } })).ok, f);
  assert.equal(rows(toPoints(whole, { objects: mine, points: { which: 'layout', format: 'PNEZD' } }))[0][0], '1001');
  const broken = evaluate({ ...round, icd: 5000 }, {}, {});
  assert.equal(pointsRefusal(whole, [], 'mine'), 'There are no points in this drawing.');
  assert.match(pointsRefusal(broken, []), /^This option cannot be built, so there is no point of it to save/);
  assert.throws(() => toPoints(broken, { objects: [] }), (e) => e.refused === true);
  const notes = [];
  assert.equal(rows(toPoints(broken, { objects: mine, notes })).length, 2, 'her own points still go out');
  assert.deepEqual(notes, ['This option cannot be built, so only your own points are in the file.']);
});

test('the check refuses a number used twice, a value that is no number and a file cut short', () => {
  const good = toPoints(whole, { objects: mine });
  assert.match(checkPoints(good.replace('\r\n12,', '\r\n7,')).problems.join(' '), /The number 7 is used twice/);
  assert.match(checkPoints(good.replace('311.980', 'NaN')).problems.join(' '), /Line 2 is not a point/);
  assert.equal(checkPoints(good.slice(0, -2)).ok, false);
  assert.equal(checkPoints('').ok, false);
});

test('the file read back by the reader of point files is the same points', () => {
  const t = toPoints(whole, { objects: [ground, ...mine] }), back = readPoints(t, { near: C });
  assert.deepEqual([back.ok, back.format, back.delimiter, back.rows.length, back.skipped.length], [true, 'PNEZD', ',', 39, 0]);
  assert.deepEqual([back.rows[1].number, back.rows[1].z, back.rows[1].description], ['12', 311.98, 'EP north side']);
  assert.equal(back.rows[0].z, null);
});
