// The object changes on the page (public/js/app/ops.js over app/object-ops.js) kept in step with the server's
// (src/worker/store/ops.js): the same project, the same refusals, the same step names, the site moving objects with the
// drawing, and the resolved ops' exact inverses, conflicts, touch keys and words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { op, applyOps, OpRefused, sameDrawing, describe, MAX_OBJECTS } from '../../public/js/app/ops.js';
import {
  resolveObjectOp, applyObjectOp, invertObjectOp, objectTouchKeys, objectSummary, OBJECT_LIMITS, TOO_LARGE,
} from '../../public/js/app/object-ops.js';
import { sampleProject } from '../../public/js/app/sample.js';
import { resolveAndApply, applyResolved, canonicalDoc, summarize, overlaps } from '../../src/worker/store/ops.js';

const project = () => ({ ...sampleProject(), id: 'p_test', seq: 3 });
const serverApply = (doc, ops) => canonicalDoc(resolveAndApply(canonicalDoc(doc), ops).doc);
const pageApply = (doc, ops) => canonicalDoc(applyOps(doc, ops));
const serverWords = (doc, ops) => summarize(canonicalDoc(doc), resolveAndApply(canonicalDoc(doc), ops).ops);
const C = () => project().options[0].round.center;

function grid(n, step, f, at = C()) {
  const pts = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push({ x: at.x + i * step, y: at.y + j * step, z: f(i, j) });
  return pts;
}
const surfaceSpec = (n = 4, f = () => 100) => ({ kind: 'surface', points: grid(n, 10, f) });
const withObjects = () => applyOps(project(), [
  op.addObject(surfaceSpec(4, (i, j) => 100 + i + j / 2), { name: 'Existing ground' }),
  op.addObject({ kind: 'line', points: [[C().x, C().y, 100], [C().x + 50, C().y, 101], [C().x + 50, C().y + 40, null]] }),
  op.addObject({ kind: 'point', at: { x: C().x + 5, y: C().y + 5, z: 98.25 } }, { name: 'Spot level' }),
]);

test('the builders make the ops the server reads', () => {
  assert.deepEqual(op.addObject({ kind: 'point' }), { op: 'add_object', object: { kind: 'point' } });
  assert.deepEqual(op.addObject({ kind: 'line' }, { id: 'L4', name: 'Edge', index: 0, near: { x: 1, y: 2 } }),
    { op: 'add_object', object: { kind: 'line' }, id: 'L4', name: 'Edge', index: 0, near: { x: 1, y: 2 } });
  assert.deepEqual(op.removeObject('S1'), { op: 'remove_object', object: 'S1' });
  assert.deepEqual(op.setObject('S1', 'points.3.z', 102.5), { op: 'set_object', object: 'S1', path: 'points.3.z', value: 102.5 });
  assert.deepEqual(op.putObject('S1', { interval: 2 }), { op: 'put_object', object: 'S1', value: { interval: 2 } });
  assert.equal(MAX_OBJECTS, 2000);
});

test('objects are added with the next id of their kind, a name, and their fields checked; the list sits last', () => {
  const p = withObjects();
  assert.deepEqual(p.objects.map((o) => [o.id, o.kind, o.name]), [['S1', 'surface', 'Existing ground'], ['L1', 'line', 'Polyline 1'], ['P1', 'point', 'Spot level']]);
  assert.deepEqual(Object.keys(canonicalDoc(p)).slice(-1), ['objects']);
  assert.equal(p.objects[0].interval, 1);
  assert.equal(p.objects[1].closed, false);
  assert.equal(p.objects[1].points[2].z, null);
  // Defaults go where the drawing is: the first option's center, or near when given.
  const q = applyOps(p, [op.addObject({ kind: 'point' }), op.addObject({ kind: 'surface' }, { near: { x: 10, y: 20 } })]);
  assert.deepEqual(q.objects[3], { id: 'P2', kind: 'point', name: 'Point 2', at: { x: C().x, y: C().y, z: null } });
  assert.equal(q.objects[4].id, 'S2');
  assert.deepEqual(q.objects[4].points[12], { x: 10, y: 20, z: 0 });
  // An id given, a place in the list, and the next id after the highest in use.
  const r = applyOps(p, [op.addObject({ kind: 'surface' }, { id: 'S7', index: 0 }), op.addObject({ kind: 'surface' })]);
  assert.deepEqual(r.objects.map((o) => o.id), ['S7', 'S1', 'L1', 'P1', 'S8']);
  // Removing the last object takes the list away, so the project reads as it did before objects.
  const back = applyOps(p, [op.removeObject('S1'), op.removeObject('L1'), op.removeObject('P1')]);
  assert.equal('objects' in canonicalDoc(back), false);
  assert.ok(sameDrawing(back, project()));
  assert.ok(sameDrawing(project(), { ...project(), objects: [] }));
  assert.ok(!sameDrawing(p, project()));
});

