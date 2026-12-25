// The finished surface on the real page: on a sloping site the circle's elevation is by the ground until she types one, and
// by the ground again when it is cleared; GRADING raises it and balances cut and fill; a crosswalk is moved by its grip;
// the surface is in the 3D picture, on the sheet and in the point file. And a base drawing printed gray under the plan.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, openPage, playwright, settle, history, state, until, pointOn, gripAt, shot } from './helpers.mjs';
import { siteFiles } from '../site-files.mjs';

const pw = playwright();
const skip = pw.chromium ? false : `Playwright is not installed here (${pw.why})`;
let server, browser;
before(async () => { if (skip) return; server = await startServer(); browser = await pw.chromium.launch(); });
after(async () => { if (browser) await browser.close(); if (server) await server.close(); });

const type = async (page, ...words) => { for (const w of words) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await settle(page); } };
const round = async (page) => (await state(page)).project.options[0].round;
const row = (page, key) => page.locator(`.pr-row[data-key="p-${key}"] .pr-val`);
const put = async (page, key, text) => { await row(page, key).click(); await page.locator('.pr-input').fill(text); await page.keyboard.press('Enter'); await settle(page); };

/** A site that falls 3% to the east, 200 ft at the circle. */
async function sloping(name) {
  const project = await server.newProject(name), c = project.options[0].round.center, points = [];
  for (let j = -11; j <= 11; j++) for (let i = -11; i <= 11; i++) points.push({ x: c.x + i * 50, y: c.y + j * 50, z: Math.round((200 - 1.5 * i + 0.4 * Math.sin(j)) * 100) / 100 });
  const r = await server.tool('add_objects', { project: project.id, reason: 'The ground', objects: [{ kind: 'surface', name: 'Existing Ground', points }] });
  assert.ok(!r.result.isError, JSON.stringify(r).slice(0, 300));
  return project;
}

