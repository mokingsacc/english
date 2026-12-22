// The connector after the review of its object tools (2 Dec 2026): a whole points list built from an old read never undoes
// her later edits (seq, and many point changes made from the current points), export_link only offers a file that can be
// made, nulls for another kind's fields count as left out, set_site says the objects moved, change_legs checks the leg
// count up front, get_objects answers stay small, an object far from the drawing is named, and new_project made twice in
// a row gives one project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import * as getObjects from '../../src/worker/mcp/tools/get_objects.js';
import { EXPORTS } from '../../public/js/engine/export/index.js';
import { READ_ONLY, UNDOABLE_WRITE } from '../../src/worker/mcp/annotations.js';
import { CHECK_MAX } from '../../src/worker/mcp/tools/export_link.js';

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
const bigSurface = (n, x0, y0) => ({ kind: 'surface', points: Array.from({ length: n }, (_, i) => [r3(x0 + (i % 70) * 7.111), r3(y0 + Math.floor(i / 70) * 7.333), r3(100.123 + (i % 13) * 0.111)]) });

/** Her change from the page, as the page sends it. */
const herChange = (t, id, ops, base_seq) => t.call('POST', `/api/projects/${id}/changes`, { body: { ops, ...(base_seq != null ? { base_seq } : {}) } });

/** The 25 point ground of the finding: 5 by 5 points 50 ft apart round the centre, all at level 100. */
async function ground(t, c) {
  const r = await t.tool('add_objects', { objects: [{ kind: 'surface', name: 'Ground', points: grid(c.x - 100, c.y - 100, 5, 50, () => 100) }], reason: 'Ground' });
  assert.equal(r.isError, false, r.summary);
  return r;
}

test('a whole points list built from an old read never undoes her later drag: seq is needed, and a change since is a conflict', async () => {
  const { t, p, c } = await fresh();
  await ground(t, c);
  const read = await t.tool('get_objects', { objects: ['S1'], points: true });
  const seq = read.data.project.seq;
  assert.equal(seq, 1);
  // She drags point 5 on her page.
  const drag = await herChange(t, p.id, [{ op: 'set_object', object: 'S1', path: 'points.4', value: { x: r3(c.x + 120), y: r3(c.y - 100), z: 103 } }], seq);
  assert.equal(drag.status, 200, drag.text);
  const dragged = docText(t, p.id);
  // Claude lowers point 13 in the list it read before her drag.
  const list = read.data.objects[0].points.map(q => q.slice());
  list[12][2] = 98;
  const noSeq = await t.tool('change_objects', { changes: [{ object: 'S1', value: { points: list } }], reason: 'Lower the middle by 2 ft' });
  assert.equal(noSeq.isError, true, noSeq.summary);
  assert.equal(noSeq.summary, 'Give seq: the project\'s seq in the get_objects answer you read the points of Ground from. A whole list of points replaces every point, so without it a change she made since would be undone. Or change the points one by one (points.N), which keeps the rest as they are now.');
  assert.equal(docText(t, p.id), dragged, 'nothing changed');
  const stale = await t.tool('change_objects', { seq, changes: [{ object: 'S1', value: { points: list } }], reason: 'Lower the middle by 2 ft' });
  assert.equal(stale.isError, true, stale.summary);
  assert.match(stale.summary, /^That part was changed meanwhile \(".*"\)\. Bring the drawing up to date and make the change again\. Call get_option or get_objects again to see the drawing as it is now\.$/);
  assert.equal(docText(t, p.id), dragged, 'her drag is kept');
  // Read again, change again: her drag stays and the middle goes down.
  const again = await t.tool('get_objects', { objects: ['S1'], points: true });
  const fresh2 = again.data.objects[0].points.map(q => q.slice());
  fresh2[12][2] = 98;
  const ok = await t.tool('change_objects', { seq: again.data.project.seq, changes: [{ object: 'S1', value: { points: fresh2 } }], reason: 'Lower the middle by 2 ft' });
  assert.equal(ok.isError, false, ok.summary);
  const now = docOf(t, p.id).objects[0].points;
  assert.deepEqual(now[4], { x: r3(c.x + 120), y: r3(c.y - 100), z: 103 });
  assert.equal(now[12].z, 98);
  // A seq the project has not reached is refused.
  const ahead = await t.tool('change_objects', { seq: 99, changes: [{ object: 'S1', path: 'points.0.z', value: 99 }], reason: 'x' });
  assert.equal(ahead.isError, true);
  assert.match(ahead.summary, /^seq 99 is ahead of this project, which is at change 3\. Give the seq from the answer you read the objects from\.$/);
  // seq on a change of one part: a later change to another point of hers does not stop it, one to the same point does.
  const s = (await t.tool('get_objects', { objects: ['S1'] })).data.project.seq;
  await herChange(t, p.id, [{ op: 'set_object', object: 'S1', path: 'points.0.z', value: 101 }]);
  const other = await t.tool('change_objects', { seq: s, changes: [{ object: 'S1', path: 'points.1.z', value: 97 }], reason: 'Point 2 down' });
  assert.equal(other.isError, false, other.summary);
  const same = await t.tool('change_objects', { seq: s, changes: [{ object: 'S1', path: 'points.0.z', value: 97 }], reason: 'Point 1 down' });
  assert.equal(same.isError, true);
  assert.equal(docOf(t, p.id).objects[0].points[0].z, 101);
});

