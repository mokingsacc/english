// The jobs the chat asks of her open page (store/asks.js, api/asks.js, mcp/page.js) and the tools that ask for them. The page is
// stood in for by the same jobs run here (public/js/app/asks/), taken and answered through the same routes the page uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import { workOut } from '../../public/js/app/asks/index.js';
import { addAsk, askState, nextAsk } from '../../src/worker/store/asks.js';
import { BACK_MAX } from '../../src/worker/store/change.js';

/** A setup whose connector finds a page open: each wait of the connector is a turn of the page. picture: what it draws. */
async function open({ away = false } = {}) {
  const t = await setup(), seen = [];
  t.env.ASK_SLEEP = async () => { if (!away) await turn(); };
  async function turn(key = t.alice.key) {
    const { json: { ask } } = await t.call('GET', '/api/asks', { key });
    if (!ask) return null;
    const got = (await t.call('POST', `/api/asks/${ask.id}/take`, { key, body: {} })).json.ask;
    seen.push(got);
    const project = (await t.call('GET', `/api/projects/${got.project}`, { key })).json.project;
    let body;
    try {
      const was = got.args.since == null ? null : await t.call('GET', `/api/projects/${got.project}?at=${got.args.since}`, { key });
      if (was && was.status !== 200) throw new Error(was.json.error);
      const { svg, ...answer } = await workOut({ kind: got.kind, args: got.args, project, before: was && was.json.project });
      if (svg) answer.image = { type: 'image/png', data: Buffer.from(svg).toString('base64').slice(0, 400), ...answer.px };
      body = { answer: { ...answer, seq: project.seq } };
    } catch (e) { body = { error: e.message }; }
    return t.call('POST', `/api/asks/${ask.id}/answer`, { key, body });
  }
  return { ...t, turn, seen };
}
const project = async (t, id) => (await t.call('GET', `/api/projects/${id}`)).json;
const rows = (t) => t.row('SELECT count(*) AS n FROM asks').n;

test('a job is taken by one page, answered once, and is only its owner\'s', async () => {
  const t = await setup(), p = await t.newProject();
  assert.deepEqual((await t.call('GET', '/api/asks')).json, { ask: null });
  const id = await addAsk(t.DB, { userId: t.alice.id, projectId: p.id, kind: 'checks', args: { options: ['A'] } });
  assert.deepEqual((await t.call('GET', '/api/asks', { key: t.bob.key })).json, { ask: null });
  assert.deepEqual((await t.call('POST', `/api/asks/${id}/take`, { key: t.bob.key, body: {} })).json, { ask: null });
  // Asked twice before it is taken, it is still there: a page that went away in between loses nothing.
  for (let i = 0; i < 2; i++) assert.deepEqual((await t.call('GET', '/api/asks')).json, { ask: { id, project: p.id, kind: 'checks' } });
  assert.equal((await t.call('POST', `/api/asks/${id}/answer`, { body: { answer: {} } })).status, 404, 'not taken yet');
  assert.deepEqual((await t.call('POST', `/api/asks/${id}/take`, { body: {} })).json.ask, { id, project: p.id, kind: 'checks', args: { options: ['A'] } });
  assert.deepEqual((await t.call('POST', `/api/asks/${id}/take`, { body: {} })).json, { ask: null });
  assert.deepEqual((await t.call('GET', '/api/asks')).json, { ask: null });
  assert.equal((await t.call('POST', `/api/asks/${id}/answer`, { key: t.bob.key, body: { answer: {} } })).status, 404);
  assert.equal((await t.call('POST', `/api/asks/${id}/answer`, { body: { answer: 'x' } })).status, 400);
  assert.equal((await t.call('POST', `/api/asks/${id}/answer`, { body: { answer: { a: 1 } } })).status, 200);
  assert.deepEqual({ ...(await askState(t.DB, id)) }, { state: 'done', answer: '{"a":1}' });
  assert.equal((await t.call('POST', `/api/asks/${id}/answer`, { body: { answer: { a: 2 } } })).status, 404, 'answered once');
  // Nobody took it in time: it is nobody's any more; and old rows go when the next one is made.
  const late = await addAsk(t.DB, { userId: t.alice.id, projectId: p.id, kind: 'checks', args: {} }, Date.now() - 30_000);
  assert.equal(await nextAsk(t.DB, t.alice.id), null);
  await addAsk(t.DB, { userId: t.alice.id, projectId: p.id, kind: 'checks', args: {} }, Date.now() + 11 * 60_000);
  assert.equal(await askState(t.DB, late), null);
});

