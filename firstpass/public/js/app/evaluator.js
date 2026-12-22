// evaluate() with a small cache and a stopwatch: the same roundabout, rules and lines give the same answer without working
// it out again (the Compare window asks for every option on every change), and each real run is timed for Check myself
// and the frame meter. Keyed by the roundabout's JSON text, so a copy of the same drawing is a cache hit too.
//
// Two workers keep the page's own thread for drawing. While a grip is dragged the page asks the first (app/eval-worker.js):
// ask() sends the newest shape, at most one at a time, and onReady() fires when its answer is in the cache. The second
// works out the answers with their truck turns, which take far longer: full() gives the quick answer at once and asks for
// the whole one, so a truck being steered never holds up a drag. Without a second worker they are worked out here, in a
// quiet moment.
//
//   const ev = createEvaluator(evaluate, { worker, trucks, onReady })
//   ev.run(round, rules, lines) -> result     ev.full(round, rules, lines) -> result     ev.peek(...)     ev.ask(...)
//   await ev.whole(round, rules, lines) -> result     the answer with its truck turns, however long they take
//   lines: the drawing's lines with a use (linesOf below): right of way, and truck paths
import { objectsOf } from '../engine/objects.js';

const QUIET_MS = 250;   // without a second worker, how long after the last ask the truck turns are worked out here

const lineLists = new WeakMap();
/** The project's lines that a roundabout is measured against, the same list while the objects are the same. */
export function linesOf(project) {
  const all = objectsOf(project);
  if (!all.length) return NONE;
  let list = lineLists.get(all);
  if (!list) { list = all.filter((o) => o.kind === 'line' && o.use); lineLists.set(all, list); }
  return list.length ? list : NONE;
}
const NONE = [];
const lineKeys = new WeakMap();
function linesKey(lines) {
  if (!lines || !lines.length) return '';
  let k = lineKeys.get(lines);
  if (k === undefined) { k = JSON.stringify(lines.map((o) => [o.id, o.name, o.use, !!o.closed, o.points])); lineKeys.set(lines, k); }
  return k;
}

