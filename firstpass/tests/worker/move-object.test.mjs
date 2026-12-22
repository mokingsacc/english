// The move_object change (public/js/app/object-ops.js, for the connector's move_objects): kept as a shift and two
// fingerprints, so moving 5,000 point surfaces fits one change row; moved and moved back gives the same JSON byte for
// byte (random rounds); the page and the server move alike; conflicts, refusals, touch keys and step names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import { applyChange, undoChange } from '../../src/worker/store/change.js';
import { resolveAndApply, applyResolved, canonicalDoc, summarize, overlaps, touchKeys, CHANGED_AGAIN, OpError } from '../../src/worker/store/ops.js';
import { applyOps } from '../../public/js/app/ops.js';
import { fingerprint, movedObject, OBJECT_OPS } from '../../public/js/app/object-ops.js';
import { sampleProject } from '../../public/js/app/sample.js';

const C = sampleProject().options[0].round.center;
const docText = (t, id) => t.row('SELECT doc FROM projects WHERE id = ?', id).doc;

/** A small random number generator, so a failing round can be run again. */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const k3 = (rand, lo, hi) => Math.round((lo + rand() * (hi - lo)) * 1000) / 1000;

function bigSurface(n, s = 0) {
  return { kind: 'surface', points: Array.from({ length: n }, (_, i) => ({
    x: 6638000.123 + (i % 70) * 7.111 + s, y: 1987000.456 + Math.floor(i / 70) * 7.333, z: 100.123 + (i % 13) * 0.111 })) };
}

function withObjects(rand) {
  const pts = (n, nullZ) => Array.from({ length: n }, () => ({ x: k3(rand, C.x - 500, C.x + 500), y: k3(rand, C.y - 500, C.y + 500), z: nullZ && rand() < 0.4 ? null : k3(rand, -50, 300) }));
  const r = resolveAndApply(canonicalDoc(sampleProject()), [
    { op: 'add_object', object: { kind: 'surface', points: pts(30, false) } },
    { op: 'add_object', object: { kind: 'line', points: pts(6, true), closed: rand() < 0.5 } },
    { op: 'add_object', object: { kind: 'point', at: { x: k3(rand, C.x - 9, C.x + 9), y: k3(rand, C.y - 9, C.y + 9), z: rand() < 0.5 ? null : k3(rand, 0, 10) } } },
  ]);
  return r.doc;
}

test('move_object is one of the object changes, on the page and on the server', () => {
  assert.ok(OBJECT_OPS.includes('move_object'));
  const doc = withObjects(rng(1));
  const ops = [{ op: 'move_object', object: 'S1', dx: 12.5, dy: -3, dz: 1.25 }, { op: 'move_object', object: 'P1', dx: 12.5, dy: -3, dz: 1.25 }];
  const server = canonicalDoc(resolveAndApply(doc, ops).doc);
  const page = canonicalDoc(applyOps({ ...doc, id: 'p_x', seq: 1 }, ops));
  assert.equal(JSON.stringify(page), JSON.stringify(server));
  assert.equal(server.objects[0].points[0].x, Math.round((doc.objects[0].points[0].x + 12.5) * 1000) / 1000);
});

test('moved and moved back gives the same JSON byte for byte (200 random rounds)', () => {
  const rand = rng(20261202);
  for (let round = 0; round < 200; round++) {
    const doc = withObjects(rand);
    const before = JSON.stringify(doc);
    const id = ['S1', 'L1', 'P1'][round % 3];
    const raw = { op: 'move_object', object: id, dx: k3(rand, -5000, 5000), dy: k3(rand, -5000, 5000), dz: k3(rand, -40, 40) };
    const r = resolveAndApply(doc, [raw]);
    if (!r.ops.length) continue;   // a point with no level moved only up or down
    assert.notEqual(JSON.stringify(r.doc), before, `round ${round}`);
    assert.equal(JSON.stringify(applyResolved(r.doc, r.inverse)), before, `round ${round}: ${JSON.stringify(raw)}`);
    // The undo of the undo moves it again, to the same text.
    const again = applyResolved(applyResolved(r.doc, r.inverse), r.ops);
    assert.equal(JSON.stringify(again), JSON.stringify(r.doc), `round ${round}`);
  }
});

test('stored small: three 5,000 point surfaces and two more objects move in one change, and undo gives back the same text', async () => {
  const t = await setup();
  const p = await t.newProject();
  const ref = { id: p.id, user_id: t.alice.id };
  for (let s = 0; s < 3; s++) assert.equal((await applyChange(t.DB, ref, { ops: [{ op: 'add_object', object: bigSurface(5000, s * 600), name: `Big ${s + 1}` }], actor: 'user' })).ok, true);
  await applyChange(t.DB, ref, { ops: [{ op: 'add_object', object: { kind: 'line', points: [[C.x, C.y, null], [C.x + 5, C.y, null]] } },
    { op: 'add_object', object: { kind: 'point', at: { x: C.x, y: C.y, z: 3 } } }], actor: 'user' });
  const before = docText(t, p.id);
  const ids = ['S1', 'S2', 'S3', 'L1', 'P1'];
  const r = await applyChange(t.DB, ref, { ops: ids.map(object => ({ op: 'move_object', object, dx: 10, dy: -5.5, dz: -2 })), actor: 'claude' });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.change.summary, 'Moved 5 objects: Big 1, Big 2, Big 3 and 2 more by 10 ft east, 5.5 ft south and 2 ft down');
  const row = t.row('SELECT ops, inverse FROM changes WHERE project_id = ? AND seq = ?', p.id, r.seq);
  assert.ok(row.ops.length + row.inverse.length < 2000, `${row.ops.length + row.inverse.length} bytes`);
  const moved = JSON.parse(docText(t, p.id));
  assert.equal(moved.objects[0].points[4999].z, Math.round((JSON.parse(before).objects[0].points[4999].z - 2) * 1000) / 1000);
  assert.equal(moved.objects[3].points[0].z, null, 'a level that is empty stays empty');
  const u = await undoChange(t.DB, ref, { actor: 'claude' });
  assert.equal(u.ok, true, u.error);
  assert.equal(docText(t, p.id), before);
});

