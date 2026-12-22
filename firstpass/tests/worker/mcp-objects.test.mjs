// The connector's object tools (docs/design.md, Phase 2, Claude's tools): add_objects, change_objects, remove_objects,
// get_objects, move_objects, new_project and change_legs, and get_project and export_link as they now are. Each tool
// with good and bad input, its limits, and undo after each write giving back the stored project byte for byte. The tool
// descriptions are built from the kinds registry: a fake kind registered here is offered to Claude and works through
// every tool with no edit to the connector.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import { KINDS } from '../../src/worker/engine.js';
import { EXPORTS } from '../../public/js/engine/export/index.js';
import { cleanPoint, cleanNumber, unknownFields, nearOf, objectOf } from '../../public/js/engine/kinds/fields.js';
import { CHANGE_TOO_LARGE } from '../../src/worker/store/change.js';
import { TOO_LARGE } from '../../public/js/app/object-ops.js';
import { INSTRUCTIONS, INSTRUCTIONS_MAX } from '../../src/worker/mcp/instructions.js';
import { LIST_MAX } from '../../src/worker/mcp/registry.js';

const r3 = v => Math.round(v * 1000) / 1000;
const docText = (t, id) => t.row('SELECT doc FROM projects WHERE id = ?', id).doc;
const docOf = (t, id) => JSON.parse(docText(t, id));
const listed = async (t, name) => (await t.mcp('tools/list')).json.result.tools.find(x => x.name === name);

async function fresh() {
  const t = await setup();
  const p = await t.newProject();
  return { t, p, c: p.options[0].round.center };
}

/** A grid of n by n points, step ft apart from (x0, y0), level f(x, y), as [x, y, z]. */
function grid(x0, y0, n, step, f) {
  const pts = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = r3(x0 + i * step), y = r3(y0 + j * step); pts.push([x, y, r3(f(x, y))]); }
  return pts;
}
/** A surface of n points in state plane feet, about 225,000 characters at 5,000 points. */
const bigSurface = (n, s = 0) => ({ kind: 'surface', points: Array.from({ length: n }, (_, i) => [6638000.123 + (i % 70) * 7.111 + s, 1987000.456 + Math.floor(i / 70) * 7.333, 100.123 + (i % 13) * 0.111]) });

/** Undo through the connector; the stored project must be the text it was. */
async function undoBack(t, id, before) {
  const u = await t.tool('undo', { project: id });
  assert.equal(u.isError, false, u.summary);
  assert.equal(docText(t, id), before);
  return u;
}

/** Three objects: a surface, a closed line and a point, with names. */
async function threeObjects(t, c) {
  const r = await t.tool('add_objects', { reason: 'Three to work on', objects: [
    { kind: 'surface', name: 'Ground', points: grid(c.x, c.y, 4, 10, () => 100) },
    { kind: 'line', name: 'Edge', closed: true, points: [[c.x, c.y, 100], [c.x + 50, c.y, null], [c.x + 50, c.y + 40, 101.5]] },
    { kind: 'point', name: 'Spot', at: { x: c.x + 1, y: c.y + 2, z: 98.25 } },
  ] });
  assert.equal(r.isError, false, r.summary);
  return r;
}

test('the object tools are built from the kinds registry: every kind with its describe text and fields, every path', async () => {
  const t = await setup();
  const add = await listed(t, 'add_objects');
  const item = add.inputSchema.properties.objects.items;
  assert.deepEqual(item.properties.kind.enum, KINDS.map(k => k.kind));
  assert.deepEqual(add.inputSchema.required, ['objects', 'reason']);
  for (const k of KINDS) {
    assert.ok(add.description.includes(k.describe), k.kind);
    assert.ok(add.description.includes(`${k.kind} (ids ${k.prefix}1`), k.kind);
    for (const f of k.fields) {
      assert.ok(add.description.includes(`${f.path} (`), `${k.kind}.${f.path}`);
      assert.ok(f.path in item.properties, f.path);
    }
  }
  assert.match(add.description, /interval \(Contour interval, 0\.1 to 100 ft, default 1\)/);
  assert.match(add.description, /points \(3 to 5,000 points\)/);
  const change = await listed(t, 'change_objects');
  for (const k of KINDS) for (const f of k.fields) assert.ok(change.description.includes(f.path), f.path);
  assert.match(change.description, /points\.N\.z/);
  assert.match(change.description, /her "point 4" is points\.3/);
  // The instructions name the object tools and stay under 2,000 characters.
  assert.ok(INSTRUCTIONS.length <= INSTRUCTIONS_MAX, `${INSTRUCTIONS.length}`);
  for (const w of ['add_objects', 'change_objects', 'move_objects', 'remove_objects', 'get_objects', 'change_legs', 'new_project', 'export_link', 'point 4 is points.3']) {
    assert.ok(INSTRUCTIONS.includes(w), w);
  }
  const all = (await t.mcp('tools/list')).json.result.tools;
  assert.ok(JSON.stringify(all).length < LIST_MAX, `${JSON.stringify(all).length} characters`);
});