test('more than 60 point changes are made as one step from the points as they are now, so her later drag stays', async () => {
  const { t, p, c } = await fresh();
  // 11 by 11 points 10 ft apart; the mound is the 81 points within 40 ft of the middle in both directions.
  const r = await t.tool('add_objects', { objects: [{ kind: 'surface', name: 'Ground', points: grid(c.x - 50, c.y - 50, 11, 10, () => 100) }], reason: 'Ground' });
  assert.equal(r.isError, false, r.summary);
  const read = await t.tool('get_objects', { objects: ['S1'], points: true });
  // She drags the corner point (point 1) after Claude read the points.
  await herChange(t, p.id, [{ op: 'set_object', object: 'S1', path: 'points.0', value: { x: r3(c.x - 55), y: r3(c.y - 55), z: 104 } }]);
  const changes = [];
  read.data.objects[0].points.forEach((q, i) => {
    if (Math.abs(q[0] - c.x) <= 40 && Math.abs(q[1] - c.y) <= 40) changes.push({ object: 'S1', path: `points.${i}.z`, value: 98 });
  });
  assert.equal(changes.length, 81);
  const before = docText(t, p.id);
  const low = await t.tool('change_objects', { changes, reason: 'Lower the mound by 2 ft' });
  assert.equal(low.isError, false, low.summary);
  assert.match(low.summary, /^Changed the elevation of 81 points of Ground\./);
  assert.equal(low.data.change.summary, 'Lower the mound by 2 ft');
  const now = docOf(t, p.id).objects[0].points;
  assert.deepEqual(now[0], { x: r3(c.x - 55), y: r3(c.y - 55), z: 104 }, 'her drag stays');
  assert.equal(now.filter(q => q.z === 98).length, 81);
  // One step: one undo puts every level back.
  const u = await t.tool('undo', {});
  assert.equal(u.isError, false, u.summary);
  assert.equal(docText(t, p.id), before);
  // A bad point in the list is refused in the store's words, and nothing changes.
  const bad = await t.tool('change_objects', { changes: [...changes, { object: 'S1', path: 'points.500.z', value: 1 }], reason: 'x' });
  assert.equal(bad.isError, true);
  assert.equal(bad.summary, 'There is no points.500: Ground has 121 points, points.0 to points.120.');
  const noLevel = await t.tool('change_objects', { changes: [...changes.slice(0, 60), { object: 'S1', path: 'points.70.z', value: null }], reason: 'x' });
  assert.equal(noLevel.isError, true);
  assert.equal(noLevel.summary, 'Ground cannot take that. Elevation of point 71 must be a number in ft. Every point of a surface needs an elevation.');
  assert.equal(docText(t, p.id), before);
  // With seq from before her drag, the same change is a conflict (it rebuilds the whole object).
  const late = await t.tool('change_objects', { seq: read.data.project.seq, changes, reason: 'x' });
  assert.equal(late.isError, true);
  assert.match(late.summary, /changed meanwhile/);
  // At most 1,000 changes, and at most 60 objects in one step.
  const many = await t.tool('change_objects', { changes: Array.from({ length: 1001 }, () => ({ object: 'S1', path: 'interval', value: 2 })), reason: 'x' });
  assert.equal(many.isError, true);
  assert.match(many.summary, /changes holds at most 1000 items \(got 1001\)\./);
});

