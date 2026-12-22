// The 3D view in a real browser, on its dev demo page (public/dev/view3.html, a 5,000 point surface with contours, a
// pad, a ditch, points and a draped roundabout): WebGL2 draws the picture; a left drag on empty space orbits and changes
// it, a middle drag pans and with Shift orbits; a click selects and Esc clears; the wheel zooms about the cursor; a grip
// drag moves a point level with the ground and Alt drag changes its level; the lines-only drawer takes over when WebGL2
// is turned off, missing or lost (and shaded comes back when the card does); and the frame time while orbiting the
// surface, measured and printed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, playwright, settle, shot } from './helpers.mjs';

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

async function demo({ query = '', init = null, width = 1280, height = 800 } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  if (init) await page.addInitScript(init);
  await page.goto(`${server.base}/dev/view3.html${query}`);
  await page.waitForFunction(() => window.view3 && window.view3.ready);
  await settle(page);
  const box = await page.locator('#view').boundingBox();
  return { page, errors, box, close: () => context.close() };
}
const info = (page) => page.evaluate(() => ({ kind: view3.view.kind, note: view3.view.note, selected: view3.selected, yaw: view3.camera.yaw, pitch: view3.camera.pitch }));
const coverage = (page) => page.evaluate(() => view3.coverage());
const signature = (page) => page.evaluate(() => view3.signature());
const differ = (a, b) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 6 ? 1 : 0), 0);
/** A world point (true feet) on the page, in page px. */
const screenOf = (page, box, p) => page.evaluate((q) => view3.camera.project(q), p).then((s) => ({ x: box.x + s.x, y: box.y + s.y, ok: s.ok }));

