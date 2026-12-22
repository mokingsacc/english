// The Inquiry commands, which change nothing, with the CAD original's answers:
//   DIST (DI)   the distance, angle, bearing and grade between two points, or along several
//   AREA (AA)   the area and perimeter of points she clicks, of objects, or of several added and taken away
//   LIST (LI)   everything about the objects picked        ID   the coordinates of a point        UNITS
import { propsOf, typeNameOf, measuresOf, segmentsOf } from '../engine/objects.js';
import { stationText } from '../engine/alignment.js';
import { layerOf, layerNamed, colorName } from '../engine/layers.js';
import { segLength } from '../engine/curves.js';
import { quadrant } from '../engine/format.js';
import { zoneText } from '../app/sample.js';
import { DEG, isPt } from './drawing.js';

const fin = Number.isFinite;
const f4 = (v) => v.toFixed(4);

/** A direction, radians counterclockwise from east, as a quadrant bearing to the second: N 45d30'15" E. */
export const quadrantBearing = (angle) => quadrant(90 - angle * DEG);

/** The lines DIST answers with for two points. */
export function distanceLines(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, both = fin(a.z) && fin(b.z), dz = both ? b.z - a.z : 0;
  const flat = Math.hypot(dx, dy), way = Math.atan2(dy, dx), deg = ((way * DEG) % 360 + 360) % 360;
  return [
    `Distance = ${f4(Math.hypot(flat, dz))},  Angle in XY Plane = ${deg.toFixed(4)},  Angle from XY Plane = ${(Math.atan2(dz, flat) * DEG).toFixed(4)}`,
    `Delta X = ${f4(dx)},  Delta Y = ${f4(dy)},  Delta Z = ${f4(dz)}`,
    ...(flat > 0 ? [`Bearing = ${quadrantBearing(way)}${both ? `,  Grade = ${((dz / flat) * 100).toFixed(2)}%` : ''}`] : []),
  ];
}

const dist = {
  name: 'DIST',
  aliases: ['DI'],
  description: 'Measures the distance, bearing and grade between two points.',
  transparent: true,
  ribbon: [
    { tab: 'analyze', panel: 'Inquiry', label: 'Distance', icon: 'dist', size: 'large' },
  ],
  async run(ctx) {
    const a = await ctx.point({ text: 'Specify first point' });
    if (!isPt(a)) return;
    const b = await ctx.point({ text: 'Specify second point', keywords: ['Multiple points'], base: a, band: 'line' });
    if (isPt(b)) { for (const l of distanceLines(a, b)) ctx.echo(l, 'done'); return; }
    if (b !== 'Multiple points') return;
    const pts = [a];
    const total = () => pts.slice(1).reduce((t, p, i) => t + Math.hypot(p.x - pts[i].x, p.y - pts[i].y, fin(p.z) && fin(pts[i].z) ? p.z - pts[i].z : 0), 0);
    for (;;) {
      const p = await ctx.point({ text: 'Specify next point', keywords: pts.length > 1 ? ['Close', 'Undo', 'Total'] : ['Total'], def: 'Total', base: pts[pts.length - 1], band: 'line', sketch: { pts: pts.slice(), closed: false } });
      if (p === null || p === 'Total') break;
      if (p === 'Undo') { pts.pop(); ctx.echo(`Distance = ${f4(total())}`); continue; }
      if (p === 'Close') { pts.push(pts[0]); break; }
      pts.push(p);
      ctx.echo(`Distance = ${f4(total())}`);
    }
    ctx.echo(`Distance = ${f4(total())}`, 'done');
  },
};

/** The area and length of a ring of points, or null when it is no shape. */
function ringOf(pts) {
  const o = pts[0];
  let a = 0, l = 0;
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; a += (p.x - o.x) * (q.y - o.y) - (q.x - o.x) * (p.y - o.y); l += Math.hypot(q.x - p.x, q.y - p.y); });
  return { area: Math.abs(a) / 2, length: l };
}
/** An object's own area and the length round it; an open polyline is closed by a straight line for its area, as the CAD original does. */
export function areaOf(o) {
  if (o.kind === 'circle') return { area: Math.PI * o.radius ** 2, length: 2 * Math.PI * o.radius, round: 'Circumference' };
  const segs = o.kind === 'line' || o.kind === 'arc' ? segmentsOf(o) : [];
  if (o.kind === 'surface') { const m = Object.fromEntries(measuresOf(o).map((x) => [x.id, x.value])); return m.area > 0 ? { area: m.area, length: null } : null; }
  if (!segs.length || (segs.length === 1 && segs[0].type === 'line')) return null;
  const o0 = segs[0].a;
  let a = 0, l = 0;
  for (const s of segs) {
    a += ((s.a.x - o0.x) * (s.b.y - o0.y) - (s.b.x - o0.x) * (s.a.y - o0.y)) / 2;
    if (s.type === 'arc') a += (s.r * s.r * (s.sweep - Math.sin(s.sweep))) / 2;
    l += segLength(s);
  }
  return { area: Math.abs(a), length: l, round: o.closed ? 'Perimeter' : 'Length' };
}
const areaLine = (m) => `Area = ${f4(m.area)}${m.area >= 1000 ? ` (${(m.area / 43560).toFixed(4)} acres)` : ''}${m.length === null ? '' : `, ${m.round || 'Perimeter'} = ${f4(m.length)}`}`;

