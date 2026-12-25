// The page's side of the jobs the chat asks for (app/asks.js) with a made-up server and worker, and the jobs themselves where
// the server's tests (tests/worker/asks.test.mjs) do not go: commands on a copy of the drawing, and what is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAsks, JOB_MS } from '../../public/js/app/asks.js';
import { workOut } from '../../public/js/app/asks/index.js';
import { RUNNABLE } from '../../public/js/app/asks/commands.js';
import { COMMANDS } from '../../public/js/commands/index.js';
import { sampleProject } from '../../public/js/app/sample.js';

const tick = () => new Promise((r) => setImmediate(r));
/** A server with a list of answers to nextAsk, and a worker that answers what it is told to. */
function rig({ asks = [], work = (job) => ({ did: job.kind }), take = () => true, project = { ok: true, data: { project: { id: 'p1', seq: 7 } } } } = {}) {
  const log = [], echoes = [], timers = [], workers = [];
  let now = 0, waiting = null;
  const clock = { now: () => now, setTimeout: (f, ms) => { const t = { f, at: now + ms }; timers.push(t); return t; }, clearTimeout: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); } };
  const api = {
    nextAsk: () => { log.push('next'); const a = asks.shift(); if (a) return Promise.resolve(a.status ? a : { ok: true, data: { ask: a } }); return new Promise((r) => { waiting = r; }); },
    takeAsk: async (id) => { log.push(`take ${id}`); return { ok: true, data: { ask: take(id) ? { id, project: 'p1', kind: 'checks', args: {}, ...api.asked[id] } : null } }; },
    getProject: async () => project, projectAt: async (id, seq) => ({ ok: true, data: { project: { id, seq, was: true } } }),
    answerAsk: async (id, body) => { log.push(`answer ${id} ${JSON.stringify(body)}`); return { ok: true, status: 200 }; }, asked: {},
  };
  const makeWorker = () => { const w = { ended: false, terminate() { w.ended = true; }, postMessage(m) { w.got = m; Promise.resolve(work(m)).then((a) => { if (a !== undefined && w.onmessage) w.onmessage({ data: a instanceof Error ? { id: m.id, error: a.message } : { id: m.id, answer: a } }); }); } }; workers.push(w); return w; };
  const asksOf = createAsks({ api, echo: (t, k) => echoes.push([t, k]), makeWorker, clock, draw: async (svg, px) => ({ type: 'image/png', data: `${svg}!`, w: px.w }) });
  return { asks: asksOf, api, log, echoes, workers, more: (a) => { const w = waiting; waiting = null; w({ ok: true, data: { ask: a } }); },
    run: async (n = 20) => { for (let i = 0; i < n; i++) await tick(); }, pass: async (ms) => { now += ms; for (const t of timers.filter((x) => x.at <= now)) { timers.splice(timers.indexOf(t), 1); t.f(); } await tick(); await tick(); } };
}

test('a job is taken, worked out on the server\'s drawing, answered with its change number, and named in the history', async () => {
  const r = rig({ asks: [{ id: 'a1', kind: 'checks' }] });
  r.asks.start();
  await r.run();
  assert.deepEqual(r.log, ['next', 'take a1', 'next', 'answer a1 {"answer":{"did":"checks","seq":7}}']);
  assert.deepEqual(r.echoes, [['Working out every check, truck turn and grade for Claude.', 'claude']]);
  assert.deepEqual(r.workers[0].got.project, { id: 'p1', seq: 7 });
  // The drawing before a change is fetched for a job that compares with it; the same worker does the next job.
  r.api.asked.a2 = { kind: 'impact', args: { since: 3 } };
  r.more({ id: 'a2', kind: 'impact' });
  await r.run();
  assert.equal(r.workers.length, 1);
  assert.deepEqual(r.workers[0].got.before, { id: 'p1', seq: 3, was: true });
  // A picture is drawn by the page and goes without its SVG.
  const p = rig({ asks: [{ id: 'a3', kind: 'picture' }], work: () => ({ svg: '<svg>', px: { w: 10, h: 5 }, scale: 2 }) });
  p.asks.start();
  await p.run();
  assert.equal(p.log.at(-1), 'answer a3 {"answer":{"px":{"w":10,"h":5},"scale":2,"image":{"type":"image/png","data":"<svg>!","w":10},"seq":7}}');
});

