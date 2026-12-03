// The Draw panel's commands and the Modify commands on objects, on a page stand-in (the runner, the ops applied as the
// page applies them, the selection): POINT, LINE (Close, Undo, Enter), SURFACE (Selection and Grid), LEVEL (one point,
// every point, one point of many, Raise), ERASE, MOVE and RENAME on objects; each prompt's words and the ops it sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunner } from '../../public/js/commands/runner.js';
import { COMMANDS, ribbonEntries } from '../../public/js/commands/index.js';
import { findCommand, nameMatch } from '../../public/js/commands/parser.js';
import { op, applyOps, changeParts, opBytes, CHANGE_BYTES } from '../../public/js/app/ops.js';
import { resolveObjectOp, applyObjectOp, invertObjectOp } from '../../public/js/app/object-ops.js';
import { sampleProject } from '../../public/js/app/sample.js';
import { objectsOf } from '../../public/js/engine/objects.js';
import { levelPoints, gridPoints, gridCount } from '../../public/js/commands/surface.js';
import { pointPaths, everyPointOps } from '../../public/js/commands/level.js';
import { TABS } from '../../public/js/ui/ribbon.js';

const X0 = 6638000, Y0 = 1987000;
const OPS_PER_CHANGE = 60;

/** A page stand-in: the project, the selection, every change sent (its ops), every line and prompt. */
function page(objects = [], selection = []) {
  const lines = [], prompts = [], sent = [];
  let project = { ...sampleProject(), id: null, seq: 0, ...(objects.length ? { objects } : {}) };
  let sel = selection.slice();
  const context = (base) => {
    const ctx = {
      ...base, op,
      project: () => project,
      option: () => project.options[0],
      round: () => project.options[0].round,
      selection: () => sel,
      select: (keys) => { sel = keys.slice(); },
      selectedLegs: () => sel.filter((k) => k.startsWith('leg:')).map((k) => project.options[0].round.legs.find((l) => l.id === k.slice(4))).filter(Boolean),
      objects: () => objectsOf(project),
      selectedObjects: () => sel.filter((k) => k.startsWith('obj:')).map((k) => objectsOf(project).find((o) => o.id === k.slice(4))).filter(Boolean),
      findObject: (t) => nameMatch(objectsOf(project), t),   // as the page finds them (app/main.js findObject)
      findLeg: (t) => { const l = project.options[0].round.legs.find((x) => x.id.toLowerCase() === String(t).toLowerCase()); return l ? l.id : null; },
      object: (spec) => base.object({ findObject: ctx.findObject, ...spec }),
      viewCentre: () => ({ x: X0 + 500, y: Y0 + 500 }),
      legWords: (l) => `the ${l.name} leg`,
      change(ops, summary) {
        try { project = applyOps(project, ops); } catch (e) { base.echo(e.message, 'error'); return { ok: false, error: e.message }; }
        sent.push(ops);
        base.echo(summary || 'changed', 'done');
        return { ok: true, summary };
      },
      // As the page cuts them (app/main.js changeAll): app/ops.js changeParts, at most 60 ops and one row's size each.
      changeAll(items, summary) {
        const parts = changeParts(project, items);
        let r = { ok: true, nothing: true };
        for (const ops of parts) { r = ctx.change(ops, parts.length === 1 ? summary : undefined); if (!r.ok) return r; }
        return r;
      },
    };
    return ctx;
  };
  const runner = createRunner({ commands: COMMANDS, io: { echo: (t, kind) => lines.push([kind, t]), prompt: (s) => { if (s) prompts.push(s); } }, context });
  return { runner, lines, prompts, sent, project: () => project, selection: () => sel };
}
/** The prompts asked, as the history shows them (a typed-ahead answer follows each). */
const asked = (h) => h.lines.filter(([k]) => k === 'prompt').map(([, t]) => t);
const wasAsked = (h, line) => asked(h).some((t) => t === line || t.startsWith(`${line} `));
const pt = (id, x, y, z = null, name) => ({ id, kind: 'point', name: name || `Point ${id.slice(1)}`, at: { x, y, z } });
const tick = () => new Promise((r) => setTimeout(r, 0));

