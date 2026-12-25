// Drawing with the mouse and the keyboard in a real browser, as she works: object snap marks an end and a click takes it
// exactly; TRIM, EXTEND (Shift) and FILLET by clicks; the shortcut menu while a command asks and after it; Ctrl+C and
// Ctrl+V; the keys F3 to F12, Ctrl+A, Ctrl+S, Ctrl+O, Delete and Esc; the Layer Properties Manager and drawing on a new
// layer; words edited by a double click; and ZOOM's real time with the hand.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openPage, playwright, settle, history, state, canvasBox, until, shot } from './helpers.mjs';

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

const LEFT = -260, UP = 120;   // a clear patch of the drawing, feet from the roundabout's center
/** A project with these objects (their points in feet from the patch's corner), opened and zoomed to the patch. */
async function patch(objects = [], opts = {}) {
  const project = await server.newProject();
  const c = project.options[0].round.center, o = { x: Math.round(c.x) + LEFT, y: Math.round(c.y) + UP };
  const put = (p) => ({ ...p, x: o.x + p.x, y: o.y + p.y });
  const placed = objects.map((q) => ({ ...q, ...(q.points ? { points: q.points.map(put) } : {}), ...(q.at ? { at: put(q.at) } : {}), ...(q.center ? { center: put(q.center) } : {}) }));
  if (placed.length) {
    const r = await server.tool('add_objects', { project: project.id, objects: placed, reason: 'Objects for the test' });
    assert.ok(!r.result.isError, JSON.stringify(r).slice(0, 400));
  }
  const p = await openPage(server, project, { browser, ...opts });
  const { page } = p;
  const box = await canvasBox(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const type = async (words) => { await page.keyboard.type(words); await page.keyboard.press('Enter'); await settle(page); };
  await type(`ZOOM W ${o.x - 10},${o.y - 10} #${o.x + 130},${o.y + 90}`);
  /** The page px of a place on the patch. */
  const at = async (x, y) => { const s = await page.evaluate(([a, b]) => ({ x: window.fpPage.camera.sx(a), y: window.fpPage.camera.sy(b) }), [o.x + x, o.y + y]); return { x: box.x + s.x, y: box.y + s.y }; };
  const click = async (x, y, { dx = 0, dy = 0, ...how } = {}) => { const s = await at(x, y); await page.mouse.move(s.x + dx - 3, s.y + dy); await page.mouse.move(s.x + dx, s.y + dy); await page.mouse.click(s.x + dx, s.y + dy, how); await settle(page); };
  const objectsNow = async () => (await state(page)).project.objects;
  const local = (p2) => [Math.round((p2.x - o.x) * 1000) / 1000, Math.round((p2.y - o.y) * 1000) / 1000];
  const prompt = async () => (await page.locator('.cl-prompt').textContent());
  const onServer = async () => (await server.api('GET', `/api/projects/${project.id}`)).project;
  return { ...p, project, o, type, at, click, objectsNow, local, prompt, onServer };
}
const L = (x1, y1, x2, y2) => ({ kind: 'line', points: [{ x: x1, y: y1 }, { x: x2, y: y2 }] });

test('object snap: near an end the marker shows and names it, and a click takes the end exactly', { skip }, async () => {
  const { page, close, errors, type, click, at, objectsNow, local, prompt } = await patch([L(10, 10, 60, 10)]);
  try {
    await type('LINE');
    const s = await at(60, 10);
    await page.mouse.move(s.x + 5, s.y - 4);
    await settle(page);
    const cur = await page.evaluate(() => { const c = window.fpPage.cursor(); return c && { snap: c.snap && c.snap.kind, name: c.name }; });
    assert.deepEqual(cur, { snap: 'end', name: 'Endpoint' });
    await shot(page, 'snap-end.png');
    await click(60, 10, { dx: 5, dy: -4 });
    await type('@0,30');
    await type('');
    const made = (await objectsNow()).at(-1);
    assert.deepEqual(made.points.map(local), [[60, 10], [60, 40]]);
    // MID typed for one pick only.
    await type('LINE');
    await type('MID');
    await click(35, 10, { dx: 20, dy: 3 });
    assert.match(await prompt(), /^LINE Specify next point/);
    await type('@0,5');
    await type('');
    assert.deepEqual((await objectsNow()).at(-1).points.map(local), [[35, 10], [35, 15]]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('TRIM cuts the piece clicked, Shift extends, FILLET rounds a corner, each by clicks; one U each', { skip }, async () => {
  const { page, close, errors, type, click, objectsNow, local } = await patch([L(0, 20, 100, 20), L(40, 0, 40, 60), L(80, 40, 80, 60)]);
  try {
    await type('TRIM');
    await click(70, 20);                 // right of the crossing with the line at 40
    let list = await objectsNow();
    assert.deepEqual(list.map((x) => x.points.map(local)), [[[0, 20], [40, 20]], [[40, 0], [40, 60]], [[80, 40], [80, 60]]]);
    await type('');
    await page.keyboard.press('Control+z');
    await until(page, async () => (await objectsNow())[0].points.map(local)[1][0] === 100, 'one U puts the piece back');
    // Shift while trimming extends: the short line at 80 down to the long one.
    await type('TRIM');
    await page.keyboard.down('Shift');
    await click(80, 43);
    await page.keyboard.up('Shift');
    await type('');
    list = await objectsNow();
    assert.deepEqual(list[2].points.map(local).sort((a, b) => a[1] - b[1]), [[80, 20], [80, 60]]);
    // FILLET with a radius, two clicks: an arc, and both lines cut back to it.
    await type('FILLET R 10');
    await click(20, 20);
    await click(40, 50);
    list = await objectsNow();
    const arc = list.find((x) => x.kind === 'arc');
    assert.equal(arc.radius, 10);
    assert.deepEqual(local(arc.center), [30, 30]);
    await shot(page, 'fillet.png');
    await page.keyboard.press('Control+z');
    await until(page, async () => !(await objectsNow()).some((x) => x.kind === 'arc'), 'one U takes the arc away and gives the corner back');
    assert.deepEqual((await objectsNow())[0].points.map(local), [[0, 20], [100, 20]]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the shortcut menu: Enter, Cancel, the options and Snap Overrides while a command asks; Repeat and what the selection can do after it', { skip }, async () => {
  const { page, close, errors, type, click, objectsNow, prompt } = await patch([L(10, 10, 60, 10)]);
  const items = () => page.evaluate(() => [...document.querySelectorAll('.menu.ctx > .menu-row > .menu-item .menu-label')].map((e) => e.textContent));
  try {
    await type('PLINE');
    for (const [x, y] of [[10, 30], [40, 30], [40, 60]]) await click(x, y);
    await click(20, 55, { button: 'right' });
    assert.deepEqual(await items(), ['Enter', 'Cancel', 'Recent Input', 'Arc', 'Close', 'Length', 'Undo', 'Snap Overrides'].filter((x) => x !== 'Recent Input' || true));
    await page.locator('.menu.ctx .menu-item', { hasText: /^Close$/ }).click();
    await settle(page);
    const made = (await objectsNow()).at(-1);
    assert.deepEqual([made.kind, made.points.length, made.closed], ['line', 3, true]);
    assert.equal(await prompt(), '');
    // Nothing running: Repeat first; with an object selected, what can be done to it.
    await click(100, 75, { button: 'right' });
    assert.equal((await items())[0], 'Repeat PLINE');
    await page.keyboard.press('Escape');
    await click(30, 10);
    await click(100, 75, { button: 'right' });
    const has = await items();
    for (const w of ['Erase', 'Move', 'Copy Selection', 'Scale', 'Rotate', 'Deselect All']) assert.ok(has.includes(w), `${w} in ${has.join(', ')}`);
    await shot(page, 'menu-object.png');
    await page.locator('.menu.ctx .menu-item', { hasText: /^Erase$/ }).click();
    await until(page, async () => (await objectsNow()).length === 1, 'erased');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Ctrl+C and Ctrl+V copy an object to where she clicks; Delete erases; Ctrl+Z and Ctrl+Y go back and forth', { skip }, async () => {
  const { page, close, errors, click, objectsNow, local, prompt, onServer } = await patch([L(10, 10, 60, 30)]);
  try {
    await click(35, 20);
    assert.deepEqual((await state(page)).selection, ['obj:L1']);
    await page.keyboard.press('Control+c');
    await settle(page);
    assert.ok((await history(page, 3)).includes('1 found'));
    await page.keyboard.press('Control+v');
    await settle(page);
    assert.equal(await prompt(), 'PASTECLIP Specify insertion point:');
    await click(20, 50);
    let list = await objectsNow();
    assert.equal(list.length, 2);
    const [a, b] = list[1].points.map(local);
    assert.deepEqual([Math.round(b[0] - a[0]), Math.round(b[1] - a[1])], [50, 20], 'the same line');
    assert.ok(Math.hypot(a[0] - 20, a[1] - 50) < 0.5, `held by its lower left corner: ${a}`);
    await page.keyboard.press('Escape');
    await click(45, 60);
    await page.keyboard.press('Delete');
    await until(page, async () => (await objectsNow()).length === 1, 'Delete erases it');
    await page.keyboard.press('Control+z');
    await until(page, async () => (await objectsNow()).length === 2, 'Ctrl+Z');
    await page.keyboard.press('Control+y');
    await until(page, async () => (await objectsNow()).length === 1, 'Ctrl+Y');
    await until(page, async () => (await onServer()).objects.length === 1, 'and so on the server');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('keys: F3, F7, F8, F9, F10 and F12 switch what the status bar shows; Ctrl+S, Ctrl+O, Ctrl+A and Ctrl+1 work and never open the browser\'s own', { skip }, async () => {
  const { page, close, errors, type } = await patch([L(10, 10, 60, 30)]);
  const on = () => page.evaluate(() => ({ ...window.fpPage.state().toggles }));
  try {
    const t0 = await on();
    for (const [k, id] of [['F3', 'osnap'], ['F7', 'grid'], ['F9', 'snap'], ['F12', 'dyn']]) {
      await page.keyboard.press(k);
      assert.equal((await on())[id], !t0[id], `${k} switches ${id}`);
      await page.keyboard.press(k);
      assert.equal((await on())[id], t0[id], `${k} again puts it back`);
    }
    // Ortho and Polar are never on together.
    await page.keyboard.press('F8');
    let t = await on();
    assert.deepEqual([t.ortho, t.polar], [true, false]);
    await page.keyboard.press('F10');
    t = await on();
    assert.deepEqual([t.ortho, t.polar], [false, true]);
    await page.keyboard.press('Control+s');
    await settle(page);
    assert.match((await history(page, 1))[0], /saved/i);
    await page.keyboard.press('Control+a');
    await settle(page);
    assert.ok((await state(page)).selection.length >= 2, 'everything is selected');
    await page.keyboard.press('Escape');
    assert.deepEqual((await state(page)).selection, []);
    const shown = () => page.locator('#properties').isVisible();
    const was = await shown();
    await page.keyboard.press('Control+1');
    assert.equal(await shown(), !was);
    await page.keyboard.press('Control+1');
    assert.equal(await shown(), was);
    await page.keyboard.press('Control+o');
    await page.locator('dialog[open]').waitFor({ timeout: 3000 });
    await page.keyboard.press('Escape');
    await settle(page);
    assert.equal(await page.locator('dialog[open]').count(), 0, 'Esc closes the list');
    // The keyboard goes to the command line again, with no click.
    await type('LINE');
    assert.match(await page.locator('.cl-prompt').textContent(), /^LINE Specify first point/);
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the Layer Properties Manager: a new layer named and made current, a line drawn on it, the layer turned off and on', { skip }, async () => {
  const { page, close, errors, type, click, objectsNow, onServer } = await patch();
  try {
    await type('LAYER');
    const lm = page.locator('.layers-pal');
    await lm.waitFor({ timeout: 3000 });
    await shot(page, 'layers.png');
    await lm.getByRole('button', { name: 'New Layer' }).click();
    await page.keyboard.type('Utilities');
    await page.keyboard.press('Enter');
    await until(page, async () => ((await onServer()).layers || []).some((l) => l.name === 'Utilities'), 'the layer is saved');
    await lm.getByRole('button', { name: 'Set Current' }).click();
    await settle(page);
    assert.equal(await page.evaluate(() => window.fpPage.currentLayer()), 'Utilities');
    await lm.getByRole('button', { name: 'Close' }).click();
    await type('LINE');
    await click(20, 40);
    await click(60, 45);
    await type('');
    assert.equal((await objectsNow()).at(-1).layer, 'Utilities');
    const shows = () => page.evaluate(() => window.fpPage.info().objects.list.filter((e) => e.kind === 'line').length);
    assert.equal(await shows(), 1);
    await type('LAYOFF');
    await click(40, 42.5);
    await type('');
    assert.equal(await page.evaluate(() => window.fpPage.layersOff().includes('Utilities')), true);
    await type('LAYON');
    assert.equal(await page.evaluate(() => window.fpPage.layersOff().includes('Utilities')), false);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('words: a double click opens the editor, and what is typed there is saved', { skip }, async () => {
  const { page, close, errors, click, at, objectsNow } = await patch([{ kind: 'text', at: { x: 30, y: 40 }, text: 'EXISTING CURB', height: 6 }]);
  try {
    const s = await at(40, 43);
    await page.mouse.move(s.x, s.y);
    await page.mouse.dblclick(s.x, s.y);
    await page.locator('dialog[open] textarea').waitFor({ timeout: 3000 });
    await page.keyboard.press('Control+a');
    await page.keyboard.type('NEW CURB');
    await page.keyboard.press('Control+Enter');
    await until(page, async () => (await objectsNow())[0].text === 'NEW CURB', 'the words are changed');
    await click(100, 70);
    assert.equal(await page.locator('dialog[open]').count(), 0);
    // On its insertion point the second click falls on the grip the first one brought: the editor opens all the same.
    const g = await at(30, 40);
    await page.mouse.dblclick(g.x, g.y);
    await page.locator('dialog[open] textarea').waitFor({ timeout: 3000 });
    await page.keyboard.press('Escape');
    assert.match(await page.locator('.cl-prompt').innerText(), /^\s*$/, 'no grip is left in her hand');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('ZOOM with Enter: a drag up brings the drawing nearer and a drag down takes it away; Esc ends it', { skip }, async () => {
  const { page, close, errors, type, prompt } = await patch([L(10, 10, 60, 30)]);
  try {
    const box = await canvasBox(page);
    const k = () => page.evaluate(() => window.fpPage.camera.k);
    const k0 = await k();
    await type('ZOOM');
    await type('');
    assert.match(await prompt(), /Press ESC or ENTER to exit, or right-click to display shortcut menu/);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 80, { steps: 5 });
    await page.mouse.up();
    const k1 = await k();
    assert.ok(k1 > k0 * 1.1, `nearer: ${k0} to ${k1}`);
    await page.mouse.move(x, y - 80);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
    assert.ok(Math.abs((await k()) - k0) < k0 * 0.02, 'back the same way');
    await page.keyboard.press('Escape');
    assert.equal(await prompt(), '');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
