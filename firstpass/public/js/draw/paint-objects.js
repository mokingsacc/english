// Paints the objects in the plan view (docs/design.md Phase 2, The page): surfaces as faint triangle edges with their
// border and contour lines, the major contours stronger and labeled with their elevation; lines, arcs and circles in
// their layer's color and linetype; texts at their height and angle; points with their number, elevation and description
// beside them. An object on a layer that is off is not in the scene (app/object-scene.js).
// Each object's lines are built once into canvas paths, in feet from the object's own
// middle (object-paint.js), and drawn through a transform, so a pan or a zoom only strokes them again; they are built
// again only when that object changes (app/shapes.js). The model layer draws every object but the one being dragged;
// the overlay draws that one each frame, a surface from its kept paths with only the triangles round the moved point
// worked out again (object-paint.js starPreview), so a drag frame never triangulates 5,000 points.
//   paintObjectsUnder(ctx, cam, scene)  surfaces, under the roundabout    paintObjectsOver  lines, points, labels
//   paintObjectDrag(ctx, cam, scene)    the object under her hand          paintObjectMarks  selection and rollover
//   paintSketch(ctx, cam, scene)        what a command is drawing (LINE) or moving (MOVE, ROTATE), under the cursor
// A new kind needs nothing here: it is drawn from its shape (paths, points, mesh, contours, texts).
import { LAYERS } from './colors.js';
import { haloText } from './prims.js';
import { LINE_SPACING } from '../engine/kinds/text.js';
import { layerOf } from '../engine/layers.js';
import { meshList, pathList, pointList, contourLabels, pointLabels, usualGap } from './object-paint.js';

const FONT = '11px "Segoe UI", system-ui, sans-serif';
const LABEL_LINE_PX = 13;  // from one line of a point's label to the next
const DENSE_PX = 3;        // triangle edges shorter than this on screen, on average, are not drawn (a gray blur)
const CLIP_GROW_PX = 1.5;  // the kept drawing is left out a little beyond the moved triangles, so no old line shows

const memo = (e, name, make) => (name in e.memo ? e.memo[name] : (e.memo[name] = make(e)));
const meshOf = (e) => memo(e, 'mesh2d', (x) => meshList(x.shape));
const pathsOf = (e) => memo(e, 'paths2d', (x) => pathList(x.shape));
const pointsOf = (e) => memo(e, 'points2d', (x) => pointList(x.shape));

function canPath() { return typeof Path2D === 'function'; }

/** Canvas paths for a surface's lists, made once per shape. */
function meshPaths(e) {
  return memo(e, 'mesh2dPaths', () => {
    const L = meshOf(e);
    if (!L || !canPath()) return null;
    const edges = new Path2D();
    for (let i = 0; i < L.edges.length; i += 4) { edges.moveTo(L.edges[i], L.edges[i + 1]); edges.lineTo(L.edges[i + 2], L.edges[i + 3]); }
    return { edges, border: lines(L.border.map((pts) => ({ pts, closed: true }))), minor: lines(L.minor), major: lines(L.major) };
  });
}
function lines(list) {
  const p = new Path2D();
  for (const { pts, closed } of list) {
    if (pts.length < 4) continue;
    p.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
    if (closed) p.closePath();
  }
  return p;
}
function pathPaths(e) {
  return memo(e, 'paths2dPaths', () => {
    const L = pathsOf(e);
    if (!L || !canPath()) return null;
    return L.paths.map((p) => ({ path: lines([p]), closed: p.closed }));
  });
}

/** Draws in feet from origin: the canvas is turned so one unit is one foot, north up. px(n) is n screen px in feet. */
function inFeet(ctx, cam, dpr, origin, draw) {
  ctx.save();
  ctx.setTransform(dpr * cam.k, 0, 0, -dpr * cam.k, dpr * cam.sx(origin.x), dpr * cam.sy(origin.y));
  draw((n) => n / cam.k);
  ctx.restore();
}

function onScreen(cam, b, pad = 20) {
  if (!b) return false;
  const v = cam.visible(), m = pad / cam.k;
  return !(b.maxX < v.x0 - m || b.minX > v.x1 + m || b.maxY < v.y0 - m || b.minY > v.y1 + m);
}

function strokeFeet(ctx, path, st, px, dash = null) {
  ctx.strokeStyle = st.color;
  ctx.lineWidth = px(st.width || 1);
  ctx.setLineDash(dash ? dash.map(px) : []);
  ctx.stroke(path);
}

