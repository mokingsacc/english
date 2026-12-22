// Connector tool change_legs: adds legs to an option's roundabout (each by its bearing, with the standard leg's other
// values) and removes legs, as one change she can undo (the add_leg and remove_leg ops), then answers with the legs and
// the checks before and after, as change_option does. The leg count the change ends with is checked first, and the
// additions and removals are ordered so that no step in between passes the fewest or the most legs.
import { PROJECT_ARG, OPTION_ARG, REASON_ARG, UNDO_SAY, projectFor, parseDoc, optionOf, evaluateOption, headlineView, checksView, storeRefusal, refuse } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { applyChange } from '../../store/change.js';
import { summarize } from '../../store/ops.js';
import { LEG_COUNT, paramFor } from '../../engine.js';

const BEARING = paramFor('legs.*.bearing');
const list = items => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

export default {
  name: 'change_legs',
  title: 'Add or remove legs',
  description: `Add legs to an option (each by its bearing in degrees clockwise from north, ${BEARING.min} to ${BEARING.max}, with the standard leg's widths and radii; then change_option sets them) and remove legs by id, as one step she can undo. A roundabout has ${LEG_COUNT.min} to ${LEG_COUNT.max} legs. Answers with the legs and the checks before and after.`,
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      option: OPTION_ARG,
      add: { type: 'array', minItems: 1, maxItems: LEG_COUNT.max, items: { type: 'object', properties: { bearing: { type: 'number' }, name: { type: 'string', maxLength: 40 } }, required: ['bearing'], additionalProperties: false } },
      remove: { type: 'array', minItems: 1, maxItems: LEG_COUNT.max, items: { type: 'string', maxLength: 8 }, description: 'Leg ids, such as ["E"].' },
      reason: REASON_ARG,
    },
    required: ['option', 'reason'],
    additionalProperties: false,
  },
  annotations: UNDOABLE_WRITE,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    const doc = parseDoc(row);
    const opt = optionOf(doc, args.option);
    const was = opt.round.legs;
    const add = (args.add || []).map(l => ({ op: 'add_leg', option: opt.id, bearing: l.bearing, ...(l.name != null ? { name: l.name } : {}) }));
    // Each leg named once, by its id (or its place in the list, as the store reads it).
    const gone = [];
    for (const key of args.remove || []) {
      const i = /^\d+$/.test(String(key)) ? (Number(key) < was.length ? Number(key) : -1) : was.findIndex(l => l.id === key);
      if (i < 0) refuse(`${opt.name} has no leg "${String(key).slice(0, 20)}". Its legs are ${list(was.map(l => l.id))}.`);
      if (!gone.includes(was[i].id)) gone.push(was[i].id);
    }
    const remove = gone.map(leg => ({ op: 'remove_leg', option: opt.id, leg }));
    if (!add.length && !remove.length) refuse(`Say which legs to add (add, by bearing) or remove (remove, by id). ${opt.name} has ${was.map(l => `${l.id} at ${l.bearing} degrees`).join(', ')}.`);
    // The count it ends with, checked first, so the refusal is about the whole change.
    const end = was.length + add.length - remove.length;
    if (end > LEG_COUNT.max || end < LEG_COUNT.min) {
      const how = [add.length ? `adding ${add.length}` : '', remove.length ? `taking away ${remove.length}` : ''].filter(Boolean).join(' and ');
      refuse(`${opt.name} would have ${end} leg${end === 1 ? '' : 's'} after this change (it has ${was.length}, ${how}); a roundabout ${end > LEG_COUNT.max ? `here has at most ${LEG_COUNT.max}` : `needs at least ${LEG_COUNT.min}`}.`);
    }
    // Additions first while the roundabout has room, removals when it is full, so no step passes either limit.
    const ops = [];
    for (let a = 0, d = 0, n = was.length; a < add.length || d < remove.length;) {
      if (a < add.length && n < LEG_COUNT.max) { ops.push(add[a++]); n++; } else { ops.push(remove[d++]); n--; }
    }
    const before = evaluateOption(doc, opt);
    const r = await applyChange(ctx.db, row, { ops, actor: 'claude', summary: args.reason });
    if (!r.ok) storeRefusal(r);
    const what = summarize(doc, r.change.ops);
    const now = r.doc.options.find(o => o.id === opt.id);
    const after = evaluateOption(r.doc, now);
    const result = after.ok ? after.headline.text : `The shape cannot be built now: ${after.problems[0]}`;
    const legs = now.round.legs.map(l => ({ id: l.id, name: l.name, bearing: l.bearing }));
    return {
      text: `Changed ${opt.name}: ${what}. It has ${legs.length} legs: ${legs.map(l => `${l.name} at ${l.bearing} degrees`).join(', ')}. ${result} ${UNDO_SAY}`,
      data: { project: { id: row.id, seq: r.seq }, change: { seq: r.change.seq, summary: r.change.summary, what }, option: opt.id, legs,
        ok: after.ok, problems: after.problems, before: headlineView(before.headline), after: headlineView(after.headline), checks: checksView(after.checks) },
    };
  },
};
