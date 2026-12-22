// Connector tool impact: the report of what a change does to every figure and check of an option (public/js/engine/impact.js),
// with its truck turns and earthwork: against itself before a change, or against another option. Her open page works it out.
import { PROJECT_ARG, OPTION_ARG, projectFor, parseDoc, optionOf, refuse } from '../common.js';
import { READ_ONLY } from '../annotations.js';
import { askPage } from '../page.js';
import { beforeChange } from '../../store/change.js';

export default {
  name: 'impact',
  title: 'What a change affects',
  description: 'The before and after report of an option: everything a change moved, better or worse (speeds, angles, truck turns, crossings, sight, right of way, grades, earthwork, land), and the checks that turned. Compares with the option before the newest change; before: before the change with that seq; against: with another option. Use it when she asks what a change does or costs.',
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      option: OPTION_ARG,
      before: { type: 'integer', minimum: 1, description: 'A change\'s seq, from get_project.' },
      against: { type: 'string', maxLength: 8, description: 'Another option\'s id.' },
      all: { type: 'boolean', description: 'true: the figures that stay the same too.' },
    },
    required: ['option'],
    additionalProperties: false,
  },
  annotations: READ_ONLY,
  async run(ctx, args) {
    const row = await projectFor(ctx, args), doc = parseDoc(row), opt = optionOf(doc, args.option), more = { option: opt.id, all: !!args.all };
    if (args.against != null) {
      if (optionOf(doc, args.against).id === opt.id) refuse('Name two different options.');
      more.against = args.against;
    } else {
      const b = await beforeChange(ctx.db, row.id, args.before ?? null);
      if (!b) refuse(args.before != null ? 'No change has that number. get_project lists the last ones.' : 'Nothing has been changed in this project yet. Name another option to compare with (against).');
      more.since = b.since;
      more.title = `itself before "${b.summary}" (change ${b.seq})`;
    }
    const a = await askPage(ctx, row, 'impact', more);
    return { text: a.lines.join('\n'), data: { project: { id: row.id, seq: a.seq }, option: opt.id, ...(more.since != null ? { since: more.since } : { against: more.against }), inputs: a.inputs, checks: a.checks.filter(c => c.before !== c.after), better: a.better, worse: a.worse } };
  },
};
