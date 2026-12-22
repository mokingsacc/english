// GET /api/projects/:id/export/<option>.dxf and <option>.xml: the option as a DXF to save with every object, or the
// project's surfaces as LandXML, the same text the page builds in her browser from the same project
// (public/js/engine/export/), with a download header; refusals in plain words (an option or a file ending there is not,
// a shape that cannot be built, no surface for LandXML, no key, another user's project). A line with levels on only some
// points no longer stops the file: it is drawn flat on its own layer and the file's note names it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import { evaluate } from '../../public/js/engine/evaluate.js';
import { toDxf, checkDxf } from '../../public/js/engine/export/dxf.js';
import { toLandXml, checkLandXml } from '../../public/js/engine/export/landxml.js';
import { exportFileName } from '../../public/js/engine/export/index.js';
import { sampleDrawing } from '../golden/sample-drawing.mjs';

const today = () => new Date().toISOString().slice(0, 10);

test('an option as a DXF: the page\'s own text, a download header, and never cached', async () => {
  const t = await setup();
  const p = await t.newProject();
  const r = await t.call('GET', `/api/projects/${p.id}/export/A.dxf`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/dxf');
  assert.equal(r.headers.get('content-disposition'), `attachment; filename="${exportFileName(p.name, 'A', 'dxf')}"`);
  assert.equal(r.headers.get('content-disposition'), 'attachment; filename="Sample-roundabout-A.dxf"');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.ok(r.headers.get('x-trace-id'), 'traced like every /api call');
  const opt = p.options[0];
  const page = toDxf(evaluate(opt.round, p.rules), { name: p.name, epsg: p.epsg, option: { id: opt.id, name: opt.name }, date: today() });
  assert.equal(r.text, page, 'the same text as the page builds from the same project');
  assert.deepEqual(checkDxf(r.text).problems, []);
  assert.match(r.text, /CCS83 zone 2 \(EPSG 2226\)/);
});

test('the export follows the drawing: a change, then another option', async () => {
  const t = await setup();
  const p = await t.newProject();
  await t.call('POST', `/api/projects/${p.id}/changes`, { body: { ops: [{ op: 'set', option: 'A', path: 'icd', value: 150 }, { op: 'add_option', from: 'A' }] } });
  const proj = (await t.call('GET', `/api/projects/${p.id}`)).json.project;
  assert.deepEqual(proj.options.map(o => o.id), ['A', 'B']);
  const b = await t.call('GET', `/api/projects/${p.id}/export/B.dxf`);
  assert.equal(b.status, 200);
  assert.equal(b.headers.get('content-disposition'), 'attachment; filename="Sample-roundabout-B.dxf"');
  // The inscribed circle is written as true arcs of radius 75 ft about the center.
  const c = proj.options[1].round.center;
  const arcs = [...b.text.matchAll(/  8\r\nFP-INSCRIBED\r\n100\r\nAcDbCircle\r\n 10\r\n([^\r]+)\r\n 20\r\n([^\r]+)\r\n 30\r\n0\.0\r\n 40\r\n([^\r]+)\r\n/g)];
  assert.ok(arcs.length >= 2);
  for (const m of arcs) {
    assert.ok(Math.abs(Number(m[1]) - c.x) < 1e-6 && Math.abs(Number(m[2]) - c.y) < 1e-6);
    assert.equal(Number(m[3]), 75);
  }
  assert.match(b.text, /Option B of Sample roundabout\./);
});

test('refusals in plain words: no such option, a file ending it does not make, a shape that cannot be built', async () => {
  const t = await setup();
  const p = await t.newProject();
  const none = await t.call('GET', `/api/projects/${p.id}/export/C.dxf`);
  assert.equal(none.status, 404);
  assert.equal(none.json.error, 'There is no option C in this project.');
  assert.equal(none.headers.get('cache-control'), 'no-store');
  const ending = await t.call('GET', `/api/projects/${p.id}/export/A.dwg`);
  assert.equal(ending.status, 404);
  assert.equal(ending.json.error, 'Ask for a file as <option id>.dxf for the DXF drawing or <option id>.xml for the LandXML surfaces, such as A.dxf.');
  assert.equal((await t.call('GET', `/api/projects/nope/export/A.dxf`)).status, 404);
  assert.equal((await t.call('GET', `/api/projects/${p.id}/export/A.dxf`, { key: null })).status, 401);
  assert.equal((await t.call('GET', `/api/projects/${p.id}/export/A.dxf`, { key: t.bob.key })).status, 404);
  assert.equal((await t.call('POST', `/api/projects/${p.id}/export/A.dxf`, { body: {} })).status, 405);

  // Three legs crowded together: stored (each number is in range) but not buildable.
  const bad = await t.newProject({ name: 'Crowded', round: { center: { x: 6e6, y: 2e6 }, icd: 80, legs: [{ id: 'N', bearing: 0 }, { id: 'E', bearing: 8 }, { id: 'S', bearing: 180 }] } });
  assert.equal(evaluate(bad.options[0].round, {}).ok, false, 'the engine cannot build it');
  const r = await t.call('GET', `/api/projects/${bad.id}/export/A.dxf`);
  assert.equal(r.status, 422);
  assert.match(r.json.error, /^This option cannot be built, so there is no drawing to export\. /);
});

test('units: survey feet by default, international feet when asked, anything else refused in plain words', async () => {
  const t = await setup();
  const p = await t.newProject();
  const plain = await t.call('GET', `/api/projects/${p.id}/export/A.dxf`);
  const survey = await t.call('GET', `/api/projects/${p.id}/export/A.dxf?units=survey`);
  assert.equal(survey.status, 200);
  assert.equal(survey.text, plain.text);
  const intl = await t.call('GET', `/api/projects/${p.id}/export/A.dxf?units=international`);
  assert.equal(intl.status, 200);
  assert.equal(intl.headers.get('content-type'), 'application/dxf');
  const bad = await t.call('GET', `/api/projects/${p.id}/export/A.dxf?units=meters`);
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /^Units are survey .* or international/);
});

