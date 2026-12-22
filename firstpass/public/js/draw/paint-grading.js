// Paints the finished surface in the plan view (engine/roundabout/grade-marks.js): its contours over the ground's, the
// line where the side slopes meet the ground, the ticks of the slopes (red in a cut, green in a fill), and, over
// everything else, spot elevations with their cross and the grade arrows. Each is on a layer of its own
// (engine/layers.js). scene.grading: { D: result.grading, stale }; stale while she drags or until the new surface is
// worked out, and then it is drawn faint, as it no longer fits the roundabout on it.
import { LAYERS } from './colors.js';
import { haloText } from './prims.js';
import { contourLabels } from './object-paint.js';
import { gradeMarks } from '../engine/roundabout/grade-marks.js';

const FONT = '11px "Segoe UI", system-ui, sans-serif';
const FAINT = 0.35;
const LEAST_ARROW = 14, HEAD = 6;     // px
const DENSE = 2.2;                     // px between two contours, on average, below which only the major ones are drawn

const trace = (ctx, cam, pts, closed) => { pts.forEach((p, i) => { const x = cam.sx(p.x), y = cam.sy(p.y); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); if (closed) ctx.closePath(); };
function stroke(ctx, st) { ctx.strokeStyle = st.color; ctx.lineWidth = st.width || 1; ctx.setLineDash(st.dash || []); ctx.stroke(); }
const alphaOf = (scene) => (scene.dim ? 0.32 : 1) * (scene.grading.stale ? FAINT : 1);

/** Under the roundabout: contours, slopes and the line they end on; the triangles and the lines in 3D when she asks. */
export function paintGrading(ctx, cam, scene) {
  const G = scene.grading, m = G && gradeMarks(G.D);
  if (!m) return;
  const V = scene.layers, on = V.partOn, part = (id) => V.part(id, LAYERS[id]);
  ctx.save();
  ctx.globalAlpha = alphaOf(scene);
  ctx.lineJoin = 'round';
  if (on('fgFace')) {
    const { pts, tris } = G.D.mesh;
    ctx.beginPath();
    for (let t = 0; t < tris.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = tris[t + k], b = tris[t + (k + 1) % 3];
      if (a < b) { ctx.moveTo(cam.sx(pts[a].x), cam.sy(pts[a].y)); ctx.lineTo(cam.sx(pts[b].x), cam.sy(pts[b].y)); }
    }
    stroke(ctx, part('fgFace'));
  }
  for (const [id, list] of [['cutSlope', m.cut], ['fillSlope', m.fill]]) {
    if (!on(id) || !list.length) continue;
    ctx.beginPath();
    for (const t of list) { ctx.moveTo(cam.sx(t.a.x), cam.sy(t.a.y)); ctx.lineTo(cam.sx(t.b.x), cam.sy(t.b.y)); }
    stroke(ctx, part(id));
  }
  if (on('fgContour')) {
    const st = part('fgContour'), minor = m.every * cam.k * 40 > DENSE * 10;   // at 2.5 percent a foot of rise is 40 ft apart
    if (minor) { ctx.beginPath(); for (const c of m.contours) if (!c.major) trace(ctx, cam, c.pts, c.closed); ctx.globalAlpha *= 0.75; stroke(ctx, st); ctx.globalAlpha = alphaOf(scene); }
    ctx.beginPath();
    for (const c of m.contours) if (c.major) trace(ctx, cam, c.pts, c.closed);
    stroke(ctx, { ...st, width: (st.width || 1) * 1.9 });
  }
  if (on('daylight')) { ctx.beginPath(); for (const l of m.daylight) trace(ctx, cam, l.pts, l.closed); stroke(ctx, part('daylight')); }
  if (on('fgLine')) { ctx.beginPath(); for (const l of G.D.lines) if (l.what !== 'catch') trace(ctx, cam, l.pts, l.closed); stroke(ctx, part('fgLine')); }
  ctx.restore();
}

/** Over the roundabout: the grade arrows, the spot elevations and the elevations of the contours, clear of what is in taken. */
export function paintGradingLabels(ctx, cam, scene, taken) {
  const G = scene.grading, m = G && gradeMarks(G.D);
  if (!m) return;
  const V = scene.layers, box = (x, y, w, h = 14) => [x, y - h / 2, w, h];
  const free = (b) => b[0] >= 0 && b[0] + b[2] <= cam.w && b[1] >= 0 && b[1] + b[3] <= cam.h && taken.every((t) => !(t[0] < b[0] + b[2] && b[0] < t[0] + t[2] && t[1] < b[1] + b[3] && b[1] < t[1] + t[3]));
  ctx.save();
  ctx.globalAlpha = alphaOf(scene);
  ctx.font = FONT;
  ctx.textBaseline = 'middle';
  if (V.partOn('fgText')) {
    const st = V.part('fgText', LAYERS.fgText);
    ctx.setLineDash([]);
    for (const a of m.arrows) {
      const x0 = cam.sx(a.a.x), y0 = cam.sy(a.a.y), x1 = cam.sx(a.b.x), y1 = cam.sy(a.b.y), long = Math.hypot(x1 - x0, y1 - y0);
      if (long < LEAST_ARROW) continue;
      const ux = (x1 - x0) / long, uy = (y1 - y0) / long;
      ctx.beginPath();
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
      ctx.moveTo(x1 - HEAD * ux - 0.45 * HEAD * uy, y1 - HEAD * uy + 0.45 * HEAD * ux); ctx.lineTo(x1, y1); ctx.lineTo(x1 - HEAD * ux + 0.45 * HEAD * uy, y1 - HEAD * uy - 0.45 * HEAD * ux);
      stroke(ctx, { ...st, width: 1.3 });
      const w = ctx.measureText(a.text).width, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const at = [[cx - uy * 10 - w / 2, cy + ux * 10], [cx + uy * 10 - w / 2, cy - ux * 10]].find(([x, y]) => free(box(x, y, w)));
      if (!at) continue;
      taken.push(box(at[0], at[1], w));
      haloText(ctx, a.text, at[0], at[1], st.color, LAYERS.fgText.halo);
    }
    for (const s of m.spots) {
      const x = cam.sx(s.x), y = cam.sy(s.y), w = ctx.measureText(s.text).width;
      const at = [[x + 7, y - 7], [x - 7 - w, y - 7], [x + 7, y + 8], [x - 7 - w, y + 8]].find(([p, q]) => free(box(p, q, w)));
      if (!at) continue;
      taken.push(box(at[0], at[1], w));
      ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x - 4, y + 4); ctx.lineTo(x + 4, y - 4);
      stroke(ctx, { ...st, width: 1.3 });
      haloText(ctx, s.text, at[0], at[1], st.color, LAYERS.fgText.halo);
    }
  }
  if (V.partOn('fgContour')) {
    const color = V.part('fgContour', LAYERS.fgContour).color;
    ctx.textAlign = 'center';
    for (const l of contourLabels(m.contours.filter((c) => c.major), cam, taken, { spacing: 420 })) {
      ctx.save(); ctx.translate(l.x, l.y); ctx.rotate(l.angle);
      haloText(ctx, l.text, 0, 0, color, LAYERS.fgText.halo);
      ctx.restore();
    }
  }
  ctx.restore();
}