// A kind made up for the test: a survey marker with a label and a size. It uses the kinds' shared checks, as a real kind
// file would, and is pushed onto the registry the way listing it in kinds/index.js would.
const SIZE = { path: 'size', label: 'Marker size', unit: 'ft', type: 'number', min: 1, max: 10, default: 2, help: 'How big it is drawn.' };
const LABEL = { path: 'label', label: 'Label text', unit: null, type: 'text', min: null, max: null, help: 'What it says.' };
const AT = { path: 'at', label: 'Position', unit: 'ft', type: 'point', min: null, max: null, help: 'Where it is.' };
const marker = {
  kind: 'marker', title: 'Marker', plural: 'markers', prefix: 'MK', order: 99,
  fields: [AT, LABEL, SIZE],
  describe: 'A survey marker made up for a test, with a label and a size. Give at, label and size.',
  create(partial = {}, ctx = {}) {
    const p = objectOf(partial);
    const near = nearOf(ctx);
    return { at: p.at ?? { x: near.x, y: near.y, z: null }, label: p.label ?? 'Marker', size: p.size ?? SIZE.default };
  },
  validate(raw) {
    const extra = unknownFields(raw, marker);
    if (extra) return { ok: false, value: null, problems: [extra] };
    const at = cleanPoint(raw.at, 'the marker');
    const size = cleanNumber(raw.size, SIZE, 'the marker', SIZE.default);
    const problems = [...at.problems, ...size.problems];
    if (typeof raw.label !== 'string' || !raw.label) problems.push('Label text of the marker must be text.');
    return problems.length ? { ok: false, value: null, problems } : { ok: true, value: { at: at.value, label: raw.label, size: size.value }, problems: [] };
  },
  shape(obj) { return { paths: [], points: [{ ...obj.at, label: obj.label }], mesh: null, contours: [] }; },
  grips(obj) { return [{ path: 'at', ...obj.at }]; },
  measures(obj) { return [{ id: 'size', label: 'Marker size', value: obj.size, unit: 'ft' }, { id: 'level', label: 'Level', value: obj.at.z, unit: 'ft' }]; },
};

test('a new kind is offered to Claude and works through every tool with no edit to the connector', async () => {
  const { t, p, c } = await fresh();
  assert.equal((await listed(t, 'add_objects')).description.includes('marker'), false);
  KINDS.push(marker);
  try {
    const add = await listed(t, 'add_objects');
    assert.ok(add.description.includes(`marker (ids MK1, MK2 ...): ${marker.describe}`));
    assert.ok(add.description.includes('size (Marker size, 1 to 10 ft, default 2)'));
    assert.ok(add.description.includes('label (Label text, text)'));
    assert.ok(add.inputSchema.properties.objects.items.properties.kind.enum.includes('marker'));
    assert.deepEqual(add.inputSchema.properties.objects.items.properties.size, { type: 'number' });
    assert.ok((await listed(t, 'change_objects')).description.includes('size'));

    const before = docText(t, p.id);
    const made = await t.tool('add_objects', { objects: [{ kind: 'marker', label: 'BM 12', at: [c.x + 3, c.y + 4, 97.5] }], reason: 'A benchmark' });
    assert.equal(made.isError, false, made.summary);
    assert.match(made.summary, /^Added Marker 1\. Marker 1 \(MK1, marker\): Marker size 2 ft, Level 97\.5 ft\. Say "undo" to put it back\.$/);
    assert.deepEqual(made.data.objects[0].measures, { size: 2, level: 97.5 });
    const bad = await t.tool('add_objects', { objects: [{ kind: 'marker', label: 'BM', size: 50 }], reason: 'Too big' });
    assert.equal(bad.isError, true);
    assert.equal(bad.summary, 'Marker 2 cannot be added. Marker size of the marker must be between 1 and 10 ft; 50 ft is outside that range.');

    const set = await t.tool('change_objects', { changes: [{ object: 'MK1', path: 'size', value: 4 }], reason: 'Bigger' });
    assert.equal(set.isError, false, set.summary);
    assert.match(set.summary, /^Marker size of Marker 1 set to 4 ft \(was 2 ft\)\./);
    const moved = await t.tool('move_objects', { objects: ['MK1'], dx: 10, dz: 1, reason: 'Over a bit' });
    assert.equal(moved.isError, false, moved.summary);
    assert.match(moved.summary, /^Moved Marker 1 by 10 ft east and 1 ft up\./);
    assert.deepEqual(docOf(t, p.id).objects[0].at, { x: r3(c.x + 13), y: r3(c.y + 4), z: 98.5 });
    const got = await t.tool('get_objects', {});
    assert.equal(got.data.objects[0].label, 'BM 12');
    assert.equal(got.data.measures_key.size, 'Marker size, ft');
    const gone = await t.tool('remove_objects', { objects: ['MK1'], reason: 'Not needed' });
    assert.equal(gone.isError, false, gone.summary);
    for (let i = 0; i < 4; i++) assert.equal((await t.tool('undo', {})).isError, false);
    assert.equal(docText(t, p.id), before);
  } finally {
    KINDS.splice(KINDS.indexOf(marker), 1);
  }
  assert.equal((await listed(t, 'add_objects')).description.includes('marker'), false);
});

