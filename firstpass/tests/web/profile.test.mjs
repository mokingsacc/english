// Alignments and the Profile window on the real page: a center line drawn point by point with its curves, its grades
// fitted to the ground, a PVI dragged, typed over, added and taken out (each one Undo), a curve's length dragged by its
// end, the place under the cursor marked on the plan, a leg's profile beside them, and what the design speed asks shown
// in Checks, Prospector and Properties.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openPage, playwright, settle, history, state as pageState, until, shot } from './helpers.mjs';

const pw = playwright();
const skip = pw.chromium ? false : `Playwright is not installed here (${pw.why})`;
let server, browser;
before(async () => { if (skip) return; server = await startServer(); browser = await pw.chromium.launch(); });
after(async () => { if (browser) await browser.close(); if (server) await server.close(); });

/** The page's state, with the place marked on the plan. */
const state = async (page) => ({ ...(await pageState(page)), road: await page.evaluate(() => window.fpPage.state().road) });
const type = async (page, ...words) => { for (const w of words) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await settle(page); } };
const road = async (page) => (await state(page)).project.objects.find((o) => o.kind === 'alignment');
/** Where a station and an elevation are on the page, in the Profile window. */
const spot = (page, s, z) => page.evaluate(([a, b]) => { const f = window.fpPage.profile(); return { x: f.box.left + f.scale.x(a), y: f.box.top + f.scale.y(b), kx: f.scale.kx, ky: f.scale.ky }; }, [s, z]);
const drag = async (page, a, b, keys = []) => {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (const k of keys) await page.keyboard.down(k);
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await settle(page);
  await page.mouse.up();
  for (const k of keys) await page.keyboard.up(k);
  await settle(page);
};
const cell = (page, row, col) => page.locator('.pf-list .pf-row').nth(row).locator(`span[data-col="${col}"]`);
const typeCell = async (page, row, col, text) => { await cell(page, row, col).click(); await page.keyboard.type(text); await page.keyboard.press('Enter'); await settle(page); };

/** A hilly site with an alignment across it and its profile fitted. */
async function site(name, { speed = '35' } = {}) {
  const project = await server.newProject(name), c = project.options[0].round.center, points = [];
  for (let j = -10; j <= 10; j++) for (let i = -10; i <= 10; i++) points.push({ x: c.x + i * 45, y: c.y + j * 45, z: Math.round((312 + 4 * Math.sin(i / 2) + 3 * Math.cos(j / 1.6) + 0.9 * i) * 100) / 100 });
  await server.tool('add_objects', { project: project.id, reason: 'The ground', objects: [{ kind: 'surface', name: 'Existing Ground', points }] });
  const { page, errors, close } = await openPage(server, project, { browser, width: 1600, height: 1000 });
  await type(page, 'ALIGNMENT', 'Speed', speed, `${(c.x - 420).toFixed(2)},${(c.y - 330).toFixed(2)}`, '330,120', '360,-60', '190,260', '');
  return { project, c, page, errors, close };
}