export function createEvaluator(evaluate, { size = 24, now = () => performance.now(), worker = null, trucks = null, onReady = () => {} } = {}) {
  const cache = new Map();
  const times = [], workerTimes = [];
  let busy = null, next = null;
  const keyOf = (round, rules, lines) => `${JSON.stringify(round)}|${JSON.stringify(rules || {})}|${linesKey(lines)}`;
  const wholeKey = (key) => `${key}|trucks`;
  let waiters = [];   // whole()'s callers: { key, resolve, quick }
  const settle = () => { waiters = waiters.filter((w) => { const got = cache.get(w.key); if (!got && !lost.has(w.key)) return true; w.resolve(got || w.quick); return false; }); };
  const site = (lines, how) => ({ objects: lines || [], trucks: how });
  const keep = (list, v) => { list.push(v); if (list.length > 400) list.splice(0, list.length - 400); };
  const put = (key, res) => {
    cache.delete(key);
    cache.set(key, res);
    if (cache.size > 2 * size) cache.delete(cache.keys().next().value);
  };
  const hit = (key) => {
    const res = cache.get(key);
    if (res) { cache.delete(key); cache.set(key, res); }
    return res || null;
  };

  function send(job) {
    busy = job;
    try { worker.postMessage({ id: job.key, round: job.round, rules: job.rules || {}, site: site(job.lines, 'later') }); } catch { stopWorker(); }
  }
  function stopWorker() {
    if (worker) try { worker.terminate(); } catch { /* gone already */ }
    worker = null; busy = null; next = null;
  }
  if (worker) {
    worker.onmessage = (e) => {
      const { id, result, ms, error } = e.data || {};
      if (!error && result && id !== 'warm') { put(id, result); keep(workerTimes, ms); ev.workerMs = ms; }
      busy = null;
      if (next) { const j = next; next = null; if (!cache.has(j.key)) send(j); }
      onReady();
    };
    worker.onerror = () => { stopWorker(); onReady(); };
  }

  // ---- the truck turns: the newest asked for first, one at a time
  const waiting = new Map();
  let steering = null, quiet = 0;
  function pump() {
    if (steering || !waiting.size) return;
    const job = [...waiting.values()].pop();
    if (!trucks) {
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        waiting.delete(job.key);
        if (!cache.has(job.key)) put(job.key, evaluate(job.round, job.rules || {}, site(job.lines, true)));
        settle();
        onReady();
        pump();
      }, QUIET_MS);
      return;
    }
    waiting.delete(job.key);
    steering = job.key;
    try { trucks.postMessage({ id: job.key, round: job.round, rules: job.rules || {}, site: site(job.lines, true) }); } catch { stopTrucks(); pump(); }
  }
  function stopTrucks() {
    if (trucks) try { trucks.terminate(); } catch { /* gone already */ }
    trucks = null; steering = null;
  }
  if (trucks) {
    trucks.onmessage = (e) => {
      const { id, result, error } = e.data || {};
      // An answer that failed is kept as none, so the same one is not asked for again and again.
      if (id) { if (!error && result) put(id, result); else lost.add(id); }
      steering = null;
      settle();
      pump();
      onReady();
    };
    trucks.onerror = () => { const key = steering; stopTrucks(); if (key) lost.add(key); settle(); pump(); onReady(); };
  }
  const lost = new Set();

  const ev = {
    lastMs: 0,
    workerMs: 0,
    total: 0,      // every main-thread run's ms added up, so a frame can tell how long the work since the last one took
    times,
    workerTimes,
    /** The answer now without its truck turns, worked out here if it is not in the cache. */
    run(round, rules, lines) {
      if (!round) return null;
      const key = keyOf(round, rules, lines);
      const got = hit(key);
      if (got) return got;
      const t0 = now();
      const res = evaluate(round, rules || {}, site(lines, 'later'));
      ev.lastMs = now() - t0;
      ev.total += ev.lastMs;
      keep(times, ev.lastMs);
      put(key, res);
      return res;
    },
    /** The answer with its truck turns when they are known; else the quick one now, with the truck turns asked for. */
    full(round, rules, lines) {
      if (!round) return null;
      const key = wholeKey(keyOf(round, rules, lines));
      const got = hit(key);
      if (got) return got;
      const quick = ev.run(round, rules, lines);
      if (!quick.ok || quick.trucks || lost.has(key)) return quick;
      if (steering !== key) { waiting.delete(key); waiting.set(key, { key, round, rules, lines }); if (waiting.size > size) waiting.delete(waiting.keys().next().value); pump(); }
      return quick;
    },
    /** The answer with its truck turns, once they are worked out (the quick one when they cannot be). */
    whole(round, rules, lines) {
      const now1 = ev.full(round, rules, lines), key = wholeKey(keyOf(round, rules, lines));
      if (!now1 || !now1.ok || now1.trucks || lost.has(key)) return Promise.resolve(now1);
      return new Promise((resolve) => waiters.push({ key, resolve, quick: now1 }));
    },
    /** The quick answer if it is already known, or null. */
    peek(round, rules, lines) { return round ? hit(keyOf(round, rules, lines)) : null; },
    /** Asks the worker for this shape (the newest ask wins); without a worker it is worked out here at once. */
    ask(round, rules, lines) {
      if (!round) return;
      const key = keyOf(round, rules, lines);
      if (cache.has(key)) return;
      if (!worker) { ev.run(round, rules, lines); return; }
      const job = { key, round, rules, lines };
      if (busy) { if (busy.key !== key) next = job; return; }
      send(job);
    },
    /** Gives the worker a first shape to work out, so its first answer during a drag is not a cold start. */
    warm(round, rules) { if (worker && !busy && round) send({ key: 'warm', round, rules }); },
    /** True while the worker can take asks. */
    async: () => !!worker,
    /** True while truck turns are still being worked out. */
    steering: () => !!steering || waiting.size > 0,
    clear() { cache.clear(); lost.clear(); },
  };
  return ev;
}

/** p50, p90 and p99 of a list of numbers (ms), or null when it is empty. */
export function percentiles(list) {
  if (!list || !list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  return { n: s.length, p50: q(0.5), p90: q(0.9), p99: q(0.99) };
}
