// The connector's view of a project's objects (docs/design.md, Phase 2, Claude's tools): each object with its fields, its
// box and its measures (from its kind's own table, so a new kind needs nothing here), its points only when asked for, a
// plain line Claude reads first, and the refusal that names what exists. Kind-blind: it reads the fields table.
import { kindOf, objectsOf, shapeOf, measuresOf, boundsOf, typeNameOf, layerOf } from '../engine.js';
import { summarize } from '../store/ops.js';
import { refuse, UNDO_SAY } from './common.js';

export const TEXT_LINES = 10;   // object lines in a summary; the JSON lists them all

/** A whole number with thousands separators: 5000 gives "5,000". */
export const commas = v => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** A measure's unit, unless its label already says it ("Plan area in acres" needs no "acres" after it). */
const unitOf = m => (m.unit && !String(m.label).toLowerCase().includes(String(m.unit).toLowerCase()) ? m.unit : null);
const r3 = v => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v ?? null);
const list = items => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** " The objects are S1 (Ground), L1 (Edge) and P1 (Point 1)." or " It has no objects yet." */
export function objectsWords(objects) {
  if (!objects.length) return ' It has no objects yet.';
  const named = objects.slice(0, 12).map(o => `${o.id} (${o.name})`);
  return ` The objects are ${objects.length <= 12 ? list(named) : `${named.join(', ')} and ${objects.length - 12} more`}.`;
}

/** The objects named by id, in the order asked (each once), or every object when ids is left out. Refuses unknown ids. */
export function pickObjects(doc, ids = null) {
  const objects = objectsOf(doc);
  if (ids == null) return objects;
  const out = [], missing = [];
  for (const id of ids) {
    const o = objects.find(x => x.id === id);
    const shown = String(id).slice(0, 20);
    if (!o) { if (!missing.includes(shown)) missing.push(shown); } else if (!out.includes(o)) out.push(o);
  }
  if (missing.length) refuse(`There is no object ${list(missing)} in this project.${objectsWords(objects)}`);
  return out;
}

/** The number of points an object holds, over all its point fields. */
export function pointCount(obj) {
  const kind = kindOf(obj);
  if (!kind) return 0;
  let n = 0;
  for (const f of kind.fields) {
    if (f.type === 'points' && Array.isArray(obj[f.path])) n += obj[f.path].length;
    else if (f.type === 'point' && obj[f.path]) n += 1;
  }
  return n;
}

/**
 * One object for Claude: {id, kind, name, type, layer, ...its fields, counts?, box, measures, contours?}. type: what the CAD
 * original calls it. A list of points is left out
 * unless points is true (then each point is [x, y, z], with a fourth number where it has one, the bulge of an arc that
 * starts there or the radius of an alignment's curve: the shortest form the changes also take); counts gives its length.
 * A long list comes in parts: from (counting from 0, as paths do) and count pick the points given; a part says where it
 * starts (points_from) and where the next starts (points_next, left out after the last).
 * shape and measures: worked out here unless given, so a surface is triangulated once for both.
 */
export function objectView(obj, { points = false, from = 0, count = Infinity, shape = null, measures = null } = {}) {
  const kind = kindOf(obj);
  const out = { id: obj.id, kind: obj.kind, name: obj.name };
  if (!kind) return out;
  out.type = typeNameOf(obj);
  out.layer = layerOf(obj);
  const s = shape || shapeOf(obj);
  const counts = {};
  let longest = 0;
  for (const f of kind.fields) {
    const v = obj[f.path];
    if (f.type === 'points') {
      if (!Array.isArray(v) && f.optional) continue;
      counts[f.path] = Array.isArray(v) ? v.length : 0;
      longest = Math.max(longest, counts[f.path]);
      if (points && Array.isArray(v)) out[f.path] = v.slice(from, from + count).map(p => (p.bulge || p.radius ? [p.x, p.y, p.z, p.bulge || p.radius] : [p.x, p.y, p.z]));
    } else if (v !== undefined) out[f.path] = v;
  }
  if (points && (from > 0 || longest > from + count)) {
    out.points_from = from;
    if (longest > from + count) out.points_next = from + count;
  }
  if (Object.keys(counts).length) out.counts = counts;
  const b = boundsOf(obj);
  if (b) out.box = { minX: r3(b.minX), minY: r3(b.minY), maxX: r3(b.maxX), maxY: r3(b.maxY), minZ: r3(b.minZ), maxZ: r3(b.maxZ) };
  out.measures = Object.fromEntries((measures || measuresOf(obj, s)).map(m => [m.id, m.value]));
  if (s.contours && s.contours.length) out.contours = { lines: s.contours.length, every_ft: s.interval ?? null };
  return out;
}

/** What each measure id means, once per answer, from each object's measures: {planArea: "Plan area, sq ft", ...}. */
export function measuresKey(measureLists) {
  const key = {};
  for (const ms of measureLists) for (const m of ms) if (!(m.id in key)) key[m.id] = unitOf(m) ? `${m.label}, ${unitOf(m)}` : m.label;
  return key;
}

/** One plain line: "Ground (S1, surface): Points 441, Plan area 40000 sq ft, ... Contours every 1 ft, 12 lines." */
export function objectLine(obj, shape = null, measures = null) {
  const s = shape || shapeOf(obj);
  const parts = (measures || measuresOf(obj, s)).filter(m => m.value !== null && m.value !== undefined)
    .map(m => `${m.label} ${m.value}${unitOf(m) ? ` ${unitOf(m)}` : ''}`);
  const contours = s.contours && s.contours.length ? ` Contours every ${s.interval} ft, ${s.contours.length} line${s.contours.length === 1 ? '' : 's'}.` : '';
  return `${obj.name} (${obj.id}, ${obj.kind}): ${parts.join(', ')}.${contours}`;
}

