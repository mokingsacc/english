// The corner controls of the drawing on the real page (ui/viewport-controls.js, ui/compass.js, app/look.js): the three
// lists say what is on and change it; from 2D Wireframe to a 3D style and back the drawing stays where it is, to the
// pixel; every named view faces the way its name says; the compass turns the view, looks from a side at a click and goes
// between the top and the slanted view; the navigation bar's Zoom, Pan and Orbit run inside a command that waits, which
// then goes on; Parallel and Perspective, the four 3D styles, the full drawing area (Ctrl+0), and all of it remembered.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openPage, playwright, settle, history, state, until, shot, canvasBox } from './helpers.mjs';

const pw = playwright();
const skip = pw.chromium ? false : `Playwright is not installed here (${pw.why})`;
let server, browser;
before(async () => { if (skip) return; server = await startServer(); browser = await pw.chromium.launch(); });
after(async () => { if (browser) await browser.close(); if (server) await server.close(); });

const words = (page) => page.locator('.vp-btn:visible').allTextContents();
const cam = (page) => page.evaluate(() => { const c = window.fpPage.view3.camera; return { ...c.save(), named: c.named() }; });
/** Opens one of the corner's lists and picks a line of it. */
async function choose(page, list, label) {
  await page.locator(`.vp-btn[data-vp="${list}"]`).click();
  await page.locator('.menu > .menu-row > .menu-item').filter({ has: page.locator('.menu-label', { hasText: new RegExp(`^${label}$`) }) }).click();
  await settle(page);
}
const type = async (page, w) => { await page.keyboard.type(w); await page.keyboard.press('Enter'); await settle(page); };
const inPlan = (page, p) => page.evaluate((q) => window.fpPage.camera.toScreen(q.x, q.y), p);
const in3d = (page, p) => page.evaluate((q) => { const s = window.fpPage.view3.camera.project(q); return { x: s.x, y: s.y }; }, p);
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