const area = {
  name: 'AREA',
  aliases: ['AA'],
  description: 'Measures the area and perimeter of points, or of closed objects.',
  ribbon: [{ tab: 'analyze', panel: 'Inquiry', label: 'Area', icon: 'area', size: 'large' }],
  async run(ctx) {
    let sign = 0, total = 0;
    const add = (m) => { ctx.echo(areaLine(m), 'done'); if (sign) { total += sign * m.area; ctx.echo(`Total area = ${f4(total)}`, 'done'); } };
    const mode = () => (sign > 0 ? ' (ADD mode)' : sign < 0 ? ' (SUBTRACT mode)' : '');
    for (;;) {
      const first = await ctx.point({ text: 'Specify first corner point', keywords: sign ? ['Object', sign > 0 ? 'Subtract area' : 'Add area', 'eXit'] : ['Object', 'Add area', 'Subtract area'], def: sign ? undefined : 'Object' });
      if (first === null || first === 'eXit') return;
      if (first === 'Add area') { sign = 1; continue; }
      if (first === 'Subtract area') { sign = -1; continue; }
      if (first === 'Object') {
        for (;;) {
          const v = await ctx.entity({ text: `${mode().trim() ? `${mode().trim()} ` : ''}Select objects`, areas: true });
          if (v === null) break;
          const o = ctx.objectAt(v) || ctx.tracePick(v), m = o ? areaOf(o) : null;
          if (!m) ctx.echo('Selected object does not have an area.', 'error'); else { add(m); if (!sign) return; }
        }
        if (!sign) return;
        continue;
      }
      const pts = [first];
      for (;;) {
        const p = await ctx.point({ text: `${mode().trim() ? `${mode().trim()} ` : ''}Specify next point`, keywords: pts.length > 2 ? ['Undo', 'Total'] : pts.length > 1 ? ['Undo'] : [], def: pts.length > 2 ? 'Total' : undefined, base: pts[pts.length - 1], band: 'line', sketch: (c) => ({ pts: [...pts, c], closed: true }) });
        if (p === null) { if (pts.length < 3) return; break; }
        if (p === 'Total') break;
        if (p === 'Undo') { pts.pop(); continue; }
        pts.push(p);
      }
      add(ringOf(pts));
      if (!sign) return;
    }
  },
};

const list = {
  name: 'LIST',
  aliases: ['LI', 'LS'],
  description: 'Lists everything about the objects you pick.',
  ribbon: [{ tab: 'analyze', panel: 'Inquiry', label: 'List', icon: 'list' }],
  async run(ctx) {
    const set = await ctx.pickSet({ without: 'Properties and Check show the roundabout' });
    if (!set) return;
    for (const o of set.objects.slice(0, 50)) {
      const l = layerNamed(ctx.project(), layerOf(o));
      ctx.echo(`${typeNameOf(o).toUpperCase()}   ${o.name}   Layer: "${layerOf(o)}"${l ? `   Color: ${colorName(l.color)} (ByLayer)   Linetype: ${l.linetype}` : ''}   Id: ${o.id}`, 'done');
      const say = (p) => `${p.label.padStart(18)}  ${p.value === null || p.value === undefined || p.value === '' ? '(none)' : typeof p.value === 'number' ? (p.count ? String(p.value) : f4(p.value)) : p.value === true ? 'Yes' : p.value === false ? 'No' : String(p.value).replace(/\n/g, ' / ')}${p.unit && p.unit !== 'ft' ? ` ${p.unit}` : ''}`;
      for (const p of propsOf(o)) if (p.value === null || typeof p.value !== 'object') ctx.echo(say(p));
      const pts = Array.isArray(o.points) ? o.points : [];
      if (o.kind === 'line') pts.slice(0, 200).forEach((p, i) => ctx.echo(`     at point ${i + 1}  X= ${f4(p.x)}  Y= ${f4(p.y)}${fin(p.z) ? `  Z= ${f4(p.z)}` : ''}${p.bulge ? `  bulge ${p.bulge}` : ''}`));
      if (o.kind === 'line' && pts.length > 200) ctx.echo(`     and ${pts.length - 200} more points`);
      if (o.kind === 'alignment') {
        pts.forEach((p, i) => ctx.echo(`     PI ${i + 1}  X= ${f4(p.x)}  Y= ${f4(p.y)}${p.radius ? `  radius ${f4(p.radius)}` : ''}`));
        o.profile.forEach((p, i) => ctx.echo(`     PVI ${i + 1}  station ${stationText(p.s)}  elevation ${f4(p.z)}${p.length ? `  curve ${f4(p.length)}` : ''}`));
      }
    }
    if (set.objects.length > 50) ctx.echo(`and ${set.objects.length - 50} more objects.`);
  },
};

const id = {
  name: 'ID',
  aliases: [],
  description: 'Tells the coordinates of a point.',
  transparent: true,
  ribbon: [{ tab: 'analyze', panel: 'Inquiry', label: 'ID Point', icon: 'id' }],
  async run(ctx) {
    const p = await ctx.point({ text: 'Specify point' });
    if (isPt(p)) ctx.echo(`X = ${f4(p.x)}     Y = ${f4(p.y)}     Z = ${fin(p.z) ? f4(p.z) : '(no elevation there)'}`, 'done');
  },
};

const units = {
  name: 'UNITS',
  aliases: ['UN'],
  description: 'Says what units and coordinate zone the drawing is in.',
  async run(ctx) {
    ctx.echo('Length: decimal US survey feet, 1 unit = 1 foot. Angles: decimal degrees, counterclockwise from east; a leg\'s bearing is clockwise from north.', 'done');
    ctx.echo(`Coordinates: ${zoneText(ctx.project().epsg)}. SITE changes the place.`, 'done');
  },
};

export default [dist, area, list, id, units];
