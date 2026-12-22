// The roundabout as a solid thing in the 3D view: its finished surface (result.grading, engine/roundabout/graded.js) in
// the colors of what it is made of, its curbs, contours and the line where the slopes meet the ground, the ground with a
// hole where the roundabout sits, and how high the roadway is at a place, so that the plan's lines lie on it. Pure.
//
//   roundItems(D, { layers, selected, contoursOn, lift }) -> items for draw3d/scene3.js buildScene3, all with the id 'round'
//   truckItems(turns, { level, layers }) -> { items, drapes }: each truck turn on show (engine/roundabout/turn-shapes.js)
//     as its tracks on the roadway and the truck itself, a solid (truckBody), where it comes closest to a curb
//   roadLevel(D, lift) -> (x, y) => ft or null off the surface     holedShape(entry, D, contoursOn) -> the ground's shape
// lift: ft added to every height, for a roundabout with no ground and no elevation of its own (D.placed false).
// Each is worked out once for a surface and kept with it.

import { PARTS } from '../engine/roundabout/design-surface.js';
import { gradeMarks } from '../engine/roundabout/grade-marks.js';
import { cutHole } from '../engine/cut-hole.js';
import { sampler, boundary } from '../engine/tin.js';
import { contourLines } from '../engine/kinds/surface.js';
import { turnShape } from '../engine/roundabout/turn-shapes.js';
import { LAYERS, MATERIALS, TRUCKS } from '../draw/colors.js';

const fin = Number.isFinite;

/** The lines of the finished surface drawn over its faces: where a curb or an edge turns. The rest lie under the plan's. */
const RIDGES = new Set(['curb', 'splitterTop', 'apronTop', 'islandTop']);

const kept = new WeakMap();
const once = (D, name, make) => { let k = kept.get(D); if (!k) kept.set(D, k = new Map()); if (!k.has(name)) k.set(name, make()); return k.get(name); };

/** The surface taken apart: [{ part, mesh }], each with the points its own triangles use, so each keeps a crisp edge. */
function partsOf(D) {
  return once(D, 'parts', () => PARTS.map((part, p) => {
    const at = new Map(), pts = [], tris = [];
    for (let t = 0; t < D.mesh.tris.length; t += 3) if (D.parts[t / 3] === p) for (let k = 0; k < 3; k++) {
      const i = D.mesh.tris[t + k];
      if (!at.has(i)) { at.set(i, pts.length); pts.push(D.mesh.pts[i]); }
      tris.push(at.get(i));
    }
    return { part, mesh: { pts, tris } };
  }).filter((q) => q.mesh.tris.length));
}

const up = (pts, lift) => (lift ? pts.map((p) => ({ ...p, z: p.z + lift })) : pts);

export function roundItems(D, { layers, selected = false, contoursOn = true, lift = 0 } = {}) {
  return once(D, `items ${selected} ${contoursOn} ${lift} ${layers.key}`, () => {
    const items = partsOf(D).map(({ part, mesh }) => ({ id: 'round', kind: 'round', selected, tint: MATERIALS[part], edges: false, outline: false,
      shape: { paths: [], points: [], texts: [], contours: [], mesh: { pts: up(mesh.pts, lift), tris: mesh.tris } } }));
    const paths = D.lines.filter((l) => RIDGES.has(l.what)).map((l) => ({ pts: up(l.pts, lift), closed: l.closed, tag: 'ridge' }));
    const m = D.placed ? gradeMarks(D) : null;
    if (m && layers.partOn('daylight')) for (const l of m.daylight) paths.push({ pts: l.pts, closed: l.closed, tag: 'daylight' });
    items.push({ id: 'round', kind: 'round', selected: false, color: LAYERS.ridge.color,
      shape: { paths, points: [], texts: [], mesh: null, contours: m && contoursOn && layers.partOn('fgContour') ? m.contours : [] } });
    return items;
  });
}

// ft: the clearance under a body, the heights of a trailer (13.5 ft is the most the road allows, NCHRP 1043's trucks) and
// of a cab, a tire's height and width, and half the distance between the two axles of a pair.
const UNDER = 3.6, TALL = 13.5, CAB = 10, TIRE = 3.3, TREAD = 1.6, PAIR = 2.1;
const BOX = '#e4e8ec', FRAME = '#6d747d', RUBBER = '#24282d';

