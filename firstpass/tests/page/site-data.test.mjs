// SITEDATA on the command page, with the public maps answered here (tests/map-answers.mjs): the ground and the roads come in,
// the roundabout goes where the roads cross with its legs on them, all as one step for U; and what happens when a map does
// not answer, when things are drawn already, and when she cancels. Also ctx.wait, which it waits with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandPage, make, tick } from './command-page.mjs';
import { createRunner } from '../../public/js/commands/runner.js';
import { findPlace } from '../../src/worker/api/maps.js';
import { groundUrl, roadsUrl } from '../../public/js/engine/public-maps.js';
import { groundAt, groundOf } from '../../public/js/engine/ground.js';
import { layoutOf } from '../../public/js/engine/alignment.js';
import { AT, ROADS, landAt, mapServices } from '../map-answers.mjs';

const WORDS = 'Oak St & Elm Ave, Escondido';
/** The page's api (app/api.js) with the maps answered here. */
function api(maps, { slow = null } = {}) {
  const raw = async (url) => { const r = await maps(url); return r.ok ? { ok: true, data: r } : { ok: false, error: 'The map service did not answer (it answered 503). Try again in a minute.' }; };
  return {
    hasKey: () => true,
    findPlace: async (w) => { const r = await findPlace({ MAPS_FETCH: maps }, w); return r.error ? { ok: false, error: r.error } : { ok: true, data: r }; },
    mapRoads: async (q) => { const r = await raw(roadsUrl(q)); return r.ok ? { ok: true, data: await r.data.json() } : r; },
    mapGround: async (q) => { if (slow) await slow; return raw(groundUrl(q)); },
  };
}
// The page itself keeps no project on a server here: only the maps are asked.
async function open(maps, more = {}) {
  const p = await commandPage(more), a = api(maps, more);
  p.app.api = a;
  p.until = async (test, what = 'it') => { for (let i = 0; i < 400; i++) { if (test()) return; await new Promise((r) => setTimeout(r, 5)); } assert.fail(`${what} did not come; it asks ${p.asks()}, and said ${p.said()}`); };
  p.asked = (re) => p.until(() => re.test(p.asks() || ''), re);
  p.done = () => p.until(() => !p.runner.waiting() && !p.runner.running(), 'the end');
  return p;
}
const kinds = (p) => p.objects().reduce((m, o) => ({ ...m, [o.kind]: (m[o.kind] || 0) + 1 }), {});

test('two road names give the ground, the roads and a roundabout on them, in one step', async () => {
  const p = await open(mapServices()), before = JSON.stringify({ o: p.app.project().options, s: p.app.project().site, e: p.app.project().epsg });
  await p.type(`SITEDATA ${WORDS}`);
  await p.asked(/^Bring in \[Both\/Ground\/Roads\/Width\] <Both>:$/);
  assert.ok(p.lines.some(([, t]) => t.startsWith('Found E Oak St and Elm Ave, Escondido: 33.1304')));
  await p.enter();
  await p.asked(/^Put the roundabout where E Oak St and Elm Ave cross, with its legs along the roads \[Yes\/No\] <Yes>:$/);
  await p.enter();
  await p.done();
  const project = p.app.project(), round = p.app.round();
  assert.equal(project.epsg, 2230);
  assert.ok(Math.hypot(round.center.x - AT.x, round.center.y - AT.y) < 1, 'on the crossing');
  assert.deepEqual(round.legs.map((l) => Math.round(l.bearing)).sort((a, b) => a - b), [79, 179, 259, 359], 'its legs along the roads');
  assert.ok(round.legs.some((l) => /^Elm Ave/.test(l.name)));
  assert.deepEqual(kinds(p), { surface: 1, alignment: 2, line: 2 });
  // The ground is the ground, right to a few hundredths, and lies under the roundabout.
  const g = groundOf(p.objects());
  assert.equal(g.name, 'USGS Ground');
  assert.ok(g.points.length <= 5000);
  const z = groundAt(g);
  for (const [dx, dy] of [[0, 0], [200, -150], [-420, 333], [350, 300]]) assert.ok(Math.abs(z(AT.x + dx, AT.y + dy) - landAt(AT.x + dx, AT.y + dy)) < 0.1, `${dx}, ${dy}`);
  const oak = p.objects().find((o) => o.name === 'E Oak St');
  assert.equal(oak.speed, 0, 'an existing road is not judged against a design speed');
  assert.ok(layoutOf(oak).ok);
  assert.ok(p.objects().filter((o) => o.kind === 'line').every((o) => o.layer === 'V-ROAD-CNTR'));
  for (const re of [/^The roundabout has 4 legs along /, /^Ground: [\d,]+ points over 1,200 ft square, elevations 6\d\d\.\d to 6\d\d\.\d ft \(NAVD88\)/, /^Roads: E Oak St and Elm Ave as alignments, and 2 other center lines as polylines/, /^For a first look only: .*use a survey/]) assert.ok(p.lines.some(([, t]) => re.test(t)), String(re));
  assert.ok(p.store.get().display.photo, 'the photo is on, to check the roads against');
  await p.undo();
  assert.equal(JSON.stringify({ o: p.app.project().options, s: p.app.project().site, e: p.app.project().epsg }), before, 'one Undo takes all of it back');
  assert.deepEqual(p.objects(), []);
});

