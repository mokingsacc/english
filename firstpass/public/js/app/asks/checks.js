// Every check of one or more options, worked out whole: the truck turns and the finished surface with its earthwork too.
//   args: { options: [id] }  ->  { options: [{ id, name, ...designView }] }     an id that is not there is left out
import { evaluate } from '../../engine/index.js';
import { linesOf } from '../evaluator.js';
import { designView } from '../tell.js';

export const whole = (round, rules, lines) => evaluate(round, rules || {}, { objects: lines, trucks: true, grading: true });

export function checks({ project, args }) {
  const lines = linesOf(project);
  return { options: args.options.map((id) => project.options.find((o) => o.id === id)).filter(Boolean)
    .map((o) => ({ id: o.id, name: o.name, ...designView(whole(o.round, project.rules, lines), o.round, project.rules) })) };
}