test('WebGL2 draws the surface, contours and lines; a left drag on empty space orbits, a middle drag pans, Shift and middle orbits', { skip }, async () => {
  const { page, errors, box, close } = await demo();
  try {
    const st = await info(page);
    assert.equal(st.kind, 'gl', 'drawn with WebGL2');
    assert.equal(st.note, '');
    const c = await coverage(page);
    assert.ok(c.lit > c.total * 0.05, `the drawing covers ${c.lit} of ${c.total} pixels`);
    const renderer = await page.evaluate(() => view3.view.stats.renderer);
    console.log(`3D view renderer here: ${renderer}`);
    const s0 = await signature(page);
    // Empty space: the top left of the drawing area.
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(box.x + 40 + i * 12, box.y + 40 + i * 3); await settle(page); }
    await page.mouse.up();
    await settle(page);
    const st2 = await info(page);
    assert.ok(Math.abs(st2.yaw - st.yaw) > 20, `turned from ${st.yaw} to ${st2.yaw}`);
    assert.deepEqual(st2.selected, [], 'an orbit selects nothing');
    const s1 = await signature(page);
    assert.ok(differ(s0, s1) > 100, `the picture changed in ${differ(s0, s1)} of ${s0.length} cells`);
    await shot(page, 'view3-gl.png');
    // Middle drag pans (the angles stay); with Shift it orbits.
    const target = () => page.evaluate(() => ({ ...view3.camera.target }));
    const t0 = await target();
    const middle = async (shift) => {
      if (shift) await page.keyboard.down('Shift');
      await page.mouse.move(box.x + 300, box.y + 300);
      await page.mouse.down({ button: 'middle' });
      for (let i = 1; i <= 6; i++) { await page.mouse.move(box.x + 300 + i * 10, box.y + 300 + i * 6); await settle(page); }
      await page.mouse.up({ button: 'middle' });
      if (shift) await page.keyboard.up('Shift');
      await settle(page);
    };
    await middle(false);
    const t1 = await target(), st3 = await info(page);
    assert.ok(Math.hypot(t1.x - t0.x, t1.y - t0.y) > 1, 'middle drag moved the view');
    assert.equal(st3.yaw, st2.yaw, 'and did not turn it');
    await middle(true);
    assert.ok(Math.abs((await info(page)).yaw - st3.yaw) > 10, 'Shift and middle drag turned it');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a click selects what is under it, empty space and Esc clear, the wheel zooms about the cursor', { skip }, async () => {
  const { page, errors, box, close } = await demo();
  try {
    // A surface point clear of the other objects (east of the roundabout, north of the control point there).
    const base = await page.evaluate(() => ({ ...view3.objects[0].points[1288] }));
    const p = await screenOf(page, box, base);
    await page.mouse.click(p.x, p.y);
    await settle(page);
    assert.deepEqual((await info(page)).selected, ['S1'], 'the surface');
    // The pad's west edge, half way along.
    const pad = await page.evaluate(() => view3.objects.find((o) => o.id === 'L1').points);
    const e = await screenOf(page, box, { x: pad[0].x, y: (pad[0].y + pad[3].y) / 2, z: 126 });
    await page.mouse.click(e.x, e.y);
    await settle(page);
    assert.deepEqual((await info(page)).selected, ['L1'], 'the pad');
    await page.keyboard.press('Escape');
    await settle(page);
    assert.deepEqual((await info(page)).selected, []);
    await page.mouse.click(p.x, p.y);
    await page.mouse.click(box.x + 30, box.y + 30);
    await settle(page);
    assert.deepEqual((await info(page)).selected, [], 'a click on nothing clears');
    // Wheel: the surface point under the cursor stays under it.
    const q = await screenOf(page, box, base);
    const d0 = await page.evaluate(() => view3.camera.dist);
    await page.mouse.move(q.x, q.y);
    await page.mouse.wheel(0, -300);
    await settle(page);
    const q2 = await screenOf(page, box, base);
    const d1 = await page.evaluate(() => view3.camera.dist);
    assert.ok(d1 < d0 * 0.6, `nearer: ${d0} to ${d1}`);
    assert.ok(Math.hypot(q2.x - q.x, q2.y - q.y) < 1.5, 'the point under the cursor stayed there');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a grip drag moves the point level with the ground; with Alt it changes the level', { skip }, async () => {
  const { page, errors, box, close } = await demo();
  try {
    await page.evaluate(() => view3.select('L1'));
    await settle(page);
    const before = await page.evaluate(() => view3.objects.find((o) => o.id === 'L1').points[1]);
    const g = await screenOf(page, box, before);
    assert.equal(await page.evaluate(() => view3.scene.grips.n), 4, 'the pad\'s four grips');
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(g.x + i * 5, g.y + i * 2); await settle(page); }
    await page.mouse.up();
    await settle(page);
    const moved = await page.evaluate(() => view3.objects.find((o) => o.id === 'L1').points[1]);
    assert.equal(moved.z, 126, 'the level is kept');
    assert.ok(Math.hypot(moved.x - before.x, moved.y - before.y) > 5, `moved ${Math.hypot(moved.x - before.x, moved.y - before.y).toFixed(1)} ft`);
    const s = await screenOf(page, box, moved);
    assert.ok(Math.hypot(s.x - (g.x + 40), s.y - (g.y + 16)) < 1.5, 'the point stays under the cursor');
    // Alt: up the screen raises it, and it stays where it was in plan.
    await page.keyboard.down('Alt');
    await page.mouse.move(s.x, s.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(s.x, s.y - i * 6); await settle(page); }
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await settle(page);
    const raised = await page.evaluate(() => view3.objects.find((o) => o.id === 'L1').points[1]);
    assert.ok(raised.z > 127, `raised to ${raised.z}`);
    assert.ok(Math.abs(raised.x - moved.x) < 1e-6 && Math.abs(raised.y - moved.y) < 1e-6, 'same place in plan');
    assert.equal((await info(page)).selected[0], 'L1', 'still selected');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the lines-only drawer draws when WebGL2 is turned off, missing, or lost, and shaded comes back with the card', { skip }, async () => {
  // Turned off by choice.
  let d = await demo({ query: '?wire=1' });
  try {
    const st = await info(d.page);
    assert.equal(st.kind, 'wire');
    assert.equal(st.note, 'Lines only, as chosen.');
    const c = await coverage(d.page);
    assert.ok(c.lit > c.total * 0.03, `lines drawn: ${c.lit} of ${c.total}`);
    await d.page.mouse.click(d.box.x + 30, d.box.y + 30);
    assert.deepEqual(d.errors, []);
    await shot(d.page, 'view3-wire.png');
  } finally { await d.close(); }
  // Missing: the browser gives no WebGL2.
  d = await demo({ init: () => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, o) { return t === 'webgl2' ? null : g.call(this, t, o); }; } });
  try {
    const st = await info(d.page);
    assert.equal(st.kind, 'wire');
    assert.match(st.note, /^Lines only\. This browser cannot draw shaded 3D here\.$/);
    assert.ok((await coverage(d.page)).lit > 10000);
    assert.deepEqual(d.errors, []);
  } finally { await d.close(); }
  // Lost while drawing: a canvas laid over it draws lines and lets the mouse through; restored, shaded again.
  d = await demo();
  try {
    assert.ok(await d.page.evaluate(() => view3.view.simulateLoss()));
    await d.page.waitForFunction(() => view3.view.kind === 'wire');
    await settle(d.page);
    assert.match((await info(d.page)).note, /graphics card stopped/);
    const covered = await d.page.evaluate(() => { const c = document.querySelector('#view + canvas'); return c && getComputedStyle(c).pointerEvents === 'none' ? c.getBoundingClientRect().width : 0; });
    assert.ok(covered > 100, 'the cover is in place');
    assert.ok((await coverage(d.page)).lit > 10000, 'the lines are drawn');
    const yaw0 = (await info(d.page)).yaw;
    await d.page.mouse.move(d.box.x + 40, d.box.y + 40);
    await d.page.mouse.down();
    for (let i = 1; i <= 5; i++) { await d.page.mouse.move(d.box.x + 40 + i * 15, d.box.y + 40); await settle(d.page); }
    await d.page.mouse.up();
    assert.notEqual((await info(d.page)).yaw, yaw0, 'the mouse still reaches the drawing');
    assert.ok(await d.page.evaluate(() => view3.view.simulateRestore()));
    await d.page.waitForFunction(() => view3.view.kind === 'gl');
    await settle(d.page);
    assert.equal(await d.page.evaluate(() => document.querySelectorAll('.stage canvas').length), 2, 'the cover is gone');
    assert.ok((await coverage(d.page)).lit > 50000, 'shaded again');
    assert.deepEqual(d.errors, []);
  } finally { await d.close(); }
});

