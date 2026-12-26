// Picking over ground, and what becomes of a command when something else happens in the middle of it, on the real page:
// a click on the ground between its contours starts a window, so MOVE, ERASE and STRETCH leave the survey alone; another
// project or option opened while LINE runs keeps the lines in the project they were drawn in; a link pasted into the open
// tab does what it says; DRIVE runs the tightest turn; Properties shows an option's new name.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openPage, playwright, settle, history, state, canvasBox, until } from './helpers.mjs';

const pw = playwright();
const skip = pw.chromium ? false : `Playwright is not installed here (${pw.why})`;
let server, browser;
before(async () => { if (skip) return; server = await startServer(); browser = await pw.chromium.launch(); });
after(async () => { if (browser) await browser.close(); if (server) await server.close(); });

const type = async (page, ...words) => { for (const w of words) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await settle(page); } };
const objects = async (page) => (await state(page)).project.objects || [];
const stored = async (id) => (await server.api('GET', `/api/projects/${id}`)).project;
/** The page px of a place in the drawing. */
async function px(page, x, y) {
  const box = await canvasBox(page), s = await page.evaluate(([a, b]) => ({ x: window.fpPage.camera.sx(a), y: window.fpPage.camera.sy(b) }), [x, y]);
  return { x: box.x + s.x, y: box.y + s.y };
}

