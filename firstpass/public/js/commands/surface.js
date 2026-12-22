// CREATESURFACE (SURF): makes a TIN surface (ground from points with elevations) in one of two ways:
//   Objects    from the selected points, lines and surfaces: every point of theirs that has an elevation (points with
//              none are left out, and she is told how many); the objects she picked stay as they are.
//   Grid       a square grid of points at one elevation: its center (the middle of the view by default), its size, the
//              spacing between points and the elevation, at most 5,000 points.
// Then the contour interval, and the surface is one change. The default is Objects when something is selected.
// ADDSURFACEBOUNDARIES: the outer edge of a surface, from a closed line of hers or of a drawing attached under the design; the
// ground outside it is left out. Remove takes it away again.
import { kindOf } from '../engine/objects.js';
import { LEVEL, COORD } from '../engine/kinds/fields.js';
import { objKey } from '../app/selection.js';
import { flatten, flattenArc } from '../engine/curves.js';
import { vertsAt, CLOSED } from '../engine/import/sheet.js';
import { fewer } from '../engine/import/thin.js';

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

const create = {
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

/** The corners of a closed line, circle or path of an attached drawing, its arcs as short pieces; null when it is open. */
export function closedLoop(ctx, key) {
  const o = ctx.objects().find((x) => objKey(x.id) === key), at = o ? null : ctx.app.bases.at(key);
  if (o && o.kind === 'circle') return flattenArc({ c: o.center, r: o.radius }, null).map((p) => ({ x: r3(p.x), y: r3(p.y) }));
  const pts = o ? o.points : at ? vertsAt(at.base.sheet, at.i) : null;
  if (!pts || pts.length < 3) return null;
  const a = pts[0], b = pts[pts.length - 1], shut = o ? !!o.closed : (at.base.sheet.p[at.i * 5 + 3] & CLOSED) > 0;
  const meets = Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
  if (!shut && !meets) return null;
  const list = flatten(shut || !meets ? pts : pts.slice(0, -1), true).pts.map((p) => ({ x: r3(p.x), y: r3(p.y) }));
  const f = list[0], l = list[list.length - 1];
  return f.x === l.x && f.y === l.y ? list.slice(0, -1) : list;
}
const EDGE = kindOf('surface').fields.find((f) => f.path === 'boundary');

const boundary = {
  name: 'ADDSURFACEBOUNDARIES',
  aliases: ['ADDBOUNDARY'],
  description: 'Sets the outer boundary of a surface from a closed line; the ground outside it is left out.',
  ribbon: [{ tab: 'modify', panel: 'Ground Data', label: 'Add Boundary', icon: 'boundary' }],
  menu: { when: 'object', label: 'Add Boundary', kinds: ['surface'] },
  async run(ctx) {
    const all = ctx.objects().filter((o) => o.kind === 'surface'), picked = ctx.selectedObjects().filter((o) => o.kind === 'surface');
    if (!all.length) { ctx.echo('There is no surface in this drawing. CREATESURFACE or LANDXMLIN makes one.', 'error'); return; }
    let s = picked.length === 1 ? picked[0] : all.length === 1 ? all[0] : null;
    while (!s) {
      const p = await ctx.entity({ text: 'Select surface', areas: true });
      if (!p) return;
      const o = ctx.objectAt(p);
      if (o && o.kind === 'surface') s = o; else ctx.echo('That is not a surface.', 'error');
    }
    ctx.clearPicked();
    for (;;) {
      const p = await ctx.entity({ text: `Select objects for the boundary of ${s.name}`, keywords: s.boundary ? ['Remove'] : [], bases: 'too' });
      if (!p) return;
      if (p === 'Remove') { ctx.change([ctx.op.setObject(s.id, 'boundary', null)]); return; }
      let loop = closedLoop(ctx, p.key);
      if (!loop) { ctx.echo('A boundary needs a closed line. Close it first (PEDIT, Close), or pick another.', 'error'); continue; }
      for (let tol = 0.02; loop.length > EDGE.max; tol *= 2) loop = fewer(loop, tol);
      if (ctx.change([ctx.op.setObject(s.id, 'boundary', loop)]).ok) return;
    }
  },
};

export default [create, boundary];