/** One surface from its kept paths (the dragged one too, under its clip). */
function paintSurface(ctx, cam, e, scene) {
  const L = meshOf(e), P = meshPaths(e), D = scene.display || {};
  if (!L || !P) return;
  inFeet(ctx, cam, scene.dpr || 1, L.origin, (px) => {
    ctx.lineJoin = 'round';
    if (D.mesh !== false && L.meanEdge * cam.k >= DENSE_PX) strokeFeet(ctx, P.edges, LAYERS.surfEdge, px);
    strokeFeet(ctx, P.border, LAYERS.surfBorder, px);
    if (D.contours !== false) {
      strokeFeet(ctx, P.minor, LAYERS.contour, px);
      strokeFeet(ctx, P.major, LAYERS.contourMajor, px);
    }
  });
}

const styleOf = (scene, obj) => (scene.layers ? scene.layers.style(layerOf(obj)) : { color: LAYERS.objLine.color, dash: null });

/** The lines of one object, from kept paths, in its layer's color and linetype. */
function paintPaths(ctx, cam, e, scene) {
  const L = pathsOf(e), P = pathPaths(e);
  if (!L || !P) return;
  const s = styleOf(scene, e.obj);
  inFeet(ctx, cam, scene.dpr || 1, L.origin, (px) => {
    ctx.lineJoin = 'round';
    for (const { path } of P) strokeFeet(ctx, path, { color: s.color, width: LAYERS.objLine.width }, px, s.dash);
  });
}

const CAP = 0.716;          // a capital letter's height in the drawing's letter, of the size asked for
const SMALL_TEXT_PX = 2.5;  // text lower than this on screen is drawn as a line, as the CAD original does
const TEXT_FONT = 'Arial, "Helvetica Neue", "Liberation Sans", sans-serif';

/** Texts at their height and angle; one too small to read is a line along its foot. */
export function paintTexts(ctx, cam, texts, color) {
  for (const t of texts || []) {
    const px = t.height * cam.k;
    ctx.save();
    ctx.translate(cam.sx(t.x), cam.sy(t.y));
    ctx.rotate((-t.rotation * Math.PI) / 180);
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.setLineDash([]);
    if (px < SMALL_TEXT_PX) {
      ctx.lineWidth = 1;
      ctx.beginPath();
      t.lines.forEach((l, i) => { const y = i * LINE_SPACING * px - px / 2; ctx.moveTo(0, y); ctx.lineTo(l.length * 0.6 * px, y); });
      ctx.stroke();
    } else {
      // One size of letter, scaled to its height, so any zoom draws the same shapes.
      const k = px / CAP / 100;
      ctx.scale(k, k);
      ctx.font = `100px ${TEXT_FONT}`;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      t.lines.forEach((l, i) => ctx.fillText(l, 0, i * LINE_SPACING * 100 * CAP));
    }
    ctx.restore();
  }
}

const MARK_PX = 6;          // half the size of a point's mark with room round it
const LABEL_GAP_PX = 30;    // points usually closer than this on screen are drawn without their labels, until she zooms in
const gaps = new WeakMap();   // the list of what shows -> how far apart its points usually are

/** A point's mark, r px to each side: a small circle with a cross through it (the CAD node), a cross alone when it is tiny. */
function pointMark(ctx, x, y, r) {
  if (r >= 3) { ctx.moveTo(x + r * 0.58, y); ctx.arc(x, y, r * 0.58, 0, 2 * Math.PI); }
  ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
  ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
}
/** How far apart the points that show usually are, in px: a survey of a thousand shots is small marks until she zooms in. */
function gapPx(cam, list) {
  if (!gaps.has(list)) gaps.set(list, usualGap(list.flatMap((e) => (e.shape.points.length ? pointsOf(e) : []))));
  return gaps.get(list) * cam.k;
}

/** Points in their layers' colors: one stroke for each color. */
function paintPoints(ctx, cam, list, r = MARK_PX) {
  const byColor = new Map();
  for (const p of list) {
    const x = cam.sx(p.x), y = cam.sy(p.y);
    if (x < -10 || y < -10 || x > cam.w + 10 || y > cam.h + 10) continue;
    const c = p.color || LAYERS.objPoint.color;
    if (!byColor.has(c)) byColor.set(c, []);
    byColor.get(c).push(x, y);
  }
  ctx.lineWidth = LAYERS.objPoint.width;
  ctx.setLineDash([]);
  for (const [c, xy] of byColor) {
    ctx.beginPath();
    for (let i = 0; i < xy.length; i += 2) pointMark(ctx, xy[i], xy[i + 1], r);
    ctx.strokeStyle = c;
    ctx.stroke();
  }
}
/** A shape's points with the color of the object's layer. */
const colored = (list, color) => list.map((p) => ({ ...p, color }));

