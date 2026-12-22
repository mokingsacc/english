// Connector tool get_objects: the drawing's objects (all, or those named), each with its fields, its box and its measures
// from its kind's table; the points only when asked for, since a surface's points are long. Changes nothing. An answer is
// kept small enough for Claude to read whole: at most 50 objects (the rest named by id) and 1,000 points, a longer list
// of one object's points coming in parts (from).
import { PROJECT_ARG, projectFor, parseDoc, refuse } from '../common.js';
import { READ_ONLY } from '../annotations.js';
import { pickObjects, pointCount, objectsAnswer, commas } from '../objects.js';
import { kindOf } from '../../engine.js';

export const POINTS_MAX = 1000;   // points in one answer: about 32,000 characters at state plane coordinates
export const OBJECTS_MAX = 50;    // objects in one answer, as get_project lists them
const IDS_SHOWN = 20;             // ids of the objects left out, in the summary line (the JSON has them all)

const list = items => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
/** An object's lists of points (its kind's fields of type points that hold a list). */
const listsOf = o => ((kindOf(o) || { fields: [] }).fields).filter(f => f.type === 'points' && Array.isArray(o[f.path]));

export default {
  name: 'get_objects',
  title: 'Objects with their measures',
  description: `The objects (all, or those named; at most ${OBJECTS_MAX} in one answer): fields, box, measures (length, area, elevations, slope; units in measures_key), contour lines, and the project's seq. points: true adds the points as [x, y, z] (a fourth number is a bulge, or an alignment's curve radius), at most ${commas(POINTS_MAX)} in one answer; the first is her point 1, path points.0. One object's longer list comes in parts: from is the first point given (points_next in the answer).`,
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      objects: { type: 'array', minItems: 1, maxItems: OBJECTS_MAX, items: { type: 'string', maxLength: 20 }, description: 'Object ids; all when left out.' },
      points: { type: 'boolean', description: 'true to include the points.' },
      from: { type: 'integer', minimum: 0, description: 'With points, for one object: the first point to give, counting from 0.' },
    },
    additionalProperties: false,
  },
  annotations: READ_ONLY,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    const doc = parseDoc(row);
    const named = args.objects ?? null;
    const all = pickObjects(doc, named);
    const objects = named ? all : all.slice(0, OBJECTS_MAX);
    const left = named ? [] : all.slice(OBJECTS_MAX);
    const points = args.points === true;
    let from = 0, count = Infinity;
    if (args.from != null && (!points || objects.length !== 1)) {
      refuse('from picks where a long list of points starts: give it with points: true and one object.');
    }
    if (points) {
      const n = objects.reduce((s, o) => s + pointCount(o), 0);
      if (args.from != null || n > POINTS_MAX) {
        if (objects.length !== 1) {
          refuse(`Those objects hold ${commas(n)} points, more than ${commas(POINTS_MAX)} in one answer. Ask for the points of one object at a time; a long list comes in parts (from).`);
        }
        from = args.from ?? 0;
        count = POINTS_MAX;
        const o = objects[0];
        const lists = listsOf(o);
        if (from > 0 && !lists.length) refuse(`from picks where a long list of points starts, and ${o.name} has no list of points.`);
        const longest = Math.max(0, ...lists.map(f => o[f.path].length));
        const path = lists.length ? lists[0].path : 'points';
        if (from > 0 && from >= longest) {
          refuse(`${o.name} has ${commas(longest)} point${longest === 1 ? '' : 's'}, ${path}.0 to ${path}.${longest - 1}, so from must be below ${longest}.`);
        }
      }
    }
    const a = objectsAnswer(objects, { points, from, count });
    const which = named ? '' : left.length ? `, the first ${objects.length} shown` : ', all of them';
    const head = objects.length
      ? `${all.length} object${all.length === 1 ? '' : 's'} in "${doc.name}"${which}:`
      : `"${doc.name}" has no objects yet. add_objects adds them.`;
    const lines = [head, ...a.lines];
    if (left.length) {
      const ids = left.map(o => o.id);
      const shown = ids.length <= IDS_SHOWN ? list(ids) : `${ids.slice(0, IDS_SHOWN).join(', ')} and ${ids.length - IDS_SHOWN} others (more_ids)`;
      lines.push(`And ${left.length} more object${left.length === 1 ? '' : 's'} not shown: ${shown}. Name them in objects (at most ${OBJECTS_MAX} at a time) to see them.`);
    }
    return {
      text: lines.join('\n'),
      data: { project: { id: row.id, seq: row.seq }, objects: a.views, measures_key: a.key,
        ...(left.length ? { objects_total: all.length, more_ids: left.map(o => o.id) } : {}) },
    };
  },
};