test('the Draw panel on the Home tab has Point, Line, Surface, Level, 3D and Plan, and each command has its short name', () => {
  const draw = ribbonEntries().filter((e) => e.tab === 'home' && e.panel === 'Draw').map((e) => e.command);
  assert.deepEqual(draw, ['POINT', 'LINE', 'SURFACE', 'LEVEL', '3D', 'PLAN']);
  assert.ok(TABS.find((t) => t.id === 'home').panels.includes('Draw'));
  for (const [w, name] of [['PO', 'POINT'], ['L', 'LINE'], ['SURF', 'SURFACE'], ['LEV', 'LEVEL'], ['ELEV', 'LEVEL']]) assert.equal(findCommand(COMMANDS, w).name, name);
  // The object's contextual tab has Move, Erase, Level, Rename and Zoom to.
  const ctx = ribbonEntries().filter((e) => e.tab === 'ctx-obj').map((e) => e.command).sort();
  assert.deepEqual(ctx, ['ERASE', 'LEVEL', 'MOVE', 'RENAME', 'ZOOM']);
});

test('POINT: each point is one change; the level prompt offers the last level; "x,y,z" skips it; Enter ends', async () => {
  const h = page();
  await h.runner.run('POINT', [`${X0},${Y0}`, '104.5', `${X0 + 10},${Y0}`, '', `${X0 + 20},${Y0},99.25`, '']);
  assert.equal(h.sent.length, 3);
  assert.deepEqual(h.sent[0], [op.addObject({ kind: 'point', at: { x: X0, y: Y0, z: 104.5 } })]);
  assert.deepEqual(objectsOf(h.project()).map((o) => [o.id, o.name, o.at.z]), [['P1', 'Point 1', 104.5], ['P2', 'Point 2', 104.5], ['P3', 'Point 3', 99.25]]);
  assert.ok(wasAsked(h, 'Specify its level (ft) or [None] <104.50>:'));
  assert.ok(asked(h)[0].startsWith('Specify a point: '));
  const n = page();
  await n.runner.run('POINT', [`${X0},${Y0}`, 'N', '']);
  assert.equal(objectsOf(n.project())[0].at.z, null, 'None gives a point with no level');
  assert.ok(wasAsked(n, 'Specify its level (ft) or [None] <None>:'));
  // A level out of range is said, and the same prompt waits for another answer.
  const bad = page();
  const ran = bad.runner.run('POINT', [`${X0},${Y0}`, '25000']);
  await new Promise((r) => setImmediate(r));
  assert.ok(bad.lines.some(([k, t]) => k === 'error' && t === 'Enter a number from -1000 to 20000 ft.'));
  assert.equal(bad.runner.waiting().text, 'Specify its level (ft)');
  bad.runner.answer('103');
  await new Promise((r) => setImmediate(r));
  bad.runner.answer('');
  await ran;
  assert.equal(objectsOf(bad.project())[0].at.z, 103);
});

test('LINE: points in order, U takes back the last, C closes it; one change for the whole line', async () => {
  const h = page();
  await h.runner.run('LINE', [`${X0},${Y0}`, `${X0 + 100},${Y0}`, `${X0 + 999},${Y0 + 999}`, 'U', `${X0 + 100},${Y0 + 50}`, `@-100,0`, 'C']);
  assert.equal(h.sent.length, 1);
  const L = objectsOf(h.project())[0];
  assert.equal(L.kind, 'line');
  assert.equal(L.closed, true);
  assert.deepEqual(L.points.map((p) => [p.x - X0, p.y - Y0]), [[0, 0], [100, 0], [100, 50], [0, 50]]);
  assert.ok(h.lines.some(([, t]) => t === 'Took back point 3.'));
  assert.ok(wasAsked(h, 'Specify first point:'));
  assert.ok(wasAsked(h, 'Specify next point or [Undo]:'));
  assert.ok(wasAsked(h, 'Specify next point or [Close/Undo]:'));
  // Asked one point at a time (clicks): the line so far rides on the prompt, drawn while it asks.
  const live = page();
  const done = live.runner.run('LINE', []);
  for (const a of [`${X0},${Y0}`, `${X0 + 10},${Y0}`, `${X0 + 10},${Y0 + 10}`]) { await Promise.resolve(); live.runner.answer(a); await new Promise((r) => setImmediate(r)); }
  const w = live.runner.waiting();
  assert.equal(w.sketch.pts.length, 3);
  assert.equal(w.band, 'line');
  assert.deepEqual(w.base, { x: X0 + 10, y: Y0 + 10, z: null });
  live.runner.answer('');
  await done;
  assert.equal(objectsOf(live.project())[0].points.length, 3);
  const open = page();
  await open.runner.run('LINE', [`${X0},${Y0},100`, `${X0 + 50},${Y0},101`, '']);
  assert.deepEqual(objectsOf(open.project())[0].points, [{ x: X0, y: Y0, z: 100 }, { x: X0 + 50, y: Y0, z: 101 }]);
  assert.equal(objectsOf(open.project())[0].closed, false);
  const one = page();
  await one.runner.run('LINE', [`${X0},${Y0}`, '']);
  assert.equal(one.sent.length, 0);
  assert.ok(one.lines.some(([, t]) => t === 'A line needs at least 2 points, so none was drawn.'));
});

