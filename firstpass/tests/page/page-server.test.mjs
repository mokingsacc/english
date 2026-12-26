// The page's commands, changes and undo against the real server code (src/worker) in one process: what a command draws is
// saved, one U takes a whole command back on the server and one REDO puts it back whole, a command's own Undo takes back
// one step, another of her windows and Claude's changes meet hers, and what is drawn while the server is away is kept in
// order, taken back if she takes it back, and sent when the server answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commandPage, make, tick } from './command-page.mjs';
import { setup } from '../worker/helpers.mjs';
import { createApi } from '../../public/js/app/api.js';
import worker from '../../src/worker/index.js';

const BASE = 'https://fp.test';

/** A server with Alice's project on it, and pages of hers on it. away: true, no request gets through. */
async function withServer(run) {
  const t = await setup();
  const project = await t.newProject();
  const net = { away: false, sent: [] };
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url), headers = { ...(init.headers || {}), 'X-Key': t.alice.key };
    net.sent.push(`${init.method || 'GET'} ${u.pathname}`);
    if (net.away) throw new TypeError('no network');
    if (net.answers) { const a = net.answers(u, init); if (a) return a; }   // something else answers in the server's place
    if (net.first) { const f = net.first; net.first = null; await f(u); }   // what happens at the server a moment before this arrives
    const res = await worker.fetch(new Request(url, { method: init.method, headers, body: init.body }), t.env, t.ctx);
    if (net.lost) { net.lost = false; throw new TypeError('the answer was lost'); }   // done there, never heard here
    return res;
  };
  const pages = [];
  const open = async (more = {}) => {
    const p = await commandPage({ api: { ...createApi({ base: BASE }), hasKey: () => true }, project: project.id, ...more });
    assert.equal(p.app.sync.mode(), 'server');
    pages.push(p);
    return p;
  };
  const saved = async () => (await t.call('GET', `/api/projects/${project.id}`)).json.project;
  try { await run({ t, net, open, saved, project }); } finally { for (const p of pages) p.app.sync.stop(); globalThis.fetch = before; }
}
const ids = (p) => (p.objects || []).map((o) => o.id);
const settle = async (p) => { for (let i = 0; i < 6; i++) { await tick(); await p.app.sync.settle(); } };

test('LINE saves its pieces as one command: one U takes all of them back on the server, one REDO puts them back', async () => {
  await withServer(async ({ open, saved }) => {
    const p = await open();
    await p.type('L 6638000,1987000 @100,0 @0,50', '');
    await settle(p);
    assert.equal((await saved()).objects.length, p.objects().length);
    const drawn = ids(await saved());
    assert.ok(drawn.length >= 1);
    await p.type('CIRCLE 6638100,1987100 25');
    await settle(p);
    assert.equal(ids(await saved()).length, drawn.length + 1);
    await p.type('U');
    await settle(p);
    assert.deepEqual(ids(await saved()), drawn, 'the circle went, the lines stayed');
    await p.type('U');
    await settle(p);
    assert.deepEqual(ids(await saved()), []);
    assert.deepEqual(p.objects(), []);
    await p.type('REDO');
    await settle(p);
    assert.deepEqual(ids(await saved()), drawn);
    await p.type('REDO');
    await settle(p);
    assert.equal(ids(await saved()).length, drawn.length + 1);
    await p.type('REDO');
    await settle(p);
    assert.match(p.said('error'), /nothing to redo/i);
  });
});

test('a command that needs many changes is one U: 150 copies go to the server in parts and come back off together', async () => {
  await withServer(async ({ open, saved, t, project }) => {
    const p = await open();
    const items = Array.from({ length: 150 }, (_, i) => p.app.op.addObject(make.point('P1', 6638000 + i, 1987000, i % 7)));
    for (const o of items) { delete o.object.id; delete o.object.name; }
    const r = p.app.changeAll(items, 'Added 150 points');
    assert.ok(r.ok, r.error);
    await settle(p);
    assert.equal(ids(await saved()).length, 150);
    const rows = t.db.prepare('SELECT COUNT(*) AS n FROM changes WHERE project_id = ?').get(project.id).n;
    assert.ok(rows >= 1, `${rows} changes`);
    const u = await p.app.sync.undo();
    assert.ok(u.ok, u.error);
    await settle(p);
    assert.deepEqual(ids(await saved()), []);
    const back = await p.app.sync.redo();
    assert.ok(back.ok, back.error);
    await settle(p);
    assert.equal(ids(await saved()).length, 150);
  });
});

