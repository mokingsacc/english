// Connector tool change_settings: the project's settings (the design numbers the checks use, public/js/engine/rules.js) and her
// own limits on any figure (public/js/engine/limits.js), as one change she can undo. get_project with settings lists them.
import { PROJECT_ARG, REASON_ARG, UNDO_SAY, projectFor, parseDoc, evaluateOption, headlineView, refuse, storeRefusal } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { limitArg, limitRules } from '../limits.js';
import { applyChange } from '../../store/change.js';
import { ruleById } from '../../engine.js';
import { ruleWords } from '../../../../public/js/engine/rules.js';

export default {
  name: 'change_settings',
  title: 'Set limits and design criteria',
  description: 'limits: her own limits on any figure ("entry under 22 mph", "WB-50 tires 2 ft off", "10 ft to the right of way"), kept in the project and judged with the checks. rules: the design numbers the checks use, by the ids get_project gives with settings (superelevation, trucks checked: truck.WB-62 1, right of way room); value null puts the standard back.',
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      limits: { type: 'array', minItems: 1, maxItems: 20, items: limitArg(true) },
      rules: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', properties: { id: { type: 'string', maxLength: 60 }, value: { type: ['number', 'null'] } }, required: ['id', 'value'], additionalProperties: false } },
      reason: REASON_ARG,
    },
    required: ['reason'],
    additionalProperties: false,
  },
  annotations: UNDOABLE_WRITE,
  async run(ctx, args) {
    const row = await projectFor(ctx, args), doc = parseDoc(row), set = limitRules(args.limits, null);
    const legs = new Set(doc.options.flatMap(o => o.round.legs.map(l => l.id)));
    for (const l of args.limits || []) if (l.of != null && !l.figure.startsWith('truck.') && !legs.has(l.of)) refuse(`There is no leg "${l.of}". The legs are ${[...legs].join(', ')}.`);
    for (const { id, value } of args.rules || []) {
      if (!ruleById(id)) refuse(`There is no setting called "${id}". get_project with settings true lists them.`);
      set[id] = value;
    }
    const ops = Object.entries(set).map(([rule, value]) => ({ op: 'set_rule', rule, value }));
    if (!ops.length) refuse('Give limits or rules to set.');
    const r = await applyChange(ctx.db, row, { ops, actor: 'claude', summary: args.reason });
    if (!r.ok) storeRefusal(r);
    if (r.nothing) return { text: 'Nothing changed: the settings are already so.', data: { project: { id: row.id, seq: r.seq }, nothing: true } };
    const what = r.change.ops.map(o => ruleWords(o.rule, o.value)), options = r.doc.options.map(o => { const v = evaluateOption(r.doc, o); return { id: o.id, name: o.name, headline: headlineView(v.headline), limits: (v.checks.find(c => c.id === 'limits') || {}).explain || null }; });
    return { text: `${what.join('. ')}. ${options.map(o => `${o.name}: ${o.headline ? o.headline.text : ''}${o.limits ? ` ${o.limits}` : ''}`).join(' ')} ${UNDO_SAY}`,
      data: { project: { id: row.id, seq: r.seq }, change: { seq: r.change.seq, summary: r.change.summary }, set: Object.fromEntries(r.change.ops.map(o => [o.rule, o.value])), options } };
  },
};