test('add_objects: several objects as one step with her reason, on her page at the next poll, and undone byte for byte', async () => {
  const { t, p, c } = await fresh();
  const before = docText(t, p.id);
  const r = await threeObjects(t, c);
  assert.match(r.summary, /^Added Ground, Edge and Spot\. Ground \(S1, surface\): Points 16, .*Say "undo" to put it back\.$/s);
  assert.deepEqual(r.data.objects.map(o => [o.id, o.kind, o.name]), [['S1', 'surface', 'Ground'], ['L1', 'line', 'Edge'], ['P1', 'point', 'Spot']]);
  assert.equal(r.data.change.summary, 'Three to work on');
  assert.equal(r.data.change.what, 'Added Ground, Edge and Spot');
  assert.equal(r.data.objects[0].measures.planArea, 900);
  assert.deepEqual(r.data.objects[0].counts, { points: 16 });
  assert.equal(r.data.objects[0].points, undefined, 'no points unless asked');
  assert.equal(r.data.objects[1].measures.area, 1000);
  assert.deepEqual(r.data.objects[2].at, { x: r3(c.x + 1), y: r3(c.y + 2), z: 98.25 });
  assert.equal(r.data.measures_key.planArea, 'Plan area, sq ft');
  assert.equal(r.data.measures_key.acres, 'Plan area in acres');
  // Her page's poll: Claude's step, named by her reason, with the objects.
  const poll = await t.call('GET', `/api/projects/${p.id}/changes?since=0`);
  assert.equal(poll.json.changes[0].actor, 'claude');
  assert.equal(poll.json.changes[0].summary, 'Three to work on');
  assert.deepEqual(poll.json.project.objects.map(o => o.id), ['S1', 'L1', 'P1']);
  // Ids carry on from the highest in use, and a name is optional.
  const more = await t.tool('add_objects', { objects: [{ kind: 'point' }, { kind: 'surface', points: grid(c.x, c.y, 3, 5, () => 1) }], reason: 'Two more' });
  assert.equal(more.isError, false, more.summary);
  assert.deepEqual(more.data.objects.map(o => [o.id, o.name]), [['P2', 'Point 2'], ['S2', 'Surface 2']]);
  assert.deepEqual(more.data.objects[0].at, { x: c.x, y: c.y, z: null }, 'a point left without a place goes to the center');
  // Undo "Two more", then "Three to work on": the project is the text it was before any object.
  assert.match((await t.tool('undo', {})).summary, /^Undo: Two more/);
  await undoBack(t, p.id, before);
});

test('add_objects: bad input is refused in plain words that say what exists', async () => {
  const { t, p, c } = await fresh();
  const before = docText(t, p.id);
  const refusals = [
    [{ objects: [{ kind: 'blob' }], reason: 'x' }, /^Fix these and call add_objects again: objects\[0\]\.kind must be one of "point", "line", "arc", "circle", "text", "surface" \(got "blob"\)\.$/],
    [{ objects: [{ name: 'No kind' }], reason: 'x' }, /objects\[0\]\.kind is needed\./],
    [{ objects: [{ kind: 'surface', closed: true, points: grid(c.x, c.y, 3, 5, () => 1) }], reason: 'x' }, /^Surface 1 cannot be added\. A surface has no field called "closed"\. Its fields are points, interval and use\.$/],
    [{ objects: [{ kind: 'surface', points: [[c.x, c.y, 1], [c.x + 5, c.y, null], [c.x, c.y + 5, 2]] }], reason: 'x' }, /^Surface 1 cannot be added\. Elevation of point 2 must be a number in ft\. Every point of a surface needs an elevation\.$/],
    [{ objects: [{ kind: 'line', points: [[c.x, c.y, 1]] }], reason: 'x' }, /^Polyline 1 cannot be added\. A polyline needs at least 2 points; this one has 1\.$/],
    [{ objects: [{ kind: 'point', at: { x: c.x, y: c.y, z: 25000 } }], reason: 'x' }, /^Point 1 cannot be added\. Elevation of the point must be between -1,000 and 20,000 ft; 25000 ft is outside that range\.$/],
    [{ objects: [{ kind: 'point', color: 'red' }], reason: 'x' }, /objects\[0\] has no field color\./],
    [{ objects: [{ kind: 'point', name: 'x'.repeat(61) }], reason: 'x' }, /objects\[0\]\.name is 61 characters; at most 60\./],
    [{ objects: Array.from({ length: 51 }, () => ({ kind: 'point' })), reason: 'x' }, /objects holds at most 50 items \(got 51\)\./],
    [{ objects: [], reason: 'x' }, /objects needs at least 1 item\./],
    [{ objects: [{ kind: 'point' }] }, /reason is needed\./],
    [{ objects: [{ kind: 'point' }], reason: 'x', project: 'p_nothere' }, /^There is no project with that id\. get_project lists the projects\.$/],
  ];
  for (const [args, want] of refusals) {
    const r = await t.tool('add_objects', args);
    assert.equal(r.isError, true, JSON.stringify(args).slice(0, 80));
    assert.match(r.summary, want);
  }
  assert.equal(docText(t, p.id), before, 'nothing was changed');
});

