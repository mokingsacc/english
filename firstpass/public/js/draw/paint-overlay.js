// Paints what sits over the model and changes with every mouse move: the grid, selection and rollover highlights, grips
// (cool, hover, hot; a line at the foot when some had no room), the selection window or lasso (blue, solid, left to
// right) or crossing one (green, dashed, right to left), a fence drawn across lines to cut (dashed), the rubber band line
// of a point prompt and the tracking line of Ortho and Polar, the object being dragged and what a command is drawing or moving (paint-objects.js), the object snap's
// marker with its name, the crosshair with its pick box, the UCS icon, and a problem sentence by the cursor while the
// shape cannot be built. A new mark: one function here, called from paintOverlay.

import { LAYERS, GRIP, CURSOR, WINDOW, CROSSING, SNAP, TRUCKS } from './colors.js';
import { tracePrim, strokePrim } from './prims.js';
import { paintObjectMarks, paintObjectDrag, paintSketch } from './paint-objects.js';
import { paintTruck } from './paint-trucks.js';

const FONT = '11px "Segoe UI", system-ui, sans-serif';

export function paintGrid(ctx, cam, scene) {
  if (!scene.toggles || !scene.toggles.grid) return;
  // The spacing: a round number of feet that keeps lines at least 14 px apart; every fifth line is darker.
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
  let s = steps.find((v) => v * cam.k >= 14) || 10000;
  const v = cam.visible();
  ctx.save();
  ctx.lineWidth = 1;
  for (const major of [false, true]) {
    const step = major ? s * 5 : s;
    ctx.beginPath();
    for (let x = Math.ceil(v.x0 / step) * step; x <= v.x1; x += step) { const sx = Math.round(cam.sx(x)) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, cam.h); }
    for (let y = Math.ceil(v.y0 / step) * step; y <= v.y1; y += step) { const sy = Math.round(cam.sy(y)) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(cam.w, sy); }
    ctx.strokeStyle = major ? LAYERS.grid.major : LAYERS.grid.color;
    ctx.stroke();
  }
  ctx.restore();
}

export function paintOverlay(ctx, cam, scene) {
  if (scene.driving) { ctx.save(); paintTruck(ctx, cam, scene.driving.shape, scene.driving.d, TRUCKS[scene.driving.turn.vehicle] || LAYERS.truck.color, scene.driving.turn.vehicle); ctx.restore(); }
  paintObjectDrag(ctx, cam, scene);
  paintPicked(ctx, cam, scene);
  paintObjectMarks(ctx, cam, scene);
  paintSketch(ctx, cam, scene);
  paintGrips(ctx, cam, scene);
  paintGripsHidden(ctx, cam, scene);
  paintMark(ctx, cam, scene.mark);
  paintRoad(ctx, cam, scene.road);
  paintBand(ctx, cam, scene);
  paintTrack(ctx, cam, scene);
  paintUcs(ctx, cam);
  paintCursor(ctx, cam, scene);
}

function paintPicked(ctx, cam, scene) {
  const ix = scene.index;
  if (!ix) return;
  const sel = new Set(scene.selection || []);
  const hov = scene.hover && !sel.has(scene.hover) ? scene.hover : null;
  if (!sel.size && !hov) return;
  ctx.save();
  ctx.lineJoin = 'round';
  // A glow under the lines, which keep their own colors.
  for (const [keys, st] of [[hov ? new Set([hov]) : null, LAYERS.hover], [sel, LAYERS.selection]]) {
    if (!keys || !keys.size) continue;
    const on = ix.items.filter((it) => keys.has(it.key) && it.layer !== 'edge' && it.layer !== 'centerline' && scene.layers.partOn(it.layer));
    ctx.beginPath();
    for (const it of on) tracePrim(ctx, cam, it.prim, true);
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.width;
    ctx.globalAlpha = st.alpha;
    ctx.setLineDash([]);
    ctx.stroke();
    ctx.globalAlpha = 1;
    for (const it of on) strokePrim(ctx, cam, it.prim, scene.layers.part(it.layer, LAYERS[it.layer]));
  }
  ctx.restore();
}

