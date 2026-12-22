// What the plan view draws for the objects (docs/design.md Phase 2, The page), as plain lists with no canvas: made once
// per object shape (app/shapes.js keeps them in each entry's memo) and turned into canvas paths by paint-objects.js.
// Pure, so tests/page/objects-view.test.mjs checks what would be drawn.
//
//   meshList(shape)  a surface: its triangle edges, border, minor and major contours, in feet from origin
//   pathList(shape)  lines and closed shapes, in feet from origin        pointList(shape) points with their labels
//   contourLabels(majors, cam, taken) where the elevation labels of the major contours go on screen, along each line
//   pointLabels(points, cam, taken)   where each point's label goes, beside it, none on top of another
//   starOf(mesh, v), starPreview(mesh, star, v, at, every, majorEvery)   the cheap drawing of a surface while one of its
//     points is dragged: only the triangles round that point are worked out again, with their pieces of contour
//   thinGrips(grips, cam, room, first)  the grips with room round them on screen; the rest wait until she zooms in
// Coordinates near 6.6 million feet are kept as feet from the object's own middle (origin), so a 32 bit canvas path
// keeps them to well under a pixel at any zoom.

import { pointWords } from '../engine/objects.js';

const fin = Number.isFinite;
export const LABEL_SPACING = 300;     // px of contour between two of its level labels
export const LABEL_CHAR_PX = 6.2;     // the width of one character of the 11 px label font, near enough for spacing
export const MAX_LABELS = 400;
export const LABEL_HALF_H = 8;         // half the height of a label with its halo, across its line, in px
const r9 = (v) => Math.round(v * 1e9) / 1e9;

/** The level as a label: up to three decimals, no trailing zeros ("105", "102.5"). */
export const levelText = (z) => (fin(z) ? String(Math.round(z * 1000) / 1000) : '');

/** The middle of a list of points, to whole feet: the origin a list is kept relative to. */
function originOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (!p || !fin(p.x) || !fin(p.y)) continue;
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  return x0 === Infinity ? { x: 0, y: 0 } : { x: Math.round((x0 + x1) / 2), y: Math.round((y0 + y1) / 2) };
}

function localLine(pts, o) {
  const out = new Float64Array(pts.length * 2);
  pts.forEach((p, i) => { out[2 * i] = p.x - o.x; out[2 * i + 1] = p.y - o.y; });
  return out;
}

/**
 * A surface's drawing: { origin, edges (x0, y0, x1, y1 per edge, each edge once), border: [loop], minor: [{pts, closed}],
 * major: [{pts, closed}], majors: [{z, pts, closed}] in world feet for the labels, meanEdge (ft), every, majorEvery }.
 */
export function meshList(shape) {
  const mesh = shape && shape.mesh;
  if (!mesh || !Array.isArray(mesh.pts) || !mesh.tris || mesh.tris.length < 3) return null;
  const P = mesh.pts, T = mesh.tris, o = originOf(P);
  const segs = [];
  let total = 0, n = 0;
  for (let t = 0; t + 2 < T.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = T[t + e], b = T[t + (e + 1) % 3];
      if (a > b) continue;   // the edge's other half (or the border, drawn on its own) has it
      const p = P[a], q = P[b];
      segs.push(p.x - o.x, p.y - o.y, q.x - o.x, q.y - o.y);
      total += Math.hypot(q.x - p.x, q.y - p.y); n++;
    }
  }
  const border = (shape.paths || []).filter((p) => p && p.closed && Array.isArray(p.pts)).map((p) => localLine(p.pts, o));
  const minor = [], major = [], majors = [];
  for (const c of shape.contours || []) {
    if (!c || !Array.isArray(c.pts) || c.pts.length < 2) continue;
    const line = { pts: localLine(c.pts, o), closed: !!c.closed };
    if (c.major) { major.push(line); majors.push({ z: c.z, pts: c.pts, closed: !!c.closed }); } else minor.push(line);
  }
  const every = fin(shape.interval) && shape.interval > 0 ? shape.interval : null;
  return { origin: o, edges: Float64Array.from(segs), border, minor, major, majors, meanEdge: n ? total / n : 0, every, majorEvery: every ? r9(every * 5) : null };
}

/** Lines and closed shapes: { origin, paths: [{ pts, closed, tag }] }. A surface's border is in meshList instead. */
export function pathList(shape) {
  if (!shape || shape.mesh) return null;
  const paths = (shape.paths || []).filter((p) => p && Array.isArray(p.pts) && p.pts.length >= 2);
  if (!paths.length) return null;
  const o = originOf(paths.flatMap((p) => p.pts));
  return { origin: o, paths: paths.map((p) => ({ pts: localLine(p.pts, o), closed: !!p.closed, tag: p.tag || 'line' })) };
}