test('after set_site the answer says every object moved, by how much, and an old list of points is refused', async () => {
  const { t, p, c } = await fresh();
  await ground(t, c);
  const read = await t.tool('get_objects', { objects: ['S1'], points: true });
  const site = await t.tool('set_site', { lat: 34.0522, lon: -118.2437, reason: 'Her site in Los Angeles' });
  assert.equal(site.isError, false, site.summary);
  const moved = docOf(t, p.id);
  const dx = r3(moved.options[0].round.center.x - c.x), dy = r3(moved.options[0].round.center.y - c.y);
  assert.deepEqual(site.data.shift, { dx, dy });
  assert.equal(site.data.objects_moved, 1);
  const words = (v, pos, neg) => `${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 3 })} ft ${v > 0 ? pos : neg}`;
  assert.equal(site.summary, `Placed the drawing at 34.0522, -118.2437 in California zone 5 (EPSG 2229); its coordinates were in zone 2. Ground moved with it, by ${words(dx, 'east', 'west')} and ${words(dy, 'north', 'south')}, so points read before this are out of date: read them again with get_objects before changing them. Say "undo" to put it back.`);
  assert.deepEqual(moved.objects[0].points[0], { x: r3(c.x - 100 + dx), y: r3(c.y - 100 + dy), z: 100 });
  // The list read before the move, sent back with its seq: a conflict, so the ground does not jump back 40 miles.
  const list = read.data.objects[0].points.map(q => q.slice());
  list[12][2] = 98;
  const stale = await t.tool('change_objects', { seq: read.data.project.seq, changes: [{ object: 'S1', value: { points: list } }], reason: 'Lower the middle' });
  assert.equal(stale.isError, true);
  assert.match(stale.summary, /changed meanwhile \("Her site in Los Angeles"\)/);
  // Sent with the seq after the move (an old list all the same): it lands far from the drawing, and the answer says so.
  const far = await t.tool('change_objects', { seq: site.data.project.seq, changes: [{ object: 'S1', value: { points: list } }], reason: 'Lower the middle' });
  assert.equal(far.isError, false, far.summary);
  assert.match(far.summary, /Ground \(S1\) is now about \d+ miles from the nearest option's centre \(Option A, at x \d+\.?\d*, y \d+\.?\d*\), far outside the drawing she sees\. Coordinates are the project's state plane feet\. If it belongs near the roundabout, undo this and give it again in those coordinates\./);
  assert.equal(far.data.far[0].id, 'S1');
  // A project without objects: no line about them.
  const t2 = await fresh();
  const bare = await t2.t.tool('set_site', { lat: 34.0522, lon: -118.2437, reason: 'LA' });
  assert.equal(bare.summary, 'Placed the drawing at 34.0522, -118.2437 in California zone 5 (EPSG 2229); its coordinates were in zone 2. Say "undo" to put it back.');
  assert.equal(bare.data.shift, undefined);
});

