// An attached drawing (import/sheet.js) under the printed plan: existing work printed in gray, as plan sheets show it, so the design
// reads on top of it. Only what lies on the sheet is taken, nothing smaller than a hundredth of an inch, and the longest
// lines first when there is more of it than a page can hold. Pure; svg.js puts it under the ground's contours.
//   sheetSvg({ sheet, index, shown }, { box, X, Y, k }) -> { svg, left }
//     box: the world box on the paper   X, Y: world to SVG units   k: SVG units to a foot   left: how many lines had no room
import { CLOSED, NODE } from '../import/sheet.js';
import { bulgeArc } from '../curves.js';
import { LINE_SPACING } from '../kinds/text.js';

const LEAST = 1, ROOM = 60_000;       // SVG units; vertices of one attached drawing on a sheet
const LINE = '#9a9a9a', WORDS = '#808080';
const f2 = (v) => String(Math.round(v * 100) / 100);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function sheetSvg({ sheet: S, index, shown = () => true }, { box, X, Y, k }) {
  const { v, p } = S, out = [], words = [];
  let ids = [...index.within(box.x0, box.y0, box.x1, box.y1, LEAST / k)].filter((i) => shown(p[i * 5 + 2])), left = 0;
  const size = (i) => { const b = index.box(i); return Math.max(b[2] - b[0], b[3] - b[1]); };
  if (ids.reduce((n, i) => n + p[i * 5 + 1], 0) > ROOM) {
    const order = ids.map((i) => [size(i), i]).sort((a, b) => b[0] - a[0]);
    let n = 0;
    ids = order.filter(([, i]) => (n += p[i * 5 + 1]) <= ROOM).map(([, i]) => i);
    left = order.length - ids.length;
  }
  for (const i of ids) {
    const from = p[i * 5], n = p[i * 5 + 1], closed = (p[i * 5 + 3] & CLOSED) > 0, at = (j) => (from + (j % n)) * 4;
    if (p[i * 5 + 3] & NODE) { out.push(`M${f2(X(v[from * 4]) - 2)} ${f2(Y(v[from * 4 + 1]))}h4m-2 -2v4`); continue; }
    let d = `M${f2(X(v[at(0)]))} ${f2(Y(v[at(0) + 1]))}`, px = X(v[at(0)]), py = Y(v[at(0) + 1]);
    const last = closed ? n : n - 1;
    for (let j = 0; j < last; j++) {
      const a = at(j), q = at(j + 1), x = X(v[q]), y = Y(v[q + 1]), b = v[a + 3];
      const arc = b ? bulgeArc({ x: v[a], y: v[a + 1] }, { x: v[q], y: v[q + 1] }, b) : null;
      if (arc && arc.r * k < 1e5) d += `A${f2(arc.r * k)} ${f2(arc.r * k)} 0 ${Math.abs(b) > 1 ? 1 : 0} ${b > 0 ? 0 : 1} ${f2(x)} ${f2(y)}`;
      else if (j < last - 1 && Math.abs(x - px) + Math.abs(y - py) < 0.5) continue; else d += `L${f2(x)} ${f2(y)}`;
      px = x; py = y;
    }
    out.push(closed ? `${d}Z` : d);
  }
  for (const t of S.texts) {
    const h = t.h * k;
    if (!shown(t.layer) || h < 3 || t.x < box.x0 || t.x > box.x1 || t.y < box.y0 || t.y > box.y1) continue;
    const tall = h * (1 + (t.lines.length - 1) * LINE_SPACING), x = X(t.x), y = Y(t.y), top = y - tall * (1 - t.ay) + h;
    const anchor = t.ax === 0 ? '' : ` text-anchor="${t.ax === 1 ? 'end' : 'middle'}"`;
    t.lines.forEach((l, i) => words.push(`<text x="${f2(x)}" y="${f2(top + i * LINE_SPACING * h)}" font-size="${f2(h * 1.39)}"${t.rot ? ` transform="rotate(${f2(-t.rot)} ${f2(x)} ${f2(y)})"` : ''}${anchor}>${esc(l)}</text>`));
  }
  // Many short paths in one: a page of them is drawn far sooner.
  const paths = [];
  for (let i = 0; i < out.length; i += 400) paths.push(`<path d="${out.slice(i, i + 400).join('')}"/>`);
  return { svg: `<g fill="none" stroke="${LINE}" stroke-width="0.5">${paths.join('')}</g><g fill="${WORDS}" stroke="none" font-family="Arial, Helvetica, sans-serif">${words.join('')}</g>`, left };
}
