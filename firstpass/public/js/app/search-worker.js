// The worker behind Find a Design (engine/search.js): it is started for one search and answers as it goes.
//   in:  { problem, ms }     the search, and how long to look, in thousandths of a second        { stop: true } to end it early
//   out: { type: 'step', tried, kept, best, part }  after each round: how many shapes, whether the best keeps every limit,
//        the best so far, and how much of the time is gone (0 to 1)
//        { type: 'done', tried, answers: [{ round, ok, broken: [limit words], result }] }      { type: 'error', error }
import { createSearch } from '../engine/search.js';
import { limitWords } from '../engine/limits.js';

let stop = false;
const breathe = () => new Promise((r) => setTimeout(r));

self.onmessage = async (e) => {
  const { problem, ms, stop: end } = e.data || {};
  if (end) { stop = true; return; }
  try {
    const s = createSearch(problem), t0 = performance.now(), names = new Map(problem.round.legs.map((L) => [L.id, L.name]));
    let told = 0;
    const tell = (r, part) => { const now = performance.now(); if (now - told < 120 && part < 1) return; told = now; self.postMessage({ type: 'step', tried: r.tried, kept: r.kept, best: r.best, part }); };
    while (!stop && !s.done() && performance.now() - t0 < ms) { tell(s.next(), Math.min(0.92, (0.92 * (performance.now() - t0)) / ms)); await breathe(); }
    // The best one, bettered value by value to the last step.
    s.finish();
    const t1 = performance.now();
    while (!s.settled() && performance.now() - t1 < Math.min(6000, ms / 3)) { tell(s.next(), 0.95); await breathe(); }
    self.postMessage({ type: 'done', tried: s.tried(), answers: s.answers(4).map((a) => ({ round: a.round, ok: a.ok, broken: a.broken.map((l) => limitWords(l, names)), result: a.result })) });
  } catch (err) { self.postMessage({ type: 'error', error: (err && err.message) || String(err) }); }
};
