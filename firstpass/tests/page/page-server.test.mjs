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
