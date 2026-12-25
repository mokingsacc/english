// Objects in the plan view in a real browser against the real routes (docs/design.md Phase 2): PLINE and LINE drawn by
// clicks, a grid surface, a point's grip dragged and its elevation typed in the box (the label changes), undo, a change Claude
// makes through the connector arriving and showing, Claude's change to the object she is dragging not pulling the point
// from under her hand (his raise of it kept on release, his move of it stopping her drag with nothing sent), a project Claude makes offered and opened, a narrow window folding the ribbon's right-hand
// panels into one button each (so the Draw panel fits), and the frame budget while dragging a point of a
// 5,000 point surface (with the time a whole re-triangulation would take, which is why the drag draws a cheap preview).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openPage, playwright, settle, gripAt, history, state, canvasBox, until } from './helpers.mjs';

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

const serverProject = async (id) => (await server.api('GET', `/api/projects/${id}`)).project;
const objectsOf = (p) => (p && p.objects) || [];

/** A fresh project with objects added through the connector, as Claude adds them; the page opened on it. */
async function withObjects(objects, opts = {}) {
  const project = await server.newProject();
  const c = project.options[0].round.center;
  if (objects) {
    const r = await server.tool('add_objects', { project: project.id, objects: objects(c), reason: 'Objects for the test' });
    assert.ok(!r.result.isError, JSON.stringify(r).slice(0, 400));
  }
  const p = await openPage(server, project, { browser, ...opts });
  return { ...p, project, c };
}

/** The page px of a world point. */
async function screenOf(page, x, y) {
  const box = await canvasBox(page);
  const s = await page.evaluate(([a, b]) => ({ x: window.fpPage.camera.sx(a), y: window.fpPage.camera.sy(b) }), [x, y]);
  return { x: box.x + s.x, y: box.y + s.y };
}

/** True when a point's label on the drawing has this line: its number, its elevation or its description. */
const labeled = async (page, words) => (await page.evaluate(() => window.fpPage.labels())).points.some((l) => l.lines.includes(words));

