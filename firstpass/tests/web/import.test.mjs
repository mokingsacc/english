// Her own files on the real page: a LandXML and a point file through the Import window, a base drawing attached under the design,
// snapped to, copied out of, its layers turned on and off, still there when the page is opened again, and a file dropped
// on the page. The files are made here (tests/site-files.mjs); the page reads them in a worker of its own, as it does hers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openPage, playwright, settle, history, state, until, shot, canvasBox } from './helpers.mjs';
import { siteFiles } from '../site-files.mjs';

const pw = playwright();
const skip = pw.chromium ? false : `Playwright is not installed here (${pw.why})`;
let server, browser;
before(async () => { if (skip) return; server = await startServer(); browser = await pw.chromium.launch(); });
after(async () => { if (browser) await browser.close(); if (server) await server.close(); });

const X = 6638900, Y = 1987300, F = siteFiles(X, Y);
const type = async (page, ...words) => { for (const w of words) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await settle(page); } };
/** Runs a command that asks for a file, and gives it one. */
async function give(page, command, name, text) {
  const asked = page.waitForEvent('filechooser');
  await type(page, command);
  await (await asked).setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
  await page.waitForSelector('dialog.import .imp-main, dialog.import .imp-bad');
}
const ok = async (page) => { await page.click('dialog.import .btn.go'); await page.waitForSelector('dialog.import', { state: 'detached' }); await settle(page); };
/** Where a place of the drawing is on the page. */
const spot = async (page, p) => { const box = await canvasBox(page), q = await page.evaluate(({ x, y }) => { const c = window.fpPage.camera; return { x: c.sx(x), y: c.sy(y) }; }, p); return { x: box.x + q.x, y: box.y + q.y }; };
const objects = async (page) => (await state(page)).project.objects || [];
const legs = async (page) => (await state(page)).project.options[0].round.legs.map((l) => Math.round(l.bearing));
const zoomTo = (page, p, half = 60) => type(page, 'ZOOM', 'W', `${p.x - half},${p.y - half}`, `${p.x + half},${p.y + half}`);

