// The page's EXPORT (public/js/commands/export.js) without a browser: the file it builds for the option on screen is
// the DXF writer's text for that option's result and the project's objects with her local date, named
// <project>-<option>.dxf, or the LandXML writer's text for the project's surfaces, named <project>-surfaces.xml; a shape
// that cannot be built, an empty screen and a project with no surface answer in plain words; a line with levels on only
// some points is saved flat and named on its own line after the saved line; a file that fails its own check is never
// handed to the browser; the command asks which file (Enter takes DXF; XML, and LANDXML as the ribbon names it, take the
// LandXML file; a word that names neither is refused by the command line as any option is), echoes what it saved and
// hands the text to the download step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, localDate, localTime, savedLine, formatPromptText, exportLinkAnswers, exportByWord, keywordOf } from '../../public/js/commands/export.js';
import { matchKeyword } from '../../public/js/commands/parser.js';
import exportCommand from '../../public/js/commands/export.js';
import { sampleProject } from '../../public/js/app/sample.js';
import { evaluate } from '../../public/js/engine/evaluate.js';
import { toDxf, checkDxf } from '../../public/js/engine/export/dxf.js';
import { toLandXml, checkLandXml } from '../../public/js/engine/export/landxml.js';
import { EXPORTS, exportById } from '../../public/js/engine/export/index.js';
import { sampleDrawing } from '../golden/sample-drawing.mjs';
import { layerView, OFF_AT_FIRST } from '../../public/js/draw/layer-view.js';

function fakeApp(project, optionId = 'A') {
  return {
    project: () => project,
    option: () => (project ? project.options.find((o) => o.id === optionId) : null),
    evaluateOption: (o) => evaluate(o.round, project.rules || {}),
    layerView: () => layerView(project),
    store: { get: () => ({ layersOff: OFF_AT_FIRST, turns: null }) },
  };
}

test('localDate is her own calendar day as YYYY-MM-DD', () => {
  assert.equal(localDate(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(localDate(new Date(2026, 10, 11, 0, 1)), '2026-11-11');
  assert.match(localDate(), /^\d{4}-\d{2}-\d{2}$/);
});

test('buildExport: the writer\'s text for the option on screen, its name, and the DXF type', () => {
  const p = sampleProject();
  const opt = p.options[0];
  const r = buildExport(fakeApp(p));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.file, 'Sample-roundabout-A.dxf');
  assert.equal(r.mime, 'application/dxf');
  const want = toDxf(evaluate(opt.round, p.rules || {}), { name: p.name, epsg: p.epsg, option: { id: opt.id, name: opt.name }, date: localDate(), off: OFF_AT_FIRST });
  assert.equal(r.text, want);
  assert.equal(r.units, 'survey', 'US survey feet unless Settings says otherwise');
  assert.match(r.text, /\$INSUNITS\r\n 70\r\n21\r\n/);
  assert.deepEqual(checkDxf(r.text).problems, []);
  const intl = buildExport(fakeApp(p), undefined, { units: 'international' });
  assert.equal(intl.text, toDxf(evaluate(opt.round, p.rules || {}), { name: p.name, epsg: p.epsg, option: { id: opt.id, name: opt.name }, date: localDate(), units: 'international', off: OFF_AT_FIRST }));
  assert.match(intl.text, /\$INSUNITS\r\n 70\r\n2\r\n/);
});

test('the saved line names the units, the zone and how to insert the file', () => {
  assert.equal(savedLine('A.dxf', 2229), 'Saved A.dxf in US survey feet, California zone 5 (EPSG 2229). Insert it at 0,0 with scale 1.');
  assert.equal(savedLine('A.dxf', 2226, 'international'), 'Saved A.dxf with its units set to feet, California zone 2 (EPSG 2226). Insert it at 0,0 with scale 1.');
  assert.equal(savedLine('A.dxf', 3310), 'Saved A.dxf in US survey feet, EPSG 3310. Insert it at 0,0 with scale 1.');
});

test('buildExport refuses in plain words: nothing on screen, or a shape that cannot be built', () => {
  assert.deepEqual(buildExport(fakeApp(null)), { ok: false, error: 'There is no option on screen to export.' });
  const p = sampleProject();
  p.options[0].round.icd = 5000;
  const r = buildExport(fakeApp(p));
  assert.equal(r.ok, false);
  assert.match(r.error, /^This option cannot be built, so there is no drawing to export\. /);
  assert.doesNotMatch(r.error, /undefined|NaN|Error:/);
});

/** Runs EXPORT with a stand-in for the browser's download (an anchor that records its file name and the text's
 * size) and for the command line's keyword prompt, which as the runner does gives the default for Enter and the option
 * a typed word matches (the command line's own matchKeyword), else null (as if she pressed Esc after the refusal);
 * answer is what she types at the file type question. { asked, saved, echoes } */
async function runExport(project, answer = '') {
  const echoes = [], saved = [], asked = [];
  const g = globalThis;
  const had = { document: g.document, URL: g.URL };
  g.document = { createElement: () => ({ style: {}, click() { saved.push(this.download); }, remove() {} }), body: { appendChild() {} } };
  const realURL = g.URL;
  g.URL = Object.assign(function U(...a) { return new realURL(...a); }, { createObjectURL: () => 'blob:x', revokeObjectURL() {} });
  try {
    const app = fakeApp(project);
    await exportCommand.run({
      app, option: app.option, project: app.project, echo: (t, kind) => echoes.push([t, kind]),
      keyword: async (spec) => { asked.push(spec); return answer === '' ? spec.def : matchKeyword(spec.keywords, answer); },
    });
  } finally {
    g.document = had.document;
    g.URL = had.URL;
  }
  return { asked, saved, echoes };
}

test('EXPORT asks which file, Enter takes DXF, and echoes the file it saved with the option and the zone', async () => {
  assert.deepEqual(EXPORTS.map((e) => e.ext), ['dxf', 'xml']);
  const { asked, saved, echoes } = await runExport(sampleProject());
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].keywords, ['DXF', 'landXML'], 'the capitals are what she types, the CAD way: XML, or the whole word');
  assert.equal(asked[0].def, 'DXF');
  assert.equal(asked[0].text, 'Enter a file type, DXF for the DXF drawing or XML for the LandXML surfaces');
  assert.equal(formatPromptText(), asked[0].text);
  assert.deepEqual(saved, ['Sample-roundabout-A.dxf']);
  assert.deepEqual(echoes, [['Saved Sample-roundabout-A.dxf in US survey feet, California zone 2 (EPSG 2226). Insert it at 0,0 with scale 1.', 'done']]);
});