function paintContourLabels(ctx, labels) {
  if (!labels.length) return;
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const l of labels) {
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(l.angle);
    haloText(ctx, l.text, 0, 0, LAYERS.contourLabel.color, LAYERS.contourLabel.halo);
    ctx.restore();
  }
  ctx.textAlign = 'left';
}

function paintPointLabels(ctx, labels) {
  if (!labels.length) return;
  ctx.font = FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const l of labels) l.lines.forEach((t, i) => haloText(ctx, t, l.x, l.y + i * LABEL_LINE_PX, l.color || LAYERS.objPoint.color, LAYERS.pointLabel.halo));
}

const listOf = (scene) => (scene.objects && scene.objects.list) || [];

// The elevation labels written at the last paint of the model, for the browser tests and for looking in from the console.
let drawn = { contours: [], points: [] };
export const drawnLabels = () => drawn;

export function paintObjectsUnder(ctx, cam, scene) {
  const O = scene.objects;
  if (!O) return;
  ctx.save();
  for (const e of O.list) {
    if (e.id === O.dragId || !e.shape.mesh || !onScreen(cam, e.bounds)) continue;
    paintSurface(ctx, cam, e, scene);
  }
  ctx.restore();
}

export function paintObjectsOver(ctx, cam, scene) {
  const O = scene.objects;
  if (!O) return;
  ctx.save();
  const pts = [];
  for (const e of O.list) {
    if (e.id === O.dragId || !onScreen(cam, e.bounds)) continue;
    if (!e.shape.mesh) paintPaths(ctx, cam, e, scene);
    if (e.shape.points.length) pts.push(...colored(pointsOf(e), styleOf(scene, e.obj).color));
    if (e.shape.texts && e.shape.texts.length) paintTexts(ctx, cam, e.shape.texts, styleOf(scene, e.obj).color);
  }
  const gap = pts.length ? gapPx(cam, O.list) : 0;
  paintPoints(ctx, cam, pts, Math.max(2, Math.min(MARK_PX, gap * 0.25)));
  const taken = scene.taken || [];   // the roundabout's own labels (paint-model.js)
  const labels = { contours: [], points: [] };
  if ((scene.display || {}).contours !== false) {
    for (const e of O.list) {
      if (e.id === O.dragId || !e.shape.mesh || !onScreen(cam, e.bounds)) continue;
      const L = meshOf(e);
      if (L) labels.contours.push(...contourLabels(L.majors, cam, taken));
    }
  }
  if (gap >= LABEL_GAP_PX && (!scene.layers || scene.layers.on('FP-POINT-TEXT'))) labels.points = pointLabels(pts, cam, taken);
  paintContourLabels(ctx, labels.contours);
  paintPointLabels(ctx, labels.points);
  drawn = labels;
  ctx.restore();
}