test('an alignment is drawn with its curves, and its profile is fitted, dragged, typed and undone', { skip }, async () => {
  const { page, errors, close } = await site('Profile');
  try {
    const drawn = await road(page);
    assert.equal(drawn.points.length, 4);
    assert.ok(drawn.points[1].radius >= 340 && drawn.points[2].radius >= 340, JSON.stringify(drawn.points.map((p) => p.radius)));
    assert.deepEqual(drawn.profile, []);
    await type(page, 'PROFILELAYOUT', 'Fit');
    assert.equal(await page.locator('.pano-tab.active').textContent(), 'Profile');
    const fitted = (await road(page)).profile, n = fitted.length;
    assert.ok(n >= 3, `${n} PVIs`);
    assert.equal(await page.locator('.pf-list .pf-row').count(), n);
    assert.match(await cell(page, 0, 2).textContent(), /^0\+00\.00$/);
    assert.ok(!(await page.evaluate(() => window.fpPage.profile().now.judged)).some((j) => j && j.status !== 'pass'), 'every curve of a fitted profile is long enough');
    await shot(page, 'profile.png');

    // The plan marks the place under the cursor, and the window says what is there.
    const mid = await page.evaluate(() => { const f = window.fpPage.profile(), P = f.now.P; return { s: (P.pvis[0].evc + P.pvis[1].bvc) / 2, z: P.pvis[0].z }; });
    const over = await spot(page, mid.s, mid.z);
    await page.mouse.move(over.x, over.y - 30);
    await settle(page);
    assert.ok((await state(page)).road, 'the plan has the marker');
    assert.match(await page.locator('.pf-read').textContent(), /^\d+\+\d\d\.\d\d {3}finished \d+\.\d\d {3}ground \d+\.\d\d {3}(cut|fill) \d+\.\d\d {3}grade -?\d+\.\d\d%$/);

    // PVI 2 is dragged up 3 ft and along: rounded to 5 ft stations; one Undo puts it back.
    const p = fitted[1], from = await spot(page, p.s, p.z);
    await drag(page, from, { x: from.x - 30 * from.kx, y: from.y - 3 * from.ky });
    const moved = (await road(page)).profile;
    assert.ok(Math.abs(moved[1].z - (p.z + 3)) < 0.2, `${p.z} to ${moved[1].z}`);
    assert.equal(moved[1].s % 5, 0);
    assert.ok(Math.abs(moved[1].s - (p.s - 30)) <= 5, `${p.s} to ${moved[1].s}`);
    assert.deepEqual(moved.filter((_, i) => i !== 1), fitted.filter((_, i) => i !== 1));
    await type(page, 'U');
    assert.deepEqual((await road(page)).profile, fitted);
    // With Shift held it stays at its station.
    const again = await spot(page, p.s, p.z);
    await drag(page, again, { x: again.x + 30, y: again.y - 2 * again.ky }, ['Shift']);
    assert.equal((await road(page)).profile[1].s, p.s);
    assert.ok(Math.abs((await road(page)).profile[1].z - (p.z + 2)) < 0.2);
    await type(page, 'U');

    // A curve's end sets its length.
    const curve = await page.evaluate(() => { const f = window.fpPage.profile(), q = f.now.P.pvis[1]; return { bvc: q.bvc, s: q.s, length: q.length, z: null }; });
    const z = await page.evaluate((s) => { const f = window.fpPage.profile(), P = f.now.P; const a = P.pvis[0], b = P.pvis[1]; return a.z + ((b.z - a.z) * (s - a.s)) / (b.s - a.s); }, curve.bvc);
    const end = await spot(page, curve.bvc, z);
    await drag(page, end, { x: end.x + 40 * end.kx, y: end.y });
    const shorter = (await road(page)).profile[1];
    assert.equal(shorter.length, Math.round((curve.length - 80) / 10) * 10);
    assert.equal(shorter.s, p.s);
    assert.ok((await page.evaluate(() => window.fpPage.profile().now.judged[1])).status !== 'pass', 'a curve too short for the design speed is marked');
    await type(page, 'U');

    // Typed over: an elevation, a grade, a length, and something that is not a number.
    await typeCell(page, 1, 3, '305.5');
    assert.equal((await road(page)).profile[1].z, 305.5);
    await typeCell(page, 0, 5, '-1.5');
    assert.equal((await road(page)).profile[1].z, Math.round((fitted[0].z - 0.015 * (p.s - fitted[0].s)) * 1000) / 1000);
    await typeCell(page, 1, 7, '0');
    assert.equal((await road(page)).profile[1].length, undefined);
    // A length below zero is no length, and a station past the road's end has no road under it.
    await type(page, 'U');
    await typeCell(page, 1, 7, '-50');
    assert.match((await history(page, 2)).at(-1), /Enter a length in ft, or 0 for no curve/);
    await typeCell(page, n - 1, 2, '99+00');
    assert.match((await history(page, 2)).at(-1), /^99\+00\.00 is not on the road, which runs from 0\+00\.00 to \d+\+\d\d\.\d\d\.$/);
    assert.deepEqual((await road(page)).profile[1].length, fitted[1].length);
    await typeCell(page, 1, 7, '0');
    await typeCell(page, 1, 3, 'high');
    assert.match((await history(page, 2)).at(-1), /Enter an elevation in ft/);
    await typeCell(page, 1, 2, String(fitted[2].s + 50));
    assert.match((await history(page, 2)).at(-1), /PVI|station/i, 'a station past the next PVI is refused');
    await type(page, 'U', 'U', 'U');
    assert.deepEqual((await road(page)).profile, fitted);

    // Added with a double click on a straight grade, taken out with Delete.
    const line = await page.evaluate(() => { const P = window.fpPage.profile().now.P; let best = null; P.pvis.forEach((a, i) => { const b = P.pvis[i + 1]; if (b && (!best || b.bvc - a.evc > best.room)) best = { room: b.bvc - a.evc, s: (b.bvc + a.evc) / 2, z: a.z + (a.out / 100) * ((b.bvc + a.evc) / 2 - a.s) }; }); return best; });
    if (line.room > 20) {
      const on = await spot(page, line.s, line.z);
      await page.mouse.dblclick(on.x, on.y);
      await settle(page);
      assert.equal((await road(page)).profile.length, n + 1);
      await page.keyboard.press('Delete');
      await settle(page);
      assert.deepEqual((await road(page)).profile, fitted, 'the same grade as before');
      await type(page, 'U', 'U');
    }
    // The wheel zooms about the cursor; Zoom Extents shows all of it again.
    const wide = (await spot(page, p.s, p.z)).kx;
    await page.mouse.move(over.x, over.y);
    await page.mouse.wheel(0, -240);
    await settle(page);
    assert.ok((await spot(page, p.s, p.z)).kx > wide * 1.3);
    await page.locator('.pano-body[data-tab="profile"] .tk-btn', { hasText: 'Zoom Extents' }).click();
    await settle(page);
    assert.ok(Math.abs((await spot(page, p.s, p.z)).kx - wide) < 0.01);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('what the design speed asks of a road shows in Checks, Prospector and Properties; a leg has a profile too', { skip }, async () => {
  const { page, errors, close } = await site('Road checks');
  try {
    await type(page, 'PROFILELAYOUT', 'Fit', 'CHECK');
    const row = page.locator('.ck-row[data-check="road:AL1"]');
    assert.match(await row.textContent(), /Alignment 1.*Nothing to fix/);
    const tree = page.locator('.tree .tr').filter({ has: page.locator('.tl', { hasText: /^Alignment 1$/ }) });
    assert.equal(await tree.locator('.ts').getAttribute('title'), 'Pass');
    // A faster road: its curves are now too tight, and its Properties say so.
    await tree.click();
    await settle(page);
    await row.click();
    await settle(page);
    assert.deepEqual((await state(page)).selection, ['obj:AL1'], 'a click on the check chooses the road');
    assert.equal(await page.locator('#properties .pr-val[data-key="o-road-checks"]').textContent(), 'All pass');
    await page.locator('#properties .pr-val[data-key="o-design-design-speed"]').click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('50');
    await page.keyboard.press('Enter');
    await settle(page);
    assert.equal((await road(page)).speed, 50);
    assert.match(await row.textContent(), /\d+ to fix/);
    assert.equal(await tree.locator('.ts').getAttribute('title'), 'Fails');
    assert.match(await page.locator('#properties .pr-val[data-key="o-road-checks"]').textContent(), /^\d+ to fix$/);
    await shot(page, 'road-checks.png');
    await row.click();
    await settle(page);
    assert.ok((await page.evaluate(() => window.fpPage.camera.k)) > 0);

    // A leg of the roundabout, from the list: its grades are read only here, with a way to set them.
    await type(page, 'PROFILE');
    await page.locator('.pano-body[data-tab="profile"] select').selectOption('leg:N');
    await settle(page);
    await until(page, (q) => q.evaluate(() => { const f = window.fpPage.profile(); return !!(f.now && f.now.P); }), 'the profile of the leg');
    assert.equal(await page.locator('.pano-body[data-tab="profile"] .tk-btn', { hasText: 'Fit to Ground' }).isVisible(), false);
    await page.locator('.pano-body[data-tab="profile"] .tk-btn', { hasText: 'Leg Grade...' }).click();
    await settle(page);
    assert.match((await history(page, 3)).join('\n'), /GRADING/);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('on a laptop\'s screen the table holds still under the mouse while the read-out comes and goes', { skip }, async () => {
  const { page, close } = await site('Still');
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await type(page, 'PROFILELAYOUT', 'Fit');
    const top = () => page.evaluate(() => Math.round(document.querySelector('.pf-list .pf-row').getBoundingClientRect().top));
    await page.mouse.move(5, 5);
    await settle(page);
    const was = await top(), row = await cell(page, 0, 3).boundingBox();
    await page.mouse.move(row.x + 10, row.y + 6);
    const seen = [];
    for (let i = 0; i < 8; i++) { await settle(page); seen.push(await top()); }
    assert.deepEqual([...new Set(seen)], [was]);
    assert.match(await page.locator('.pf-read').textContent(), /^0\+00\.00 {3}finished/);
  } finally { await close(); }
});
