// Check myself on the page (public/js/app/selfcheck.js): every line it writes is in her words, with no command, file
// name or code in it, and the speed line is judged on the frames she sees (90 percent within about 34 ms), not on how
// long the maths takes beside the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runSelfCheck, speedVerdict, FRAME_OK_MS, engineSelfTest, exportSelfTest, jobsLine, view3Line } from '../../public/js/app/selfcheck.js';
import { NOTES } from '../../public/js/draw3d/index.js';
import { evaluate } from '../../public/js/engine/index.js';
import { sampleProject } from '../../public/js/app/sample.js';
import { sampleDrawing } from '../golden/sample-drawing.mjs';
import { layerView } from '../../public/js/draw/layer-view.js';

const DEV_WORDS = /npm|node |wrangler|\.js\b|\.mjs\b|\.dxf\b|\.md\b|#k=|EXPORT|CHECKMYSELF|CLAUDE|scripts\/|=>|->|\{|\}/;

function fakeApp({ hasKey = true, server = null, frames = null, project = null, view = 'plan', probe = { kind: 'gl', note: '' }, asks = { state: () => 'on', test: async () => 420 } } = {}) {
  const p = project || sampleProject();
  return {
    api: { hasKey: () => hasKey, selfcheck: async () => server || { ok: false, offline: true, data: null } },
    store: { get: () => ({ photo: { state: 'off', text: 'Photo not available', why: 'the photo service did not answer' }, project: p }) },
    project: () => p, option: () => p.options[0], round: () => p.options[0].round,
    evaluateOption: (o) => evaluate(o.round, p.rules),
    layerView: () => layerView(p),
    meter: { summary: () => ({ frames }) },
    layers: { bench: () => [4, 5, 6, 7, 8], stats: { draws: [] } },
    evaluator: { async: () => true },
    view: () => view,
    asks,
    view3: { probe: () => probe, bench: () => [9, 10, 11], stats: { draws: [] } },
  };
}

test('every line Check myself writes on the page is in her words', async () => {
  for (const app of [fakeApp(), fakeApp({ hasKey: false }), fakeApp({ frames: { n: 50, p50: 16.7, p90: 18.2, p99: 30 } })]) {
    const lines = await runSelfCheck(app);
    assert.deepEqual(lines.map((l) => l.id), ['data', 'connector', 'engine', 'export', 'photo', 'maps', 'jobs', 'view3d', 'speed']);
    for (const l of lines) {
      assert.doesNotMatch(l.text, DEV_WORDS, `${l.id}: "${l.text}"`);
      assert.match(l.text, /[.]$/, `${l.id} ends with a full stop`);
    }
    const data = lines.find((l) => l.id === 'data');
    assert.equal(data.ok, false);
    if (app.api.hasKey()) assert.match(data.text, /tell the person who runs First Pass\.$/);
  }
  assert.equal(engineSelfTest().ok, true);
  assert.equal(exportSelfTest().ok, true);
});

test('the line of the work done for Claude: green after a job of its own, red in plain words with what to do', async () => {
  const of = (asks) => jobsLine(fakeApp({ asks }));
  const ok = await of({ state: () => 'on', test: async () => 420 });
  assert.equal(ok.ok, true);
  assert.match((await of({ state: () => 'busy', test: async () => assert.fail('not beside another job') })).text, /working something out for Claude now/);
  assert.match(ok.text, /while First Pass is open: a test job took 0\.4 seconds, beside the drawing\.$/);
  const red = [await of({ state: () => 'off', test: async () => assert.fail('no job when it does not listen') }), await of({ state: () => 'away', test: async () => 5 }),
    await of({ state: () => 'on', test: async () => { throw new Error('Her page could not work that out (its worker stopped).'); } }), await jobsLine(fakeApp({ hasKey: false }))];
  assert.deepEqual(red.map((l) => l.ok), [false, false, false, false]);
  assert.match(red[0].text, /Reload the page\.$/);
  assert.match(red[1].text, /server is not answering/);
  assert.match(red[2].text, /its worker stopped\)\. Reload the page/);
  for (const l of red) assert.doesNotMatch(l.text, DEV_WORDS);
});

