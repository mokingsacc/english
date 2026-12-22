// The road center line commands, with the CAD original's names:
//   CREATEALIGNMENTLAYOUT (ALIGNMENT)   point by point, each corner rounded as it is drawn: its Radius option sets the
//                                       curve (the least for the design speed until it is set), Speed the design speed
//   CREATEALIGNMENTENTITIES             from a polyline, a line or an arc, or a curb of the roundabout, its arcs kept as
//                                       curves; it can round the corners that have none
//   REVERSEALIGNMENTDIRECTION           the stations run from the other end
//   STATIONOFFSET                       the station and offset of points along an alignment, with both elevations there
// The geometry is engine/alignment.js. Its profile is commands/profile.js.
import { kindOf, segmentsOf } from '../engine/objects.js';
import { layoutOf, nearestOn, roundCorners, pisOf, stationText } from '../engine/alignment.js';
import { profileOf, levelAt } from '../engine/profile.js';
import { roadCriteria, USUAL_SPEED } from '../engine/road-criteria.js';
import { roadCheck } from '../engine/road-checks.js';
import { resolveRules } from '../engine/rules.js';
import { groundOf, groundAt } from '../engine/ground.js';
import { arcBulge } from '../engine/curves.js';
import { r3 } from '../engine/kinds/fields.js';
import { isPt, samePlace } from './drawing.js';
import { drawing } from './draw-lines.js';

const FIELD = (path) => kindOf('alignment').fields.find((f) => f.path === path);
const MAX = FIELD('points').max;
const last = { speed: FIELD('speed').default, radius: null };   // kept for the next one while the page is open
const isRoad = (o) => !!o && o.kind === 'alignment';

/** The radius a new curve gets: hers, or the least for the design speed, up to the next 10 ft. */
function usualRadius(ctx) {
  return last.radius ?? Math.ceil(roadCriteria(resolveRules(ctx.project().rules), last.speed || USUAL_SPEED).radius / 10) * 10;
}

/** The one selected alignment, the drawing's only one, or the one she picks; null for Enter. */
export async function oneRoad(ctx, text = 'Select an alignment') {
  const roads = ctx.objects().filter(isRoad), picked = ctx.selectedObjects().filter(isRoad);
  if (picked.length === 1) return picked[0];
  if (!roads.length) { ctx.echo('There is no alignment in the drawing. CREATEALIGNMENTLAYOUT draws one.', 'error'); return null; }
  if (roads.length === 1) return roads[0];
  for (;;) {
    const v = await ctx.entity({ text });
    if (v === null) return null;
    const o = ctx.objectAt(v);
    if (isRoad(o)) return o;
    ctx.echo('That is not an alignment.', 'error');
  }
}

/** Adds an alignment, with other ops of the same step, and says what it is like and what is wrong with it for its speed. */
function create(ctx, points, { asked = null, more = [], words } = {}) {
  const had = new Set(ctx.objects().map((o) => o.id));
  const r = ctx.change([ctx.op.addObject({ kind: 'alignment', points, speed: last.speed }), ...more], words);
  const o = r.ok ? ctx.objects().find((x) => isRoad(x) && !had.has(x.id)) : null;
  if (!o) return;
  const L = layoutOf(o), small = asked ? L.curves.filter((c) => c.r < asked - 0.5) : [];
  ctx.echo(`${o.name}: ${L.length.toFixed(2)} ft, ${stationText(L.start)} to ${stationText(L.end)}, ${L.curves.length} curve${L.curves.length === 1 ? '' : 's'}.`);
  if (small.length) ctx.echo(`${small.length === 1 ? `The curve at point ${small[0].i + 1} is` : `The curves at points ${small.map((c) => c.i + 1).join(', ')} are`} smaller than ${asked} ft, since the pieces beside ${small.length === 1 ? 'it are' : 'them are'} too short for more.`);
  const c = roadCheck(o, ctx.project().rules), bad = (c ? c.items : []).filter((i) => i.status === 'fail');
  for (const i of bad.slice(0, 3)) ctx.echo(i.text, 'error');
}