test('add_objects: a change too large for one row is refused, three big surfaces at a time go, and the project limit holds', async () => {
  const { t, p } = await fresh();
  const six = await t.tool('add_objects', { objects: [0, 1, 2, 3, 4, 5].map(s => bigSurface(5000, s)), reason: 'Six at once' });
  assert.equal(six.isError, true);
  assert.equal(six.summary, CHANGE_TOO_LARGE);
  for (const s of [0, 3]) {
    const r = await t.tool('add_objects', { objects: [s, s + 1, s + 2].map(k => bigSurface(5000, k)), reason: 'Three surfaces' });
    assert.equal(r.isError, false, r.summary);
    assert.equal(r.data.objects.length, 3);
  }
  const seventh = await t.tool('add_objects', { objects: [bigSurface(5000, 7)], reason: 'One more' });
  assert.equal(seventh.isError, true);
  assert.equal(seventh.summary, TOO_LARGE);
  assert.equal(docOf(t, p.id).objects.length, 6);
});

test('change_objects: one part, several fields, a level taken away, refusals, nothing changed, and undo after each', async () => {
  const { t, p, c } = await fresh();
  await threeObjects(t, c);
  const steps = [
    [[{ object: 'S1', path: 'points.3.z', value: 102.5 }], /^Elevation of point 4 of Ground set to 102\.5 ft \(was 100 ft\)\. Ground \(S1, surface\): .*Maximum elevation 102\.5 ft/],
    [[{ object: 'S1', path: 'points.3', value: [c.x + 31, c.y - 1, 100] }], /^Moved point 4 of Ground by /],
    [[{ object: 'S1', value: { interval: 0.5, name: 'Existing ground' } }], /^Contour interval of Ground set to 0\.5 ft \(was 1 ft\), and renamed it "Existing ground"\./],
    [[{ object: 'S1', value: { points: grid(c.x, c.y, 4, 10, () => 95) } }], /^Lowered Ground by 5 ft\./, 'seq'],
    [[{ object: 'L1', path: 'points.0.z', value: null }], /^Elevation of point 1 of Edge taken away \(was 100 ft\)\./],
    [[{ object: 'L1', path: 'closed', value: false }], /^Opened Edge\./],
    [[{ object: 'P1', path: 'at.z', value: 99 }, { object: 'P1', path: 'name', value: 'Spot level' }], /^Elevation of Spot set to 99 ft \(was 98\.25 ft\) and 1 more change\./],
  ];
  for (const [changes, want, withSeq] of steps) {
    const before = docText(t, p.id);
    // A whole list of points needs the seq of the read it was made from (tests/worker/mcp-review.test.mjs).
    const seq = withSeq ? { seq: t.row('SELECT seq FROM projects WHERE id = ?', p.id).seq } : {};
    const r = await t.tool('change_objects', { changes, reason: 'A change she asked for', ...seq });
    assert.equal(r.isError, false, r.summary);
    assert.match(r.summary, want);
    assert.equal(r.data.change.summary, 'A change she asked for');
    assert.ok(r.data.objects.every(o => o.measures), 'the measures after');
    await undoBack(t, p.id, before);
  }
  const before = docText(t, p.id);
  const refusals = [
    [[{ object: 'S9', path: 'name', value: 'x' }], /^There is no object S9 in this project\. The objects are S1, L1 and P1\.$/],
    [[{ object: 'S1', path: 'color', value: 1 }], /^Ground has no part called "color"\. Its parts are name, layer, points \(one point is points\.0, its elevation points\.0\.z\), interval and use\. Points count from 0\.$/],
    [[{ object: 'S1', path: 'points.16.z', value: 1 }], /^There is no points\.16: Ground has 16 points, points\.0 to points\.15\.$/],
    [[{ object: 'S1', path: 'points.2.z', value: null }], /^Ground cannot take that\. Elevation of point 3 must be a number in ft\. Every point of a surface needs an elevation\.$/],
    [[{ object: 'S1', path: 'interval', value: 500 }], /^Ground cannot take that\. Contour interval of the surface must be between 0\.1 and 100 ft; 500 ft is outside that range\.$/],
    [[{ object: 'S1', value: { kind: 'line' } }], /^Ground is a surface and cannot become a line\. Remove it and add a new one instead\.$/],
    [[{ object: 'S1', value: 5 }], /^Give the new fields of Ground in value\.$/],
    [[{ object: 'S1', path: 'name' }], /value is needed\./],
    [Array.from({ length: 1001 }, () => ({ object: 'S1', path: 'interval', value: 2 })), /changes holds at most 1000 items \(got 1001\)\./],
  ];
  for (const [changes, want] of refusals) {
    const r = await t.tool('change_objects', { changes, reason: 'x' });
    assert.equal(r.isError, true, JSON.stringify(changes).slice(0, 80));
    assert.match(r.summary, want);
  }
  assert.equal(docText(t, p.id), before);
  const same = await t.tool('change_objects', { changes: [{ object: 'S1', path: 'interval', value: 1 }], reason: 'x' });
  assert.equal(same.isError, false);
  assert.equal(same.summary, 'Nothing changed: the objects already have those values.');
  assert.equal(same.data.nothing, true);
});