test('page and server give the same project for the same object changes', () => {
  const p = withObjects();
  const sequences = [
    [op.addObject(surfaceSpec(5, (i) => 90 + i * 0.37))],
    [op.addObject({ kind: 'line', points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], closed: false }, { id: 'L9', name: 'Curb', index: 1 })],
    [op.addObject({ kind: 'point' }), op.setObject('P2', 'at.z', 12)],
    [op.setObject('S1', 'points.3.z', 102.5)],
    [op.setObject('S1', 'points.3', { x: C().x + 31, y: C().y + 1, z: 99 })],
    [op.setObject('S1', 'points.3.x', C().x + 30.0004)],
    [op.setObject('S1', 'interval', 0.5)],
    [op.setObject('S1', 'name', 'Ground before')],
    [op.setObject('L1', 'closed', true)],
    [op.setObject('L1', 'points', [[0, 0, null], [10, 0, null]])],
    [op.setObject('L1', 'points.2.z', 103)],
    [op.setObject('P1', 'at', [C().x, C().y, null])],
    [op.setObject('P1', 'at.z', null)],
    [op.putObject('S1', { interval: 2 })],
    [op.putObject('L1', { name: 'Edge of pavement', closed: true })],
    [op.putObject('S1', { points: grid(4, 10, () => 50) })],
    [op.removeObject('L1')],
    [op.removeObject('S1'), op.addObject({ kind: 'surface' })],
    [op.addObject({ kind: 'surface' }), op.addObject({ kind: 'surface' }), op.removeObject('S2')],
    [op.setSite(34.0522, -118.2437)],
    [op.setSite(34.0522, -118.2437), op.addObject({ kind: 'point' })],
    [op.set('A', 'icd', 150), op.setObject('S1', 'points.0.z', 99)],
  ];
  for (const ops of sequences) {
    assert.deepEqual(pageApply(p, ops), serverApply(p, ops), JSON.stringify(ops).slice(0, 120));
  }
});

