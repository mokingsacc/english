// Paints an attached drawing (engine/import/sheet.js) under the design: its lines in their own colors, faded as the CAD original
// fades a reference, its texts and points. Only what is in the view is looked at, what is smaller than a pixel is left
// out, and a polyline's points closer than a pixel are drawn as one, so a large drawing costs what can be seen of it.
//   paintSheet(ctx, cam, sheet, index, { shown: (layer index) => bool, alpha?, pen?, dark? })
// ctx is scaled to CSS pixels (the device pixel ratio is already in it), as for every painter here.
import { CLOSED, FILLED, NODE, inkOf } from '../engine/import/sheet.js';
import { bulgeArc } from '../engine/curves.js';
import { LINE_SPACING, LETTER } from '../engine/kinds/text.js';

export const FADE = 0.55;            // how strongly a reference shows
const SMALL = 0.6;                   // px: anything smaller both ways is left out
const TURN = 2500;                   // points in one stroke; longer ones are slow to draw
const TEXT_MIN = 3, TEXT_LINE = 1.4; // px of height: readable, or a line in its place
const FONT = 'Arial, "Helvetica Neue", "Liberation Sans", sans-serif';

export function paintSheet(ctx, cam, S, index, { shown = () => true, alpha = FADE, pen, dark = true } = {}) {
  const see = cam.visible(), k = cam.k, ox = cam.w / 2 - cam.cx * k, oy = cam.h / 2 + cam.cy * k, { v, p } = S;
  const ids = index.within(see.x0, see.y0, see.x1, see.y1, SMALL / k), byColor = new Map(), fills = [];
  for (const i of ids) {
    const at = i * 5;
    if (!shown(p[at + 2])) continue;
    if (p[at + 3] & FILLED) fills.push(i);
    const c = p[at + 4], l = byColor.get(c);
    if (l) l.push(i); else byColor.set(c, [i]);
  }
  ctx.save();
  ctx.lineWidth = 1;
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);

  const trace = (i) => {
    const from = p[i * 5], n = p[i * 5 + 1], closed = (p[i * 5 + 3] & CLOSED) > 0, last = closed ? n : n - 1;
    let o = from * 4, x = v[o] * k + ox, y = oy - v[o + 1] * k, px = x, py = y;
    ctx.moveTo(x, y);
    for (let j = 0; j < last; j++) {
      const a = (from + j) * 4, q = (from + ((j + 1) % n)) * 4, b = v[a + 3];
      x = v[q] * k + ox; y = oy - v[q + 1] * k;
      if (b) {
        const w = Math.abs(x - (v[a] * k + ox)) + Math.abs(y - (oy - v[a + 1] * k)), arc = Math.abs(b) * w > 0.5 ? bulgeArc({ x: v[a], y: v[a + 1] }, { x: v[q], y: v[q + 1] }, b) : null;
        if (arc && arc.r * k < 1e5) { ctx.arc(arc.c.x * k + ox, oy - arc.c.y * k, arc.r * k, -arc.a0, -(arc.a0 + arc.sweep), arc.sweep > 0); px = x; py = y; continue; }
      } else if (j < last - 1 && Math.abs(x - px) + Math.abs(y - py) < 0.75) continue;
      ctx.lineTo(x, y);
      px = x; py = y;
    }
    return last;
  };

  ctx.globalAlpha = alpha * 0.35;
  for (const i of fills) { ctx.fillStyle = inkOf(p[i * 5 + 4], pen, dark); ctx.beginPath(); trace(i); ctx.fill('evenodd'); }
  ctx.globalAlpha = alpha;
  for (const [c, list] of byColor) {
    ctx.strokeStyle = inkOf(c, pen, dark);
    ctx.beginPath();
    let n = 0;
    for (const i of list) {
      if (p[i * 5 + 3] & NODE) { const o = p[i * 5] * 4, x = v[o] * k + ox, y = oy - v[o + 1] * k; ctx.moveTo(x - 2.5, y); ctx.lineTo(x + 2.5, y); ctx.moveTo(x, y - 2.5); ctx.lineTo(x, y + 2.5); n += 4; } else n += trace(i);
      if (n > TURN) { ctx.stroke(); ctx.beginPath(); n = 0; }
    }
    ctx.stroke();
  }
  texts(ctx, cam, S, see, { shown, pen, dark });
  ctx.restore();
}

function texts(ctx, cam, S, see, { shown, pen, dark }) {
  const k = cam.k;
  ctx.textBaseline = 'alphabetic';
  for (const t of S.texts) {
    const px = t.h * k;
    if (px < TEXT_LINE || !shown(t.layer)) continue;
    const wide = Math.max(...t.lines.map((l) => l.length)) * LETTER * t.h * t.w, tall = t.h * (1 + (t.lines.length - 1) * LINE_SPACING), far = Math.hypot(wide, tall);
    if (t.x + far < see.x0 || t.x - far > see.x1 || t.y + far < see.y0 || t.y - far > see.y1) continue;
    ctx.save();
    ctx.translate(cam.sx(t.x), cam.sy(t.y));
    ctx.rotate((-t.rot * Math.PI) / 180);
    ctx.fillStyle = ctx.strokeStyle = inkOf(t.color, pen, dark);
    ctx.textAlign = t.ax === 0 ? 'left' : t.ax === 1 ? 'right' : 'center';
    // The foot of the first line, from where the text is hung (its foot, middle or top).
    const top = -(tall * k) * (1 - t.ay) + px, step = LINE_SPACING * px;
    t.lines.forEach((line, i) => {
      const y = top + i * step;
      if (px < TEXT_MIN) { const w = line.length * LETTER * px * t.w, x = -w * t.ax; ctx.beginPath(); ctx.moveTo(x, y - px / 2); ctx.lineTo(x + w, y - px / 2); ctx.stroke(); return; }
      ctx.save();
      ctx.translate(0, y);
      ctx.scale((px / 71.6) * t.w, px / 71.6);
      ctx.font = `100px ${FONT}`;
      ctx.fillText(line, 0, 0);
      ctx.restore();
    });
    ctx.restore();
  }
}