test('export_link offers only the files that can be made, and passes on the reason for one that cannot', async () => {
  const { t, p, c } = await fresh();
  // No surface: the LandXML file cannot be made, so only the drawing is offered.
  const plain = await t.tool('export_link', { option: 'A' });
  assert.equal(plain.isError, false, plain.summary);
  assert.deepEqual(plain.data.links.map(l => l.format), ['dxf']);
  assert.equal(plain.data.export_ready, true);
  assert.deepEqual(plain.data.not_ready, [{ format: 'landxml', label: 'LandXML surfaces', reason: 'This project has no surface, so there is nothing to put in a LandXML file. Make a surface first, or save a DXF drawing instead.' }]);
  assert.equal(plain.summary, `Open this in the browser where First Pass is open: https://fp.test/#p=${p.id}&o=A&do=export-dxf . It opens Option A and downloads the DXF drawing, Sample-roundabout-A.dxf. The LandXML surfaces cannot be made: This project has no surface, so there is nothing to put in a LandXML file. Make a surface first, or save a DXF drawing instead.`);
  const xml = await t.tool('export_link', { option: 'A', format: 'landxml' });
  assert.equal(xml.isError, true);
  assert.equal(xml.summary, 'There is no link for the LandXML surfaces: it cannot be made. This project has no surface, so there is nothing to put in a LandXML file. Make a surface first, or save a DXF drawing instead.');
  const route = await t.call('GET', `/api/projects/${p.id}/export/A.xml`);
  assert.equal(route.status, 422);
  assert.ok(xml.summary.endsWith(route.json.error), 'the same words as the download');
  // A shape that cannot be built: the drawing cannot be made either. (A line with a level on only some points no longer
  // stops the drawing since the downloads review of 2 Dec 2026: it is drawn flat and named, so it is not the case here.)
  const shrink = await t.tool('change_option', { option: 'A', changes: [{ path: 'icd', value: 70 }, { path: 'circWidth', value: 30 }], reason: 'Too small' });
  assert.equal(shrink.isError, false, shrink.summary);
  const dxf = await t.tool('export_link', { option: 'A', format: 'dxf' });
  assert.equal(dxf.isError, true);
  const dxfRoute = await t.call('GET', `/api/projects/${p.id}/export/A.dxf`);
  assert.equal(dxfRoute.status, 422);
  assert.equal(dxf.summary, `There is no link for the DXF drawing: it cannot be made. ${dxfRoute.json.error}`);
  const none = await t.tool('export_link', { option: 'A' });
  assert.equal(none.isError, true);
  assert.equal(none.summary, `No file can be made from Option A yet. The DXF drawing: ${dxfRoute.json.error} The LandXML surfaces: This project has no surface, so there is nothing to put in a LandXML file. Make a surface first, or save a DXF drawing instead.`);
  // A shape that can be built and a surface: both files.
  await t.tool('undo', {});
  await ground(t, c);
  const both = await t.tool('export_link', { option: 'A' });
  assert.equal(both.isError, false, both.summary);
  assert.deepEqual(both.data.links.map(l => l.format), EXPORTS.map(e => e.id));
  assert.equal(both.data.not_ready, undefined);
  // A file that fails its own check is not offered either.
  const fake = { id: 'fakexml', label: 'test file', ext: 'fxml', mime: 'application/xml', build: () => '<x/>', check: () => ({ ok: false, problems: ['It has no end.'] }) };
  EXPORTS.push(fake);
  try {
    const f = await t.tool('export_link', { option: 'A', format: 'fakexml' });
    assert.equal(f.isError, true);
    assert.equal(f.summary, 'There is no link for the test file: it cannot be made. The test file failed its own check, so it would not be saved. It has no end. Use Report a problem so it can be fixed.');
    // A file larger than CHECK_MAX is built (every refusal comes from there) but not read through again here.
    fake.build = () => 'x'.repeat(CHECK_MAX + 1);
    assert.equal((await t.tool('export_link', { option: 'A', format: 'fakexml' })).isError, false);
    // A fault while making it: no link, and words to pass on.
    fake.build = () => { throw new Error('a fault'); };
    const broken = await t.tool('export_link', { option: 'A', format: 'fakexml' });
    assert.equal(broken.summary, 'There is no link for the test file: it cannot be made. The test file could not be made because of a fault on the server. Use Report a problem so it can be fixed.');
  } finally {
    EXPORTS.splice(EXPORTS.indexOf(fake), 1);
  }
});