test('a LandXML file: what is in it is shown, chosen, and comes in with the roundabout on its crossing', { skip }, async () => {
  const project = await server.newProject('LandXML in'), { page, errors, close } = await openPage(server, project, { browser });
  try {
    await give(page, 'LANDXMLIN', 'site.xml', F.xml);
    const words = await page.locator('dialog.import').innerText();
    for (const w of ['site.xml', 'Surfaces (1)', 'EG', 'Alignments (2)', 'Oak Hill Dr', '4 points', 'Point its 4 legs along Oak Hill Dr and Lake Wohlford Rd']) assert.ok(words.includes(w), `${w}\n${words}`);
    assert.ok(await page.locator('dialog.import .fm-map canvas, dialog.import canvas').count(), 'the picture of it');
    await shot(page, 'import-landxml.png');
    // Without the points: her choice holds.
    await page.locator('dialog.import .imp-head', { hasText: '4 points' }).locator('input').uncheck();
    await ok(page);
    const s = await state(page);
    assert.deepEqual(s.project.objects.map((o) => o.kind).sort(), ['alignment', 'alignment', 'surface']);
    assert.deepEqual(await legs(page), [4, 74, 184, 254]);
    assert.ok(Math.abs(s.project.options[0].round.center.x - X) < 0.02);
    assert.match((await history(page, 6)).join('\n'), /The roundabout has 4 legs along/);
    // The server holds it too, and one U takes all of it back.
    await until(page, async (p) => (await state(p)).net.state === 'saved', 'saved');
    assert.equal((await server.api('GET', `/api/projects/${project.id}`)).project.objects.length, 3);
    await type(page, 'U');
    assert.equal((await objects(page)).length, 0);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a point file in another order of columns, and a file it cannot read', { skip }, async () => {
  const { page, errors, close } = await openPage(server, await server.newProject('Points in'), { browser });
  try {
    await give(page, 'IMPORTPOINTS', 'shots.csv', F.csv);
    assert.equal(await page.locator('dialog.import tbody tr').count() > 2, true);
    await ok(page);
    const [s] = (await state(page)).project.objects.filter((o) => o.kind === 'surface');
    assert.deepEqual([s.name, s.points.length, s.use], ['Existing Ground', 289, 'ground']);
    await give(page, 'IMPORT', 'plan.dwg', 'AC1032\0\0\0\0\0');
    assert.match(await page.locator('dialog.import .imp-bad').innerText(), /DWG/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog.import', { state: 'detached' });
    assert.match((await history(page, 2)).join('\n'), /\*Cancel\*/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('an attached drawing: snapped to, copied out of, its layers off and on, and still there when the page opens again', { skip }, async () => {
  const project = await server.newProject('Attached'), context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let { page, errors, close } = await openPage(server, project, { browser, context });
  try {
    await give(page, 'XATTACH', 'base.dxf', F.dxf);
    // It lies where the roundabout is, so nothing moves unless she says so.
    await page.locator('dialog.import .dlg-check', { hasText: 'Move the roundabout' }).locator('input').check();
    await ok(page);
    assert.equal((await objects(page)).length, 0, 'none of it is in the project');
    assert.deepEqual(await legs(page), [4, 74, 184, 254]);
    await shot(page, 'import-attached.png');
    // A line drawn to a corner of the property line, by snapping to it.
    const c = F.corner(2);
    await zoomTo(page, c);
    await type(page, 'LINE');
    const p = await spot(page, c);
    await page.mouse.move(p.x - 90, p.y - 60, { steps: 3 });
    await page.mouse.click(p.x - 90, p.y - 60);
    await page.mouse.move(p.x + 4, p.y + 3, { steps: 4 });
    await page.mouse.click(p.x + 4, p.y + 3);
    await page.keyboard.press('Enter');
    await settle(page);
    const [line] = await objects(page);
    assert.deepEqual([line.points[1].x, line.points[1].y], [c.x, c.y], 'the end is the corner itself');
    // Its own line copied, as right of way.
    await type(page, 'NCOPY', 'R');
    const e = await spot(page, { x: c.x, y: c.y - 30 });
    await page.mouse.move(e.x + 1, e.y, { steps: 3 });
    await settle(page);
    await page.mouse.click(e.x + 1, e.y);
    await page.keyboard.press('Enter');
    await settle(page);
    const way = (await objects(page))[1];
    assert.deepEqual([way.use, way.closed, way.points.length], ['right_of_way', true, 4]);
    // The palette: one drawing, its layers; one turned off is not picked any more.
    await type(page, 'XREF');
    const pal = page.locator('.xref-pal');
    assert.match(await pal.innerText(), /base[\s\S]*Loaded[\s\S]*V-ROAD-CNTR/);
    const edges = pal.locator('.ly-bulb[data-layer="V-PROP-ROW"]');
    await edges.click();
    await settle(page);
    assert.equal(await edges.getAttribute('aria-pressed'), 'false');
    await shot(page, 'import-xref.png');
    await until(page, async (p) => (await state(p)).net.state === 'saved', 'saved');
    await page.close();
    ({ page, errors, close } = await openPage(server, project, { browser, context }));
    await type(page, 'XREF');
    const again = page.locator('.xref-pal');
    await again.locator('.ly-bulb[data-layer="V-PROP-ROW"]').waitFor();
    assert.equal(await again.locator('.ly-bulb[data-layer="V-PROP-ROW"]').getAttribute('aria-pressed'), 'false', 'the layer is still off');
    await again.locator('.xr-row[data-xref="base"]').click({ button: 'right' });
    await page.locator('.menu >> text=Detach').click();
    await settle(page);
    assert.match(await again.innerText(), /No drawing is attached/);
    assert.deepEqual(errors, []);
  } finally { await close(); await context.close(); }
});

test('a file dropped on the page opens the same window', { skip }, async () => {
  const { page, errors, close } = await openPage(server, await server.newProject('Dropped'), { browser });
  try {
    const drag = await page.evaluateHandle((text) => { const d = new DataTransfer(); d.items.add(new File([text], 'site.xml')); return d; }, F.xml);
    await page.dispatchEvent('body', 'dragenter', { dataTransfer: drag });
    assert.equal(await page.locator('.drop-shade').count(), 1);
    await page.dispatchEvent('body', 'dragover', { dataTransfer: drag });
    await page.dispatchEvent('body', 'drop', { dataTransfer: drag });
    await page.waitForSelector('dialog.import .imp-main');
    assert.equal(await page.locator('.drop-shade').count(), 0);
    await ok(page);
    assert.equal((await state(page)).project.objects.length, 7);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
