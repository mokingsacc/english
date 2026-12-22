// The alignment kind: a road center line, set out from its points of intersection (PIs) with circular curves between
// its straight pieces, stations along it, and, when it has one, a finished profile of grades and vertical curves.
//   alignment = { id: 'AL1', kind: 'alignment', name: 'Main Street', points: [{ x, y, z: null, radius? }], start: 0,
//                 speed: 45, labels: 6, profile: [{ s, z, length? }] }     speed 0: a road that is there already, not judged
// engine/alignment.js works out where its curves and stations lie, engine/profile.js its elevations, and
// engine/road-criteria.js what its design speed asks of both.
import { cleanPoints, cleanNumber, unknownFields, nearOf, objectOf, r3, COORD } from './fields.js';
import { layoutOf, pointAt, beside, stationText } from '../alignment.js';
import { profileOf, levelAt, cleanProfile, PVI_MAX } from '../profile.js';
import { flatten, segmentsOf } from '../curves.js';
import { quadrant } from '../format.js';
import { placedText, LETTER } from './text.js';
import { DEG } from '../geom.js';
import { USUAL_SPEED } from '../road-criteria.js';

const MAX = 200;
const POINTS = {
  path: 'points', label: 'Points of intersection', unit: 'ft', type: 'points', min: 2, max: MAX, radius: true, flat: true,
  help: 'The points where its straight pieces would meet, in order, each with easting and northing in feet. A radius rounds the corner at that point with a curve.',
};
const START = { path: 'start', label: 'Start station', unit: 'ft', type: 'number', min: -1000000, max: 10000000, default: 0, help: 'The station of its first point, in feet: 1000 is 10+00.' };
const SPEED = { path: 'speed', label: 'Design speed', unit: 'mph', type: 'number', min: 0, least: 15, max: 80, default: USUAL_SPEED, help: 'The speed its curves, grades and sight distances are judged by, 15 to 80 mph. 0 for a road that is not judged, such as one that is there already.' };
const LABELS = { path: 'labels', label: 'Label height', unit: 'ft', type: 'number', min: 0, max: 100, default: 6, help: 'The height of its station and curve labels in the drawing. 0 draws none.' };
const PROFILE = {
  path: 'profile', label: 'Finished profile', unit: 'ft', type: 'profile', min: 0, max: PVI_MAX,
  help: 'Its points of vertical intersection, each with a station, an elevation and the length of its vertical curve. Empty for none.',
};
export const ALIGNMENT_FIELDS = { POINTS, START, SPEED, LABELS, PROFILE };
const Z_STEP = 10;        // ft between the points a 3D line follows a vertical curve with
const TICKS_MAX = 400;    // station ticks, so a very long road does not fill the drawing with them

/** The distance between station labels: 100 ft, or a rounder one on a very long road. */
export function stationStep(length) { return [100, 500, 1000, 5000, 10000, 50000, 100000].find((s) => length / s <= TICKS_MAX) || 1000000; }

const pi = (p) => ({ x: p.x, y: p.y, z: null, ...(p.radius ? { radius: p.radius } : {}) });
const fits = (deg) => (deg > 90 && deg <= 270 ? deg - 180 : deg);   // so writing is never upside down