/** A project with the golden drawing's objects added through the changes route, as she or Claude would add them. */
async function withObjects(t) {
  const p = await t.newProject();
  const { objects } = sampleDrawing();
  const ops = objects.map(({ id, kind, name, ...fields }) => ({ op: 'add_object', id, object: { kind, name, ...fields } }));
  const r = await t.call('POST', `/api/projects/${p.id}/changes`, { body: { ops } });
  assert.equal(r.status, 200, r.text);
  const proj = (await t.call('GET', `/api/projects/${p.id}`)).json.project;
  assert.deepEqual(proj.objects.map((o) => o.id), ['P1', 'L1', 'L2', 'S1']);
  return proj;
}

test('a DXF with objects: the page\'s own text, every object in it, and it passes the check', async () => {
  const t = await setup();
  const p = await withObjects(t);
  const r = await t.call('GET', `/api/projects/${p.id}/export/A.dxf`);
  assert.equal(r.status, 200, r.text);
  const opt = p.options[0];
  assert.equal(r.text, toDxf(evaluate(opt.round, p.rules), { name: p.name, epsg: p.epsg, option: { id: opt.id, name: opt.name }, date: today(), objects: p.objects }));
  const c = checkDxf(r.text);
  assert.deepEqual(c.problems, []);
  assert.equal(c.counts.POINT, 1);
  assert.equal(c.counts.POLYLINE, 2);
  assert.equal(c.counts['3DFACE'], 10);
});

test('LandXML: the surfaces as a download named for the project, the writer\'s text, checked, and the same for every option', async () => {
  const t = await setup();
  const p = await withObjects(t);
  const r = await t.call('GET', `/api/projects/${p.id}/export/A.xml`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.headers.get('content-type'), 'application/xml');
  assert.equal(r.headers.get('content-disposition'), 'attachment; filename="Sample-roundabout-surfaces.xml"');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(checkLandXml(r.text).problems, []);
  assert.deepEqual(checkLandXml(r.text).counts, { surfaces: 1, points: 10, faces: 10 });
  // The server stamps the time it made the file; apart from that it is the page's text.
  const m = /date="(\d{4}-\d{2}-\d{2})" time="(\d{2}:\d{2}:\d{2})"/.exec(r.text);
  assert.ok(m, 'a date and a time');
  assert.equal(r.text, toLandXml(null, { name: p.name, epsg: p.epsg, date: m[1], time: m[2], objects: p.objects }));
  const intl = await t.call('GET', `/api/projects/${p.id}/export/A.xml?units=international`);
  assert.match(intl.text, /linearUnit="foot"/);
  await t.call('POST', `/api/projects/${p.id}/changes`, { body: { ops: [{ op: 'add_option', from: 'A' }] } });
  const b = await t.call('GET', `/api/projects/${p.id}/export/B.xml`);
  assert.equal(b.status, 200);
  assert.equal(b.headers.get('content-disposition'), 'attachment; filename="Sample-roundabout-surfaces.xml"');
  assert.equal(b.text.replace(/time="[^"]*"/, ''), r.text.replace(/time="[^"]*"/, ''));
  assert.equal((await t.call('GET', `/api/projects/${p.id}/export/C.xml`)).status, 404);
});

test('refusals in plain words: no surface for LandXML; a line with levels on only some points is drawn flat and named', async () => {
  const t = await setup();
  const p = await t.newProject();
  const none = await t.call('GET', `/api/projects/${p.id}/export/A.xml`);
  assert.equal(none.status, 422);
  assert.equal(none.json.error, 'This project has no surface, so there is nothing to put in a LandXML file. Make a surface first, or save a DXF drawing instead.');
  assert.equal(none.headers.get('cache-control'), 'no-store');
  const add = await t.call('POST', `/api/projects/${p.id}/changes`, { body: { ops: [{ op: 'add_object', object: { kind: 'line', name: 'Half levelled', points: [[6638900, 1987300, 1], [6638910, 1987300, null], [6638920, 1987300, 2]] } }] } });
  assert.equal(add.status, 200, add.text);
  const half = await t.call('GET', `/api/projects/${p.id}/export/A.dxf`);
  assert.equal(half.status, 200, half.text.slice(0, 300));
  assert.deepEqual(checkDxf(half.text).problems, []);
  assert.ok(half.text.includes('\r\nFP-LINE-NO-ELEV\r\n'), 'on its own layer');
  assert.ok(half.text.includes('\r\nHalf levelled has an elevation on 2 of its 3 points, so it is drawn flat at 0 on the layer FP-LINE-NO-ELEV, without its elevations. Give the other points an elevation to draw it in 3D.\r\n'), 'the note names it');
});

test('a file that fails its own check is never sent: 500 and one plain sentence', async () => {
  const { exportById } = await import('../../public/js/engine/export/index.js');
  const t = await setup();
  const p = await t.newProject();
  const dxf = exportById('dxf');
  const real = dxf.check;
  dxf.check = () => ({ ok: false, problems: ['The handle 1A is used twice.'] });
  try {
    const r = await t.call('GET', `/api/projects/${p.id}/export/A.dxf`);
    assert.equal(r.status, 500);
    assert.equal(r.json.error, 'The file failed its own check, so it was not sent. The handle 1A is used twice. Use Report a problem so it can be fixed.');
    assert.doesNotMatch(r.text, /SECTION/, 'no part of the file goes out');
  } finally {
    dxf.check = real;
  }
});
