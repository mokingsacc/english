// The plan as an SVG picture on white paper at a true scale, for the printed sheet (ui/plot.js). It is drawn from the same
// entities as the DXF (dxf.js dxfEntities), so the sheet shows what the DXF holds: arcs are true arcs, each layer has its
// color (darkened to read on paper, or all black) and its linetype, and a layer that is off is left out. A surface shows
// its contours instead of its triangles. Pure: no DOM.
//   planSvg(result, { width, height, center, scale, objects, layers, trucks, off, mono, labels, contours, attached }) -> '<svg ...>'
//     width, height: inches of paper     scale: feet to an inch     center: the world point in its middle
//     labels: the path labels to print, [{ movement, arc }], or null for all of them
//     attached: the drawings under the design, [{ sheet, index, shown }] (sheet-svg.js), printed in gray
//   planBox(result, objects, trucks) -> { x0, y0, x1, y1 }     what a plot of the extents takes in
import { dxfEntities, extentsOf, bulgeArc } from './dxf.js';
import { layersOf, colorHex, LINETYPE_PATTERN, OBJECT_LAYERS, DESIGN_LAYERS, NO_LEVEL_LAYERS, START_OFF } from '../layers.js';
import { shapeOf } from '../objects.js';
import { sheetSvg } from './sheet-svg.js';

const U = 100;                    // SVG units to an inch: line widths and dashes are given in hundredths of an inch
const LABEL = 0.075;              // inches: the height of a label on paper
const POINT = 0.035;              // inches: half the size of a point's cross
const MM = U / 25.4;
// Line weights in mm, as a plot style table gives them; every other layer 0.25.
const WEIGHT = { curb: 0.5, splitter: 0.35, island: 0.35, apron: 0.3, entrance: 0.35, path: 0.35, edge: 0.18, centerline: 0.18, inscribed: 0.13, landtake: 0.2, sight: 0.13, crossing: 0.18, truck: 0.18, truckBody: 0.25, fgContour: 0.13, daylight: 0.2, cutSlope: 0.1, fillSlope: 0.1, fgText: 0.13, fgLine: 0.1 };
// The parts whose line is broken on screen too (draw/colors.js), in inches of paper drawn and not drawn.
const DASH = { edge: [0.1, 0.04], centerline: [0.2, 0.04, 0.04, 0.04], inscribed: [0.06, 0.05], entrance: [0.05, 0.03], exit: [0.02, 0.04], landtake: [0.14, 0.07], truckBody: [0.08, 0.04], daylight: [0.09, 0.05] };
const TONE = { splitter: '#dfe9df', island: '#dfeaea', apron: '#f4e9dc' };
const ID = new Map([...DESIGN_LAYERS, ...OBJECT_LAYERS, ...NO_LEVEL_LAYERS].map((l) => [l.name, l.id]));

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const f2 = (v) => String(Math.round(v * 100) / 100);

