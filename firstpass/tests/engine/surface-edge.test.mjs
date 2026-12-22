// A surface that is not everything between its points: its outer boundary, the longest side its edge may have, the loops round
// it where parts only touch, what each change is called, and a file's big surface thinned to fit a drawing (import/thin.js)
// with the difference measured against the surface it came from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triangulate, boundary, trimLong, sample, surfaceMeasures } from '../../public/js/engine/tin.js';
import { validateObject, shapeOf, measuresOf, propsOf } from '../../public/js/engine/objects.js';
import { insideOf } from '../../public/js/engine/breaklines.js';
import { groundAt } from '../../public/js/engine/ground.js';
import { fitSurface, fewer } from '../../public/js/engine/import/thin.js';
import { toLandXml } from '../../public/js/engine/export/landxml.js';
import { readLandXmlFile } from '../../public/js/engine/import/landxml-file.js';
import { resolveObjectOp, objectSummary, applyObjectOp } from '../../public/js/app/object-ops.js';
import { rng } from './helpers.mjs';

const X = 6638900, Y = 1987300, near = (a, b, tol, w = '') => assert.ok(Math.abs(a - b) <= tol, `${w} ${a} is not ${b}`);
const obj = (raw) => { const v = validateObject(raw); assert.ok(v.ok, v.problems.join(' ')); return v.value; };
/** An L of ground: a 200 ft square without its northeast quarter, a point every 20 ft. */
const ell = () => { const points = []; for (let j = 0; j <= 10; j++) for (let i = 0; i <= 10; i++) if (i <= 5 || j <= 5) points.push({ x: X + i * 20, y: Y + j * 20, z: 100 + i + 2 * j }); return points; };
const EDGE = [[0, 0], [200, 0], [200, 100], [100, 100], [100, 200], [0, 200]].map(([x, y]) => ({ x: X + x, y: Y + y }));
const surface = (more = {}) => obj({ id: 'S1', kind: 'surface', name: 'Ground', points: ell(), ...more });

test('an outer boundary keeps the surface out of ground that is not known, everywhere it is read', () => {
  const open = surface(), held = surface({ boundary: EDGE }), at = (o) => measuresOf(o).find((m) => m.id === 'planArea').value;
  near(at(open), 35000, 1);
  near(at(held), 30000, 0.01);
  assert.equal(groundAt(held)(X + 130, Y + 130), null);
  assert.notEqual(groundAt(open)(X + 130, Y + 130), null);
  near(groundAt(held)(X + 90, Y + 190), 100 + 4.5 + 19, 1e-6);
  const back = readLandXmlFile(toLandXml(null, { name: 'L', epsg: 2226, date: '2026-12-22', time: '09:30:00', objects: [held] })).surfaces[0];
  assert.equal(back.tris.length / 3, shapeOf(held).mesh.tris.length / 3);
  assert.deepEqual(propsOf(held).filter((p) => p.cat === 'Definition').map((p) => [p.label, p.value]), [['Outer boundary', '6 points'], ['Maximum triangle length', null]]);
  assert.match(validateObject({ id: 'S1', kind: 'surface', name: 'G', points: ell(), boundary: EDGE.map((p) => ({ x: p.x + 5000, y: p.y })) }).problems[0], /No ground is left/);
});

test('the longest side its edge may have takes the long triangles off the outside and leaves the inside alone', () => {
  near(measuresOf(surface({ longest: 30 })).find((m) => m.id === 'planArea').value, 30200, 1);   // the corner of the L is cut by one 28 ft side
  // A gap of 60 ft in the middle of a wide surface stays joined: only the edge is trimmed.
  const pts = [];
  for (const x of [0, 20, 40, 100, 120, 140]) for (let y = 0; y <= 100; y += 20) pts.push({ x: X + x, y: Y + y, z: 0 });
  const m = trimLong(triangulate(pts), 50);
  near(surfaceMeasures(m).planArea, 14000 - 6000, 1, 'a gap that reaches the edge opens');
  near(surfaceMeasures(trimLong(triangulate(pts), 61)).planArea, 14000, 1);
});

test('round the outside the ground is on the left; round a hole it is on the left too; parts that touch at a point stay apart', () => {
  const pts = ell(), m = triangulate(pts), area = (l) => l.reduce((a, i, k) => { const p = m.pts[i], q = m.pts[l[(k + 1) % l.length]]; return a + ((p.x - X) * (q.y - Y) - (q.x - X) * (p.y - Y)) / 2; }, 0);
  const hole = insideOf(m, [EDGE, [[21, 21], [59, 21], [59, 59], [21, 59]].map(([x, y]) => ({ x: X + x, y: Y + y }))]);
  assert.deepEqual(boundary(hole).map((l) => Math.round(area(l))).sort((a, b) => a - b), [-1600, 30000]);
  // Two squares that meet at a corner: one loop each, not one lost.
  const two = triangulate([[0, 0], [10, 0], [0, 10], [10, 10], [20, 10], [10, 20], [20, 20]].map(([x, y]) => ({ x: X + x, y: Y + y, z: 0 })));
  const kept = insideOf(two, [[[0, 0], [10, 0], [10, 10], [0, 10]], [[10, 10], [20, 10], [20, 20], [10, 20]]].map((l) => l.map(([x, y]) => ({ x: X + x, y: Y + y }))));
  assert.deepEqual(boundary(kept).map((l) => l.length), [4, 4]);
});

