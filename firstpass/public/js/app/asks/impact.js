// What a change does to an option (engine/impact.js), with its truck turns and earthwork: the option as it stands against
// itself in the drawing as it was (before), or against another option of the same drawing.
//   args: { option, against?: another option's id, all?: every figure, those that stay the same too, title? }
//   -> { text, lines: [the report], inputs: [what was changed], checks: [{ title, before, after }], better, worse }
import { impactOf, impactLines } from '../../engine/impact.js';
import { linesOf } from '../evaluator.js';
import { whole } from './checks.js';

export function impact({ project, before, args }) {
  const side = (p, id) => { const o = p && p.options.find((x) => x.id === id); return o ? { name: o.name, round: o.round, rules: p.rules || {}, lines: linesOf(p) } : null; };
  const now = side(project, args.option), was = args.against ? side(project, args.against) : side(before, args.option);
  if (!now) throw new Error(`There is no option ${args.option} in this project now.`);
  if (!was) throw new Error(args.against ? `There is no option ${args.against} in this project now.` : `${now.name} was not there yet at that change. Pick a later one, or set it against another option.`);
  const work = (s) => ({ ...s, result: whole(s.round, s.rules, s.lines) }), I = impactOf(work(was), work(now));
  return { text: I.text, lines: impactLines(I, `${now.name} now, against ${args.against ? was.name : args.title || 'itself before'}.`, { all: !!args.all }), inputs: I.inputs.map((i) => i.text),
    checks: I.checks.map(({ title, before: b, after }) => ({ title, before: b, after })), better: I.better, worse: I.worse };
}