function paintGrips(ctx, cam, scene) {
  if (!scene.grips || !scene.grips.length) return;
  const h = GRIP.size / 2;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  // The cool grips in one fill and one outline (a selected surface can show a few thousand); hover and hot on top.
  const cool = new Path2D(), edge = new Path2D(), warm = [];
  for (const g of scene.grips) {
    const x = Math.round(cam.sx(g.x)), y = Math.round(cam.sy(g.y));
    if (x < -h || y < -h || x > cam.w + h || y > cam.h + h) continue;
    if (g.key === scene.hotGrip || g.key === scene.hoverGrip) { warm.push([x, y, g.key === scene.hotGrip ? GRIP.hot : GRIP.hover]); continue; }
    cool.rect(x - h, y - h, GRIP.size, GRIP.size);
    edge.rect(x - h - 0.5, y - h - 0.5, GRIP.size + 1, GRIP.size + 1);
  }
  ctx.fillStyle = GRIP.cool;
  ctx.fill(cool);
  ctx.strokeStyle = GRIP.edge;
  ctx.stroke(edge);
  for (const [x, y, fill] of warm) {
    ctx.fillStyle = fill;
    ctx.fillRect(x - h, y - h, GRIP.size, GRIP.size);
    ctx.strokeRect(x - h - 0.5, y - h - 0.5, GRIP.size + 1, GRIP.size + 1);
  }
  ctx.restore();
}

/** The cross on the vertex Properties is on. */
function paintMark(ctx, cam, m) {
  if (!m) return;
  const x = Math.round(cam.sx(m.x)) + 0.5, y = Math.round(cam.sy(m.y)) + 0.5, s = 8;
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = CURSOR.color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x - s, y - s); ctx.lineTo(x + s, y + s); ctx.moveTo(x + s, y - s); ctx.lineTo(x - s, y + s);
  ctx.stroke();
  ctx.restore();
}

/** A bar across the road where the Profile window is, and an arrow the way its stations run. */
function paintRoad(ctx, cam, m) {
  if (!m) return;
  const x = cam.sx(m.x), y = cam.sy(m.y), c = Math.cos(m.dir), s = -Math.sin(m.dir), half = 15;
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = SNAP.color;
  ctx.fillStyle = SNAP.color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - s * half, y + c * half); ctx.lineTo(x + s * half, y - c * half);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + c * 13, y + s * 13); ctx.lineTo(x + c * 4 - s * 5, y + s * 4 + c * 5); ctx.lineTo(x + c * 4 + s * 5, y + s * 4 - c * 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** When grips of the selection were left out for want of room: one line at the foot of the drawing saying so. */
function paintGripsHidden(ctx, cam, scene) {
  const n = scene.gripsHidden || 0;
  if (!n) return;
  const text = `${n.toLocaleString('en-US')} more ${n === 1 ? 'grip is' : 'grips are'} hidden here. Zoom in to see ${n === 1 ? 'it' : 'them'}.`;
  ctx.save();
  ctx.font = FONT;
  const w = ctx.measureText(text).width + 14;
  const x = Math.round((cam.w - w) / 2), y = cam.h - 30;
  ctx.fillStyle = 'rgba(22,27,34,0.85)';
  ctx.fillRect(x, y, w, 20);
  ctx.fillStyle = '#c9d3dd';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 7, y + 10);
  ctx.restore();
}