/** Points with their labels (world feet): [{ x, y, z, lines }], the lines its number, its elevation and its description. */
export function pointList(shape) {
  return ((shape && shape.points) || []).filter((p) => p && fin(p.x) && fin(p.y))
    .map((p) => ({ x: p.x, y: p.y, z: fin(p.z) ? p.z : null, lines: pointWords(typeof p.label === 'string' ? p : { ...p, label: levelText(p.z) }) }));
}

const overlaps = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const free = (box, taken) => { for (const t of taken) if (overlaps(t, box)) return false; return true; };

/**
 * The level labels of major contours on screen: along each line, one every LABEL_SPACING px of its length (the first
 * half a spacing in), turned to run along the line and never upside down, none over another or off the screen (the
 * whole turned label, its box worked out at its angle: a label up a north-south line keeps half its width from the top).
 * majors: [{ z, pts }] world feet. taken: boxes [x, y, w, h] already used (added to). Returns [{ x, y, angle, text }].
 */
export function contourLabels(majors, cam, taken = [], { spacing = LABEL_SPACING, max = MAX_LABELS } = {}) {
  const out = [];
  for (const c of majors || []) {
    const text = levelText(c.z);
    const w = text.length * LABEL_CHAR_PX + 6;
    let along = 0, next = spacing / 2;
    let px = cam.sx(c.pts[0].x), py = cam.sy(c.pts[0].y);
    for (let i = 1; i < c.pts.length && out.length < max; i++) {
      const x = cam.sx(c.pts[i].x), y = cam.sy(c.pts[i].y);
      const d = Math.hypot(x - px, y - py);
      let angle = Math.atan2(y - py, x - px);
      if (angle > Math.PI / 2) angle -= Math.PI; else if (angle < -Math.PI / 2) angle += Math.PI;
      // The box round the label turned to run along this piece: half its width along the line, LABEL_HALF_H across.
      const ca = Math.abs(Math.cos(angle)), sa = Math.abs(Math.sin(angle));
      const hx = ca * w / 2 + sa * LABEL_HALF_H, hy = sa * w / 2 + ca * LABEL_HALF_H;
      while (d > 0 && along + d >= next && out.length < max) {
        const t = (next - along) / d;
        const lx = px + (x - px) * t, ly = py + (y - py) * t;
        next += spacing;
        // The whole turned label on the screen, not only its middle (a label up a north-south line is tall).
        if (lx < hx || ly < hy || lx > cam.w - hx || ly > cam.h - hy) continue;
        const box = [lx - hx, ly - hy, 2 * hx, 2 * hy];
        if (!free(box, taken)) continue;
        taken.push(box);
        out.push({ x: lx, y: ly, angle, text });
      }
      along += d;
      px = x; py = y;
    }
  }
  return out;
}

/** How far apart points usually are: the middle one of their distances to the nearest other point, in ft (endless for one). */
export function usualGap(points) {
  const P = (points || []).filter((p) => p && fin(p.x) && fin(p.y)), n = P.length;
  if (n < 2) return Infinity;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of P) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  // Squares of about one point each; the nearest one of a point is looked for in its own and the eight round it.
  const size = Math.max(Math.sqrt(((x1 - x0) * (y1 - y0)) / n), Math.max(x1 - x0, y1 - y0) / n) || 1, cells = new Map();
  const key = (i, j) => i * 1e6 + j, at = (v, v0) => Math.floor((v - v0) / size);
  P.forEach((p, i) => { const k = key(at(p.x, x0), at(p.y, y0)), c = cells.get(k); if (c) c.push(i); else cells.set(k, [i]); });
  const gaps = P.map((p, i) => {
    const a = at(p.x, x0), b = at(p.y, y0);
    let best = Infinity;
    for (let u = a - 1; u <= a + 1; u++) for (let v = b - 1; v <= b + 1; v++) for (const j of cells.get(key(u, v)) || []) if (j !== i) best = Math.min(best, Math.hypot(P[j].x - p.x, P[j].y - p.y));
    return best === Infinity ? 1.5 * size : best;
  }).sort((a, b) => a - b);
  return gaps[n >> 1];
}

/**
 * Each point's label beside it on screen (to the right, its lines one under another), left out where it would cover
 * another: [{ x, y, lines, color? }], y the middle of the first line.
 */
export function pointLabels(points, cam, taken = [], { max = 2000 } = {}) {
  const out = [];
  for (const p of points || []) {
    const lines = p.lines || [];
    if (!lines.length || out.length >= max) continue;
    const sx = cam.sx(p.x), sy = cam.sy(p.y);
    if (sx < -40 || sy < -20 || sx > cam.w + 4 || sy > cam.h + 20) continue;
    const w = Math.max(...lines.map((l) => l.length)) * LABEL_CHAR_PX + 4, h = lines.length * 13;
    const box = [sx + 6, sy - 15, w, h];
    if (!free(box, taken)) continue;
    taken.push(box);
    out.push({ x: sx + 8, y: sy - 8, lines, ...(p.color ? { color: p.color } : {}) });
  }
  return out;
}

