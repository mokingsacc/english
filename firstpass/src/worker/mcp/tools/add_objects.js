// Connector tool add_objects: up to 50 new objects (points, lines and closed shapes, arcs, circles, text, surfaces, and
// any kind added to the kinds registry later) as one change she can undo, with Claude's reason as its step name. The description and the
// schema are built from the kinds registry each time they are read (mcp/kinds.js), so a new kind needs no edit here.
import { PROJECT_ARG, REASON_ARG, projectFor, parseDoc, storeRefusal } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { kindsText, objectSchema } from '../kinds.js';
import { changedAnswer } from '../objects.js';
import { dropNullFields } from '../args.js';
import { applyChange } from '../../store/change.js';

export const ADD_MAX = 50;

export default {
  name: 'add_objects',
  title: 'Add objects',
  get description() {
    return `Add up to ${ADD_MAX} objects as one step she can undo, with your reason as its name. A point is {x, y, z} or `
      + '[x, y, z]: easting, northing and elevation in the project\'s state plane feet. Place objects at the roundabout\'s centre '
      + '(get_project) unless she gives a place. Answers with each new id and its measures. Kinds:\n' + kindsText();
  },
  get inputSchema() {
    return {
      type: 'object',
      properties: {
        project: PROJECT_ARG,
        objects: { type: 'array', minItems: 1, maxItems: ADD_MAX, items: objectSchema(), description: 'Each with its kind, an optional name and the kind\'s fields.' },
        reason: REASON_ARG,
      },
      required: ['objects', 'reason'],
      additionalProperties: false,
    };
  },
  annotations: UNDOABLE_WRITE,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    const before = parseDoc(row);
    // A field sent as null counts as left out (another kind's field, which the schema offers on every item, included).
    const ops = args.objects.map(item => {
      const { name, ...object } = dropNullFields(item);
      return { op: 'add_object', object, ...(name != null ? { name } : {}) };
    });
    const r = await applyChange(ctx.db, row, { ops, actor: 'claude', summary: args.reason });
    if (!r.ok) storeRefusal(r);
    return changedAnswer(row, r, before, r.change.ops.filter(o => o.op === 'add_object').map(o => o.object.id));
  },
};
