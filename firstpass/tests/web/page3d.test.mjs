// The 3D view on the real page (ui/view3.js, docs/design.md Phase 2 "5. Page, 3D view") against the real routes. The one
// minute test: Claude adds a surface (200 ft square, falling 2 percent to the east, with a 5 ft mound), a pad and a spot
// level through the connector; they show in the plan view; the 3D button shows them in 3D; a left drag on empty space
// turns the picture; a click selects the surface; a grip dragged with Alt raises its point (one change); U takes it back;
// and both downloads pass their checks. Also: the lines-only view when the browser cannot draw shaded 3D (one plain line
// on the drawing, on the command line, in the frame meter and in Check myself); switching views keeps the selection and
// a running command; the choice and the camera are remembered; Claude's change arriving by the poll redraws without
// moving the camera; the vertical scale draws levels taller but every number stays true; and a grip of a 5,000 point
// surface dragged in 3D and the surface orbited, with the frame times measured and printed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, openPage, playwright, settle, history, state, until, shot } from './helpers.mjs';
import { checkDxf } from '../../public/js/engine/export/dxf.js';
import { checkLandXml } from '../../public/js/engine/export/landxml.js';
import { NOTES } from '../../public/js/draw3d/index.js';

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

const NO_WEBGL2 = () => {
  const g = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (t, o) { return t === 'webgl2' ? null : g.call(this, t, o); };
};

/** The ground: an 11 by 11 grid 20 ft apart north east of the center, falling 2 percent to the east, a 5 ft mound. */
function groundPoints(c, n = 11, step = 20) {
  const x0 = c.x + 80, y0 = c.y + 80, mid = ((n - 1) * step) / 2;
  const pts = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = x0 + i * step, y = y0 + j * step;
    const r = Math.hypot(i * step - mid, j * step - mid);
    pts.push({ x, y, z: Math.round((100 - 0.02 * (x - x0) + 5 * Math.max(0, 1 - r / 60)) * 1000) / 1000 });
  }
  return pts;
}

/** A project with Claude's objects added through the connector, as he adds them. extra: more objects, or a function of
 * the roundabout's center that gives them. */
async function projectWithObjects(extra = []) {
  const project = await server.newProject();
  const c = project.options[0].round.center;
  const ground = groundPoints(c);
  if (typeof extra === 'function') extra = extra(c);
  const r = await server.tool('add_objects', { project: project.id, reason: 'Ground, a pad and a spot level', objects: [
    { kind: 'surface', name: 'Ground', points: ground },
    { kind: 'line', name: 'Pad', closed: true, points: [[c.x + 320, c.y - 160, 101], [c.x + 380, c.y - 160, 101], [c.x + 380, c.y - 110, 101], [c.x + 320, c.y - 110, 101]] },
    { kind: 'point', name: 'Spot', at: { x: c.x + 300, y: c.y + 120, z: 104.25 } },
    ...extra,
  ] });
  assert.ok(r.result && !r.result.isError, JSON.stringify(r).slice(0, 300));
  return { project, c, ground };
}

const serverProject = async (id) => (await server.api('GET', `/api/projects/${id}`)).project;
const camera = (page) => page.evaluate(() => window.fpPage.view3.camera.save());
const picture = (page) => page.locator('#canvas3').screenshot();

/** Page px of a world point in the 3D view. */
async function screenOf(page, w) {
  const box = await page.locator('#canvas3').boundingBox();
  const s = await page.evaluate((q) => window.fpPage.view3.camera.project(q), w);
  return { x: box.x + s.x, y: box.y + s.y };
}

/** Wheel in on a world point until the selected object's grips show (no "Zoom in to see the grips" line). */
async function zoomOnto(page, w) {
  for (let k = 0; k < 14; k++) {
    if (!(await page.locator('.v3-note').isVisible()) && k >= 2) return;
    const s = await screenOf(page, w);
    await page.mouse.move(s.x, s.y);
    await page.mouse.wheel(0, -120);
    await settle(page);
  }
  assert.equal(await page.locator('.v3-note').isVisible(), false, 'the grips show');
}

/** The file the browser saves while act() runs: { name, text }. */
async function downloadOf(page, act) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), act()]);
  return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), 'utf8') };
}
const type = async (page, words) => { await page.keyboard.type(words); await page.keyboard.press('Enter'); await settle(page); };

/** Left drag on empty space at the bottom left of the 3D view. */
async function orbit(page, dx = 80, dy = -12) {
  const box = await page.locator('#canvas3').boundingBox();
  const x = box.x + 30, y = box.y + box.height - 30;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  await settle(page);
}

/** The vertical exaggeration, set from the visual style list at the top left of the drawing. */
async function vertical(page, times) {
  await page.locator('.vp-btn[data-vp="style"]').click();
  await page.locator('.menu-item', { hasText: 'Vertical Exaggeration' }).hover();
  await page.locator('.menu-sub .menu-item', { hasText: `${times} times` }).click();
  await settle(page);
}