test('remove_objects: one step, the objects left named, undo puts each back with its id; unknown ids refused', async () => {
  const { t, p, c } = await fresh();
  await threeObjects(t, c);
  const before = docText(t, p.id);
  const r = await t.tool('remove_objects', { objects: ['L1', 'P1'], reason: 'Clear the edge and the spot' });
  assert.equal(r.isError, false, r.summary);
  assert.equal(r.summary, 'Removed Edge and Spot. The objects left are S1 (Ground). Say "undo" to put it back.');
  assert.deepEqual(r.data.removed, [{ id: 'L1', kind: 'line', name: 'Edge' }, { id: 'P1', kind: 'point', name: 'Spot' }]);
  assert.equal(r.data.objects_left, 1);
  await undoBack(t, p.id, before);
  const all = await t.tool('remove_objects', { objects: ['S1', 'L1', 'P1'], reason: 'Start again' });
  assert.match(all.summary, /^Removed Ground, Edge and Spot\. There are no objects left\./);
  assert.equal(docText(t, p.id).includes('"objects"'), false, 'the list goes with the last object');
  await undoBack(t, p.id, before);
  const bad = await t.tool('remove_objects', { objects: ['S1', 'Q7'], reason: 'x' });
  assert.equal(bad.isError, true);
  assert.equal(bad.summary, 'There is no object Q7 in this project. The objects are S1 (Ground), L1 (Edge) and P1 (Spot).');
  assert.equal(docText(t, p.id), before);
});

test('get_objects: measures, box and contours; points only when asked, as [x, y, z]; at most 1,000 points an answer; unknown ids', async () => {
  const { t, p, c } = await fresh();
  const empty = await t.tool('get_objects', {});
  assert.equal(empty.isError, false);
  assert.equal(empty.summary, '"Sample roundabout" has no objects yet. add_objects adds them.');
  await threeObjects(t, c);
  const all = await t.tool('get_objects', {});
  assert.match(all.summary, /^3 objects in "Sample roundabout", all of them:\nGround \(S1, surface\): Points 16, Triangles 18, Plan area 900 sq ft/);
  assert.deepEqual(all.data.objects.map(o => o.id), ['S1', 'L1', 'P1']);
  assert.deepEqual(all.data.objects[0].box, { minX: c.x, minY: c.y, maxX: r3(c.x + 30), maxY: r3(c.y + 30), minZ: 100, maxZ: 100 });
  assert.equal(all.data.objects[0].points, undefined);
  const one = await t.tool('get_objects', { objects: ['P1', 'S1'], points: true });
  assert.deepEqual(one.data.objects.map(o => o.id), ['P1', 'S1'], 'in the order asked');
  assert.equal(one.data.objects[1].points.length, 16);
  assert.deepEqual(one.data.objects[1].points[3], [r3(c.x + 30), c.y, 100]);
  assert.ok(!('points' in one.data.objects[0]), 'a point has its position, not a list');
  const hill = await t.tool('add_objects', { objects: [{ kind: 'surface', name: 'Hill', points: grid(c.x, c.y, 5, 10, (x, y) => 100 + (x - c.x) / 10) }], reason: 'A slope' });
  assert.deepEqual(hill.data.objects[0].contours, { lines: 4, every_ft: 1 });
  const missing = await t.tool('get_objects', { objects: ['S1', 'Z9'] });
  assert.equal(missing.isError, true);
  assert.equal(missing.summary, 'There is no object Z9 in this project. The objects are S1 (Ground), L1 (Edge), P1 (Spot) and S2 (Hill).');
  await t.tool('add_objects', { objects: [bigSurface(5000)], reason: 'Big' });
  const big = await t.tool('get_objects', { objects: ['S3'], points: true });
  assert.equal(big.isError, false, big.summary);
  assert.equal(big.data.objects[0].points.length, 1000, 'the first part of a long list');
  assert.equal(big.data.objects[0].points_next, 1000);
  const tooMany = await t.tool('get_objects', { points: true });
  assert.equal(tooMany.isError, true);
  assert.equal(tooMany.summary, 'Those objects hold 5,045 points, more than 1,000 in one answer. Ask for the points of one object at a time; a long list comes in parts (from).');
  const noPoints = await t.tool('get_objects', {});
  assert.equal(noPoints.isError, false);
  assert.ok(noPoints.content[1].text.length < 5000, `${noPoints.content[1].text.length} characters without points`);
  assert.equal((await t.tool('get_objects', { points: 'yes' })).isError, true);
  assert.equal(p.id, all.data.project.id);
});

