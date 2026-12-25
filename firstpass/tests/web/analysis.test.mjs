// The windows that answer "is it good, and what did that change do" on the real page: Truck Turns with its rows and Drive,
// Impact from before to now, Your Limits set and broken, Find a Design used as one step, and Plot laid out and printed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openPage, playwright, settle, state, until, shot } from './helpers.mjs';

const pw = playwright();
const skip = pw.chromium ? false : `Playwright is not installed here (${pw.why})`;
let server, browser;
before(async () => { if (skip) return; server = await startServer(); browser = await pw.chromium.launch(); });
after(async () => { if (browser) await browser.close(); if (server) await server.close(); });

const type = async (page, ...words) => { for (const w of words) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await settle(page); } };
const serverRound = async (id) => (await server.api('GET', `/api/projects/${id}`)).project.options[0].round;

test('Truck Turns: every truck through every turn, a row shows its turn, a truck is ticked off and on, and Drive runs it', { skip }, async () => {
  const project = await server.newProject('Trucks'), { page, errors, close } = await openPage(server, project, { browser });
  try {
    await type(page, 'TRUCKTURNS');
    const rows = page.locator('.tk-list .tk-row');
    // Four legs: 12 turns and 4 U-turns, for each of the two trucks.
    await until(page, async () => (await rows.count()) >= 24, 'the turns', 8000);
    const all = await rows.count(), gaps = await rows.evaluateAll((els) => els.map((e) => parseFloat(e.children[5].textContent)));
    assert.equal(all % 2, 0);
    assert.ok(gaps.every((g) => g > 0), `every tire clears its curb on the sample: ${gaps.join(', ')}`);
    await rows.nth(3).click();
    await settle(page);
    assert.equal(await page.locator('.tk-list .tk-row.on').count(), 1);
    await rows.nth(5).click({ modifiers: ['Control'] });
    await settle(page);
    assert.equal(await page.locator('.tk-list .tk-row.on').count(), 2);
    await shot(page, 'truck-turns.png');
    await page.locator('input[data-vehicle="WB-50"]').click();
    await until(page, async () => (await rows.count()) === all / 2, 'WB-40 alone', 8000);
    assert.equal((await rows.first().innerText()).includes('WB-40'), true);
    await type(page, 'U');
    await until(page, async () => (await rows.count()) === all, 'both again', 8000);
    await page.getByRole('button', { name: 'Drive', exact: true }).last().click();
    await until(page, (p) => p.evaluate(() => window.fpPage.driving()), 'the truck runs');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.fpPage.driving()), false, 'Esc stops it');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Impact: what a wider entry curve does, before and now, better and worse, from the last change and from a marked moment', { skip }, async () => {
  const project = await server.newProject('Impact'), { page, errors, close } = await openPage(server, project, { browser });
  try {
    await type(page, 'IMPACT');
    assert.ok((await page.locator('.im-said').innerText()).length > 10, 'it says there is nothing to compare yet');
    await server.tool('change_option', { project: project.id, option: 'A', changes: [{ path: 'legs.N.entryRadius', value: 90 }], reason: 'Flatter north entry' });
    const row = (re) => page.locator('.im-list .im-row', { hasText: re });
    await until(page, async () => (await row(/Fastest entry/).count()) === 1, 'the row', 8000);
    const text = (await row(/Fastest entry/).innerText()).replace(/\s+/g, ' ');
    assert.match(text, /North leg 24\.6 mph 26\.0 mph .*worse/);
    assert.match(await page.locator('.im-inputs').innerText(), /North leg/);
    await until(page, async () => (await page.locator('.im-row.v-waiting').count()) === 0, 'trucks and grades join', 10000);
    await shot(page, 'impact.png');
    // Marked here, then taken further: measured from the mark.
    await page.getByRole('button', { name: 'Mark this moment' }).click();
    await server.tool('change_option', { project: project.id, option: 'A', changes: [{ path: 'icd', value: 140 }], reason: 'A larger circle' });
    await until(page, async () => /130.*140/s.test(await page.locator('.im-inputs').innerText()), 'the larger circle', 8000);
    assert.ok(!/entry curb radius/i.test(await page.locator('.im-inputs').innerText()), 'the earlier change is before the mark');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Your Limits: one is set, breaks, shows in Checks, and one U takes it away', { skip }, async () => {
  const project = await server.newProject('Limits'), { page, errors, close } = await openPage(server, project, { browser });
  try {
    await type(page, 'LIMITS');
    const w = page.locator('dialog.limits');
    await w.locator('.lim-value').fill('abc');
    await w.getByRole('button', { name: 'OK' }).click();
    assert.match(await w.locator('.dlg-problem').innerText(), /"abc" is not a number/);
    await w.locator('.lim-value').fill('22');
    assert.match(await w.locator('.lim-now').innerText(), /now 2\d\.\d mph/);
    assert.ok(await w.locator('.lim-now.bad').count(), 'over the limit already');
    await w.getByRole('button', { name: 'Add a limit' }).click();
    await w.locator('.lim-what').nth(1).selectOption('angle.entry');
    await w.locator('.lim-where').nth(1).selectOption('N');
    await w.locator('.lim-value').nth(1).fill('15');
    await shot(page, 'limits.png');
    await w.getByRole('button', { name: 'OK' }).click();
    await until(page, async (p) => Object.keys((await state(p)).project.rules || {}).length === 2, 'both kept');
    const rules = (await state(page)).project.rules;
    assert.deepEqual(rules, { 'own.max.speed.entry': 22, 'own.min.angle.entry@N': 15 });
    const check = page.locator('.ck-wrap', { hasText: 'Your limits' });
    await until(page, async () => /1 broken[^]*fastest entry of every leg at most 22 mph: the \w+ leg has 24\.6 mph/i.test(await check.innerText()), 'the check names the broken one');
    // What is typed after the window closed reaches the command line.
    await type(page, 'U');
    await until(page, async (p) => Object.keys((await state(p)).project.rules || {}).length === 0, 'one U');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Find a Design: from a shape that is too fast to one that keeps every limit, used as one step', { skip }, async () => {
  const project = await server.newProject('Find');
  await server.tool('change_option', { project: project.id, option: 'A', changes: ['N', 'E'].map((l) => ({ path: `legs.${l}.entryRadius`, value: 95 })), reason: 'Too fast' });
  await server.tool('change_settings', { project: project.id, limits: [{ figure: 'earth.cut', most: 5000 }], reason: 'Little digging' });
  const { page, errors, close } = await openPage(server, project, { browser });
  try {
    await type(page, 'FINDDESIGN');
    const find = page.locator('.se-go');
    await find.click();
    await until(page, async () => (await find.innerText()) === 'Stop', 'it runs');
    await until(page, async () => /The best so far keeps every limit/.test(await page.locator('.se-said').innerText()), 'one that keeps them', 15000);
    await find.click();                                          // stopped by hand: what it has is worked out and listed
    await until(page, async () => (await page.locator('.se-list .se-row').count()) > 0, 'the answers', 15000);
    await shot(page, 'find-design.png');
    const first = page.locator('.se-list .se-row').first();
    const seen = await first.boundingBox(), tab = await page.locator('.pano-tab.active').boundingBox();
    assert.ok(seen.width > 400 && seen.y + seen.height < tab.y, 'the answers are in sight at this window size');
    assert.match(await page.locator('.se-limits').innerText(), /looked at on the answers/);
    assert.ok(parseFloat(await first.locator('span').nth(1).innerText()) <= 25, await first.innerText());
    const before = await serverRound(project.id);
    assert.equal(before.legs[0].entryRadius, 95, 'nothing is changed by looking');
    await page.getByRole('button', { name: 'Use in this option' }).click();
    await until(page, async () => (await serverRound(project.id)).legs[0].entryRadius !== 95, 'saved');
    await type(page, 'U');
    await until(page, async () => (await serverRound(project.id)).legs[0].entryRadius === 95, 'one U puts the old shape back');
    assert.deepEqual((await serverRound(project.id)), before);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Plot: the plan at a true scale with its pages, another paper and scale, and what goes to the printer', { skip }, async () => {
  const project = await server.newProject('Plot'), { page, errors, close } = await openPage(server, project, { browser, init: 'window.print = () => { window.printed = document.querySelectorAll(".pl-print .pl-sheet").length; };' });
  try {
    await type(page, 'PLOT');
    const w = page.locator('dialog.plot');
    await until(page, async () => (await w.locator('.pl-sheet').count()) === 2, 'the sheets');
    assert.match(await w.locator('.pl-block').innerText(), /1 in = \d+ ft/);
    for (const t of ['Checks', 'Dimensions', 'Results', 'Limits used, and where each comes from']) assert.ok(await w.locator('.pl-text h2', { hasText: t }).count(), t);
    await w.locator('select[name="paper"]').selectOption('tabloid');
    await w.locator('select[name="scale"]').selectOption('40');
    await settle(page);
    assert.match(await w.locator('.pl-block').innerText(), /1 in = 40 ft/);
    // At 1 in = 40 ft the 130 ft circle is 3.25 in across on the sheet.
    const wide = await w.locator('.pl-plan').evaluate((el) => el.style.width);
    assert.equal(wide, '17in');
    await until(page, async () => (await w.locator('.dlg-problem').innerText()) === '', 'the truck turns joined', 10000);
    await shot(page, 'plot.png');
    await w.getByRole('button', { name: 'Print or save as PDF' }).click();
    assert.equal(await page.evaluate(() => window.printed), 2);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    assert.equal(await page.locator('.pl-print').count(), 0, 'the printed copy is taken away');
    // Window <: the area picked on the drawing.
    await w.getByRole('button', { name: 'Window <' }).click();
    await until(page, async () => /first corner/.test(await page.locator('.cl-prompt').innerText()), 'the question for the area');
    const c = project.options[0].round.center;
    await type(page, `${c.x - 70},${c.y - 70}`, `${c.x + 70},${c.y + 70}`);
    await until(page, async () => (await w.locator('select[name="area"]').inputValue()) === 'window', 'back with the window picked');
    await w.locator('select[name="scale"]').selectOption('fit');
    await settle(page);
    assert.match(await w.locator('.pl-block').innerText(), /1 in = 20 ft/);
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