test('the one minute test: Claude adds objects, they show in plan and in 3D, she turns the view, raises a point, takes it back and downloads both files', { skip }, async () => {
  const { project, ground } = await projectWithObjects();
  const { page, errors, close } = await openPage(server, project, { browser });
  try {
    // The plan view shows them: the spot's level, the tree in Prospector.
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('canvas')).visibility), 'visible');
    assert.ok((await page.evaluate(() => window.fpPage.labels())).points.some((l) => l.lines.includes('104.25')), 'the spot elevation is drawn in plan');
    for (const name of ['Ground', 'Pad']) assert.ok(await page.getByText(name, { exact: true }).first().isVisible(), name);
    await page.locator('.tree .tr', { hasText: 'Points' }).first().click();
    await settle(page);
    assert.deepEqual(await page.locator('.iv-row').first().locator('span').nth(3).textContent(), '104.2500', 'and the point is in the list under it');

    // The 3D button: the same drawing in 3D, shaded by the graphics card.
    await page.locator('.nb-btn[data-nav="swap"]').click();
    await settle(page);
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the 3D scene is built');
    assert.equal(await page.evaluate(() => window.fpPage.view3.kind()), 'gl');
    assert.deepEqual(await page.locator('.vp-btn').allTextContents(), ['[-]', '[SW Isometric]', '[Shaded]', '[Vertical 1x]']);
    assert.equal(await page.locator('.vp-btn[data-vp="scale"]').isVisible(), false, 'levels are drawn true');
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('canvas')).visibility), 'hidden');
    assert.ok(await page.locator('#canvas3').isVisible());
    assert.ok((await history(page, 3)).some((l) => /^3D view\. Drag on empty space to turn it/.test(l)));
    await shot(page, 'page3d-corner.png');

    // A left drag on empty space turns the picture.
    const a = await picture(page);
    const camA = await camera(page);
    await orbit(page);
    const b = await picture(page);
    const camB = await camera(page);
    assert.notEqual(camA.yaw, camB.yaw, 'the camera turned');
    assert.ok(!a.equals(b), 'the picture changed');
    assert.deepEqual((await state(page)).selection, [], 'a drag selects nothing');

    // A click on the surface selects it; Properties names it.
    const target = ground[8 * 11 + 3];
    const s = await screenOf(page, target);
    await page.mouse.click(s.x, s.y);
    await settle(page);
    assert.deepEqual((await state(page)).selection, ['obj:S1']);
    assert.ok(await page.locator('#properties').getByText('Ground', { exact: true }).first().isVisible());

    // Its grip dragged up with Alt: the level changes, the place does not, in one change.
    await zoomOnto(page, target);
    const before = await serverProject(project.id);
    const g = await screenOf(page, target);
    await page.mouse.move(g.x, g.y);
    await settle(page);
    await page.keyboard.down('Alt');
    await page.mouse.down();
    for (let k = 1; k <= 8; k++) { await page.mouse.move(g.x, g.y - 5 * k); await settle(page); }
    assert.ok(await page.locator('.dyn').isVisible(), 'the box by the cursor shows the numbers');
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await until(page, async () => (await serverProject(project.id)).seq === before.seq + 1, 'one change is saved');
    const after1 = await serverProject(project.id);
    const p1 = after1.objects.find((o) => o.id === 'S1').points[8 * 11 + 3];
    assert.ok(p1.z > target.z + 1, `raised from ${target.z} to ${p1.z}`);
    assert.deepEqual([p1.x, p1.y], [target.x, target.y], 'level with the ground means the place stays');
    assert.match((await history(page, 1))[0], new RegExp(`^\\*\\* STRETCH \\*\\* Elevation of point 92 of Ground set to ${p1.z} ft \\(was ${target.z} ft\\)$`));
    assert.equal(await page.evaluate(() => window.fpPage.view3.feeder.stats.builds > 0), true);

    // U takes it back. Its answer is held until she has typed EXPORT DXF and Enter, so the words always come while U still
    // waits for the server (F8, 3 Dec 2026: this step failed now and then, when the answer came after the Space; "DXF"
    // then ran as a command of its own). They are kept for EXPORT, as the CAD original keeps type-ahead. A poll while U
    // waits used to show the undo early and name it "Changed in another window".
    let answer = null;
    const held = new Promise((ok) => { answer = ok; });
    await page.route('**/undo', async (route) => { const r = await route.fetch(); await held; await route.fulfill({ response: r }); });
    const lines = await page.evaluate(() => document.querySelectorAll('.cl-line').length);
    await page.keyboard.press('Control+z');
    await until(page, async () => (await serverProject(project.id)).objects.find((o) => o.id === 'S1').points[8 * 11 + 3].z === target.z, 'undone on the server');
    await page.waitForTimeout(1600);   // a poll comes in the meantime, and must not show the undo early
    assert.equal(await page.evaluate(() => window.fpPage.state().project.objects.find((o) => o.id === 'S1').points[8 * 11 + 3].z), p1.z, 'the page shows the undo only with its answer');

    // Both downloads, from the 3D view, each passing its own check.
    const dxf = await downloadOf(page, async () => {
      await page.keyboard.type('EXPORT DXF');
      await page.keyboard.press('Enter');
      await settle(page);
      answer();
    });
    const said = await page.evaluate((k) => [...document.querySelectorAll('.cl-line')].slice(k).map((l) => l.textContent), lines);
    assert.deepEqual(said.slice(0, 3), ['Command: U', `Undid your change: Elevation of point 92 of Ground set to ${p1.z} ft (was ${target.z} ft)`, 'Command: EXPORT'], said.join(' / '));
    assert.ok(!said.some((l) => /Unknown command|another window/.test(l)), said.join(' / '));
    await page.unroute('**/undo');
    assert.equal(await page.evaluate(() => window.fpPage.state().project.objects.find((o) => o.id === 'S1').points[8 * 11 + 3].z), target.z, 'undone on the page');
    assert.deepEqual((await state(page)).selection, ['obj:S1'], 'the selection stays');
    const cd = checkDxf(dxf.text);
    assert.deepEqual(cd.problems, []);
    assert.equal(cd.counts['3DFACE'], 200, 'the surface, one face per triangle');
    assert.equal(cd.counts.POINT, 1, 'the spot level');
    assert.ok(cd.counts.ARC > 0, 'the roundabout');
    const xml = await downloadOf(page, () => type(page, 'EXPORT LANDXML'));
    const cx = checkLandXml(xml.text);
    assert.deepEqual(cx.problems, []);
    // Her ground as it is, and the finished surface of the roundabout set in it.
    const one = (name) => { const t = xml.text.slice(xml.text.indexOf(`<Surface name="${name}"`)); return t.slice(0, t.indexOf('</Surface>')); };
    const hers = one('Ground');
    assert.deepEqual([cx.counts.surfaces, (hers.match(/<P /g) || []).length, (hers.match(/<F>/g) || []).length], [2, 121, 200]);
    assert.equal(await page.evaluate(() => window.fpPage.view3.active()), true, 'still in 3D');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('lines only: when the browser cannot draw shaded 3D the view still works, and says so in one plain line everywhere', { skip }, async () => {
  const { project, ground } = await projectWithObjects();
  const { page, errors, close } = await openPage(server, project, { browser, init: NO_WEBGL2 });
  try {
    await type(page, '3D');
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the 3D scene is built');
    assert.equal(await page.evaluate(() => window.fpPage.view3.kind()), 'wire');
    assert.equal(await page.evaluate(() => window.fpPage.view3.note()), NOTES.missing, 'written on the drawing by the lines-only drawer');
    assert.ok((await history(page, 4)).includes(NOTES.missing), 'said on the command line');
    await shot(page, 'page3d-wire.png');
    // It turns and selects as the shaded view does.
    const a = await picture(page);
    await orbit(page);
    assert.ok(!a.equals(await picture(page)), 'the picture changed');
    const s = await screenOf(page, ground[8 * 11 + 3]);
    await page.mouse.click(s.x, s.y);
    await settle(page);
    assert.deepEqual((await state(page)).selection, ['obj:S1']);
    // The frame meter names the view and the line; Check myself has it in red with what to do.
    const m = await page.evaluate(() => window.fpPage.meter.summary());
    assert.deepEqual([m.view, m.line], ['3d', NOTES.missing]);
    await type(page, 'CHECKMYSELF');
    const line = page.locator('.sc-line[data-line="view3d"]');
    await line.waitFor({ timeout: 10000 });
    assert.match(await line.getAttribute('class'), /\bbad\b/);
    assert.match(await line.textContent(), /The 3D view shows lines only, because this browser cannot draw shaded 3D here\. .*hardware acceleration/);
    await page.locator('.sc-line[data-line="speed"]').waitFor();
    assert.match(await page.locator('.sc-line[data-line="speed"]').textContent(), /3D view/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('switching keeps the selection and a running command; the view and the camera are remembered; Claude\'s change keeps the camera', { skip }, async () => {
  const { project, c } = await projectWithObjects();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let { page, errors, close } = await openPage(server, project, { browser, context });
  try {
    // Selected in plan, still selected in 3D; LINE waiting for its next point goes on across both switches.
    const spot = await page.evaluate((w) => window.fpPage.camera.toScreen(w.x, w.y), { x: c.x + 300, y: c.y + 120 }), box = await page.locator('#canvas').boundingBox();
    await page.mouse.click(box.x + spot.x, box.y + spot.y);
    await settle(page);
    const sel = (await state(page)).selection;
    assert.deepEqual(sel, ['obj:P1']);
    await type(page, 'LINE');
    await type(page, `${c.x + 400},${c.y + 400}`);
    assert.match(await page.locator('.cl-prompt').textContent(), /^LINE Specify next point/);
    await page.locator('.nb-btn[data-nav="swap"]').click();
    await settle(page);
    assert.deepEqual((await state(page)).selection, sel);
    assert.match(await page.locator('.cl-prompt').textContent(), /^LINE Specify next point/);
    const said = await history(page, 3);
    assert.equal(said[0], '3D, while LINE waits');
    assert.equal(said[2], 'Resuming LINE command.');
    // A point clicked in 3D answers LINE; typed PLAN at the prompt goes back to plan and LINE goes on there.
    const s = await screenOf(page, { x: c.x + 450, y: c.y + 380, z: 0 });
    await page.mouse.click(s.x, s.y);
    await settle(page);
    assert.match(await page.locator('.cl-prompt').textContent(), /^LINE Specify next point or \[eXit\/Undo\]:$/, 'the click was the next point');
    await type(page, 'PLAN');
    assert.equal(await page.evaluate(() => window.fpPage.view3.active()), false);
    assert.match(await page.locator('.cl-prompt').textContent(), /^LINE Specify next point/);
    await type(page, '');
    await until(page, async () => (await serverProject(project.id)).objects.length === 4, 'the line drawn across both views is saved');
    assert.equal((await serverProject(project.id)).objects.find((o) => o.id === 'L2').points.length, 2);

    // 3D again, typed with its view word ("3D", Space, "Top", Enter: two lines), turned and set to 5 times; the page
    // opened again comes back in 3D at the same camera and scale.
    await type(page, '3D Top');
    assert.equal((await camera(page)).pitch, 90, 'Top: looking straight down');
    assert.ok(!(await history(page, 6)).some((l) => /Unknown command|is not a view/.test(l)), (await history(page, 6)).join(' / '));
    assert.equal((await history(page, 1))[0], 'Top view.');
    await orbit(page, 60, 30);
    await vertical(page, 5);
    await settle(page);
    await page.waitForTimeout(500);   // the camera is saved after a short pause
    const cam = await camera(page);
    assert.equal(cam.vscale, 5);
    assert.deepEqual(errors, []);
    await close();
    ({ page, errors, close } = await openPage(server, project, { browser, context }));
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'opened in 3D');
    assert.equal(await page.evaluate(() => window.fpPage.view3.active()), true);
    assert.deepEqual(await camera(page), cam);
    assert.equal(await page.locator('.vp-btn[data-vp="scale"]').textContent(), '[Vertical 5x]');

    // Taller levels, true numbers: the cursor over the spot's surface reads its true level, not five times it.
    const at = { x: c.x + 180, y: c.y + 180 };
    const zTrue = await page.evaluate(async (p) => {
      const { sampler } = await import('/js/engine/tin.js');
      const { shapeOf } = await import('/js/engine/objects.js');
      const s = window.fpPage.state().project.objects.find((o) => o.id === 'S1');
      return sampler(shapeOf(s).mesh)(p.x, p.y);
    }, at);
    const hover = await screenOf(page, { ...at, z: zTrue });
    await page.mouse.move(hover.x, hover.y);
    await settle(page);
    const cur = await page.evaluate(() => window.fpPage.view3.cursor());
    assert.ok(cur && Math.abs(cur.z - zTrue) < 0.2, `the cursor reads ${cur && cur.z} ft where the ground is ${zTrue} ft`);
    assert.match(await page.locator('.sb-coords').textContent(), new RegExp(`, ${cur.z.toFixed(4).replace('.', '\\.')}$`));

    // Claude moves the spot by the connector: the view shows it, the camera stays put.
    const builds = await page.evaluate(() => window.fpPage.view3.feeder.stats.builds);
    const r = await server.tool('change_objects', { project: project.id, reason: 'Raise the spot level', changes: [{ object: 'P1', path: 'at.z', value: 110 }] });
    assert.ok(r.result && !r.result.isError, JSON.stringify(r).slice(0, 300));
    await until(page, async (p) => (await history(p, 1))[0] === 'Claude: Raise the spot level.', 'the change arrives', 12000);
    await settle(page);
    assert.ok(await page.evaluate((n) => window.fpPage.view3.feeder.stats.builds > n, builds), 'the scene is built again');
    assert.deepEqual(await camera(page), cam, 'the camera did not move');
    assert.deepEqual(errors, []);
  } finally { await close(); await context.close(); }
});

test('the vertical scale is one for the browser: another tab\'s choice is kept, and shown when she opens another project', { skip }, async () => {
  // The skeptic's case (3 Dec 2026): two tabs; the second chose 10 times; the first, still at 5 times, saved its camera
  // (which wrote its old copy of every preference back, 5 times with it) and opened another project at 5 times.
  const a = await server.newProject(), b = await server.newProject();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const one = await openPage(server, a, { browser, context });
  let two = null;
  const scaleOf = (page) => page.evaluate(() => ({ list: document.querySelector('.vp-btn[data-vp="scale"]').textContent.replace(/\D/g, ''), drawn: window.fpPage.view3.camera.vscale,
    saved: JSON.parse(localStorage.getItem('fp.ui') || '{}')['view3.vscale'] }));
  try {
    await one.page.locator('.nb-btn[data-nav="swap"]').click();
    await until(one.page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the first tab in 3D');
    await vertical(one.page, 5);
    await settle(one.page);

    two = await openPage(server, b, { browser, context });
    await until(two.page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the second tab opens in 3D');
    assert.deepEqual(await scaleOf(two.page), { list: '5', drawn: 5, saved: 5 });
    await vertical(two.page, 10);
    await settle(two.page);
    assert.deepEqual(await scaleOf(two.page), { list: '10', drawn: 10, saved: 10 });

    // The first tab turns its view (its camera is saved): the choice made in the second tab stays.
    await one.page.bringToFront();
    await orbit(one.page);
    await one.page.waitForTimeout(500);   // the camera is saved after a short pause
    assert.equal((await scaleOf(one.page)).saved, 10, 'the first tab did not write its old choice back');

    // The first tab opens the other project: the list and the picture take the browser's choice.
    await type(one.page, 'OPEN');
    await one.page.locator('.proj', { hasText: b.name }).first().click();
    await until(one.page, (p) => p.evaluate((n) => window.fpPage.state().project.name === n, b.name), 'the other project opens');
    await settle(one.page);
    assert.deepEqual(await scaleOf(one.page), { list: '10', drawn: 10, saved: 10 });
    assert.deepEqual(one.errors, []);
    assert.deepEqual(two.errors, []);
  } finally { await one.close(); if (two) await two.close(); await context.close(); }
});

test('a grip of a 5,000 point surface dragged in 3D: the surface is built once, each frame only the moving piece', { skip }, async () => {
  const project = await server.newProject();
  const c = project.options[0].round.center;
  const pts = [];
  for (let i = 0; i < 100; i++) for (let j = 0; j < 50; j++) pts.push({ x: c.x + 100 + i * 6, y: c.y + 100 + j * 6, z: Math.round((100 + 3 * Math.sin(i / 9) + 2 * Math.cos(j / 7)) * 1000) / 1000 });
  const add = await server.tool('add_objects', { project: project.id, reason: 'A big surface', objects: [{ kind: 'surface', name: 'Big', points: pts }] });
  assert.ok(add.result && !add.result.isError, JSON.stringify(add).slice(0, 300));
  const { page, errors, close } = await openPage(server, project, { browser });
  try {
    await type(page, '3D');
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the 3D scene is built');
    const target = pts[50 * 50 + 25];
    const s0 = await screenOf(page, target);
    await page.mouse.click(s0.x, s0.y);
    await settle(page);
    assert.deepEqual((await state(page)).selection, ['obj:S1']);
    await zoomOnto(page, target);
    const builds0 = await page.evaluate(() => window.fpPage.view3.feeder.stats.builds);
    const g = await screenOf(page, target);
    await page.mouse.move(g.x, g.y);
    await settle(page);
    // Frame gaps and each frame's own work, timed in the page while the point moves.
    await page.evaluate(() => { window.__gaps = []; let last = 0; const tick = (t) => { if (last) window.__gaps.push(t - last); last = t; if (window.__gaps.length < 400) window.__raf = requestAnimationFrame(tick); }; window.__raf = requestAnimationFrame(tick); });
    await page.mouse.down();
    const moves = 40;
    for (let k = 1; k <= moves; k++) { await page.mouse.move(g.x + 2 * k, g.y + k); await settle(page); }
    const mid = await page.evaluate(() => ({ perf: window.fpPage.view3.perf(), draft: !!window.fpPage.state().objectDraft, builds: window.fpPage.view3.feeder.stats.builds, extras: window.fpPage.view3.feeder.stats.extras }));
    await page.mouse.up();
    const gaps = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__gaps.slice(); });
    await until(page, async () => (await serverProject(project.id)).seq === project.seq + 2, 'one change on release');
    const q = (list, f) => { const s = [...list].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; };
    const draws = await page.evaluate(() => window.fpPage.view3.stats.draws.slice(-40));
    console.log(`3D grip drag on a 5,000 point surface: frame work p50 ${q(draws, 0.5).toFixed(1)} ms, p90 ${q(draws, 0.9).toFixed(1)} ms; `
      + `frame gaps p50 ${q(gaps, 0.5).toFixed(1)} ms, p90 ${q(gaps, 0.9).toFixed(1)} ms; the moving piece built in ${mid.perf.drag_piece_ms.toFixed(2)} ms; whole scene built in ${mid.perf.scene_build_ms.toFixed(1)} ms`);
    assert.equal(mid.draft, true, 'the point moved under her hand');
    assert.ok(mid.builds - builds0 <= 1, `the surface was built ${mid.builds - builds0} times during the drag`);
    assert.ok(mid.extras >= moves / 2, 'the moving piece was built as the point moved');
    assert.ok(mid.perf.drag_piece_ms < 5, `the moving piece took ${mid.perf.drag_piece_ms} ms`);
    assert.ok(q(draws, 0.9) < 34, `a drag frame's work took ${q(draws, 0.9)} ms at p90`);
    // Orbiting the whole surface, timed the same way (the design's budget: 16 ms a frame on a laptop).
    await page.evaluate(() => { window.fpPage.view3.fit(); window.fpPage.view3.stats.draws.length = 0; });
    await settle(page);
    await page.evaluate(() => { window.__gaps = []; let last = 0; const tick = (t) => { if (last) window.__gaps.push(t - last); last = t; if (window.__gaps.length < 400) window.__raf = requestAnimationFrame(tick); }; window.__raf = requestAnimationFrame(tick); });
    const box = await page.locator('#canvas3').boundingBox();
    await page.mouse.move(box.x + 30, box.y + box.height - 30);
    await page.mouse.down();
    for (let k = 1; k <= 40; k++) { await page.mouse.move(box.x + 30 + 4 * k, box.y + box.height - 30 - k); await settle(page); }
    await page.mouse.up();
    const orbitGaps = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__gaps.slice(); });
    const orbitDraws = await page.evaluate(() => window.fpPage.view3.stats.draws.slice());
    console.log(`3D orbit of a 5,000 point surface: frame work p50 ${q(orbitDraws, 0.5).toFixed(1)} ms, p90 ${q(orbitDraws, 0.9).toFixed(1)} ms; frame gaps p50 ${q(orbitGaps, 0.5).toFixed(1)} ms, p90 ${q(orbitGaps, 0.9).toFixed(1)} ms`);
    assert.ok(q(orbitDraws, 0.9) < 34, `an orbit frame's work took ${q(orbitDraws, 0.9)} ms at p90`);
    const p = (await serverProject(project.id)).objects[0].points[50 * 50 + 25];
    assert.equal(p.z, target.z, 'a plain drag keeps the level');
    assert.ok(p.x !== target.x || p.y !== target.y, 'and moves the point');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

/** The page point of the middle of one of the 3D scene's pickable lines (a leg's curb: 'leg:S'), far from the center. */
async function lineOn3d(page, id, from) {
  const box = await page.locator('#canvas3').boundingBox();
  const p = await page.evaluate(({ id, from }) => {
    const v = window.fpPage.view3, s = v.scene(), o = s.origin;
    let best = null;
    for (const l of s.pick.lines.filter((q) => q.id === id)) {
      for (let i = 0; i + 5 < l.seg.length; i += 6) {
        const w = { x: o.x + (l.seg[i] + l.seg[i + 3]) / 2, y: o.y + (l.seg[i + 1] + l.seg[i + 4]) / 2, z: o.z + (l.seg[i + 2] + l.seg[i + 5]) / 2 };
        const d = Math.hypot(w.x - from.x, w.y - from.y);
        if (!best || d > best.d) best = { d, w };
      }
    }
    return { w: best.w, s: v.camera.project(best.w) };
  }, { id, from });
  return { x: box.x + p.s.x, y: box.y + p.s.y, w: p.w };
}

test('a grip taken by a click waits through a middle drag pan or turn, then follows again; a click places it, Esc and PLAN put it back', { skip }, async () => {
  const { project, ground } = await projectWithObjects();
  const { page, errors, close } = await openPage(server, project, { browser });
  try {
    await type(page, '3D');
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the 3D scene is built');
    const target = ground[8 * 11 + 3];
    let s = await screenOf(page, target);
    await page.mouse.click(s.x, s.y);
    await settle(page);
    await zoomOnto(page, target);
    const draft = () => page.evaluate(() => { const d = window.fpPage.state().objectDraft; return d ? d.at : null; });
    const held = async (want) => {
      assert.equal(await page.evaluate(() => window.fpPage.view3.dragging()), want, `the 3D view ${want ? 'holds' : 'does not hold'} the grip`);
      assert.equal(await page.locator('.dyn').isVisible(), want, 'the box by the cursor');
      assert.equal(/STRETCH/.test(await page.locator('.cl-prompt').textContent()), want, 'the STRETCH prompt');
    };
    // Pressed and let go on the grip without moving: it follows the cursor.
    const g = await screenOf(page, target);
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    await page.mouse.up();
    await page.mouse.move(g.x + 40, g.y + 15, { steps: 4 });
    await settle(page);
    const before = await draft();
    assert.ok(before && (before.x !== target.x || before.y !== target.y), 'the point follows the cursor');
    // A middle drag pans, and with Shift turns the view: the grip waits, then follows the cursor again. A double middle
    // click fits the view; its release does not place the grip (it placed it 661 ft away before).
    for (const shift of [false, true]) {
      if (shift) await page.keyboard.down('Shift');
      await page.mouse.down({ button: 'middle' });
      await page.mouse.move(g.x + 140, g.y + 55, { steps: 5 });
      await page.mouse.up({ button: 'middle' });
      if (shift) await page.keyboard.up('Shift');
      await settle(page);
      await held(true);
      await page.waitForTimeout(450);   // apart, so the two are not a double middle click
    }
    const camBefore = await camera(page);
    await page.mouse.click(g.x + 60, g.y + 30, { button: 'middle' });
    await page.mouse.click(g.x + 60, g.y + 30, { button: 'middle' });
    await settle(page);
    await held(true);
    assert.notDeepEqual(await camera(page), camBefore, 'the double middle click fitted the view');
    await zoomOnto(page, target);
    const seq0 = (await serverProject(project.id)).seq;
    const w = await screenOf(page, target);
    await page.mouse.move(w.x + 25, w.y + 10, { steps: 4 });
    await settle(page);
    const moved = await draft();
    assert.ok(moved && (moved.x !== before.x || moved.y !== before.y), 'it follows the cursor after the drag');
    // A click places it: one change, at the place drawn under her hand.
    await page.mouse.click(w.x + 25, w.y + 10);
    await until(page, async () => (await serverProject(project.id)).seq === seq0 + 1, 'one change is saved');
    const saved = (await serverProject(project.id)).objects.find((o) => o.id === 'S1').points[8 * 11 + 3];
    assert.deepEqual([saved.x, saved.y, saved.z], [moved.x, moved.y, target.z]);
    await held(false);
    assert.equal(await draft(), null);
    assert.match((await history(page, 1))[0], /^\*\* STRETCH \*\* Moved point 92 of Ground by /);

    // Again, and this time Esc after a pan: the point goes back, nothing is sent, and PLAN then is a plain command.
    const g2 = await screenOf(page, saved);
    await page.mouse.move(g2.x, g2.y);
    await page.mouse.down();
    await page.mouse.up();
    await page.mouse.move(g2.x - 30, g2.y + 20, { steps: 4 });
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(g2.x + 60, g2.y + 40, { steps: 4 });
    await page.mouse.up({ button: 'middle' });
    await settle(page);
    await held(true);
    await page.keyboard.press('Escape');
    await settle(page);
    await held(false);
    assert.equal(await draft(), null, 'nothing unsaved is drawn');
    await type(page, 'PLAN');
    assert.equal(await page.evaluate(() => window.fpPage.view3.active()), false);
    assert.ok(!(await history(page, 4)).some((l) => /Type a number/.test(l)), 'Enter went to the command line');
    assert.equal((await serverProject(project.id)).seq, seq0 + 1, 'nothing more was sent');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('points picked in 3D take a level only from a surface or a point that has one; "3D Front" while LINE waits keeps LINE', { skip }, async () => {
  let edge = null;
  const { project, c, ground } = await projectWithObjects((c0) => {
    edge = [[c0.x + 320, c0.y + 200, null], [c0.x + 400, c0.y + 200, null]];
    return [{ kind: 'line', name: 'Edge', closed: false, points: edge }];
  });
  const { page, errors, close } = await openPage(server, project, { browser });
  try {
    await type(page, '3D Top');
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the 3D scene is built');
    assert.equal((await camera(page)).pitch, 90);
    // LINE from a click on the surface to a click on the South leg's curb, off the surface: a level, then none.
    await type(page, 'LINE');
    // Between the ground's points, so object snap does not take one of them.
    const target = await page.evaluate(async (p) => {
      const { sampler } = await import('/js/engine/tin.js');
      const { shapeOf } = await import('/js/engine/objects.js');
      const s = window.fpPage.state().project.objects.find((o) => o.id === 'S1');
      return { ...p, z: sampler(shapeOf(s).mesh)(p.x, p.y) };
    }, { x: ground[5 * 11 + 5].x + 10, y: ground[5 * 11 + 5].y + 10 });
    for (let k = 0; k < 4; k++) { const q = await screenOf(page, target); await page.mouse.move(q.x, q.y); await page.mouse.wheel(0, -120); await settle(page); }
    const t = await screenOf(page, target);
    await page.mouse.click(t.x, t.y);
    await settle(page);
    assert.equal(await page.locator('.cl-prompt').textContent(), 'LINE Specify next point or [Undo]:', 'the click was the first point');
    // "3D Front" typed while LINE waits: the view turns, LINE asks again, the word answers nothing.
    await type(page, '3D Front');
    assert.equal((await camera(page)).pitch, 0, 'Front');
    assert.match(await page.locator('.cl-prompt').textContent(), /^LINE Specify next point/);
    assert.ok(!(await history(page, 6)).some((l) => /Pick a point|Unknown command/.test(l)), (await history(page, 6)).join(' / '));
    await type(page, '3D Top');
    const curb = await lineOn3d(page, 'leg:S', c);
    await page.mouse.click(curb.x, curb.y);
    await settle(page);
    assert.equal(await page.locator('.cl-prompt').textContent(), 'LINE Specify next point or [eXit/Undo]:', 'the click was the next point');
    await type(page, '');
    await until(page, async () => (await serverProject(project.id)).objects.length === 5, 'the line is saved');
    const line = (await serverProject(project.id)).objects.at(-1);
    assert.equal(line.kind, 'line');
    assert.ok(Math.abs(line.points[0].z - target.z) < 0.05, `the surface's level there: ${line.points[0].z} ft near ${target.z} ft`);
    assert.equal(line.points[1].z, null, 'the curb has no level of its own, so the point has none (it was 0)');

    // POINT on the grip of a line with no elevation: its place exactly, and POINT asks for the elevation (it took 0 before).
    await page.getByText('Edge', { exact: true }).first().click();
    await settle(page);
    await type(page, 'POINT');
    const e = await page.evaluate((q) => ({ ...q, z: window.fpPage.view3.scene().levelAt(q.x, q.y) }), { x: edge[0][0], y: edge[0][1] });
    const gs = await screenOf(page, e);
    await page.mouse.click(gs.x, gs.y);
    await settle(page);
    assert.equal(await page.locator('.cl-prompt').textContent(), 'POINT Enter a point description <.>:', 'the click was its place');
    await type(page, '');   // no description
    assert.equal(await page.locator('.cl-prompt').textContent(), 'POINT Specify a point elevation <.>:', 'the line it lies on has none to offer');
    await type(page, '');   // none
    await type(page, '');   // end
    await until(page, async () => (await serverProject(project.id)).objects.length === 6, 'the point is saved');
    const pt = (await serverProject(project.id)).objects.at(-1);
    assert.deepEqual(pt.at, { x: edge[0][0], y: edge[0][1], z: null });
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('ground at a real site level: the roundabout stays on it in 3D; ZOOM Object frames a surface by its own levels', { skip }, async () => {
  // The review's cases: ground at 1,480 to 1,495 ft over the circle (the roads run past it), and a surface at 1,480 ft
  // away from ground at about 100 ft.
  const project = await server.newProject();
  const c = project.options[0].round.center;
  const site = [];
  for (let i = 0; i <= 15; i++) for (let j = 0; j <= 15; j++) site.push({ x: c.x - 150 + i * 20, y: c.y - 150 + j * 20, z: 1480 + i * 0.5 + j * 0.5 });
  const r = await server.tool('add_objects', { project: project.id, reason: 'Existing ground', objects: [{ kind: 'surface', name: 'Existing ground', points: site }] });
  assert.ok(r.result && !r.result.isError, JSON.stringify(r).slice(0, 300));
  let { page, errors, close } = await openPage(server, project, { browser });
  try {
    await type(page, '3D');
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the 3D scene is built');
    const b = await page.evaluate(() => window.fpPage.view3.scene().bounds);
    assert.ok(b.z0 >= 1480 && b.z1 <= 1495, `levels drawn from ${b.z0} to ${b.z1} ft`);
    const size = (pts) => page.evaluate((q) => {
      const s = q.map((p) => window.fpPage.view3.camera.project(p));
      return { w: Math.max(...s.map((p) => p.x)) - Math.min(...s.map((p) => p.x)), h: Math.max(...s.map((p) => p.y)) - Math.min(...s.map((p) => p.y)), top: Math.min(...s.map((p) => p.y)) };
    }, pts);
    const corners = [site[0], site[15], site[240], site[255]];
    const first = await size(corners);
    assert.ok(first.w > 180 && first.h > 100, `the ground is ${first.w.toFixed(0)} by ${first.h.toFixed(0)} px in the first view (97 by 32 before)`);
    assert.deepEqual(errors, []);
    await close();

    // ZOOM Object on a high surface beside low ground.
    const { project: p2 } = await projectWithObjects((c2) => [{ kind: 'surface', name: 'High',
      points: Array.from({ length: 121 }, (_, k) => ({ x: c2.x + 600 + (k % 11) * 20, y: c2.y + 600 + Math.floor(k / 11) * 20, z: 1480 + (k % 11) * 0.2 })) }]);
    ({ page, errors, close } = await openPage(server, p2, { browser }));
    await type(page, '3D');
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the 3D scene is built');
    await type(page, 'ZOOM');
    await type(page, 'O');
    await type(page, 'High');
    await type(page, '');
    const high = (await serverProject(p2.id)).objects.find((o) => o.name === 'High').points;
    const z = await size([high[0], high[10], high[110], high[120]]);
    const canvas = await page.locator('#canvas3').boundingBox();
    assert.ok(z.w > 250 && z.h > 150, `High is ${z.w.toFixed(0)} by ${z.h.toFixed(0)} px in a ${canvas.width} by ${canvas.height} drawing (70 by 22 before)`);
    assert.ok(z.top > 8, `its top is ${z.top.toFixed(0)} px down, inside the drawing`);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