test('move_objects: a 5,000 point surface and several objects in one small step, undone byte for byte; refusals', async () => {
  const { t, p, c } = await fresh();
  await t.tool('add_objects', { objects: [bigSurface(5000, 0), bigSurface(5000, 600)], reason: 'Two big surfaces' });
  await t.tool('add_objects', { objects: [bigSurface(5000, 1200)], reason: 'A third' });
  await threeObjects(t, c);
  const one = docText(t, p.id);
  const single = await t.tool('move_objects', { objects: ['S1'], dz: -2, reason: 'Lower the first' });
  assert.equal(single.isError, false, single.summary);
  assert.match(single.summary, /^Lowered Surface 1 by 2 ft\. Surface 1 \(S1, surface\): Points 5000, /);
  await undoBack(t, p.id, one);
  const ids = ['S1', 'S2', 'S3', 'S4', 'L1', 'P1'];
  const r = await t.tool('move_objects', { objects: ids, dx: 25.5, dy: -10, reason: 'Shift everything east' });
  assert.equal(r.isError, false, r.summary);
  assert.match(r.summary, /^Moved 6 objects: Surface 1, Surface 2, Surface 3 and 3 more by 25\.5 ft east and 10 ft south\./);
  assert.deepEqual(r.data.objects.map(o => o.id), ids);
  const row = t.row('SELECT ops, inverse FROM changes WHERE project_id = ? AND seq = ?', p.id, r.data.change.seq);
  assert.ok(row.ops.length + row.inverse.length < 3000, `${row.ops.length + row.inverse.length} bytes for the change row`);
  const moved = docOf(t, p.id);
  const was = JSON.parse(one);
  assert.equal(moved.objects[2].points[4999].x, r3(was.objects[2].points[4999].x + 25.5));
  assert.deepEqual(moved.objects[5].at, { x: r3(was.objects[5].at.x + 25.5), y: r3(was.objects[5].at.y - 10), z: 98.25 });
  await undoBack(t, p.id, one);
  const refusals = [
    [{ objects: ['S1'], reason: 'x' }, /^Say how far to move them: dx east, dy north or dz up, in feet, not all 0\.$/],
    [{ objects: ['S1'], dx: 0, dy: 0, reason: 'x' }, /not all 0/],
    [{ objects: ['S9'], dx: 1, reason: 'x' }, /^There is no object S9 in this project\. The objects are /],
    [{ objects: ['S4'], dz: 20000, reason: 'x' }, /^Ground cannot be moved there\. Elevation of point 1 must be between -1,000 and 20,000 ft; 20100 ft is outside that range\./],
    [{ objects: ['S1'], dx: 2e6, reason: 'x' }, /dx must be at most 1000000\./],
    [{ objects: ['S1'], dx: 1 }, /reason is needed\./],
    [{ objects: Array.from({ length: 61 }, (_, i) => `P${i + 1}`), dx: 1, reason: 'x' }, /objects holds at most 60 items/],
  ];
  for (const [args, want] of refusals) {
    const x = await t.tool('move_objects', args);
    assert.equal(x.isError, true, JSON.stringify(args).slice(0, 60));
    assert.match(x.summary, want);
  }
  assert.equal(docText(t, p.id), one);
  // A line with no levels moved only up or down: nothing to move.
  await t.tool('add_objects', { objects: [{ kind: 'line', points: [[c.x, c.y, null], [c.x + 9, c.y, null]] }], reason: 'Flat line' });
  const nothing = await t.tool('move_objects', { objects: ['L2'], dz: 3, reason: 'Up' });
  assert.equal(nothing.isError, false);
  assert.equal(nothing.data.nothing, true);
  // Undoing a move after the object was changed again is refused, in words that say what to do.
  await t.tool('move_objects', { objects: ['S4'], dx: 1, reason: 'Nudge' });
  await t.call('POST', `/api/projects/${p.id}/changes`, { body: { ops: [{ op: 'set_object', object: 'S4', path: 'points.0.z', value: 90 }] } });
  const u = await t.tool('undo', {});
  assert.equal(u.isError, true);
  assert.equal(u.summary, 'That was changed again since; undo the later change first. Call get_option or get_objects again to see the drawing as it is now.');
});