/** The triangles round point v: the offsets t (t, t + 1, t + 2 are its corners) of every triangle that has v. */
export function starOf(mesh, v) {
  const out = [];
  const T = mesh.tris;
  for (let t = 0; t + 2 < T.length; t += 3) if (T[t] === v || T[t + 1] === v || T[t + 2] === v) out.push(t);
  return Int32Array.from(out);
}

const MAX_PREVIEW_LEVELS = 400;   // levels worked out in one triangle of the preview, at most

/**
 * The drawing of the triangles round point v with v moved to at (its other points stay): { edges, minor, major } as
 * world segments (x0, y0, x1, y1 each), and clip, the same triangles where they were (x0, y0, x1, y1, x2, y2 each), which
 * the kept drawing of the surface leaves out. Contour pieces follow the surface's rule (a level counts as above where
 * the ground is at it or higher), so they meet the kept contours exactly on the star's outer edges.
 */
export function starPreview(mesh, star, v, at, every, majorEvery) {
  const P = mesh.pts, T = mesh.tris;
  const pt = (i) => (i === v ? at : P[i]);
  const edges = [], minor = [], major = [], clip = [];
  const seen = new Set();
  const isMajor = (L) => !!majorEvery && Math.abs(L / majorEvery - Math.round(L / majorEvery)) < 1e-9;
  for (const t of star) {
    const ids = [T[t], T[t + 1], T[t + 2]];
    for (const i of ids) { const p = P[i]; clip.push(p.x, p.y); }
    for (let e = 0; e < 3; e++) {
      const a = ids[e], b = ids[(e + 1) % 3];
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const p = pt(a), q = pt(b);
      edges.push(p.x, p.y, q.x, q.y);
    }
    if (!every || !(every > 0)) continue;
    const c = ids.map(pt);
    if (!c.every((p) => p && fin(p.z))) continue;
    const lo = Math.min(c[0].z, c[1].z, c[2].z), hi = Math.max(c[0].z, c[1].z, c[2].z);
    let step = every;
    if ((hi - lo) / step > MAX_PREVIEW_LEVELS) step = every * Math.ceil((hi - lo) / every / MAX_PREVIEW_LEVELS);
    for (let k = Math.floor(lo / step); ; k++) {
      const L = r9(k * step);
      if (!(L > lo)) continue;
      if (L > hi) break;
      const cross = [];
      for (let e = 0; e < 3; e++) {
        const p = c[e], q = c[(e + 1) % 3];
        if ((p.z < L) !== (q.z < L)) { const s = (L - p.z) / (q.z - p.z); cross.push(p.x + s * (q.x - p.x), p.y + s * (q.y - p.y)); }
      }
      if (cross.length === 4) (isMajor(L) ? major : minor).push(...cross);
    }
  }
  return { edges: Float64Array.from(edges), minor: Float64Array.from(minor), major: Float64Array.from(major), clip: Float64Array.from(clip) };
}

/**
 * The grips that have room on screen: in order (the ones named in first come first), a grip shows when no grip shown
 * before it is closer than room px. Grips off the screen neither show nor count. Returns { shown, hidden } where
 * shown are the grips with their screen place (sx, sy) and hidden counts the on-screen grips left out.
 */
export function thinGrips(grips, cam, room, first = null) {
  const shown = [];
  let hidden = 0;
  const cells = new Map();
  const r2 = room * room;
  const order = first && first.size ? [...grips.filter((g) => first.has(g.key)), ...grips.filter((g) => !first.has(g.key))] : grips;
  for (const g of order) {
    const sx = cam.sx(g.x), sy = cam.sy(g.y);
    if (!(sx >= -10 && sy >= -10 && sx <= cam.w + 10 && sy <= cam.h + 10)) continue;
    const cx = Math.floor(sx / room), cy = Math.floor(sy / room);
    let near = false;
    for (let i = -1; i <= 1 && !near; i++) {
      for (let j = -1; j <= 1 && !near; j++) {
        const list = cells.get((cx + i) * 100003 + (cy + j));
        if (list) for (let k = 0; k < list.length; k += 2) { const dx = list[k] - sx, dy = list[k + 1] - sy; if (dx * dx + dy * dy < r2) { near = true; break; } }
      }
    }
    if (near && !(first && first.has(g.key))) { hidden++; continue; }
    const key = cx * 100003 + cy;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(sx, sy);
    shown.push({ ...g, sx, sy });
  }
  return { shown, hidden };
}
