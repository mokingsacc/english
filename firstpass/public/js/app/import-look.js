// What the small picture in the Import window shows of a file: every part of it (a surface, an alignment, the points, a drawing's
// layer) as a few thousand dots and the longest of its lines, light enough to hand to the page and to draw at once; the box
// most of it lies in (a title block miles away does not count); and the place a roundabout most likely goes: where two
// alignments cross, else the middle. Pure. The window is ui/import-view.js, the picture ui/file-map.js.
//   lookOf(parts, { roads }) -> { parts: [{ part, color, lines: [Float64Array xy], dots: Float64Array }], core, roads, spot: { x, y, crossing } }
//     parts: [{ part, color?, lines?: [[{ x, y }]], dots?: Float64Array (x, y in turn) }]    roads: [{ name, part, pts }], center lines
//   sheetLook(sheet) -> the same for a drawing (engine/import/sheet.js), one part for each layer, named by its index
//   centerLayer(name) -> whether a layer of that name holds center lines of roads
import { flatten } from '../engine/curves.js';
import { vertsAt, pathCount, inkOf, CLOSED } from '../engine/import/sheet.js';
import { crossings } from '../engine/roundabout/from-roads.js';

const VERTS = 40_000;    // of lines, in all
const DOTS = 3_000;      // of one part
const ROADS = 40;        // center lines kept for a crossing and for the legs, the longest
const CENTER = /(^|[^A-Z])(CNTR|CTR|CENTER|CENTRE|CENTERLINE|CL|ALIGN|ALGN|ALIGNMENT)([^A-Z]|$)/i;   // layers a road's center line is on

/** Whether a layer's name says that center lines of roads are on it. */
export const centerLayer = (name) => CENTER.test(name);

const pack = (pts, closed) => { const n = pts.length + (closed ? 1 : 0), out = new Float64Array(n * 2); for (let i = 0; i < n; i++) { const p = pts[i % pts.length]; out[i * 2] = p.x; out[i * 2 + 1] = p.y; } return out; };
/** Every so many of a list of places, x and y in turn, so at most `most` are left. */
export function everyFew(xy, most = DOTS, stride = 2) {
  const n = xy.length / stride, step = Math.max(1, Math.ceil(n / most)), out = new Float64Array(Math.ceil(n / step) * 2);
  for (let i = 0, k = 0; i < n; i += step, k++) { out[k * 2] = xy[i * stride]; out[k * 2 + 1] = xy[i * stride + 1]; }
  return out;
}

/** The box that holds all but the farthest few of the places, and the middle one: { box, mid }. */
function most(lists) {
  let n = 0;
  for (const l of lists) n += l.length / 2;
  if (!n) return null;
  const step = Math.max(1, Math.floor(n / 20_000)), xs = [], ys = [];
  let k = 0;
  for (const l of lists) for (let i = 0; i < l.length; i += 2) if (k++ % step === 0) { xs.push(l[i]); ys.push(l[i + 1]); }
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
  const at = (a, f) => a[Math.min(a.length - 1, Math.max(0, Math.round(f * (a.length - 1))))];
  const whole = { x0: xs[0], y0: ys[0], x1: xs[xs.length - 1], y1: ys[ys.length - 1] };
  const core = { x0: at(xs, 0.02), y0: at(ys, 0.02), x1: at(xs, 0.98), y1: at(ys, 0.98) };
  const span = (b) => Math.max(b.x1 - b.x0, b.y1 - b.y0);
  const box = span(whole) > 3 * Math.max(span(core), 1) ? core : whole;
  return { box, mid: { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 } };
}

export function lookOf(parts, { roads = [] } = {}) {
  let left = VERTS;
  const out = [];
  for (const { part, color = null, lines = [], dots = null } of parts) {
    const kept = [];
    for (const { pts, closed = false } of lines) {
      if (left <= 0 || pts.length < 2) continue;
      kept.push(pack(pts, closed));
      left -= pts.length;
    }
    out.push({ part, color, lines: kept, dots: dots ? everyFew(dots) : new Float64Array(0) });
  }
  const m = most(out.flatMap((p) => [...p.lines, p.dots]).filter((l) => l.length));
  if (!m) return null;
  const at = crossings(roads, m.mid)[0];
  return { parts: out, core: m.box, roads, spot: at ? { x: at.x, y: at.y, crossing: true } : { ...m.mid, crossing: false } };
}

export function sheetLook(S) {
  const n = pathCount(S), size = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = S.p[i * 5], end = k + S.p[i * 5 + 1]; k < end; k++) { const x = S.v[k * 4], y = S.v[k * 4 + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    size[i] = Math.max(x1 - x0, y1 - y0);
  }
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => size[b] - size[a]);
  const parts = S.layers.map((l, i) => ({ part: String(i), color: inkOf(l.color), lines: [], dots: [] }));
  let left = VERTS;
  for (const i of order) {
    const P = parts[S.p[i * 5 + 2]];
    if (left <= 0 || S.p[i * 5 + 1] < 2) { if (P.dots.length < DOTS * 2) P.dots.push(S.v[S.p[i * 5] * 4], S.v[S.p[i * 5] * 4 + 1]); continue; }
    const closed = (S.p[i * 5 + 3] & CLOSED) > 0, pts = flatten(vertsAt(S, i), closed).pts;
    P.lines.push({ pts, closed });
    left -= pts.length;
  }
  for (const t of S.texts) { const P = parts[t.layer]; if (P.dots.length < DOTS * 2) P.dots.push(t.x, t.y); }
  const roads = [];
  for (const i of order) {
    if (roads.length >= ROADS) break;
    const l = S.p[i * 5 + 2];
    if (S.p[i * 5 + 1] > 1 && CENTER.test(S.layers[l].name)) roads.push({ name: '', part: String(l), pts: flatten(vertsAt(S, i), (S.p[i * 5 + 3] & CLOSED) > 0).pts });
  }
  return lookOf(parts.map((p) => ({ ...p, dots: Float64Array.from(p.dots) })), { roads });
}