test('waiting for a job answers as soon as one is there, and is not kept as a slow trace', async () => {
  const t = await setup(), p = await t.newProject(), t0 = Date.now();
  const waiting = t.call('GET', '/api/asks?wait=10');
  setTimeout(() => addAsk(t.DB, { userId: t.alice.id, projectId: p.id, kind: 'checks', args: {} }), 300);
  assert.ok((await waiting).json.ask);
  assert.ok(Date.now() - t0 < 4000, 'long before the ten seconds');
  assert.equal(t.row('SELECT count(*) AS n FROM debug_traces').n, 0);
});

test('get_option and compare_options full: truck turns, grades and earthwork from her page; the quick answer when none is open', async () => {
  const t = await open(), p = await t.newProject(), quick = await t.tool('get_option', { option: 'A' });
  assert.equal(quick.data.full, false);
  assert.ok(!quick.data.figures.some((f) => f.id === 'truck.gap') && quick.data.figures.some((f) => f.id === 'angle.entry'));
  const full = await t.tool('get_option', { option: 'A', full: true });
  assert.equal(full.isError, false, full.summary);
  assert.equal(full.data.full, true);
  assert.equal(full.data.project.seq, p.seq);
  assert.deepEqual(Object.keys(full.data.figures.find((f) => f.id === 'truck.gap').trucks), ['WB-40', 'WB-50']);
  assert.ok(full.data.figures.find((f) => f.id === 'truck.gap').trucks['WB-50'] > 1);
  assert.equal(full.data.checks.find((c) => c.id === 'truck-turns').status, 'pass');
  await t.tool('add_option', { from: 'A', reason: 'Copy' });
  const both = await t.tool('compare_options', { full: true });
  assert.deepEqual(both.data.rows.map((r) => [r.option, !!r.figures]), [['A', true], ['B', true]]);
  assert.equal(rows(t), 0, 'an answered job leaves nothing behind');

  const none = await open({ away: true });
  await none.newProject();
  const kept = await none.tool('get_option', { option: 'A', full: true });
  assert.equal(kept.isError, false);
  assert.equal(kept.data.full, false);
  assert.match(kept.summary, /are left out\. .*no First Pass page of hers is open now\. Give her this link .*https:\/\/fp\.test\/#p=p_/);
  assert.equal(rows(none), 0);
  const refused = await none.tool('see_drawing', { option: 'A' });
  assert.equal(refused.isError, true);
  assert.match(refused.summary, /no First Pass page of hers is open/);
});

test('impact: against itself before the newest change, before another one, and against another option', async () => {
  const t = await open(), p = await t.newProject();
  assert.match((await t.tool('impact', { option: 'A' })).summary, /Nothing has been changed/);
  await t.tool('change_option', { option: 'A', changes: [{ path: 'icd', value: 140 }], reason: 'Bigger circle' });
  await t.tool('change_option', { option: 'A', changes: [{ path: 'legs.N.entryRadius', value: 90 }], reason: 'Flatter north entry' });
  const last = await t.tool('impact', { option: 'A' });
  assert.equal(last.isError, false, last.summary);
  assert.match(last.summary, /^Option A now, against itself before "Flatter north entry" \(change 2\)\./);
  assert.deepEqual(last.data.inputs, ['Entry curb radius of the North leg: 55 to 90 ft']);
  assert.match((await t.tool('impact', { option: 'A', all: true })).summary, /WB-50, closest tire to a curb/);
  const both = await t.tool('impact', { option: 'A', before: 1 });
  assert.deepEqual(both.data.inputs.length, 2);
  assert.match((await t.tool('impact', { option: 'A', before: 99 })).summary, /No change has that number/);
  await t.tool('add_option', { from: 'A', reason: 'Copy' });
  assert.match((await t.tool('impact', { option: 'B', before: 1 })).summary, /was not there yet/);
  await t.tool('change_option', { option: 'B', changes: [{ path: 'icd', value: 160 }], reason: 'Wider' });
  const other = await t.tool('impact', { option: 'B', against: 'A' });
  assert.match(other.summary, /^Option B now, against Option A\./);
  assert.ok(other.data.inputs.some((i) => /Inscribed circle diameter: 140 to 160 ft/.test(i)));
  // The whole of a command counts as one change.
  const ops = (v) => [{ op: 'set', option: 'A', path: 'apronWidth', value: v }];
  for (const [i, v] of [11, 12].entries()) await t.call('POST', `/api/projects/${p.id}/changes`, { body: { ops: ops(v), id: `g_abc123-1-${i + 1}` } });
  assert.deepEqual((await t.tool('impact', { option: 'A' })).data.inputs, ['Truck apron width: 10 to 12 ft']);
});

test('run_commands: her own commands on a copy, kept as one step; a wrong line changes nothing', async () => {
  const t = await open(), p = await t.newProject(), c = p.options[0].round.center, at = (dx, dy) => `${c.x + dx},${c.y + dy}`;
  const made = await t.tool('run_commands', { lines: [`LINE ${at(0, 0)} @100,0`, '', `OFFSET 10 L1@${at(50, 0)} ${at(50, 30)}`, '', 'ICD 140'], reason: 'An edge line and one 10 ft off it' });
  assert.equal(made.isError, false, made.summary);
  let now = await project(t, p.id);
  assert.deepEqual(now.project.objects.map((o) => [o.id, o.points[0].y - c.y]), [['L1', 0], ['L2', 10]]);
  assert.equal(now.project.options[0].round.icd, 140);
  assert.equal(now.history.length, 1);
  assert.equal(now.history[0].summary, 'An edge line and one 10 ft off it');
  assert.match(made.summary, /Command: LINE[^]*Kept as one step\.[^]*Line 2 \(L2, line\)[^]*The fastest entry is/);
  const u = await t.tool('undo', {});
  assert.equal(u.isError, false);
  assert.deepEqual((await project(t, p.id)).project.objects || [], []);

  const wrong = await t.tool('run_commands', { lines: [`LINE ${at(0, 0)} @100,0`, '', 'ERASE Q9', ''], reason: 'x' });
  assert.equal(wrong.isError, true);
  assert.match(wrong.summary, /^Nothing was changed\. Line 3 \("ERASE Q9"\)/);
  assert.deepEqual((await project(t, p.id)).project.objects || [], []);
  assert.match((await t.tool('run_commands', { lines: ['ZOOM E'], reason: 'x' })).summary, /ZOOM is not run from here/);
  assert.match((await t.tool('run_commands', { lines: [`PLINE ${at(0, 0)} @5,5`], reason: 'x' })).summary, /PLINE still asks/);
  const asked = await t.tool('run_commands', { lines: [`DIST ${at(0, 0)} @30,40`], reason: 'How far' });
  assert.equal(asked.data.changed, false);
  assert.match(asked.summary, /Distance = 50\.0000/);
});

test('find_design: nothing changes without use; with it the best one goes in as a change or as a new option', async () => {
  const t = await open(), p = await t.newProject();
  await t.tool('change_option', { option: 'A', changes: [{ path: 'legs.*.entryRadius', value: 80 }], reason: 'Too fast' });
  const look = await t.tool('find_design', { option: 'A', seconds: 5, vary: [{ path: 'legs.*.entryRadius', min: 50, max: 100 }] });
  assert.equal(look.isError, false, look.summary);
  assert.match(look.summary, /shapes tried\. The best keeps everything: Entry curb radius of every leg: 80 to \d+ ft\. .*Nothing was changed\.$/);
  assert.equal(look.data.answers[0].keeps_everything, true);
  assert.deepEqual(look.data.answers[0].changes.map((x) => x.path), ['legs.*.entryRadius']);
  assert.equal((await project(t, p.id)).project.seq, 1);
  const used = await t.tool('find_design', { option: 'A', seconds: 5, vary: [{ path: 'legs.*.entryRadius', min: 50, max: 100 }], limits: [{ figure: 'speed.entry', most: 24.8, of: 'N' }], use: 'new', reason: 'Slower north entry' });
  assert.equal(used.isError, false, used.summary);
  assert.match(used.summary, /holding the fastest entry of the North leg at most 24\.8 mph\. Added as Option B/);
  const now = (await project(t, p.id)).project;
  assert.deepEqual(now.options.map((o) => o.id), ['A', 'B']);
  assert.ok(used.data.answers[0].figures.find((f) => f.id === 'speed.entry').legs.N <= 24.8);
  assert.deepEqual(now.rules, {}, 'a limit for one search is not kept');
  assert.match((await t.tool('find_design', { option: 'A', use: 'new' })).summary, /Give the reason too/);
  assert.match((await t.tool('find_design', { option: 'A', limits: [{ figure: 'size.land', most: 5, of: 'N' }] })).summary, /one figure for the whole design/);
  const never = await t.tool('find_design', { option: 'A', seconds: 5, vary: [{ path: 'legs.*.entryRadius', min: 90, max: 100 }], use: 'option', reason: 'x' });
  assert.match(never.summary, /None keeps everything, so nothing was changed\. The nearest still breaks: /);
});

test('find_design does not use a design over one she changed while it searched', async () => {
  const t = await open(), p = await t.newProject();
  await t.tool('change_option', { option: 'A', changes: [{ path: 'legs.*.entryRadius', value: 80 }], reason: 'Too fast' });
  const wait = t.env.ASK_SLEEP;
  t.env.ASK_SLEEP = async () => { t.env.ASK_SLEEP = wait; await wait(); await t.call('POST', `/api/projects/${p.id}/changes`, { body: { ops: [{ op: 'set', option: 'A', path: 'icd', value: 150 }], base_seq: 1, id: 'c_while_it_ran' } }); };
  const got = await t.tool('find_design', { option: 'A', seconds: 5, vary: [{ path: 'legs.*.entryRadius', min: 50, max: 100 }], use: 'option', reason: 'Slower' });
  assert.match(got.summary, /But Option A was changed while the search ran, so nothing was changed now\. Search again from how it is now\.$/);
  const round = (await project(t, p.id)).project.options[0].round;
  assert.deepEqual([round.icd, round.legs[0].entryRadius], [150, 80]);
});

test('see_drawing gives a picture block; a page that fails says why in its own words', async () => {
  const t = await open();
  await t.newProject();
  const s = await t.tool('see_drawing', { option: 'A', show: 'N', trucks: true });
  assert.equal(s.isError, false, s.summary);
  assert.deepEqual([s.content[2].type, s.content[2].mimeType], ['image', 'image/png']);
  assert.ok(s.data.box.x1 > s.data.box.x0);
  assert.deepEqual(t.seen[0].args, { option: 'A', show: 'N', trucks: true });
  const none = await t.tool('see_drawing', { option: 'A', show: 'Q7' });
  assert.equal(none.isError, true);
  assert.match(none.summary, /There is no leg or object "Q7" to show/);
});

test('change_settings and edit_project: limits, criteria, names, options and layers, each one step', async () => {
  const t = await setup(), p = await t.newProject();
  const all = (await t.tool('get_project', { settings: true })).data.all_settings;
  assert.ok(all.length > 60 && all.every((r) => r.rule && r.label && 'standard' in r));
  const set = await t.tool('change_settings', { limits: [{ figure: 'speed.entry', most: 22, of: 'N' }, { figure: 'truck.gap', least: 2 }], rules: [{ id: 'truck.WB-62', value: 1 }], reason: 'Her limits' });
  assert.equal(set.isError, false, set.summary);
  assert.deepEqual((await project(t, p.id)).project.rules, { 'own.max.speed.entry@N': 22, 'own.min.truck.gap': 2, 'truck.WB-62': 1 });
  assert.match(set.summary, /Your limit: the fastest entry of leg N at most 22 mph[^]*WB-62 turns are now checked/);
  const off = await t.tool('change_settings', { limits: [{ figure: 'speed.entry', of: 'N', clear: 'most' }], rules: [{ id: 'truck.WB-62', value: null }], reason: 'Back' });
  assert.equal(off.isError, false, off.summary);
  assert.deepEqual((await project(t, p.id)).project.rules, { 'own.min.truck.gap': 2 });
  assert.match((await t.tool('change_settings', { rules: [{ id: 'nope', value: 1 }], reason: 'x' })).summary, /no setting called "nope"/);
  assert.match((await t.tool('change_settings', { limits: [{ figure: 'nope', most: 1 }], reason: 'x' })).summary, /There is no figure called "nope"/);
  assert.match((await t.tool('change_settings', { limits: [{ figure: 'speed.entry', most: 22, of: 'Z' }], reason: 'x' })).summary, /There is no leg "Z"/);
  assert.match((await t.tool('change_settings', { limits: [{ figure: 'speed.entry' }], reason: 'x' })).summary, /as most or least/);

  await t.tool('add_option', { from: 'A', reason: 'Copy' });
  const e = await t.tool('edit_project', { name: 'Elm and 5th', rename: [{ option: 'A', name: 'Small circle' }], remove: ['B'], layers: [{ name: 'C-ROAD-EDGE', color: 1 }], reason: 'Tidy up' });
  assert.equal(e.isError, false, e.summary);
  const now = await project(t, p.id);
  assert.equal(now.project.name, 'Elm and 5th');
  assert.deepEqual(now.project.options.map((o) => o.name), ['Small circle']);
  assert.deepEqual(now.project.layers.map((l) => l.name), ['C-ROAD-EDGE']);
  const back = await t.tool('undo', {});
  assert.equal(back.isError, false);
  const was = (await project(t, p.id)).project;
  assert.deepEqual([was.name, was.options.map((o) => o.name), was.layers || []], ['Sample roundabout', ['Option A', 'Option B'], []]);
  assert.match((await t.tool('edit_project', { reason: 'x' })).summary, /Say what to rename/);
});

test('a project as it was after an earlier change, however many came after it', async () => {
  const t = await setup(), p = await t.newProject(), at = async (seq) => (await t.call('GET', `/api/projects/${p.id}?at=${seq}`));
  const states = [(await project(t, p.id)).project];
  const ops = [
    [{ op: 'set', option: 'A', path: 'icd', value: 150 }], [{ op: 'add_object', object: { kind: 'line', points: [{ x: 1, y: 2 }, { x: 30, y: 40 }] } }],
    [{ op: 'add_option', from: 'A' }], [{ op: 'rename_project', name: 'Elm' }], [{ op: 'remove_option', option: 'A' }], [{ op: 'set_site', lat: 33.1, lon: -117.08 }],
    [{ op: 'remove_leg', option: 'B', leg: 'N' }], [{ op: 'remove_object', object: 'L1' }],
  ];
  for (const o of ops) { const r = await t.call('POST', `/api/projects/${p.id}/changes`, { body: { ops: o } }); assert.equal(r.status, 200, r.text); states.push(r.json.project); }
  await t.call('POST', `/api/projects/${p.id}/undo`, { body: {} });
  for (const [seq, s] of states.entries()) {
    const got = (await at(seq)).json.project, { updated_at, ...want } = s;
    assert.deepEqual({ ...got, layers: got.layers || [], objects: got.objects || [] }, { ...want, layers: want.layers || [], objects: want.objects || [] }, `after change ${seq}`);
  }
  assert.equal((await at('x')).status, 400);
  assert.equal((await at(-1)).status, 400);
  assert.equal((await t.call('GET', `/api/projects/${p.id}?at=0`, { key: t.bob.key })).status, 404);
  assert.ok(BACK_MAX >= 100);
});