test('LINE: Esc keeps the points she clicked, as the CAD original keeps the segments; so does starting another command', async () => {
  // The skeptic's case (2 Dec 2026): four clicks, then Esc, threw all of them away.
  const clicks = [`${X0},${Y0}`, `${X0 + 10},${Y0}`, `${X0 + 10},${Y0 + 10}`, `${X0 + 20},${Y0 + 15}`];
  const clickAll = async (h, pts) => {
    for (const a of pts) { await Promise.resolve(); h.runner.answer(a); await tick(); }
  };
  const h = page();
  const done = h.runner.run('LINE', []);
  await clickAll(h, clicks);
  assert.equal(h.runner.waiting().type, 'point');
  assert.ok(h.runner.cancel(), 'Esc');
  await done;
  assert.equal(h.sent.length, 1, 'one change for the line');
  const L = objectsOf(h.project())[0];
  assert.deepEqual(L.points.map((p) => [p.x - X0, p.y - Y0]), [[0, 0], [10, 0], [10, 10], [20, 15]]);
  assert.equal(L.closed, false);
  assert.deepEqual(h.lines.slice(-3), [['cancel', '*Cancel*'], ['done', 'changed'], ['note', 'Esc kept the line through the 4 points you clicked. U takes it back.']]);
  assert.equal(h.runner.running(), null);

  // One point is not a line: Esc keeps nothing and says *Cancel* once.
  const one = page();
  const d1 = one.runner.run('LINE', []);
  await clickAll(one, clicks.slice(0, 1));
  one.runner.cancel();
  await d1;
  assert.equal(one.sent.length, 0);
  assert.deepEqual(one.lines.filter(([k]) => k === 'cancel'), [['cancel', '*Cancel*']]);

  // Another command started mid line (from the ribbon): the line is kept first, then the command runs.
  const next = page();
  const d2 = next.runner.run('LINE', []);
  await clickAll(next, clicks.slice(0, 3));
  await next.runner.run('POINT', [`${X0 + 50},${Y0}`, '100', '']);
  await d2;
  assert.deepEqual(objectsOf(next.project()).map((o) => o.kind), ['line', 'point']);
  assert.equal(objectsOf(next.project())[0].points.length, 3);
});

test('SURFACE Grid: centre, size, spacing and level make a square of points; too many points is said and asked again', async () => {
  const h = page();
  await h.runner.run('SURFACE', ['G', '', '100', '1', '10', '50', '0.5']);
  assert.ok(h.lines.some(([k, t]) => k === 'error' && t === 'That makes 10,201 points; a surface takes at most 5,000. Make the spacing at least 1.45 ft.'));
  assert.equal(h.sent.length, 1);
  const S = objectsOf(h.project())[0];
  assert.equal(S.kind, 'surface');
  assert.equal(S.points.length, 121);
  assert.equal(S.interval, 0.5);
  assert.deepEqual(S.points[0], { x: X0 + 450, y: Y0 + 450, z: 50 }, 'centred on the middle of the view');
  assert.deepEqual(S.points[120], { x: X0 + 550, y: Y0 + 550, z: 50 });
  assert.ok(wasAsked(h, 'Make the surface from [Selection/Grid] <Grid>:'));
  assert.equal(gridCount(100, 10), 121);
  assert.equal(gridPoints({ x: 0, y: 0 }, 10, 5, 1).length, 9);
});

