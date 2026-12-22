// Paints truck turns: for each one the ground its body sweeps (a tint inside its edges), the tracks of its tires, and the
// truck itself where a tire comes closest to a curb, with its name. Each kind of truck has its own color (colors.js
// TRUCKS), or the layer's when that layer was given one. Drawn over the roundabout and under the labels.

import { LAYERS, TRUCKS } from './colors.js';
import { haloText } from './prims.js';
import { turnShape } from '../engine/index.js';

const FONT = '600 11px "Segoe UI", system-ui, sans-serif';
const REAR = /^(rear|drive)/;

function trace(ctx, cam, pts, start = true) {
  pts.forEach((p, k) => { if (k || !start) ctx.lineTo(cam.sx(p.x), cam.sy(p.y)); else ctx.moveTo(cam.sx(p.x), cam.sy(p.y)); });
}

/** turns: from shownTurns (engine/roundabout/turn-shapes.js); view: the layers' look (layer-view.js). */
export function paintTrucks(ctx, cam, turns, view) {
  // With both layers off the turns are drawn only because their check is the one chosen: then all of each.
  const all = !view.partOn('truck') && !view.partOn('truckBody');
  if (!turns || !turns.length) return;
  ctx.save();
  ctx.lineJoin = 'round';
  for (const t of turns) {
    const s = turnShape(t), own = { color: TRUCKS[t.vehicle] || LAYERS.truck.color };
    const st = view.part('truck', { ...LAYERS.truck, ...own }), swept = view.part('truckBody', { ...LAYERS.truckBody, ...own });
    const { left, right } = s.edges;
    if (left.length > 1 && right.length > 1 && (all || view.partOn('truckBody'))) {
      ctx.beginPath();
      trace(ctx, cam, left);
      trace(ctx, cam, [...right].reverse(), false);
      ctx.closePath();
      ctx.fillStyle = swept.color; ctx.globalAlpha = swept.tint; ctx.fill(); ctx.globalAlpha = 1;
      ctx.beginPath(); trace(ctx, cam, left); trace(ctx, cam, right);
      ctx.strokeStyle = swept.color; ctx.lineWidth = swept.width; ctx.setLineDash([]); ctx.stroke();
    }
    if (!all && !view.partOn('truck')) continue;
    ctx.globalAlpha = 0.75; ctx.lineWidth = st.width;
    for (const [name, pts] of Object.entries(s.tracks)) {
      ctx.beginPath(); trace(ctx, cam, pts);
      ctx.setLineDash(REAR.test(name) ? [5, 3] : []);
      ctx.strokeStyle = st.color; ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.setLineDash([]);
  }
  if (all || view.partOn('truck')) for (const t of turns) paintTruck(ctx, cam, turnShape(t), turnShape(t).tight, TRUCKS[t.vehicle] || LAYERS.truck.color, t.vehicle);
  ctx.restore();
}

/** One truck d feet along its way, as solid outlines, with its name beside it when one is given. */
export function paintTruck(ctx, cam, shape, d, color, name = null) {
  const bodies = shape.bodiesAt(d);
  for (const q of bodies) {
    ctx.beginPath(); trace(ctx, cam, q); ctx.closePath();
    ctx.fillStyle = 'rgba(28,34,42,0.78)'; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.setLineDash([]); ctx.stroke();
  }
  const [cab] = bodies;
  // The cab's front is drawn heavier, so the way it is going can be seen.
  ctx.beginPath(); ctx.moveTo(cam.sx(cab[0].x), cam.sy(cab[0].y)); ctx.lineTo(cam.sx(cab[1].x), cam.sy(cab[1].y));
  ctx.lineWidth = 3.2; ctx.stroke();
  if (!name || 10 * cam.k < 14) return;   // too small on screen for its name to be read against it
  const last = bodies[bodies.length - 1];
  const x = cam.sx((last[0].x + last[2].x) / 2), y = cam.sy((last[0].y + last[2].y) / 2);
  ctx.font = FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  haloText(ctx, name, x, y, color);
  ctx.textAlign = 'left';
}
