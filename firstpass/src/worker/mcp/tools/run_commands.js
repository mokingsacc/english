// Connector tool run_commands: the page's own drawing and editing commands, typed as she would type them, for all that has no
// tool of its own (OFFSET, TRIM, FILLET, a grade, an alignment's profile). Her open page works them out on a copy of the
// drawing with nothing shown (public/js/app/asks/commands.js); what they change is made here as one step of hers to undo.
import { PROJECT_ARG, OPTION_ARG, REASON_ARG, UNDO_SAY, projectFor, parseDoc, optionOf, evaluateOption, headlineView, refuse, storeRefusal } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { askPage } from '../page.js';
import { objectsAnswer } from '../objects.js';
import { newId } from '../../http.js';
import { applyChange, undoChange } from '../../store/change.js';
import { objectsOf } from '../../engine.js';
import { partWords } from '../../../../public/js/app/ops.js';

const LINES_MAX = 80, SHOWN = 12;

export default {
  name: 'run_commands',
  title: 'Run drawing commands',
  description: 'Type the page\'s own commands (Civil 3D\'s names and prompts) for what no other tool does: OFFSET, TRIM, EXTEND, FILLET, MIRROR, ROTATE, SCALE, JOIN, PEDIT, CREATEALIGNMENTENTITIES, CREATEPROFILELAYOUT, GRADING, FITLEGS, DIVIDE, AREA, DIST... One line each, answers after the name or on their own lines; "" is Enter. Points: x,y or @dx,dy or @distance<angle. An object: its id, and where it is picked: L1@6638900,1987300. All or nothing: a wrong line changes nothing and says what was asked.',
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      option: OPTION_ARG,
      lines: { type: 'array', minItems: 1, maxItems: LINES_MAX, items: { type: 'string', maxLength: 2000 }, description: 'Such as ["OFFSET 6 L1 6638900,1987400", ""].' },
      reason: REASON_ARG,
    },
    required: ['lines', 'reason'],
    additionalProperties: false,
  },
  annotations: UNDOABLE_WRITE,
  async run(ctx, args) {
    const row = await projectFor(ctx, args), doc = parseDoc(row), opt = args.option != null ? optionOf(doc, args.option) : doc.options[0];
    const a = await askPage(ctx, row, 'commands', { option: opt.id, lines: args.lines }), said = a.said.join('\n');
    if (a.wrong) refuse(`Nothing was changed. Line ${a.wrong.line} (${JSON.stringify(a.wrong.typed)}): ${a.wrong.why}\nThe command line said:\n${said}`);
    if (!a.parts.length) return { text: `${said}\nNothing was changed.`, data: { project: { id: row.id, seq: a.seq }, changed: false } };
    const group = newId('g_', 14);
    let seq = a.seq, last = null;
    for (const [i, ops] of a.parts.entries()) {
      const r = await applyChange(ctx.db, row, { ops, actor: 'claude', summary: partWords(args.reason, i, a.parts.length), base_seq: seq, batch_id: `${group}-1-${i + 1}` });
      if (!r.ok) { if (i) await undoChange(ctx.db, row, { group, actor: 'claude' }); storeRefusal(r); }
      seq = r.seq;
      last = r;
    }
    const before = new Map(objectsOf(doc).map(o => [o.id, JSON.stringify(o)])), now = objectsOf(last.doc), changed = now.filter(o => before.get(o.id) !== JSON.stringify(o)), gone = [...before.keys()].filter(id => !now.some(o => o.id === id));
    const was = doc.options.find(o => o.id === opt.id), is = last.doc.options.find(o => o.id === opt.id), moved = is && JSON.stringify(was.round) !== JSON.stringify(is.round), after = moved ? evaluateOption(last.doc, is) : null;
    const seen = objectsAnswer(changed.slice(0, SHOWN));
    return {
      text: [said, `Kept as one step.${gone.length ? ` Erased: ${gone.join(', ')}.` : ''}`, ...seen.lines, after ? (after.ok ? after.headline.text : `The shape cannot be built now: ${after.problems[0]}`) : '', UNDO_SAY].filter(Boolean).join('\n'),
      data: { project: { id: row.id, seq }, changed: true, change: { seq: last.change ? last.change.seq : seq, summary: args.reason }, objects: seen.views, ...(changed.length > SHOWN ? { objects_changed: changed.length } : {}), ...(gone.length ? { erased: gone } : {}), ...(after ? { headline: headlineView(after.headline) } : {}) },
    };
  },
};
