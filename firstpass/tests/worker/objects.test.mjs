// The object changes through the store (store/change.js applyChange and undoChange on the D1 fake): each of the four
// applied then undone gives back the byte-identical project, a project from before objects keeps its text, conflicts,
// the base_seq overlap, the limits (500 objects, 1,500,000 characters, one change row) and the step names kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import { applyChange, undoChange, CHANGE_TOO_LARGE } from '../../src/worker/store/change.js';
import { CHANGED_AGAIN } from '../../src/worker/store/ops.js';
import { TOO_LARGE } from '../../public/js/app/object-ops.js';

const docText = (t, id) => t.row('SELECT doc FROM projects WHERE id = ?', id).doc;
const docOf = (t, id) => JSON.parse(docText(t, id));

async function fresh() {
  const t = await setup();
  const p = await t.newProject();
  return { t, p, ref: { id: p.id, user_id: t.alice.id }, c: p.options[0].round.center };
}
const change = (t, ref, ops, extra = {}) => applyChange(t.DB, ref, { ops, actor: 'user', ...extra });

/** Apply ops, then undo; the stored project must be byte-identical to before. */
async function roundTrip(t, ref, ops) {
  const before = docText(t, ref.id);
  const r = await change(t, ref, ops);
  assert.equal(r.ok, true, r.error);
  assert.notEqual(docText(t, ref.id), before, 'the change changed nothing');
  const u = await undoChange(t.DB, ref, { actor: 'user', seq: r.seq });
  assert.equal(u.ok, true, u.error);
  assert.equal(docText(t, ref.id), before);
  return r;
}

function grid(c, n, step, f) {
  const pts = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push({ x: c.x + i * step, y: c.y + j * step, z: f(i, j) });
  return pts;
}

test('a project from before objects keeps its text, and the first object, undone, gives it back byte for byte', async () => {
  const { t, ref, c } = await fresh();
  const before = docText(t, ref.id);
  assert.equal(before.includes('"objects"'), false);
  await roundTrip(t, ref, [{ op: 'add_object', object: { kind: 'surface', points: grid(c, 4, 10, (i, j) => 100 + i - j) } }]);
  await roundTrip(t, ref, [{ op: 'add_object', object: { kind: 'point' } }]);
  await roundTrip(t, ref, [{ op: 'set', option: 'A', path: 'icd', value: 150 }]);
  // The project as the API hands it out: no objects field until there is an object.
  const got = await t.call('GET', `/api/projects/${ref.id}`);
  assert.equal(got.status, 200);
  assert.equal('objects' in (got.json.project || got.json), false);
});

test('each of the four object changes, applied then undone, gives back the byte-identical project', async () => {
  const { t, ref, c } = await fresh();
  const first = await change(t, ref, [
    { op: 'add_object', object: { kind: 'surface', points: grid(c, 4, 10, () => 100) } },
    { op: 'add_object', object: { kind: 'line', points: [[c.x, c.y, 100], [c.x + 50, c.y, null], [c.x + 50, c.y + 40, 101.5]] }, name: 'Edge' },
    { op: 'add_object', object: { kind: 'point', at: { x: c.x + 1, y: c.y + 2, z: 98.25 } } },
  ]);
  assert.equal(first.ok, true, first.error);
  assert.equal(first.change.summary, 'Added Surface 1, Edge and Point 1');
  assert.deepEqual(Object.keys(docOf(t, ref.id)).slice(-1), ['objects']);
  const cases = [
    [{ op: 'add_object', object: { kind: 'surface' } }],
    [{ op: 'add_object', object: { kind: 'line' }, index: 0, id: 'L5', name: 'First' }],
    [{ op: 'remove_object', object: 'S1' }],
    [{ op: 'remove_object', object: 'L1' }],
    [{ op: 'remove_object', object: 'S1' }, { op: 'remove_object', object: 'L1' }, { op: 'remove_object', object: 'P1' }],
    [{ op: 'set_object', object: 'S1', path: 'points.3.z', value: 102.5 }],
    [{ op: 'set_object', object: 'S1', path: 'points.3', value: { x: c.x + 31, y: c.y - 1, z: 100 } }],
    [{ op: 'set_object', object: 'S1', path: 'interval', value: 0.25 }],
    [{ op: 'set_object', object: 'S1', path: 'name', value: 'Existing ground' }],
    [{ op: 'set_object', object: 'L1', path: 'points.1.z', value: 100.75 }],
    [{ op: 'set_object', object: 'L1', path: 'closed', value: true }],
    [{ op: 'set_object', object: 'P1', path: 'at.z', value: null }],
    [{ op: 'set_object', object: 'P1', path: 'at', value: [c.x, c.y, 1] }],
    [{ op: 'put_object', object: 'S1', value: { points: grid(c, 4, 10, () => 90), interval: 2 } }],
    [{ op: 'put_object', object: 'L1', value: { name: 'Kerb', closed: true } }],
    [{ op: 'put_object', object: 'P1', value: { at: { x: 0, y: 0, z: 0 } } }],
    [{ op: 'set_site', lat: 34.0522, lon: -118.2437 }],
    [{ op: 'add_object', object: { kind: 'point' } }, { op: 'set_object', object: 'P2', path: 'at.z', value: 5 }, { op: 'remove_object', object: 'S1' },
      { op: 'set', option: 'A', path: 'icd', value: 160 }],
  ];
  for (const ops of cases) await roundTrip(t, ref, ops);
});