test('SURFACE Selection: every point with a level of the selected objects; points with no level are left out and said', async () => {
  const objs = [pt('P1', X0, Y0, 100), pt('P2', X0 + 50, Y0, 101), pt('P3', X0, Y0 + 50, null),
    { id: 'L1', kind: 'line', name: 'Line 1', points: [{ x: X0 + 50, y: Y0 + 50, z: 103 }, { x: X0, y: Y0, z: 100 }, { x: X0 + 25, y: Y0 + 70, z: null }], closed: false }];
  const h = page(objs, ['obj:P1', 'obj:P2', 'obj:P3', 'obj:L1']);
  await h.runner.run('SURFACE', ['', '']);
  assert.ok(wasAsked(h, 'Make the surface from [Selection/Grid] <Selection>:'));
  assert.ok(h.lines.some(([, t]) => t === '2 points have no level, so they were left out.'));
  const S = objectsOf(h.project()).find((o) => o.kind === 'surface');
  assert.deepEqual(S.points, [{ x: X0, y: Y0, z: 100 }, { x: X0 + 50, y: Y0, z: 101 }, { x: X0 + 50, y: Y0 + 50, z: 103 }], 'each place once');
  assert.equal(objectsOf(h.project()).length, 5, 'the objects she picked stay');
  const few = page([pt('P1', X0, Y0, 100)], ['obj:P1']);
  await few.runner.run('SURFACE', ['S']);
  assert.ok(few.lines.some(([k, t]) => k === 'error' && t === 'A surface needs at least 3 points with a level; the selection has 1.'));
  assert.equal(few.sent.length, 0);
  assert.equal(levelPoints([pt('P9', 1, 2, 3)]).points.length, 1);
});

test('LEVEL on one point: a level, None, or Raise; each one change', async () => {
  const h = page([pt('P1', X0, Y0, 100, 'Spot')], ['obj:P1']);
  await h.runner.run('LEVEL', ['104.5']);
  assert.deepEqual(h.sent[0], [op.setObject('P1', 'at.z', 104.5)]);
  assert.ok(wasAsked(h, 'Specify the level of Spot (ft) or [None/Raise] <100.00>:'));
  await h.runner.run('LEVEL', ['R', '-2.25']);
  assert.deepEqual(h.sent[1], [{ op: 'move_object', object: 'P1', dx: 0, dy: 0, dz: -2.25 }]);
  assert.equal(objectsOf(h.project())[0].at.z, 102.25);
  await h.runner.run('LEVEL', ['N']);
  assert.deepEqual(h.sent[2], [op.setObject('P1', 'at.z', null)]);
  // Nothing selected: she picks (or names) the object.
  const p = page([pt('P1', X0, Y0, 100, 'Spot')]);
  await p.runner.run('LEVEL', ['Spot', '99']);
  assert.ok(wasAsked(p, 'Select a point, line or surface:'));
  assert.equal(objectsOf(p.project())[0].at.z, 99);
});

