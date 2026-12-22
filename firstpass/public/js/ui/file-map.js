// The small picture in the Import window: what is in the file (app/import-look.js), the roundabout's circle where it will be,
// and the ground that will be kept round it. The wheel zooms, a drag pans, a double click shows all of it, and a click puts
// the roundabout there when it may be moved.
//   const m = createFileMap({ look, round: { x, y, radius }, spots, onPlace })   spots: places a click near them takes
//   m.el   m.show(set of part names or null for all)   m.place(p, movable)   m.reach(ft or null)   m.legs(arms or null)   m.end()
import { h } from './dom.js';
import { MODEL_BG } from '../draw/colors.js';

const COLORS = { surface: '#7f9c6c', alignment: '#e8573f', points: '#5fb7e5', lines: '#b9c2cc' };
const NEAR_PX = 14, LEG_FT = 240;
const colorOf = (p) => p.color || COLORS[p.part.split(':')[0]] || '#b9c2cc';

export function createFileMap({ look, round, spots = [], onPlace = () => {} }) {
  const canvas = h('canvas', { class: 'fm-canvas', tabindex: '-1', 'aria-label': 'What is in the file' });
  const note = h('p', { class: 'fm-note muted' });
  const el = h('div', { class: 'fm' }, canvas, note);
  const ctx = canvas.getContext('2d', { alpha: false });
  let w = 1, hh = 1, dpr = 1, k = 1, cx = 0, cy = 0, shown = null, at = { x: round.x, y: round.y }, movable = false, reach = null, arms = null, raf = 0, drag = null, fitted = false;

  const sx = (x) => (x - cx) * k + w / 2, sy = (y) => hh / 2 - (y - cy) * k;
  const world = (px, py) => ({ x: cx + (px - w / 2) / k, y: cy - (py - hh / 2) / k });
  const ask = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); };

  function fit() {
    const b = { ...look.core };
    // The roundabout is in the picture too when it is near enough to matter.
    const span = Math.max(b.x1 - b.x0, b.y1 - b.y0, 200), near = Math.hypot(Math.max(b.x0 - at.x, 0, at.x - b.x1), Math.max(b.y0 - at.y, 0, at.y - b.y1)) < 2 * span;
    if (near) { b.x0 = Math.min(b.x0, at.x - round.radius); b.x1 = Math.max(b.x1, at.x + round.radius); b.y0 = Math.min(b.y0, at.y - round.radius); b.y1 = Math.max(b.y1, at.y + round.radius); }
    cx = (b.x0 + b.x1) / 2; cy = (b.y0 + b.y1) / 2;
    k = Math.min((w - 24) / Math.max(b.x1 - b.x0, 20), (hh - 24) / Math.max(b.y1 - b.y0, 20));
  }

  function size() {
    const r = canvas.getBoundingClientRect();
    w = Math.max(1, Math.round(r.width)); hh = Math.max(1, Math.round(r.height)); dpr = Math.min(3, Math.max(1, devicePixelRatio || 1));
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr);
    if (!fitted && w > 10) { fit(); fitted = true; }
    ask();
  }

  function paint() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = MODEL_BG;
    ctx.fillRect(0, 0, w, hh);
    for (const p of look.parts) {
      if (shown && !shown.has(p.part)) continue;
      ctx.strokeStyle = ctx.fillStyle = colorOf(p);
      ctx.lineWidth = p.part.startsWith('alignment') ? 1.6 : 1;
      let n = 0;
      ctx.beginPath();
      for (const l of p.lines) {
        ctx.moveTo(sx(l[0]), sy(l[1]));
        for (let i = 2; i < l.length; i += 2) ctx.lineTo(sx(l[i]), sy(l[i + 1]));
        n += l.length;
        if (n > 4000) { ctx.stroke(); ctx.beginPath(); n = 0; }
      }
      ctx.stroke();
      for (let i = 0; i < p.dots.length; i += 2) ctx.fillRect(sx(p.dots[i]) - 0.75, sy(p.dots[i + 1]) - 0.75, 1.5, 1.5);
    }
    // The roundabout, at its size, never smaller than can be seen; the ground kept is the ring round it.
    const x = sx(at.x), y = sy(at.y), r = Math.max(5, round.radius * k);
    if (reach) { ctx.setLineDash([5, 4]); ctx.strokeStyle = '#8fd18f'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, reach * k, 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]); }
    ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
    if (arms && arms.length) {
      // Each leg from the circle out, where it will lie.
      for (const a of arms) {
        const b = (a.bearing * Math.PI) / 180, ux = Math.sin(b), uy = Math.cos(b), ox = at.x + a.offsetLeft * uy, oy = at.y - a.offsetLeft * ux, far = Math.max(round.radius + LEG_FT, (r + 12) / k);
        ctx.moveTo(sx(ox + ux * (r / k)), sy(oy + uy * (r / k))); ctx.lineTo(sx(ox + ux * far), sy(oy + uy * far));
      }
    } else { ctx.moveTo(x - r - 5, y); ctx.lineTo(x + r + 5, y); ctx.moveTo(x, y - r - 5); ctx.lineTo(x, y + r + 5); }
    ctx.stroke();
  }

  const spot = (e) => { const r = canvas.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; };
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const { px, py } = spot(e), b = world(px, py), f = Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.0022); k = Math.min(50, Math.max(1e-5, k * f)); cx = b.x - (px - w / 2) / k; cy = b.y + (py - hh / 2) / k; ask(); }, { passive: false });
  canvas.addEventListener('pointerdown', (e) => { if (e.button > 1) return; e.preventDefault(); const { px, py } = spot(e); drag = { px, py, x0: px, y0: py, moved: e.button === 1 }; try { canvas.setPointerCapture(e.pointerId); } catch { /* already up */ } });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const { px, py } = spot(e);
    if (Math.hypot(px - drag.x0, py - drag.y0) > 4) drag.moved = true;
    if (drag.moved) { cx -= (px - drag.px) / k; cy += (py - drag.py) / k; ask(); }
    drag.px = px; drag.py = py;
  });
  canvas.addEventListener('pointerup', (e) => { const d = drag; drag = null; if (d && !d.moved && movable) { const { px, py } = spot(e), q = spots.map((s) => ({ s, d: Math.hypot(sx(s.x) - px, sy(s.y) - py) })).sort((a, b) => a.d - b.d)[0]; at = q && q.d < NEAR_PX ? { x: q.s.x, y: q.s.y } : world(px, py); ask(); onPlace({ ...at }); } });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('dblclick', () => { fit(); ask(); });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(size) : null;
  if (ro) ro.observe(canvas); else requestAnimationFrame(size);

  return {
    el,
    show(parts) { shown = parts; ask(); },
    place(p, can) {
      at = { x: p.x, y: p.y }; movable = can;
      canvas.classList.toggle('can', can);
      note.textContent = can ? 'Click the picture where the roundabout goes. The wheel zooms, a drag pans.' : 'The yellow circle is the roundabout. The wheel zooms, a drag pans.';
      ask();
    },
    reach(ft) { reach = ft; ask(); },
    legs(list) { arms = list; ask(); },
    end() { if (ro) ro.disconnect(); if (raf) cancelAnimationFrame(raf); },
  };
}