test('EXPORT, XML: the surfaces as LandXML when there are some, and one plain line when there are none', async () => {
  const none = await runExport(sampleProject(), 'XML');
  assert.deepEqual(none.saved, [], 'nothing is downloaded');
  assert.deepEqual(none.echoes, [['Not exported: This project has no surface, so there is nothing to put in a LandXML file. Make a surface first, or save a DXF drawing instead.', 'error']]);
  const { project } = sampleDrawing();
  const some = await runExport(project, 'XML');
  assert.deepEqual(some.saved, ['Sample-roundabout-surfaces.xml']);
  assert.deepEqual(some.echoes, [['Saved Sample-roundabout-surfaces.xml in US survey feet, California zone 2 (EPSG 2226). Import it as a LandXML file.', 'done']]);
});

test('buildExport: the objects go into the DXF, and the LandXML is the writer\'s text with her local date and time', () => {
  const { project } = sampleDrawing();
  const opt = project.options[0];
  const now = new Date(2026, 11, 2, 9, 30, 0);
  const d = buildExport(fakeApp(project), exportById('dxf'), { units: 'survey', now });
  assert.equal(d.ok, true, d.error);
  assert.equal(d.text, toDxf(evaluate(opt.round, project.rules), { name: project.name, epsg: project.epsg, option: { id: 'A', name: opt.name }, date: '2026-12-02', objects: project.objects, off: OFF_AT_FIRST }));
  assert.equal(d.counts.POINT, 1);
  assert.equal(d.counts['3DFACE'], 10);
  const x = buildExport(fakeApp(project), exportById('landxml'), { units: 'survey', now });
  assert.equal(x.ok, true, x.error);
  assert.equal(x.file, 'Sample-roundabout-surfaces.xml');
  assert.equal(x.mime, 'application/xml');
  assert.equal(x.text, toLandXml(null, { name: project.name, epsg: project.epsg, date: '2026-12-02', time: '09:30:00', objects: project.objects }));
  assert.deepEqual(checkLandXml(x.text).problems, []);
  assert.equal(localTime(now), '09:30:00');
  // The surfaces do not need the roundabout: an option that cannot be built still gives its LandXML.
  project.options[0].round.icd = 5000;
  assert.equal(buildExport(fakeApp(project), exportById('landxml'), { now }).ok, true);
  assert.equal(buildExport(fakeApp(project), exportById('dxf'), { now }).ok, false);
});