test('LEVEL on a surface or several objects: Every point, one Point by its number, or Raise', async () => {
  const S = { id: 'S1', kind: 'surface', name: 'Ground', points: [{ x: X0, y: Y0, z: 100 }, { x: X0 + 50, y: Y0, z: 101 }, { x: X0, y: Y0 + 50, z: 102 }], interval: 1 };
  const L = { id: 'L1', kind: 'line', name: 'Kerb', points: [{ x: X0, y: Y0, z: null }, { x: X0 + 9, y: Y0, z: null }], closed: false };
  const h = page([S, L], ['obj:S1']);
  await h.runner.run('LEVEL', ['P', '2', '105']);
  assert.ok(wasAsked(h, 'Set the level of Ground: every point, one point, or raise them [Every/Point/Raise] <Raise>:'));
  assert.deepEqual(h.sent[0], [op.setObject('S1', 'points.1.z', 105)]);
  await h.runner.run('LEVEL', ['E', '98']);
  assert.deepEqual(objectsOf(h.project())[0].points.map((p) => p.z), [98, 98, 98]);
  const both = page([S, L], ['obj:S1', 'obj:L1']);
  await both.runner.run('LEVEL', ['', '1.5']);
  assert.deepEqual(both.sent[0], [{ op: 'move_object', object: 'S1', dx: 0, dy: 0, dz: 1.5 }], 'the line has no levels, so only the surface moves');
  assert.ok(both.lines.some(([, t]) => t === 'Kerb has no levels, so it was left as it is.'));
  assert.deepEqual(pointPaths(S), ['points.0', 'points.1', 'points.2']);
  assert.deepEqual(pointPaths(pt('P1', 0, 0)), ['at']);
  assert.deepEqual(everyPointOps(op, pt('P1', 0, 0), 5), [op.setObject('P1', 'at.z', 5)]);
});

test('ERASE removes the selected objects (several changes past 60); MOVE moves them; RENAME names one', async () => {
  const many = Array.from({ length: 70 }, (_, i) => pt(`P${i + 1}`, X0 + i, Y0, 100));
  const h = page(many, many.map((o) => `obj:${o.id}`));
  await h.runner.run('ERASE', []);
  assert.equal(h.sent.length, 2, '70 removals go as 60 and 10');
  assert.deepEqual(h.sent[0][0], op.removeObject('P1'));
  assert.equal(objectsOf(h.project()).length, 0);
  assert.deepEqual(h.selection(), []);

  const m = page([pt('P1', X0, Y0, 100), pt('P2', X0 + 5, Y0, null)], ['obj:P1', 'obj:P2']);
  const c0 = m.project().options[0].round.center;
  await m.runner.run('MOVE', ['D', '10,-5']);
  assert.deepEqual(m.sent[0], [{ op: 'move_object', object: 'P1', dx: 10, dy: -5, dz: 0 }, { op: 'move_object', object: 'P2', dx: 10, dy: -5, dz: 0 }]);
  assert.deepEqual(objectsOf(m.project()).map((o) => [o.at.x - X0, o.at.y - Y0]), [[10, -5], [15, -5]]);
  assert.deepEqual(m.project().options[0].round.center, c0, 'the roundabout stays unless it is selected too');
  const r = page([pt('P1', X0, Y0, 100)], ['obj:P1', 'round']);
  const c1 = r.project().options[0].round.center;
  await r.runner.run('MOVE', ['D', '10,0']);
  assert.equal(r.project().options[0].round.center.x, c1.x + 10);
  assert.equal(objectsOf(r.project())[0].at.x, X0 + 10);

  const n = page([pt('P1', X0, Y0, 100, 'Spot')], ['obj:P1']);
  await n.runner.run('RENAME', ['Benchmark']);
  assert.ok(wasAsked(n, 'Enter new name for Spot <Spot>:'));
  assert.equal(objectsOf(n.project())[0].name, 'Benchmark');

  // Nothing selected: ERASE asks for an object or a leg, by name too.
  const e = page([pt('P1', X0, Y0, 100, 'Spot')]);
  await e.runner.run('ERASE', ['Spot']);
  assert.ok(wasAsked(e, 'Select an object or a leg to erase:'));
  assert.equal(objectsOf(e.project()).length, 0);
});