test('orbiting the 5,000 point surface: the frame time, measured', { skip }, async () => {
  const { page, box, close } = await demo({ width: 1440, height: 900 });
  try {
    await page.evaluate(() => { view3.camera.setVScale(5); view3.meter.reset(); });
    // Real mouse orbit, frame by frame, timed by the page's frame meter (the work in each frame: build and draw calls).
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down();
    for (let i = 1; i <= 60; i++) { await page.mouse.move(box.x + 30 + i * 4, box.y + 30 + Math.sin(i / 6) * 20); await settle(page); }
    await page.mouse.up();
    const m = await page.evaluate(() => view3.meter.summary());
    // Then 120 frames in a row, each waited out on the graphics card (all of the drawing's cost, not just the calls).
    const r = await page.evaluate(() => view3.orbitFrames(120, 1.5));
    const q = (list, f) => { const t = list.slice().sort((a, b) => a - b); return Math.round(t[Math.min(t.length - 1, Math.ceil(f * t.length) - 1)] * 10) / 10; };
    const renderer = await page.evaluate(() => view3.view.stats.renderer);
    const size = await page.evaluate(() => { const c = document.getElementById('view'); return `${c.width} by ${c.height}`; });
    console.log(`3D orbit on ${renderer}, ${size} px: mouse orbit work p50 ${m.work.p50} p90 ${m.work.p90} ms over ${m.work.n} frames; `
      + `drawn and finished on the card p50 ${q(r.work, 0.5)} p90 ${q(r.work, 0.9)} ms; frames every p50 ${q(r.gaps, 0.5)} p90 ${q(r.gaps, 0.9)} ms (budget 16 ms)`);
    assert.ok(m.work.n >= 30, 'frames were measured');
    assert.ok(m.work.p90 < 16, `the page's own work per orbit frame p90 ${m.work.p90} ms`);
    assert.ok(q(r.work, 0.5) < 100, 'the whole frame, software drawing included, stays usable');
  } finally { await close(); }
});
