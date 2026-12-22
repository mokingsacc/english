// Connector tool get_option: one option in full: its parameters, the headline, every check with its words, and each
// leg's fastest path radii and speeds, with the curb radii, widths and splitter island as built where they differ. With full,
// her open page works out the truck turns, the finished surface and its earthwork too (mcp/page.js).
import { PROJECT_ARG, OPTION_ARG, FULL_ARG, projectFor, parseDoc, optionOf, evaluateOption, designView, told } from '../common.js';
import { askPage, PageAway } from '../page.js';
import { READ_ONLY } from '../annotations.js';

export default {
  name: 'get_option',
  title: 'One option in full',
  description: 'One option: its parameters (feet, mph, degrees), the headline, every check (status, value, limit, explain, fix), each leg\'s fastest path radii R1 to R5 (ft) and speeds V1 to V5 (mph), and every figure (entry angles, crossings, room to the right of way). as_built on a leg: what is built other than asked. full adds truck turns, grades and earthwork: use it whenever she asks about those or whether a design works.',
  inputSchema: { type: 'object', properties: { project: PROJECT_ARG, option: OPTION_ARG, full: FULL_ARG }, required: ['option'], additionalProperties: false },
  annotations: READ_ONLY,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    const doc = parseDoc(row);
    const opt = optionOf(doc, args.option);
    let r = null, seq = row.seq, away = '';
    if (args.full) {
      try { const a = await askPage(ctx, row, 'checks', { options: [opt.id] }); [r] = a.options; seq = a.seq; } catch (e) {
        if (!(e instanceof PageAway)) throw e;
        away = ` The truck turns, grades and earthwork are left out. ${e.message}`;
      }
    }
    if (!r) r = designView(evaluateOption(doc, opt), opt.round, doc.rules);
    const { id, name, ...view } = r, head = `${opt.name} (${opt.id}) of "${doc.name}": `, more = args.full && !away ? told(r) : '';
    return {
      text: `${head}${r.ok ? r.headline.text : `the shape cannot be built. ${r.problems.join(' ')}`}${more ? ` ${more}` : ''}${away}`,
      data: { project: { id: row.id, seq }, option: { id: opt.id, name: opt.name }, full: !!args.full && !away, parameters: opt.round, ...view },
    };
  },
};
