// The downloads in a real browser (public/js/commands/export.js on the page, docs/design.md Phase 2, Downloads): each way
// she asks for a file hands the browser a file, and the file saved passes its own check. A typed EXPORT DXF (the
// drawing with a surface and a line levelled on one point only, which is drawn flat and named on the line after the
// saved line), the Output tab's LandXML button, a typed EXPORT LANDXML, and a page opened from a link with
// do=export-dxf or do=export-landxml. Every test waits for the browser's download itself, never only for the words.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, openPage, playwright, history, until } from './helpers.mjs';
import { checkDxf } from '../../public/js/engine/export/dxf.js';
import { checkLandXml } from '../../public/js/engine/export/landxml.js';

const pw = playwright();
const skip = pw.chromium ? false : `Playwright is not installed here (${pw.why})`;
let server, browser;

before(async () => {
  if (skip) return;
  server = await startServer();
  browser = await pw.chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (server) await server.close();
});

const HALF = 'Ditch has an elevation on 1 of its 3 points, so it is drawn flat at 0 on the layer FP-LINE-NO-ELEV, without its elevations. Give the other points an elevation to draw it in 3D.';

/** A fresh project with a 25 point surface and a ditch line levelled on its second point only, added through the
 * connector as Claude would add them. */
async function projectWithObjects() {
  const project = await server.newProject('Elm & 5th');
  const c = project.options[0].round.center;
  const pts = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) pts.push({ x: c.x + 300 + i * 50, y: c.y + j * 50, z: 100 + i * 0.5 + (i === 2 && j === 2 ? 5 : 0) });
  const add = await server.tool('add_objects', { project: project.id, reason: 'Ground and a ditch', objects: [
    { kind: 'surface', name: 'Ground', points: pts },
    { kind: 'line', name: 'Ditch', points: [{ x: c.x + 300, y: c.y - 50, z: null }, { x: c.x + 400, y: c.y - 50, z: 99 }, { x: c.x + 500, y: c.y - 60, z: null }] },
  ] });
  assert.ok(add.result && !add.result.isError, JSON.stringify(add).slice(0, 300));
  return project;
}

/** The file the browser saves while act() runs: { name, text }. */
async function downloadOf(page, act) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), act()]);
  return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), 'utf8') };
}

const typed = (page, words) => async () => {
  await page.mouse.move(700, 400);
  await page.keyboard.type(words);
  await page.keyboard.press('Enter');
};

test('EXPORT DXF saves the drawing, which passes its check, and a line with an elevation on only some points is named on the line after', { skip }, async () => {
  const project = await projectWithObjects();
  const { page, close, errors } = await openPage(server, project, { browser });
  try {
    const f = await downloadOf(page, typed(page, 'EXPORT DXF'));
    assert.equal(f.name, 'Elm-5th-A.dxf');
    const c = checkDxf(f.text);
    assert.deepEqual(c.problems, []);
    assert.equal(c.counts['3DFACE'], 32, 'the surface, one face per triangle');
    assert.ok(c.counts.ARC > 0, 'the roundabout');
    assert.ok(f.text.includes('\r\nFP-LINE-NO-ELEV\r\n'));
    await until(page, async (p) => (await history(p, 1))[0] === HALF, 'the note follows the saved line');
    assert.equal((await history(page, 2))[0], 'Saved Elm-5th-A.dxf in US survey feet, California zone 2 (EPSG 2226). Insert it at 0,0 with scale 1.');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the Output tab\'s LandXML button and a typed EXPORT LANDXML each save the finished surface and hers, which pass their check', { skip }, async () => {
  const project = await projectWithObjects();
  const { page, close, errors } = await openPage(server, project, { browser });
  try {
    await page.locator('.rb-tab[data-tab="output"]').click();
    const button = await downloadOf(page, () => page.locator('.rb-pane[data-tab="output"] .rb-btn[aria-label="LandXML"]').click());
    assert.equal(button.name, 'Elm-5th-A.xml');
    const c = checkLandXml(button.text);
    assert.deepEqual(c.problems, []);
    assert.deepEqual([c.counts.surfaces, c.counts.alignments, c.surfaces[0].points, c.surfaces[0].faces], [2, 4, 25, 32]);
    await until(page, async (p) => (await history(p, 3)).some((l) => l === 'Saved Elm-5th-A.xml in US survey feet, California zone 2 (EPSG 2226). Import it as a LandXML file: its surfaces, points and alignments come in as such.'), 'the saved line');
    const word = await downloadOf(page, typed(page, 'EXPORT LANDXML'));
    assert.equal(word.name, 'Elm-5th-A.xml');
    assert.deepEqual(checkLandXml(word.text).problems, []);
    assert.equal(word.text.replace(/time="[^"]*"/, ''), button.text.replace(/time="[^"]*"/, ''), 'the same file either way');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a page opened from a link with do=export-dxf or do=export-landxml saves that file at once', { skip }, async () => {
  const project = await projectWithObjects();
  for (const [word, name, check] of [['export-dxf', 'Elm-5th-A.dxf', checkDxf], ['export-landxml', 'Elm-5th-A.xml', checkLandXml]]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    try {
      const f = await downloadOf(page, () => page.goto(`${server.base}/#k=${server.key}&p=${project.id}&o=A&do=${word}`));
      assert.equal(f.name, name);
      assert.deepEqual(check(f.text).problems, [], word);
      assert.doesNotMatch(await page.evaluate(() => location.hash), /k=/, 'the key leaves the address bar');
    } finally { await context.close(); }
  }
});