/** A screen color as it reads on white paper: light ones darkened, white and light grays black or gray. */
export function paperColor(hex, mono = false) {
  if (mono) return '#000000';
  const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min < 0.12) return max > 0.9 ? '#000000' : max > 0.45 ? '#555555' : hex;
  // The luminance the eye gives it: above a third, every part is scaled down until it is no more.
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b, k = lum > 0.33 ? 0.33 / lum : 1;
  return `#${[r, g, b].map((v) => Math.round(v * k * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** The world box of a plot of the extents. */
export function planBox(result, objects = [], trucks = null) {
  const e = extentsOf(dxfEntities(result, { objects, trucks, note: false }));
  return { x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1 };
}

export function planSvg(result, { width, height, center, scale, objects = [], layers = [], trucks = null, off = START_OFF, mono = false, labels = null, contours = true, attached = [] } = {}) {
  const k = U / scale, W = width * U, H = height * U;
  const X = (x) => (x - center.x) * k + W / 2, Y = (y) => H / 2 - (y - center.y) * k;
  const P = (p) => `${f2(X(p.x))} ${f2(Y(p.y))}`;
  const gone = new Set(off.map((n) => n.toLowerCase()));
  const face = new Map(layersOf({ layers }).map((l) => [l.name.toLowerCase(), l]));
  const mine = new Set((layers || []).map((l) => l.name.toLowerCase()));
  const surfaces = objects.filter((o) => o.kind === 'surface'), rest = objects.filter((o) => o.kind !== 'surface');
  const ents = dxfEntities(result, { objects: rest, trucks, labelHeight: LABEL * scale, labels, note: false });

  const style = (layer) => {
    const id = ID.get(layer), l = face.get(layer.toLowerCase()) || { color: 7, linetype: 'Continuous' };
    const dash = !mine.has(layer.toLowerCase()) && DASH[id] ? DASH[id] : (LINETYPE_PATTERN[l.linetype] || []).map(Math.abs).map((v) => v * 0.4);
    return { stroke: paperColor(colorHex(l.color), mono), width: (WEIGHT[id] || 0.25) * MM, dash: dash.map((v) => f2(v * U)).join(' ') };
  };
  const arc = (r, sweepDeg, ccw, to) => `A${f2(r * k)} ${f2(r * k)} 0 ${Math.abs(sweepDeg) > 180 ? 1 : 0} ${ccw ? 0 : 1} ${P(to)}`;
  const path = (e) => {
    if (e.kind === 'LINE') return `M${P(e.a)}L${P(e.b)}`;
    if (e.kind === 'CIRCLE') { const a = { x: e.c.x - e.r, y: e.c.y }, b = { x: e.c.x + e.r, y: e.c.y }; return `M${P(a)}${arc(e.r, 180, true, b)}${arc(e.r, 180, true, a)}Z`; }
    if (e.kind === 'ARC') {
      const at = (d) => ({ x: e.c.x + e.r * Math.cos((d * Math.PI) / 180), y: e.c.y + e.r * Math.sin((d * Math.PI) / 180) });
      return `M${P(at(e.start))}${arc(e.r, ((e.end - e.start) % 360 + 360) % 360 || 360, true, at(e.end))}`;
    }
    const v = e.verts, n = v.length;
    let d = `M${P(v[0])}`;
    for (let i = 0; i < (e.closed ? n : n - 1); i++) {
      const p = v[i], q = v[(i + 1) % n];
      if (p.bulge) { const c = bulgeArc(p, q, p.bulge); d += arc(c.r, (4 * Math.atan(Math.abs(p.bulge)) * 180) / Math.PI, c.ccw, q); } else d += `L${P(q)}`;
    }
    return e.closed ? `${d}Z` : d;
  };

  const groups = new Map(), tones = [], texts = [];
  const add = (layer, svg) => { if (groups.has(layer)) groups.get(layer).push(svg); else groups.set(layer, [svg]); };
  const word = (x, y, text, size, color, { rotation = 0, anchor = 'start', bold = false } = {}) => texts.push(`<text x="${f2(X(x))}" y="${f2(Y(y))}" font-size="${f2(size * U * 1.39)}" fill="${color}"${rotation ? ` transform="rotate(${f2(-rotation)} ${f2(X(x))} ${f2(Y(y))})"` : ''}${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}${bold ? ' font-weight="600"' : ''}>${esc(text)}</text>`);
  for (const e of ents) {
    if (gone.has(e.layer.toLowerCase())) continue;
    const s = style(e.layer);
    if (e.kind === 'TEXT') {
      word(e.x, e.y, e.text, e.height / scale, s.stroke, { rotation: e.rotation || 0 });
    } else if (e.kind === 'POINT') { const r = POINT * U, x = X(e.x), y = Y(e.y); add(e.layer, `<path d="M${f2(x - r)} ${f2(y)}h${f2(2 * r)}M${f2(x)} ${f2(y - r)}v${f2(2 * r)}"/>`); }
    else if (e.kind !== '3DFACE') {
      const d = path(e);
      if (TONE[e.from]) tones.push(`<path d="${d}" fill="${mono ? '#ececec' : TONE[e.from]}"/>`);
      add(e.layer, `<path d="${d}"${e.from === 'bar' ? ` fill="${s.stroke}"` : ''}${e.major ? ` stroke-width="${f2(s.width * 2.2)}"` : ''}/>`);
    }
  }
  const ground = [];
  if (contours) for (const o of surfaces) {
    const layer = o.layer || 'FP-SURFACE';
    if (gone.has(layer.toLowerCase())) continue;
    for (const c of shapeOf(o).contours || []) {
      ground.push(`<path d="M${c.pts.map(P).join('L')}${c.closed ? 'Z' : ''}" stroke-width="${f2((c.major ? 0.25 : 0.1) * MM)}"/>`);
      if (c.major && c.pts.length > 3) { const m = c.pts[Math.floor(c.pts.length / 2)]; word(m.x, m.y, `${Math.round(c.z * 100) / 100}`, 0.055, mono ? '#000000' : '#8a5a2a', { anchor: 'middle' }); }
    }
  }
  for (const L of result.geometry.legs || []) {
    const c = result.geometry.center, d = Math.hypot(L.nose.x - c.x, L.nose.y - c.y) || 1, far = d + 0.3 * scale;
    word(c.x + ((L.nose.x - c.x) / d) * far, c.y + ((L.nose.y - c.y) / d) * far, (result.legs.find((q) => q.id === L.id) || {}).name || L.id, 0.1, '#000000', { anchor: 'middle', bold: true });
  }
  const layerGroups = [...groups].map(([layer, list]) => { const s = style(layer); return `<g data-layer="${esc(layer)}" stroke="${s.stroke}" stroke-width="${f2(s.width)}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}>${list.join('')}</g>`; });
  const box = { x0: center.x - W / 2 / k, x1: center.x + W / 2 / k, y0: center.y - H / 2 / k, y1: center.y + H / 2 / k };
  const under = attached.map((a) => sheetSvg(a, { box, X, Y, k }).svg).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f2(width)}in" height="${f2(height)}in" viewBox="0 0 ${f2(W)} ${f2(H)}" role="img" aria-label="Plan at 1 inch to ${scale} feet">`
    + under
    + `<g fill="none" stroke-linejoin="round"><g stroke="${mono ? '#777777' : '#b58658'}">${ground.join('')}</g><g stroke="none">${tones.join('')}</g>${layerGroups.join('')}</g>`
    + `<g font-family="Arial, Helvetica, sans-serif" paint-order="stroke" stroke="#ffffff" stroke-width="3" stroke-linejoin="round">${texts.join('')}</g></svg>`;
}