test('a field another kind uses, sent as null, counts as left out in add_objects and change_objects', async () => {
  const { t, p, c } = await fresh();
  const spot = await t.tool('add_objects', { objects: [{ kind: 'point', name: 'Spot', at: [c.x, c.y, 101], points: null, closed: null, interval: null }], reason: 'spot' });
  assert.equal(spot.isError, false, spot.summary);
  const line = await t.tool('add_objects', { objects: [{ kind: 'line', name: 'Kerb', points: [[c.x, c.y, 100], [c.x + 10, c.y, 100], [c.x + 10, c.y + 10, 100]], closed: true, interval: null, at: null }], reason: 'kerb' });
  assert.equal(line.isError, false, line.summary);
  const surf = await t.tool('add_objects', { objects: [{ kind: 'surface', points: grid(c.x, c.y, 3, 5, () => 1), closed: null, at: null }], reason: 'surface' });
  assert.equal(surf.isError, false, surf.summary);
  const ch = await t.tool('change_objects', { seq: surf.data.project.seq, changes: [{ object: 'L1', value: { points: [[c.x, c.y, 100], [c.x + 20, c.y, 100], [c.x + 20, c.y + 20, 100]], interval: null, at: null } }], reason: 'Longer kerb' });
  assert.equal(ch.isError, false, ch.summary);
  // A field of its own sent as null is left as it is, not cleared.
  const keep = await t.tool('change_objects', { changes: [{ object: 'L1', value: { name: 'Kerb line', closed: null } }], reason: 'Rename' });
  assert.equal(keep.isError, false, keep.summary);
  const l1 = docOf(t, p.id).objects.find(o => o.id === 'L1');
  assert.equal(l1.closed, true);
  assert.equal(l1.name, 'Kerb line');
  // A field no kind has is still refused, and a level taken away with a path still works.
  const odd = await t.tool('change_objects', { changes: [{ object: 'L1', value: { colour: null, closed: false } }], reason: 'x' });
  assert.equal(odd.isError, false, odd.summary);
  const gone = await t.tool('change_objects', { changes: [{ object: 'L1', path: 'points.0.z', value: null }], reason: 'x' });
  assert.equal(gone.isError, false, gone.summary);
  assert.equal(docOf(t, p.id).objects.find(o => o.id === 'L1').points[0].z, null);
  const real = await t.tool('change_objects', { changes: [{ object: 'L1', value: { colour: 'red' } }], reason: 'x' });
  assert.equal(real.isError, true);
});

test('change_legs checks the leg count it ends with, mixes the additions and removals so each step is allowed, and takes each leg once', async () => {
  const { t, p } = await fresh();
  const tee = await t.tool('change_legs', { option: 'A', remove: ['W'], reason: 'A T junction' });
  assert.equal(tee.isError, false, tee.summary);
  // 3 legs, 4 added and 1 taken away: 6 at the end, which is allowed.
  const six = await t.tool('change_legs', { option: 'A', add: [30, 135, 225, 320].map(bearing => ({ bearing })), remove: ['E'], reason: 'Six legs' });
  assert.equal(six.isError, false, six.summary);
  assert.deepEqual(six.data.legs.map(l => l.id).sort(), ['N', 'NE', 'NW', 'S', 'SE', 'SW']);
  assert.equal((await t.tool('undo', {})).isError, false);
  const refusals = [
    [{ add: [30, 135, 225, 320].map(bearing => ({ bearing })) }, 'Option A would have 7 legs after this change (it has 3, adding 4); a roundabout here has at most 6.'],
    [{ remove: ['N', 'E'] }, 'Option A would have 1 leg after this change (it has 3, taking away 2); a roundabout needs at least 3.'],
    [{ remove: ['Q'] }, 'Option A has no leg "Q". Its legs are N, E and S.'],
  ];
  for (const [args, want] of refusals) {
    const r = await t.tool('change_legs', { option: 'A', reason: 'x', ...args });
    assert.equal(r.isError, true, JSON.stringify(args));
    assert.equal(r.summary, want);
  }
  await t.tool('change_legs', { option: 'A', add: [{ bearing: 270.6, name: 'West leg' }, { bearing: 45 }], reason: 'Five' });
  const seven = await t.tool('change_legs', { option: 'A', add: [{ bearing: 135 }, { bearing: 315 }], reason: 'x' });
  assert.equal(seven.summary, 'Option A would have 7 legs after this change (it has 5, adding 2); a roundabout here has at most 6.');
  // The same leg named twice is taken away once.
  const twice = await t.tool('change_legs', { option: 'A', remove: ['E', 'E'], reason: 'No east leg' });
  assert.equal(twice.isError, false, twice.summary);
  assert.equal(twice.data.legs.length, 4);
  assert.equal(docOf(t, p.id).options[0].round.legs.some(l => l.id === 'E'), false);
});