test('the history says what was given and taken away', () => {
  const doc = { options: [], objects: [surface()] };
  const step = (path, value) => { const r = resolveObjectOp(doc, { op: 'set_object', object: 'S1', path, value }, { ids: new Set() }); assert.ok(r.ok, r.error); const words = objectSummary(doc, r.ops); r.ops.forEach((o) => applyObjectOp(doc, o)); return words; };
  assert.equal(step('boundary', EDGE), 'Gave Ground an outer boundary');
  assert.equal(doc.objects[0].boundary.length, 6);
  assert.equal(step('boundary', null), 'Took the outer boundary of Ground away');
  assert.ok(!('boundary' in doc.objects[0]));
  assert.equal(step('longest', 60), 'Maximum triangle length of Ground set to 60 ft (had none)');
  assert.equal(step('longest', 80), 'Maximum triangle length of Ground set to 80 ft (was 60 ft)');
  assert.equal(step('longest', null), 'Maximum triangle length of Ground taken away');
});

/** A road with curbs across a hill, as a survey would give it: scattered shots, and shots along the lines of the curbs. */
function survey(n, width, seed = 3) {
  const r = rng(seed), z = (x, y) => { const d = Math.abs(y - 0.2 * x), base = 300 + 0.03 * x + 4 * Math.sin(x / 200); return d < 20 ? base - 0.02 * d : base + 0.1 + 0.02 * (d - 20.5); }, out = [];
  for (let i = 0; i < n; i++) { const x = (r() - 0.5) * width, y = (r() - 0.5) * width; out.push([X + x, Y + y, z(x, y)]); }
  for (let x = -width / 2; x < width / 2; x += 12) for (const d of [-20.5, -20, 20, 20.5]) out.push([X + x, Y + 0.2 * x + d, z(x, 0.2 * x + d)]);
  return out.map((p) => p.map((v) => Math.round(v * 1000) / 1000));
}

test('a big surface comes in as the part round the roundabout, with few enough points and the difference measured', () => {
  const pts = survey(24000, 2400), mesh = triangulate(pts.map(([x, y, z]) => ({ x, y, z }))), file = { pts: Float64Array.from(pts.flat()), tris: Uint32Array.from(mesh.tris) };
  const r = fitSurface(file, { near: { x: X, y: Y }, reach: 600, most: 2500 });
  assert.ok(r.ok, r.error);
  assert.ok(r.kept <= 2500 && r.from > 4500, `${r.kept} of ${r.from}`);
  assert.equal(r.whole, false);
  // Against the surface it came from, at places of our own: never farther off than it says, and close on average.
  const got = { ...triangulate(r.points) }, rnd = rng(11);
  let worst = 0, sum = 0;
  for (let i = 0; i < 4000; i++) { const a = rnd() * 2 * Math.PI, d = 560 * Math.sqrt(rnd()), x = X + d * Math.cos(a), y = Y + d * Math.sin(a), e = Math.abs(sample(got, x, y) - sample(mesh, x, y)); worst = Math.max(worst, e); sum += e; }
  assert.ok(worst <= r.worst + 0.25, `${worst} against ${r.worst}`);
  assert.ok(sum / 4000 < 0.03, `${sum / 4000}`);
  assert.ok(validateObject({ id: 'S1', kind: 'surface', name: 'EG', points: r.points, ...(r.boundary ? { boundary: r.boundary } : {}) }).ok);
});

test('a small surface keeps every point and its own edge; one far away is refused', () => {
  const m = triangulate(ell()), cut = insideOf(m, [EDGE]), file = { pts: Float64Array.from(ell().flatMap((p) => [p.x, p.y, p.z])), tris: Uint32Array.from(cut.tris) };
  const r = fitSurface(file, { most: 4000 });
  assert.deepEqual([r.kept, r.from, r.whole, r.holes, r.parts, r.worst], [ell().length, ell().length, true, 0, 0, 0]);
  near(measuresOf(obj({ id: 'S1', kind: 'surface', name: 'L', points: r.points, boundary: r.boundary })).find((q) => q.id === 'planArea').value, 30000, 0.01);
  assert.equal(fitSurface(file, { near: { x: 0, y: 0 }, reach: 600 }).far, true);
  assert.deepEqual(fewer([[0, 0], [5, 0.001], [10, 0], [10, 10], [5, 10.4], [0, 10]].map(([x, y]) => ({ x, y })), 0.1).length, 5);
});
