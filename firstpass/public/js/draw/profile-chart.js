// The drawing of the Profile window: a road seen from the side, stations along and elevations up, stretched upward as
// the CAD original's profile views are. Numbers here are pure (scales, ticks, what is under the cursor), then the paint.
//   frameOf({ start, end, low, high }, w, h) -> box { s0, s1, z0, z1 }   all of it in view, stretched by a round number
//   scaleOf(box, w, h) -> { x(s), y(z), s(px), z(py), stretch, w, h }
//   zoomBox(box, scale, px, py, factor)   panBox(box, scale, dx, dy) -> box
//   hitProfile(P, scale, px, py) -> { what: 'pvi' | 'bvc' | 'evc' | 'line', i } or null
//   paintProfile(ctx, { P, ground, scale, selected, hover, hot, at })
import { stationText } from '../engine/alignment.js';
import { levelAt } from '../engine/profile.js';
import { LAYERS, GRIP, STATUS_COLOR, MODEL_BG } from './colors.js';

export const PAD = { left: 50, right: 12, top: 20, bottom: 20 };
export const STRETCH = [1, 2, 4, 5, 8, 10, 15, 20, 25, 40, 50, 100, 200];
const INK = '#a7b1bd', FAINT = 'rgba(120,136,154,0.20)', STRONG = 'rgba(120,136,154,0.42)', GROUND = LAYERS.contourMajor.color, LINE = '#ffffff', CURVE = '#ffe14d';
const FONT = '11px "Segoe UI", system-ui, sans-serif';

/** A round spacing (1, 2, 5 times a power of ten) that puts lines at least px apart. */
export function roundStep(perPx, px) {
  const least = perPx * px, p = 10 ** Math.floor(Math.log10(least));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= least - 1e-12);
}

export function scaleOf(box, w, h) {
  const iw = Math.max(10, w - PAD.left - PAD.right), ih = Math.max(10, h - PAD.top - PAD.bottom);
  const kx = iw / (box.s1 - box.s0), ky = ih / (box.z1 - box.z0);
  return {
    w, h, kx, ky, stretch: ky / kx,
    x: (s) => PAD.left + (s - box.s0) * kx, y: (z) => PAD.top + (box.z1 - z) * ky,
    s: (px) => box.s0 + (px - PAD.left) / kx, z: (py) => box.z1 - (py - PAD.top) / ky,
  };
}

export function frameOf({ start, end, low, high }, w, h) {
  const iw = Math.max(10, w - PAD.left - PAD.right), ih = Math.max(10, h - PAD.top - PAD.bottom), long = Math.max(1, end - start), m = long * 0.015;
  const s0 = start - m, s1 = end + m, kx = iw / (s1 - s0), tall = Math.max(0.5, high - low) * 1.25;
  const k = [...STRETCH].reverse().find((f) => tall * kx * f <= ih) || ih / (tall * kx), span = ih / (kx * k), mid = (low + high) / 2;
  return { s0, s1, z0: mid - span / 2, z1: mid + span / 2 };
}

export function zoomBox(box, S, px, py, f) {
  const s = S.s(px), z = S.z(py), w = (box.s1 - box.s0) / f;
  if (w < 20 || w > 5e6) return box;
  return { s0: s - (s - box.s0) / f, s1: s + (box.s1 - s) / f, z0: z - (z - box.z0) / f, z1: z + (box.z1 - z) / f };
}
export const panBox = (box, S, dx, dy) => ({ s0: box.s0 - dx / S.kx, s1: box.s1 - dx / S.kx, z0: box.z0 + dy / S.ky, z1: box.z1 + dy / S.ky });

export function hitProfile(P, S, px, py, reach = 8) {
  if (!P) return null;
  let best = null, d = reach;
  const try_ = (what, i, s, z) => { const q = Math.hypot(S.x(s) - px, S.y(z) - py); if (q < d) { d = q; best = { what, i }; } };
  P.pvis.forEach((p, i) => { if (p.length) { try_('bvc', i, p.bvc, levelAt(P, p.bvc)); try_('evc', i, p.evc, levelAt(P, p.evc)); } });
  P.pvis.forEach((p, i) => try_('pvi', i, p.s, p.z));
  if (best) return best;
  const s = S.s(px), z = levelAt(P, s);
  if (z === null || Math.abs(S.y(z) - py) > reach) return null;
  let i = 0;
  while (i < P.pvis.length - 2 && P.pvis[i + 1].s < s) i++;
  return { what: 'line', i };
}