test('Here: the roundabout stays unless she says so, only the roads are asked for, and a second time adds nothing', async () => {
  const p = await open(mapServices());
  await p.type('SITE', '33.130471, -117.067041');
  const c = { ...p.app.round().center }, maps = mapServices();
  p.app.api = api(maps);
  await p.type('SITEDATA', 'H', 'R');
  await p.asked(/^(Put the roundabout where|Point the legs).*\[Yes\/No\] <No>:$/);
  await p.enter();
  await p.done();
  assert.deepEqual(p.app.round().center, c);
  assert.deepEqual(kinds(p), { alignment: 2, line: 2 });
  assert.ok(!maps.calls.some((u) => /exportImage/.test(u)), 'no ground was asked for');
  assert.ok(p.lines.some(([, t]) => t === 'Its legs are as they were. FITLEGS points them along the roads.') === false, 'nothing moved, so nothing is said of the legs');
  await p.type('SITEDATA', 'H', 'R');
  await p.asked(/<No>:$/);
  await p.enter();
  await p.done();
  assert.equal(p.said(), 'Those roads are in the drawing already.');
  assert.deepEqual(kinds(p), { alignment: 2, line: 2 });
});

test('one map down: the other still comes in, and it says so', async () => {
  const p = await open(mapServices({ down: ['ground'] }));
  await p.type(`SITEDATA ${WORDS}`);
  await p.asked(/^Bring in/);
  await p.type('B', 'Y');
  await p.done();
  assert.ok(p.lines.some(([k, t]) => k === 'error' && /did not answer/.test(t)));
  assert.deepEqual(kinds(p), { alignment: 2, line: 2 });
  const q = await open(mapServices({ down: ['roads'] }));
  await q.type('SITEDATA 33.130471, -117.067041');
  await q.asked(/^Bring in/);
  await q.enter();
  await q.done();
  assert.deepEqual(kinds(q), { surface: 1 });
  assert.ok(Math.hypot(q.app.round().center.x - AT.x, q.app.round().center.y - AT.y) < 1);
});

test('a wider square, and a number that is not allowed', async () => {
  const maps = mapServices(), p = await open(maps);
  await p.type('SITEDATA 33.130471, -117.067041');
  await p.asked(/^Bring in/);
  await p.type('W', '99', '2000', 'G');
  await p.done();
  assert.ok(p.lines.some(([k, t]) => k === 'error' && /Requires an integer between 400 and 4000/.test(t)));
  const n = new URL(maps.calls.find((u) => /exportImage/.test(u))).searchParams.get('size');
  assert.equal(n, '201,201');
  assert.deepEqual(kinds(p), { surface: 1 });
});

test('what is drawn far away: it may come along or be erased; data with a place of its own is left by itself', async () => {
  const c = { x: 6638894.89, y: 1987310.58 };
  const p = await open(mapServices(), { objects: [make.line('L1', [[c.x, c.y], [c.x + 50, c.y]])] });
  await p.type(`SITEDATA ${WORDS}`);
  await p.asked(/^Bring in/);
  await p.type('R', 'Y');
  await p.asked(/^What becomes of it \[Move\/Erase\] <Move>:$/);   // another zone: its numbers would mean another place
  assert.ok(p.lines.some(([, t]) => t === 'One object is drawn at the old place, in another state plane zone, so it cannot stay.'));
  await p.enter();
  await p.done();
  const l = p.object('L1');
  assert.ok(Math.hypot(l.points[0].x - AT.x, l.points[0].y - AT.y) < 1.5, 'the line came along');
  const q = await open(mapServices(), { objects: [make.line('L1', [[c.x, c.y], [c.x + 50, c.y]])] });
  await q.type(`SITEDATA ${WORDS}`);
  await q.asked(/^Bring in/);
  await q.type('R', 'Y', 'E');
  await q.done();
  assert.ok(!q.objects().some((o) => o.name === 'Line 1'), 'erased');
  await q.undo();
  assert.deepEqual(q.objects().map((o) => o.id), ['L1'], 'and back with one Undo');
});

