// The docked panels on the real page: Prospector lists its branches in order, and what the branch picked holds, sorted by
// its headings, each row doing what the tree does; an auto-hidden palette slides out over the drawing while the mouse is
// on it and leaves the drawing its size; the application menu finds commands, opens the documents changed last and lists
// the export formats; the ribbon's layer list moves what is selected in one step; and a leg's bearing is shown and typed
// the way a survey writes it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openPage, playwright, settle, history, state, until, shot, canvasBox } from './helpers.mjs';

const pw = playwright();
const skip = pw.chromium ? false : `Playwright is not installed here (${pw.why})`;
let server, browser;
before(async () => { if (skip) return; server = await startServer(); browser = await pw.chromium.launch(); });
after(async () => { if (browser) await browser.close(); if (server) await server.close(); });

const type = async (page, w) => { await page.keyboard.type(w); await page.keyboard.press('Enter'); await settle(page); };
const row = (page, label) => page.locator('.tree .tr').filter({ has: page.locator('.tl', { hasText: new RegExp(`^${label}$`) }) }).first();
const pick = async (page, label) => { await row(page, label).click(); await settle(page); };
const listed = (page) => page.evaluate(() => [...document.querySelectorAll('.iv-row:not([hidden])')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((r) => [...r.children].map((c) => c.textContent)));

async function survey(name = 'Survey') {
  const project = await server.newProject(name), c = project.options[0].round.center;
  const shots = Array.from({ length: 300 }, (_, i) => ({ kind: 'point', at: { x: c.x + (i % 20) * 12 - 120, y: c.y + Math.floor(i / 20) * 12 - 90, z: 300 + ((i * 37) % 300) / 10 }, ...(i % 3 ? {} : { description: 'EP' }) }));
  for (let i = 0; i < shots.length; i += 50) await server.tool('add_objects', { project: project.id, reason: 'Survey points', objects: shots.slice(i, i + 50) });
  await server.tool('add_objects', { project: project.id, reason: 'A line', objects: [{ kind: 'line', name: 'Curb', points: [{ x: c.x - 300, y: c.y + 150 }, { x: c.x - 180, y: c.y + 150 }], closed: false }] });
  return { project, c };
}

test('Prospector lists what the branch picked holds; its headings sort, and a row selects, zooms and gives its menu', { skip }, async () => {
  const { project } = await survey();
  const { page, errors, close } = await openPage(server, project, { browser });
  try {
    const labels = (await page.locator('.tree .tr .tl').allTextContents()).slice(0, 5);
    assert.deepEqual(labels.slice(0, 3), ['Survey', 'Points', 'Surfaces'], labels.join(', '));
    assert.ok(labels.includes('Roundabouts') || labels.includes('Alignments'));
    assert.equal(await page.locator('.iv').isVisible(), false, 'no list until a branch is picked');
    await pick(page, 'Points');
    assert.equal(await page.locator('.iv-title').textContent(), 'Points');
    const first = await listed(page);
    assert.deepEqual(first.slice(0, 3).map((r) => r[0]), ['1', '2', '3']);
    assert.ok(first.length < 40, `${first.length} rows in the page for 300 points`);
    await page.locator('.iv-th', { hasText: 'Point Elevation' }).click();
    const low = (await listed(page)).slice(0, 5).map((r) => Number(r[3]));
    assert.deepEqual(low, [...low].sort((a, b) => a - b));
    assert.equal(low[0], 300);
    await page.locator('.iv-th', { hasText: 'Point Elevation' }).click();
    assert.equal(Number((await listed(page))[0][3]), 329.9, 'a second click turns the order round');
    await page.locator('.iv-box').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await settle(page);
    assert.equal(Number((await listed(page)).at(-1)[3]), 300, 'the last row is there at the end');
    await page.locator('.iv-box').evaluate((el) => { el.scrollTop = 0; });
    await settle(page);
    const top = (await listed(page))[0][0];
    await page.locator('.iv-row:not([hidden])').first().click();
    await settle(page);
    assert.deepEqual((await state(page)).selection, [`obj:P${top}`]);
    assert.equal(await page.locator('.iv-row.picked').count(), 1);
    await shot(page, 'prospector-list.png');
    await row(page, 'Points').click({ button: 'right' });
    const items = await page.locator('.menu .menu-label').allTextContents();
    assert.equal(items[0], 'Create Points...');
    await page.locator('.menu .menu-item', { hasText: 'Select' }).click();
    await settle(page);
    assert.equal((await state(page)).selection.length, 300);
    await page.keyboard.press('Escape');
    // The legs, with their bearings, and the arrow keys.
    await pick(page, 'Legs');
    const legs = await listed(page);
    assert.equal(legs.length, 4);
    assert.match(legs[0][1], /^[NS] \d+\u00b0\d\d'\d\d" [EW]$/);
    assert.match(legs[0][2], /mph$/);
    await page.keyboard.press('ArrowDown');
    await settle(page);
    assert.equal(await page.locator('.tree .tr.current .tl').textContent(), 'North leg');
    await row(page, 'North leg').click();
    await settle(page);
    assert.deepEqual((await state(page)).selection, ['leg:N']);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('an auto-hidden palette slides out over the drawing while the mouse is on it, and docks again at a click', { skip }, async () => {
  const { page, errors, close } = await openPage(server, await server.newProject(), { browser });
  try {
    const wide = await canvasBox(page);
    await page.locator('#toolspace .pal-fold').click();
    await page.mouse.move(700, 400);
    await settle(page);
    const freed = await canvasBox(page);
    assert.ok(freed.width > wide.width + 150, 'the drawing takes the room');
    assert.equal(await page.locator('.tree').isVisible(), false);
    await page.mouse.move(freed.x - 12, 400, { steps: 3 });
    await until(page, (p) => p.locator('.tree').isVisible(), 'it slides out');
    assert.deepEqual(await canvasBox(page), freed, 'over the drawing, which keeps its size');
    await pick(page, 'East leg');
    assert.deepEqual((await state(page)).selection, ['leg:E'], 'and it works there');
    await page.mouse.move(800, 420, { steps: 3 });
    await until(page, async (p) => !(await p.locator('.tree').isVisible()), 'it goes back');
    await page.locator('#toolspace .pal-title').click();
    await settle(page);
    assert.equal(await page.locator('.tree').isVisible(), true);
    assert.ok(Math.abs((await canvasBox(page)).width - wide.width) < 2, 'docked as it was');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the application menu searches every command, opens a recent document and lists the export formats', { skip }, async () => {
  const older = await server.newProject('Oak and Main');
  const { page, errors, close } = await openPage(server, await server.newProject('Elm and 5th'), { browser });
  try {
    await page.locator('.appbtn').click();
    await until(page, (p) => p.locator('.am-right .am-item').count(), 'the recent documents are listed');
    assert.equal(await page.locator('.am-title').textContent(), 'Recent Documents');
    await page.locator('.am-left .am-item', { hasText: 'Export' }).hover();
    const formats = await page.locator('.am-right .am-item b').allTextContents();
    assert.ok(formats.some((f) => /^DXF/.test(f)) && formats.some((f) => /^LandXML/.test(f)), formats.join(', '));
    await page.locator('.am-search').fill('add leg');
    await page.keyboard.press('Enter');
    await settle(page);
    assert.equal(await page.locator('.menu.am').count(), 0, 'it closes');
    await until(page, async (p) => (await history(p, 4)).length && /bearing of the new leg/.test(await p.locator('.cmdline').textContent()), 'LEG asks its question');
    await page.keyboard.press('Escape');
    await page.locator('.appbtn').click();
    await page.locator('.am-right .am-item', { hasText: 'Oak and Main' }).click();
    await until(page, async (p) => (await state(p)).project.id === older.id, 'the older one opens');
    await page.locator('.appbtn').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.menu.am').count(), 0, 'Esc closes it');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the layer list of the ribbon moves what is selected, in one step, and sets the current layer', { skip }, async () => {
  const { project } = await survey('Layers');
  const { page, errors, close } = await openPage(server, project, { browser });
  try {
    const layerOf = async (name) => (await state(page)).project.objects.find((o) => o.name === name).layer ?? null;
    const shown = () => page.locator('.lc-name').first().textContent();
    assert.equal(await shown(), 'By object type');
    await page.mouse.move(700, 300);
    for (const w of ['-LAYER', 'N', 'EX-EDGE', '']) await type(page, w);
    await pick(page, 'Curb');
    const was = await layerOf('Curb');
    await page.locator('.lc-face').click();
    await page.locator('.lc-row', { hasText: 'EX-EDGE' }).click();
    await until(page, async () => (await layerOf('Curb')) === 'EX-EDGE', 'the line moves to the layer picked');
    assert.equal(await shown(), 'EX-EDGE');
    await type(page, 'U');
    assert.equal(await layerOf('Curb'), was, 'one Undo puts it back');
    await page.keyboard.press('Escape');
    await settle(page);
    await page.locator('.lc-face').click();
    await page.locator('.lc-row', { hasText: 'EX-EDGE' }).click();
    await settle(page);
    assert.equal(await page.evaluate(() => window.fpPage.currentLayer()), 'EX-EDGE');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a leg\u2019s bearing is shown and typed the way a survey writes it', { skip }, async () => {
  const { page, errors, close } = await openPage(server, await server.newProject(), { browser });
  try {
    const bearing = async () => (await state(page)).project.options[0].round.legs.find((l) => l.id === 'E').bearing;
    await pick(page, 'East leg');
    const cell = page.locator('#properties .pr-row', { hasText: 'Bearing' }).locator('.pr-val');
    assert.match(await cell.textContent(), /^[NS] \d+\u00b0\d\d'\d\d" [EW]$/);
    const set = async (text) => { await cell.click(); await page.keyboard.press('Control+a'); await page.keyboard.type(text); await page.keyboard.press('Enter'); await settle(page); };
    await set('N80d30\'E');
    assert.equal(await bearing(), 80.5);
    assert.equal(await cell.textContent(), 'N 80\u00b030\'00" E');
    await set('95.25');
    assert.equal(await bearing(), 95.25);
    await set('N99E');
    assert.equal(await bearing(), 95.25, 'nonsense changes nothing');
    assert.match((await history(page, 2)).join('\n'), /must be a bearing/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
