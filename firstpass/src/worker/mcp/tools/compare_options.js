// Connector tool compare_options: the options side by side, headline numbers and each check's status, in a table.
import { PROJECT_ARG, FULL_ARG, projectFor, parseDoc, optionOf, evaluateOption, designView, refuse } from '../common.js';
import { askPage, PageAway } from '../page.js';
import { READ_ONLY } from '../annotations.js';

const MAX = 6;

export default {
  name: 'compare_options',
  title: 'Compare options',
  description: 'The options side by side: worst entry speed, worst speed difference, land take, fails and warns, and each check\'s status. All options when none are named (at most 6). full: with truck turns, grades and earthwork, and every figure of each.',
  inputSchema: {
    type: 'object',
    properties: { project: PROJECT_ARG, options: { type: 'array', minItems: 1, maxItems: MAX, items: { type: 'string', maxLength: 8 }, description: 'Option ids.' }, full: FULL_ARG },
    additionalProperties: false,
  },
  annotations: READ_ONLY,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    const doc = parseDoc(row);
    const opts = args.options ? args.options.map(id => optionOf(doc, id)) : doc.options.slice(0, MAX);
    if (!opts.length) refuse('Name at least one option.');
    const left = args.options ? [] : doc.options.slice(MAX);
    let views = null, away = '';
    if (args.full) {
      try { views = (await askPage(ctx, row, 'checks', { options: opts.map(o => o.id) })).options; } catch (e) {
        if (!(e instanceof PageAway)) throw e;
        away = `\nThe truck turns, grades and earthwork are left out. ${e.message}`;
      }
    }
    const rows = opts.map(o => {
      const r = (views && views.find(v => v.id === o.id)) || designView(evaluateOption(doc, o), o.round, doc.rules), h = r.headline;
      return { option: o.id, name: o.name, ok: r.ok, worst_entry_mph: h.worst_entry_mph, worst_speed_difference_mph: h.worst_speed_difference_mph,
        land_sqft: h.land_sqft, fails: h.fails, warns: h.warns, checks: Object.fromEntries(r.checks.map(c => [c.id, c.status])), ...(views ? { figures: r.figures } : {}), ...(r.ok ? {} : { problem: r.problems[0] }) };
    });
    const line = x => (x.ok ? `${x.name}: entry ${x.worst_entry_mph} mph, speed difference ${x.worst_speed_difference_mph} mph, ${x.land_sqft} sq ft, ${x.fails} fail, ${x.warns} warn`
      : `${x.name}: cannot be built (${x.problem})`);
    const more = left.length ? `\nLeft out, as at most ${MAX} are compared at once: ${left.map(o => `${o.name} (${o.id})`).join(', ')}. Name them in options to compare them.` : '';
    const partial = views || away ? '' : '\nTruck turns, grades and earthwork are not counted here: ask with full.';
    return { text: `${rows.map(line).join('\n')}${more}${partial}${away}`, data: { project: { id: row.id, seq: row.seq }, full: !!views, rows, ...(left.length ? { left_out: left.map(o => o.id) } : {}) } };
  },
};
