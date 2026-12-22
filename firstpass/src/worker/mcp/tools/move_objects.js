// Connector tool move_objects: moves whole objects by one shift east, north and up, as one change she can undo, with
// Claude's reason as its step name. Each object is one move_object op (public/js/app/object-ops.js), which keeps about
// 100 bytes whatever the object's size, so a 5,000 point surface, or several, move in one step without filling the
// change row; undo gives back the same JSON exactly.
import { PROJECT_ARG, REASON_ARG, projectFor, parseDoc, storeRefusal, refuse } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { pickObjects, changedAnswer } from '../objects.js';
import { applyChange } from '../../store/change.js';
import { LIMITS } from '../../store/ops.js';

const SHIFT = { type: 'number', minimum: -1_000_000, maximum: 1_000_000 };

export default {
  name: 'move_objects',
  title: 'Move objects',
  description: `Move whole objects (up to ${LIMITS.opsPerChange}) by dx east, dy north and dz up, in feet (negative for west, south, down; to 0.001 ft), as one step she can undo, with your reason as its name. dz moves every elevation; an empty one stays empty. To lower or raise only some points, use change_objects.`,
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      objects: { type: 'array', minItems: 1, maxItems: LIMITS.opsPerChange, items: { type: 'string', maxLength: 20 }, description: 'Object ids, such as ["S1", "L1"].' },
      dx: SHIFT, dy: SHIFT, dz: SHIFT,
      reason: REASON_ARG,
    },
    required: ['objects', 'reason'],
    additionalProperties: false,
  },
  annotations: UNDOABLE_WRITE,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    const before = parseDoc(row);
    const objects = pickObjects(before, args.objects);
    const shift = { dx: args.dx ?? 0, dy: args.dy ?? 0, dz: args.dz ?? 0 };
    if (!shift.dx && !shift.dy && !shift.dz) refuse('Say how far to move them: dx east, dy north or dz up, in feet, not all 0.');
    const r = await applyChange(ctx.db, row, { ops: objects.map(o => ({ op: 'move_object', object: o.id, ...shift })), actor: 'claude', summary: args.reason });
    if (!r.ok) storeRefusal(r);
    if (r.nothing) return { text: 'Nothing moved: a move of less than 0.001 ft, or only up or down for objects with no elevations, changes nothing.', data: { project: { id: row.id, seq: r.seq }, nothing: true } };
    return changedAnswer(row, r, before, objects.map(o => o.id));
  },
};