function paintBand(ctx, cam, scene) {
  const b = scene.band;
  if (b && b.kind === 'window') {
    const st = b.crossing ? CROSSING : WINDOW;
    const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1), w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
    ctx.save();
    ctx.fillStyle = st.fill;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = st.stroke;
    ctx.lineWidth = 1;
    ctx.setLineDash(b.crossing ? [5, 4] : []);
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    ctx.restore();
  } else if (b && b.kind === 'lasso') {
    const st = b.crossing ? CROSSING : WINDOW;
    ctx.save();
    ctx.beginPath();
    b.pts.forEach((p, i) => { if (i) ctx.lineTo(cam.sx(p.x), cam.sy(p.y)); else ctx.moveTo(cam.sx(p.x), cam.sy(p.y)); });
    ctx.closePath();
    ctx.fillStyle = st.fill;
    ctx.fill('evenodd');
    ctx.strokeStyle = st.stroke;
    ctx.lineWidth = 1;
    ctx.setLineDash(b.crossing ? [5, 4] : []);
    ctx.stroke();
    ctx.restore();
  } else if (b && b.kind === 'fence') {
    ctx.save();
    ctx.strokeStyle = LAYERS.sketch.color;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    b.pts.forEach((p, i) => { if (i) ctx.lineTo(cam.sx(p.x), cam.sy(p.y)); else ctx.moveTo(cam.sx(p.x), cam.sy(p.y)); });
    ctx.stroke();
    ctx.restore();
  } else if (b && b.kind === 'line') {
    ctx.save();
    ctx.strokeStyle = LAYERS.sketch.color;
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
    if (b.label) {
      ctx.font = FONT; ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(22,27,34,0.85)';
      const tw = ctx.measureText(b.label).width;
      const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
      ctx.fillRect(mx + 6, my - 18, tw + 8, 16);
      ctx.fillStyle = '#e6ebf0'; ctx.fillText(b.label, mx + 10, my - 6);
    }
    ctx.restore();
  }
}

/** The dotted line of Ortho or Polar tracking, through the base point and past the cursor. */
function paintTrack(ctx, cam, scene) {
  const c = scene.cursor;
  if (!c || !c.visible || !c.track || c.track.ortho) return;
  const a = (c.track.angle * Math.PI) / 180, R = cam.w + cam.h;
  const x = cam.sx(c.x), y = cam.sy(c.y), back = Math.min(R, c.track.d * cam.k);
  ctx.save();
  ctx.strokeStyle = SNAP.track;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 4]);
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(a) * back, y + Math.sin(a) * back);
  ctx.lineTo(x + Math.cos(a) * R, y - Math.sin(a) * R);
  ctx.stroke();
  ctx.setLineDash([]);
  tip(ctx, cam, `Polar: ${c.track.d.toFixed(4)} < ${c.track.angle}\u00b0`, x + 18, y + 8);
  ctx.restore();
}

/** Each object snap's marker, drawn round (x, y); s is half its size. */
const MARKS = {
  end(c, x, y, s) { c.rect(x - s, y - s, 2 * s, 2 * s); },
  mid(c, x, y, s) { c.moveTo(x - s - 1, y + s); c.lineTo(x, y - s - 1); c.lineTo(x + s + 1, y + s); c.closePath(); },
  center(c, x, y, s) { c.arc(x, y, s, 0, 2 * Math.PI); },
  node(c, x, y, s) { const d = s * 0.7; c.arc(x, y, s, 0, 2 * Math.PI); c.moveTo(x - d, y - d); c.lineTo(x + d, y + d); c.moveTo(x + d, y - d); c.lineTo(x - d, y + d); },
  quadrant(c, x, y, s) { c.moveTo(x, y - s - 1); c.lineTo(x + s + 1, y); c.lineTo(x, y + s + 1); c.lineTo(x - s - 1, y); c.closePath(); },
  intersection(c, x, y, s) { c.moveTo(x - s, y - s); c.lineTo(x + s, y + s); c.moveTo(x + s, y - s); c.lineTo(x - s, y + s); },
  insert(c, x, y, s) { c.moveTo(x - s, y - s); c.lineTo(x + 1, y - s); c.lineTo(x + 1, y - 1); c.lineTo(x + s, y - 1); c.lineTo(x + s, y + s); c.lineTo(x - 1, y + s); c.lineTo(x - 1, y + 1); c.lineTo(x - s, y + 1); c.closePath(); },
  perpendicular(c, x, y, s) { c.moveTo(x - s, y - s); c.lineTo(x - s, y + s); c.lineTo(x + s, y + s); c.moveTo(x - s, y); c.lineTo(x, y); c.lineTo(x, y + s); },
  tangent(c, x, y, s) { c.arc(x, y + 1, s - 1, 0, 2 * Math.PI); c.moveTo(x - s, y - s); c.lineTo(x + s, y - s); },
  nearest(c, x, y, s) { c.moveTo(x - s, y - s); c.lineTo(x + s, y - s); c.lineTo(x - s, y + s); c.lineTo(x + s, y + s); c.closePath(); },
};

