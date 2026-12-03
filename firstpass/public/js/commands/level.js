// LEVEL (LEV, ELEV): sets levels on the selected objects, or the one she picks (docs/design.md Phase 2).
//   One point:            its level, typed; None takes it away; Raise moves it up or down by an amount.
//   A line or a surface, or several objects: Every (every point to one level), Point (one point of a single object, by
//                         its number counting from 1, as the Properties palette shows it) or Raise (every point that has
//                         a level, up or down by an amount; points with no level stay as they are).
// Each answer is one change, so U takes it back; Every and Raise on more than one change can hold (more than 60 objects,
// or several large surfaces, one surface's whole list of points being large) go as several (ctx.changeAll).
import { kindOf, getPath } from '../engine/objects.js';
import { LEVEL } from '../engine/kinds/fields.js';

const fin = Number.isFinite;
const r3 = (v) => Math.round(v * 1000) / 1000;
const LEVEL_SPEC = { min: LEVEL.min, max: LEVEL.max, unit: 'ft' };

/** The path of each point an object has: 'at' for a point, 'points.0' to 'points.<n-1>' for a line or a surface. */
export function pointPaths(obj) {
  const kind = kindOf(obj);
  if (!kind) return [];
  const out = [];
  for (const f of kind.fields) {
    if (f.type === 'point') out.push(f.path);
    else if (f.type === 'points' && Array.isArray(obj[f.path])) obj[f.path].forEach((_, i) => out.push(`${f.path}.${i}`));
  }
  return out;
}

/** The ops that put every point of obj at level z: one op for the object's whole list of points (or its one point). */
export function everyPointOps(op, obj, z) {
  const kind = kindOf(obj);
  if (!kind) return [];
  const out = [];
  for (const f of kind.fields) {
    if (f.type === 'point' && obj[f.path]) out.push(op.setObject(obj.id, `${f.path}.z`, z));
    else if (f.type === 'points' && Array.isArray(obj[f.path])) out.push(op.setObject(obj.id, f.path, obj[f.path].map((p) => ({ x: p.x, y: p.y, z }))));
  }
  return out;
}

export default {
  name: 'LEVEL',
  aliases: ['LEV', 'ELEV'],
  description: 'Sets the level of a point, of every point of an object, or raises them all by an amount.',
  ribbon: [
    { tab: 'home', panel: 'Draw', label: 'Level', icon: 'level' },
    { tab: 'ctx-obj', panel: 'Modify', label: 'Level', icon: 'level', size: 'large' },
  ],
  menu: { when: 'object', label: 'Set level' },
  async run(ctx) {
    let objects = ctx.selectedObjects();
    if (!objects.length) {
      const id = await ctx.object({ text: 'Select a point, line or surface' });
      if (!id) return;
      objects = ctx.objects().filter((o) => o.id === id);
    }
    if (!objects.length) return;
    const single = objects.length === 1 ? objects[0] : null;
    if (single && kindOf(single) && kindOf(single).kind === 'point') {
      const now = single.at && fin(single.at.z) ? single.at.z : null;
      const v = await ctx.number({ text: `Specify the level of ${single.name} (ft)`, keywords: ['None', 'Raise'], def: now === null ? 'None' : now, ...LEVEL_SPEC });
      if (v === null) return;
      if (v === 'Raise') { await raise(ctx, objects); return; }
      const z = v === 'None' ? null : r3(v);
      if (z === now) { ctx.echo('Nothing changed: the point already has that level.'); return; }
      ctx.change([ctx.op.setObject(single.id, 'at.z', z)]);
      return;
    }
    // Every: every point to one level; Point: one point, by its number; Raise: all up or down by an amount.
    const keywords = single ? ['Every', 'Point', 'Raise'] : ['Every', 'Raise'];
    const how = await ctx.keyword({ text: `Set the level of ${single ? single.name : `${objects.length} objects`}: every point, ${single ? 'one point, ' : ''}or raise them`, join: ' ', keywords, def: 'Raise' });
    if (how === null) return;
    if (how === 'Raise') { await raise(ctx, objects); return; }
    if (how === 'Every') {
      const z = await ctx.number({ text: 'Specify the level for every point (ft)', def: 0, ...LEVEL_SPEC });
      if (z === null) return;
      ctx.changeAll(objects.flatMap((o) => everyPointOps(ctx.op, o, r3(z))));
      return;
    }
    // Point: one point of the one object, by its number as Properties shows it.
    const paths = pointPaths(single);
    const n = await ctx.number({ text: `Which point (1 to ${paths.length})`, def: 1, min: 1, max: paths.length });
    if (n === null) return;
    if (!Number.isInteger(n)) { ctx.echo('Enter a whole number.', 'error'); return; }
    const path = paths[n - 1];
    const p = getPath(single, path);
    const now = p && fin(p.z) ? p.z : null;
    const needs = kindOf(single).kind === 'surface';
    const v = await ctx.number({ text: `Specify the level of point ${n} (ft)`, keywords: needs ? [] : ['None'], def: now === null ? (needs ? 0 : 'None') : now, ...LEVEL_SPEC });
    if (v === null) return;
    const z = v === 'None' ? null : r3(v);
    if (z === now) { ctx.echo('Nothing changed: the point already has that level.'); return; }
    ctx.change([ctx.op.setObject(single.id, `${path}.z`, z)]);
  },
};

/** Raise (or lower) every point with a level of these objects by an amount: one move_object each. */
async function raise(ctx, objects) {
  const dz = await ctx.number({ text: 'Raise by (ft, a negative number lowers)', def: 0, min: -(LEVEL.max - LEVEL.min), max: LEVEL.max - LEVEL.min, unit: 'ft' });
  if (dz === null || dz === 0) return;
  const withLevels = objects.filter((o) => pointPaths(o).some((p) => { const q = getPath(o, p); return q && fin(q.z); }));
  const without = objects.length - withLevels.length;
  if (without) ctx.echo(`${without === 1 ? `${objects.find((o) => !withLevels.includes(o)).name} has` : `${without} objects have`} no levels, so ${without === 1 ? 'it was' : 'they were'} left as ${without === 1 ? 'it is' : 'they are'}.`);
  if (!withLevels.length) return;
  ctx.changeAll(withLevels.map((o) => ({ op: 'move_object', object: o.id, dx: 0, dy: 0, dz: r3(dz) })));
}