test('elevations by the ground, typed, cleared, raised and balanced; a crosswalk by its grip; the surface in 3D and in the point file', { skip }, async () => {
  const project = await sloping('Graded'), c = project.options[0].round.center, { page, errors, close } = await openPage(server, project, { browser, width: 1600, height: 1000 });
  try {
    // A double click on the middle of the island: the finished surface lies over the ground there, so it is the roundabout.
    await until(page, (q) => q.evaluate(() => { const r = window.fpPage.info().shown; return !!r && !!r.grading && !!r.grading.ground; }), 'set in the ground', 8000);
    const p = await pointOn(page, 'round');
    await page.mouse.dblclick(p.x, p.y);
    await settle(page);
    assert.deepEqual((await state(page)).selection, ['round']);
    await until(page, async () => /^(199|200|201)\.\d\d ft, by ground$/.test(await row(page, 'elevation').innerText()), 'the elevation the ground gives');
    const ground = await row(page, 'elevation').innerText();
    // While the new surface is worked out the last one stands, marked as out of date, so the plan never blinks.
    await page.evaluate(() => { const w = window; w.seen = []; w.look = setInterval(() => { const g = w.fpPage.info().grading; w.seen.push(g ? (g.stale ? 'last' : 'now') : 'none'); }, 4); });
    await put(page, 'elevation', '203');
    await until(page, (q) => q.evaluate(() => window.seen.includes('last') && window.seen.at(-1) === 'now'), 'the last surface, then the new one');
    assert.ok(!(await page.evaluate(() => { clearInterval(window.look); return window.seen; })).includes('none'));
    assert.equal((await round(page)).elevation, 203);
    assert.match(await row(page, 'elevation').innerText(), /^203\.00 ft$/);
    await shot(page, 'graded.png');
    await put(page, 'elevation', '');
    assert.equal((await round(page)).elevation, null);
    assert.equal(await row(page, 'elevation').innerText(), ground);
    await put(page, 'elevation', 'high');
    assert.equal((await round(page)).elevation, null, 'a word that is no number changes nothing');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await type(page, 'GRADING', 'Raise', '2');
    const raised = (await round(page)).elevation;
    assert.ok(Math.abs(raised - parseFloat(ground) - 2) < 0.011, `${raised} against ${ground}`);
    const earth = (await history(page, 3)).find((l) => /^Cut [\d,]+ cu yd, fill [\d,]+ cu yd: [\d,]+ to bring in\.$/.test(l));
    assert.ok(earth, (await history(page, 3)).join(' | '));
    await type(page, 'GRADING', 'Balance');
    const balanced = (await round(page)).elevation;
    assert.ok(balanced < raised, `${balanced} is lower than ${raised}`);
    const [, cut, fill] = (await history(page, 1))[0].match(/^Cut ([\d,]+) cu yd, fill ([\d,]+) cu yd/) || [];
    assert.ok(Math.abs(parseInt(cut.replace(/,/g, ''), 10) - parseInt(fill.replace(/,/g, ''), 10)) < 25, `${cut} and ${fill}`);
    await type(page, 'U', 'U');
    assert.equal((await round(page)).elevation, null, 'one U each');

    // The crosswalk of the north leg, moved out by its grip.
    const leg = await pointOn(page, 'leg:N');
    await page.mouse.click(leg.x, leg.y);
    await settle(page);
    const setback = (await round(page)).legs.find((l) => l.id === 'N').crosswalkSetback;
    const key = await page.evaluate(() => (window.fpPage.info().grips.find((g) => /crosswalk/i.test(g.key || (g.grip && g.grip.id) || '')) || {}).key);
    const g = await gripAt(page, key);
    assert.ok(g, 'the crosswalk has a grip');
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    await page.mouse.move(g.x, g.y - 8, { steps: 4 });
    await page.mouse.move(g.x, g.y - 16, { steps: 4 });
    await page.mouse.up();
    await settle(page);
    const moved = (await round(page)).legs.find((l) => l.id === 'N').crosswalkSetback;
    assert.ok(moved > setback + 1, `${setback} to ${moved}`);
    await type(page, 'U');
    assert.equal((await round(page)).legs.find((l) => l.id === 'N').crosswalkSetback, setback);

    // In 3D the finished surface is there beside the ground.
    await page.keyboard.press('Escape');
    await type(page, '3D');
    await until(page, (q) => q.evaluate(() => { const s = window.fpPage.view3.scene(); return !!s && s.surf.idx.length > 6000; }), 'both surfaces', 8000);
    await shot(page, 'graded-3d.png');
    await type(page, 'PLAN');

    // The layout points of the roundabout, each with its elevation.
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), type(page, 'EXPORTPOINTS', '')]);
    assert.match(file.suggestedFilename(), /\.(csv|txt)$/);
    const lines = fs.readFileSync(await file.path(), 'utf8').trim().split('\n').map((l) => l.split(','));
    assert.ok(lines.length > 20, `${lines.length} points`);
    for (const [n, north, east, z, what] of lines) {
      assert.ok(Number(n) > 0 && Math.abs(Number(north) - c.y) < 900 && Math.abs(Number(east) - c.x) < 900 && Math.abs(Number(z) - 200) < 40 && what, [n, north, east, z, what].join(','));
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a base drawing prints in gray under the plan, and can be left off the sheet', { skip }, async () => {
  const project = await server.newProject('Under'), c = project.options[0].round.center, F = siteFiles(c.x, c.y), { page, errors, close } = await openPage(server, project, { browser });
  try {
    const asked = page.waitForEvent('filechooser');
    await type(page, 'XATTACH');
    await (await asked).setFiles({ name: 'base.dxf', mimeType: 'application/octet-stream', buffer: Buffer.from(F.dxf) });
    await page.waitForSelector('dialog.import .imp-main');
    await page.click('dialog.import .btn.go');
    await page.waitForSelector('dialog.import', { state: 'detached' });
    await type(page, 'PLOT');
    const w = page.locator('dialog.plot'), marks = () => w.locator('.pl-plan .pl-draw svg').first().evaluate((el) => el.outerHTML.length);
    await w.locator('.pl-sheet').first().waitFor();
    await w.locator('select[name="area"]').selectOption('extents');
    await settle(page);
    await until(page, async () => (await w.locator('.dlg-problem').innerText()) === '', 'the truck turns joined', 10000);
    const withIt = await marks();
    assert.match(await w.locator('.pl-draw').innerHTML(), /OAK HILL DR/);
    await shot(page, 'plot-base.png');
    await w.locator('input[name="under"]').uncheck();
    await settle(page);
    assert.ok((await marks()) < withIt - 500, 'less on the sheet without it');
    assert.doesNotMatch(await w.locator('.pl-draw').innerHTML(), /OAK HILL DR/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