test('new_project: at her place, or at the site of her latest project; its link; refusals', async () => {
  const { t, p } = await fresh();
  const la = await t.tool('new_project', { name: 'Elm Street', lat: 34.0522, lon: -118.2437 });
  assert.equal(la.isError, false, la.summary);
  const id = la.data.project.id;
  assert.equal(la.summary, `Made the project "Elm Street" (${id}) at 34.0522, -118.2437 in California zone 5 (EPSG 2229), with the standard four-leg roundabout as Option A. Her page opens it from this link, in the browser where First Pass is open: https://fp.test/#p=${id}&o=A . Name it in your next calls: project "${id}".`);
  assert.equal(la.data.link, `https://fp.test/#p=${id}&o=A`);
  assert.equal(la.data.project.epsg, 2229);
  // It is her newest project: the page opens it from the link, her list has it first, and calls name it.
  const list = await t.call('GET', '/api/projects');
  assert.equal(list.json.projects[0].id, id);
  assert.equal((await t.tool('get_project', { project: id })).data.project.name, 'Elm Street');
  const there = await t.tool('add_objects', { project: id, objects: [{ kind: 'point' }], reason: 'A first point' });
  assert.equal(there.isError, false, there.summary);
  assert.equal(docOf(t, id).objects.length, 1);
  assert.equal(docText(t, p.id).includes('"objects"'), false, 'the other project is untouched');
  // No place given: the site of the latest project.
  const next = await t.tool('new_project', { name: 'Pad only', roundabout: false });
  assert.equal(next.isError, false, next.summary);
  assert.match(next.summary, /^Made the project "Pad only" \(p_\w+\) at 34\.0522, -118\.2437, the site of "Elm Street", in California zone 5 \(EPSG 2229\), with the standard four-leg roundabout as Option A, since every project has one for now; she can leave it aside\./);
  // Nothing to undo: a new project is not a step in a drawing's history.
  assert.equal((await t.tool('undo', { project: next.data.project.id })).summary, 'There is no change of Claude\'s left to undo.');
  const refusals = [
    [{ name: 'Vegas', lat: 36.1699, lon: -115.1398 }, /^36\.1699, -115\.1398 is outside California\./],
    [{ name: 'Half', lat: 34 }, /^Give both the latitude and the longitude of the site, or neither\.$/],
    [{ name: '' }, /name is empty\./],
    [{ name: 'x'.repeat(61) }, /name is 61 characters; at most 60\./],
    [{}, /name is needed\./],
  ];
  for (const [args, want] of refusals) {
    const r = await t.tool('new_project', args);
    assert.equal(r.isError, true, JSON.stringify(args));
    assert.match(r.summary, want);
  }
  // With no project at all yet, a new one goes to the sample's site.
  const t2 = await setup();
  const first = await t2.tool('new_project', { name: 'First' });
  assert.match(first.summary, /at 38\.618855, -121\.729697, the sample site in Yolo County, in California zone 2 \(EPSG 2226\)/);
});

test('change_legs: legs added and removed as one step, the checks after, undo, refusals', async () => {
  const { t, p } = await fresh();
  const before = docText(t, p.id);
  const add = await t.tool('change_legs', { option: 'A', add: [{ bearing: 135, name: 'Farm road' }], reason: 'A farm road to the south east' });
  assert.equal(add.isError, false, add.summary);
  assert.match(add.summary, /^Changed Option A: Added the Farm road leg to Option A\. It has 5 legs: North leg at 0\.7 degrees, East leg at 90\.6 degrees, South leg at 180\.7 degrees, West leg at 270\.6 degrees, Farm road at 135 degrees\. /);
  assert.equal(add.data.legs.length, 5);
  assert.ok(add.data.before && add.data.after && Array.isArray(add.data.checks));
  assert.equal(add.data.change.summary, 'A farm road to the south east');
  await undoBack(t, p.id, before);
  const swap = await t.tool('change_legs', { option: 'A', remove: ['E'], add: [{ bearing: 100 }], reason: 'Turn the east leg' });
  assert.equal(swap.isError, false, swap.summary);
  assert.deepEqual(swap.data.legs.map(l => l.bearing), [0.7, 180.7, 270.6, 100]);
  await undoBack(t, p.id, before);
  const three = await t.tool('change_legs', { option: 'A', remove: ['W'], reason: 'A T junction' });
  assert.equal(three.isError, false, three.summary);
  assert.equal(three.data.legs.length, 3);
  await undoBack(t, p.id, before);
  const refusals = [
    [{ option: 'A', reason: 'x' }, /^Say which legs to add \(add, by bearing\) or remove \(remove, by id\)\. Option A has N at 0\.7 degrees, E at 90\.6 degrees, S at 180\.7 degrees, W at 270\.6 degrees\.$/],
    [{ option: 'A', remove: ['W', 'E'], reason: 'x' }, /^Option A would have 2 legs after this change \(it has 4, taking away 2\); a roundabout needs at least 3\.$/],
    [{ option: 'A', add: [{ bearing: 45 }, { bearing: 135 }, { bearing: 225 }], reason: 'x' }, /^Option A would have 7 legs after this change \(it has 4, adding 3\); a roundabout here has at most 6\.$/],
    [{ option: 'A', remove: ['Q'], reason: 'x' }, /^Option A has no leg "Q"\. Its legs are N, E, S and W\.$/],
    [{ option: 'A', add: [{ bearing: 400 }], reason: 'x' }, /^Bearing of the new leg must be between 0 and 360 degrees; 400 degrees is outside that range\.$/],
    [{ option: 'Z', add: [{ bearing: 45 }], reason: 'x' }, /^There is no option Z\. This project has A\.$/],
    [{ option: 'A', add: [{ name: 'No bearing' }], reason: 'x' }, /add\[0\]\.bearing is needed\./],
  ];
  for (const [args, want] of refusals) {
    const r = await t.tool('change_legs', args);
    assert.equal(r.isError, true, JSON.stringify(args));
    assert.match(r.summary, want);
  }
  assert.equal(docText(t, p.id), before);
});