test('the 3D view line: green when shaded, red in one plain line with what to do when lines only', async () => {
  assert.deepEqual(view3Line(fakeApp()), { id: 'view3d', ok: true, title: '3D view', text: 'The 3D view draws shaded surfaces here with the graphics card.' });
  const missing = view3Line(fakeApp({ probe: { kind: 'wire', note: NOTES.missing } }));
  assert.equal(missing.ok, false);
  assert.match(missing.text, /^The 3D view shows lines only, because this browser cannot draw shaded 3D here\. .*hardware acceleration/);
  const lost = view3Line(fakeApp({ probe: { kind: 'wire', note: NOTES.lost } }));
  assert.equal(lost.ok, false);
  assert.match(lost.text, /graphics card stopped drawing.*reload the page\.$/);
  for (const l of [missing, lost]) assert.doesNotMatch(l.text, DEV_WORDS);
  // In the 3D view the speed line times the 3D picture.
  const lines = await runSelfCheck(fakeApp({ view: '3d' }));
  assert.match(lines.find((l) => l.id === 'speed').text, /^Drawing a frame of the 3D view takes about 1[01]\.\d ms here/);
});

test('speed is judged on the frames she sees, not on the maths beside the page', () => {
  const slowMaths = { n: 15, p50: 40, p90: 45, p99: 50 };
  // Smooth frames with slow maths in the worker: green.
  const smooth = speedVerdict({ frames: { n: 60, p50: 16.7, p90: 20, p99: 33 }, draw: { p50: 4, p90: 6 }, evaluate: slowMaths, beside: true });
  assert.equal(smooth.ok, true, smooth.text);
  // Frames slower than FRAME_OK_MS: red, with what to do.
  const slow = speedVerdict({ frames: { n: 60, p50: 30, p90: FRAME_OK_MS + 5, p99: 80 }, draw: { p50: 4, p90: 6 }, evaluate: { p50: 2, p90: 3 }, beside: true });
  assert.equal(slow.ok, false);
  assert.match(slow.text, /Report a problem/);
  // Before she has moved the drawing: a frame's own work, with the maths counted only when it cannot run beside the page.
  assert.equal(speedVerdict({ draw: { p50: 10, p90: 12 }, evaluate: slowMaths, beside: true }).ok, true);
  assert.equal(speedVerdict({ draw: { p50: 10, p90: 12 }, evaluate: slowMaths, beside: false }).ok, false);
  assert.match(speedVerdict({ draw: { p50: 10, p90: 12 }, evaluate: slowMaths, beside: true }).text, /Move or zoom the drawing/);
});

test('the export line covers both files: a test drawing made as DXF and as LandXML, each passing its own check', async () => {
  const t = exportSelfTest();
  assert.equal(t.ok, true, t.problems.join('; '));
  assert.equal(t.counts.POINT, 1);
  assert.ok(t.counts['3DFACE'] > 1000 && t.counts['3DFACE'] === t.landxml.faces, 'the ground and the finished surface, in both files');
  assert.deepEqual([t.landxml.surfaces, t.landxml.cogo, t.landxml.alignments], [2, 1, 4]);
  const plain = (await runSelfCheck(fakeApp())).find((l) => l.id === 'export');
  assert.equal(plain.ok, true);
  assert.equal(plain.title, 'DXF and LandXML export');
  assert.match(plain.text, /^The exports work on this page: a test drawing made a well formed DXF drawing \(.+\) and a well formed LandXML file \(2 surfaces, 1 point, 4 center lines with a profile\) in [\d.]+ ms\. Option A can be saved as either too\.$/);
  const { project } = sampleDrawing();
  // A line with levels on only some points no longer stops the drawing (it is drawn flat and named in the file).
  project.objects[1].points[0].z = null;
  const half = (await runSelfCheck(fakeApp({ project }))).find((l) => l.id === 'export');
  assert.match(half.text, /Option A can be saved as either too\.$/);
  assert.doesNotMatch(half.text, DEV_WORDS);
  // An option that can't be built: the drawing waits, and her surfaces and points still go into LandXML.
  project.options[0].round.icd = 5000;
  const broken = (await runSelfCheck(fakeApp({ project }))).find((l) => l.id === 'export');
  assert.match(broken.text, /Option A cannot be saved as a DXF drawing yet: This option cannot be built, .*Option A can be saved as LandXML\.$/);
});
