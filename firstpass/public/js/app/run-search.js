// Runs one search for a design (engine/search.js) from its start to its answers, letting the worker it runs in breathe between
// rounds so that it can be stopped. The Find a Design window (app/search-worker.js) and the chat (app/asks/design.js) use it.
//   const got = await runSearch(problem, ms, { tell, stopped, count })
//     tell({ tried, kept, best }, part)   after each round, part: how much of the time is gone (0 to 1)
//     got: { tried, answers: [{ round, ok, broken: [limit words], result }] }
import { createSearch } from '../engine/search.js';
import { limitWords } from '../engine/limits.js';

const breathe = () => new Promise((r) => setTimeout(r));

export async function runSearch(problem, ms, { tell = () => {}, stopped = () => false, count = 4 } = {}) {
  const s = createSearch(problem), t0 = performance.now(), names = new Map(problem.round.legs.map((L) => [L.id, L.name]));
  while (!stopped() && !s.done() && performance.now() - t0 < ms) { tell(s.next(), Math.min(0.92, (0.92 * (performance.now() - t0)) / ms)); await breathe(); }
  // The best one, bettered value by value to the last step.
  s.finish();
  const t1 = performance.now();
  while (!s.settled() && performance.now() - t1 < Math.min(6000, ms / 3)) { tell(s.next(), 0.95); await breathe(); }
  return { tried: s.tried(), answers: s.answers(count).map((a) => ({ round: a.round, ok: a.ok, broken: a.broken.map((l) => limitWords(l, names)), result: a.result })) };
}