test('an object\'s name with a space is one answer: "Point 1" at LEVEL\'s prompt never sets a level of 1', async () => {
  // The skeptic's case (2 Dec 2026): a point with its default name "Point 1" at 104.25, nothing selected, LEVEL, "Point 1".
  const objs = () => [pt('P1', X0, Y0, 104.25), pt('P10', X0 + 50, Y0, 99), { id: 'S1', kind: 'surface', name: 'Surface 1', points: [{ x: X0, y: Y0 + 10, z: 100 }, { x: X0 + 30, y: Y0 + 10, z: 101 }, { x: X0 + 15, y: Y0 + 40, z: 102 }] }];
  let h = page(objs());
  const done = h.runner.run('LEVEL');
  await tick();
  h.runner.submit('Point 1');
  await tick();
  assert.equal(h.runner.waiting().type, 'number', 'the level of Point 1 is asked');
  assert.equal(h.prompts.at(-1).line, 'Specify the level of Point 1 (ft) or [None/Raise] <104.25>:');
  assert.equal(h.sent.length, 0, 'nothing was set to 1');
  h.runner.submit('120');
  await done;
  assert.deepEqual(h.sent, [[op.setObject('P1', 'at.z', 120)]]);

  // Typed ahead in one line, the name's two words are one answer and 120 the next.
  h = page(objs());
  await h.runner.run('LEVEL', ['Point', '1', '120']);
  assert.deepEqual(h.sent, [[op.setObject('P1', 'at.z', 120)]]);
  // "Point 1" is never Point 10, and the one point whose name starts so is found by its start.
  h = page(objs());
  await h.runner.run('LEVEL', ['point', '10', '98']);
  assert.deepEqual(h.sent, [[op.setObject('P10', 'at.z', 98)]]);

  // A name that is not there is quoted whole, and none of its words answers the next prompt.
  h = page(objs());
  const again = h.runner.run('LEVEL');
  await tick();
  h.runner.submit('Point 3');
  await tick();
  assert.deepEqual(h.lines.at(-1), ['error', 'There is no object called "Point 3". Click an object, or type its id or name.']);
  assert.equal(h.runner.waiting().type, 'object', 'asked again');
  h.runner.submit('Point 2 5');
  await tick();
  assert.deepEqual(h.lines.at(-1), ['error', 'There is no object called "Point 2 5". Click an object, or type its id or name.']);
  h.runner.submit('s1');
  await tick();
  assert.equal(h.runner.waiting().type, 'keyword', 'Surface 1 by its id: Every, Point or Raise');
  h.runner.cancel();
  await again;
  assert.equal(h.sent.length, 0);

  // ERASE takes the whole name too: Point 1 goes, Point 10 stays.
  h = page(objs());
  await h.runner.run('ERASE', ['Point', '1']);
  assert.deepEqual(h.sent, [[op.removeObject('P1')]]);
  assert.deepEqual(objectsOf(h.project()).map((o) => o.id), ['P10', 'S1']);
});

/** The bytes the server keeps for a change of object ops: each op resolved (with what it replaces) and its exact inverse. */
function storedBytes(project, ops) {
  const doc = JSON.parse(JSON.stringify(project));
  const state = { ids: new Set() };
  const resolved = [];
  for (const o of ops) {
    const r = resolveObjectOp(doc, o, state);
    assert.ok(r.ok, r.error);
    for (const x of r.ops) { assert.equal(applyObjectOp(doc, x), null); resolved.push(x); }
  }
  const inverse = resolved.map(invertObjectOp).reverse();
  const enc = new TextEncoder();
  return enc.encode(JSON.stringify(resolved)).length + enc.encode(JSON.stringify(inverse)).length;
}
const ROW_MAX = 1_800_000;   // src/worker/store/change.js CHANGE_MAX: one change's ops and undo data