test('get_objects answers stay small: a long list of points comes in parts, and at most 50 objects in one answer', async () => {
  const { t, c } = await fresh();
  assert.equal(getObjects.POINTS_MAX, 1000);
  assert.equal(getObjects.OBJECTS_MAX, 50);
  await t.tool('add_objects', { objects: [bigSurface(5000, c.x - 250, c.y - 250)], reason: 'Big' });
  const first = await t.tool('get_objects', { objects: ['S1'], points: true });
  assert.equal(first.isError, false, first.summary);
  const o = first.data.objects[0];
  assert.equal(o.points.length, 1000);
  assert.equal(o.points_from, 0);
  assert.equal(o.points_next, 1000);
  assert.ok(first.content[1].text.length < 40_000, `${first.content[1].text.length} characters`);
  assert.match(first.summary, /Points 1 to 1,000 of 5,000 of Surface 1 are listed \(points\.0 to points\.999\)\. Ask again with from: 1000 for the next\./);
  const last = await t.tool('get_objects', { objects: ['S1'], points: true, from: 4500 });
  assert.equal(last.data.objects[0].points.length, 500);
  assert.equal(last.data.objects[0].points_from, 4500);
  assert.equal(last.data.objects[0].points_next, undefined);
  const p4500 = docOf(t, first.data.project.id).objects[0].points[4500];
  assert.deepEqual(last.data.objects[0].points[0], [p4500.x, p4500.y, p4500.z], 'the first one given is points.4500');
  const past = await t.tool('get_objects', { objects: ['S1'], points: true, from: 5000 });
  assert.equal(past.isError, true);
  assert.equal(past.summary, 'Surface 1 has 5,000 points, points.0 to points.4999, so from must be below 5000.');
  // Two objects with more points than one answer holds: one at a time.
  await t.tool('add_objects', { objects: [{ kind: 'surface', name: 'Pad', points: grid(c.x, c.y, 3, 5, () => 1) }], reason: 'Pad' });
  const two = await t.tool('get_objects', { points: true });
  assert.equal(two.isError, true);
  assert.equal(two.summary, 'Those objects hold 5,009 points, more than 1,000 in one answer. Ask for the points of one object at a time; a long list comes in parts (from).');
  const small = await t.tool('get_objects', { objects: ['S2'], points: true });
  assert.equal(small.data.objects[0].points.length, 9);
  assert.equal(small.data.objects[0].points_from, undefined);
  // 60 objects: the first 50 in full, the other ids listed.
  const t2 = await fresh();
  const pts = Array.from({ length: 60 }, (_, i) => ({ kind: 'point', at: [t2.c.x + i, t2.c.y, 100] }));
  await t2.t.tool('add_objects', { objects: pts.slice(0, 50), reason: 'Points' });
  await t2.t.tool('add_objects', { objects: pts.slice(50), reason: 'More points' });
  const all = await t2.t.tool('get_objects', {});
  assert.equal(all.data.objects.length, 50);
  assert.equal(all.data.objects_total, 60);
  assert.deepEqual(all.data.more_ids, Array.from({ length: 10 }, (_, i) => `P${51 + i}`));
  assert.match(all.summary, /And 10 more objects not shown: P51, P52, .* and P60\. Name them in objects \(at most 50 at a time\) to see them\.$/);
  const named = await t2.t.tool('get_objects', { objects: Array.from({ length: 51 }, (_, i) => `P${i + 1}`) });
  assert.equal(named.isError, true);
  assert.match(named.summary, /objects holds at most 50 items \(got 51\)\./);
});