test('a job another page took is left; one that fails or hangs is answered in words; a server that is away is tried again', async () => {
  const other = rig({ asks: [{ id: 'a1', kind: 'checks' }], take: () => false });
  other.asks.start();
  await other.run();
  assert.deepEqual(other.log, ['next', 'take a1', 'next']);
  assert.deepEqual(other.echoes, []);

  const bad = rig({ asks: [{ id: 'a1', kind: 'checks' }], work: () => new Error('There is no option Q.') });
  bad.asks.start();
  await bad.run();
  assert.equal(bad.log.at(-1), 'answer a1 {"error":"There is no option Q."}');

  const hung = rig({ asks: [{ id: 'a1', kind: 'design' }], work: () => undefined });
  hung.asks.start();
  await hung.run();
  await hung.pass(JOB_MS + 1);
  await hung.run();
  assert.match(hung.log.at(-1), /^answer a1 \{"error":"That took too long/);
  assert.equal(hung.workers[0].ended, true);

  const away = rig({ asks: [{ ok: false, status: 502, offline: true }, { ok: false, status: 502, offline: true }] });
  away.asks.start();
  await away.run();
  assert.equal(away.log.length, 1, 'it waits before it asks again');
  await away.pass(3001);
  assert.equal(away.log.length, 2);
  await away.pass(3001);
  assert.equal(away.log.length, 2, 'longer the second time');
  await away.pass(3001);
  assert.equal(away.log.length, 3);
  // No key, or a server from before this: it stops asking.
  const old = rig({ asks: [{ ok: false, status: 404 }] });
  old.asks.start();
  await old.run();
  await old.pass(60_000);
  assert.equal(old.log.length, 1);
});

const project = () => ({ ...sampleProject(), id: 'p_1', seq: 0 });
const run = (lines, p = project()) => workOut({ kind: 'commands', project: p, args: { option: 'A', lines } });

test('commands: what they change comes back as ops, all of it or none', async () => {
  const p = project(), { x, y } = p.options[0].round.center, before = JSON.stringify(p);
  const got = await run([`LINE ${x},${y} @100,0 @0,50`, '', `MOVE L1`, '', '0,0', '10,0', `COPY L1@${x + 60},${y} `, '', '0,0', '0,20', '']);
  assert.equal(got.wrong, null, JSON.stringify(got.wrong));
  assert.equal(JSON.stringify(p), before, 'the drawing it was given is left as it was');
  assert.ok(got.parts.flat().every((o) => typeof o.op === 'string'));
  assert.deepEqual(got.words.length, 3);
  // Enter with nothing running does not run the last command again.
  const twice = await run([`POINT ${x},${y}`, '', '', '', '']);
  assert.equal(twice.parts.flat().filter((o) => o.op === 'add_object').length, 1);
  for (const [lines, why] of [[['NEW'], /new_project starts one/], [['IMPORT'], /takes a file from her computer/], [['U'], /undo takes back/], [['LINE 1,1', 'LAYER'], /./]]) {
    const w = await run(lines);
    assert.ok(w.wrong && why.test(w.wrong.why), JSON.stringify(w.wrong));
    assert.deepEqual(w.parts, []);
  }
});

test('commands: every command is either run here or says what to do instead', async () => {
  const names = new Set(RUNNABLE.map((c) => c.name));
  for (const c of COMMANDS.filter((q) => !q.hidden && !names.has(q.name))) {
    const w = await run([c.name]);
    assert.match(w.wrong.why, new RegExp(`^${c.name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')} is not run from here: .+\\.$`), c.name);
  }
  // None of those it does run opens a window or leaves an error behind when it is only started and answered with Enter.
  for (const c of RUNNABLE) {
    const w = await run([c.name, '', '', '', '', '']);
    assert.ok(!/opens a window/.test(JSON.stringify(w)), `${c.name}: ${JSON.stringify(w.wrong)}`);
  }
});

test('Check myself: whether the page listens, and a job of its own that goes nowhere', async () => {
  const r = rig({ work: (job) => workOut(job) });
  assert.equal(r.asks.state(), 'off');
  r.asks.start();
  await r.run();
  assert.equal(r.asks.state(), 'on');
  assert.equal(typeof await r.asks.test(project()), 'number');
  assert.equal(r.workers[0].got.kind, 'checks');
  assert.deepEqual(r.log, ['next'], 'nothing is sent to the server');
  assert.deepEqual(r.echoes, []);
  const hung = rig({ asks: [{ id: 'a1', kind: 'design' }], work: () => undefined });
  hung.asks.start();
  await hung.run();
  assert.equal(hung.asks.state(), 'busy');
  const away = rig({ asks: [{ ok: false, status: 502, offline: true }] });
  away.asks.start();
  await away.run();
  assert.equal(away.asks.state(), 'away');
  await assert.rejects(rig({ work: () => new Error('It broke.') }).asks.test(project()), /It broke/);
});

test('an unknown job says the page is an older version', async () => {
  await assert.rejects(() => workOut({ kind: 'paint', project: project(), args: {} }), /older version/);
});

test('an object typed with the place it is picked at: the right end is trimmed, and the place is no matter where only the object counts', async () => {
  const p = project(), { x, y } = p.options[0].round.center, X = (d) => `${x + d},${y}`;
  const base = [`LINE ${X(0)} @100,0`, '', `LINE ${x + 40},${y - 20} @0,40`, ''];
  const left = await run([...base, 'TRIM', `L1@${X(10)}`, '']), right = await run([...base, 'TRIM', `L1@${X(90)}`, '']);
  for (const g of [left, right]) assert.equal(g.wrong, null, JSON.stringify(g.wrong));
  const ends = (g) => { const q = g.parts.flat().filter((o) => o.op !== 'add_object' && JSON.stringify(o).includes('L1')).at(-1); return JSON.stringify(q); };
  assert.notEqual(ends(left), ends(right));
  const e = await run([...base, `ERASE L1@${X(50)}`, '']);
  assert.deepEqual(e.parts.flat().at(-1), { op: 'remove_object', object: 'L1' });
});
