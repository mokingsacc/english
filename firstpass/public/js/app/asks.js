// Does the chat's jobs while First Pass is open (docs/design.md, "Her page works for the chat"). It waits at the server for one (a
// long poll, so a job arrives within about a second, also in a tab she is not looking at), takes it, has it worked out in a
// worker of its own (app/ask-worker.js, the jobs are app/asks/) and sends the answer. Nothing on her page changes but one line
// in the command history: what a job makes comes back through the server, as a named change of Claude's she can undo.
//   const asks = createAsks({ api, echo });  asks.start();  asks.stop()
//   asks.state() -> 'off' | 'on' | 'busy' | 'away' (the server did not answer the last time)     await asks.test(project) -> ms, for Check myself
// Several jobs at once wait for each other here, taken already, so the calls that made them know a page has them.
export const WAIT_S = 20;                          // how long the server holds each question open
export const JOB_MS = 90_000;                      // a job that runs longer is stopped
const IDLE_MS = 5 * 60_000, SOON_MS = 1000;        // the worker is let go after so long with nothing to do
const BACK_OFF = [3000, 6000, 12000, 30000];       // between tries while the server does not answer
const SAYS = { checks: 'Working out every check, truck turn and grade for Claude.', impact: 'Working out for Claude what a change affects.', design: 'Looking for a design for Claude.',
  commands: 'Working out commands for Claude.', picture: 'Drawing a picture of the plan for Claude.' };
const STOPPED = 'That took too long on her computer, so it was stopped. Ask for less at once.';

const realClock = { now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t) };
const pageWorker = () => new Worker(new URL('./ask-worker.js', import.meta.url), { type: 'module' });

export function createAsks({ api, echo = () => {}, makeWorker = pageWorker, draw = toPicture, clock = realClock }) {
  let stopped = true, on = 'off', doing = 0, worker = null, idle = 0, line = Promise.resolve(), n = 0;
  const pause = (ms) => new Promise((r) => clock.setTimeout(r, ms));

  function letGo() { clock.clearTimeout(idle); if (worker) worker.terminate(); worker = null; }

  /** One job in the worker: its answer, or an Error in words for the chat. */
  function work(job) {
    return new Promise((resolve, reject) => {
      clock.clearTimeout(idle);
      if (!worker) worker = makeWorker();
      const id = ++n, w = worker;
      const end = (f, v) => { clock.clearTimeout(limit); w.onmessage = w.onerror = null; if (worker === w) idle = clock.setTimeout(letGo, IDLE_MS); f(v); };
      const limit = clock.setTimeout(() => { letGo(); end(reject, new Error(STOPPED)); }, JOB_MS);
      w.onmessage = (e) => { const m = e.data || {}; if (m.id === id) end(m.error == null ? resolve : reject, m.error == null ? m.answer : new Error(m.error)); };
      w.onerror = (e) => { letGo(); end(reject, new Error(`Her page could not work that out (${(e && e.message) || 'its worker stopped'}).`)); };
      w.postMessage({ id, ...job });
    });
  }

  /** The drawing a job is about as the server has it, and how it was before a change when the job compares with that. */
  async function drawings(ask) {
    const now = await api.getProject(ask.project), since = ask.args.since;
    if (!now.ok) throw new Error(now.error);
    if (since == null) return { project: now.data.project };
    const was = await api.projectAt(ask.project, since);
    if (!was.ok) throw new Error(was.error);
    return { project: now.data.project, before: was.data.project };
  }

  async function one(ask) {
    let body;
    doing++;
    try {
      const d = await drawings(ask), { svg, ...answer } = await work({ kind: ask.kind, args: ask.args, ...d });
      if (svg) answer.image = await draw(svg, answer.px);
      body = { answer: { ...answer, seq: d.project.seq } };
    } catch (e) { body = { error: (e && e.message) || String(e) }; }
    doing--;
    const r = await api.answerAsk(ask.id, body);
    if (r.status === 413) await api.answerAsk(ask.id, { error: 'The answer is too large to send. Ask for less at once.' });
  }

  async function loop() {
    for (let tries = 0; !stopped;) {
      const t0 = clock.now(), r = await api.nextAsk(WAIT_S);
      if (stopped) return;
      on = !r.offline && (r.status === 401 || r.status === 404) ? 'off' : r.ok ? 'on' : 'away';
      if (on === 'off') return;                             // no key, or a server from before this
      if (!r.ok) { await pause(BACK_OFF[Math.min(tries++, BACK_OFF.length - 1)]); continue; }
      tries = 0;
      const ask = r.data && r.data.ask;
      if (!ask) { if (clock.now() - t0 < SOON_MS) await pause(SOON_MS); continue; }
      const got = await api.takeAsk(ask.id);
      if (!got.ok) { await pause(SOON_MS); continue; }
      if (!got.data.ask) continue;                          // another page of hers has it
      if (SAYS[ask.kind]) echo(SAYS[ask.kind], 'claude');
      line = line.then(() => one(got.data.ask)).catch(() => {});
    }
  }

  return {
    start() { if (stopped) { stopped = false; on = 'on'; loop(); } },
    stop() { stopped = true; on = 'off'; letGo(); },
    state: () => (doing && on === 'on' ? 'busy' : on),
    /** A job of its own, worked out as the chat's are but sent nowhere: how long it took, or an Error in words. */
    test(project) {
      const t0 = clock.now(), done = line.then(() => work({ kind: 'checks', args: { options: project.options.slice(0, 1).map((o) => o.id) }, project })).then(() => clock.now() - t0);
      line = done.catch(() => {});
      return done;
    },
  };
}

// A chat's tool answers hold about 150,000 characters; a picture grows by a third when it is written as text.
const MOST = 98_000;
const TRIES = [[1, 'image/png'], [1, 'image/webp', 0.92], [1, 'image/webp', 0.8], [0.8, 'image/webp', 0.75], [0.65, 'image/jpeg', 0.7]];

/** An SVG drawn as a picture of w by h dots, as sharp as fits: { type, data: base64, w, h }. */
export async function toPicture(svg, { w, h }) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('Her browser could not draw the picture.')); img.src = url; });
    let got = null;
    for (const [k, type, quality] of TRIES) {
      const c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, type, quality));
      if (!blob) continue;
      got = { blob, w: c.width, h: c.height };
      if (blob.size <= MOST) break;
    }
    if (!got) throw new Error('Her browser could not draw the picture.');
    const bytes = new Uint8Array(await got.blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { type: got.blob.type, data: btoa(s), w: got.w, h: got.h };
  } finally { URL.revokeObjectURL(url); }
}
