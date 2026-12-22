// Connector tool set_site: places the drawing at a place in California, as one change she can undo (the set_site op,
// store/ops.js): the site, its state plane zone, and every option and object moved by one shift so the option named
// lands there. The answer gives that shift, since points read before it are out of date.
import { PROJECT_ARG, OPTION_ARG, PLACE_ARG, REASON_ARG, UNDO_SAY, onePlace, projectFor, storeRefusal, refuse } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { commas } from '../objects.js';
import { applyChange } from '../../store/change.js';
import { objectsOf } from '../../engine.js';

export default {
  name: 'set_site',
  title: 'Place the drawing at a site',
  description: 'Move the drawing to a place in California: place, or lat and lon. The state plane zone follows the place unless epsg (2225 to 2230) is given. Every option and object moves by one shift (in the answer); `option` lands exactly there (default the first).',
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      place: PLACE_ARG,
      lat: { type: 'number', minimum: -90, maximum: 90 },
      lon: { type: 'number', minimum: -180, maximum: 180 },
      epsg: { type: 'integer', minimum: 2225, maximum: 2230 },
      option: OPTION_ARG,
      reason: REASON_ARG,
    },
    required: ['reason'],
    additionalProperties: false,
  },
  annotations: UNDOABLE_WRITE,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    if (args.place == null && (args.lat == null || args.lon == null)) refuse('Give the place: its words, or both its latitude and its longitude.');
    const at = args.place != null ? await onePlace(ctx, args.place) : args;
    const op = { op: 'set_site', lat: at.lat, lon: at.lon, ...(args.epsg != null ? { epsg: args.epsg } : {}), ...(args.option != null ? { option: args.option } : {}) };
    const r = await applyChange(ctx.db, row, { ops: [op], actor: 'claude', summary: args.reason });
    if (!r.ok) storeRefusal(r);
    if (r.nothing) return { text: 'The drawing is already at that site.', data: { project: { id: row.id, seq: r.seq } } };
    const placed = r.change.ops[0];
    const zone = placed.epsg - 2224;
    // The objects move by the same shift as the options (often tens of miles across zones), so any points Claude read
    // before are out of date: it says so, with the shift.
    const objects = objectsOf(r.doc);
    const moved = placed.shift && objects.length ? objects : [];
    const shiftWords = s => `${commas(Math.abs(s.dx))} ft ${s.dx >= 0 ? 'east' : 'west'} and ${commas(Math.abs(s.dy))} ft ${s.dy >= 0 ? 'north' : 'south'}`;
    const objectsLine = moved.length
      ? ` ${moved.length === 1 ? moved[0].name : `All ${moved.length} objects`} moved with it, by ${shiftWords(placed.shift)}, so points read before this are out of date: read them again with get_objects before changing them.`
      : '';
    return {
      text: `Placed the drawing at ${at.words && !/^[-\d]/.test(at.words) ? `${at.words}: ` : ''}${placed.site.lat}, ${placed.site.lon} in California zone ${zone} (EPSG ${placed.epsg})${placed.was.epsg !== placed.epsg ? `; its coordinates were in zone ${placed.was.epsg - 2224}` : ''}.${objectsLine} ${UNDO_SAY}`,
      data: { project: { id: row.id, seq: r.seq }, change: { seq: r.change.seq, summary: r.change.summary }, site: placed.site, epsg: placed.epsg, centers: placed.centers,
        ...(moved.length ? { shift: { dx: placed.shift.dx, dy: placed.shift.dy }, objects_moved: moved.length } : {}) },
    };
  },
};
