// DXF export: an evaluate() result as an ASCII DXF drawing, version R2000 (AC1015), to open in her CAD program.
// Pure: no DOM, no Node APIs, no clock unless no date is given, so the page builds the file in her browser (it needs no
// server) and the Worker builds the same text for GET /api/projects/:id/export/<option>.dxf.
//
//   toDxf(result, { name, epsg, option, date?, units?, objects?, layers?, trucks?, off? }) -> string
//   checkDxf(text) -> { ok, problems, counts, layers }
//
// units: 'survey' (the default) marks the drawing in US survey feet ($INSUNITS 21), the unit of California's state plane
// grid, so it inserts at scale 1 into a drawing set to US survey feet; 'international' marks it in feet ($INSUNITS 2), for
// a drawing set to feet. The numbers are the same either way: state plane coordinates exactly as the engine gives them.
//
// Why R2000: it is the oldest version that carries what this drawing needs (the drawing units in feet, $INSUNITS, and
// light polylines whose bulges are true arcs), every program built on that CAD engine since 2000 opens it without a
// conversion step, and it needs none of the extra objects later versions expect. R12 has no units and no light
// polylines; R2004 and later add required objects and text rules for no gain here. The file is complete for R2000:
// every table with its standard entries, *Model_Space and *Paper_Space, the Model and Layout1 layouts, the plot style and
// multiline style dictionaries, handles and owners on everything, and $HANDSEED past the last handle.
//
// What is drawn, one layer per kind (LAYERS below): the curb, edge, center, yield and exit lines and the inscribed circle
// as true LINE and ARC entities, one per primitive of the engine's chains (arcs are never chopped: DXF arcs run
// counterclockwise from the start angle to the end angle in degrees, so a clockwise chain arc is written from its end to
// its start); the central island, the truck apron's inner edge, each splitter island and the land take as closed light
// polylines whose arc segments are bulges (exact arcs; the polyline is one closed object, so its area and hatching work);
// each crosswalk's edges as lines and its painted bars as closed light polylines;
// the fastest paths as light polylines through the engine's points, with each fitted radius and its speed as TEXT; the
// sight triangles as closed polylines; each truck turn she has on the drawing (opts.trucks, from shownTurns): the tracks
// of its tires and the truck where it is tightest on FP-TRUCK, with a line of text saying which it is and its clearance,
// and the ground its body sweeps on FP-TRUCK-BODY; and a short note naming the tool, the option, the zone and the date. Coordinates
// are state plane feet exactly as the engine gives them: no shift, no scale. Nothing else goes in: only the engine's
// result, the project's objects and the names given, never anything else of hers.
//
// The project's objects (opts.objects, project.objects: docs/design.md, Phase 2, Downloads), each drawn generically from
// its kind's shape (engine/objects.js shapeOf), so a new kind needs no change here:
//   a shape point             POINT at its elevation, on its layer (FP-POINT)
//   a shape point with no elevation   POINT at 0 on FP-POINT-NO-ELEV, so a surface built from FP-POINT never takes it for
//                             ground at 0
//   the words beside a point  a TEXT each for its number, elevation and description, at the point's elevation, on
//                             FP-POINT-TEXT (or with the point, on a layer of hers); points are drawn as crosses ($PDMODE)
//   a path that is a circle or an arc   CIRCLE or ARC, true ones, at its elevation
//   a path with one elevation   LWPOLYLINE with that elevation (group 38), its arcs as bulges, on FP-LINE
//   a path whose elevations differ   a 3D POLYLINE (flag 8): VERTEX entities (flag 32) and a SEQEND, each owned by the
//                             polyline, with the subclass markers AcDb3dPolyline and AcDbVertex, AcDb3dPolylineVertex;
//                             a 3D polyline cannot hold an arc, so an arc in one is written as its short straight pieces
//   a path with no elevation  LWPOLYLINE with no group 38 (0), on FP-LINE-NO-ELEV
//   a path with an elevation on some points and not on others   drawn flat the same way, on FP-LINE-NO-ELEV, without its
//                             elevations (a drawing cannot hold a point with none, and 0 would be a false one), and
//                             named in the note and in opts.notes, so one such line never stops the drawing
//   a text                    one TEXT for each of its lines
//   a mesh                    one 3DFACE (AcDbFace) per triangle, corners counterclockwise seen from above, the third
//                             corner written again as the fourth, at her own points (export/mesh.js exportMesh)
// An object on a layer of hers goes on that layer whatever its elevations. The layer table has the drawing's own layers
// (engine/layers.js), the objects' (FP-POINT, FP-LINE and FP-SURFACE whenever there are objects, the others when used)
// and every layer of hers (opts.layers, project.layers), each in its color and linetype.
// Closed paths are closed polylines. Contour lines are not written: the CAD program makes its own from the triangles.
// With objects the extents carry their elevations and the note says the roundabout is drawn flat at 0 (and which layers
// hold things with no elevation). opts.notes, when it is a list, gets a plain sentence for anything she should know (the
// page echoes them): a line drawn without its elevations, a surface whose points had to stay on the triangulation's grid.
// opts.off names the layers she has turned off: everything is still drawn, and those layers arrive turned off (a layer's
// color below 0), so the file opens looking as her screen did. Without it, only the finished surface's own lines and
// triangles are off.
// When the finished surface lies at a real elevation (result.grading, roundabout/graded.js) it is drawn too, at its own
// elevations: grade-entities.js says how.

import { kindOf, shapeOf, pointWords } from '../objects.js';
import { DESIGN_LAYERS, OBJECT_LAYERS, NO_LEVEL_LAYERS, LINETYPE_PATTERN, START_OFF, layersOf, layerOf } from '../layers.js';
import { LINE_SPACING } from '../kinds/text.js';
import { exportMesh, shiftNote } from './mesh.js';
import { turnShape } from '../roundabout/turn-shapes.js';
import { gradeEntities } from './grade-entities.js';

/** The drawing's layers (engine/layers.js). */
export { DESIGN_LAYERS as DXF_LAYERS, OBJECT_LAYERS, NO_LEVEL_LAYERS };
const LAYER = Object.fromEntries([...DESIGN_LAYERS, ...OBJECT_LAYERS, ...NO_LEVEL_LAYERS].map((l) => [l.id, l.name]));
// Chain layers written as closed polylines (each run of the chain is one closed outline); the rest are LINE and ARC.
const CLOSED = new Set(['landtake', 'apron', 'island', 'splitter']);
const CHAIN_ORDER = ['landtake', 'inscribed', 'apron', 'island', 'splitter', 'crossing', 'curb', 'edge', 'centerline', 'entrance', 'exit'];

export const LABEL_HEIGHT = 2;    // ft: the radius and speed labels
export const NOTE_HEIGHT = 3;     // ft: the note
const POINT_SIZE = 1.5;           // ft: the cross of a point
const JOIN = 1e-6;                // ft: chain primitives closer than this are joined
const ZONES = { 2225: 1, 2226: 2, 2227: 3, 2228: 4, 2229: 5, 2230: 6 };
/** The units a drawing can be marked in: the $INSUNITS code and the words for it. */
export const DXF_UNITS = {
  survey: { insunits: 21, words: 'US survey feet' },
  international: { insunits: 2, words: 'international feet' },
};
export const unitsOf = (units) => DXF_UNITS[units] || DXF_UNITS.survey;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TAU = 2 * Math.PI;

const refuse = (message) => Object.assign(new Error(message), { refused: true });