test('an object added or moved far from every option\'s centre is named in the answer', async () => {
  const { t, c } = await fresh();
  const pad = await t.tool('add_objects', { objects: [{ kind: 'surface', name: 'Pad', points: [[0, 0, 100], [200, 0, 100], [200, 200, 101], [0, 200, 101]] }], reason: 'pad' });
  assert.equal(pad.isError, false, pad.summary);
  assert.match(pad.summary, /Pad \(S1\) is about 1,3\d\d miles from the nearest option's centre \(Option A, at x 6638894\.89, y 1987310\.58\), far outside the drawing she sees\. Coordinates are the project's state plane feet\. If it belongs near the roundabout, undo this and give it again in those coordinates\. Say "undo" to put it back\.$/);
  assert.equal(pad.data.far.length, 1);
  assert.equal(pad.data.far[0].option, 'A');
  assert.ok(pad.data.far[0].miles > 1200 && pad.data.far[0].miles < 1400, `${pad.data.far[0].miles}`);
  // Near the roundabout: no such line.
  const near = await ground(t, c);
  assert.equal(near.data.far, undefined);
  assert.doesNotMatch(near.summary, /miles/);
  // A line passing the roundabout though it runs on for miles is near; a move of 5 miles is named.
  const road = await t.tool('add_objects', { objects: [{ kind: 'line', name: 'Road', points: [[c.x - 30000, c.y, null], [c.x + 30000, c.y, null]] }], reason: 'Road' });
  assert.equal(road.data.far, undefined);
  const away = await t.tool('move_objects', { objects: ['S2'], dx: 26400, reason: 'Five miles east' });
  assert.match(away.summary, /Ground \(S2\) is now about 5 miles from the nearest option's centre/);
  // Already far, moved a little: not named again.
  const again = await t.tool('move_objects', { objects: ['S2'], dx: 10, reason: 'Nudge' });
  assert.equal(again.data.far, undefined);
});

test('new_project made again with the same name within ten minutes gives back the same project, and says it cannot be undone', async () => {
  const { t } = await fresh();
  const one = await t.tool('new_project', { name: 'Elm and 5th' });
  assert.equal(one.isError, false, one.summary);
  const id = one.data.project.id;
  const two = await t.tool('new_project', { name: ' elm and  5th ' });
  assert.equal(two.isError, false, two.summary);
  assert.equal(two.data.project.id, id);
  assert.equal(two.data.again, true);
  assert.match(two.summary, new RegExp(`^A project called "Elm and 5th" \\(${id}\\) was made less than a minute ago, so no second copy was made\\. `));
  assert.match(two.summary, /Her page opens it from this link, in the browser where First Pass is open: https:\/\/fp\.test\/#p=\w+&o=A \. Name it in your next calls: project "\w+"\. To start another project, give it a different name\.$/);
  const names = (await t.call('GET', '/api/projects')).json.projects.map(x => x.name);
  assert.deepEqual(names.filter(n => n === 'Elm and 5th').length, 1);
  // Another place is another project, and so is the same name after ten minutes.
  const la = await t.tool('new_project', { name: 'Elm and 5th', lat: 34.0522, lon: -118.2437 });
  assert.notEqual(la.data.project.id, id);
  assert.equal(la.data.again, undefined);
  t.run('UPDATE projects SET created_at = created_at - 11 * 60 * 1000');
  const later = await t.tool('new_project', { name: 'Elm and 5th' });
  assert.notEqual(later.data.project.id, id);
  // The description says it cannot be undone, and its hints say it is a write that does not destroy and can be repeated.
  const tool = await listed(t, 'new_project');
  assert.match(tool.description, /cannot be undone/);
  assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  assert.notDeepEqual(tool.annotations, UNDOABLE_WRITE);
  assert.notDeepEqual(tool.annotations, READ_ONLY);
});
