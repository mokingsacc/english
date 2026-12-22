// A search for a design from the chat, as Find a Design makes it (engine/search.js): shapes that keep every check and every limit,
// best at one thing.
//   args: { option, rules: the limits to hold, { id: value }, on top of the project's own, vary, each, goal, standard, seconds }
//   -> { tried, answers: [{ round, ok, broken: [words], changed: [words], view: designView }] }
import { inputsChanged } from '../../engine/impact.js';
import { linesOf } from '../evaluator.js';
import { runSearch } from '../run-search.js';
import { designView } from '../tell.js';

export async function design({ project, args }) {
  const o = project.options.find((x) => x.id === args.option);
  if (!o) throw new Error(`There is no option ${args.option} in this project now.`);
  const rules = { ...(project.rules || {}), ...(args.rules || {}) }, lines = linesOf(project), { vary, each = false, goal = 'closest', standard = true } = args;
  const got = await runSearch({ round: o.round, rules, lines, vary, each, goal, standard }, args.seconds * 1000, { count: 3 });
  const was = { round: o.round, rules, lines };
  return { tried: got.tried, answers: got.answers.map((a) => ({ round: a.round, ok: a.ok, broken: a.broken, changed: inputsChanged(was, { ...was, round: a.round }).map((i) => i.text), view: designView(a.result, a.round, rules) })) };
}
