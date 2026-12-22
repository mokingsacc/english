// The commands that set elevations on drawn objects:
//   EDITELEVATIONS       one point: its elevation, typed; None takes it away. A line, a surface or several objects: Every
//                        (every point to one elevation), Point (one point of a single object, by its number counting from
//                        1, as the Properties palette shows it) or Raise.
//   RAISELOWERFEATURES   every point that has an elevation, up or down by an amount, as the CAD original's Raise/Lower does;
//                        points with none stay as they are.
// Each answer is one step for U; Every and Raise on more than one change can hold (many objects, or several large
// surfaces, one surface's whole list of points being large) go as several changes (ctx.changeAll).
import { kindOf, getPath } from '../engine/objects.js';
import { LEVEL } from '../engine/kinds/fields.js';

const fin = Number.isFinite;
const r3 = (v) => Math.round(v * 1000) / 1000;
const SPEC = { min: LEVEL.min, max: LEVEL.max, unit: 'ft' };
const SAME = 'Nothing changed: the point already has that elevation.';

/**
 * The path of each point an object has that can have an elevation: 'at' for a point, 'points.0' to 'points.<n-1>' for a
 * line or a surface. An alignment has none: its elevations are its profile's.
 */
export function pointPaths(obj) {
  const kind = kindOf(obj);
  if (!kind) return [];
  const out = [];
  for (const f of kind.fields) {
    if (f.type === 'point') out.push(f.path);
    else if (f.type === 'points' && !f.flat && Array.isArray(obj[f.path])) obj[f.path].forEach((_, i) => out.push(`${f.path}.${i}`));
  }
  return out;
}

/** The ops that put every point of obj at elevation z: one op for the object's whole list of points (or its one point). */
export function everyPointOps(op, obj, z) {
  const kind = kindOf(obj);
  if (!kind) return [];
  const out = [];
  for (const f of kind.fields) {
    if (f.type === 'point' && obj[f.path]) out.push(op.setObject(obj.id, `${f.path}.z`, z));
    else if (f.type === 'points' && !f.flat && Array.isArray(obj[f.path])) out.push(op.setObject(obj.id, f.path, obj[f.path].map((p) => ({ ...p, z }))));
  }
  return out;
}

const edit = {
  name: 'EDITELEVATIONS',
  aliases: ['LEVEL', 'LEV'],
  description: 'Sets the elevation of a point, of every point of an object, or raises them all by an amount.',
  ribbon: [
    { tab: 'modify', panel: 'Ground Data', label: 'Edit Elevations', icon: 'level', size: 'large' },
    { tab: 'ctx-obj', panel: 'Modify', label: 'Edit Elevations', icon: 'level', size: 'large', not: ['alignment'] },
  ],
  menu: { when: 'object', label: 'Edit Elevations...' },
  async run(ctx) {
    const set = await ctx.pickSet();
    if (!set) return;
    const { objects } = set, single = objects.length === 1 ? objects[0] : null, paths = single ? pointPaths(single) : [];
    if (objects.every((o) => !pointPaths(o).length)) { ctx.echo(`The elevations of ${single ? single.name : 'an alignment'} are in its profile. Use PROFILE to set them, or RAISELOWERFEATURES to move them all up or down.`); return; }
    if (paths.length === 1) {
      const at = getPath(single, paths[0]), now = at && fin(at.z) ? at.z : null;
      const v = await ctx.number({ text: `Specify elevation of ${single.name}`, keywords: ['None', 'Raise'], def: now === null ? 'None' : now, ...SPEC });
      if (v === null) return;
      if (v === 'Raise') { await raise(ctx, objects); return; }
      const z = v === 'None' ? null : r3(v);
      if (z === now) { ctx.echo(SAME); return; }
      ctx.change([ctx.op.setObject(single.id, `${paths[0]}.z`, z)]);
      return;
    }
    // Every: every point to one elevation; Point: one point, by its number; Raise: all up or down by an amount.
    const how = await ctx.keyword({ text: `Edit elevations of ${single ? single.name : `${objects.length} objects`}`, join: ' ', keywords: single ? ['Every point', 'one Point', 'Raise or lower'] : ['Every point', 'Raise or lower'], def: 'Raise or lower' });
    if (how === null) return;
    if (how === 'Raise or lower') { await raise(ctx, objects); return; }
    if (how === 'Every point') {
      const z = await ctx.number({ text: 'Specify elevation for every point', def: 0, ...SPEC });
      if (z === null) return;
      ctx.changeAll(objects.flatMap((o) => everyPointOps(ctx.op, o, r3(z))));
      return;
    }
    // One point of the one object, by its number as Properties shows it.
    const n = await ctx.number({ text: `Enter point number (1 to ${paths.length})`, def: 1, min: 1, max: paths.length, whole: true });
    if (n === null) return;
    const p = getPath(single, paths[n - 1]), now = p && fin(p.z) ? p.z : null;
    const needs = kindOf(single).kind === 'surface';
    const v = await ctx.number({ text: `Specify elevation of point ${n}`, keywords: needs ? [] : ['None'], def: now === null ? (needs ? 0 : 'None') : now, ...SPEC });
    if (v === null) return;
    const z = v === 'None' ? null : r3(v);
    if (z === now) { ctx.echo(SAME); return; }
    ctx.change([ctx.op.setObject(single.id, `${paths[n - 1]}.z`, z)]);
  },
};

let lastRaise = 1;
/** Raise (or lower) every point with an elevation of these objects by an amount: one move_object each. */
async function raise(ctx, objects) {
  const dz = await ctx.number({ text: 'Specify elevation difference', def: lastRaise, min: -(LEVEL.max - LEVEL.min), max: LEVEL.max - LEVEL.min, unit: 'ft' });
  if (dz === null || dz === 0) return;
  lastRaise = dz;
  const withZ = objects.filter((o) => pointPaths(o).some((p) => { const q = getPath(o, p); return q && fin(q.z); }));
  const without = objects.length - withZ.length;
  if (without) ctx.echo(`${without === 1 ? `${objects.find((o) => !withZ.includes(o)).name} has` : `${without} objects have`} no elevations, so ${without === 1 ? 'it was' : 'they were'} left as ${without === 1 ? 'it is' : 'they are'}.`);
  if (!withZ.length) return;
  ctx.changeAll(withZ.map((o) => ctx.op.moveObject(o.id, 0, 0, r3(dz))), `${dz > 0 ? 'Raised' : 'Lowered'} ${withZ.length === 1 ? withZ[0].name : `${withZ.length} objects`} by ${Math.abs(r3(dz))} ft`);
}
const raiseLower = {
  name: 'RAISELOWERFEATURES',
  aliases: [],
  description: 'Raises or lowers whole objects by an amount.',
  ribbon: [{ tab: 'modify', panel: 'Ground Data', label: 'Raise/Lower', icon: 'level' }],
  async run(ctx) { const set = await ctx.pickSet(); if (set) await raise(ctx, set.objects); },
};

export default [edit, raiseLower];
