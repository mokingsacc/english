// The worker that runs evaluate off the page's main thread, so the drawing keeps up with the mouse: it answers each
// { id, round, rules, site, ground } with { id, result, ms } (or { id, error }). app/evaluator.js starts two of them: one
// for the shape under a dragged grip, one for the whole answers, with truck turns and the surface, which take longer.
// ground: { key, surface } the first time a ground is needed and { key } after that: its thousands of points come once.
import { evaluate } from '../engine/index.js';
import { createShelf } from './evaluator.js';

const grounds = createShelf();

self.onmessage = (e) => {
  const { id, round, rules, site, ground } = e.data || {};
  const t0 = performance.now();
  if (ground && ground.surface) grounds.put(ground.key, ground.surface);
  const surface = ground ? grounds.get(ground.key) : null;
  let result;
  try { result = evaluate(round, rules || {}, { ...site, objects: [...((site && site.objects) || []), ...(surface ? [surface] : [])] }); } catch (err) { self.postMessage({ id, error: err && err.message ? err.message : String(err) }); return; }
  self.postMessage({ id, result, ms: performance.now() - t0 });
};