test('undone in any order, the objects field goes away with the last object and the project is as it was', async () => {
  const { t, ref } = await fresh();
  const before = docText(t, ref.id);
  const a = await change(t, ref, [{ op: 'add_object', object: { kind: 'surface' } }]);
  const b = await change(t, ref, [{ op: 'add_object', object: { kind: 'line' } }]);
  assert.deepEqual(docOf(t, ref.id).objects.map((o) => o.id), ['S1', 'L1']);
  assert.equal((await undoChange(t.DB, ref, { actor: 'user', seq: a.seq })).ok, true);
  assert.deepEqual(docOf(t, ref.id).objects.map((o) => o.id), ['L1']);
  const last = await undoChange(t.DB, ref, { actor: 'user', seq: b.seq });
  assert.equal(last.ok, true);
  assert.equal(docText(t, ref.id), before);
  // The undo of an undo puts it back.
  const redo = await undoChange(t.DB, ref, { actor: 'user', seq: last.seq });
  assert.equal(redo.ok, true, redo.error);
  assert.deepEqual(docOf(t, ref.id).objects.map((o) => o.id), ['L1']);
});

test('the step names kept in the history', async () => {
  const { t, ref, c } = await fresh();
  const pts = grid(c, 4, 10, () => 100);
  const names = [
    [[{ op: 'add_object', object: { kind: 'surface', points: pts } }], 'Added Surface 1'],
    [[{ op: 'set_object', object: 'S1', path: 'points.3.z', value: 102.5 }], 'Elevation of point 4 of Surface 1 set to 102.5 ft (was 100 ft)'],
    [[{ op: 'put_object', object: 'S1', value: { points: pts.map((p, i) => (i < 12 ? { ...p, x: p.x + 2 } : { ...p, z: i === 3 ? 102.5 : p.z })) } }], 'Moved 12 points of Surface 1'],
    [[{ op: 'set_object', object: 'S1', path: 'name', value: 'Existing ground' }], 'Renamed Surface 1 to "Existing ground"'],
    [[{ op: 'add_object', object: { kind: 'point' } }, { op: 'add_object', object: { kind: 'point' } }], 'Added Point 1 and Point 2'],
    [[{ op: 'remove_object', object: 'P2' }], 'Removed Point 2'],
  ];
  for (const [ops, words] of names) {
    const r = await change(t, ref, ops);
    assert.equal(r.ok, true, r.error);
    assert.equal(r.change.summary, words);
  }
  const u = await undoChange(t.DB, ref, { actor: 'user' });
  assert.equal(u.undone.summary, 'Removed Point 2');
});

test('ids are never used twice in one change, and an undone object comes back with its own id', async () => {
  const { t, ref } = await fresh();
  const r = await change(t, ref, [
    { op: 'add_object', object: { kind: 'surface' } }, { op: 'remove_object', object: 'S1' }, { op: 'add_object', object: { kind: 'surface' } },
  ]);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(docOf(t, ref.id).objects.map((o) => o.id), ['S2']);
  const gone = await change(t, ref, [{ op: 'remove_object', object: 'S2' }]);
  await change(t, ref, [{ op: 'add_object', object: { kind: 'surface' } }]);
  assert.deepEqual(docOf(t, ref.id).objects.map((o) => o.id), ['S1']);
  // Undoing the removal of S2 puts S2 back beside the new S1.
  const u = await undoChange(t.DB, ref, { actor: 'user', seq: gone.seq });
  assert.equal(u.ok, true, u.error);
  assert.deepEqual(docOf(t, ref.id).objects.map((o) => o.id).sort(), ['S1', 'S2']);
});