test('page and server refuse the same object changes, in plain words that say what there is', () => {
  const p = withObjects();
  const refused = [
    [[op.addObject({ kind: 'cloud' })], 'There is no kind of object called "cloud". The kinds are point, line, arc, circle, text, surface and alignment.'],
    [[op.addObject({})], 'Say what kind of object to add: point, line, arc, circle, text, surface or alignment.'],
    [[op.addObject('surface')], 'Give the new object as object, with its kind (point, line, arc, circle, text, surface or alignment) and its fields.'],
    [[op.addObject({ kind: 'surface' }, { id: 'L3' })], 'An id for a surface is S and a number, such as S1.'],
    [[op.addObject({ kind: 'surface' }, { id: 'S1' })], 'There is already an object S1. Give the new one another id, or leave the id out.'],
    [[op.removeObject('S1'), op.addObject({ kind: 'surface' }, { id: 'S1' })], 'S1 is used earlier in this change. Give the new object another id, or leave the id out.'],
    [[op.addObject({ kind: 'point' }, { name: ' ' })], 'An object name cannot be empty.'],
    [[op.addObject({ kind: 'line', width: 3 })], 'Polyline 2 cannot be added. A polyline has no field called "width". Its fields are points, closed and use.'],
    [[op.addObject({ kind: 'point' }, { index: 9 })], 'The place of the new object must be a whole number from 0 to 3.'],
    [[op.addObject({ kind: 'surface', points: [{ x: 0, y: 0, z: 1 }] })], 'Surface 2 cannot be added. A surface needs at least 3 points; this one has 1.'],
    [[op.removeObject('S9')], 'There is no object S9 in this project. The objects are S1, L1 and P1.'],
    [[op.removeObject()], 'Say which object: its id, such as S1.'],
    [[op.setObject('S1', 'points.16.z', 1)], 'There is no points.16: Existing ground has 16 points, points.0 to points.15.'],
    [[op.setObject('S1', 'color', 1)], 'Existing ground has no part called "color". Its parts are name, layer, points (one point is points.0, its elevation points.0.z), interval, use, boundary (one point is boundary.1) and longest. Points count from 0.'],
    [[op.setObject('S1', 'points.3.z', null)], 'Existing ground cannot take that. Elevation of point 4 must be a number in ft. Every point of a surface needs an elevation.'],
    [[op.setObject('S1', 'points.3.z', 25000)], 'Existing ground cannot take that. Elevation of point 4 must be between -1,000 and 20,000 ft; 25000 ft is outside that range.'],
    [[op.setObject('S1', 'interval', 500)], 'Existing ground cannot take that. Contour interval of the surface must be between 0.1 and 100 ft; 500 ft is outside that range.'],
    [[op.setObject('S1', 'name')], 'Give the new value for name of Existing ground in value.'],
    [[op.setObject('L1', 'closed', 'yes')], 'Polyline 1 cannot take that. Closed of the polyline must be true or false.'],
    [[op.putObject('S1', { kind: 'line' })], 'Existing ground is a surface and cannot become a line. Remove it and add a new one instead.'],
    [[op.putObject('S1', { id: 'S2' })], 'An object keeps its id: S1 cannot become S2.'],
    [[op.putObject('S1', { color: 'red' })], 'Existing ground cannot take that. A surface has no field called "color". Its fields are points, interval, use, boundary and longest.'],
    [[op.putObject('S1', 7)], 'Give the new fields of Existing ground in value.'],
  ];
  for (const [ops, words] of refused) {
    let said = null;
    try { applyOps(p, ops); } catch (e) { assert.ok(e instanceof OpRefused, e.message); said = e.message; }
    assert.ok(said, `the page took ${JSON.stringify(ops)}`);
    if (typeof words === 'string') assert.equal(said, words); else assert.match(said, words);
    assert.doesNotMatch(said, /->|=>|[<>]|undefined|null|\[object/);
    assert.throws(() => resolveAndApply(canonicalDoc(p), ops), (e) => e.message === said, `server: ${JSON.stringify(ops)}`);
  }
});

test('limits: 2,000 objects, and a project too large to keep is refused on the page before it is sent', () => {
  let p = project();
  const many = [];
  for (let i = 0; i < 100; i++) many.push(op.addObject({ kind: 'point', at: { x: i, y: 0 } }));
  for (let k = 0; k < 20; k++) p = applyOps(p, many);
  assert.equal(p.objects.length, 2000);
  assert.equal(p.objects[1999].id, 'P2000');
  const msg = 'A project holds at most 2,000 objects. Remove some first.';
  assert.throws(() => applyOps(p, [op.addObject({ kind: 'point' })]), (e) => e.message === msg);
  assert.throws(() => resolveAndApply(canonicalDoc(p), [op.addObject({ kind: 'point' })]), (e) => e.message === msg);
  // A surface of 5,000 points in state plane feet to 0.001 ft is about 225,000 characters: the seventh is one too many.
  const big = (s) => ({ kind: 'surface', points: Array.from({ length: 5000 }, (_, i) => ({ x: 6638000.123 + (i % 70) * 7.111 + s, y: 1987000.456 + Math.floor(i / 70) * 7.333, z: 100.123 + (i % 13) * 0.111 })) });
  let q = project();
  for (let s = 0; s < 6; s++) q = applyOps(q, [op.addObject(big(s))]);
  assert.ok(JSON.stringify(q).length < OBJECT_LIMITS.docChars);
  assert.throws(() => applyOps(q, [op.addObject(big(9))]), (e) => e.message === TOO_LARGE);
});

test('the page names an object change in the words the server keeps', () => {
  const p = withObjects();
  const cases = [
    [[op.addObject({ kind: 'surface' })], 'Added Surface 2'],
    [[op.addObject({ kind: 'surface' }), op.addObject({ kind: 'line' })], 'Added Surface 2 and Line 2'],
    [[1, 2, 3, 4, 5].map(() => op.addObject({ kind: 'point' })), 'Added 5 objects: Point 2, Point 3, Point 4 and 2 more'],
    [[op.removeObject('L1')], 'Removed Polyline 1'],
    [[op.removeObject('L1'), op.removeObject('P1')], 'Removed Polyline 1 and Spot level'],
    [[op.setObject('S1', 'points.3.z', 102.5)], 'Elevation of point 4 of Existing ground set to 102.5 ft (was 103 ft)'],
    [[op.setObject('L1', 'points.2.z', 7)], 'Elevation of point 3 of Polyline 1 set to 7 ft (had none)'],
    [[op.setObject('L1', 'points.0.z', null)], 'Elevation of point 1 of Polyline 1 taken away (was 100 ft)'],
    [[op.setObject('S1', 'points.3.x', C().x + 40)], `Easting of point 4 of Existing ground set to ${C().x + 40} ft (was ${C().x + 30} ft)`],
    [[op.setObject('S1', 'points.3', { x: C().x + 33, y: C().y + 4, z: 103 })], 'Moved point 4 of Existing ground by 5 ft'],
    [[op.setObject('P1', 'at', { x: C().x + 5, y: C().y + 5, z: 99 })], 'Elevation of Spot level set to 99 ft (was 98.25 ft)'],
    [[op.setObject('P1', 'at.z', 99)], 'Elevation of Spot level set to 99 ft (was 98.25 ft)'],
    [[op.setObject('S1', 'name', 'Ground')], 'Renamed Existing ground to "Ground"'],
    [[op.setObject('S1', 'interval', 0.5)], 'Contour interval of Existing ground set to 0.5 ft (was 1 ft)'],
    [[op.setObject('L1', 'closed', true)], 'Closed Polyline 1'],
    [[op.putObject('L1', { closed: true })], 'Closed Polyline 1'],
    [[op.putObject('S1', { points: withObjects().objects[0].points.map((q, i) => (i < 12 ? { ...q, x: q.x + 1 } : q)) })], 'Moved 12 points of Existing ground'],
    [[op.putObject('S1', { points: withObjects().objects[0].points.map((q, i) => (i < 3 ? { ...q, z: q.z + 1 } : q)) })], 'Changed the elevation of 3 points of Existing ground'],
    [[op.putObject('S1', { points: withObjects().objects[0].points.slice(0, 10) })], 'Took 6 points out of Existing ground'],
    [[op.putObject('S1', { points: withObjects().objects[0].points.map((q) => ({ x: q.x + 10, y: q.y - 5, z: q.z })) })], 'Moved Existing ground by 10 ft east and 5 ft south'],
    [[op.putObject('S1', { points: withObjects().objects[0].points.map((q) => ({ ...q, z: q.z - 2 })) })], 'Lowered Existing ground by 2 ft'],
    [[op.putObject('S1', { points: withObjects().objects[0].points.map((q) => ({ ...q, z: q.z - 2 })), name: 'Lower' })], 'Lowered Existing ground by 2 ft, and renamed it "Lower"'],
    [[op.putObject('S1', { interval: 2, name: 'Ground' })], 'Contour interval of Existing ground set to 2 ft (was 1 ft), and renamed it "Ground"'],
    [[op.putObject('L1', { closed: true, points: [[0, 0, null], [5, 0, null], [5, 5, null]] })], 'Moved 3 points of Polyline 1, and 1 more change to it'],
    [[op.setObject('S1', 'points.0.z', 99), op.setObject('S1', 'points.1.z', 99)], 'Elevation of point 1 of Existing ground set to 99 ft (was 100 ft) and 1 more change'],
  ];
  for (const [ops, words] of cases) {
    assert.equal(serverWords(p, ops), words, JSON.stringify(ops).slice(0, 100));
    assert.equal(describe(p, ops), words);
  }
  assert.equal(describe(p, [op.setObject('S1', 'interval', 1)]), 'Nothing changed');
});

test('placing the drawing on a site moves every object with it, and the move back gives the same numbers', () => {
  const p = withObjects();
  const la = applyOps(p, [op.setSite(34.0522, -118.2437)]);
  const dx = la.options[0].round.center.x - p.options[0].round.center.x;
  const dy = la.options[0].round.center.y - p.options[0].round.center.y;
  for (let k = 0; k < p.objects.length; k++) {
    const a = p.objects[k], b = la.objects[k];
    const pa = a.points || [a.at], pb = b.points || [b.at];
    pa.forEach((q, i) => {
      assert.ok(Math.abs(pb[i].x - q.x - dx) < 1e-6 && Math.abs(pb[i].y - q.y - dy) < 1e-6);
      assert.equal(pb[i].z, q.z);
    });
  }
  // On the server: the resolved op carries the shift, touches every object, and its inverse gives back the same JSON.
  const r = resolveAndApply(canonicalDoc(p), [op.setSite(34.0522, -118.2437)]);
  assert.ok(r.ops[0].shift);
  assert.ok(overlaps(r.ops, [{ op: 'set_object', object: 'P1', path: 'at.z', value: 1, was: 2 }]));
  assert.equal(JSON.stringify(applyResolved(r.doc, r.inverse)), JSON.stringify(canonicalDoc(p)));
  // Without objects the op is as it was before objects.
  const plain = resolveAndApply(canonicalDoc(project()), [op.setSite(34.0522, -118.2437)]);
  assert.equal('shift' in plain.ops[0], false);
});

test('resolved ops: exact inverses, conflicts when the drawing no longer holds was, and touch keys', () => {
  const doc = canonicalDoc(withObjects());
  const before = JSON.stringify(doc);
  const raws = [
    op.addObject({ kind: 'line' }, { index: 1 }), op.removeObject('L1'), op.setObject('S1', 'points.3.z', 102.5),
    op.setObject('P1', 'at.z', null), op.putObject('S1', { interval: 5, name: 'X' }), op.setObject('L1', 'name', 'Edge'),
  ];
  for (const raw of raws) {
    const r = resolveObjectOp(doc, raw);
    assert.equal(r.ok, true, r.error);
    const [o] = r.ops;
    const work = JSON.parse(before);
    assert.equal(applyObjectOp(work, o), null);
    assert.notEqual(JSON.stringify(work), before);
    // Applied twice, the second finds the drawing changed.
    assert.deepEqual(applyObjectOp(JSON.parse(JSON.stringify(work)), o), { conflict: true }, raw.op);
    assert.equal(applyObjectOp(work, invertObjectOp(o)), null);
    assert.equal(JSON.stringify(work), before);
  }
  // Another hand changed the object first.
  const set = resolveObjectOp(doc, op.setObject('S1', 'points.3.z', 102.5)).ops[0];
  const moved = JSON.parse(before);
  moved.objects[0].points[3].z = 101;
  assert.deepEqual(applyObjectOp(moved, set), { conflict: true });
  const put = resolveObjectOp(doc, op.putObject('S1', { interval: 5 })).ops[0];
  assert.deepEqual(applyObjectOp(moved, put), { conflict: true });
  const gone = JSON.parse(before);
  gone.objects.splice(0, 1);
  assert.deepEqual(applyObjectOp(gone, set), { conflict: true });
  assert.deepEqual(applyObjectOp(gone, { op: 'add_object', object: doc.objects[1], index: 0 }), { conflict: true });
  assert.deepEqual(applyObjectOp(gone, { op: 'nope' }), { conflict: true });
  // Touch keys: one object, or one part of it; parts that overlap and parts that do not.
  assert.deepEqual(objectTouchKeys(set), ['#objects/S1/points.3.z']);
  assert.deepEqual(objectTouchKeys(put), ['#objects/S1']);
  const key = (path) => [{ op: 'set_object', object: 'S1', path, value: 1, was: 0 }];
  assert.ok(overlaps(key('points.3.z'), key('points')));
  assert.ok(overlaps(key('points.3.z'), key('points.3')));
  assert.ok(!overlaps(key('points.3.z'), key('points.30.z')));
  assert.ok(!overlaps(key('points.3.z'), key('name')));
  assert.ok(overlaps(key('name'), [put]));
  assert.ok(!overlaps(key('name'), [{ op: 'set_object', object: 'S10', path: 'name', value: 1, was: 0 }]));
  assert.ok(!overlaps(key('name'), [{ op: 'set', option: 'A', path: 'icd', value: 1, was: 0 }]));
  assert.equal(objectSummary(doc, []), 'Nothing changed');
});

test('an alignment given another start station takes its profile with it, in one step', () => {
  const road = { id: 'AL1', kind: 'alignment', name: 'Main St', start: 0, speed: 35, points: [{ x: 6000000, y: 2000000 }, { x: 6000900, y: 2000000 }], profile: [{ s: 0, z: 300 }, { s: 400.5, z: 306, length: 150 }, { s: 900, z: 302 }] };
  const doc = applyOps(sampleProject(), [op.addObject(road)]), next = applyOps(doc, [op.setObject('AL1', 'start', 1000.25)]).objects.find((o) => o.id === 'AL1');
  assert.equal(next.start, 1000.25);
  assert.deepEqual(next.profile, [{ s: 1000.25, z: 300 }, { s: 1400.75, z: 306, length: 150 }, { s: 1900.25, z: 302 }]);
  const plain = applyOps(sampleProject(), [op.addObject({ ...road, profile: [] })]);
  assert.equal(resolveObjectOp(plain, op.setObject('AL1', 'start', 50)).ops.length, 1);
});
