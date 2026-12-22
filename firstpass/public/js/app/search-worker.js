// The worker behind Find a Design (app/run-search.js): it is started for one search and answers as it goes.
//   in:  { problem, ms }     the search, and how long to look, in thousandths of a second        { stop: true } to end it early
//   out: { type: 'step', tried, kept, best, part }  after each round: how many shapes, whether the best keeps every limit,
//        the best so far, and how much of the time is gone (0 to 1)
//        { type: 'done', tried, answers: [{ round, ok, broken: [limit words], result }] }      { type: 'error', error }
import { runSearch } from './run-search.js';

let stop = false, told = 0;

self.onmessage = async (e) => {
  const { problem, ms, stop: end } = e.data || {};
  if (end) { stop = true; return; }
  const tell = (r, part) => { const now = performance.now(); if (now - told < 120) return; told = now; self.postMessage({ type: 'step', tried: r.tried, kept: r.kept, best: r.best, part }); };
  try { self.postMessage({ type: 'done', ...(await runSearch(problem, ms, { tell, stopped: () => stop })) }); } catch (err) { self.postMessage({ type: 'error', error: (err && err.message) || String(err) }); }
};
