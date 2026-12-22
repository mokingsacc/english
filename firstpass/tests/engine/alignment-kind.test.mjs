// The alignment as an object of the drawing (engine/kinds/alignment.js): what it keeps and refuses, what it draws, its
// grips, moves, scales, turns and mirrors, running it the other way, its measures and its property sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { kindOf, validateObject, shapeOf, measuresOf, gripsOf, boundsOf, pathInfo, getPath, setPath, snapsOf } from '../../public/js/engine/index.js';
import { propsOf } from '../../public/js/engine/objects.js';
import { layoutOf } from '../../public/js/engine/alignment.js';
import { stationStep } from '../../public/js/engine/kinds/alignment.js';

const kind = kindOf('alignment');
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what || ''} ${a} is not ${b} (within ${tol})`);
const make = (over = {}) => {
  const v = validateObject({ id: 'AL1', kind: 'alignment', name: 'Main Street', points: [{ x: 6000000, y: 2000000 }, { x: 6001000, y: 2000000, radius: 500 }, { x: 6001000, y: 2001000 }], start: 1000, speed: 35,
    profile: [{ s: 1000, z: 100 }, { s: 1900, z: 118, length: 300 }, { s: 2785, z: 100 }], ...over });
  assert.equal(v.ok, true, v.problems.join(' '));
  return v.value;
};
const m = (o) => Object.fromEntries(measuresOf(o).map((x) => [x.id, x]));

test('it keeps its points, stations, speed and profile, and refuses what cannot be built', () => {
  const o = make();
  assert.deepEqual(o.points, [{ x: 6000000, y: 2000000, z: null }, { x: 6001000, y: 2000000, z: null, radius: 500 }, { x: 6001000, y: 2001000, z: null }]);
  assert.deepEqual([o.start, o.speed, o.labels], [1000, 35, 6]);
  // A radius at an end means nothing and an elevation on a PI is not kept: elevations are the profile's.
  assert.deepEqual(make({ points: [[0, 0, 5, 40], [100, 0, 7], [200, 50]] }).points, [{ x: 0, y: 0, z: null }, { x: 100, y: 0, z: null }, { x: 200, y: 50, z: null }]);
  assert.deepEqual(make({ points: [[0, 0], [300, 0, null, 100], [300, 300]] }).points[1], { x: 300, y: 0, z: null, radius: 100 });
  const says = (over, re) => { const v = kind.validate(kind.create({ points: [[0, 0], [300, 0], [300, 300]], ...over })); assert.equal(v.ok, false); assert.match(v.problems.join(' '), re); };
  says({ points: [[0, 0], [300, 0, null, 400], [300, 300]] }, /curve at point 2 does not fit/);
  says({ points: [[0, 0]] }, /at least 2 points/);
  says({ points: [[0, 0], [1, 1, null, -4]] }, /Radius at point 2 must be a number from 0 to 1,000,000 ft/);
  says({ speed: 200 }, /Design speed/i);
  says({ speed: 5 }, /Design speed/i);
  says({ profile: [{ s: 0, z: 1 }] }, /at least 2 PVIs/);
  assert.match(kind.validate({ ...kind.create({}), color: 3 }).problems[0], /color/);
});

test('it draws its center line with true arcs, its stations, its curves and its finished line in 3D', () => {
  const o = make(), s = shapeOf(o), line = s.paths[0], ticks = s.paths.filter((p) => p.tag === 'tick'), up = s.paths.find((p) => p.tag === 'profile');
  assert.equal(line.tag, 'alignment'); assert.equal(line.verts.length, 4); near(line.verts[1].bulge, Math.tan(Math.PI / 8), 1e-9);
  // Stations 10+00 to 27+00 every 100 ft, and the two ends of the curve.
  const words = s.texts.map((t) => t.lines[0]);
  assert.equal(ticks.length, 18 + 2); assert.ok(words.includes('10+00') && words.includes('27+00'));
  assert.ok(words.includes('PC 15+00.00') && words.includes('PT 22+85.40'), words.join(' '));
  assert.ok(words.some((w) => /^R=500\.00'/.test(w)), words.join(' '));
  for (const t of s.texts) assert.ok(t.rotation <= 90 || t.rotation > 270, `text at ${t.rotation} is upside down`);
  // The finished line is on the alignment, at the profile's elevations: 118 ft at the PVI less the curve's A L / 800.
  assert.ok(up.pts.length > 30);
  const L = layoutOf(o);
  near(up.pts[0].z, 100, 1e-3); near(Math.max(...up.pts.map((p) => p.z)), 118 - ((2 + (18 / 885) * 100) * 300) / 800, 0.02);
  for (const p of up.pts) assert.ok(L.length > 0 && Number.isFinite(p.z));
  assert.equal(shapeOf(make({ labels: 0 })).texts.length, 0);
  assert.equal(shapeOf(make({ profile: [] })).paths.some((p) => p.tag === 'profile'), false);
  assert.deepEqual([stationStep(2000), stationStep(100000), stationStep(1e7)], [100, 500, 50000]);
});

test('its grips are its points and the middle of its curve, which sets the radius', () => {
  const o = make(), g = gripsOf(o);
  assert.deepEqual(g.map((x) => x.path), ['points.0', 'points.1', 'points.2', 'curve.1']);
  // The middle of the curve 100 ft from the point: R = 100 / (sqrt 2 - 1).
  const d = kind.dragGrip(o, 'curve.1', { x: 6001000 - 100 * Math.SQRT1_2, y: 2000000 + 100 * Math.SQRT1_2 });
  near(d.points[1].radius, 100 / (Math.SQRT2 - 1), 0.01);
  assert.equal(pathInfo(o, 'points.1.radius').ok, true);
  assert.equal(getPath(o, 'points.1.radius'), 500); assert.equal(getPath(o, 'points.0.radius'), 0);
  const c = JSON.parse(JSON.stringify(o)); setPath(c, 'points.1.radius', 0); assert.equal('radius' in c.points[1], false);
  // Its points have no elevation, so no path to one; a line's points have no radius.
  assert.match(pathInfo(o, 'points.1.z').error, /no part called "points\.1\.z".*points\.1\.radius/);
  assert.equal(pathInfo({ id: 'L1', kind: 'line', name: 'x', points: [{ x: 0, y: 0, z: null }, { x: 1, y: 0, z: null }], closed: false }, 'points.0.radius').ok, false);
  assert.ok(snapsOf(o).some((x) => x.kind === 'center') && snapsOf(o).filter((x) => x.kind === 'end').length === 4);
});

test('scaling, turning and mirroring keep its curves and stations right; the other way round is the same line', () => {
  const o = make(), id = (over) => ({ ...o, ...over });
  const twice = kind.transform(o, { scale: 2, point: (p) => ({ x: 6000000 + (p.x - 6000000) * 2, y: 2000000 + (p.y - 2000000) * 2, z: p.z === null ? null : p.z * 2 }) });
  assert.equal(twice.points[1].radius, 1000); near(layoutOf(id(twice)).length, layoutOf(o).length * 2, 0.01);
  assert.deepEqual(twice.profile[1], { s: 2800, z: 236, length: 600 });
  const back = kind.reverse(o), L = layoutOf(o), R = layoutOf(id(back));
  near(R.length, L.length, 1e-9); assert.equal(R.start, 1000);
  assert.deepEqual(back.points[0], { x: 6001000, y: 2001000, z: null }); assert.equal(back.points[1].radius, 500);
  near(back.profile[1].s, L.start + L.end - 1900, 0.001); assert.equal(back.profile[1].length, 300);
  assert.equal(validateObject(id(back)).ok, true);
  const again = kind.reverse(id(back)); near(again.profile[0].s, 1000, 0.002);
});

test('its measures and its property sheet', () => {
  const o = make(), v = m(o);
  near(v.length.value, 1785.398, 0.001); assert.equal(v.start.text, '10+00.00'); assert.equal(v.end.text, '27+85.40'); assert.equal(v.curves.value, 1); assert.equal(v.radius.value, 500);
  assert.equal(v.pvis.value, 3); near(v.steepest.value, 2.03, 0.01); near(v.lowest.value, 100, 1e-9);
  assert.equal(m(make({ profile: [] })).steepest.value, null);
  const rows = propsOf(o, { vertex: 1 }), row = (label) => rows.find((r) => r.label === label);
  assert.equal(row('Start Station').value, '10+00.00'); assert.equal(row('Radius').value, 500); assert.equal(row('Turns').value, 'Left');
  near(row('Delta').value, 90, 1e-9); assert.equal(row('PC Station').value, '15+00.00'); assert.equal(row('Bearing ahead').value, 'N 0°00\'00" E');
  assert.equal(propsOf(o, { vertex: 0 }).some((r) => r.label === 'Radius'), false);
  const b = boundsOf(o);
  near(b.maxX, 6001000, 0.01); near(b.minZ, 100, 1e-6);
});