test('ground of her own under the roundabout stays the ground', async () => {
  const pts = []; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) pts.push({ x: AT.x - 400 + i * 200, y: AT.y - 400 + j * 200, z: 500 });
  const p = await open(mapServices());
  await p.type('SITE', '33.130471, -117.067041');
  p.store.set({ project: { ...p.store.get().project, objects: [{ id: 'S1', kind: 'surface', name: 'My survey', use: 'ground', points: pts, interval: 1 }] } }, 'load');
  await p.type('SITEDATA', 'H', 'G');
  await p.done();
  assert.equal(groundOf(p.objects()).name, 'My survey');
  assert.equal(p.objects().length, 2);
  assert.ok(p.lines.some(([, t]) => /ground of your own under the roundabout stays/.test(t)));
});

test('Esc while a map is slow: nothing changes, and the late answer is dropped', async () => {
  let go; const slow = new Promise((r) => { go = r; });
  const p = await open(mapServices(), { slow });
  p.app.api = api(mapServices(), { slow });
  await p.type(`SITEDATA ${WORDS}`);
  await p.asked(/^Bring in/);
  await p.type('B', 'Y');
  await p.asked(/^Getting the ground from the US Geological Survey/);
  const before = JSON.stringify(p.app.project());
  await p.esc();
  assert.equal(p.said('cancel'), '*Cancel*');
  go();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(JSON.stringify(p.app.project()), before);
  assert.equal(p.runner.waiting(), null);
});

test('with no First Pass link it says why, and a drawing off the state grid asks for a place', async () => {
  const p = await commandPage();
  await p.type('SITEDATA');
  assert.match(p.said('error'), /come through the First Pass server/);
  const q = await open(mapServices());
  q.store.set({ project: { ...q.store.get().project, options: q.store.get().project.options.map((o) => ({ ...o, round: { ...o.round, center: { x: 5000, y: 5000 } } })) } }, 'load');
  await q.type('SITEDATA', 'H');
  assert.match(q.said('error'), /not a place in California/);
  assert.match(q.asks(), /^Enter an address, two roads that cross, a latitude and longitude, or \[Here\] <Here>:$/);
  await q.esc();
});

test('ctx.wait: words at the prompt, Enter does nothing, what is typed meanwhile answers the next question, ZOOM may run inside', async () => {
  const lines = [], prompts = []; let give, answer;
  const slow = { name: 'SLOW', aliases: [], async run(ctx) { const v = await ctx.wait(new Promise((r) => { give = r; }), 'Looking for it...'); answer = [v, await ctx.number({ text: 'How many', def: 1 })]; } };
  const inner = { name: 'INNER', aliases: [], transparent: true, async run(ctx) { answer = await ctx.text({ text: 'Inner' }); } };
  const r = createRunner({ commands: [slow, inner], io: { echo: (t, k) => lines.push([k, t]), prompt: (s) => prompts.push(s && s.line) } });
  r.submit('SLOW'); await tick();
  assert.equal(prompts.at(-1), 'Looking for it...');
  assert.equal(r.answer(''), false, 'Enter waits too');
  r.submit('7'); await tick();
  give('found'); await tick(); await tick();
  assert.deepEqual(answer, ['found', 7]);
  // The answer comes while another command asks inside it: that one is not disturbed, then the first goes on.
  r.submit('SLOW'); await tick();
  r.submit("'INNER"); await tick();
  give('late'); await tick();
  assert.match(prompts.at(-1), /Inner/);
  r.submit('x'); await tick(); await tick();
  assert.equal(answer, 'x');
  r.submit('3'); await tick(); await tick();
  assert.deepEqual(answer, ['late', 3]);
  // A promise that fails ends the command with its message, as any other error in a command does.
  r.submit('SLOW'); await tick();
  r.cancel(); await tick();
  assert.equal(r.waiting(), null);
});
