// evaluate() with a small cache and a stopwatch: the same roundabout, rules and lines give the same answer without working
// it out again (the Compare window asks for every option on every change), and each real run is timed for Check myself
// and the frame meter. Keyed by the roundabout's JSON text, so a copy of the same drawing is a cache hit too.
//
// Two workers keep the page's own thread for drawing. While a grip is dragged the page asks the first (app/eval-worker.js):
// ask() sends the newest shape, at most one at a time, and onReady() fires when its answer is in the cache. The second
// works out the whole answers, with their truck turns and the surface set in the ground, which take far longer: full()
// gives the quick answer at once and asks for the whole one, so a truck being steered never holds up a drag. Without a
// second worker they are worked out here, in a quiet moment.
//
//   const ev = createEvaluator(evaluate, { worker, trucks, onReady })
//   ev.run(round, rules, lines) -> result     ev.full(round, rules, lines) -> result     ev.peek(...)     ev.ask(...)
//   await ev.whole(round, rules, lines) -> result     the whole answer, however long it takes
//   lines: what a design is measured against (linesOf below): the right of way, truck paths, and the ground
import { objectsOf } from '../engine/objects.js';
import { groundOf } from '../engine/ground.js';

const QUIET_MS = 250;   // without a second worker, how long after the last ask the whole answer is worked out here

const lineLists = new WeakMap();
/** What a roundabout is measured against: the lines with a use, then the ground; the same list while the objects are the same. */
export function linesOf(project) {
  const all = objectsOf(project);
  if (!all.length) return NONE;
  let list = lineLists.get(all);
  if (!list) { const ground = groundOf(all); list = all.filter((o) => (o.kind === 'line' && o.use) || o === ground); lineLists.set(all, list); }
  return list.length ? list : NONE;
}
const NONE = [];
const isGround = (o) => o.kind === 'surface';
const quickly = new WeakMap();
/** The list without the ground, which the quick answers do not need. */
export function withoutGround(lines) {
  if (!lines || !lines.some(isGround)) return lines || NONE;
  let q = quickly.get(lines);
  if (!q) { q = lines.filter((o) => !isGround(o)); quickly.set(lines, q); }
  return q;
}
const keys = new WeakMap();
/** What an object is as text, so a copy of the same drawing has the same key; a surface's thousands of points as a number. */
function keyOfObject(o) {
  let k = keys.get(o);
  if (k === undefined) { k = JSON.stringify([o.id, o.name, o.use, !!o.closed, o.points]); if (isGround(o)) k = `${o.id}#${k.length}.${hash(k)}`; keys.set(o, k); }
  return k;
}
/** What a list of lines holds as one short text, the same for a copy of the same drawing. */
export const linesKey = (lines) => (lines || NONE).map(keyOfObject).join(',');
/** A text as one number (cyrb53, 53 bits). */
export function hash(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

export function createEvaluator(evaluate, { size = 24, now = () => performance.now(), worker = null, trucks = null, onReady = () => {} } = {}) {
  const cache = new Map();
  const times = [], workerTimes = [];
  let busy = null, next = null;
  const keyOf = (round, rules, lines) => `${JSON.stringify(round)}|${JSON.stringify(rules || {})}|${linesKey(withoutGround(lines))}`;
  const wholeKey = (key, lines) => `${key}|whole|${linesKey((lines || NONE).filter(isGround))}`;
  let waiters = [];   // whole()'s callers: { key, resolve, quick }
  const settle = () => { waiters = waiters.filter((w) => { const got = cache.get(w.key); if (!got && !lost.has(w.key)) return true; w.resolve(got || w.quick); return false; }); };
  const quick = (lines) => ({ objects: withoutGround(lines), trucks: 'later', grading: 'later' });
  const whole = (lines) => ({ objects: lines || NONE, trucks: true, grading: true });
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
    try { worker.postMessage({ id: job.key, round: job.round, rules: job.rules || {}, site: quick(job.lines) }); } catch { stopWorker(); }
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

  // ---- the whole answers: the newest asked for first, one at a time
  const waiting = new Map();
  let steering = null, quiet = 0;
  function pump() {
    if (steering || !waiting.size) return;
    const job = [...waiting.values()].pop();
    if (!trucks) {
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        waiting.delete(job.key);
        if (!cache.has(job.key)) put(job.key, evaluate(job.round, job.rules || {}, whole(job.lines)));
        settle();
        onReady();
        pump();
      }, QUIET_MS);
      return;
    }
    waiting.delete(job.key);
    steering = job.key;
    try { trucks.postMessage({ id: job.key, round: job.round, rules: job.rules || {}, site: { ...whole(job.lines), objects: withoutGround(job.lines) }, ground: groundFor(job.lines) }); } catch { stopTrucks(); pump(); }
  }
  // A ground of thousands of points goes to the worker once, and by its key after that (app/eval-worker.js).
  const sent = createShelf();
  function groundFor(lines) {
    const ground = (lines || NONE).find(isGround);
    if (!ground) return null;
    const key = keyOfObject(ground);
    if (sent.get(key)) return { key };
    sent.put(key, true);
    return { key, surface: ground };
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
    /** The answer now, without its truck turns and its surface, worked out here if it is not in the cache. */
    run(round, rules, lines) {
      if (!round) return null;
      const key = keyOf(round, rules, lines);
      const got = hit(key);
      if (got) return got;
      const t0 = now();
      const res = evaluate(round, rules || {}, quick(lines));
      ev.lastMs = now() - t0;
      ev.total += ev.lastMs;
      keep(times, ev.lastMs);
      put(key, res);
      return res;
    },
    /** The whole answer when it is known; else the quick one now, with the whole one asked for. */
    full(round, rules, lines) {
      if (!round) return null;
      const key = wholeKey(keyOf(round, rules, lines), lines);
      const got = hit(key);
      if (got) return got;
      const now1 = ev.run(round, rules, lines);
      if (!now1.ok || lost.has(key)) return now1;
      if (steering !== key) { waiting.delete(key); waiting.set(key, { key, round, rules, lines }); if (waiting.size > size) waiting.delete(waiting.keys().next().value); pump(); }
      return now1;
    },
    /** The whole answer, once it is worked out (the quick one when it cannot be). */
    whole(round, rules, lines) {
      const now1 = ev.full(round, rules, lines), key = wholeKey(keyOf(round, rules, lines), lines);
      if (!now1 || !now1.ok || cache.get(key) === now1 || lost.has(key)) return Promise.resolve(now1);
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
    /** True while a whole answer is still being worked out. */
    steering: () => !!steering || waiting.size > 0,
    clear() { cache.clear(); lost.clear(); },
  };
  return ev;
}

/** A shelf of the last few things by key. The page and its worker keep one each and fill them alike, so each knows what the other has. */
export function createShelf(most = 4) {
  const kept = new Map();
  return { get: (key) => kept.get(key), put(key, v) { kept.set(key, v); if (kept.size > most) kept.delete(kept.keys().next().value); } };
}

/** p50, p90 and p99 of a list of numbers (ms), or null when it is empty. */
export function percentiles(list) {
  if (!list || !list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  return { n: s.length, p50: q(0.5), p90: q(0.9), p99: q(0.99) };
}