/** One vertical curve as screen points, close enough together to look round. */
function curveOf(P, p, S) {
  const n = Math.max(4, Math.min(80, Math.ceil((p.length * S.kx) / 5))), out = [];
  for (let k = 0; k <= n; k++) { const s = p.bvc + (p.length * k) / n; out.push([S.x(s), S.y(levelAt(P, s))]); }
  return out;
}
const lineOf = (P, S) => P.pvis.flatMap((p) => (p.length ? curveOf(P, p, S) : [[S.x(p.s), S.y(p.z)]]));
const trace = (ctx, pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };

function paintGrid(ctx, S, box) {
  const ds = roundStep(1 / S.kx, 62), dz = roundStep(1 / S.ky, 24);
  ctx.font = FONT;
  ctx.lineWidth = 1;
  ctx.textBaseline = 'middle';
  for (let z = Math.ceil(box.z0 / dz) * dz; z <= box.z1 + 1e-9; z += dz) {
    const y = Math.round(S.y(z)) + 0.5, major = Math.abs(z / (dz * 5) - Math.round(z / (dz * 5))) < 1e-6;
    if (y < PAD.top - 1 || y > S.h - PAD.bottom + 1) continue;
    ctx.strokeStyle = major ? STRONG : FAINT;
    ctx.beginPath(); ctx.moveTo(PAD.left, y); ctx.lineTo(S.w - PAD.right, y); ctx.stroke();
    ctx.fillStyle = INK; ctx.textAlign = 'right';
    ctx.fillText(z.toFixed(dz < 1 ? (dz < 0.1 ? 2 : 1) : 0), PAD.left - 6, y);
  }
  ctx.textBaseline = 'top';
  for (let s = Math.ceil(box.s0 / ds) * ds; s <= box.s1 + 1e-9; s += ds) {
    const x = Math.round(S.x(s)) + 0.5, major = Math.abs(s / (ds * 5) - Math.round(s / (ds * 5))) < 1e-6;
    ctx.strokeStyle = major ? STRONG : FAINT;
    ctx.beginPath(); ctx.moveTo(x, PAD.top); ctx.lineTo(x, S.h - PAD.bottom); ctx.stroke();
    if (x < PAD.left + 14 || x > S.w - 18) continue;
    ctx.fillStyle = INK; ctx.textAlign = 'center';
    ctx.fillText(stationText(s, ds < 1 ? 1 : 0), x, S.h - PAD.bottom + 5);
  }
}

/** Between the ground and the finished line: green where it is filled, red where it is cut. */
function paintEarth(ctx, P, ground, S) {
  const at = ground.filter((q) => q.z !== null).map((q) => ({ x: S.x(q.s), g: S.y(q.z), f: levelAt(P, q.s) })).filter((q) => q.f !== null).map((q) => ({ ...q, f: S.y(q.f) }));
  for (let i = 1; i < at.length; i++) {
    const a = at[i - 1], b = at[i], da = a.g - a.f, db = b.g - b.f;      // screen y runs down: a positive difference is fill
    const quad = (p, q, fill) => { ctx.fillStyle = fill ? 'rgba(88,184,112,0.26)' : 'rgba(224,104,90,0.26)'; ctx.beginPath(); ctx.moveTo(p.x, p.g); ctx.lineTo(p.x, p.f); ctx.lineTo(q.x, q.f); ctx.lineTo(q.x, q.g); ctx.closePath(); ctx.fill(); };
    if (da * db >= 0) quad(a, b, da + db > 0);
    else { const t = da / (da - db), m = { x: a.x + (b.x - a.x) * t, g: a.g + (b.g - a.g) * t }; m.f = m.g; quad(a, m, da > 0); quad(m, b, db > 0); }
  }
}

/** Words on a dark ground, held inside the chart. */
function tag(ctx, S, x, y, lines, { color = INK, align = 'center', up = true, beside = false } = {}) {
  ctx.font = FONT;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)), H = 13 * lines.length;
  const top = Math.max(2, Math.min(S.h - PAD.bottom - H - 1, up ? y - H : y)), pushed = beside && Math.abs(top - (up ? y - H : y)) > 4;
  // Words with no room above or below their mark go beside it, so they never cover it.
  const want = pushed ? (x + 12 + w < S.w - PAD.right ? x + 12 : x - 12 - w) : align === 'center' ? x - w / 2 : x, left = Math.max(PAD.left + 2, Math.min(S.w - PAD.right - w - 2, want));
  ctx.fillStyle = 'rgba(16,20,26,0.72)';
  ctx.fillRect(left - 3, top - 1, w + 6, H + 2);
  ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, left, top + 13 * i));
  return { left: left - 3, right: left + w + 3 };
}

const f2 = (v) => v.toFixed(2);
export const gradeText = (g) => `${g > 0 ? '+' : ''}${g.toFixed(2)}%`;