test('PLINE: three clicks and Enter draw one polyline, saved as one change; the grid surface comes from SURFACE', { skip }, async () => {
  const { page, errors, close, project, c } = await withObjects(null);
  try {
    await page.mouse.move(700, 420);
    await page.keyboard.type('PLINE');
    await page.keyboard.press('Enter');
    assert.match(await page.locator('.cl-prompt').textContent(), /^PLINE Specify start point:$/);
    // Three places on the drawing, clear of the roundabout's snap points.
    const box = await canvasBox(page);
    const at = [[0.2, 0.2], [0.3, 0.12], [0.4, 0.2]].map(([u, v]) => ({ x: box.x + box.width * u, y: box.y + box.height * v }));
    const pts = [];
    for (const s of at) {
      await page.mouse.move(s.x, s.y);
      await page.mouse.click(s.x, s.y);
      await settle(page);
      pts.push(await page.evaluate(([x, y]) => { const w = window.fpPage.camera.toWorld(x, y); return [w.x, w.y]; }, [s.x - box.x, s.y - box.y]));
    }
    assert.match(await page.locator('.cl-prompt').textContent(), /\[Arc\/Close\/Length\/Undo\]:$/);
    const sketch = await page.evaluate(() => window.fpPage.state().objectDraft === null && window.fpPage.info().objects.list.length);
    assert.equal(sketch, 0, 'nothing is added until the polyline ends');
    await page.keyboard.press('Enter');
    await until(page, async (p) => objectsOf((await state(p)).project).length === 1, 'the line is on the page');
    const line = objectsOf((await state(page)).project)[0];
    assert.equal(line.kind, 'line');
    assert.equal(line.points.length, 3);
    assert.equal(line.closed, false);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(line.points[i].x - pts[i][0]) < 0.6 && Math.abs(line.points[i].y - pts[i][1]) < 0.6, `point ${i + 1} is where she clicked`);
    }
    await until(page, async () => objectsOf(await serverProject(project.id)).length === 1, 'the server has the line');
    assert.ok((await history(page)).some((l) => /^Added Polyline 1/.test(l)), 'the history names the new polyline');

    // SURFACE, Grid: the middle of the view, 100 ft across, 10 ft apart, at elevation 50, contours every 1 ft.
    await page.keyboard.type('SURFACE G');
    await page.keyboard.press('Enter');
    for (const answer of ['', '100', '10', '50', '']) {
      if (answer) await page.keyboard.type(answer);
      await page.keyboard.press('Enter');
    }
    await until(page, async (p) => objectsOf((await state(p)).project).length === 2, 'the surface is on the page');
    const surf = objectsOf((await state(page)).project)[1];
    assert.equal(surf.kind, 'surface');
    assert.equal(surf.points.length, 121);
    assert.ok(surf.points.every((q) => q.z === 50));
    const drawn = await page.evaluate(() => { const e = window.fpPage.info().objects.list.find((x) => x.kind === 'surface'); return e.shape.mesh.tris.length / 3; });
    assert.equal(drawn, 200, 'the grid is drawn as 200 triangles');
    await until(page, async () => objectsOf(await serverProject(project.id)).length === 2, 'the server has the surface');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('LINE: Esc after four clicks keeps the three lines through them, and one U takes them back', { skip }, async () => {
  const { page, errors, close, project, c } = await withObjects(null);
  try {
    await page.mouse.move(700, 420);
    await page.keyboard.type('LINE');
    await page.keyboard.press('Enter');
    for (const [dx, dy] of [[-150, 100], [-140, 120], [-120, 140], [-100, 150]]) {
      const q = await screenOf(page, c.x + dx, c.y + dy);
      await page.mouse.move(q.x, q.y);
      await page.mouse.click(q.x, q.y);
      await settle(page);
    }
    await page.keyboard.press('Escape');
    await until(page, async () => objectsOf(await serverProject(project.id)).length === 3, 'the server has the lines');
    const lines = objectsOf(await serverProject(project.id));
    assert.ok(lines.every((l) => l.kind === 'line' && l.points.length === 2 && !l.closed));
    assert.deepEqual(lines[1].points[0], lines[0].points[1], 'each starts where the one before ends');
    assert.deepEqual(await history(page, 2), ['Drew 3 lines', '*Cancel*']);
    assert.equal(await page.locator('.cl-prompt').textContent(), '', 'the command has ended');
    await page.keyboard.press('Control+z');
    await until(page, async () => objectsOf(await serverProject(project.id)).length === 0, 'one U takes back all three');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a point\'s grip: click it and type @0,0,3.25: the point stays and its elevation rises, the label changes, and U takes it back', { skip }, async () => {
  const { page, errors, close, project, c } = await withObjects((c) => [{ kind: 'point', name: 'Spot', at: { x: c.x + 150, y: c.y - 150, z: 104.25 } }]);
  try {
    assert.ok(await labeled(page, '104.25'), 'the elevation is written beside the point');
    const s = await screenOf(page, c.x + 150, c.y - 150);
    await page.mouse.move(s.x, s.y);
    await page.mouse.click(s.x, s.y);
    await settle(page);
    assert.deepEqual((await state(page)).selection, ['obj:P1']);
    const g = await gripAt(page, 'obj:P1:at');
    assert.ok(g, 'the point shows its grip');
    await page.mouse.move(g.x, g.y);
    await page.mouse.click(g.x, g.y);   // taken: click, move, click, or type
    await settle(page);
    assert.match(await page.locator('.cl-prompt').textContent(), /Specify stretch point or \[Base point\/Copy\/Undo\/eXit\]:$/);
    assert.ok((await history(page)).includes('** STRETCH **'));
    await page.keyboard.type('@0,0,3.25');
    await page.keyboard.press('Enter');
    await until(page, async (p) => objectsOf((await state(p)).project)[0].at.z === 107.5, 'the elevation is 107.5 on the page');
    const at = objectsOf((await state(page)).project)[0].at;
    assert.equal(at.x, c.x + 150, 'the place did not move');
    await settle(page);
    assert.ok(await labeled(page, '107.5'), 'the label says 107.5');
    await until(page, async () => objectsOf(await serverProject(project.id))[0].at.z === 107.5, 'the server has 107.5');

    await page.keyboard.press('Control+z');
    await until(page, async (p) => objectsOf((await state(p)).project)[0].at.z === 104.25, 'U puts the elevation back');
    await settle(page);
    assert.ok(await labeled(page, '104.25'), 'the label is back to 104.25');

    // Pressed and dragged, the box beside the cursor has the point's three numbers.
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    await page.mouse.move(g.x + 30, g.y + 10, { steps: 3 });
    await settle(page);
    assert.deepEqual(await page.locator('.dyn .dyn-label').allTextContents(), ['Easting', 'Northing', 'Elevation']);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await settle(page);
    assert.ok(!(await page.locator('.dyn').isVisible()), 'Esc puts it back');
    assert.equal(objectsOf(await serverProject(project.id))[0].at.x, c.x + 150);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Claude\'s change arrives and shows; a change to the object she is dragging does not move the point under her hand', { skip }, async () => {
  const grid = (c) => {
    const points = [];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) points.push({ x: c.x - 200 + i * 50, y: c.y + 150 + j * 50, z: 100 + i + j });
    return [{ kind: 'point', name: 'Spot', at: { x: c.x + 150, y: c.y - 150, z: 104.25 } }, { kind: 'surface', name: 'Ground', points, interval: 1 }];
  };
  const { page, errors, close, project, c } = await withObjects(grid);
  try {
    // Claude raises the spot: the page shows it within the poll, with his reason in the history.
    await page.mouse.move(600, 400);
    const r = await server.tool('change_objects', { project: project.id, changes: [{ object: 'P1', path: 'at.z', value: 110 }], reason: 'Raised the spot' });
    assert.ok(!r.result.isError, JSON.stringify(r).slice(0, 300));
    await until(page, async (p) => objectsOf((await state(p)).project)[0].at.z === 110, 'the page has Claude\'s elevation', 6000);
    await settle(page);
    assert.ok(await labeled(page, '110'), 'the label says 110');
    assert.ok((await history(page)).some((l) => /^Claude: Raised the spot/.test(l)));

    // She takes point 13 (the middle) of the surface and holds it; Claude changes point 1 meanwhile.
    const mid = { x: c.x - 100, y: c.y + 250 };
    const inside = await screenOf(page, c.x - 175, c.y + 175);
    await page.keyboard.press('Escape');
    await page.mouse.click(inside.x, inside.y);   // a click inside a surface selects it
    await settle(page);
    assert.deepEqual((await state(page)).selection, ['obj:S1']);
    const g = await gripAt(page, 'obj:S1:points.12');
    assert.ok(g, 'the middle point has a grip');
    assert.ok(Math.abs(g.x - (await screenOf(page, mid.x, mid.y)).x) < 1);
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(g.x + i * 2, g.y + i); await settle(page); }
    const before = await page.evaluate(() => window.fpPage.state().objectDraft.at);
    const r2 = await server.tool('change_objects', { project: project.id, changes: [{ object: 'S1', path: 'points.0.z', value: 90 }], reason: 'Lowered the corner' });
    assert.ok(!r2.result.isError);
    await until(page, async (p) => objectsOf((await state(p)).project)[1].points[0].z === 90, 'Claude\'s change arrived during the drag', 6000);
    await settle(page);
    const during = await page.evaluate(() => window.fpPage.state().objectDraft);
    assert.ok(during, 'the drag goes on');
    assert.deepEqual(during.at, before, 'the point stays under her hand');
    await page.mouse.move(g.x + 24, g.y + 12);
    await settle(page);
    await page.mouse.up();
    await until(page, async () => {
      const s = objectsOf(await serverProject(project.id))[1];
      return s.points[0].z === 90 && s.points[12].x !== mid.x;
    }, 'the server has both changes', 6000);
    const s = objectsOf(await serverProject(project.id))[1];
    assert.equal(s.points[12].z, 104, 'her drag kept the elevation');
    assert.ok((await history(page)).some((l) => /^\*\* STRETCH \*\* /.test(l)));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Claude changing the point she holds: his raise is kept on release, and his move of it stops her drag with nothing sent', { skip }, async () => {
  const grid = (c) => {
    const points = [];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) points.push({ x: c.x - 200 + i * 50, y: c.y + 150 + j * 50, z: 100 + i + j });
    return [{ kind: 'surface', name: 'Ground', points, interval: 1 }];
  };
  /** She selects Ground, holds point 13 and moves it a little; Claude changes the surface; she moves on and lets go. */
  async function holdWhile(claude) {
    const { page, errors, close, project, c } = await withObjects(grid);
    try {
      const inside = await screenOf(page, c.x - 175, c.y + 175);
      await page.mouse.click(inside.x, inside.y);
      await settle(page);
      const g = await gripAt(page, 'obj:S1:points.12');
      await page.mouse.move(g.x, g.y);
      await page.mouse.down();
      for (let i = 1; i <= 6; i++) { await page.mouse.move(g.x + i * 2, g.y + i); await settle(page); }
      const seq = (await serverProject(project.id)).seq;
      const r = await claude(project);
      assert.ok(!r.result.isError, JSON.stringify(r).slice(0, 300));
      await until(page, async (p) => (await state(p)).project.seq > seq, 'Claude\'s change arrived during the drag', 8000);
      await settle(page);
      await page.mouse.move(g.x + 24, g.y + 12);
      await settle(page);
      await page.mouse.up();
      await new Promise((res) => setTimeout(res, 1200));
      await until(page, async (p) => (await state(p)).net.text === 'All changes saved.', 'saved', 6000);
      return { server: objectsOf(await serverProject(project.id))[0], lines: await history(page, 3), errors };
    } finally { await close(); }
  }

  // He raises the ground 2 ft: her point goes where her hand put it at his elevation (106), so the ground has no dip.
  let r = await holdWhile((p) => server.tool('move_objects', { project: p.id, objects: ['S1'], dz: 2, reason: 'Raise the ground 2 ft' }));
  assert.equal(r.server.points[12].z, 106);
  assert.equal(r.server.points[11].z, 105, 'the rest stays raised');
  assert.ok(r.lines.includes('Point 13 of Ground was given an elevation of 106 ft by another change while you held it. Your move keeps that elevation.'), r.lines.join(' | '));
  assert.match(r.lines[r.lines.length - 1], /^\*\* STRETCH \*\* Moved point 13 of Ground by [\d.]+ ft$/, 'her step changes no elevation');
  assert.deepEqual(r.errors, []);

  // He moves the ground 100 ft east: her drag stops, nothing of hers is sent, and his move stands for every point.
  r = await holdWhile((p) => server.tool('move_objects', { project: p.id, objects: ['S1'], dx: 100, reason: 'Move east' }));
  assert.equal(r.server.points[12].x - r.server.points[11].x, 50, 'point 13 is still 50 ft east of point 12');
  assert.equal(r.server.points[12].y, r.server.points[11].y, 'and level with it in plan');
  assert.equal(r.server.points[12].z, 104);
  assert.equal(r.lines[r.lines.length - 1], 'Point 13 of Ground was moved by another change while you held it, so your move was not made. Take its grip again to move it from where it is now.');
  assert.deepEqual(r.errors, []);
});

test('typing a default name such as "Point 1" at an object prompt: the space goes on with the name, so no elevation is set to 1', { skip }, async () => {
  const two = (c) => [{ kind: 'point', at: { x: c.x + 100, y: c.y + 100, z: 104.25 } },
    { kind: 'surface', points: [{ x: c.x + 200, y: c.y, z: 100 }, { x: c.x + 300, y: c.y, z: 101 }, { x: c.x + 250, y: c.y + 80, z: 102 }] }];
  const { page, errors, close, project } = await withObjects(two);
  try {
    await page.mouse.move(600, 400);
    await page.keyboard.type('EDITELEVATIONS');
    await page.keyboard.press('Enter');
    await settle(page);
    await page.keyboard.type('Point 1');
    assert.equal(await page.locator('.cl-input').inputValue(), 'Point 1', 'the space stayed in the name');
    await page.keyboard.press('Enter');
    await settle(page);
    assert.equal(await page.locator('.cl-prompt').textContent(), 'EDITELEVATIONS Select objects:', 'more may be picked, until Enter');
    await page.keyboard.press('Enter');
    await settle(page);
    assert.equal(await page.locator('.cl-prompt').textContent(), 'EDITELEVATIONS Specify elevation of Point 1 or [None/Raise] <104.25>:');
    // A number and a space still answer at once, as Enter does.
    await page.keyboard.type('120 ');
    await until(page, async (p) => objectsOf((await state(p)).project)[0].at.z === 120, 'the elevation is 120');
    await until(page, async () => objectsOf(await serverProject(project.id))[0].at.z === 120, 'the server has 120');
    assert.ok((await history(page, 5)).includes('Select objects: Point 1'), (await history(page, 5)).join(' | '));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('many objects at once: a Properties edit of 61 and a MOVE of 59 with the roundabout are each one U, both ways', { skip }, async () => {
  const points = (n) => (c) => Array.from({ length: n }, (_, i) => ({ kind: 'point', at: { x: c.x + 300 + (i % 10) * 10, y: c.y + Math.floor(i / 10) * 10, z: 100 } }));
  async function opened(n) {
    const project = await server.newProject();
    const c = project.options[0].round.center;
    const all = points(n)(c);
    for (let i = 0; i < all.length; i += 50) {
      const r = await server.tool('add_objects', { project: project.id, objects: all.slice(i, i + 50), reason: 'Points for the test' });
      assert.ok(!r.result.isError, JSON.stringify(r).slice(0, 300));
    }
    return { ...(await openPage(server, project, { browser })), project, c };
  }
  const saved = (page) => until(page, async (p) => (await state(p)).net.text === 'All changes saved.', 'saved', 8000);

  // 61 points in a window, Properties, Point Elevation 120: every one at 120 on the server, and one U takes them all back.
  let t = await opened(61);
  try {
    const { page, project, c } = t;
    await page.keyboard.type('ZOOM E');
    await page.keyboard.press('Enter');
    await settle(page);
    const a = await screenOf(page, c.x + 290, c.y + 75), b = await screenOf(page, c.x + 400, c.y - 10);
    await page.mouse.click(a.x, a.y);
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
    await page.mouse.move(b.x, b.y);
    await page.mouse.click(b.x, b.y);
    await settle(page);
    assert.equal((await state(page)).selection.length, 61);
    await page.locator('.pr-val[data-key="o-information-point-elevation"]').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('120');
    await page.keyboard.press('Enter');
    await saved(page);
    assert.equal(objectsOf(await serverProject(project.id)).filter((o) => o.at.z === 120).length, 61);
    const lines = await history(page, 4);
    assert.ok(!lines.some((l) => /^Not saved/.test(l)), lines.join(' | '));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await until(page, async () => objectsOf(await serverProject(project.id)).every((o) => o.at.z === 100), 'one U puts all 61 back', 8000);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }

  // 59 points and Ctrl+A (the roundabout too), MOVE D 10,20: one U puts back the roundabout and every point, and Ctrl+Y
  // moves them again.
  t = await opened(59);
  try {
    const { page, project, c } = t;
    const seq0 = (await serverProject(project.id)).seq;
    await page.mouse.move(600, 400);
    await page.keyboard.press('Control+a');
    await settle(page);
    for (const w of ['MOVE', 'D', '10,20']) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await settle(page); }
    await saved(page);
    let p = await serverProject(project.id);
    assert.equal(p.seq - seq0, 1);
    assert.deepEqual([p.options[0].round.center.x - c.x, p.options[0].round.center.y - c.y].map((v) => Math.round(v * 1000) / 1000), [10, 20]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    const places = (q) => [q.options[0].round.center.x - c.x, q.options[0].round.center.y - c.y, q.objects[0].at.x - c.x, q.objects[58].at.x - c.x].map((v) => Math.round(v * 1000) / 1000);
    await until(page, async () => (await serverProject(project.id)).objects[0].at.x === c.x + 300, 'one U on the server', 8000);
    await saved(page);
    assert.deepEqual(places(await serverProject(project.id)), [0, 0, 300, 380], 'the roundabout and every point are back');
    await page.keyboard.press('Control+y');
    await until(page, async () => (await serverProject(project.id)).objects[0].at.x === c.x + 310, 'moved again', 8000);
    await saved(page);
    assert.deepEqual(places(await serverProject(project.id)), [10, 20, 310, 390]);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('a project Claude makes with new_project is offered at the top of the drawing and opens with one click', { skip }, async () => {
  const { page, errors, close } = await withObjects(null);
  try {
    const r = await server.tool('new_project', { name: 'Elm and 5th' });
    assert.ok(!r.result.isError, JSON.stringify(r).slice(0, 300));
    await page.evaluate(() => window.fpPage.checkNewer());
    await until(page, async (p) => p.locator('.offer').isVisible(), 'the offer shows');
    assert.equal(await page.locator('.offer-text').textContent(), 'A new project is ready: "Elm and 5th". Open it?');
    await page.locator('.offer .btn.go').click();
    await until(page, async (p) => (await state(p)).project.name === 'Elm and 5th', 'the new project is open');
    assert.ok(!(await page.locator('.offer').isVisible()), 'the offer goes');
    // Asked again, the same project is not offered twice.
    await page.evaluate(() => window.fpPage.checkNewer());
    await settle(page);
    assert.ok(!(await page.locator('.offer').isVisible()));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a narrow window: panels at the right fold into one button each, whose list runs the command', { skip }, async () => {
  const { page, errors, close } = await withObjects(null, { width: 768, height: 950 });
  try {
    const r = await page.evaluate(() => ({ w: innerWidth, scroll: document.documentElement.scrollWidth, panels: [...document.querySelectorAll('.rb-pane[data-tab="home"] .rb-panel')].map((s) => [s.dataset.panel, s.classList.contains('folded'), s.getBoundingClientRect().right]) }));
    assert.equal(r.scroll, r.w, 'no sideways scroll');
    assert.ok(r.panels.every(([, , right]) => right <= r.w), `every panel is on screen: ${JSON.stringify(r.panels)}`);
    assert.deepEqual(r.panels.filter(([, f]) => !f).map(([n]) => n), ['Palettes', 'Create Ground Data', 'Create Design'], 'the left panels stay open');
    // The folded Draw panel lists its buttons; one runs its command.
    await page.locator('.rb-fold[data-panel="Draw"]').click();
    const menu = page.locator('.menu.flyout');
    assert.ok(await menu.isVisible());
    await menu.locator('.menu-item', { hasText: /^Line$/ }).click();
    assert.equal(await page.locator('.cl-prompt').textContent(), 'LINE Specify first point:', 'the list ran LINE');
    await page.keyboard.press('Escape');
    // A button with variants (Circle) lists them in a sub list.
    await page.locator('.rb-fold[data-panel="Draw"]').click();
    await page.locator('.menu.flyout .menu-item.has-sub', { hasText: 'Circle' }).click();
    await page.locator('.menu.flyout .menu-sub:not([hidden]) .menu-item', { hasText: '2-Point' }).click();
    assert.equal(await page.locator('.cl-prompt').textContent(), 'CIRCLE Specify first end point of circle\'s diameter:', 'the list ran CIRCLE by two points');
    await page.keyboard.press('Escape');
    // A wide window opens every panel again.
    await page.setViewportSize({ width: 1920, height: 950 });
    await until(page, async (p) => (await p.locator('.rb-pane[data-tab="home"] .rb-panel.folded').count()) === 0, 'every panel open');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('dragging a point of a 5,000 point surface: frame work stays under 16 ms (a whole re-triangulation is timed too)', { skip }, async () => {
  const big = (c) => {
    const points = [];
    for (let j = 0; j < 50; j++) for (let i = 0; i < 100; i++) points.push({ x: c.x - 400 + i * 8, y: c.y - 200 + j * 8, z: Math.round((100 + 6 * Math.sin(i / 9) + 4 * Math.cos(j / 7) + i * 0.05) * 1000) / 1000 });
    return [{ kind: 'surface', name: 'Survey', points, interval: 0.5 }];
  };
  const { page, errors, close, c } = await withObjects(big);
  try {
    await page.evaluate(() => { window.fpPage.camera; });
    // Zoomed in so the grips round the middle all show.
    const mid = await screenOf(page, c.x, c.y);
    await page.mouse.move(mid.x, mid.y);
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -120); await settle(page); }
    // Over the roundabout a click takes the roundabout: the ground is chosen by its name.
    await page.locator('.tree-row, [role="treeitem"]', { hasText: 'Survey' }).last().click();
    await settle(page);
    assert.deepEqual((await state(page)).selection, ['obj:S1']);
    const key = await page.evaluate(() => {
      const f = window.fpPage.info(), cam = window.fpPage.camera;
      const near = f.grips.filter((g) => g.obj).sort((a, b) => Math.hypot(a.sx - cam.w / 2, a.sy - cam.h / 2) - Math.hypot(b.sx - cam.w / 2, b.sy - cam.h / 2));
      return near[0].key;
    });
    const g = await gripAt(page, key);
    await page.evaluate(() => window.fpPage.meter.reset());
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    for (let i = 0; i < 60; i++) {
      await page.mouse.move(g.x + Math.sin(i / 7) * 10, g.y - 3 - i * 0.4);
      await settle(page);
    }
    const s = await page.evaluate(() => window.fpPage.meter.summary());
    assert.ok(await page.evaluate(() => !!window.fpPage.state().objectDraft), 'the point is being dragged');
    await page.mouse.up();
    await until(page, async (p) => !(await p.evaluate(() => window.fpPage.state().objectDraft)), 'the drag ended');
    await settle(page);
    // The whole surface was worked out again once, on release: that is the time a drag frame would take without the preview.
    const full = await page.evaluate(() => window.fpPage.shapes.lastBuildMs);
    console.log(`5,000 point surface: drag frame work p50 ${s.work.p50} p90 ${s.work.p90} p99 ${s.work.p99} ms over ${s.work.n} frames; `
      + `a whole re-triangulation with contours takes ${Math.round(full * 10) / 10} ms`);
    assert.ok(s.work.n >= 30, 'frames were measured');
    assert.ok(s.work.p90 < 16, `frame work p90 ${s.work.p90} ms`);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