/** Why there is no drawing to write, in a plain sentence, or null. */
export function dxfRefusal(result) {
  if (!result || typeof result !== 'object') return 'There is no worked-out roundabout to export.';
  return result.ok ? null : `This option cannot be built, so there is no drawing to export. ${(result.problems && result.problems[0]) || 'The shape cannot be built.'}`;
}

/** A number as DXF text: the shortest form that reads back to the same double, never with an exponent. */
export function num(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`The drawing has a number that is not finite (${v}).`);
  if (v === 0) return '0.0';
  let s = String(v);
  if (/e/i.test(s)) s = v.toFixed(12).replace(/0+$/, '').replace(/\.$/, '.0');
  else if (!s.includes('.')) s += '.0';
  return s === '-0.0' ? '0.0' : s;
}

/** Text for a TEXT entity or a name: one line, ASCII, with the few sequences DXF and TEXT treat specially escaped. */
export function dxfText(s) {
  return dxfName(String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/%%/g, '%%%%%%')).trim();
}
/** A layer's name as a DXF value: plain ASCII, any other letter by its code. */
export const dxfName = (s) => s.replace(/\^/g, '^ ')
  .replace(/[^ -~]/gu, (c) => `\\U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);

const angleOf = (c, p) => Math.atan2(p.y - c.y, p.x - c.x);
const wrap = (a) => ((a % TAU) + TAU) % TAU;
const deg = (a) => wrap(a) * (180 / Math.PI);
const r9 = (v) => Math.round(v * 1e9) / 1e9;
const near = (p, q, tol = JOIN) => Math.abs(p.x - q.x) <= tol && Math.abs(p.y - q.y) <= tol;

/** The sweep of a chain arc in radians, 0 to 2 pi, in its own direction (ccw or not). */
function sweepOf(p) {
  const a0 = angleOf(p.c, p.a), a1 = angleOf(p.c, p.b);
  return wrap(p.ccw ? a1 - a0 : a0 - a1);
}

/** A chain split into runs of primitives that carry on from one another; closed when the last ends where the first starts. */
export function runsOf(chain) {
  const runs = [];
  let cur = null;
  for (const p of chain || []) {
    if (!p || (p.type !== 'line' && p.type !== 'arc')) continue;
    if (cur && near(cur.prims[cur.prims.length - 1].b, p.a)) cur.prims.push(p);
    else { cur = { prims: [p] }; runs.push(cur); }
  }
  for (const r of runs) r.closed = r.prims.length > 1 && near(r.prims[r.prims.length - 1].b, r.prims[0].a);
  return runs;
}

/** The DXF arc for a chain arc: center, radius, and start and end angles (degrees, counterclockwise from start to end). */
export function arcAngles(p) {
  return p.ccw ? { start: deg(angleOf(p.c, p.a)), end: deg(angleOf(p.c, p.b)) } : { start: deg(angleOf(p.c, p.b)), end: deg(angleOf(p.c, p.a)) };
}

/** The bulge of a chain arc as a polyline segment from p.a to p.b: tan(sweep / 4), negative when it turns clockwise. */
export function bulgeOf(p) {
  return (p.ccw ? 1 : -1) * Math.tan(sweepOf(p) / 4);
}

/** The date as the note writes it ("11 Nov 2026"), from a Date or "YYYY-MM-DD"; today (UTC) when none is given. */
function dateText(date) {
  const m = typeof date === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (m) return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function zoneWords(epsg) {
  const z = ZONES[epsg];
  return z ? `California state plane, CCS83 zone ${z} (EPSG ${epsg}), US survey feet` : `the coordinate system EPSG ${epsg}, in feet`;
}

const r1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

/** The label of one fitted path arc: "R1 99.6 ft, V1 20.3 mph". */
export function pathLabel(name, arc) {
  const r = arc.r === Infinity || !Number.isFinite(arc.r) ? 'straight' : `${r1(arc.r)} ft`;
  const v = typeof arc.speed === 'number' && Number.isFinite(arc.speed) ? `, V${name.slice(1)} ${r1(arc.speed)} mph` : '';
  return `${name} ${r}${v}`;
}

/** The radius and speed labels of every movement (or of those in `only`, [{ movement, arc }]): one per fitted arc, the same words at the same place written once,
 * and a label that would sit on another moved down a line until it is clear. [{ text, x, y, movement, arc }] */
export function pathLabels(result, height = LABEL_HEIGHT, only = null) {
  const out = [], wanted = only && new Set(only.map((l) => `${l.movement}|${l.arc}`));
  const step = height * 1.5;
  for (const m of result.movements || []) {
    if (!m.ok || !m.arcs) continue;
    for (const name of Object.keys(m.arcs).sort()) {
      const a = m.arcs[name];
      if (wanted && !wanted.has(`${m.id}|${name}`)) continue;
      if (!a || !a.mid || !Number.isFinite(a.mid.x) || !Number.isFinite(a.mid.y)) continue;
      const text = pathLabel(name, a);
      if (out.some((l) => l.text === text && Math.hypot(l.ax - a.mid.x, l.ay - a.mid.y) < step)) continue;
      let y = a.mid.y;
      while (out.some((l) => Math.abs(l.x - a.mid.x) < text.length * height * 0.8 && Math.abs(l.y - y) < step * 0.9)) y -= step;
      out.push({ text, x: a.mid.x, y, ax: a.mid.x, ay: a.mid.y, movement: m.id, arc: name });
    }
  }
  return out.map(({ text, x, y, movement, arc }) => ({ text, x, y, movement, arc }));
}

const objectName = (obj) => (obj && typeof obj.name === 'string' && obj.name ? obj.name : `The object ${obj && obj.id ? obj.id : 'without an id'}`);

/**
 * The entities of the project's objects, in their order, each from its kind's shape (see the head of this file):
 * [{ kind: 'POINT'|'LWPOLYLINE'|'POLYLINE'|'ARC'|'CIRCLE'|'TEXT'|'3DFACE', layer, object, ... }]. Throws a refusal in plain
 * words for an object of a kind First Pass does not know, or one that draws nothing. notes, when a list, gets a plain
 * sentence for each line drawn without its elevations (three by name, then a count) and each surface whose points
 * stayed on the grid.
 */
export function objectEntities(objects, notes = null, labelHeight = LABEL_HEIGHT) {
  const ents = [];
  const say = (t) => { if (Array.isArray(notes)) notes.push(t); };
  let partial = 0;
  for (const obj of Array.isArray(objects) ? objects : []) {
    const who = objectName(obj);
    if (!kindOf(obj)) throw refuse(`${who} is of a kind First Pass does not know, so the drawing cannot be written. Use Report a problem so it can be fixed.`);
    const shape = shapeOf(obj);
    const mesh = shape.mesh && Array.isArray(shape.mesh.tris) && shape.mesh.tris.length >= 3 ? shape.mesh : null;
    const points = Array.isArray(shape.points) ? shape.points : [];
    const paths = Array.isArray(shape.paths) ? shape.paths : [];
    const texts = Array.isArray(shape.texts) ? shape.texts : [];
    if (!mesh && !points.length && !texts.length && !paths.some((p) => p && Array.isArray(p.pts) && p.pts.length >= 2)) {
      throw refuse(`${who} could not be drawn, so the drawing cannot be written. Use Report a problem so it can be fixed.`);
    }
    // A mesh is written at her own points where it can be (export/mesh.js); place maps a mesh point to the one written.
    const em = mesh ? exportMesh(obj, mesh) : null;
    if (em && em.shift) say(shiftNote(who, em));
    const place = em ? em.place : (p) => p;
    const level = (p) => typeof p.z === 'number' && Number.isFinite(p.z);
    const own = layerOf(obj);
    // With no elevation, what would sit among the points and lines at true elevations goes to the layer that says so;
    // one on a layer of hers, or on the right of way's, stays there.
    const flatLayer = (id) => (own === LAYER.point || own === LAYER.line ? LAYER[id] : own);
    for (const p0 of points) {
      const p = place(p0);
      ents.push({ kind: 'POINT', layer: level(p) ? own : flatLayer('pointNoLevel'), object: obj.id, x: p.x, y: p.y, z: level(p) ? p.z : 0 });
      pointWords(p0).forEach((text, i) => ents.push({ kind: 'TEXT', layer: own === LAYER.point ? LAYER.pointText : own, object: obj.id, of: 'point',
        x: r9(p.x + 0.75 * labelHeight), y: r9(p.y + (0.3 - i * LINE_SPACING) * labelHeight), z: level(p) ? p.z : 0, height: labelHeight, text }));
    }
    for (const path of paths) {
      const round = path && (path.circle || path.arc);
      if (round) {
        const layer = level(round) ? own : flatLayer('lineNoLevel'), z = level(round) ? round.z : 0;
        if (path.circle) ents.push({ kind: 'CIRCLE', layer, object: obj.id, c: round.c, r: round.r, z });
        else ents.push({ kind: 'ARC', layer, object: obj.id, c: round.c, r: round.r, z, start: r9(deg(round.a0)), end: r9(deg(round.a0 + round.sweep)) });
        continue;
      }
      const pts = (path && Array.isArray(path.pts) ? path.pts : []).map(place);
      if (pts.length < 2) continue;
      const verts = path.verts ? path.verts.map((v) => ({ ...place(v), bulge: v.bulge || 0 })) : pts;
      const levels = verts.filter(level);
      const closed = !!path.closed;
      const flat = (layer, elevation) => ents.push({ kind: 'LWPOLYLINE', layer, object: obj.id, closed, elevation, verts: verts.map((p) => ({ x: p.x, y: p.y, bulge: p.bulge || 0 })) });
      if (levels.length && levels.length < verts.length) {
        // Half levelled: drawn flat with no elevation, and named, rather than stopping the whole drawing.
        const layer = flatLayer('lineNoLevel');
        flat(layer, null);
        if (++partial <= 3) say(`${who} has an elevation on ${levels.length} of its ${verts.length} points, so it is drawn flat at 0 on the layer ${layer}, without its elevations. Give the other points an elevation to draw it in 3D.`);
      } else if (!levels.length) flat(flatLayer('lineNoLevel'), null);
      else if (levels.every((p) => p.z === levels[0].z)) flat(own, levels[0].z);
      else ents.push({ kind: 'POLYLINE', layer: own, object: obj.id, closed, verts: pts.map((p) => ({ x: p.x, y: p.y, z: p.z })) });
    }
    for (const t of texts) {
      const a = (t.rotation * Math.PI) / 180, down = t.height * LINE_SPACING;
      t.lines.forEach((text, i) => {
        if (!text.trim()) return;
        ents.push({ kind: 'TEXT', layer: own, object: obj.id, x: t.x + Math.sin(a) * down * i, y: t.y - Math.cos(a) * down * i, z: level(t) ? t.z : 0, height: t.height, rotation: t.rotation, text });
      });
    }
    if (em) {
      const { pts, tris } = em;
      for (let t = 0; t + 2 < tris.length; t += 3) {
        const [a, b, c] = [pts[tris[t]], pts[tris[t + 1]], pts[tris[t + 2]]].map((p) => ({ x: p.x, y: p.y, z: p.z }));
        ents.push({ kind: '3DFACE', layer: own, object: obj.id, corners: [a, b, c, { ...c }] });
      }
    }
  }
  if (partial > 3) {
    const more = partial - 3;
    say(more === 1 ? '1 more line has an elevation on only some of its points, and is drawn the same way.' : `${more} more lines have an elevation on only some of their points, and are drawn the same way.`);
  }
  return ents;
}

/**
 * The entities of the truck turns on show: the tracks of the tires, the tractor and trailer where it is tightest and a
 * line of text on the truck layer, and the two edges of the ground its body sweeps on the other. names: leg id to name.
 */
export function truckEntities(turns, names = new Map(), height = LABEL_HEIGHT) {
  const ents = [];
  const open = (layer, pts, turn, part) => { if (pts.length > 1) ents.push({ kind: 'LWPOLYLINE', layer, closed: false, from: 'truck', turn, part, verts: pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 })) }); };
  for (const t of turns || []) {
    if (!t.places || !t.places.length) continue;
    const s = turnShape(t), id = `${t.vehicle}:${t.id}`;
    open(LAYER.truckBody, s.edges.left, id, 'left');
    open(LAYER.truckBody, s.edges.right, id, 'right');
    for (const [part, pts] of Object.entries(s.tracks)) open(LAYER.truck, pts, id, part);
    const bodies = s.bodiesAt(s.tight);
    for (const q of bodies) ents.push({ kind: 'LWPOLYLINE', layer: LAYER.truck, closed: true, from: 'truck', turn: id, part: 'body', verts: q.map((p) => ({ x: p.x, y: p.y, bulge: 0 })) });
    const who = (leg) => (names.get(leg) || leg).replace(/ leg$/i, '');
    const way = t.object ? 'along its drawn path' : `${who(t.from)} to ${who(t.to)}`;
    const gap = t.gap === null || !t.curb ? '' : t.gap < 0 ? `, ${r1(-t.gap)} ft over ${t.curb.what}` : `, ${r1(t.gap)} ft from ${t.curb.what}`;
    const [a, , c] = bodies[bodies.length - 1], x = (a.x + c.x) / 2;
    // A line of text that would sit on another truck's goes below it.
    let y = (a.y + c.y) / 2;
    while (ents.some((e) => e.kind === 'TEXT' && Math.abs(e.x - x) < e.text.length * height * 0.8 && Math.abs(e.y - y) < height * 1.7)) y -= height * 1.8;
    ents.push({ kind: 'TEXT', layer: LAYER.truck, x, y, height, text: `${t.vehicle} ${way}${gap}`, turn: id });
  }
  return ents;
}

/** Every entity of the drawing, in the order written: [{ kind: 'LINE'|'ARC'|'CIRCLE'|'LWPOLYLINE'|'TEXT'|'POINT'|
 * 'POLYLINE'|'3DFACE', layer, ... }]: the roundabout, then the objects (opts.objects), then the note. The printed plan
 * (export/svg.js) asks for them with labels of its own height and no note. */
export function dxfEntities(result, { name = 'First Pass project', epsg = 2226, option = null, date, units = 'survey', objects = [], notes = null, trucks = null, labelHeight = LABEL_HEIGHT, labels = null, note = true } = {}) {
  const nothing = dxfRefusal(result);
  if (nothing) throw refuse(nothing);
  const G = result.geometry;
  const ents = [];
  // The finished surface lies under the roundabout; its elevations and grades go over it, clear of the other words.
  const placed = !!(result.grading && result.grading.placed), words = placed ? pathLabels(result, labelHeight, labels).map((l) => ({ ...l, height: labelHeight })) : [];
  const finished = gradeEntities(result.grading, labelHeight, words);
  ents.push(...finished.under);
  const chainEnts = (id) => {
    for (const run of runsOf((G.layers || {})[id])) {
      if (CLOSED.has(id) && run.closed) {
        ents.push({ kind: 'LWPOLYLINE', layer: LAYER[id], closed: true, from: id, verts: run.prims.map((p) => ({ x: p.a.x, y: p.a.y, bulge: p.type === 'arc' ? bulgeOf(p) : 0 })), prims: run.prims });
        continue;
      }
      for (const p of run.prims) {
        if (p.type === 'line') ents.push({ kind: 'LINE', layer: LAYER[id], from: id, a: p.a, b: p.b, prim: p });
        else if (sweepOf(p) > 0) ents.push({ kind: 'ARC', layer: LAYER[id], from: id, c: p.c, r: p.r, ...arcAngles(p), prim: p });
      }
    }
  };
  chainEnts('landtake');
  for (const t of G.sightTriangles || []) {
    const pts = (t.polygon || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
    if (pts.length > 1 && near(pts[0], pts[pts.length - 1])) pts.pop();
    if (pts.length >= 3) ents.push({ kind: 'LWPOLYLINE', layer: LAYER.sight, closed: true, from: 'sight', verts: pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 })), triangle: t });
  }
  for (const id of CHAIN_ORDER.slice(1)) {
    chainEnts(id);
    if (id === 'crossing') for (const c of G.crosswalks || []) for (const bar of c.bars) ents.push({ kind: 'LWPOLYLINE', layer: LAYER.crossing, closed: true, from: 'bar', leg: c.leg, verts: bar.map((p) => ({ x: p.x, y: p.y, bulge: 0 })) });
  }
  for (const m of result.movements || []) {
    if (!m.ok || !m.path || !(m.path.n >= 2)) continue;
    const verts = [];
    for (let k = 0; k < m.path.n; k++) verts.push({ x: m.path.x[k], y: m.path.y[k], bulge: 0 });
    ents.push({ kind: 'LWPOLYLINE', layer: LAYER.path, closed: false, from: 'path', verts, movement: m.id });
  }
  for (const l of pathLabels(result, labelHeight, labels)) ents.push({ kind: 'TEXT', layer: LAYER.pathText, x: l.x, y: l.y, height: labelHeight, text: l.text, movement: l.movement, arc: l.arc });
  ents.push(...finished.labels);
  ents.push(...truckEntities(trucks, new Map((result.legs || []).map((L) => [L.id, L.name])), labelHeight));
  const said = [];
  const objEnts = objectEntities(objects, said, labelHeight);
  ents.push(...objEnts);
  if (Array.isArray(notes)) notes.push(...said);
  if (!note) return ents;

  // The note, above the drawing's top left corner.
  const box = extentsOf(ents);
  const opt = option && typeof option === 'object' ? option : { name: option ? String(option) : 'the option' };
  const optName = opt.name || (opt.id ? `Option ${opt.id}` : 'the option');
  const lines = [
    `First Pass roundabout sketch: ${optName} of ${name}.`,
    `Coordinates: ${zoneWords(epsg)}, exactly as First Pass gives them, with no shift or scale.${units === 'international' ? ' The drawing units are set to international feet, for a drawing set to feet.' : ''}`,
    `Made ${dateText(date)}. Layers start with FP. A first look for testing ideas: check it before you build on it.`,
  ];
  if (placed) lines.push(`The curbs, islands and paths are drawn flat at elevation 0. The finished surface is drawn at its own elevations: its contours on ${LAYER.fgContour}, the foot of its side slopes on ${LAYER.daylight}, and, on two layers that are turned off, its lines in 3D on ${LAYER.fgLine} and its triangles on ${LAYER.fgFace}. The LandXML file has it as a TIN surface.`);
  if (objEnts.length) lines.push(`${placed ? '' : 'The roundabout is drawn flat at elevation 0. '}Points, lines and surfaces are drawn at their own elevations in feet, on the layers FP-POINT, FP-LINE and FP-SURFACE unless a layer was chosen for them.`);
  const noLevel = NO_LEVEL_LAYERS.filter((l) => objEnts.some((e) => e.layer === l.name));
  if (noLevel.length) {
    const what = noLevel.length === 2 ? 'Points and lines' : noLevel[0].id === 'pointNoLevel' ? 'Points' : 'Lines';
    lines.push(noLevel.length === 2
      ? `${what} with no elevation are drawn at 0 on the layers ${noLevel[0].name} and ${noLevel[1].name}. Leave those layers out when you build a surface from this drawing.`
      : `${what} with no elevation are drawn at 0 on the layer ${noLevel[0].name}. Leave that layer out when you build a surface from this drawing.`);
  }
  lines.push(...said);
  const lead = NOTE_HEIGHT * 1.7;
  lines.forEach((text, i) => ents.push({ kind: 'TEXT', layer: LAYER.note, x: box.x0, y: box.y1 + lead * (lines.length - i), height: NOTE_HEIGHT, text }));
  return ents;
}

/** The box around a list of entities, elevations included: { x0, y0, z0, x1, y1, z1 } (arcs by their true extremes; text
 * by an allowance of 0.8 of its height a letter; the roundabout and the note lie at 0). */
export function extentsOf(ents) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const grow = (x, y, z = 0) => {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  };
  const arcBox = (c, r, start, end, z = 0) => {
    const s = start, sw = ((end - start) % 360 + 360) % 360 || 360;
    const at = (t) => grow(c.x + r * Math.cos((t * Math.PI) / 180), c.y + r * Math.sin((t * Math.PI) / 180), z);
    at(s); at(s + sw);
    for (let q = Math.ceil(s / 90) * 90; q < s + sw; q += 90) at(q);
  };
  for (const e of ents) {
    if (e.kind === 'LINE') { grow(e.a.x, e.a.y, e.a.z || 0); grow(e.b.x, e.b.y, e.b.z || 0); }
    else if (e.kind === 'ARC') arcBox(e.c, e.r, e.start, e.end, e.z || 0);
    else if (e.kind === 'CIRCLE') arcBox(e.c, e.r, 0, 360, e.z || 0);
    else if (e.kind === 'LWPOLYLINE') {
      const z = typeof e.elevation === 'number' ? e.elevation : 0;
      e.verts.forEach((v, i) => {
        grow(v.x, v.y, z);
        if (!v.bulge || (!e.closed && i === e.verts.length - 1)) return;
        const w = e.verts[(i + 1) % e.verts.length];
        const a = bulgeArc(v, w, v.bulge);
        if (a.ccw) arcBox(a.c, a.r, deg(angleOf(a.c, v)), deg(angleOf(a.c, w)), z);
        else arcBox(a.c, a.r, deg(angleOf(a.c, w)), deg(angleOf(a.c, v)), z);
      });
    } else if (e.kind === 'TEXT') {
      const a = ((e.rotation || 0) * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a), w = e.text.length * e.height * 0.8;
      for (const [x, y] of [[0, 0], [w, 0], [w, e.height], [0, e.height]]) grow(e.x + x * c - y * sn, e.y + x * sn + y * c, e.z || 0);
    }
    else if (e.kind === 'POINT') grow(e.x, e.y, e.z);
    else if (e.kind === 'POLYLINE') for (const v of e.verts) grow(v.x, v.y, v.z);
    else if (e.kind === '3DFACE') for (const v of e.corners) grow(v.x, v.y, v.z);
  }
  if (!Number.isFinite(x0)) return { x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0 };
  return { x0, y0, z0, x1, y1, z1 };
}

/** The circle of a polyline segment from p to q with bulge b: { c, r, ccw }. */
export function bulgeArc(p, q, b) {
  const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
  const k = (1 - b * b) / (4 * b);       // the center's offset from the chord's middle, in chord lengths, to the left
  return { c: { x: (p.x + q.x) / 2 - dy * k, y: (p.y + q.y) / 2 + dx * k }, r: (d * (1 + b * b)) / (4 * Math.abs(b)), ccw: b > 0 };
}

/**
 * The layers the file needs, in table order: 0, the drawing's own (one marked optional only when something is on it), the
 * objects' when there are any, and every layer of hers. mine: project.layers, which can also recolor the drawing's own.
 */
export function layerTable(ents, mine = []) {
  const used = new Set(ents.map((e) => e.layer));
  const hasObjects = ents.some((e) => e.object !== undefined);
  const want = new Set(['0', ...DESIGN_LAYERS.filter((l) => !l.optional || used.has(l.name)).map((l) => l.name),
    ...OBJECT_LAYERS.filter((l) => used.has(l.name) || (hasObjects && !l.optional)).map((l) => l.name)]);
  const all = layersOf({ layers: mine });
  const plain = (l) => ({ name: l.name, color: l.color, linetype: l.linetype || 'Continuous' });
  const builtIn = all.filter((l) => !l.own && want.has(l.name)).map(plain);
  return [...builtIn, ...NO_LEVEL_LAYERS.filter((l) => used.has(l.name)).map(plain), ...all.filter((l) => l.own).map(plain)];
}

/** The drawing as DXF R2000 text. Throws an Error with refused: true and a plain sentence when there is nothing to draw. */
export function toDxf(result, opts = {}) {
  const ents = dxfEntities(result, opts);
  const layers = layerTable(ents, opts.layers);
  const linetypes = Object.keys(LINETYPE_PATTERN).filter((t) => t !== 'Continuous' && layers.some((l) => l.linetype === t));
  const box = extentsOf(ents);
  let next = 0;
  const h = () => (++next).toString(16).toUpperCase();
  const out = [];
  const put = (code, value) => { out.push(String(code).padStart(3, ' '), String(value)); };
  const xy = (cx, cy, p, z = true) => { put(cx, num(p.x)); put(cy, num(p.y)); if (z) put(cx + 20, '0.0'); };
  const xyz = (cx, p) => { put(cx, num(p.x)); put(cx + 10, num(p.y)); put(cx + 20, num(p.z)); };

  // Handles: tables, their entries, the blocks, and the objects first; then one per entity (a 3D polyline's vertices and
  // its SEQEND straight after it).
  const T = { VPORT: h(), LTYPE: h(), LAYER: h(), STYLE: h(), VIEW: h(), UCS: h(), APPID: h(), DIMSTYLE: h(), BLOCK_RECORD: h() };
  const O = { root: h(), groups: h(), layouts: h(), mlstyles: h(), plotsettings: h(), plotstyles: h(), normal: h(), mlStandard: h(), model: h(), layout1: h() };
  const R = { vport: h(), byBlock: h(), byLayer: h(), continuous: h(), style: h(), acad: h(), dim: h(), msRec: h(), psRec: h(), msBlock: h(), msEnd: h(), psBlock: h(), psEnd: h() };
  const off = new Set((opts.off || START_OFF).map((n) => String(n).toLowerCase()));
  const layerH = layers.map((l) => [l.name, off.has(l.name.toLowerCase()) ? -l.color : l.color, h(), l.linetype]);
  const ltypeH = linetypes.map((t) => [t, h()]);
  const entH = ents.map((e) => (e.kind === 'POLYLINE' ? { h: h(), verts: e.verts.map(() => h()), seqend: h() } : { h: h() }));
  const seed = h();
  const lo = { x: box.x0, y: box.y0, z: box.z0 }, hi = { x: box.x1, y: box.y1, z: box.z1 };

  // ---- HEADER
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  put(0, 'SECTION'); put(2, 'HEADER');
  put(9, '$ACADVER'); put(1, 'AC1015');
  put(9, '$DWGCODEPAGE'); put(3, 'ANSI_1252');
  put(9, '$INSBASE'); xy(10, 20, { x: 0, y: 0 });
  put(9, '$EXTMIN'); xyz(10, lo);
  put(9, '$EXTMAX'); xyz(10, hi);
  put(9, '$LIMMIN'); xy(10, 20, { x: box.x0, y: box.y0 }, false);
  put(9, '$LIMMAX'); xy(10, 20, { x: box.x1, y: box.y1 }, false);
  put(9, '$TEXTSIZE'); put(40, num(LABEL_HEIGHT));
  put(9, '$TEXTSTYLE'); put(7, 'Standard');
  put(9, '$CLAYER'); put(8, '0');
  put(9, '$LUNITS'); put(70, 2);
  put(9, '$LUPREC'); put(70, 3);
  put(9, '$ANGBASE'); put(50, '0.0');
  put(9, '$ANGDIR'); put(70, 0);
  put(9, '$TILEMODE'); put(70, 1);
  put(9, '$MEASUREMENT'); put(70, 0);
  // Dashes read at a scale of 1 inch to 20 ft.
  if (linetypes.length) { put(9, '$LTSCALE'); put(40, '20.0'); }
  // A point shows as a cross this many feet across; without these it is a single dot, too small to see.
  if (ents.some((e) => e.kind === 'POINT')) { put(9, '$PDMODE'); put(70, 3); put(9, '$PDSIZE'); put(40, num(POINT_SIZE)); }
  put(9, '$INSUNITS'); put(70, unitsOf(opts.units).insunits);
  put(9, '$HANDSEED'); put(5, seed);
  put(0, 'ENDSEC');

  // ---- CLASSES (the object types of the OBJECTS section that are classes in R2000)
  put(0, 'SECTION'); put(2, 'CLASSES');
  for (const [dxf, cpp] of [['ACDBDICTIONARYWDFLT', 'AcDbDictionaryWithDefault'], ['ACDBPLACEHOLDER', 'AcDbPlaceHolder'], ['LAYOUT', 'AcDbLayout']]) {
    put(0, 'CLASS'); put(1, dxf); put(2, cpp); put(3, 'ObjectDBX Classes'); put(90, 0); put(280, 0); put(281, 0);
  }
  put(0, 'ENDSEC');

  // ---- TABLES
  const table = (name, handle, count, body, extra = null) => {
    put(0, 'TABLE'); put(2, name); put(5, handle); put(330, 0); put(100, 'AcDbSymbolTable'); put(70, count);
    if (extra) extra();
    body();
    put(0, 'ENDTAB');
  };
  const record = (type, handle, owner, sub, codeForHandle = 5) => {
    put(0, type); put(codeForHandle, handle); put(330, owner); put(100, 'AcDbSymbolTableRecord'); put(100, sub);
  };
  put(0, 'SECTION'); put(2, 'TABLES');
  table('VPORT', T.VPORT, 1, () => {
    const aspect = 1.6;
    const height = Math.max(box.y1 - box.y0, (box.x1 - box.x0) / aspect, 10) * 1.1;
    record('VPORT', R.vport, T.VPORT, 'AcDbViewportTableRecord');
    put(2, '*Active'); put(70, 0);
    xy(10, 20, { x: 0, y: 0 }, false); xy(11, 21, { x: 1, y: 1 }, false);
    xy(12, 22, { x: cx, y: cy }, false);
    xy(13, 23, { x: 0, y: 0 }, false); xy(14, 24, { x: 1, y: 1 }, false); xy(15, 25, { x: 10, y: 10 }, false);
    put(16, '0.0'); put(26, '0.0'); put(36, '1.0');
    put(17, '0.0'); put(27, '0.0'); put(37, '0.0');
    put(40, num(height)); put(41, num(aspect)); put(42, '50.0'); put(43, '0.0'); put(44, '0.0'); put(50, '0.0'); put(51, '0.0');
    put(71, 0); put(72, 1000); put(73, 1); put(74, 3); put(75, 0); put(76, 0); put(77, 0); put(78, 0);
  });
  table('LTYPE', T.LTYPE, 3 + ltypeH.length, () => {
    for (const [nm, hh, desc] of [['ByBlock', R.byBlock, ''], ['ByLayer', R.byLayer, ''], ['Continuous', R.continuous, 'Solid line']]) {
      record('LTYPE', hh, T.LTYPE, 'AcDbLinetypeTableRecord');
      put(2, nm); put(70, 0); put(3, desc); put(72, 65); put(73, 0); put(40, '0.0');
    }
    for (const [nm, hh] of ltypeH) {
      const pattern = LINETYPE_PATTERN[nm];
      record('LTYPE', hh, T.LTYPE, 'AcDbLinetypeTableRecord');
      put(2, nm); put(70, 0); put(3, `${nm} lines`); put(72, 65); put(73, pattern.length); put(40, num(pattern.reduce((t, v) => t + Math.abs(v), 0)));
      for (const v of pattern) { put(49, num(v)); put(74, 0); }
    }
  });
  table('LAYER', T.LAYER, layerH.length, () => {
    for (const [nm, color, hh, linetype] of layerH) {
      record('LAYER', hh, T.LAYER, 'AcDbLayerTableRecord');
      put(2, dxfName(nm)); put(70, 0); put(62, color); put(6, linetype); put(370, -3); put(390, O.normal);
    }
  });
  table('STYLE', T.STYLE, 1, () => {
    record('STYLE', R.style, T.STYLE, 'AcDbTextStyleTableRecord');
    put(2, 'Standard'); put(70, 0); put(40, '0.0'); put(41, '1.0'); put(50, '0.0'); put(71, 0); put(42, num(LABEL_HEIGHT)); put(3, 'txt'); put(4, '');
  });
  table('VIEW', T.VIEW, 0, () => {});
  table('UCS', T.UCS, 0, () => {});
  table('APPID', T.APPID, 1, () => {
    record('APPID', R.acad, T.APPID, 'AcDbRegAppTableRecord');
    put(2, 'ACAD'); put(70, 0);
  });
  table('DIMSTYLE', T.DIMSTYLE, 1, () => {
    record('DIMSTYLE', R.dim, T.DIMSTYLE, 'AcDbDimStyleTableRecord', 105);
    put(2, 'Standard'); put(70, 0);
  }, () => put(100, 'AcDbDimStyleTable'));
  table('BLOCK_RECORD', T.BLOCK_RECORD, 2, () => {
    record('BLOCK_RECORD', R.msRec, T.BLOCK_RECORD, 'AcDbBlockTableRecord'); put(2, '*Model_Space'); put(340, O.model);
    record('BLOCK_RECORD', R.psRec, T.BLOCK_RECORD, 'AcDbBlockTableRecord'); put(2, '*Paper_Space'); put(340, O.layout1);
  });
  put(0, 'ENDSEC');

  // ---- BLOCKS
  put(0, 'SECTION'); put(2, 'BLOCKS');
  for (const [nm, rec, b, e] of [['*Model_Space', R.msRec, R.msBlock, R.msEnd], ['*Paper_Space', R.psRec, R.psBlock, R.psEnd]]) {
    put(0, 'BLOCK'); put(5, b); put(330, rec); put(100, 'AcDbEntity'); put(8, '0'); put(100, 'AcDbBlockBegin');
    put(2, nm); put(70, 0); xy(10, 20, { x: 0, y: 0 }); put(3, nm); put(1, '');
    put(0, 'ENDBLK'); put(5, e); put(330, rec); put(100, 'AcDbEntity'); put(8, '0'); put(100, 'AcDbBlockEnd');
  }
  put(0, 'ENDSEC');

  // ---- ENTITIES
  put(0, 'SECTION'); put(2, 'ENTITIES');
  ents.forEach((e, i) => {
    const eh = entH[i];
    put(0, e.kind); put(5, eh.h); put(330, R.msRec); put(100, 'AcDbEntity'); put(8, dxfName(e.layer));
    if (e.kind === 'LINE') {
      put(100, 'AcDbLine'); for (const [c, p] of [[10, e.a], [11, e.b]]) xyz(c, { x: p.x, y: p.y, z: p.z || 0 });
    } else if (e.kind === 'ARC') {
      put(100, 'AcDbCircle'); xyz(10, { ...e.c, z: e.z || 0 }); put(40, num(e.r)); put(100, 'AcDbArc'); put(50, num(e.start)); put(51, num(e.end));
    } else if (e.kind === 'CIRCLE') {
      put(100, 'AcDbCircle'); xyz(10, { ...e.c, z: e.z || 0 }); put(40, num(e.r));
    } else if (e.kind === 'LWPOLYLINE') {
      put(100, 'AcDbPolyline'); put(90, e.verts.length); put(70, e.closed ? 1 : 0);
      if (typeof e.elevation === 'number') put(38, num(e.elevation));
      for (const v of e.verts) { put(10, num(v.x)); put(20, num(v.y)); if (v.bulge) put(42, num(v.bulge)); }
    } else if (e.kind === 'TEXT') {
      put(100, 'AcDbText'); xyz(10, { x: e.x, y: e.y, z: e.z || 0 }); put(40, num(e.height)); put(1, dxfText(e.text));
      if (e.rotation) put(50, num(e.rotation));
      put(7, 'Standard'); put(100, 'AcDbText');
    } else if (e.kind === 'POINT') {
      put(100, 'AcDbPoint'); xyz(10, e);
    } else if (e.kind === '3DFACE') {
      put(100, 'AcDbFace'); e.corners.forEach((c, k) => xyz(10 + k, c));
    } else if (e.kind === 'POLYLINE') {
      // A 3D polyline: the header (its dummy point always 0,0,0; flag 8, plus 1 when closed), one VERTEX per point (flag
      // 32, owned by the polyline), and the SEQEND that ends the list, owned by the polyline too.
      put(100, 'AcDb3dPolyline'); put(66, 1); xyz(10, { x: 0, y: 0, z: 0 }); put(70, e.closed ? 9 : 8);
      e.verts.forEach((v, k) => {
        put(0, 'VERTEX'); put(5, eh.verts[k]); put(330, eh.h); put(100, 'AcDbEntity'); put(8, dxfName(e.layer));
        put(100, 'AcDbVertex'); put(100, 'AcDb3dPolylineVertex'); xyz(10, v); put(70, 32);
      });
      put(0, 'SEQEND'); put(5, eh.seqend); put(330, eh.h); put(100, 'AcDbEntity'); put(8, dxfName(e.layer));
    }
  });
  put(0, 'ENDSEC');

  // ---- OBJECTS: the named object dictionary and what R2000 expects in it
  put(0, 'SECTION'); put(2, 'OBJECTS');
  const dict = (handle, owner, entries, hard = 1) => {
    put(0, 'DICTIONARY'); put(5, handle); put(330, owner); put(100, 'AcDbDictionary'); put(281, hard);
    for (const [k, v] of entries) { put(3, k); put(350, v); }
  };
  dict(O.root, 0, [['ACAD_GROUP', O.groups], ['ACAD_LAYOUT', O.layouts], ['ACAD_MLINESTYLE', O.mlstyles], ['ACAD_PLOTSETTINGS', O.plotsettings], ['ACAD_PLOTSTYLENAME', O.plotstyles]], 0);
  dict(O.groups, O.root, []);
  dict(O.layouts, O.root, [['Layout1', O.layout1], ['Model', O.model]]);
  dict(O.mlstyles, O.root, [['Standard', O.mlStandard]]);
  dict(O.plotsettings, O.root, []);
  put(0, 'ACDBDICTIONARYWDFLT'); put(5, O.plotstyles); put(330, O.root); put(100, 'AcDbDictionary'); put(281, 1);
  put(3, 'Normal'); put(350, O.normal); put(100, 'AcDbDictionaryWithDefault'); put(340, O.normal);
  put(0, 'ACDBPLACEHOLDER'); put(5, O.normal); put(330, O.plotstyles);
  put(0, 'MLINESTYLE'); put(5, O.mlStandard); put(102, '{ACAD_REACTORS'); put(330, O.mlstyles); put(102, '}'); put(330, O.mlstyles);
  put(100, 'AcDbMlineStyle'); put(2, 'Standard'); put(70, 0); put(3, ''); put(62, 256); put(51, '90.0'); put(52, '90.0'); put(71, 2);
  put(49, '0.5'); put(62, 256); put(6, 'BYLAYER'); put(49, '-0.5'); put(62, 256); put(6, 'BYLAYER');
  for (const [nm, hh, rec, tab, flags] of [['Model', O.model, R.msRec, 0, 1024], ['Layout1', O.layout1, R.psRec, 1, 0]]) {
    put(0, 'LAYOUT'); put(5, hh); put(102, '{ACAD_REACTORS'); put(330, O.layouts); put(102, '}'); put(330, O.layouts);
    // Plot settings: no plotter, ISO A3 paper in millimetres (the program's own empty-layout values); she sets her sheets.
    put(100, 'AcDbPlotSettings'); put(1, ''); put(4, 'A3'); put(6, '');
    put(40, '7.5'); put(41, '20.0'); put(42, '7.5'); put(43, '20.0'); put(44, '420.0'); put(45, '297.0');
    for (const c of [46, 47, 48, 49, 140, 141]) put(c, '0.0');
    put(142, '1.0'); put(143, '1.0'); put(70, flags); put(72, 1); put(73, 0); put(74, 5); put(7, ''); put(75, 16); put(147, '1.0'); put(148, '0.0'); put(149, '0.0');
    put(100, 'AcDbLayout'); put(1, nm); put(70, 1); put(71, tab);
    put(10, '0.0'); put(20, '0.0'); put(11, '420.0'); put(21, '297.0');
    put(12, '0.0'); put(22, '0.0'); put(32, '0.0');
    if (tab === 0) { xyz(14, lo); xyz(15, hi); }
    else { put(14, '1.0E+20'); put(24, '1.0E+20'); put(34, '1.0E+20'); put(15, '-1.0E+20'); put(25, '-1.0E+20'); put(35, '-1.0E+20'); }
    put(146, '0.0'); put(13, '0.0'); put(23, '0.0'); put(33, '0.0');
    put(16, '1.0'); put(26, '0.0'); put(36, '0.0'); put(17, '0.0'); put(27, '1.0'); put(37, '0.0');
    put(76, 0); put(330, rec);
  }
  put(0, 'ENDSEC');
  put(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

/** What checkDxf knows of each entity type it accepts: the subclass markers in order and the group codes it must have.
 * Anything else in the ENTITIES section is refused. */
const KNOWN_ENTITIES = {
  LINE: { subs: ['AcDbEntity', 'AcDbLine'], need: [10, 20, 30, 11, 21, 31] },
  ARC: { subs: ['AcDbEntity', 'AcDbCircle', 'AcDbArc'], need: [10, 20, 30, 40, 50, 51] },
  CIRCLE: { subs: ['AcDbEntity', 'AcDbCircle'], need: [10, 20, 30, 40] },
  LWPOLYLINE: { subs: ['AcDbEntity', 'AcDbPolyline'], need: [90, 70] },
  TEXT: { subs: ['AcDbEntity', 'AcDbText', 'AcDbText'], need: [10, 20, 30, 40, 1] },
  POINT: { subs: ['AcDbEntity', 'AcDbPoint'], need: [10, 20, 30] },
  POLYLINE: { subs: ['AcDbEntity', 'AcDb3dPolyline'], need: [66, 10, 20, 30, 70] },
  VERTEX: { subs: ['AcDbEntity', 'AcDbVertex', 'AcDb3dPolylineVertex'], need: [10, 20, 30, 70] },
  SEQEND: { subs: ['AcDbEntity'], need: [] },
  '3DFACE': { subs: ['AcDbEntity', 'AcDbFace'], need: [10, 20, 30, 11, 21, 31, 12, 22, 32, 13, 23, 33] },
};
const DRAWN = ['LINE', 'ARC', 'CIRCLE', 'LWPOLYLINE', 'POINT', 'POLYLINE', '3DFACE'];

/** A well-formedness check of DXF text, for Check myself, the EXPORT command, the server's export route and the tests:
 * group codes and values in pairs, the six sections in order, EOF at the end, unique handles below $HANDSEED, every
 * entity of a type First Pass writes (anything else is refused) with its handle, owner, layer, subclass markers and
 * coordinates, owned by the model space; each 3D polyline flagged 8 (9 closed) with at least 2 vertices flagged 32 and a
 * SEQEND, both owned by it; every light polyline with the vertices it counts; every entity on a layer of the LAYER table;
 * every point, vertex and corner inside $EXTMIN and $EXTMAX, levels too; every number finite.
 * { ok, problems: [plain sentences], counts: { LINE, ARC, CIRCLE, LWPOLYLINE, TEXT, POINT, POLYLINE, VERTEX, 3DFACE }, layers } */
export function checkDxf(text) {
  const problems = [];
  const lines = String(text || '').split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  if (lines.length % 2) problems.push('The file does not hold group codes and values in pairs.');
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    if (!Number.isInteger(code) || !/^\s*-?\d+$/.test(lines[i])) { problems.push(`Line ${i + 1} is not a group code.`); break; }
    pairs.push([code, lines[i + 1]]);
  }
  const counts = { LINE: 0, ARC: 0, CIRCLE: 0, LWPOLYLINE: 0, TEXT: 0, POINT: 0, POLYLINE: 0, VERTEX: 0, '3DFACE': 0 };
  const sections = [], layers = [], handles = new Set(), usedLayers = new Set(), entities = [], header = {};
  let section = null, seed = null, inLayerTable = false, prev = null, entity = null, cur = null;
  let modelSpace = null, recordHandle = null, hvar = null;
  for (const [code, v] of pairs) {
    if (code === 0) {
      entity = v;
      if (v === 'SECTION') section = 'next';
      else if (v === 'ENDSEC') section = null;
      if (v === 'TABLE') inLayerTable = false;
      cur = section === 'ENTITIES' ? { type: v, pairs: [] } : null;
      if (cur) entities.push(cur);
      recordHandle = null;
    } else if (cur) cur.pairs.push([code, v]);
    if (code === 2 && section === 'next') { section = v; sections.push(v); }
    if (section === 'HEADER') {
      if (code === 9) { hvar = v; header[v] = {}; } else if (hvar && code !== 0) header[hvar][code] = v;
    }
    if (code === 2 && entity === 'TABLE' && v === 'LAYER') inLayerTable = true;
    if (code === 2 && inLayerTable && entity === 'LAYER') layers.push(v);
    if (code === 5 && entity === 'BLOCK_RECORD') recordHandle = v;
    if (code === 2 && entity === 'BLOCK_RECORD' && v === '*Model_Space') modelSpace = recordHandle;
    if (code === 8 && section === 'ENTITIES') usedLayers.add(v);
    if ((code === 5 || code === 105) && entity !== null) {
      if (prev && prev[0] === 9 && prev[1] === '$HANDSEED') seed = parseInt(v, 16);
      else if (handles.has(v)) problems.push(`The handle ${v} is used twice.`);
      else handles.add(v);
    }
    if (((code >= 10 && code <= 59) || (code >= 140 && code <= 149)) && !Number.isFinite(Number(v))) problems.push(`A number is not finite: ${v}.`);
    prev = [code, v];
  }
  const want = ['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS'];
  if (sections.join() !== want.join()) problems.push(`The sections are ${sections.join(', ') || 'missing'}, not ${want.join(', ')}.`);
  if (!pairs.length || pairs[pairs.length - 1][0] !== 0 || pairs[pairs.length - 1][1] !== 'EOF') problems.push('The file does not end with EOF.');
  if (!/^\s*0\s*$/.test(lines[0] || '') || lines[1] !== 'SECTION') problems.push('The file does not start with a section.');
  let maxHandle = 0;
  for (const x of handles) { const n = parseInt(x, 16); if (n > maxHandle) maxHandle = n; }
  if (seed === null || !(seed > maxHandle)) problems.push('$HANDSEED is missing or not past the last handle.');
  for (const l of usedLayers) if (!layers.includes(l)) problems.push(`The layer ${l} is used but not in the layer table.`);
  if (sections.includes('ENTITIES') && modelSpace === null) problems.push('The model space is missing from the block records.');

  // The extents, levels included: every point, vertex and corner must lie inside them.
  const corner = (name) => {
    const h = header[name];
    const p = h ? [Number(h[10]), Number(h[20]), Number(h[30])] : null;
    return p && p.every(Number.isFinite) ? p : null;
  };
  const lo = corner('$EXTMIN'), hi = corner('$EXTMAX');
  if (sections.includes('HEADER') && (!lo || !hi)) problems.push('The drawing extents are missing or not three numbers each.');
  const TOL = 1e-6;
  const inside = (x, y, z, what) => {
    if (!lo || !hi) return;
    const p = [Number(x), Number(y), Number(z)];
    if (p.some((v, k) => !(v >= lo[k] - TOL && v <= hi[k] + TOL))) problems.push(`A ${what} lies outside the drawing extents.`);
  };

  // Each entity of the ENTITIES section.
  const unknown = new Set();
  let poly = null;   // the 3D polyline whose vertices are being read: { handle, verts }
  for (const e of entities) {
    const spec = KNOWN_ENTITIES[e.type];
    if (!spec) { unknown.add(e.type); continue; }
    const got = new Map();
    const subs = [];
    for (const [c, v] of e.pairs) { if (c === 100) subs.push(v); else if (!got.has(c)) got.set(c, v); }
    const handle = got.get(5), owner = got.get(330);
    if (handle === undefined || owner === undefined || got.get(8) === undefined) problems.push(`A ${e.type} has no handle, owner or layer.`);
    if (subs.join() !== spec.subs.join()) problems.push(`A ${e.type} does not have the markers ${spec.subs.join(', ')}.`);
    const missing = spec.need.find((c) => got.get(c) === undefined);
    if (missing !== undefined) problems.push(`A ${e.type} has no group code ${missing}.`);
    if (e.type === 'VERTEX' || e.type === 'SEQEND') {
      if (!poly) { problems.push(`A ${e.type} is not inside a 3D polyline.`); continue; }
      if (owner !== poly.handle) problems.push(`A ${e.type} is not owned by its 3D polyline.`);
      if (e.type === 'VERTEX') {
        counts.VERTEX++;
        poly.verts++;
        if (got.get(70) !== '32') problems.push('A VERTEX is not marked as a 3D polyline vertex (flag 32).');
        inside(got.get(10), got.get(20), got.get(30), '3D polyline vertex');
      } else {
        if (poly.verts < 2) problems.push('A 3D polyline has fewer than 2 vertices.');
        poly = null;
      }
      continue;
    }
    if (poly) { problems.push('A 3D polyline does not end with SEQEND.'); poly = null; }
    counts[e.type]++;
    if (modelSpace !== null && owner !== modelSpace) problems.push(`A ${e.type} is not owned by the model space.`);
    if (e.type === 'POLYLINE') {
      if (got.get(70) !== '8' && got.get(70) !== '9') problems.push('A POLYLINE is not a 3D polyline (flag 8, or 9 when closed).');
      if (got.get(66) !== undefined && got.get(66) !== '1') problems.push('A 3D polyline does not say its vertices follow.');
      poly = { handle, verts: 0 };
    } else if (e.type === 'LWPOLYLINE') {
      const n = Number(got.get(90));
      let xs = 0, ys = 0, x = null;
      const z = got.has(38) ? got.get(38) : 0;
      for (const [c, v] of e.pairs) {
        if (c === 10) { xs++; x = v; } else if (c === 20) { ys++; inside(x, v, z, 'light polyline vertex'); }
      }
      if (!(n >= 2) || xs !== n || ys !== n) problems.push('A light polyline does not have the number of vertices it says.');
      if (got.get(70) !== '0' && got.get(70) !== '1') problems.push('A light polyline has flags First Pass does not write.');
    } else if (e.type === 'LINE') {
      inside(got.get(10), got.get(20), got.get(30), 'line end');
      inside(got.get(11), got.get(21), got.get(31), 'line end');
    } else if (e.type === 'POINT') inside(got.get(10), got.get(20), got.get(30), 'point');
    else if (e.type === 'CIRCLE') for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) inside(Number(got.get(10)) + dx * Number(got.get(40)), Number(got.get(20)) + dy * Number(got.get(40)), got.get(30), 'circle');
    else if (e.type === '3DFACE') for (let k = 0; k < 4; k++) inside(got.get(10 + k), got.get(20 + k), got.get(30 + k), '3D face corner');
  }
  if (poly) problems.push('A 3D polyline does not end with SEQEND.');
  if (unknown.size) problems.push(`The drawing holds ${[...unknown].slice(0, 3).join(', ')}, which First Pass does not write.`);
  if (DRAWN.every((k) => counts[k] === 0)) problems.push('The drawing has nothing in it.');
  return { ok: !problems.length, problems: [...new Set(problems)].slice(0, 8), counts, layers };
}

/** The export part (export/index.js lists it): the DXF drawing of an option, with every object of the project. */
export default {
  id: 'dxf',
  label: 'DXF drawing',
  ext: 'dxf',
  mime: 'application/dxf',
  how: 'Insert it at 0,0 with scale 1.',
  build: toDxf,
  check: checkDxf,
  refusal: dxfRefusal,
};