test('get_project lists the objects with their measures, and each option\'s center', async () => {
  const { t, c } = await fresh();
  const none = await t.tool('get_project', {});
  assert.deepEqual(none.data.objects, []);
  assert.deepEqual(none.data.options[0].center, c);
  await threeObjects(t, c);
  const gp = await t.tool('get_project', {});
  assert.match(gp.summary, /\n3 objects: Ground \(S1, surface\), Edge \(L1, line\), Spot \(P1, point\)\. get_objects gives their measures and points\./);
  assert.deepEqual(gp.data.objects.map(o => [o.id, o.kind, o.name]), [['S1', 'surface', 'Ground'], ['L1', 'line', 'Edge'], ['P1', 'point', 'Spot']]);
  assert.equal(gp.data.objects[0].measures.planArea, 900);
  assert.equal(gp.data.objects[2].measures.level, 98.25);
  assert.equal(gp.data.measures_key.level, 'Elevation, ft');
});

test('export_link offers every format in the exports registry, read when listed and when called', async () => {
  const { t, p, c } = await fresh();
  // A LandXML file needs a surface (without one only the drawing is offered: tests/worker/mcp-review.test.mjs).
  await t.tool('add_objects', { objects: [{ kind: 'surface', points: grid(c.x, c.y, 3, 10, () => 100) }], reason: 'Ground' });
  const tool = await listed(t, 'export_link');
  assert.deepEqual(tool.inputSchema.properties.format.enum, EXPORTS.map(e => e.id));
  for (const e of EXPORTS) assert.ok(tool.description.includes(`(${e.id})`), e.id);
  const all = await t.tool('export_link', { option: 'A' });
  assert.equal(all.isError, false, all.summary);
  assert.deepEqual(all.data.links.map(l => l.format), EXPORTS.map(e => e.id));
  assert.equal(all.data.link, `https://fp.test/#p=${p.id}&o=A&do=export-dxf`);
  assert.equal(all.data.links[0].file, 'Sample-roundabout-A.dxf');
  assert.match(all.summary, /^Open this in the browser where First Pass is open: https:\/\/fp\.test\/#p=\w+&o=A&do=export-dxf \. It opens Option A and downloads the DXF drawing, Sample-roundabout-A\.dxf\./);
  // A format added to the registry is offered with no edit to the connector.
  const fake = { id: 'fakexml', label: 'test file', ext: 'fxml', mime: 'application/xml', build: () => '<x/>', check: () => ({ ok: true, problems: [] }) };
  EXPORTS.push(fake);
  try {
    assert.ok((await listed(t, 'export_link')).inputSchema.properties.format.enum.includes('fakexml'));
    const both = await t.tool('export_link', { option: 'A' });
    assert.ok(both.data.links.some(l => l.link === `https://fp.test/#p=${p.id}&o=A&do=export-fakexml` && l.file === 'Sample-roundabout-A.fxml'));
    assert.match(both.summary, /For the test file instead \(Sample-roundabout-A\.fxml\): https:\/\/fp\.test\/#p=\w+&o=A&do=export-fakexml \./);
    const just = await t.tool('export_link', { option: 'A', format: 'fakexml' });
    assert.deepEqual(just.data.links.map(l => l.format), ['fakexml']);
    assert.match(just.summary, /downloads the test file, Sample-roundabout-A\.fxml\.$/);
  } finally {
    EXPORTS.splice(EXPORTS.indexOf(fake), 1);
  }
  const bad = await t.tool('export_link', { option: 'A', format: 'pdf' });
  assert.equal(bad.isError, true);
  assert.match(bad.summary, /format must be one of /);
});