test('MOVE with the roundabout and many objects: the centre\'s easting and northing are never in different changes', async () => {
  // The skeptic's case (2 Dec 2026): 59 objects and the roundabout selected (Ctrl+A), MOVE D 10,20, then one U.
  for (const n of [58, 59, 60, 119, 130]) {
    const many = Array.from({ length: n }, (_, i) => pt(`P${i + 1}`, X0 + i, Y0, 100));
    const h = page(many, ['round', ...many.map((o) => `obj:${o.id}`)]);
    const c0 = h.project().options[0].round.center;
    await h.runner.run('MOVE', ['D', '10,20']);
    assert.ok(h.sent.every((ops) => ops.length <= OPS_PER_CHANGE), `${n}: at most 60 parts in a change`);
    const withCentre = h.sent.filter((ops) => ops.some((o) => o.op === 'set'));
    assert.equal(withCentre.length, 1, `${n}: the centre moves in one change`);
    assert.deepEqual(withCentre[0].filter((o) => o.op === 'set').map((o) => o.path), ['center.x', 'center.y']);
    assert.equal(withCentre[0], h.sent.at(-1), `${n}: the roundabout moves in the last change`);
    assert.deepEqual(h.project().options[0].round.center, { x: c0.x + 10, y: c0.y + 20 });
    assert.ok(objectsOf(h.project()).every((o, i) => o.at.x === X0 + i + 10 && o.at.y === Y0 + 20), `${n}: every object moved`);
    assert.equal(h.sent.length, { 58: 1, 59: 2, 60: 2, 119: 3, 130: 3 }[n], `${n}: as few changes as the limits allow`);
  }
  // One step back (U takes the last change) leaves a whole roundabout: the centre back by 10 and 20 together, never half.
  const many = Array.from({ length: 59 }, (_, i) => pt(`P${i + 1}`, X0 + i, Y0, 100));
  const h = page(many, ['round', ...many.map((o) => `obj:${o.id}`)]);
  const before = h.project();
  await h.runner.run('MOVE', ['D', '10,20']);
  assert.deepEqual(h.sent.map((ops) => ops.length), [59, 2]);
  const afterOneUndo = applyOps(before, h.sent[0]);
  assert.deepEqual(afterOneUndo.options[0].round.center, before.options[0].round.center);
});

test('LEVEL Every and ERASE on four 5,000 point surfaces: each change fits the one row the server keeps it in', async () => {
  // The skeptic's case (2 Dec 2026): four full surfaces selected, LEVEL E 100; all four in one change are about 3.6 MB.
  const surf = (k) => {
    const points = [];
    for (let j = 0; j < 70; j++) for (let i = 0; i < 71 && points.length < 5000; i++) points.push({ x: X0 + 400 + k * 800 + i * 10, y: Y0 + j * 10, z: Math.round((100 + (i % 7) * 0.37 + j * 0.013) * 1000) / 1000 });
    return { id: `S${k + 1}`, kind: 'surface', name: `G${k}`, points, interval: 1 };
  };
  const four = [0, 1, 2, 3].map(surf);
  const all = four.flatMap((s) => everyPointOps(op, s, 100));
  const whole = { ...sampleProject(), objects: four };
  assert.ok(storedBytes(whole, all) > ROW_MAX, 'as one change it is too large to keep');

  const h = page(four, four.map((s) => `obj:${s.id}`));
  const start = h.project();
  await h.runner.run('LEVEL', ['E', '100']);
  assert.equal(h.sent.length, 4, 'one change per surface');
  let at = start;
  for (const ops of h.sent) {
    const exact = storedBytes(at, ops);
    assert.ok(exact <= ROW_MAX, `${exact} bytes fit one row`);
    assert.ok(ops.reduce((t, o) => t + opBytes(at, o), 0) >= exact, 'the page\'s estimate is never below the bytes kept');
    at = applyOps(at, ops);
  }
  assert.ok(objectsOf(h.project()).every((s) => s.points.every((p) => p.z === 100)));

  // ERASE of the four: what a removal keeps (the whole surface, to undo it) is counted too.
  const e = page(four, four.map((s) => `obj:${s.id}`));
  await e.runner.run('ERASE', []);
  assert.ok(e.sent.length >= 2, `${e.sent.length} changes`);
  at = { ...sampleProject(), objects: four };
  for (const ops of e.sent) { assert.ok(storedBytes(at, ops) <= ROW_MAX); at = applyOps(at, ops); }
  assert.equal(objectsOf(e.project()).length, 0);

  // Small ops still go 60 to a change, and a list of ops (a group) is never split.
  const small = Array.from({ length: 130 }, (_, i) => ({ op: 'move_object', object: `P${i}`, dx: 1, dy: 0, dz: 0 }));
  assert.deepEqual(changeParts(null, small).map((p) => p.length), [60, 60, 10]);
  assert.deepEqual(changeParts(null, [...small.slice(0, 59), [small[59], small[60]], small[61]]).map((p) => p.length), [59, 3]);
  assert.deepEqual(changeParts(null, []), []);
  assert.ok(CHANGE_BYTES < ROW_MAX);
});