/** The object being dragged, drawn each frame over the kept model. */
export function paintObjectDrag(ctx, cam, scene) {
  const O = scene.objects;
  const d = O && O.drag;
  if (!d) return;
  ctx.save();
  ctx.lineJoin = 'round';
  if (d.preview) {
    const e = d.entry, pv = d.preview, D = scene.display || {};
    // The kept surface, leaving out the triangles round the moved point (where they were) and a hair beyond.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, cam.w, cam.h);
    for (let i = 0; i < pv.clip.length; i += 6) {
      const xs = [cam.sx(pv.clip[i]), cam.sx(pv.clip[i + 2]), cam.sx(pv.clip[i + 4])];
      const ys = [cam.sy(pv.clip[i + 1]), cam.sy(pv.clip[i + 3]), cam.sy(pv.clip[i + 5])];
      const mx = (xs[0] + xs[1] + xs[2]) / 3, my = (ys[0] + ys[1] + ys[2]) / 3;
      for (let k = 0; k < 3; k++) {
        const dx = xs[k] - mx, dy = ys[k] - my, n = Math.hypot(dx, dy) || 1;
        const x = xs[k] + (dx / n) * CLIP_GROW_PX, y = ys[k] + (dy / n) * CLIP_GROW_PX;
        if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.closePath();
    }
    ctx.clip('evenodd');
    paintSurface(ctx, cam, e, scene);
    ctx.restore();
    // The moved triangles and their pieces of contour, worked out this frame.
    const segs = (list, st) => {
      if (!list.length) return;
      ctx.beginPath();
      for (let i = 0; i < list.length; i += 4) { ctx.moveTo(cam.sx(list[i]), cam.sy(list[i + 1])); ctx.lineTo(cam.sx(list[i + 2]), cam.sy(list[i + 3])); }
      ctx.strokeStyle = st.color; ctx.lineWidth = st.width || 1; ctx.setLineDash([]); ctx.stroke();
    };
    if (D.mesh !== false) segs(pv.edges, { ...LAYERS.surfEdge, color: LAYERS.surfBorder.color, width: 1 });
    if (D.contours !== false) { segs(pv.minor, LAYERS.contour); segs(pv.major, LAYERS.contourMajor); }
    const L = meshOf(e);
    if (L && D.contours !== false) paintContourLabels(ctx, contourLabels(L.majors, cam, []));
  } else if (d.shape) {
    const s = styleOf(scene, d.obj);
    paintShape(ctx, cam, d.shape, s, LAYERS.objLine.width);
    const pts = colored(pointList(d.shape), s.color);
    paintPoints(ctx, cam, pts);
    paintPointLabels(ctx, pointLabels(pts, cam, []));
  }
  ctx.restore();
}

/** A shape's lines and texts traced afresh (what moves with the cursor, so it is not worth keeping paths for). */
function paintShape(ctx, cam, shape, style, width) {
  for (const p of shape.paths || []) {
    if (!p.pts || p.pts.length < 2) continue;
    ctx.beginPath();
    tracePts(ctx, cam, p.pts, p.closed);
    ctx.strokeStyle = style.color; ctx.lineWidth = width; ctx.setLineDash(style.dash || []); ctx.stroke();
  }
  if (shape.texts && shape.texts.length) paintTexts(ctx, cam, shape.texts, style.color);
}
function tracePts(ctx, cam, pts, closed) {
  pts.forEach((q, i) => { const x = cam.sx(q.x), y = cam.sy(q.y); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  if (closed) ctx.closePath();
}

/** Selected objects with a blue glow under their own color, the one under the cursor with a fainter one. */
export function paintObjectMarks(ctx, cam, scene) {
  const O = scene.objects;
  if (!O || (!O.selected.size && !O.hover)) return;
  ctx.save();
  ctx.lineJoin = 'round';
  for (const [ids, st] of [[O.hover && !O.selected.has(O.hover) ? new Set([O.hover]) : null, LAYERS.hover], [O.selected, LAYERS.selection]]) {
    if (!ids || !ids.size) continue;
    const on = listOf(scene).filter((e) => ids.has(e.id) && onScreen(cam, e.bounds));
    const shapes = on.map((e) => (e.id === O.dragId && O.drag && O.drag.shape ? O.drag.shape : e.shape));
    ctx.beginPath();
    for (const shape of shapes) {
      for (const p of shape.paths || []) if (p.pts && p.pts.length > 1) tracePts(ctx, cam, p.pts, p.closed);
      for (const q of shape.points || []) { const x = cam.sx(q.x), y = cam.sy(q.y); ctx.moveTo(x + 6, y); ctx.arc(x, y, 6, 0, 2 * Math.PI); }
      for (const t of shape.texts || []) tracePts(ctx, cam, t.box, true);
    }
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.width;
    ctx.globalAlpha = st.alpha;
    ctx.setLineDash([]);
    ctx.stroke();
    ctx.globalAlpha = 1;
    on.forEach((e, i) => { if (!shapes[i].mesh) paintShape(ctx, cam, { paths: shapes[i].paths }, styleOf(scene, e.obj), LAYERS.objLine.width + 0.4); });
  }
  ctx.restore();
}

/** What a running command is drawing (LINE's pieces so far) and what it is moving, where the cursor would put it. */
export function paintSketch(ctx, cam, scene) {
  const s = scene.sketch, g = scene.ghost;
  if (!s && !g) return;
  ctx.save();
  ctx.lineJoin = 'round';
  if (g) {
    ctx.globalAlpha = LAYERS.ghost.alpha;
    for (const o of g) {
      const st = styleOf(scene, o.obj);
      paintShape(ctx, cam, o.shape, st, LAYERS.ghost.width);
      if (o.shape.points.length) paintPoints(ctx, cam, colored(pointList(o.shape), st.color));
    }
    ctx.globalAlpha = 1;
  }
  if (s && Array.isArray(s.pts) && s.pts.length > 1) {
    ctx.beginPath();
    tracePts(ctx, cam, s.pts, s.closed);
    ctx.strokeStyle = s.color || LAYERS.sketch.color;
    ctx.lineWidth = LAYERS.sketch.width;
    ctx.setLineDash([]);
    ctx.stroke();
  }
  ctx.restore();
}
