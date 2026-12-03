// Connector tool remove_objects: takes objects out of the drawing as one change she can undo (undo puts each back with
// its own id, in its own place), with Claude's reason as its step name.
import { PROJECT_ARG, REASON_ARG, UNDO_SAY, projectFor, parseDoc, storeRefusal } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { pickObjects, objectsWords } from '../objects.js';
import { applyChange } from '../../store/change.js';
import { LIMITS, summarize } from '../../store/ops.js';
import { objectsOf } from '../../engine.js';

export default {
  name: 'remove_objects',
  title: 'Remove objects',
  description: 'Remove objects by id as one step she can undo, with your reason as its name. Undo puts each back with its own id.',
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      objects: { type: 'array', minItems: 1, maxItems: LIMITS.opsPerChange, items: { type: 'string', maxLength: 20 }, description: 'Object ids, such as ["S1", "L2"].' },
      reason: REASON_ARG,
    },
    required: ['objects', 'reason'],
    additionalProperties: false,
  },
  annotations: UNDOABLE_WRITE,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    const before = parseDoc(row);
    const gone = pickObjects(before, args.objects);
    const r = await applyChange(ctx.db, row, { ops: gone.map(o => ({ op: 'remove_object', object: o.id })), actor: 'claude', summary: args.reason });
    if (!r.ok) storeRefusal(r);
    const what = summarize(before, r.change.ops);
    const left = objectsOf(r.doc);
    return {
      text: `${what}.${left.length ? objectsWords(left).replace(' The objects are', ' The objects left are') : ' There are no objects left.'} ${UNDO_SAY}`,
      data: { project: { id: row.id, seq: r.seq }, change: { seq: r.change.seq, summary: r.change.summary, what },
        removed: gone.map(o => ({ id: o.id, kind: o.kind, name: o.name })), objects_left: left.length },
    };
  },
};