const layout = {
  name: 'CREATEALIGNMENTLAYOUT',
  aliases: ['ALIGNMENT', 'CREATEALIGNMENT'],
  description: 'Draws a road center line point by point, with a curve at each corner and stations along it.',
  ribbon: { tab: 'home', panel: 'Create Design', label: 'Alignment', icon: 'alignment', size: 'large', flyout: [
    { label: 'Alignment Creation Tools', icon: 'alignment', args: [] },
    { label: 'Create Alignment from Objects', icon: 'alignment', command: 'CREATEALIGNMENTENTITIES', args: [] },
    { label: 'Create Best Fit Profile', icon: 'profile', command: 'CREATEPROFILELAYOUT', args: ['Fit'] },
  ] },
  async run(ctx) {
    const pts = [];
    const settings = () => `Design speed = ${last.speed ? `${last.speed} mph` : 'none'}  Curve radius = ${usualRadius(ctx)} ft`;
    ctx.echo(`Current settings: ${settings()}`);
    /** What is drawn so far with the cursor's point after it, its corners rounded. */
    const live = (c) => {
      const list = isPt(c) && !samePlace(c, pts[pts.length - 1]) ? [...pts, { x: c.x, y: c.y }] : pts, L = layoutOf({ points: roundCorners(list.map((p) => ({ ...p })), usualRadius(ctx)), start: 0 });
      return { pts: L.verts.map((v) => ({ ...v })), closed: false };
    };
    const change = async (word) => {
      if (word === 'Radius') {
        const r = await ctx.number({ text: 'Specify curve radius', keywords: ['Least for the speed'], def: usualRadius(ctx), min: 0, max: 1000000, unit: 'ft', decimals: 2 });
        last.radius = r === 'Least for the speed' ? null : r;
      } else {
        const v = await ctx.number({ text: 'Specify design speed', keywords: ['None'], def: last.speed || 'None', min: FIELD('speed').least, max: FIELD('speed').max, unit: 'mph' });
        last.speed = v === 'None' ? 0 : v;
        last.radius = null;
      }
      ctx.echo(settings());
    };
    let from = false;
    await drawing(ctx, async () => {
      while (pts.length < MAX) {
        const n = pts.length;
        const v = n
          ? await ctx.point({ text: 'Specify next point', keywords: n > 1 ? ['Radius', 'Speed', 'Undo'] : ['Radius', 'Speed'], base: pts[n - 1], band: 'line', sketch: live })
          : await ctx.point({ text: 'Specify start point', keywords: ['Radius', 'Speed', 'Object'] });
        if (v === null) return;
        if (v === 'Object') { from = true; return; }
        if (v === 'Radius' || v === 'Speed') { await change(v); continue; }
        if (v === 'Undo') { pts.pop(); continue; }
        if (isPt(v) && !(n && samePlace(v, pts[n - 1]))) pts.push({ x: v.x, y: v.y });
      }
      ctx.echo(`An alignment has at most ${MAX} points, so it ends here.`);
    }, () => {
      if (pts.length < 2) return;
      const R = usualRadius(ctx);
      create(ctx, stored(roundCorners(pts, R)), { asked: R || null });
    });
    if (from) await fromObject(ctx);
  },
};

const stored = (pts) => pts.map((p) => ({ x: r3(p.x), y: r3(p.y), z: null, ...(p.radius ? { radius: r3(p.radius) } : {}) }));

/** A drawing object's vertices, arcs as bulges, or null when it is no open line. */
function vertsOf(o) {
  if (!o) return null;
  if (o.kind === 'line') return o.closed ? null : o.points;
  if (o.kind === 'arc') { const [s] = segmentsOf(o); return s ? [{ ...s.a, bulge: arcBulge(s) }, { ...s.b }] : null; }
  return null;
}