/** A small tooltip in the drawing, kept inside it. */
function tip(ctx, cam, text, x, y) {
  ctx.font = FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const w = Math.ceil(ctx.measureText(text).width) + 12, h = 19;
  const X = Math.round(Math.min(x, cam.w - w - 4)), Y = Math.round(Math.min(y, cam.h - h - 4));
  ctx.fillStyle = SNAP.tip;
  ctx.fillRect(X, Y, w, h);
  ctx.strokeStyle = SNAP.tipEdge;
  ctx.lineWidth = 1;
  ctx.strokeRect(X + 0.5, Y + 0.5, w - 1, h - 1);
  ctx.fillStyle = SNAP.tipText;
  ctx.fillText(text, X + 6, Y + h / 2 + 0.5);
}

function paintCursor(ctx, cam, scene) {
  const c = scene.cursor;
  if (!c || !c.visible) return;
  ctx.save();
  ctx.setLineDash([]);
  if (c.snap && c.mode !== 'hand') {
    const x = cam.sx(c.snap.x), y = cam.sy(c.snap.y);
    ctx.strokeStyle = SNAP.color; ctx.lineWidth = 2;
    ctx.beginPath();
    (MARKS[c.snap.kind] || MARKS.end)(ctx, x, y, 6);
    ctx.stroke();
    if (c.name) tip(ctx, cam, c.name, x + 16, y + 12);
  }
  if (c.mode !== 'hand') {
    // With the box alone (objects are asked for) there is no cross; a point prompt has the cross with no box. While a
    // point is held by a snap or a tracking line, the cross sits there, as in the CAD original.
    const at = c.snap || c.track ? { x: cam.sx(c.x), y: cam.sy(c.y) } : { x: c.sx, y: c.sy };
    const x = Math.round(at.x) + 0.5, y = Math.round(at.y) + 0.5, a = CURSOR.arm, box = c.mode !== 'point', p = box ? CURSOR.pick / 2 : 0;
    ctx.strokeStyle = CURSOR.color;
    ctx.lineWidth = 1;
    if (c.mode !== 'pick') {
      ctx.beginPath();
      ctx.moveTo(x - a, y); ctx.lineTo(x - p, y); ctx.moveTo(x + p, y); ctx.lineTo(x + a, y);
      ctx.moveTo(x, y - a); ctx.lineTo(x, y - p); ctx.moveTo(x, y + p); ctx.lineTo(x, y + a);
      ctx.stroke();
    }
    if (box) ctx.strokeRect(x - p, y - p, 2 * p, 2 * p);
  }
  if (scene.problem) paintProblem(ctx, c.sx + 22, c.sy, scene.problem, cam);
  ctx.restore();
}

function paintProblem(ctx, x, y, text, cam) {
  ctx.font = FONT;
  const lines = wrap(ctx, text, 300);
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14, h = lines.length * 15 + 10;
  // Above and to the right of the cursor: the dynamic input box sits below and to the right.
  if (x + w > cam.w - 4) x = Math.max(4, x - w - 44);
  y = y - h - 18;
  if (y < 4) y = Math.min(cam.h - h - 4, y + h + 18 + 96);
  ctx.fillStyle = 'rgba(40,16,16,0.94)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = LAYERS.fail.color; ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = '#ffd9d6';
  ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, x + 7, y + 6 + i * 15));
}

function wrap(ctx, text, max) {
  const out = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    const t = line ? `${line} ${word}` : word;
    if (ctx.measureText(t).width > max && line) { out.push(line); line = word; } else line = t;
  }
  if (line) out.push(line);
  return out.slice(0, 6);
}

/** The UCS icon at the bottom left: X to the east, Y to the north, a square at the corner. Plain lines, as in the CAD original. */
function paintUcs(ctx, cam) {
  const x = 26.5, y = cam.h - 26.5, L = 44;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = ctx.fillStyle = CURSOR.color;
  ctx.beginPath();
  ctx.moveTo(x, y - L); ctx.lineTo(x, y); ctx.lineTo(x + L, y);
  ctx.rect(x - 5, y - 5, 10, 10);
  ctx.stroke();
  ctx.font = '12px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('X', x + L + 9, y);
  ctx.fillText('Y', x, y - L - 9);
  ctx.restore();
}
