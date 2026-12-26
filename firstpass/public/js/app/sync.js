// Changes, undo and the poll. change(ops) applies the ops on the page at once (app/ops.js) and sends them to
// POST /api/projects/:id/changes; the answer's project (the server's whole copy) replaces the page's. Changes wait in
// an outbox while the server cannot be reached and go, in order, when it answers again (each has an id, so a resend
// is never applied twice). After any change, and while the page is visible, the poll asks for changes since the newest
// one it has seen; changes made through Claude (or another window) come in as named lines in the command history and
// the drawing updates without a reload. The poll runs every 1.5 s for two minutes after her last input or the last
// change, then every 5 s, then every 15 s after ten quiet minutes; any input, the window's focus, the tab showing again,
// or a poll that brings a change puts it back to 1.5 s at once. A hidden tab does not poll. An answer that is not
// First Pass's (api.js counts it as no server) never stops saving or polling: both always carry on. While an undo or
// redo waits for its answer the poll waits too, and its id is counted as hers before it is sent, so her own undo never
// shows early or comes back named as another window's change.
//
// One U takes back a whole command, however many changes it made (their ids say which command and which step of it,
// api.js newChangeId): undo() the newest command, undo({ step }) one step of the one that runs. REDO puts it back whole.
//
// With no key, or no server when the page opened, everything stays on the page: change and undo work on a local
// history, and the status bar says the changes are not being saved.
//   const sync = createSync({ api, store, echo });  await sync.start();  sync.change(ops, summary, { step });  sync.undo()
//   sync.active() on her input; sync.wake() when the window gets focus or shows again
import { applyOps, applyNamed, takenIds, freeId, renameIds, sameDrawing, describe, stepWords, OpRefused, OPS_PER_CHANGE } from './ops.js';
import { newChangeId, commandOf, stepOf, inGroup, NOT_FIRST_PASS } from './api.js';
import { sampleProject } from './sample.js';
import { currentOption } from './store.js';
import { keepSelection } from './selection.js';
import { firstMoments, withStep } from './moments.js';

export const POLL_MS = 1500, POLL_QUIET_MS = 5000, POLL_AWAY_MS = 15000;
export const QUIET_AFTER_MS = 2 * 60 * 1000, AWAY_AFTER_MS = 10 * 60 * 1000;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** Faults of the server at one change before she is told, and the most changes of her own a request names. */
const FAULTS = 5, OWN_MAX = 500;
const selKey = (kind, id) => `${kind === 'object' ? 'obj' : 'leg'}:${id}`;
const BROKEN = 'The server\'s answer was not complete. Try again.';
const NONE = 'There is nothing to undo.';
const UNREACHED = 'Undo needs the server, and it cannot be reached just now.';
// An answer that came from something else on the network (api.js NOT_FIRST_PASS): her status bar says what it may be.
const SIGN_IN = 'A sign-in page on this network may be in the way.';
const GONE = 'This project was deleted in another window, so changes to it are not saved. OPEN opens another, or puts it back from Deleted Projects.';
const notOurs = (r) => !!r && r.error === NOT_FIRST_PASS;

/** How long the poll waits when her last input or the last change was `quietMs` ago. */
export function pollDelay(quietMs) {
  return quietMs < QUIET_AFTER_MS ? POLL_MS : quietMs < AWAY_AFTER_MS ? POLL_QUIET_MS : POLL_AWAY_MS;
}

const realClock = { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (t) => clearTimeout(t) };