/** The truck of a turn d ft along its way, as solids standing on the road: level(x, y) says how high that is there. */
export function truckBody(turn, d, level) {
  const s = turnShape(turn), v = s.vehicle, color = TRUCKS[v.id] || LAYERS.truck.color, items = [], bus = v.id.startsWith('BUS'), bodies = s.bodiesAt(d), whole = bodies.length === 1;
  bodies.forEach((q, k) => {
    // Each body lies on the road at its four corners, front left, front right, back right, back left.
    const long = Math.hypot(q[0].x - q[3].x, q[0].y - q[3].y), foot = q.map((p) => { const z = level(p.x, p.y); return { x: p.x, y: p.y, z: fin(z) ? z : 0 }; });
    // from, to: ft behind its front; left, right: shares of its width; low, high: ft above the road.
    const part = (from, to, [left, right], low, high, tint) => {
      const at = (f, w, h) => { const l = f / long, mix = (c) => (foot[0][c] * (1 - w) + foot[1][c] * w) * (1 - l) + (foot[3][c] * (1 - w) + foot[2][c] * w) * l; return { x: mix('x'), y: mix('y'), z: mix('z') + h }; };
      items.push({ id: null, kind: 'truck', selected: false, edges: false, outline: false, tint,
        shape: { paths: [], points: [], texts: [], contours: [], mesh: solid([at(from, left, low), at(from, right, low), at(to, right, low), at(to, left, low)], high - low) } });
    };
    const across = [0, 1], cab = whole ? Math.min(7, long * 0.45) : Math.min(9, long);
    if (k) part(0, long, across, UNDER, TALL, BOX);
    else if (bus) part(0, long, across, 1.4, 10.5, color);
    else {
      part(0, cab, across, 1.6, CAB, color);
      if (whole) part(cab + 0.5, long, across, UNDER, TALL - 0.5, BOX); else if (long > cab) part(cab, long, [0.1, 0.9], UNDER - 1.4, UNDER, FRAME);
    }
    const drive = v.front + v.base, axles = k ? [long - v.rear - PAIR, long - v.rear + PAIR] : [v.front, ...(v.trailer || v.base > 22 && !bus ? [drive - PAIR, drive + PAIR] : [drive])], tire = TREAD / v.width;
    for (const f of axles) for (const side of [[0, tire], [1 - tire, 1]]) part(Math.max(0, f - TIRE / 2), Math.min(long, f + TIRE / 2), side, 0, TIRE, RUBBER);
  });
  return items;
}

export function truckItems(turns, { level, layers } = {}) {
  const items = [], drapes = [], stood = [];
  for (const t of turns || []) {
    const s = turnShape(t), color = TRUCKS[t.vehicle] || LAYERS.truck.color;
    const swept = layers.part('truckBody', { ...LAYERS.truckBody, color }).color, own = layers.part('truck', { ...LAYERS.truck, color }).color;
    const all = !layers.partOn('truck') && !layers.partOn('truckBody');   // shown because its check is chosen (paint-trucks.js)
    if (all || layers.partOn('truckBody')) for (const pts of [s.edges.left, s.edges.right]) if (pts.length > 1) drapes.push({ pts, tag: 'truckBody', color: swept });
    if (!all && !layers.partOn('truck')) continue;
    for (const pts of Object.values(s.tracks)) drapes.push({ pts, tag: 'truck', color: own });
    // Two trucks would stand one inside the other where both are tightest at the same place: the first one stands there.
    const [nose] = s.bodiesAt(s.tight)[0];
    if (stood.some((p) => Math.hypot(p.x - nose.x, p.y - nose.y) < 45)) continue;
    stood.push(nose);
    items.push(...truckBody(t, s.tight, level));
  }
  return { items, drapes };
}

/** A box standing on four corners given round, so tall, each side with its own points so its edges stay sharp. */
function solid(q, tall) {
  const top = q.map((p) => ({ ...p, z: p.z + tall })), pts = [], tris = [];
  for (const f of [top, ...q.map((p, i) => { const j = (i + 1) % 4; return [p, q[j], top[j], top[i]]; })]) { const n = pts.length; pts.push(...f); tris.push(n, n + 1, n + 2, n, n + 2, n + 3); }
  return { pts, tris };
}

const BESIDE = 0.7;              // ft: a curved edge and the straight pieces the surface has for it are never further apart

