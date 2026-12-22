// COGO points (docs/design.md, Phase 2):
//   POINT (PO, CREATEPOINTS)   places points one after another, each with a description and an elevation, with Civil 3D's
//                              prompts; a snap to something that has an elevation offers that elevation
//   DIVIDE (DIV)               points that share a line, an arc or a circle into equal parts
//   MEASURE (ME)               points every so many feet along one, from the end nearest the pick; both take the
//                              roundabout's own curbs and circles too
// Each point placed is its own change, so U takes back the last one; DIVIDE and MEASURE are one change.
import { LEVEL } from '../engine/kinds/fields.js';
import { segmentsOf } from '../engine/objects.js';
import { segAt, nearestPiece } from '../engine/edit.js';
import { segLength } from '../engine/curves.js';
import { isPt, placed, r3 } from './drawing.js';

const fin = Number.isFinite;
const MOST = 2000;
let lastWords = '', lastElevation = null;

const point = {
  name: 'POINT',
  aliases: ['PO', 'CREATEPOINTS', 'CREATEPOINTMANUAL'],
  description: 'Places points, each with a description and an elevation if you give them.',
  ribbon: [{ tab: 'home', panel: 'Create Ground Data', label: 'Points', icon: 'point', size: 'large',
    flyout: [{ label: 'Create Points - Manual', icon: 'point' }, { label: 'Divide an Object', icon: 'divide', command: 'DIVIDE' }, { label: 'Measure an Object', icon: 'divide', command: 'MEASURE' }] }],
  async run(ctx) {
    for (;;) {
      const p = await ctx.point({ text: 'Please specify a location for the new point' });
      if (!isPt(p)) return;
      const words = await ctx.text({ text: 'Enter a point description', def: lastWords || '.', defValue: lastWords || '' });
      let z = fin(p.z) ? p.z : null;
      // An elevation typed as x,y,z is the point's own; a snapped one is offered, as is the last point's.
      const v = await ctx.number({ text: 'Specify a point elevation', hidden: ['None', '.'], def: fin(z) ? z : lastElevation === null ? '.' : lastElevation, defValue: fin(z) ? z : lastElevation === null ? 'None' : lastElevation, min: LEVEL.min, max: LEVEL.max, unit: 'ft' });
      z = typeof v === 'number' ? v : null;
      const description = words === '.' || words === null ? '' : words;
      lastWords = description;
      lastElevation = z;
      const r = ctx.change([ctx.draws('point', { at: { ...placed(p), z: z === null ? null : r3(z) }, ...(description ? { description } : {}) }, null)]);
      if (!r.ok) return;
    }
  },
};

/** Places along an object, d feet from its start each: [{ x, y, z }]. */
export function placesAlong(obj, distances) {
  const segs = segmentsOf(obj), out = [];
  let k = 0, before = 0;
  for (const d of distances) {
    while (k < segs.length - 1 && d > before + segLength(segs[k]) + 1e-9) { before += segLength(segs[k]); k++; }
    const s = segs[k], t = Math.max(0, Math.min(1, (d - before) / segLength(s)));
    const az = obj.kind === 'line' ? s.a.z : obj.center.z, bz = obj.kind === 'line' ? s.b.z : obj.center.z;
    out.push({ ...segAt(s, t), z: fin(az) && fin(bz) ? az + (bz - az) * t : null });
  }
  return out;
}
const lengthOf = (obj) => segmentsOf(obj).reduce((n, s) => n + segLength(s), 0);
const alongAny = (o) => ['line', 'arc', 'circle'].includes(o.kind);

async function pickOne(ctx, verb) {
  const before = ctx.selectedObjects().filter(alongAny);
  if (before.length === 1) return { o: before[0], at: null };
  for (;;) {
    const v = await ctx.entity({ text: `Select object to ${verb}` });
    if (v === null) return null;
    const o = ctx.objectAt(v) || ctx.tracePick(v);
    if (o && alongAny(o)) return { o: { name: "the roundabout's line", ...o }, at: v.at };
    ctx.echo(`Cannot ${verb} that object. Pick a line, a polyline, an arc or a circle.`, 'error');
  }
}
function placePoints(ctx, places, what) {
  if (!places.length) return;
  if (places.length > MOST) { ctx.echo(`That makes ${places.length.toLocaleString('en-US')} points; a drawing holds at most ${MOST.toLocaleString('en-US')} objects.`, 'error'); return; }
  ctx.changeAll(places.map((p) => ctx.draws('point', { at: placed(p) }, null)), what);
}

const divide = {
  name: 'DIVIDE',
  aliases: ['DIV'],
  description: 'Places points that share an object into equal parts.',
  async run(ctx) {
    const got = await pickOne(ctx, 'divide');
    if (!got) return;
    const n = await ctx.number({ text: 'Enter the number of segments', min: 2, max: 32767, whole: true });
    if (n === null) return;
    const L = lengthOf(got.o), closed = got.o.kind === 'circle' || got.o.closed;
    placePoints(ctx, placesAlong(got.o, Array.from({ length: closed ? n : n - 1 }, (_, i) => (L * (closed ? i : i + 1)) / n)), `Divided ${got.o.name} into ${n}`);
  },
};

const measure = {
  name: 'MEASURE',
  aliases: ['ME'],
  description: 'Places points every so many feet along an object.',
  async run(ctx) {
    const got = await pickOne(ctx, 'measure');
    if (!got) return;
    const d = await ctx.distance({ text: 'Specify length of segment' });
    if (typeof d !== 'number') return;
    const L = lengthOf(got.o);
    if (!(d > 0)) { ctx.echo('Value must be positive and nonzero.', 'error'); return; }
    if (d > L) { ctx.echo(`Object is not that long: it is ${L.toFixed(2)} ft.`, 'error'); return; }
    // From the end nearest the pick, as the CAD original measures; a circle and a closed shape from their start.
    let back = false;
    if (got.at && got.o.kind === 'line' && !got.o.closed) {
      const near = nearestPiece(got.o, got.at);
      let along = near.t * segLength(near.seg);
      for (const s of segmentsOf(got.o)) { if (s.i === near.seg.i) break; along += segLength(s); }
      back = along > L / 2;
    }
    const n = Math.floor(L / d + 1e-9), list = Array.from({ length: n }, (_, i) => (i + 1) * d).filter((x) => x < L - 1e-6);
    placePoints(ctx, placesAlong(got.o, back ? list.map((x) => L - x) : list), `Measured ${got.o.name} every ${d.toFixed(2)} ft`);
  },
};

export default [point, divide, measure];