test('a line with levels on only some points is saved flat on its own layer, and she reads why on the line after', async () => {
  // The review of 2 Dec 2026: one such line used to stop every DXF of the project.
  const { project } = sampleDrawing();
  project.objects[1].points[1].z = null;
  const said = 'Ditch flow line has an elevation on 3 of its 4 points, so it is drawn flat at 0 on the layer FP-LINE-NO-ELEV, without its elevations. Give the other points an elevation to draw it in 3D.';
  const r = buildExport(fakeApp(project), exportById('dxf'));
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.notes, [said]);
  assert.deepEqual(checkDxf(r.text).problems, []);
  const { saved, echoes } = await runExport(project, 'DXF');
  assert.deepEqual(saved, ['Sample-roundabout-A.dxf']);
  assert.deepEqual(echoes, [['Saved Sample-roundabout-A.dxf in US survey feet, California zone 2 (EPSG 2226). Insert it at 0,0 with scale 1.', 'done'], [said, 'note']]);
  assert.deepEqual(buildExport(fakeApp(sampleDrawing().project), exportById('dxf')).notes, [], 'a drawing with every level given has nothing to add');
});

test('the file type: DXF, or XML and the whole word LANDXML (the ribbon button\'s name) in any case; anything else is refused', async () => {
  // The review of 2 Dec 2026: "EXPORT LANDXML" was refused though the button says LandXML.
  assert.deepEqual(EXPORTS.map(keywordOf), ['DXF', 'landXML']);
  for (const [w, id] of [['DXF', 'dxf'], ['dxf', 'dxf'], ['XML', 'landxml'], ['landXML', 'landxml'], ['LANDXML', 'landxml'], ['landxml', 'landxml'], ['xml', 'landxml']]) {
    assert.equal((exportByWord(w) || {}).id, id, w);
  }
  for (const w of ['', 'PDF', 'dwg', 'x', null, undefined]) assert.equal(exportByWord(w), null, String(w));
  const { project } = sampleDrawing();
  for (const w of ['LANDXML', 'landxml', 'LandXML', 'XML', 'xml']) {
    const r = await runExport(project, w);
    assert.deepEqual(r.saved, ['Sample-roundabout-surfaces.xml'], w);
  }
  assert.deepEqual((await runExport(project, 'dxf')).saved, ['Sample-roundabout-A.dxf']);
  assert.deepEqual((await runExport(project, 'PDF')).saved, [], 'a word that names no file saves nothing');
  assert.deepEqual(exportLinkAnswers('export-landxml').map((w) => matchKeyword(EXPORTS.map(keywordOf), w)), ['landXML'], 'the link\'s answer still matches');
});

test('a file that fails its own check is never handed to the browser: one plain line instead', async () => {
  const dxf = exportById('dxf');
  const r = buildExport(fakeApp(sampleProject()), { ...dxf, check: () => ({ ok: false, problems: ['The handle 1A is used twice.'] }) });
  assert.deepEqual(r, { ok: false, error: 'The DXF drawing failed its own check, so it was not saved. The handle 1A is used twice. Use Report a problem so it can be fixed.' });
  const real = dxf.check;
  dxf.check = () => ({ ok: false, problems: ['The handle 1A is used twice.'] });
  try {
    const { saved, echoes } = await runExport(sampleProject(), 'DXF');
    assert.deepEqual(saved, [], 'nothing is downloaded');
    assert.deepEqual(echoes, [['Not exported: The DXF drawing failed its own check, so it was not saved. The handle 1A is used twice. Use Report a problem so it can be fixed.', 'error']]);
  } finally {
    dxf.check = real;
  }
  assert.equal(checkDxf(buildExport(fakeApp(sampleProject())).text).ok, true);
});

test('a page link\'s do=export-<format> answers the file type, by the format\'s id or its ending', () => {
  assert.deepEqual(exportLinkAnswers('export-dxf'), ['DXF']);
  assert.deepEqual(exportLinkAnswers('export-landxml'), ['XML']);
  assert.deepEqual(exportLinkAnswers('export-xml'), ['XML']);
  assert.deepEqual(exportLinkAnswers('export-pdf'), [], 'a format there is not: she is asked');
  assert.equal(exportLinkAnswers(undefined), null);
  assert.equal(exportLinkAnswers('open'), null);
});
