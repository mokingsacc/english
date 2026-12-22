// Connector tool edit_project: the names of the project and its options, options taken away, and its layers, as one change she
// can undo. (A whole project is deleted on her page only, in OPEN, where it can be put back.)
import { PROJECT_ARG, REASON_ARG, UNDO_SAY, projectFor, parseDoc, optionOf, refuse, storeRefusal } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { applyChange } from '../../store/change.js';
import { summarize } from '../../store/ops.js';

export default {
  name: 'edit_project',
  title: 'Names, options and layers',
  description: 'Rename the project (name) or options, remove options, and add or change layers (objects go on one by their layer field), as one step she can undo.',
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      name: { type: 'string', minLength: 1, maxLength: 60 },
      rename: { type: 'array', minItems: 1, maxItems: 12, items: { type: 'object', properties: { option: { type: 'string', maxLength: 8 }, name: { type: 'string', minLength: 1, maxLength: 60 } }, required: ['option', 'name'], additionalProperties: false } },
      remove: { type: 'array', minItems: 1, maxItems: 11, items: { type: 'string', maxLength: 8 }, description: 'Option ids.' },
      layers: { type: 'array', minItems: 1, maxItems: 40, items: { type: 'object', properties: { name: { type: 'string', minLength: 1, maxLength: 60 }, color: { type: 'integer', minimum: 1, maximum: 255, description: 'AutoCAD color number.' }, linetype: { type: 'string', maxLength: 30 } }, required: ['name'], additionalProperties: false } },
      reason: REASON_ARG,
    },
    required: ['reason'],
    additionalProperties: false,
  },
  annotations: UNDOABLE_WRITE,
  async run(ctx, args) {
    const row = await projectFor(ctx, args), doc = parseDoc(row);
    const ops = [
      ...(args.name != null ? [{ op: 'rename_project', name: args.name }] : []),
      ...(args.rename || []).map(o => ({ op: 'rename_option', option: optionOf(doc, o.option).id, name: o.name })),
      ...(args.layers || []).map(layer => ({ op: 'put_layer', layer })),
      ...(args.remove || []).map(id => ({ op: 'remove_option', option: optionOf(doc, id).id })),
    ];
    if (!ops.length) refuse('Say what to rename, remove or add.');
    const r = await applyChange(ctx.db, row, { ops, actor: 'claude', summary: args.reason });
    if (!r.ok) storeRefusal(r);
    if (r.nothing) return { text: 'Nothing changed: it is already so.', data: { project: { id: row.id, seq: r.seq }, nothing: true } };
    return { text: `${summarize(doc, r.change.ops)}. ${UNDO_SAY}`, data: { project: { id: row.id, name: r.doc.name, seq: r.seq }, change: { seq: r.change.seq, summary: r.change.summary },
      options: r.doc.options.map(o => ({ id: o.id, name: o.name })), layers: (r.doc.layers || []).map(l => l.name) } };
  },
};