export function paintProfile(ctx, { P, ground = [], scale: S, box, selected = null, hover = null, hot = null, at = null, judged = [], editable = true }) {
  ctx.save();
  ctx.fillStyle = MODEL_BG;
  ctx.fillRect(0, 0, S.w, S.h);
  paintGrid(ctx, S, box);
  ctx.save();
  ctx.beginPath(); ctx.rect(PAD.left, 0, S.w - PAD.left - PAD.right + 6, S.h - PAD.bottom); ctx.clip();
  if (P && ground.length) paintEarth(ctx, P, ground, S);
  if (ground.length) {
    ctx.strokeStyle = GROUND; ctx.lineWidth = 1.4; ctx.setLineDash([6, 4]); ctx.lineJoin = 'round';
    let open = false;
    ctx.beginPath();
    for (const q of ground) { if (q.z === null) { open = false; continue; } if (open) ctx.lineTo(S.x(q.s), S.y(q.z)); else ctx.moveTo(S.x(q.s), S.y(q.z)); open = true; }
    ctx.stroke(); ctx.setLineDash([]);
  }
  if (P) {
    // The grades carried on to where they meet, then the line itself, its curves in yellow.
    ctx.strokeStyle = 'rgba(255,255,255,0.32)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    trace(ctx, P.pvis.map((p) => [S.x(p.s), S.y(p.z)])); ctx.stroke(); ctx.setLineDash([]);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.8; ctx.strokeStyle = LINE;
    trace(ctx, lineOf(P, S)); ctx.stroke();
    ctx.strokeStyle = CURVE;
    for (const p of P.pvis) if (p.length) { trace(ctx, curveOf(P, p, S)); ctx.stroke(); }
    // Grades beside the straight pieces that have room for them.
    P.pvis.forEach((p, i) => {
      const q = P.pvis[i + 1];
      if (!q) return;
      const a = S.x(p.evc), b = S.x(q.bvc), x = (Math.max(a, PAD.left) + Math.min(b, S.w - PAD.right)) / 2;
      if (Math.min(b, S.w) - Math.max(a, PAD.left) < 52) return;
      tag(ctx, S, x, S.y(levelAt(P, S.s(x))) + 8, [gradeText(p.out)], { color: '#d5dde6', up: false });
    });
    // What each PVI is: its station, elevation and curve, where they do not run into each other.
    let free = -Infinity;
    P.pvis.forEach((p, i) => {
      const x = S.x(p.s), y = S.y(p.z), near = i === selected || i === hot;
      if (x < PAD.left - 20 || x > S.w + 20 || (x - 46 < free && !near)) return;
      const lines = [stationText(p.s, 2), f2(p.z)];
      if (p.length) lines.push(`L ${p.length.toFixed(0)}  K ${p.k ? p.k.toFixed(1) : '-'}`);
      const crest = p.kind !== 'sag', bad = judged[i] && judged[i].status !== 'pass';
      free = tag(ctx, S, x, y + (crest ? -10 : 10), lines, { color: bad ? STATUS_COLOR[judged[i].status] : near ? '#ffffff' : INK, up: crest, beside: true }).right;
    });
    if (editable) {
      const grip = (s, z, state, shape) => {
        const x = Math.round(S.x(s)), y = Math.round(S.y(z)), r = 5;
        ctx.fillStyle = state === 'hot' ? GRIP.hot : state === 'hover' ? GRIP.hover : GRIP.cool; ctx.strokeStyle = GRIP.edge; ctx.lineWidth = 1;
        ctx.beginPath();
        if (shape === 'tri') { ctx.moveTo(x, y - r - 1); ctx.lineTo(x + r + 1, y + r); ctx.lineTo(x - r - 1, y + r); ctx.closePath(); } else ctx.arc(x, y, 4, 0, 2 * Math.PI);
        ctx.fill(); ctx.stroke();
      };
      const stateOf = (what, i) => (at && at.what === what && at.i === i ? (hot !== null ? 'hot' : 'hover') : i === selected && what === 'pvi' ? 'hot' : 'cool');
      P.pvis.forEach((p, i) => { if (p.length) { grip(p.bvc, levelAt(P, p.bvc), stateOf('bvc', i), 'dot'); grip(p.evc, levelAt(P, p.evc), stateOf('evc', i), 'dot'); } });
      P.pvis.forEach((p, i) => grip(p.s, p.z, stateOf('pvi', i), 'tri'));
    }
  }
  if (hover !== null) {
    const x = Math.round(S.x(hover)) + 0.5;
    ctx.strokeStyle = 'rgba(127,255,127,0.75)'; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(x, PAD.top); ctx.lineTo(x, S.h - PAD.bottom); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();
  ctx.restore();
}
