// The design at the moments a change is measured from (the Impact window, the printed sheet): as the drawing was opened,
// before each of the last changes, and one she marked herself. sync.js keeps them as the drawing changes. Only what a
// roundabout is worked out from is kept (its options, the limits, and the lines it is measured against), so a drawing
// full of other objects costs nothing here, and a change that touches none of it is not a step.
//   store.moments = { opened, marked, steps: [{ before, words, who, group, at }] }     a design: designOf(project)
//   whichBefore(moments, base, project, optionId, dragging) -> { round, rules, lines, title } or { none: why }
import { stepWords } from './ops.js';
import { linesOf, linesKey } from './evaluator.js';

export const MOST_STEPS = 40;

export const designOf = (project) => ({ id: project.id, options: project.options, rules: project.rules || {}, lines: linesOf(project) });
const text = (d) => `${JSON.stringify([d.options, d.rules])}|${linesKey(d.lines)}`;

export const firstMoments = (project = null) => ({ opened: project ? designOf(project) : null, marked: null, steps: [] });

/**
 * The moments after a change made `project` out of `was`. step: { words, who, group }: changes of one command (group) are
 * one step, measured from before the first of them.
 */
export function withStep(moments, was, project, { words = '', who = 'user', group = null } = {}, at = Date.now()) {
  const before = designOf(was), after = designOf(project);
  if (text(before) === text(after)) return moments;
  const steps = moments.steps.slice(), last = steps[steps.length - 1];
  if (group && last && last.group === group) steps[steps.length - 1] = { ...last, at };
  else steps.push({ before, words: stepWords(String(words)), who, group, at });
  return { ...moments, steps: steps.slice(-MOST_STEPS) };
}

/** The bases to choose from, for a list: [{ id, label }]. The newest changes come first. */
export function baseList(moments, project, optionId) {
  const out = [{ id: 'last', label: 'Before the last change' }, { id: 'opened', label: 'As the drawing was opened' }];
  if (moments.marked) out.push({ id: 'marked', label: 'The moment you marked' });
  for (const o of project.options) if (o.id !== optionId) out.push({ id: `option:${o.id}`, label: `Option: ${o.name}` });
  const n = moments.steps.length;
  for (let i = n - 2; i >= 0; i--) out.push({ id: `step:${moments.steps[i].at}:${i}`, label: `Before: ${moments.steps[i].words}` });
  return out;
}

/** The design a base stands for, as one side of impactOf without its result; or { none } with why there is none. */
export function whichBefore(moments, base, project, optionId, dragging = false) {
  const side = (d, title) => {
    const o = d && d.options.find((x) => x.id === optionId);
    return o ? { round: o.round, rules: d.rules, lines: d.lines, title } : { none: 'This option was not there yet at that moment. Choose another moment, or an option, to compare it with.' };
  };
  if (base.startsWith('option:')) {
    const o = project.options.find((x) => x.id === base.slice(7));
    if (o && o.id !== optionId) { const d = designOf(project); return { round: o.round, rules: d.rules, lines: d.lines, title: o.name }; }
    base = 'last';
  }
  if (base === 'opened') return side(moments.opened, 'the drawing as it was opened');
  if (base === 'marked' && moments.marked) return side(moments.marked, 'the drawing as you marked it');
  if (base.startsWith('step:')) {
    const s = moments.steps.find((x) => `${x.at}` === base.split(':')[1]);
    if (s) return side(s.before, `the drawing before "${s.words}"`);
  }
  // While a grip is dragged the change under way is the last one: it is measured from the drawing as it is kept.
  if (dragging) return side(designOf(project), 'the drawing before this drag');
  const s = moments.steps[moments.steps.length - 1];
  return s ? side(s.before, `the drawing before "${s.words}"`) : { none: 'Nothing has been changed since the drawing was opened. Change something, or drag a grip, and everything it affects is listed here.' };
}
