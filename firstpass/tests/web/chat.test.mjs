// The chat and the page together, through the real server: the connector's tools that her open page works out (every check, the
// impact of a change, typed commands, a search, a picture), what she sees of it, and that her own work is left alone. Also a
// site from the public maps, and the Open window: rename, delete, put back, and SAVEAS.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, openPage, playwright, settle, history, state, until, shot, SHOTS, pointOn } from './helpers.mjs';
import { mapServices } from '../map-answers.mjs';

const pw = playwright();
const skip = pw.chromium ? false : `Playwright is not installed here (${pw.why})`;
let server, browser;
before(async () => { if (skip) return; server = await startServer({ maps: mapServices() }); browser = await pw.chromium.launch(); });
after(async () => { if (browser) await browser.close(); if (server) await server.close(); });

const type = async (page, ...words) => { for (const w of words) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await settle(page); } };
/** One tool call: { summary, data, error, blocks }. */
async function ask(name, args) {
  const { result: r } = await server.tool(name, args);
  return { summary: r.content[0].text, data: r.content[1] && r.content[1].type === 'text' ? JSON.parse(r.content[1].text) : null, error: r.isError, blocks: r.content };
}
const saved = (page) => until(page, async (p) => (await state(p)).net.state === 'saved', 'saved');

test('what her open page works out for the chat, with her own work left as it is', { skip }, async () => {
  const project = await server.newProject('Chat'), id = project.id, { page, errors, close } = await openPage(server, project, { browser });
  try {
    const leg = await pointOn(page, 'leg:N');
    await page.mouse.click(leg.x, leg.y);
    await settle(page);
    const before = await state(page);
    assert.deepEqual(before.selection, ['leg:N']);
    await type(page, 'LINE', '6638900,1987300');      // a command of hers under way

    const t0 = Date.now(), full = await ask('get_option', { project: id, option: 'A', full: true });
    assert.equal(full.error, false, full.summary);
    assert.ok(Date.now() - t0 < 8000, `${Date.now() - t0} ms`);
    assert.equal(full.data.full, true);
    assert.ok(full.data.figures.find((f) => f.id === 'truck.gap').trucks['WB-50'] > 1);
    assert.equal(full.data.checks.length, 14);

    const { x, y } = project.options[0].round.center;
    const run = await ask('run_commands', { project: id, lines: [`CIRCLE ${x},${y} 90`, `LINE ${x - 200},${y + 120} @400,0`, '', `OFFSET 12 L1@${x},${y + 120} ${x},${y + 200}`, ''], reason: 'A ring and two right of way lines' });
    assert.equal(run.error, false, run.summary);
    assert.equal(run.data.objects.length, 3);
    await until(page, async (p) => ((await state(p)).project.objects || []).length === 3, 'the objects on her page');
    const said = (await history(page, 40)).join('\n');
    for (const w of ['Working out every check, truck turn and grade for Claude.', 'Working out commands for Claude.', 'Claude: A ring and two right of way lines']) assert.ok(said.includes(w), `${w}\n${said}`);
    // Her command still waits where it was, and what she had chosen is still chosen.
    assert.match(await page.locator('.cl-prompt').innerText(), /Specify next point/);
    assert.deepEqual((await state(page)).selection, before.selection);
    await page.keyboard.press('Escape');

    await ask('change_option', { project: id, option: 'A', changes: [{ path: 'legs.N.entryRadius', value: 90 }], reason: 'Flatter north entry' });
    const impact = await ask('impact', { project: id, option: 'A' });
    assert.match(impact.summary, /against itself before "Flatter north entry"[^]*Fastest entry, North leg: 24\.6 to 26\.0 mph \(worse\)/);

    const pic = await ask('see_drawing', { project: id, option: 'A', show: 'all', trucks: true }), image = pic.blocks[2];
    assert.equal(image.type, 'image');
    assert.match(image.mimeType, /^image\/(png|webp|jpeg)$/);
    assert.ok(image.data.length > 20_000 && image.data.length < 135_000, `${image.data.length} characters`);
    if (SHOTS) fs.writeFileSync(`${SHOTS}/chat-picture.${image.mimeType.split('/')[1]}`, Buffer.from(image.data, 'base64'));

    const find = await ask('find_design', { project: id, option: 'A', seconds: 5, vary: [{ path: 'legs.*.entryRadius', min: 50, max: 100 }], use: 'option', reason: 'Back under 25 mph' });
    assert.equal(find.error, false, find.summary);
    assert.match(find.summary, /Option A is now that design/);
    await until(page, async (p) => (await state(p)).project.options[0].round.legs.every((l) => l.entryRadius < 60), 'the design on her page');
    // One U takes back one step of the chat's.
    await type(page, 'U');
    await until(page, async (p) => (await state(p)).project.options[0].round.legs[0].entryRadius === 90, 'taken back');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('no page open: the quick answer, with the link to give her', { skip }, async () => {
  const project = await server.newProject('Nobody'), r = await ask('get_option', { project: project.id, option: 'A', full: true });
  assert.equal(r.error, false);
  assert.equal(r.data.full, false);
  assert.match(r.summary, new RegExp(`no First Pass page of hers is open now.*#p=${project.id}`));
});

test('SITEDATA: two road names give the ground, the roads and a roundabout on them, saved, and one U takes it back', { skip }, async () => {
  const project = await server.newProject('Maps'), { page, errors, close } = await openPage(server, project, { browser });
  try {
    await type(page, 'SITEDATA', 'Oak St & Elm Ave, Escondido');
    await until(page, async (p) => /Bring in/.test(await p.locator('.cl-prompt').innerText()), 'the place');
    await page.keyboard.press('Enter');
    await until(page, async (p) => /Put the roundabout where/.test(await p.locator('.cl-prompt').innerText()), 'the crossing', 15000);
    await page.keyboard.press('Enter');
    await until(page, async (p) => ((await state(p)).project.objects || []).length === 5, 'the ground and the roads', 15000);
    await saved(page);
    const kept = (await server.api('GET', `/api/projects/${project.id}`)).project;
    assert.deepEqual([kept.epsg, kept.objects.length], [2230, 5]);
    // The surface is worked out on that ground, and the page says what the maps are good for.
    await until(page, async (p) => p.evaluate(() => { const r = window.fpPage.info().result; return !!(r && r.grading && r.grading.ground); }), 'the grading', 15000);
    await shot(page, 'sitedata.png');
    await type(page, 'U');
    await until(page, async (p) => ((await state(p)).project.objects || []).length === 0, 'one U');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the Open window: a project is renamed, deleted and put back; SAVEAS makes a copy and opens it', { skip }, async () => {
  const a = await server.newProject('First one'), b = await server.newProject('Second one'), { page, errors, close } = await openPage(server, b, { browser });
  try {
    const row = (p) => page.locator(`dialog.open [data-project="${p.id}"]`), title = () => page.locator('dialog.open h2').innerText();
    await type(page, 'OPEN');
    await row(a).waitFor();
    await row(a).getByRole('button', { name: 'Rename' }).click();
    await page.keyboard.type('Elm and 5th');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('dialog.open').count(), 1, 'Escape ends the typing, not the window');
    assert.match(await row(a).innerText(), /First one/);
    await row(a).getByRole('button', { name: 'Rename' }).click();
    await page.keyboard.type('Elm and 5th');
    await page.keyboard.press('Enter');
    await until(page, async () => /Elm and 5th/.test(await row(a).innerText()), 'renamed');
    assert.equal((await server.api('GET', `/api/projects/${a.id}`)).project.name, 'Elm and 5th');
    // The one that is open: renamed as any change, and not deleted.
    await row(b).getByRole('button', { name: 'Rename' }).click();
    await page.keyboard.type('Oak roundabout');
    await page.keyboard.press('Enter');
    await until(page, async (p) => (await state(p)).project.name === 'Oak roundabout', 'the open one renamed');
    await row(b).getByRole('button', { name: 'Delete' }).click();
    assert.match(await page.locator('dialog.open .dlg-problem').innerText(), /is open now/);
    await shot(page, 'open.png');
    await row(a).getByRole('button', { name: 'Delete' }).click();
    assert.match(await row(a).innerText(), /put it back for 30 days/);
    await row(a).getByRole('button', { name: 'Delete' }).click();
    await row(a).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Deleted Projects' }).click();
    await until(page, async () => (await title()) === 'Deleted Projects', 'the deleted ones');
    await page.getByRole('button', { name: 'Put Back' }).first().click();
    await page.getByRole('button', { name: 'Back to Projects' }).click();
    await row(a).waitFor();
    await row(a).locator('.proj').click();
    await until(page, async (p) => (await state(p)).project.id === a.id, 'opened');

    await type(page, 'CIRCLE', '6638900,1987300', '40', 'SAVEAS', 'Elm, second try');
    await until(page, async (p) => (await state(p)).project.name === 'Elm, second try', 'the copy');
    const copy = (await state(page)).project;
    assert.notEqual(copy.id, a.id);
    assert.equal(copy.objects.length, 1);
    await type(page, 'ERASE', 'ALL', '');
    await saved(page);
    assert.equal((await server.api('GET', `/api/projects/${a.id}`)).project.objects.length, 1, 'the first stays as it was');

    // Deleted from another window while it is open here: said once, and nothing is saved to it.
    await server.api('DELETE', `/api/projects/${copy.id}`);
    await until(page, async (p) => (await history(p, 6)).some((l) => /was deleted in another window/.test(l)), 'said', 9000);
    await type(page, 'CIRCLE', '6638900,1987300', '40');
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal((await history(page, 60)).filter((l) => /was deleted in another window/.test(l)).length, 1);
    assert.match((await state(page)).net.text, /was deleted/);
    assert.deepEqual(errors.filter((e) => !/404/.test(e)), []);
  } finally { await close(); }
});