test('conflicts: an undo whose object was changed again since is refused, and so is a change from an old copy that touches it', async () => {
  const { t, ref } = await fresh();
  await change(t, ref, [{ op: 'add_object', object: { kind: 'surface' } }, { op: 'add_object', object: { kind: 'point' } }]);
  const a = await change(t, ref, [{ op: 'set_object', object: 'S1', path: 'points.3.z', value: 5 }]);
  await change(t, ref, [{ op: 'set_object', object: 'S1', path: 'points.3.z', value: 6 }]);
  const u = await undoChange(t.DB, ref, { actor: 'user', seq: a.seq });
  assert.equal(u.status, 409);
  assert.equal(u.error, CHANGED_AGAIN);
  // A removed object cannot have its earlier change undone either.
  const b = await change(t, ref, [{ op: 'set_object', object: 'P1', path: 'name', value: 'Spot' }]);
  await change(t, ref, [{ op: 'remove_object', object: 'P1' }]);
  assert.equal((await undoChange(t.DB, ref, { actor: 'user', seq: b.seq })).status, 409);
  // base_seq: Claude moved a point meanwhile. The same point is refused; another point, or another object's name, is fine.
  const base = t.row('SELECT seq FROM projects WHERE id = ?', ref.id).seq;
  await applyChange(t.DB, ref, { ops: [{ op: 'set_object', object: 'S1', path: 'points.7.z', value: 3 }], actor: 'claude' });
  const clash = await change(t, ref, [{ op: 'set_object', object: 'S1', path: 'points.7', value: { x: 0, y: 0, z: 1 } }], { base_seq: base });
  assert.equal(clash.status, 409);
  assert.match(clash.error, /^That part was changed meanwhile \("Elevation of point 8 of Surface 1 set to 3 ft \(was 0 ft\)"\)\./);
  assert.equal((await change(t, ref, [{ op: 'set_object', object: 'S1', path: 'points.8.z', value: 1 }], { base_seq: base })).ok, true);
  assert.equal((await change(t, ref, [{ op: 'set_object', object: 'S1', path: 'name', value: 'Ground' }], { base_seq: base })).ok, true);
  // Placing the site moves every object, so any object change from before it is refused.
  const base2 = t.row('SELECT seq FROM projects WHERE id = ?', ref.id).seq;
  await applyChange(t.DB, ref, { ops: [{ op: 'set_site', lat: 34.0522, lon: -118.2437 }], actor: 'claude' });
  assert.equal((await change(t, ref, [{ op: 'set_object', object: 'S1', path: 'interval', value: 2 }], { base_seq: base2 })).status, 409);
});

test('limits: 2,000 objects, a project of at most 1,500,000 characters, and a change that fits in one row', async () => {
  const { t, ref, c } = await fresh();
  const forty = Array.from({ length: 40 }, (_, i) => ({ op: 'add_object', object: { kind: 'point', at: { x: c.x + i, y: c.y } } }));
  for (let k = 0; k < 50; k++) assert.equal((await change(t, ref, forty)).ok, true);
  assert.equal(docOf(t, ref.id).objects[1999].id, 'P2000');
  const over = await change(t, ref, [{ op: 'add_object', object: { kind: 'point' } }]);
  assert.equal(over.status, 400);
  assert.equal(over.error, 'A project holds at most 2,000 objects. Remove some first.');

  const { t: t2, ref: ref2 } = await fresh();
  // A surface of 5,000 points in state plane feet to 0.001 ft is about 225,000 characters.
  const big = (s) => ({ op: 'add_object', object: { kind: 'surface', points: Array.from({ length: 5000 }, (_, i) => ({
    x: 6638000.123 + (i % 70) * 7.111 + s, y: 1987000.456 + Math.floor(i / 70) * 7.333, z: 100.123 + (i % 13) * 0.111 })) } });
  // Six at once: their ops and the inverse together are more than one change row holds.
  const six = await change(t2, ref2, [0, 1, 2, 3, 4, 5].map(big));
  assert.equal(six.status, 400);
  assert.equal(six.error, CHANGE_TOO_LARGE);
  for (let s = 0; s < 6; s++) {
    const r = await change(t2, ref2, [big(s)]);
    assert.equal(r.ok, true, r.error);
  }
  assert.ok(docText(t2, ref2.id).length > 1_300_000);
  const seventh = await change(t2, ref2, [big(7)]);
  assert.equal(seventh.status, 400);
  assert.equal(seventh.error, TOO_LARGE);
  // A big change still travels through the API in one request.
  const before = docText(t2, ref2.id);
  const viaApi = await t2.call('POST', `/api/projects/${ref2.id}/changes`, { body: { ops: [{ op: 'remove_object', object: 'S6' }, { op: 'remove_object', object: 'S5' }], actor: 'user' } });
  assert.equal(viaApi.status, 200, viaApi.text.slice(0, 200));
  const back = await undoChange(t2.DB, ref2, { actor: 'user' });
  assert.equal(back.ok, true, back.error);
  assert.equal(docText(t2, ref2.id), before);
});