test('conflicts: undoing a move after the object changed again is refused, and an old move does not apply', async () => {
  const t = await setup();
  const p = await t.newProject();
  const ref = { id: p.id, user_id: t.alice.id };
  await applyChange(t.DB, ref, { ops: [{ op: 'add_object', object: bigSurface(500) }], actor: 'user' });
  const m = await applyChange(t.DB, ref, { ops: [{ op: 'move_object', object: 'S1', dx: 3 }], actor: 'claude' });
  await applyChange(t.DB, ref, { ops: [{ op: 'set_object', object: 'S1', path: 'points.3.z', value: 120 }], actor: 'user' });
  const u = await undoChange(t.DB, ref, { actor: 'claude', seq: m.seq });
  assert.equal(u.status, 409);
  assert.equal(u.error, CHANGED_AGAIN);
  // A stored move whose object is no longer what it was is a conflict, never a wrong move.
  const doc = JSON.parse(docText(t, p.id));
  const stale = { op: 'move_object', object: 'S1', dx: 1, dy: 0, dz: 0, was: fingerprint({ other: true }), now: fingerprint({ other: false }) };
  assert.throws(() => applyResolved(doc, [stale]), e => e instanceof OpError && e.conflict);
  // Touch keys: the whole object, so a change to one of its points from an old copy overlaps it.
  const op = resolveAndApply(doc, [{ op: 'move_object', object: 'S1', dz: 1 }]).ops[0];
  assert.deepEqual(touchKeys(op), ['#objects/S1']);
  assert.ok(overlaps([op], [{ op: 'set_object', object: 'S1', path: 'points.7.z', value: 1, was: 0 }]));
  assert.ok(!overlaps([op], [{ op: 'set_object', object: 'S2', path: 'points.7.z', value: 1, was: 0 }]));
});

test('refusals in plain words, and moves that change nothing', () => {
  const doc = withObjects(rng(7));
  const refused = (raw) => { try { resolveAndApply(doc, [raw]); return null; } catch (e) { assert.ok(e instanceof OpError); return e.message; } };
  assert.match(refused({ op: 'move_object', object: 'S9', dx: 1 }), /^There is no object S9 in this project\. The objects are S1, L1 and P1\.$/);
  assert.equal(refused({ op: 'move_object', object: 'S1', dx: 'far' }), 'The move east (dx) must be a number in ft.');
  assert.equal(refused({ op: 'move_object', object: 'S1', dz: Infinity }), 'The move up (dz) must be a number in ft.');
  assert.match(refused({ op: 'move_object', object: 'S1', dz: 25000 }), /^Surface 1 cannot be moved there\. Elevation of point \d+ must be between -1,000 and 20,000 ft; [\d.]+ ft is outside that range\./);
  assert.equal(resolveAndApply(doc, [{ op: 'move_object', object: 'S1', dx: 0.0001 }]).ops.length, 0);
  // A line with no levels moved only up or down changes nothing; moved sideways, its levels stay empty.
  const flat = resolveAndApply(canonicalDoc(sampleProject()), [{ op: 'add_object', object: { kind: 'line', points: [[C.x, C.y, null], [C.x + 5, C.y, null]] } }]).doc;
  assert.equal(resolveAndApply(flat, [{ op: 'move_object', object: 'L1', dz: 3 }]).ops.length, 0);
  const side = resolveAndApply(flat, [{ op: 'move_object', object: 'L1', dx: 2, dz: 3 }]);
  assert.equal(side.ops[0].dz, 0);
  assert.deepEqual(side.doc.objects[0].points[1], { x: Math.round((C.x + 7) * 1000) / 1000, y: C.y, z: null });
  assert.equal(movedObject({ id: 'Q1', kind: 'nothing' }, { dx: 1, dy: 0, dz: 0 }), null);
});

test('step names: one object, several, raised and lowered', () => {
  const doc = withObjects(rng(3));
  const words = (ops) => summarize(doc, resolveAndApply(doc, ops).ops);
  assert.equal(words([{ op: 'move_object', object: 'S1', dz: -2 }]), 'Lowered Surface 1 by 2 ft');
  assert.equal(words([{ op: 'move_object', object: 'S1', dz: 0.5 }]), 'Raised Surface 1 by 0.5 ft');
  assert.equal(words([{ op: 'move_object', object: 'S1', dx: -10, dy: 5 }]), 'Moved Surface 1 by 10 ft west and 5 ft north');
  assert.equal(words([{ op: 'move_object', object: 'S1', dx: 4 }, { op: 'move_object', object: 'L1', dx: 4 }]), 'Moved Surface 1 and Polyline 1 by 4 ft east');
  assert.match(words([{ op: 'move_object', object: 'S1', dx: 4 }, { op: 'move_object', object: 'L1', dx: 5 }]), /^Moved Surface 1 by 4 ft east and 1 more change$/);
  // The page names it the same way.
  const page = applyOps({ ...doc, id: 'p', seq: 1 }, [{ op: 'move_object', object: 'S1', dz: -2 }]);
  assert.equal(page.objects[0].points[0].z, Math.round((doc.objects[0].points[0].z - 2) * 1000) / 1000);
});