export function createSync({ api, store, echo = () => {}, onProject = () => {}, onStop = () => {}, doc = globalThis.document, clock = realClock }) {
  let mode = 'local';
  let confirmed = null;            // the server's copy, as last answered
  let seen = 0;                    // the newest change seq the history has shown
  // [{ id, ops, summary, words, base }] not yet answered, base the change of the server's copy each was made on; { id, words, takeBack } see undo()
  const outbox = [];
  let own = [];                    // the changes of hers the server took since the oldest base, which a waiting one never clashes with
  const mine = new Set();          // change ids sent from this page
  let localUndo = [];              // with no server: [{ id, before, after, words, ops }]
  let redos = [];                  // what REDO puts back, the newest last: { changes: [...] } never saved, or { seqs: [...] } the server's undos
  let flushing = null, timer = 0, dueAt = 0, stopped = false, polling = false;
  let undoing = 0;                 // undos and redos waiting for their answer
  let gone = false;                // the project was deleted elsewhere while it is open here
  let lastActive = clock.now();    // her last input, or the last change made by anyone

  const net = (state, text) => {
    const cur = store.get().net;
    if (cur.state !== state || cur.text !== text) store.set({ net: { state, text } }, 'net');
  };
  const savedText = () => 'All changes saved.';
  function deleted() { if (!gone) { gone = true; echo(GONE, 'error'); } net('local', GONE); }
  const pid = () => (confirmed ? confirmed.id : null);

  /** step: what the change was ({ words, who, group }), kept as a moment to measure from (moments.js). view: the option on screen and the selection when an id of theirs changed. */
  function setProject(project, why, step = null, view = null) {
    const st = { ...store.get(), ...view };
    const ids = new Set(project.options.map((o) => o.id));
    const optionId = ids.has(st.optionId) ? st.optionId : project.options[0].id;
    const selection = keepSelection(st.selection, project, optionId);
    const moments = why === 'load' ? firstMoments(project) : step && st.project ? withStep(st.moments, st.project, project, step, clock.now()) : st.moments;
    // A design only being shown stays while the one under it is as it was.
    const under = (p) => { const o = p && p.options.find((x) => x.id === optionId); return o ? JSON.stringify(o.round) : ''; };
    const preview = st.preview && st.optionId === optionId && under(st.project) === under(project) ? st.preview : null;
    store.set({ project, optionId, selection, moments, preview }, why);
    onProject(project, why);
    if (why !== 'load' && st.optionId && st.optionId !== optionId) onStop('the option it was working on was removed');
  }

  function goLocal(project, text) {
    mode = 'local';
    setProject(project, 'load');
    net('local', text);
  }

  /** Opens the project named in the link, her newest one, or a new sample; local when there is no key or server. */
  async function start({ projectId = null, optionId = null } = {}) {
    if (optionId) store.set({ optionId }, 'option');
    if (!api.hasKey()) return goLocal(sampleProject(), 'Not saved: there is no key. Open First Pass from your link to save changes.');
    const away = 'Not saved: the server cannot be reached. Reload when it is back.';
    let got = projectId ? await api.getProject(projectId) : null;
    if (got && got.offline) return goLocal(sampleProject(), away);
    if (!got || !got.ok || !projectOf(got)) {
      if (got && !got.ok && got.status !== 404) echo(got.error, 'error');
      if (got && got.status === 404) echo('That project is not one of yours, so your newest project is open instead.', 'note');
      const list = await api.listProjects();
      if (list.offline) return goLocal(sampleProject(), away);
      if (!list.ok || !list.data || !Array.isArray(list.data.projects)) { const why = list.error || BROKEN; echo(why, 'error'); return goLocal(sampleProject(), `Not saved: ${why}`); }
      let id = list.data.projects[0] && list.data.projects[0].id;
      if (!id) {
        const made = await api.createProject({ sample: true });
        if (made.offline) return goLocal(sampleProject(), away);
        if (!made.ok || !projectOf(made)) { const why = made.error || BROKEN; echo(why, 'error'); return goLocal(sampleProject(), `Not saved: ${why}`); }
        id = made.data.project.id;
      }
      got = await api.getProject(id);
      if (got.offline) return goLocal(sampleProject(), away);
      if (!got.ok || !projectOf(got)) { const why = got.error || BROKEN; echo(why, 'error'); return goLocal(sampleProject(), `Not saved: ${why}`); }
    }
    mode = 'server';
    confirmed = got.data.project;
    seen = confirmed.seq;
    setProject(confirmed, 'load');
    net('saved', savedText());
    lastActive = clock.now();
    schedule();
    return got.data;
  }

  /** The project in an answer, or null when the answer has none (it is then not used). */
  function projectOf(r) {
    const p = r && r.data && r.data.project;
    return p && typeof p === 'object' && Array.isArray(p.options) && p.options.length ? p : null;
  }

  /**
   * Applies ops on the page now and sends them. Answers { ok, nothing?, error? } at once; saving goes on behind. More
   * ops than the server takes in one change are refused here, before anything shows (callers with many use
   * app.changeAll, which cuts them into changes the server takes). step: the command and the step of it that made the
   * change (api.js newGroup), so one undo takes back all of them.
   */
  function change(ops, summary, { step = null } = {}) {
    if (Array.isArray(ops) && ops.length > OPS_PER_CHANGE) return { ok: false, error: `Nothing was changed: that is ${ops.length} changes in one step, and one step holds at most ${OPS_PER_CHANGE}.` };
    const before = store.get().project;
    let after;
    try { ({ doc: after, ops } = applyNamed(before, ops)); } catch (e) {
      if (e instanceof OpRefused) return { ok: false, error: e.message };
      throw e;
    }
    if (sameDrawing(before, after)) return { ok: true, nothing: true };
    const words = summary || describe(before, ops), id = newChangeId(step), made = { words, who: 'user', group: commandOf(id) };
    redos = [];
    if (mode === 'local') {
      localUndo.push({ id, before, after, words, ops });
      if (localUndo.length > 500) localUndo.shift();
      setProject(after, 'change', made);
      return { ok: true, summary: words };
    }
    outbox.push({ id, ops, summary: summary || null, words, base: confirmed.seq });
    lastActive = clock.now();
    setProject(after, 'change', made);
    flush();
    return { ok: true, summary: words };
  }

  /**
   * The page's copy: the server's, with the changes still waiting applied on top (a waiting change that no longer applies is
   * dropped and said). When Claude or another window added something under an id that a waiting change of hers gives (both drew
   * an L3), hers gets another id, in that change and in all that follow it, so none of them lands on the other one.
   */
  function rebase(step = null) {
    const { optionId, selection } = store.get(), view = { optionId, selection };
    let doc = confirmed, renamed = false;
    for (let i = 0; i < outbox.length; i++) {
      if (outbox[i].takeBack) continue;
      for (const t of takenIds(doc, outbox[i].ops)) {
        const later = outbox.slice(i).filter((e) => !e.takeBack), to = freeId(doc, later.flatMap((e) => e.ops), t);
        for (const e of later) {
          e.ops = renameIds(e.ops, t, to);
          if (t.kind === 'option') for (const k of ['summary', 'words']) if (e[k]) e[k] = e[k].split(`Option ${t.id} `).join(`Option ${to} `);
        }
        if (t.kind === 'option') echo(`Another Option ${t.id} was added at the same moment, so yours is Option ${to}.`, 'note');
        renamed = true;
        const old = selKey(t.kind, t.id);
        if (t.kind === 'option') { if (view.optionId === t.id) view.optionId = to; } else view.selection = view.selection.map((k) => (k === old ? selKey(t.kind, to) : k));
      }
      try { doc = { ...applyOps(doc, outbox[i].ops), id: confirmed.id, seq: confirmed.seq }; } catch (e) {
        echo(`Not saved: ${outbox[i].words}. ${e.message}`, 'error');
        outbox.splice(i--, 1);
      }
    }
    setProject(doc, 'sync', step, view);
    if (renamed) onStop('something was added to the drawing at the same moment');
  }

  function flush() {
    if (flushing || mode !== 'server' || !outbox.length) return flushing;   // (with nothing to send it would end before it is noted here)
    flushing = (async () => {
      try {
        while (outbox.length && !stopped) {
          const e = outbox[0];
          net('saving', `Saving ${plural(outbox.length, 'change')}...`);
          mine.add(e.id);
          const r = e.takeBack ? await api.undo(pid(), { group: e.takeBack, id: e.id })
            : await api.postChange(pid(), { ops: e.ops, ...(e.summary ? { summary: e.summary } : {}), base_seq: e.base, ...(own.length && e.base < confirmed.seq ? { own } : {}), id: e.id });
          e.tried = true;
          if (r.offline) {
            // The server answers but fails at this change, time after time: it is kept and tried on, and she is told.
            if (r.fault && (e.faults = (e.faults || 0) + 1) === FAULTS) echo(`The server fails at saving "${e.words}" and tries again every few seconds. Keep this page open: ${plural(outbox.length, 'change')} not saved yet. If it goes on, use Report a problem.`, 'error');
            net('offline', `${e.faults >= FAULTS ? 'The server has a problem' : 'Offline'}: ${plural(outbox.length, 'change')} not saved yet. ${notOurs(r) ? SIGN_IN : e.faults >= FAULTS ? 'Keep this page open.' : 'They are sent when the server answers.'}`);
            break;
          }
          if (!r.ok && r.status !== 404 && !e.takeBack && (e.renamed || 0) < 5) {
            // Refused since someone added the same id a moment before: hers takes another and goes again.
            await refetch();
            if (takenIds(confirmed, e.ops).length) { e.renamed = (e.renamed || 0) + 1; e.id = newChangeId(stepOf(e.id)); rebase(); continue; }
          }
          outbox.shift();
          if (r.ok) {
            const d = r.data;
            const p = projectOf(r);
            if (d && !d.nothing && p) {
              if (d.seq === seen + 1) seen = d.seq;
              took(d.seq, d.change && d.change.batch_id);
              confirmed = p;
            } else if (d && d.nothing && d.seq !== confirmed.seq) await refetch();   // someone else made the same change a moment before
          } else if (!e.takeBack) {
            if (r.status === 404) deleted();
            else echo(`Not saved: ${r.error}`, 'error');
          }
          rebase();
        }
      } catch (e) {
        // Something broke while saving: the change stays in the outbox and goes with the next try.
        echo(`Saving stopped for a moment (${(e && e.message) || e}). It tries again by itself.`, 'error');
      } finally {
        flushing = null;
        if (!outbox.length && !gone) net('saved', savedText());
        schedule(outbox.length ? POLL_MS * 2 : 50);
      }
    })();
    return flushing;
  }

  /** The server took a change of hers as number seq. What waits was made on the drawing before it: with nothing of anyone else's in
   * between it may count as made on this one, else it keeps its base, so a clash with the other's change is found. */
  function took(seq, id) {
    const next = seq === confirmed.seq + 1;
    let older = false;
    for (const e of outbox) { if (next && e.base === confirmed.seq) e.base = seq; else if (e.base < seq) older = true; }
    own = older ? [...own, id].slice(-OWN_MAX) : [];
  }

  /** The server's copy as it is now. What others changed is told by the poll, which asks from the last change she has seen. */
  async function refetch() {
    const got = await api.getProject(pid());
    const p = projectOf(got);
    if (got.ok && p && p.seq >= confirmed.seq) confirmed = p;
  }

  const hidden = () => !!doc && doc.visibilityState === 'hidden';

  /** The next tick in ms (the poll's pace when not given). A hidden tab with nothing to save waits for wake(). */
  function schedule(ms) {
    clock.clearTimeout(timer);
    timer = 0;
    if (stopped || mode !== 'server' || (gone && !outbox.length)) return;
    if (hidden() && !outbox.length) return;
    const wait = ms === undefined ? pollDelay(clock.now() - lastActive) : ms;
    dueAt = clock.now() + wait;
    timer = clock.setTimeout(tick, wait);
  }

  async function tick() {
    timer = 0;
    if (outbox.length) {
      try { await flush(); } catch { /* flush schedules the next tick itself, whatever happens */ }
      return;
    }
    try {
      if (!hidden()) await poll();
    } catch (e) {
      // A broken answer never stops the poll: the next one is asked for as usual.
      void e;
    } finally {
      if (!timer && !flushing) schedule();
    }
  }

  /** Her input (a click, a key, the wheel): the poll goes back to its quick pace at once. */
  function active() {
    const now = clock.now();
    lastActive = now;
    if (timer && dueAt - now > POLL_MS) schedule(POLL_MS);
  }

  /** The window got focus or the tab shows again: ask the server now. */
  function wake() {
    lastActive = clock.now();
    if (!flushing && !polling) schedule(30);
  }

  /** Asks for changes since the newest one seen; takes the server's project when something is new. */
  async function poll() {
    if (mode !== 'server' || polling || flushing || undoing || outbox.length) return;
    polling = true;
    try {
      const r = await api.poll(pid(), seen);
      if (r.offline) { net('offline', notOurs(r) ? `Offline: ${SIGN_IN} Changes are not saved until the server answers.` : 'Offline: the server cannot be reached. Changes are not being saved until it answers.'); return; }
      if (r.status === 404) { deleted(); return; }
      if (!r.ok) { if (r.status === 400) echo(r.error, 'error'); return; }
      const d = r.data;
      if (!d || typeof d !== 'object' || !Number.isFinite(d.seq)) return;
      if (store.get().net.state === 'offline') net('saved', savedText());
      const fresh = projectOf(r);
      if (!fresh) { seen = d.seq; return; }
      const news = (Array.isArray(d.changes) ? d.changes : []).filter((c) => c && !mine.has(c.batch_id));
      for (const c of news) {
        const who = c.actor === 'claude' ? 'Claude' : 'Changed in another window';
        const opt = optionOf(c, fresh);
        echo(`${who}: ${c.summary}${opt ? `, on ${opt}` : ''}.`, c.actor === 'claude' ? 'claude' : 'note');
      }
      if (d.reset) echo('The drawing was brought up to date with the server.', 'note');
      if (d.seq > seen) lastActive = clock.now();   // something changed: the poll keeps its quick pace
      seen = d.seq;
      if (outbox.length || flushing) return;
      if (!confirmed || fresh.seq >= confirmed.seq) {
        confirmed = fresh;
        if (!sameDrawing(store.get().project, fresh) || store.get().project.seq !== fresh.seq) setProject(fresh, 'remote', stepOfAll(news));
      }
    } finally {
      polling = false;
    }
  }

  function optionOf(c, project) {
    const ids = [...new Set((c.ops || []).map((o) => (typeof o.option === 'string' ? o.option : o.option && o.option.id)).filter(Boolean))];
    if (ids.length !== 1 || project.options.length < 2) return null;
    const o = project.options.find((x) => x.id === ids[0]);
    return o ? o.name : `Option ${ids[0]}`;
  }

  /** Takes the newest changes off the end of a list: a step's when one is given, else those of the newest change's command. */
  function takeLast(list, step) {
    const last = list[list.length - 1], group = step || (last && commandOf(last.id));
    if (!last || last.takeBack || (step && !inGroup(last.id, step))) return [];
    let i = list.length - 1;
    while (i > 0 && group && inGroup(list[i - 1].id, group)) i--;
    return list.splice(i);
  }

  /** Takes back the newest change, hers or Claude's, with the rest of the command that made it; step: only that step of a command. */
  async function undo({ step = null } = {}) {
    if (mode === 'local') {
      const gone = takeLast(localUndo, step);
      if (!gone.length) return { ok: false, error: NONE };
      redos.push({ changes: gone });
      const words = undidWords('user', gone[gone.length - 1].words, gone.length);
      setProject(gone[0].before, 'undo', { words });
      return { ok: true, summary: words };
    }
    if (outbox.length && store.get().net.state === 'offline') {
      const gone = takeLast(outbox, step);
      if (!gone.length) return { ok: false, error: UNREACHED };
      redos.push({ changes: gone });
      // One that was sent with no answer may have arrived all the same: it is taken back there too, when the server answers.
      for (const e of gone) if (e.tried) outbox.push({ id: newChangeId(), words: `Undo: ${e.words}`, takeBack: e.id });
      const words = undidWords('user', gone[gone.length - 1].words, gone.length);
      rebase({ words });
      return { ok: true, summary: `${words} (it had not been saved yet)` };
    }
    if (flushing) await flushing;
    const seqs = [];
    let first = null, count = 0, ask = step ? { group: step } : {};
    for (;;) {
      const r = await sendUndo(ask), got = afterUndo(r, 'undo');
      if (!got.ok) { if (!first) return got; echo(got.error, 'error'); break; }
      const u = r.data && r.data.undone;
      first = first || { ...got, words: u && typeof u.summary === 'string' ? u.summary : '' };
      if (got.seq) seqs.push(got.seq);
      count += (u && u.count) || 1;
      if (!u || !u.more) break;
      ask = { group: u.more };       // too large to take back in one change: the rest of it
    }
    if (seqs.length) redos.push({ seqs });
    // The answer names the change that went (undone: {seq, actor, summary}); an older server leaves it out.
    return first.words ? { ok: true, summary: undidWords(first.actor, first.words, count), actor: first.actor } : { ok: true, summary: first.summary };
  }

  async function redo() {
    const back = redos.pop();
    if (!back) return { ok: false, error: 'There is nothing to redo.' };
    if (back.changes) {
      const last = back.changes[back.changes.length - 1], words = `Redo: ${stepWords(last.words, back.changes.length)}`;
      if (mode === 'local') { localUndo.push(...back.changes); setProject(last.after, 'redo', { words }); return { ok: true, summary: words }; }
      // New ids: the server may know the old ones as changes it has taken back.
      for (const e of back.changes) outbox.push({ id: newChangeId(stepOf(e.id)), ops: e.ops, summary: e.summary, words: e.words, base: confirmed.seq });
      rebase({ words });
      flush();
      return { ok: true, summary: words };
    }
    if (flushing) await flushing;
    let got = null;
    while (back.seqs.length) {
      const r = await sendUndo({ seq: back.seqs[back.seqs.length - 1] });
      got = afterUndo(r, 'redo');
      if (!got.ok) { if (r.offline) redos.push(back); return got; }
      back.seqs.pop();
    }
    return { ok: true, summary: got.summary };
  }

  /** Waits until every change has been sent, or the server cannot be reached. */
  async function settle() {
    if (mode !== 'server') return;
    if (outbox.length && !flushing) flush();
    if (flushing) await flushing;
  }

  /** Sends an undo or redo, counted as hers before it goes; the poll waits until its answer is in. */
  async function sendUndo(body) {
    const id = newChangeId();
    mine.add(id);
    undoing++;
    try { return await api.undo(pid(), { ...body, id }); } finally { undoing--; }
  }

  /** Takes in the server's answer to an undo or a redo (why): { ok, seq, summary, actor } or { ok: false, error }. */
  function afterUndo(r, why) {
    if (r.offline) { net('offline', `Offline: ${why} needs the server. Try again when it answers.`); return { ok: false, error: why === 'undo' ? UNREACHED : 'Redo needs the server, and it cannot be reached just now.' }; }
    if (!r.ok) return { ok: false, error: r.error };
    const d = r.data;
    if (d && d.nothing) return { ok: true, summary: d.summary };
    const p = projectOf(r);
    if (!d || !d.change || !p) return { ok: false, error: BROKEN };
    mine.add(d.change.batch_id);
    if (d.seq === seen + 1) seen = d.seq;
    confirmed = p;
    lastActive = clock.now();
    setProject(confirmed, why, { words: d.change.summary, group: null });
    schedule(50);
    return { ok: true, seq: d.seq, summary: d.change.summary, actor: d.undone ? d.undone.actor : 'user' };
  }

  /** Why this project cannot be left now: changes that are not saved yet would be lost. Null when it can. */
  function holds() {
    if (!outbox.length) return null;
    const one = outbox.length === 1;
    return `${plural(outbox.length, 'change')} to this project ${one ? 'is' : 'are'} not saved yet, and opening another would lose ${one ? 'it' : 'them'}. Try again when the status bar says "${savedText()}"`;
  }

  /** Opens another of her projects (OPEN, NEW). Never while a change here is still waiting to be saved. */
  async function open(id) {
    if (mode !== 'server') return { ok: false, error: 'Opening projects needs the server. Open First Pass from your link.' };
    await settle();
    if (holds()) return { ok: false, error: holds() };
    const got = await api.getProject(id);
    if (!got.ok || !projectOf(got)) return { ok: false, error: got.error || BROKEN };
    if (holds()) return { ok: false, error: holds() };   // made while the other project was on its way
    gone = false;
    confirmed = got.data.project;
    seen = confirmed.seq;
    redos = [];
    store.set({ selection: [], optionId: confirmed.options[0].id }, 'option');
    setProject(confirmed, 'load');
    net('saved', savedText());
    schedule();
    return { ok: true, project: confirmed };
  }

  /** Back to a fresh sample on the page (NEW with no server). */
  function resetLocal() {
    localUndo = []; redos = [];
    setProject(sampleProject(), 'load');
  }

  if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') wake(); });

  return {
    start, change, undo, redo, poll, flush, open, settle, holds, resetLocal, active, wake,
    mode: () => mode,
    waiting: () => outbox.length,
    projectId: pid,
    /** Shows a project that is not kept anywhere: its changes stay on this page (app/unseen.js). */
    show(project) { localUndo = []; redos = []; goLocal(project, ''); },
    /** What was changed on this page alone and not taken back, in order: [{ ops, words }]. */
    made: () => localUndo.map(({ ops, words }) => ({ ops, words })),
    /** When the next tick is due, in ms from now (null when none is waiting). */
    nextIn: () => (timer ? dueAt - clock.now() : null),
    stop() { stopped = true; clock.clearTimeout(timer); timer = 0; },
    option: () => currentOption(store.get()),
  };
}

/** Changes made elsewhere, as one step to measure from: whose they were, and the newest one's words. */
function stepOfAll(changes) {
  const last = changes[changes.length - 1];
  return last ? { words: stepWords(last.summary, changes.length), who: changes.some((c) => c.actor === 'claude') ? 'claude' : 'user' } : null;
}

/** The line for an undo: whose change went, what it was, and how many others of its command went with it. */
export function undidWords(actor, summary, n = 1) {
  const what = String(summary || '').replace(/^(Undo|Redo): /, '');
  return `${actor === 'claude' ? 'Undid Claude\'s change' : 'Undid your change'}: ${stepWords(what, n)}`;
}