async function fromObject(ctx) {
  let o = ctx.selectedObjects().find((x) => vertsOf(x)) || null;
  while (!o) {
    const v = await ctx.entity({ text: 'Select the line, arc or polyline' });
    if (v === null) return;
    const got = ctx.objectAt(v) || ctx.tracePick(v);
    if (vertsOf(got)) o = got; else ctx.echo(got && got.closed ? 'That shape is closed. An alignment needs two ends: BREAK it first.' : 'Cannot make an alignment from that object.', 'error');
  }
  let pts = pisOf(vertsOf(o));
  const way = await ctx.keyword({ text: 'Press Enter to accept alignment direction or', join: ' ', keywords: ['Accept', 'Reverse'], def: 'Accept' });
  if (way === null) return;
  if (way === 'Reverse') pts.reverse();
  let R = 0;
  const rounded = roundCorners(pts, 1).filter((p) => p.radius).length;
  if (rounded > pts.filter((p) => p.radius).length) {
    const yes = await ctx.keyword({ text: 'Add curves between tangents?', join: ' ', keywords: ['Yes', 'No'], def: 'Yes' });
    if (yes === null) return;
    if (yes === 'Yes') {
      const r = await ctx.number({ text: 'Specify curve radius', def: usualRadius(ctx), min: 1, max: 1000000, unit: 'ft', decimals: 2 });
      if (r === null) return;
      R = r;
      pts = roundCorners(pts, R);
    }
  }
  if (pts.length > MAX) { ctx.echo(`An alignment has at most ${MAX} points; that object would need ${pts.length}.`, 'error'); return; }
  const erase = ctx.objects().some((x) => x.id === o.id) ? await ctx.keyword({ text: 'Erase existing entities?', join: ' ', keywords: ['Yes', 'No'], def: 'No' }) : 'No';
  if (erase === null) return;
  create(ctx, stored(pts), { asked: R || null, more: erase === 'Yes' ? [ctx.op.removeObject(o.id)] : [], words: `Created an alignment from ${o.name || 'a line of the roundabout'}` });
}

const entities = {
  name: 'CREATEALIGNMENTENTITIES',
  aliases: ['ALIGNMENTFROMOBJECT'],
  description: 'Makes an alignment from a polyline, a line, an arc, or a line of the roundabout.',
  ribbon: { tab: 'modify', panel: 'Alignment', label: 'Alignment from Objects', icon: 'alignment' },
  menu: { when: 'object', label: 'Create Alignment', kinds: ['line', 'arc'] },
  run: fromObject,
};

const turnRound = {
  name: 'REVERSEALIGNMENTDIRECTION',
  aliases: [],
  description: 'Makes an alignment run the other way: its stations start from the other end.',
  ribbon: [{ tab: 'modify', panel: 'Alignment', label: 'Reverse Direction', icon: 'reverse' }, { tab: 'ctx-align', panel: 'Modify', label: 'Reverse Direction', icon: 'reverse' }],
  menu: { when: 'object', label: 'Reverse Direction', kinds: ['alignment'], group: 'Alignment' },
  async run(ctx) {
    const o = await oneRoad(ctx);
    if (o) ctx.change([ctx.puts(o, kindOf(o).reverse(o))], `Reversed ${o.name}`);
  },
};

/** The way to write an offset: 12.50 ft right. */
const sideWords = (v) => (Math.abs(v) < 0.005 ? 'on the line' : `${Math.abs(v).toFixed(2)} ft ${v > 0 ? 'right' : 'left'}`);

const stationOffset = {
  name: 'STATIONOFFSET',
  aliases: ['STAOFF'],
  description: 'Tells the station and offset of points along an alignment, with the finished and existing elevations.',
  ribbon: [{ tab: 'analyze', panel: 'Inquiry', label: 'Station Offset', icon: 'alignment' }, { tab: 'ctx-align', panel: 'Analyze', label: 'Station Offset', icon: 'dist', size: 'large' }],
  menu: { when: 'object', label: 'Station and Offset...', kinds: ['alignment'], group: 'Alignment' },
  async run(ctx) {
    const o = await oneRoad(ctx);
    if (!o) return;
    const L = layoutOf(o), P = profileOf(o.profile), ground = groundOf(ctx.objects()), at = ground ? groundAt(ground) : null;
    for (;;) {
      const p = await ctx.point({ text: `Specify point beside ${o.name}` });
      if (!isPt(p)) return;
      const n = nearestOn(L, p), z = P ? levelAt(P, L.start + n.d) : null, g = at ? at(p.x, p.y) : null;
      const beyond = Math.abs(n.away - Math.abs(n.offset)) > 0.01 || ((n.d <= 0 || n.d >= L.length) && Math.abs((p.x - n.x) * Math.cos(n.dir) + (p.y - n.y) * Math.sin(n.dir)) > 0.01);
      if (beyond) { ctx.echo(`That point is past the ${n.d <= 0 ? 'start' : 'end'} of ${o.name}.`, 'error'); continue; }
      ctx.echo(`Station ${stationText(L.start + n.d)}   Offset ${sideWords(n.offset)}${z === null ? '' : `   Finished ${z.toFixed(2)}`}${g === null ? '' : `   Ground at the point ${g.toFixed(2)}`}`, 'done');
    }
  },
};

export default [layout, entities, turnRound, stationOffset];