/** How high the roundabout is: the roadway's own height on it and at its edges, never a curb's, else the surface's. */
export function roadLevel(D, lift = 0) {
  const f = once(D, 'level', () => {
    const all = sampler(D.mesh), flat = ['road', 'apron'].map((part) => {
      const q = partsOf(D).find((o) => o.part === part);
      return q ? [sampler(q.mesh), edgeSampler(meshEdges(q.mesh), BESIDE)] : null;
    }).filter(Boolean);
    return (x, y) => {
      for (const [on, beside] of flat) { const z = on(x, y) ?? beside(x, y); if (z !== null) return z; }
      return all(x, y);
    };
  });
  return lift ? (x, y) => { const z = f(x, y); return z === null ? null : z + lift; } : f;
}

/** The ground's shape for the 3D view (view3-scene.js shape3 of it: base) with the roundabout's own ground taken out. */
export function holedShape(entry, base, D, contoursOn) {
  return once(D, `hole ${contoursOn} ${entry.key}`, () => {
    const mesh = cutHole(entry.shape.mesh, D.outline);
    return { ...base, mesh, contours: contoursOn ? contourLines(mesh, entry.shape.interval) : [] };
  });
}

/** A mesh's outer edges (engine/tin.js boundary) as segments, six numbers each: ax, ay, az, bx, by, bz. */
export function meshEdges(mesh) {
  const out = [];
  let loops = [];
  try { loops = boundary(mesh); } catch { loops = []; }
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = mesh.pts[loop[i]], b = mesh.pts[loop[(i + 1) % loop.length]];
      if (a && b && fin(a.x) && fin(a.y) && fin(a.z) && fin(b.x) && fin(b.y) && fin(b.z)) out.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  return Float64Array.from(out);
}

/**
 * (x, y) => the level of the nearest point (in plan) on any of the segments (six numbers each, as meshEdges gives them),
 * found along the segment between its two levels; null when there are none, or none within so many ft. The segments sit in
 * a grid of buckets about the square root of their count a side, searched ring by ring outward from the point, so a
 * look-up reads a few.
 */
export function edgeSampler(segs, within = Infinity) {
  const n = segs && segs.length ? Math.floor(segs.length / 6) : 0;
  if (!n) return () => null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < n * 6; k += 6) {
    x0 = Math.min(x0, segs[k], segs[k + 3]); x1 = Math.max(x1, segs[k], segs[k + 3]);
    y0 = Math.min(y0, segs[k + 1], segs[k + 4]); y1 = Math.max(y1, segs[k + 1], segs[k + 4]);
  }
  const side = Math.max(1, Math.min(64, Math.round(Math.sqrt(n))));
  const cw = Math.max(1e-6, (x1 - x0) / side), ch = Math.max(1e-6, (y1 - y0) / side), m = Math.min(cw, ch);
  const ci = (v) => Math.min(side - 1, Math.max(0, Math.floor((v - x0) / cw)));
  const cj = (v) => Math.min(side - 1, Math.max(0, Math.floor((v - y0) / ch)));
  const cells = Array.from({ length: side * side }, () => []);
  for (let s = 0; s < n; s++) {
    const k = s * 6;
    const i0 = ci(Math.min(segs[k], segs[k + 3])), i1 = ci(Math.max(segs[k], segs[k + 3]));
    const j0 = cj(Math.min(segs[k + 1], segs[k + 4])), j1 = cj(Math.max(segs[k + 1], segs[k + 4]));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cells[j * side + i].push(s);
  }
  return (x, y) => {
    if (!fin(x) || !fin(y)) return null;
    const qi = ci(x), qj = cj(y);
    const out = Math.hypot(Math.max(0, x0 - x, x - x1), Math.max(0, y0 - y, y - y1));
    if (out > within) return null;
    let best = within, z = null;
    const visit = (i, j) => {
      if (i < 0 || j < 0 || i >= side || j >= side) return;
      for (const s of cells[j * side + i]) {
        const k = s * 6, ax = segs[k], ay = segs[k + 1], dx = segs[k + 3] - ax, dy = segs[k + 4] - ay, l2 = dx * dx + dy * dy;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
        const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
        if (d < best) { best = d; z = segs[k + 2] + (segs[k + 5] - segs[k + 2]) * t; }
      }
    };
    for (let r = 0; r <= side; r++) {
      if (r === 0) visit(qi, qj);
      else {
        for (let i = qi - r; i <= qi + r; i++) { visit(i, qj - r); visit(i, qj + r); }
        for (let j = qj - r + 1; j <= qj + r - 1; j++) { visit(qi - r, j); visit(qi + r, j); }
      }
      // Every cell further out is at least this far away.
      if (best <= Math.max(out, r * m)) break;
    }
    return z;
  };
}