/** Its station ticks and labels, the ends of its curves and what each curve is, as short lines and texts. */
function labelsOf(obj, L) {
  const h = obj.labels, ticks = [], texts = [];
  if (!(h > 0) || !L.length) return { ticks, texts };
  const deg = (dir) => ((dir / DEG) % 360 + 360) % 360;
  /** A text beside the line at d, across it (stations) or along it (curves); out is feet to the right of the line. */
  const write = (d, out, lines, along) => {
    const q = beside(L, d, out), a = fits(deg(along ? q.dir : q.dir + Math.PI / 2)), wide = LETTER * h * Math.max(...lines.map((l) => l.length));
    const r = a * DEG, back = along ? -wide / 2 : Math.cos(r) * Math.sin(q.dir) - Math.sin(r) * Math.cos(q.dir) >= 0 === out >= 0 ? 0 : -wide;
    const down = -h / 2;
    texts.push(placedText({ x: r3(q.x + Math.cos(r) * back - Math.sin(r) * down), y: r3(q.y + Math.sin(r) * back + Math.cos(r) * down), z: null, height: h, rotation: r3(((a % 360) + 360) % 360), lines }));
  };
  const tick = (d, half) => { const a = beside(L, d, -half), b = beside(L, d, half); ticks.push({ pts: [{ x: a.x, y: a.y, z: null }, { x: b.x, y: b.y, z: null }], closed: false, tag: 'tick' }); };
  const step = stationStep(L.length), first = Math.ceil((L.start - 1e-6) / step) * step;
  for (let s = first; s <= L.end + 1e-6; s += step) { const d = s - L.start; tick(d, h * 0.7); write(d, -h * 1.3, [stationText(s, 0)], false); }
  for (const c of L.curves) {
    if (c.length < 1e-3) continue;
    for (const [d, word] of [[c.dPC, 'PC'], [c.dPT, 'PT']]) { tick(d, h * 1.1); write(d, h * 1.5, [`${word} ${stationText(L.start + d)}`], false); }
    if (c.length > h * 9) write((c.dPC + c.dPT) / 2, (c.left ? 1 : -1) * h * 2.4, [`R=${c.r.toFixed(2)}'  L=${c.length.toFixed(2)}'`], true);
  }
  return { ticks, texts };
}

/** The line at its finished elevations, as points close enough together to follow its curves both ways; null without a profile. */
export function finishedLine(obj) {
  const L = layoutOf(obj), P = profileOf(obj.profile);
  if (!P || !L.ok || !L.length) return null;
  const ds = new Set([Math.max(0, P.start - L.start), Math.min(L.length, P.end - L.start)]), add = (d) => { if (d >= 0 && d <= L.length && d >= P.start - L.start && d <= P.end - L.start) ds.add(r3(d)); };
  for (const e of L.elements) {
    add(e.d0);
    if (e.type === 'arc') { const n = Math.ceil(e.length / Math.min(Z_STEP, Math.max(1, e.r / 10))); for (let i = 1; i < n; i++) add(e.d0 + (e.length * i) / n); }
  }
  for (const v of P.pvis) { if (!v.length) { add(v.s - L.start); continue; } const n = Math.max(2, Math.ceil(v.length / Z_STEP)); for (let i = 0; i <= n; i++) add(v.bvc - L.start + (v.length * i) / n); }
  const pts = [...ds].filter((d) => d >= -1e-6 && d <= L.length + 1e-6).sort((a, b) => a - b).map((d) => { const q = pointAt(L, d), z = levelAt(P, L.start + d); return z === null ? null : { x: r3(q.x), y: r3(q.y), z: r3(z) }; }).filter(Boolean);
  return pts.length > 1 ? pts : null;
}

