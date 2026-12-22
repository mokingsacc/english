// CREATESURFACE (SURF): makes a TIN surface (ground from points with elevations) in one of two ways:
//   Objects    from the selected points, lines and surfaces: every point of theirs that has an elevation (points with
//              none are left out, and she is told how many); the objects she picked stay as they are.
//   Grid       a square grid of points at one elevation: its center (the middle of the view by default), its size, the
//              spacing between points and the elevation, at most 5,000 points.
// Then the contour interval, and the surface is one change. The default is Objects when something is selected.
import { kindOf } from '../engine/objects.js';
import { LEVEL, COORD } from '../engine/kinds/fields.js';

const fin = Number.isFinite;
const r3 = (v) => Math.round(v * 1000) / 1000;
const POINTS = kindOf('surface').fields.find((f) => f.path === 'points');
const INTERVAL = kindOf('surface').fields.find((f) => f.path === 'interval');
const MAX = POINTS.max;
const whole = (n) => n.toLocaleString('en-US');

/**
 * Every point with an elevation of these objects, in order, each place once: { points, noLevel }. An alignment gives the
 * points of its finished line (kind.levels).
 */
export function levelPoints(objects) {
  const points = [], seen = new Set();
  let noLevel = 0;
  for (const o of objects) {
    const kind = kindOf(o);
    if (!kind) continue;
    for (const f of kind.levels ? [null] : kind.fields.filter((x) => !x.flat)) {
      const list = !f ? kind.levels(o) : f.type === 'point' ? [o[f.path]] : f.type === 'points' && Array.isArray(o[f.path]) ? o[f.path] : [];
      for (const p of list) {
        if (!p || !fin(p.x) || !fin(p.y)) continue;
        if (!fin(p.z)) { noLevel++; continue; }
        const k = `${p.x},${p.y}`;
        if (seen.has(k)) continue;
        seen.add(k);
        points.push({ x: p.x, y: p.y, z: p.z });
      }
    }
  }
  return { points, noLevel };
}

/** The points of a square grid: n by n points, spacing apart, centered on c, all at elevation z. */
export function gridPoints(c, size, spacing, z) {
  const n = Math.floor(size / spacing + 1e-9) + 1;
  const start = { x: c.x - ((n - 1) * spacing) / 2, y: c.y - ((n - 1) * spacing) / 2 };
  const out = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out.push({ x: r3(start.x + i * spacing), y: r3(start.y + j * spacing), z: r3(z) });
  return out;
}

/** How many points a grid of this size and spacing has. */
export const gridCount = (size, spacing) => (Math.floor(size / spacing + 1e-9) + 1) ** 2;

export default {
  name: 'CREATESURFACE',
  aliases: ['SURF', 'SURFACE'],
  description: 'Makes a TIN surface from points and lines that have elevations, or a level grid.',
  ribbon: [
    { tab: 'home', panel: 'Create Ground Data', label: 'Surfaces', icon: 'surface', size: 'large', flyout: [{ label: 'Create Surface from Objects', icon: 'surface', args: ['O'] }, { label: 'Create Surface from Grid', icon: 'surface', args: ['G'] }] },
  ],
  menu: { when: 'object', label: 'Create Surface from These' },
  async run(ctx) {
    const how = await ctx.keyword({ text: 'Create surface from', join: ' ', keywords: ['Objects', 'Grid'], def: ctx.selectedObjects().length ? 'Objects' : 'Grid' });
    if (how === null) return;
    let points;
    if (how === 'Objects') {
      const set = await ctx.pickSet();
      if (!set) return;
      const got = levelPoints(set.objects);
      if (got.noLevel) ctx.echo(`${whole(got.noLevel)} ${got.noLevel === 1 ? 'point has' : 'points have'} no elevation, so ${got.noLevel === 1 ? 'it was' : 'they were'} left out.`);
      if (got.points.length < POINTS.min) { ctx.echo(`A surface needs at least ${POINTS.min} points with an elevation; the selection has ${got.points.length}.`, 'error'); return; }
      if (got.points.length > MAX) { ctx.echo(`A surface takes at most ${whole(MAX)} points; the selection has ${whole(got.points.length)}.`, 'error'); return; }
      points = got.points;
    } else {
      const mid = ctx.viewCenter();
      const c = await ctx.point({ text: 'Specify center of grid', def: 'middle of the view', defValue: { x: r3(mid.x), y: r3(mid.y) } });
      if (!c || typeof c !== 'object') return;
      const size = await ctx.number({ text: 'Specify size of grid', def: 200, min: 1, max: COORD.max - COORD.min, unit: 'ft' });
      if (size === null) return;
      let spacing;
      for (;;) {
        const least = size / (Math.floor(Math.sqrt(MAX)) - 1);
        spacing = await ctx.number({ text: 'Specify grid spacing', def: Math.max(least, Math.min(10, size)), min: 0.1, max: size, unit: 'ft' });
        if (spacing === null) return;
        const n = gridCount(size, spacing);
        if (n <= MAX) break;
        ctx.echo(`That makes ${whole(n)} points; a surface takes at most ${whole(MAX)}. Make the spacing at least ${least.toFixed(2)} ft.`, 'error');
      }
      const z = await ctx.number({ text: 'Specify elevation', def: fin(c.z) ? c.z : 0, min: LEVEL.min, max: LEVEL.max, unit: 'ft' });
      if (z === null) return;
      points = gridPoints(c, size, spacing, z);
    }
    const interval = await ctx.number({ text: 'Specify contour interval', def: INTERVAL.default, min: INTERVAL.min, max: INTERVAL.max, unit: 'ft' });
    if (interval === null) return;
    ctx.change([ctx.op.addObject({ kind: 'surface', points, interval })]);
  },
};
