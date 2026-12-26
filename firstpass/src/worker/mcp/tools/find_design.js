// Connector tool find_design: a search for the shape that keeps every check and limit and is best at one thing, as Find a
// Design makes it on her page (public/js/engine/search.js), worked out by her open page (mcp/page.js). Without use it
// changes nothing and gives up to three designs; with use the first one goes into the option, or beside it as a new option.
import { PROJECT_ARG, OPTION_ARG, REASON_ARG, UNDO_SAY, projectFor, parseDoc, optionOf, storeRefusal, refuse } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { askPage } from '../page.js';
import { limitArg, limitRules, limitsSay } from '../limits.js';
import { applyChange } from '../../store/change.js';
import { GOALS, VARY } from '../../../../public/js/engine/search.js';
import { nextOptionId, opsBetween } from '../../../../public/js/app/ops.js';

const USUAL = VARY.filter(v => v.on).map(({ path, min, max }) => ({ path, min, max }));

export default {
  name: 'find_design',
  title: 'Find a design',
  description: 'Look for a design by trying many shapes: "entry under 22 mph and 2 ft for a WB-50, least land". It keeps the standards\' checks, her own limits and `limits`, changes only `vary`, and makes `goal` best. Use this, not guesses, when several numbers must hold together. Gives up to 3 designs with their figures; use puts the first in the drawing if it keeps everything. Takes `seconds` on her own computer.',
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      option: OPTION_ARG,
      limits: { type: 'array', maxItems: 12, items: limitArg(false), description: 'What must hold, for this search only (change_settings keeps limits in the project).' },
      vary: { type: 'array', minItems: 1, maxItems: VARY.length, description: `What may change and how far, ft. Left out: ${USUAL.map(v => `${v.path} ${v.min}-${v.max}`).join(', ')}. center: only max, how far it may move.`,
        items: { type: 'object', properties: { path: { type: 'string', enum: VARY.map(v => v.path) }, min: { type: 'number' }, max: { type: 'number' } }, required: ['path', 'max'], additionalProperties: false } },
      each_leg: { type: 'boolean', description: 'true: every leg may have values of its own (slower).' },
      goal: { type: 'string', enum: GOALS.map(g => g.id), description: `${GOALS.map(g => `${g.id}: ${g.label.toLowerCase()}`).join('; ')}. Default closest.` },
      seconds: { type: 'integer', minimum: 5, maximum: 40, description: 'Default 15.' },
      use: { type: 'string', enum: ['option', 'new'], description: 'option: change this option; new: add it as an option beside.' },
      reason: REASON_ARG,
    },
    required: ['option'],
    additionalProperties: false,
  },
  annotations: UNDOABLE_WRITE,
  async run(ctx, args) {
    const row = await projectFor(ctx, args), opt = optionOf(parseDoc(row), args.option), seconds = args.seconds ?? 15, limits = limitRules(args.limits, opt.round);
    if (args.use && !args.reason) refuse('Give the reason too: it is the name of the step she sees.');
    const vary = (args.vary || USUAL).map(v => ({ min: 0, ...v }));
    for (const v of vary) if (v.max < v.min) refuse(`${v.path}: max is less than min.`);
    const got = await askPage(ctx, row, 'design', { option: opt.id, rules: limits, vary, each: !!args.each_leg, goal: args.goal ?? 'closest', standard: true, seconds }, { seconds: seconds + 40 });
    const [best] = got.answers, held = limitsSay(limits, opt.round), project = { id: row.id, seq: got.seq };
    const answers = got.answers.map((a, i) => ({ n: i + 1, keeps_everything: a.ok, ...(a.ok ? {} : { breaks: a.broken }), changes: opsBetween(opt.id, opt.round, a.round).map(o => ({ path: o.path, value: o.value })), changed: a.changed,
      headline: a.view.headline, checks: Object.fromEntries(a.view.checks.map(c => [c.id, c.status])), figures: a.view.figures }));
    if (!best) return { text: `${got.tried} shapes tried, and none of them can be built. Let more change, or further.`, data: { project, tried: got.tried, answers } };
    const tried = `${got.tried} shapes tried${held.length ? `, holding ${held.join('; ')}` : ''}.`;
    if (!best.ok) return { text: `${tried} None keeps everything, so nothing was changed. The nearest still breaks: ${best.broken.join('; ')}. Let more change, or ease that limit.`, data: { project, tried: got.tried, answers } };
    const what = best.changed.length ? best.changed.join('; ') : 'nothing has to change';
    if (!args.use || !answers[0].changes.length && args.use === 'option') return { text: `${tried} The best keeps everything: ${what}. ${best.view.headline.text} Nothing was changed.`, data: { project, tried: got.tried, answers } };
    // The search took a while: the option it started from must still be as it was, or the drawing would hold a mix of both.
    const now = parseDoc(await projectFor(ctx, { project: row.id })), here = now.options.find(o => o.id === opt.id);
    if (args.use === 'option' && !(here && JSON.stringify(here.round) === JSON.stringify(opt.round))) {
      return { text: `${tried} The best keeps everything: ${what}. But ${opt.name} was ${here ? 'changed' : 'removed'} while the search ran, so nothing was changed now. ${here ? 'Search again from how it is now.' : ''}`.trim(), data: { project, tried: got.tried, answers } };
    }
    const id = args.use === 'new' ? nextOptionId(now) : opt.id;
    const ops = args.use === 'new' ? [{ op: 'add_option', option: { id, name: `Option ${id}`, round: best.round } }] : opsBetween(opt.id, opt.round, best.round);
    const r = await applyChange(ctx.db, row, { ops, actor: 'claude', summary: args.reason, base_seq: got.seq });
    if (!r.ok) storeRefusal(r);
    const where = args.use === 'new' ? `Added as Option ${id}` : `${opt.name} is now that design`;
    return { text: `${tried} ${where}: ${what}. ${best.view.headline.text} ${UNDO_SAY}`,
      data: { project: { id: row.id, seq: r.seq }, change: r.change ? { seq: r.change.seq, summary: r.change.summary } : null, option: id, tried: got.tried, answers } };
  },
};