test('PEDIT\'s own Undo takes back its last step on the server, and U afterwards the whole command', async () => {
  await withServer(async ({ open, saved }) => {
    const p = await open();
    await p.type('PL 6638000,1987000 @100,0 @0,50', '');
    await settle(p);
    const id = p.objects()[0].id;
    await p.type(`PE ${id}`);
    await p.type('C');
    await settle(p);
    assert.equal((await saved()).objects[0].closed, true);
    await p.type('R');
    await settle(p);
    const reversed = (await saved()).objects[0].points[0];
    await p.type('U');
    await settle(p);
    assert.notDeepEqual((await saved()).objects[0].points[0], reversed, 'Reverse went');
    assert.equal((await saved()).objects[0].closed, true, 'Close stayed');
    await p.type('');
    await p.type('U');
    await settle(p);
    assert.equal((await saved()).objects[0].closed, false);
    assert.equal((await saved()).objects.length, 1);
  });
});

test('Claude\'s change comes in with its name; U takes back the newest change, whoever made it, and says so', async () => {
  await withServer(async ({ open, saved, t, project }) => {
    const p = await open();
    await p.type('CIRCLE 6638100,1987100 25');
    await settle(p);
    const r = await t.tool('change_option', { project: project.id, option: 'A', changes: [{ path: 'icd', value: 140 }], reason: 'a wider circle' });
    assert.ok(!r.isError, r.summary);
    await p.app.sync.poll();
    assert.equal(p.app.round().icd, 140);
    assert.match(p.said('claude'), /^Claude: /);
    await p.type('U');
    await settle(p);
    assert.match(p.said('done'), /^Undid Claude's change: /);
    assert.equal((await saved()).options[0].round.icd, project.options[0].round.icd);
    assert.equal(ids(await saved()).length, 1, 'the circle stays');
  });
});

test('drawn while the server is away: kept, taken back in order, and sent when it answers; nothing arrives twice', async () => {
  await withServer(async ({ open, saved, net }) => {
    const p = await open();
    net.away = true;
    await p.type('CIRCLE 6638100,1987100 25');
    await p.type('CIRCLE 6638200,1987100 30');
    await settle(p);
    assert.equal(p.objects().length, 2);
    assert.match(p.store.get().net.text, /^Offline: 2 changes not saved yet\./);
    await p.type('U');
    await settle(p);
    assert.equal(p.objects().length, 1);
    assert.match(p.said('done'), /had not been saved yet/);
    assert.match(p.app.sync.holds(), /^1 change to this project is not saved yet/);
    net.away = false;
    await settle(p);
    assert.deepEqual((await saved()).objects.map((o) => o.radius), [25]);
    assert.equal(p.app.sync.holds(), null);
    // The change arrives but its answer is lost: sent again with the same id, it is not drawn twice.
    net.lost = true;
    await p.type('CIRCLE 6638300,1987100 35');
    await settle(p);
    await settle(p);
    assert.deepEqual((await saved()).objects.map((o) => o.radius), [25, 35]);
    // The same, but she takes it back while the page still thinks it never arrived: it goes there too.
    net.lost = true;
    await p.type('CIRCLE 6638400,1987100 40');
    await tick(); await tick(); await tick();
    net.away = true;
    await settle(p);
    await p.type('U');
    net.away = false;
    await settle(p);
    assert.deepEqual((await saved()).objects.map((o) => o.radius), [25, 35]);
    assert.deepEqual(p.objects().map((o) => o.radius), [25, 35]);
  });
});

test('another project cannot be opened over changes that are not saved yet', async () => {
  await withServer(async ({ open, net, t }) => {
    const other = await t.newProject({ sample: true, name: 'Other' });
    const p = await open();
    net.away = true;
    await p.type('CIRCLE 6638100,1987100 25');
    await settle(p);
    net.away = false;
    // The server answers again: opening waits for the change to be saved, then goes.
    const r = await p.app.sync.open(other.id);
    assert.ok(r.ok, r.error);
    assert.equal(p.app.project().id, other.id);
    net.away = true;
    await p.type('CIRCLE 6638100,1987100 25');
    const no = await p.app.sync.open(other.id);
    assert.equal(no.ok, false);
    assert.match(no.error, /not saved yet|cannot be reached|could not be reached/);
    assert.equal(p.objects().length, 1, 'the circle is still here');
  });
});

test('saving goes on after Ctrl+S with everything saved, and after SAVE typed twice', async () => {
  await withServer(async ({ open, saved }) => {
    const p = await open();
    await p.type('ICD 140');
    await settle(p);
    await p.type('QSAVE', 'QSAVE');
    assert.match(p.said(), /All changes saved\.$/);
    await p.type('ICD 150', 'CIRCLE 6638100,1987100 25');
    await settle(p);
    const s = await saved();
    assert.equal(s.options[0].round.icd, 150);
    assert.deepEqual(ids(s), ['C1']);
  });
});

test('a server that stumbles loses nothing: a fault, too many requests, a refusal page of the network', async () => {
  const json = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json' } }), page = (status) => new Response('<html>Blocked by policy</html>', { status, headers: { 'Content-Type': 'text/html' } });
  for (const [name, answer] of [['fault', () => json(500, 'Something went wrong on the server.')], ['too many', () => page(429)], ['forbidden', () => page(403)], ['not found', () => page(404)], ['bad gateway', () => page(502)]]) {
    await withServer(async ({ net, open, saved }) => {
      const p = await open();
      net.answers = answer;
      await p.type('ICD 144', 'CIRCLE 6638100,1987100 25');
      await settle(p);
      assert.equal(p.app.sync.waiting(), 2, `${name}: both wait`);
      assert.equal(p.store.get().net.state, 'offline');
      assert.equal(p.app.round().icd, 144, `${name}: the drawing keeps it`);
      assert.ok(!p.lines.some(([, t]) => /^Not saved/.test(t)), name);
      if (name === 'fault') {
        for (let i = 0; i < 4; i++) await p.app.sync.flush();
        assert.equal(p.lines.filter(([, t]) => /^The server fails at saving "Inscribed circle diameter.* Keep this page open: 2 changes not saved yet\./.test(t)).length, 1, 'said once');
        assert.match(p.store.get().net.text, /^The server has a problem: 2 changes not saved yet\. Keep this page open\./);
      }
      net.answers = null;
      await settle(p);
      const s = await saved();
      assert.equal(s.options[0].round.icd, 144, name);
      assert.deepEqual(ids(s), ['C1'], name);
      assert.equal(p.store.get().net.text, 'All changes saved.');
    });
  }
});

test('Claude and she add something at the same moment: hers takes another id, and what she does next stays on hers', async () => {
  const claudes = (t, project) => t.tool('add_objects', { project: project.id, reason: 'curb', objects: [{ kind: 'line', name: 'Claude line', points: [[1000, 1000], [1100, 1000]] }] });
  const bothThere = async ({ p, saved }) => {
    await settle(p);
    await p.app.sync.poll();
    await settle(p);
    const s = await saved(), of = (name) => s.objects.find((o) => o.name === name);
    assert.deepEqual(of('Claude line').points.map((q) => [q.x, q.y]), [[1000, 1000], [1100, 1000]], 'hers never moved the other one');
    assert.deepEqual(s.objects.find((o) => o.id === 'L2').points.map((q) => [q.x, q.y]), [[2000, 2500], [2050, 2500]]);
    assert.deepEqual(p.objects(), s.objects);
    assert.ok(p.lines.some(([, text]) => /^Claude: /.test(text)), `the other change is named: ${p.lines.slice(-8).map((l) => l[1]).join(' | ')}`);
    assert.ok(!p.lines.some(([, text]) => /^Not saved/.test(text)));
  };
  // Offline while Claude adds one.
  await withServer(async ({ t, net, open, saved, project }) => {
    const p = await open();
    net.away = true;
    await p.type('LINE', '#2000,2000', '@50,0', '', 'MOVE', 'L1', '', '0,0', '@0,500');
    await settle(p);
    await claudes(t, project);
    net.away = false;
    await bothThere({ p, saved });
    // An option added on both sides: the one on screen stays hers, and so does what she sets in it.
    net.away = true;
    await p.type('OPTION');
    await settle(p);
    await p.type('ICD 177');
    await settle(p);
    await t.tool('add_option', { project: project.id, reason: 'try' });
    net.away = false;
    await settle(p);
    const s = await saved();
    assert.deepEqual(s.options.map((o) => [o.id, o.round.icd]), [['A', 130], ['B', 130], ['C', 177]]);
    assert.equal(p.store.get().optionId, 'C');
    assert.equal(p.app.option().name, 'Option C');
    assert.ok(p.lines.some(([, text]) => text === 'Another Option B was added at the same moment, so yours is Option C.'));
    assert.equal((await t.rows('SELECT summary FROM changes ORDER BY seq DESC LIMIT 2'))[1].summary, 'Added Option C as a copy of Option A');
  });
  // On a line that is slow: Claude's arrives a moment before hers, and hers is refused under that id. MOVE, which holds L1 by
  // then, is stopped, since L1 is now the other one; run again it moves hers.
  await withServer(async ({ t, net, open, saved, project }) => {
    const p = await open();
    let arrived; const slow = new Promise((r) => { arrived = r; });
    net.first = async () => { await slow; await claudes(t, project); };
    await p.type('LINE', '#2000,2000', '@50,0', '', 'MOVE', 'L1', '', '0,0');
    assert.ok(p.app.runner.waiting(), 'MOVE asks where to');
    arrived();
    await settle(p);
    assert.equal(p.app.runner.waiting(), null, 'MOVE was stopped');
    assert.ok(p.lines.some(([, text]) => /^The command was stopped, since something was added/.test(text)));
    await p.type('MOVE', 'L2', '', '0,0', '@0,500');
    await bothThere({ p, saved });
  });
});

test('Claude removes the option a command is asking about: the command stops, and her answer changes no other option', async () => {
  await withServer(async ({ t, open, saved, project }) => {
    const p = await open();
    await p.type('OPTION');
    await settle(p);
    await p.type('ICD');
    assert.ok(p.asks());
    await t.tool('edit_project', { project: project.id, remove: ['B'], reason: 'not needed' });
    await p.app.sync.poll();
    await settle(p);
    assert.equal(p.store.get().optionId, 'A');
    assert.equal(p.asks(), null);
    assert.ok(p.lines.some(([, text]) => text === 'The command was stopped, since the option it was working on was removed. Run it again.'));
    await p.type('150');
    await settle(p);
    assert.deepEqual((await saved()).options.map((o) => o.round.icd), [130]);
  });
});

test('changes made offline each keep the drawing they were made on: the second is not laid over what Claude changed meanwhile', async () => {
  await withServer(async ({ t, net, open, saved, project }) => {
    const p = await open();
    net.away = true;
    await p.type('ICD 140');
    await settle(p);
    await p.type('ICD 145');
    await settle(p);
    p.app.change([{ op: 'set', option: 'A', path: 'circWidth', value: 20 }]);
    await settle(p);
    await t.tool('change_option', { project: project.id, option: 'A', changes: [{ path: 'circWidth', value: 17 }], reason: 'narrower' });
    net.away = false;
    await settle(p);
    const r = (await saved()).options[0].round;
    assert.equal(r.icd, 145, 'her own two changes of one value do not clash with each other');
    assert.equal(r.circWidth, 17);
    assert.ok(p.lines.some(([k, text]) => k === 'error' && /^Not saved: That part was changed meanwhile/.test(text)));
    assert.equal(p.app.round().circWidth, 17);
    // What she does now, having seen it, is hers to do.
    p.app.change([{ op: 'set', option: 'A', path: 'circWidth', value: 20 }]);
    await settle(p);
    assert.equal((await saved()).options[0].round.circWidth, 20);
  });
});

test('she makes the very change Claude made a moment before: the page has it too', async () => {
  await withServer(async ({ t, net, open, saved, project }) => {
    const p = await open();
    net.first = () => t.tool('change_option', { project: project.id, option: 'A', changes: [{ path: 'icd', value: 150 }], reason: 'larger' });
    await p.type('ICD 150');
    await settle(p);
    assert.equal((await saved()).options[0].round.icd, 150);
    assert.equal(p.app.round().icd, 150);
  });
});