test('over ground, two clicks make a window: MOVE, ERASE and STRETCH take the line and leave the survey', { skip }, async () => {
  const project = await server.newProject('Over ground'), c = project.options[0].round.center, points = [];
  for (let j = -14; j <= 14; j++) for (let i = -14; i <= 14; i++) points.push({ x: c.x + i * 30 + 7, y: c.y + j * 30 + 4, z: Math.round((312 + 0.02 * i * 30) * 100) / 100 });
  await server.tool('add_objects', { project: project.id, reason: 'Ground', objects: [{ kind: 'surface', name: 'Existing Ground', points }, { kind: 'line', name: 'Fence', points: [[c.x + 200, c.y + 150], [c.x + 300, c.y + 150]] }] });
  const { page, errors, close } = await openPage(server, project, { browser, width: 1600, height: 1000 });
  try {
    const ground = JSON.stringify((await objects(page)).find((o) => o.kind === 'surface')), fence = async () => (await objects(page)).find((o) => o.kind === 'line');
    const survey = async () => JSON.stringify((await objects(page)).find((o) => o.kind === 'surface'));
    const two = async (x0, y0, x1, y1) => {
      const a = await px(page, c.x + x0, c.y + y0), b = await px(page, c.x + x1, c.y + y1);
      await page.mouse.move(a.x, a.y);
      await page.mouse.click(a.x, a.y);
      await settle(page);
      await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
      await page.mouse.move(b.x, b.y);
      await settle(page);
      await page.mouse.click(b.x, b.y);
      await settle(page);
    };
    await type(page, 'MOVE');
    await two(182, 160, 332, 140);
    assert.match((await history(page, 1))[0], /1 found$/);
    await type(page, '', '0,0', '@10,0');
    assert.deepEqual((await fence()).points.map((p) => Math.round(p.x - c.x)), [210, 310]);
    assert.equal(await survey(), ground);
    // With no command the same two clicks select, and Delete erases.
    await two(182, 160, 332, 140);
    assert.deepEqual((await state(page)).selection, [`obj:${(await fence()).id}`]);
    await page.keyboard.press('Delete');
    await settle(page);
    assert.equal(await fence(), undefined);
    assert.equal(await survey(), ground);
    await type(page, 'U');
    // A crossing window round one end of the line, over a contour of the ground too, for STRETCH.
    await type(page, 'STRETCH');
    await two(332, 158, 290, 142);
    await type(page, '', '0,0', '@20,0');
    assert.deepEqual((await fence()).points.map((p) => Math.round(p.x - c.x)), [210, 330]);
    assert.equal(await survey(), ground);
    // A crossing window that holds nothing but contours says how the ground is taken; a click on one of them takes it.
    await two(182, -100, 120, -200);
    assert.match((await history(page, 1))[0], /^A crossing window leaves Existing Ground alone\. Click one of its lines/);
    assert.deepEqual((await state(page)).selection, []);
    // A double click on the ground still opens its Properties.
    const on = await px(page, c.x + 250, c.y - 200);
    await page.mouse.dblclick(on.x, on.y);
    await settle(page);
    assert.deepEqual((await state(page)).selection, [`obj:${JSON.parse(ground).id}`]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('another project opened in the middle of LINE: the lines stay where they were drawn, and the command ends', { skip }, async () => {
  const one = await server.newProject('Drawn here'), two = await server.newProject('Opened next'), c = one.options[0].round.center;
  const { page, errors, close } = await openPage(server, one, { browser });
  try {
    await type(page, 'LINE', `${c.x + 200},${c.y}`, '@100,0', '@0,100');
    await page.evaluate((h) => { location.hash = h; }, `#p=${two.id}&o=A`);
    await until(page, async () => (await state(page)).project.id === two.id, 'the other project');
    await page.keyboard.press('Enter');
    await settle(page);
    await page.keyboard.press('Escape');
    assert.deepEqual((await stored(one.id)).objects.map((o) => o.kind), ['line', 'line'], 'saved in the project they were drawn in');
    assert.deepEqual((await stored(two.id)).objects || [], []);
    // The same for the option on screen: ERASE asked in one does not answer in the other.
    await type(page, 'OPTION');
    assert.equal((await state(page)).optionId, 'B');
    await type(page, 'ICD');
    await page.evaluate((h) => { location.hash = h; }, `#p=${two.id}&o=A`);
    await until(page, async () => (await state(page)).optionId === 'A', 'Option A');
    await type(page, '177');
    assert.deepEqual((await stored(two.id)).options.map((o) => o.round.icd), [130, 130]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('an export link pasted into the open tab saves its file, for this project and for another', { skip }, async () => {
  const one = await server.newProject('Link one'), two = await server.newProject('Link two');
  const { page, errors, close } = await openPage(server, one, { browser });
  try {
    for (const [p, file] of [[one, 'Link-one-A.dxf'], [two, 'Link-two-A.dxf']]) {
      const saved = page.waitForEvent('download', { timeout: 20000 });
      await page.evaluate((h) => { location.hash = h; }, `#p=${p.id}&o=A&do=export-dxf`);
      assert.equal((await saved).suggestedFilename(), file);
      assert.ok(!(await page.evaluate(() => location.hash)).includes('do='), 'a reload does not save it again');
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('DRIVE and Enter run the turn with the least room, and Properties follows a new option name', { skip }, async () => {
  const { page, errors, close } = await openPage(server, await server.newProject('Tightest'), { browser });
  try {
    await page.waitForFunction(() => { const t = window.fpPage.info().shown.trucks; return t && t.turns && t.turns.length; }, null, { timeout: 20000 });
    await type(page, 'DRIVE', '');
    const least = await page.evaluate(() => { const t = window.fpPage.info().shown.trucks.turns.reduce((a, b) => (b.gap < a.gap ? b : a)); return `${t.vehicle} ${t.from} ${t.to}`; });
    const now = await page.evaluate(() => { const [k] = window.fpPage.state().turns; return k; });
    assert.ok(least.split(' ').every((w) => now.includes(w)), `${now} is not ${least}`);
    await page.keyboard.press('Escape');
    await type(page, 'SELECT');
    const c = (await state(page)).project.options[0].round.center, on = await px(page, c.x, c.y);
    await page.mouse.click(on.x, on.y);
    await type(page, '');
    const name = page.locator('#properties .pr-row[data-key="g-name"] .pr-val');
    await name.click();
    await page.locator('#properties .pr-input').fill('Big circle');
    await page.keyboard.press('Enter');
    await settle(page);
    assert.equal((await state(page)).project.options[0].name, 'Big circle');
    assert.equal(await name.innerText(), 'Big circle');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