const kind = {
  kind: 'alignment',
  title: 'Alignment',
  plural: 'alignments',
  prefix: 'AL',
  order: 50,
  fields: [POINTS, START, SPEED, LABELS, PROFILE],
  describe: 'A road center line. points are its PIs in order, each {x, y, radius?}: a radius rounds that corner with a '
    + 'circular curve. start is the station of the first point (1000 is 10+00). profile is its finished grade line: PVIs in '
    + 'order, each {s: station, z: elevation, length?: of its vertical curve}, in feet.',
  typeName: () => 'Alignment',

  create(partial = {}, ctx = {}) {
    const p = objectOf(partial), near = nearOf(ctx);
    return {
      points: p.points === undefined ? [{ x: near.x, y: near.y, z: null }, { x: r3(near.x + 500), y: near.y, z: null }] : p.points,
      start: p.start ?? START.default, speed: p.speed ?? SPEED.default, labels: p.labels ?? LABELS.default, profile: p.profile ?? [],
    };
  },

  validate(raw) {
    try {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: null, problems: ['There is no alignment to check.'] };
      const extra = unknownFields(raw, kind);
      if (extra) return { ok: false, value: null, problems: [extra] };
      const pts = cleanPoints(raw.points, { what: 'alignment', min: POINTS.min, max: POINTS.max, withRadius: true });
      const start = cleanNumber(raw.start, START, 'the alignment', START.default), speed = cleanNumber(raw.speed, SPEED, 'the alignment', SPEED.default), labels = cleanNumber(raw.labels, LABELS, 'the alignment', LABELS.default);
      const profile = cleanProfile(raw.profile);
      const problems = [...pts.problems, ...start.problems, ...speed.problems, ...(speed.value > 0 && speed.value < SPEED.least ? [`Design speed of the alignment must be ${SPEED.least} to ${SPEED.max} mph, or 0 for a road that is not judged.`] : []), ...labels.problems, ...profile.problems];
      if (problems.length) return { ok: false, value: null, problems };
      const points = pts.value.map(pi);
      delete points[0].radius;
      delete points[points.length - 1].radius;
      const value = { points, start: start.value, speed: speed.value, labels: labels.value, profile: profile.value };
      const L = layoutOf(value);
      return L.ok ? { ok: true, value, problems: [] } : { ok: false, value: null, problems: L.problems.slice(0, 3) };
    } catch {
      return { ok: false, value: null, problems: ['That alignment cannot be read.'] };
    }
  },

  shape(obj) {
    const L = layoutOf(obj), arcs = L.verts.some((v) => v.bulge), up = finishedLine(obj), { ticks, texts } = labelsOf(obj, L);
    return {
      paths: [{ pts: arcs ? flatten(L.verts, false).pts : L.verts, closed: false, tag: 'alignment', ...(arcs ? { verts: L.verts } : {}) }, ...ticks, ...(up ? [{ pts: up, closed: false, tag: 'profile' }] : [])],
      points: [], mesh: null, contours: [], texts,
    };
  },
  segments: (obj) => segmentsOf(layoutOf(obj).verts, false),

  /** Its PIs, and the middle of each curve, whose distance from the PI sets the radius. */
  grips(obj) {
    const out = obj.points.map((p, i) => ({ path: `points.${i}`, x: p.x, y: p.y, z: null }));
    for (const c of layoutOf(obj).curves) out.push({ path: `curve.${c.i}`, x: c.mid.x, y: c.mid.y, z: null, virtual: 'mid' });
    return out;
  },
  dragGrip(obj, path, P) {
    const i = Number(/^curve\.(\d+)$/.exec(path)[1]), p = obj.points[i], c = layoutOf(obj).curves.find((x) => x.i === i);
    if (!p || !c) return {};
    const w = Math.hypot(c.c.x - p.x, c.c.y - p.y), e = Math.max(0.01, ((P.x - p.x) * (c.c.x - p.x) + (P.y - p.y) * (c.c.y - p.y)) / w);
    return { points: obj.points.map((q, k) => (k === i ? { ...q, radius: r3(Math.min(COORD.max, (e * c.r) / c.external)) } : q)) };
  },
  snaps(obj) {
    const L = layoutOf(obj), out = obj.points.map((p, i) => ({ x: p.x, y: p.y, z: null, kind: i === 0 || i === obj.points.length - 1 ? 'end' : 'node' }));
    for (const c of L.curves) for (const [q, k] of [[c.pc, 'end'], [c.pt, 'end'], [c.mid, 'mid'], [c.c, 'center']]) out.push({ x: q.x, y: q.y, z: null, kind: k });
    for (const e of L.elements) if (e.type === 'line') out.push({ x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2, z: null, kind: 'mid' });
    return out;
  },
  /** The points of the finished line, which have elevations (its PIs have none): what a surface can be made from. */
  levels: (obj) => finishedLine(obj) || [],
  bounds: (obj) => layoutOf(obj).verts.concat(finishedLine(obj) || [], layoutOf(obj).curves.map((c) => ({ ...c.mid, z: null }))),
  transform(obj, T) {
    const k = T.scale || 1, first = T.point({ x: 0, y: 0, z: 0 }).z || 0;
    return {
      points: obj.points.map((p) => ({ ...T.point(p), z: null, ...(p.radius ? { radius: r3(p.radius * k) } : {}) })),
      ...(obj.profile.length && (k !== 1 || first) ? { profile: obj.profile.map((p) => ({ s: r3(obj.start + (p.s - obj.start) * k), z: r3(T.point({ x: 0, y: 0, z: p.z }).z), ...(p.length ? { length: r3(p.length * k) } : {}) })) } : {}),
    };
  },
  /** The same line the other way: its stations run from its other end, and its profile with them. */
  reverse(obj) {
    const L = layoutOf(obj), back = (s) => r3(L.start + L.end - s);
    return { points: obj.points.slice().reverse().map(pi), profile: obj.profile.map((p) => ({ ...p, s: back(p.s) })).reverse() };
  },

  props(obj, { vertex = 0 } = {}) {
    const L = layoutOf(obj), P = profileOf(obj.profile), n = obj.points.length, i = Math.max(0, Math.min(n - 1, vertex)), p = obj.points[i], c = L.curves.find((x) => x.i === i), ends = i === 0 || i === n - 1;
    const G = 'Geometry', C = 'Curve at the point';
    return [
      { cat: 'Stations', label: 'Start Station', value: stationText(obj.start), path: 'start', type: 'station' },
      { cat: 'Stations', label: 'End Station', value: stationText(L.end) }, { cat: 'Stations', label: 'Length', value: L.length },
      { cat: 'Stations', label: 'Label Height', value: obj.labels, path: 'labels', type: 'number' },
      { cat: 'Design', label: 'Design Speed', value: obj.speed, path: 'speed', type: 'number', count: true, zero: 'None' },
      { cat: G, label: 'Current Point', value: i + 1, type: 'vertex', of: n, at: { x: p.x, y: p.y } },
      { cat: G, label: 'Point X', value: p.x, type: 'number', path: `points.${i}.x` }, { cat: G, label: 'Point Y', value: p.y, type: 'number', path: `points.${i}.y` },
      ...(ends ? [] : [{ cat: C, label: 'Radius', value: p.radius || 0, type: 'number', path: `points.${i}.radius` }]),
      ...(c ? [
        { cat: C, label: 'Delta', value: c.delta / DEG * (c.left ? 1 : -1), unit: 'degrees' }, { cat: C, label: 'Turns', value: c.left ? 'Left' : 'Right' },
        { cat: C, label: 'Length', value: c.length }, { cat: C, label: 'Tangent', value: c.tangent }, { cat: C, label: 'External', value: c.external },
        { cat: C, label: 'PC Station', value: stationText(L.start + c.dPC) }, { cat: C, label: 'PT Station', value: stationText(L.start + c.dPT) }] : []),
      ...(i < n - 1 ? [{ cat: G, label: 'Bearing ahead', value: quadrant(90 - Math.atan2(obj.points[i + 1].y - p.y, obj.points[i + 1].x - p.x) / DEG) }] : []),
      ...(P ? [{ cat: 'Profile', label: 'PVIs', value: P.pvis.length, count: true }, { cat: 'Profile', label: 'Steepest Grade', value: P.steepest, unit: 'percent' }, { cat: 'Profile', label: 'Lowest Elevation', value: P.low }, { cat: 'Profile', label: 'Highest Elevation', value: P.high }]
        : [{ cat: 'Profile', label: 'Finished Profile', value: 'None' }]),
    ];
  },
  measures(obj) {
    const L = layoutOf(obj), P = profileOf(obj.profile), radii = L.curves.map((c) => c.r);
    return [
      { id: 'length', label: 'Length', value: r3(L.length), unit: 'ft' },
      { id: 'start', label: 'Start station', value: L.start, unit: 'ft', text: stationText(L.start) },
      { id: 'end', label: 'End station', value: r3(L.end), unit: 'ft', text: stationText(L.end) },
      { id: 'curves', label: 'Curves', value: L.curves.length, unit: null, text: String(L.curves.length) },
      { id: 'radius', label: 'Smallest radius', value: radii.length ? Math.min(...radii) : null, unit: 'ft' },
      { id: 'pvis', label: 'PVIs', value: P ? P.pvis.length : 0, unit: null },
      { id: 'lowest', label: 'Lowest elevation', value: P ? r3(P.low) : null, unit: 'ft' },
      { id: 'highest', label: 'Highest elevation', value: P ? r3(P.high) : null, unit: 'ft' },
      { id: 'steepest', label: 'Steepest grade', value: P ? Math.round(Math.abs(P.steepest) * 100) / 100 : null, unit: 'percent' },
    ];
  },
};

export default kind;
