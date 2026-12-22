// The worker that runs evaluate off the page's main thread, so the drawing keeps up with the mouse: it answers each
// { id, round, rules, site } with { id, result, ms } (or { id, error }). app/evaluator.js starts two of them: one for the
// shape under a dragged grip, one for the truck turns, which take longer.
import { evaluate } from '../engine/index.js';

self.onmessage = (e) => {
  const { id, round, rules, site } = e.data || {};
  const t0 = performance.now();
  let result;
  try { result = evaluate(round, rules || {}, site || {}); } catch (err) { self.postMessage({ id, error: err && err.message ? err.message : String(err) }); return; }
  self.postMessage({ id, result, ms: performance.now() - t0 });
};