test('the lists change the view and the style, and going from the plan to a 3D style and back moves nothing', { skip }, async () => {
  const project = await server.newProject(), c = project.options[0].round.center;
  const { page, errors, close } = await openPage(server, project, { browser });
  try {
    assert.deepEqual(await words(page), ['[-]', '[Top]', '[2D Wireframe]']);
    const spots = [{ x: c.x + 60, y: c.y + 35 }, { x: c.x - 80, y: c.y - 20 }];
    await type(page, 'ZOOM'); await type(page, 'C'); await type(page, `${c.x + 20},${c.y + 10}`); await type(page, '300');
    const before = await Promise.all(spots.map((p) => inPlan(page, p)));
    await choose(page, 'style', 'Shaded with Edges');
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the 3D scene is built');
    assert.deepEqual(await words(page), ['[-]', '[Top]', '[Shaded with Edges]']);
    for (const [i, p] of spots.entries()) { const s = await in3d(page, p); near(s.x, before[i].x, 0.5, 'across'); near(s.y, before[i].y, 0.5, 'up'); }
    await page.locator('#canvas3').hover();
    await page.mouse.wheel(0, -240);
    await settle(page);
    const closer = await Promise.all(spots.map((p) => in3d(page, p)));
    await choose(page, 'style', '2D Wireframe');
    for (const [i, p] of spots.entries()) { const s = await inPlan(page, p); near(s.x, closer[i].x, 0.5, 'across'); near(s.y, closer[i].y, 0.5, 'up'); }

    // Each named view faces the way its name says, and the corner names it.
    const looks = { Left: [90, 0], Right: [270, 0], Front: [0, 0], Back: [180, 0], 'SW Isometric': [45, 35.264], 'SE Isometric': [315, 35.264], 'NE Isometric': [225, 35.264], 'NW Isometric': [135, 35.264], Top: [0, 90] };
    for (const [name, [yaw, pitch]] of Object.entries(looks)) {
      await choose(page, 'view', name);
      const v = await cam(page);
      assert.deepEqual([v.yaw, v.pitch], [yaw, pitch], name);
      assert.equal((await words(page))[1], `[${name}]`);
      assert.equal((await words(page))[2], '[Shaded with Edges]', 'the 3D style chosen last');
    }
    // Every style draws, and says so.
    await choose(page, 'view', 'SW Isometric');
    const pictures = [];
    for (const s of ['Wireframe', 'Shaded', 'Shaded with Edges', 'X-Ray']) {
      await choose(page, 'style', s);
      assert.equal((await words(page))[2], `[${s}]`);
      pictures.push((await page.locator('#canvas3').screenshot()).toString('base64'));
    }
    assert.equal(new Set(pictures).size, 4, 'four different pictures');
    await choose(page, 'view', 'Perspective');
    assert.equal((await cam(page)).parallel, false);
    assert.equal((await words(page))[1], '[SW Isometric]', 'the side is the same');
    await choose(page, 'view', 'Parallel');
    assert.equal((await cam(page)).parallel, true);
    await shot(page, 'viewport-controls.png');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the compass turns the view, looks from a side at a click, and its middle goes between the top and the slanted view', { skip }, async () => {
  const project = await server.newProject();
  const { page, errors, close } = await openPage(server, project, { browser });
  try {
    const dial = await page.locator('.cp').boundingBox();
    const mid = { x: dial.x + dial.width / 2, y: dial.y + dial.height / 2 };
    // Dragged from the plan view it opens 3D over the same place, turned by the drag.
    await page.mouse.move(mid.x + 20, mid.y + 20);
    await page.mouse.down();
    await page.mouse.move(mid.x + 60, mid.y - 60, { steps: 6 });
    await page.mouse.up();
    await settle(page);
    const v = await cam(page);
    assert.equal(await page.evaluate(() => window.fpPage.view3.active()), true);
    assert.ok(v.yaw > 5 && v.yaw < 20 && v.pitch < 75, JSON.stringify(v));
    assert.equal((await words(page))[1], '[Custom View]');
    // From the east: she faces west, at the slant she had.
    await page.locator('.cp-side[data-side="E"]').click();
    await settle(page);
    const e = await cam(page);
    assert.equal(e.yaw, 270);
    near(e.pitch, v.pitch, 1e-6, 'the slant is kept');
    // The letters stand upright, on the side they name: E is nearest her, at the bottom.
    const at = async (l) => { const b = await page.locator(`.cp-side[data-side="${l}"]`).boundingBox(); return { x: b.x + b.width / 2 - mid.x, y: b.y + b.height / 2 - mid.y }; };
    const [E, W] = [await at('E'), await at('W')];
    assert.ok(E.y > 25 && Math.abs(E.x) < 3 && W.y < -25, JSON.stringify([E, W]));
    await page.locator('.cp-mid').click();
    await settle(page);
    assert.equal(await page.evaluate(() => window.fpPage.view3.active()), false, 'the middle goes to the view from the top');
    await page.locator('.cp-mid').click();
    await settle(page);
    assert.equal((await cam(page)).named, 'sw');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Zoom, Pan and Orbit on the navigation bar run inside a command that waits, and it goes on after them', { skip }, async () => {
  const project = await server.newProject(), c = project.options[0].round.center;
  const { page, errors, close } = await openPage(server, project, { browser });
  try {
    await type(page, 'LINE');
    await type(page, `${c.x + 100},${c.y + 100}`);
    const prompt = () => page.locator('.cl-prompt').textContent();
    assert.match(await prompt(), /^LINE Specify next point/);
    await page.locator('.nb-btn[data-nav="extents"]').click();
    await settle(page);
    assert.match(await prompt(), /^LINE Specify next point/);
    assert.equal((await history(page, 1))[0], 'Resuming LINE command.');
    // Pan asks nothing but a drag; Esc ends it alone.
    await page.locator('.nb-btn[data-nav="pan"]').click();
    await settle(page);
    assert.match(await prompt(), />>Press ESC or ENTER to exit/);
    const box = await canvasBox(page), was = await page.evaluate(() => window.fpPage.camera.save());
    await page.mouse.move(box.x + 300, box.y + 250); await page.mouse.down(); await page.mouse.move(box.x + 360, box.y + 280, { steps: 4 }); await page.mouse.up();
    await settle(page);
    const now = await page.evaluate(() => window.fpPage.camera.save());
    assert.ok(Math.abs(now.cx - was.cx) > 5 && now.k === was.k, 'the drawing moved with the hand');
    await page.keyboard.press('Escape');
    await settle(page);
    assert.match(await prompt(), /^LINE Specify next point/);
    // A window typed with the apostrophe, picked with two clicks.
    await type(page, "'Z"); await type(page, 'W');
    await page.mouse.click(box.x + 200, box.y + 120); await settle(page);
    await page.mouse.click(box.x + 420, box.y + 260); await settle(page);
    assert.ok(await page.evaluate((k) => window.fpPage.camera.k > k * 1.3, now.k), 'zoomed to the window');
    assert.match(await prompt(), /^LINE Specify next point/);
    // Orbit: any left drag turns the drawing while it runs.
    await page.locator('.nb-btn[data-nav="orbit"]').click();
    await settle(page);
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'the 3D scene is built');
    const a = await cam(page);
    await page.mouse.move(box.x + 430, box.y + 190); await page.mouse.down(); await page.mouse.move(box.x + 500, box.y + 190, { steps: 4 }); await page.mouse.up();
    await settle(page);
    near((await cam(page)).yaw - a.yaw, 21, 0.01, 'seventy pixels turn it 21 degrees');
    await page.keyboard.press('Escape');
    await settle(page);
    assert.match(await prompt(), /^LINE Specify next point/);
    await type(page, `${c.x + 200},${c.y + 100}`);
    await type(page, '');
    await until(page, async (p) => (await state(p)).project.objects.some((o) => o.kind === 'line'), 'the line is drawn');
    const o = (await state(page)).project.objects.find((x) => x.kind === 'line');
    assert.equal(o.points.length, 2);
    near(o.points[1].x, c.x + 200, 1e-6, 'its second point is the one she typed');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the full drawing area gives the drawing the window, and what stands over it and the style are remembered', { skip }, async () => {
  const project = await server.newProject();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let { page, errors, close } = await openPage(server, project, { browser, context });
  try {
    const small = await canvasBox(page);
    await page.keyboard.press('Control+0');
    await settle(page);
    const big = await canvasBox(page);
    assert.ok(big.width > small.width + 300 && big.height > small.height + 80, `${small.width}x${small.height} to ${big.width}x${big.height}`);
    assert.equal((await words(page))[0], '[+]');
    assert.equal(await page.locator('.ribbon').isVisible(), false);
    await choose(page, 'area', 'Full Drawing Area');
    assert.equal((await canvasBox(page)).width, small.width);
    await choose(page, 'area', 'Navigation Bar');
    assert.equal(await page.locator('.nb').isVisible(), false);
    await type(page, 'COMPASS'); await type(page, 'OFF');
    assert.equal(await page.locator('.cp').isVisible(), false);
    await type(page, 'VSCURRENT'); await type(page, 'X');
    assert.equal((await words(page))[2], '[X-Ray]');
    await page.waitForTimeout(500);
    await close();
    ({ page, errors, close } = await openPage(server, project, { browser, context }));
    await until(page, (p) => p.evaluate(() => !!window.fpPage.view3.scene()), 'opened in 3D');
    assert.deepEqual(await words(page), ['[-]', '[Top]', '[X-Ray]']);
    assert.equal(await page.locator('.cp').isVisible() || await page.locator('.nb').isVisible(), false);
    await type(page, 'NAVBAR'); await type(page, 'ON');
    assert.equal(await page.locator('.nb').isVisible(), true);
    assert.deepEqual(errors, []);
  } finally { await close(); await context.close(); }
});