/** Views, lines and the measures key for a list of objects, each object shaped once. from and count: a part of the points. */
export function objectsAnswer(objects, { points = false, from = 0, count = Infinity } = {}) {
  const views = [], lines = [], all = [];
  objects.forEach((obj, i) => {
    const shape = shapeOf(obj);
    const measures = measuresOf(obj, shape);
    all.push(measures);
    const view = objectView(obj, { points, from, count, shape, measures });
    views.push(view);
    if (i < TEXT_LINES) lines.push(objectLine(obj, shape, measures) + partWords(obj, view));
  });
  if (objects.length > TEXT_LINES) lines.push(`And ${objects.length - TEXT_LINES} more (the JSON lists them all).`);
  return { views, lines, key: measuresKey(all) };
}

/** " Points 1 to 1,000 of 5,000 of Ground are listed (points.0 to points.999). Ask again with from: 1000 for the next." */
function partWords(obj, view) {
  if (view.points_from == null) return '';
  const kind = kindOf(obj);
  const f = kind && kind.fields.find(x => x.type === 'points' && Array.isArray(view[x.path]));
  if (!f) return '';
  const n = view[f.path].length, total = view.counts[f.path], a = view.points_from;
  const next = view.points_next != null ? ` Ask again with from: ${view.points_next} for the next.` : '';
  return ` Points ${commas(a + 1)} to ${commas(a + n)} of ${commas(total)} of ${obj.name} are listed (${f.path}.${a} to ${f.path}.${a + n - 1}).${next}`;
}

// ---------------------------------------------------------------- far from the drawing
// An object given in the wrong frame (local feet from 0,0, or another zone's numbers) lands miles from the roundabout,
// where her page never shows it. A change answer names each object that now lies farther than this from every option's
// center and did not before, so Claude can tell her instead of saying "done".

export const FAR_FT = 15_840;   // 3 miles
const MILE = 5280;
const FAR_LINES = 3;

/** How far a box is from a point in plan, in ft (0 when the point is inside it). */
const boxDistance = (b, c) => Math.hypot(Math.max(b.minX - c.x, 0, c.x - b.maxX), Math.max(b.minY - c.y, 0, c.y - b.maxY));

/** The option nearest an object: {option, center, ft}, or null when the object has no position or the project no option. */
export function nearestOption(doc, obj) {
  const b = boundsOf(obj);
  if (!b || ![b.minX, b.minY, b.maxX, b.maxY].every(Number.isFinite)) return null;
  let best = null;
  for (const o of (doc && doc.options) || []) {
    const c = o && o.round && o.round.center;
    if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
    const d = boxDistance(b, c);
    if (!best || d < best.ft) best = { option: o, center: c, ft: d };
  }
  return best;
}

const milesWords = mi => (mi >= 10 ? commas(Math.round(mi)) : String(Math.round(mi * 10) / 10));

/**
 * The objects named in ids that lie far from every option's center after a change and did not before it (or are new):
 * {lines, far: [{id, name, miles, option}]}.
 */
export function farOff(before, after, ids) {
  const lines = [], far = [];
  const was = new Map(objectsOf(before).map(o => [o.id, o]));
  for (const id of ids) {
    const obj = objectsOf(after).find(o => o.id === id);
    const n = obj ? nearestOption(after, obj) : null;
    if (!n || n.ft <= FAR_FT) continue;
    const old = was.get(id);
    const w = old ? nearestOption(before, old) : null;
    if (w && w.ft > FAR_FT) continue;   // already far: said when it went there
    const miles = Math.round(n.ft / MILE * 10) / 10;
    far.push({ id, name: obj.name, miles, option: n.option.id });
    if (far.length <= FAR_LINES) {
      lines.push(`${obj.name} (${id}) is ${old ? 'now ' : ''}about ${milesWords(n.ft / MILE)} miles from the nearest option's center (${n.option.name}, at x ${r3(n.center.x)}, y ${r3(n.center.y)}), far outside the drawing she sees. Coordinates are the project's state plane feet. If it belongs near the roundabout, undo this and give it again in those coordinates.`);
    }
  }
  if (far.length > FAR_LINES) lines.push(`And ${far.length - FAR_LINES} more objects lie far from the drawing too (far in the JSON).`);
  return { lines, far };
}

/**
 * The answer of a tool that changed objects: what changed (in the words her history uses for it), then each object
 * named in ids as it now is, with its measures, and a line for any that now lies far from the drawing. before: the
 * project before the change; r: applyChange's answer.
 */
export function changedAnswer(row, r, before, ids) {
  const what = summarize(before, r.change.ops);
  const now = objectsOf(r.doc);
  const a = objectsAnswer(ids.map(id => now.find(o => o.id === id)).filter(Boolean));
  const off = farOff(before, r.doc, ids);
  return {
    text: [`${what}.`, ...a.lines, ...off.lines, UNDO_SAY].join(' '),
    data: { project: { id: row.id, seq: r.seq }, change: { seq: r.change.seq, summary: r.change.summary, what }, objects: a.views, measures_key: a.key,
      ...(off.far.length ? { far: off.far } : {}) },
  };
}
