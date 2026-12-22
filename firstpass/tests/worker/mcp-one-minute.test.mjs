// The one minute test from docs/design.md (Phase 2), driven through the connector as Claude would drive it: "make a 200 by
// 200 ft surface that falls 2% to the east with a 5 ft mound in the middle, and a closed shape round it", seen by her
// page's poll with contour lines; she drags one point up and undoes it on the page; "lower the mound by 2 ft"; undo.
// The 3D view and the downloads are other parts' tests; here export_link offers every format.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import { shapeOf } from '../../src/worker/engine.js';
import { EXPORTS } from '../../public/js/engine/export/index.js';

const r3 = v => Math.round(v * 1000) / 1000;
const docText = (t, id) => t.row('SELECT doc FROM projects WHERE id = ?', id).doc;

test('the one minute test through the connector', async () => {
  const t = await setup();
  const p = await t.newProject();   // the project open on her page
  const poll = async since => (await t.call('GET', `/api/projects/${p.id}/changes?since=${since}`)).json;

  // Claude reads the project first: where the drawing is.
  const gp = await t.tool('get_project', {});
  assert.equal(gp.isError, false);
  const c = gp.data.options[0].center;

  // The ground: 200 by 200 ft about the roundabout's centre, 10 ft grid, falling 2% to the east (level 100 ft at the
  // centre), with a cone 5 ft high and 40 ft across its base in the middle. The shape round it: 10 ft outside.
  const plane = x => 100 - 0.02 * (x - c.x);
  const mound = (x, y) => 5 * Math.max(0, 1 - Math.hypot(x - c.x, y - c.y) / 40);
  const points = [];
  for (let j = 0; j <= 20; j++) {
    for (let i = 0; i <= 20; i++) {
      const x = r3(c.x - 100 + 10 * i), y = r3(c.y - 100 + 10 * j);
      points.push([x, y, r3(plane(x) + mound(x, y))]);
    }
  }
  const ring = [[-110, -110], [110, -110], [110, 110], [-110, 110]].map(([dx, dy]) => [r3(c.x + dx), r3(c.y + dy), null]);
  const started = Date.now();
  const add = await t.tool('add_objects', {
    objects: [{ kind: 'surface', name: 'Ground', points }, { kind: 'line', name: 'Site boundary', closed: true, points: ring }],
    reason: 'Ground falling 2% east with a 5 ft mound, and a shape round it',
  });
  assert.equal(add.isError, false, add.summary);
  assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
  assert.match(add.summary, /^Added Ground and Site boundary\. Ground \(S1, surface\): Points 441, .*Minimum elevation 98 ft, Maximum elevation 105 ft, .*Contours every 1 ft, \d+ lines\. Site boundary \(L1, line\): Points 4, Perimeter 880 ft, Area 48400 sq ft\. Say "undo" to put it back\.$/);
  const ground = add.data.objects[0];
  assert.deepEqual([ground.measures.points, ground.measures.planArea, ground.measures.lowest, ground.measures.highest], [441, 40000, 98, 105]);
  assert.ok(ground.contours.lines >= 7);

  // Her page: the next poll brings Claude's step, named by the reason, and both objects; the surface draws with contours.
  const seen = await poll(0);
  assert.equal(seen.changes.length, 1);
  assert.equal(seen.changes[0].actor, 'claude');
  assert.equal(seen.changes[0].summary, 'Ground falling 2% east with a 5 ft mound, and a shape round it');
  assert.deepEqual(seen.project.objects.map(o => [o.id, o.kind, o.name]), [['S1', 'surface', 'Ground'], ['L1', 'line', 'Site boundary']]);
  assert.equal(seen.project.objects[1].closed, true);
  const shape = shapeOf(seen.project.objects[0]);
  assert.ok(shape.mesh.tris.length / 3 === 800 && shape.contours.length >= 7);
  for (const level of [99, 100, 101, 102, 103, 104]) assert.ok(shape.contours.some(k => k.z === level), `a contour at ${level} ft`);

  // She drags one point up on her page and presses undo there (the page's own change and undo, through the API).
  const beforeDrag = docText(t, p.id);
  const drag = await t.call('POST', `/api/projects/${p.id}/changes`, { body: { ops: [{ op: 'set_object', object: 'S1', path: 'points.0.z', value: r3(points[0][2] + 3) }] } });
  assert.equal(drag.status, 200, drag.text);
  assert.equal(drag.json.change.summary, 'Elevation of point 1 of Ground set to 105 ft (was 102 ft)');
  const pageUndo = await t.call('POST', `/api/projects/${p.id}/undo`, { body: {} });
  assert.equal(pageUndo.status, 200, pageUndo.text);
  assert.equal(docText(t, p.id), beforeDrag);

  // "Lower the mound by 2 ft": Claude reads the points, finds the mound (above the 2% plane) and lowers it to 3 ft high,
  // each mound point in proportion, as one change.
  const got = await t.tool('get_objects', { objects: ['S1'], points: true });
  assert.equal(got.isError, false, got.summary);
  const pts = got.data.objects[0].points;
  const changes = [];
  pts.forEach(([x, , z], i) => {
    const h = r3(z - plane(x));
    if (h > 0.0005) changes.push({ object: 'S1', path: `points.${i}.z`, value: r3(plane(x) + h * 3 / 5) });
  });
  assert.equal(changes.length, 45, "the mound: every grid point less than 40 ft from the middle");
  const beforeLower = docText(t, p.id);
  const seq = (await t.tool('get_project', {})).data.project.seq;
  const lower = await t.tool('change_objects', { changes, reason: 'Lower the mound by 2 ft' });
  assert.equal(lower.isError, false, lower.summary);
  assert.equal(lower.data.objects[0].measures.highest, 103);
  assert.equal(lower.data.objects[0].measures.lowest, 98);
  assert.match(lower.summary, /^Elevation of point \d+ of Ground set to [\d.]+ ft \(was [\d.]+ ft\) and \d+ more changes\. Ground \(S1, surface\): .*Maximum elevation 103 ft/);
  const lowered = await poll(seq);
  assert.equal(lowered.changes[0].summary, 'Lower the mound by 2 ft');
  assert.equal(Math.max(...lowered.project.objects[0].points.map(q => q.z)), 103);

  // Undo, through the connector: the mound is 5 ft again, the stored project the very text it was.
  const u = await t.tool('undo', {});
  assert.equal(u.isError, false, u.summary);
  assert.match(u.summary, /^Undo: Lower the mound by 2 ft \(change \d+\)\. To put it back, call undo with seq \d+\.$/);
  assert.equal(docText(t, p.id), beforeLower);
  assert.equal((await t.tool('get_objects', { objects: ['S1'] })).data.objects[0].measures.highest, 105);

  // She exports: Claude's link offers every file type the page can make.
  const link = await t.tool('export_link', { option: 'A' });
  assert.deepEqual(link.data.links.map(l => l.format), EXPORTS.map(e => e.id));
});
