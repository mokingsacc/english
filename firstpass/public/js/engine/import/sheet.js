// A drawing brought in from a file, kept small: plain numbers in typed arrays, so a base of a hundred thousand lines can be
// read in a worker, kept in the browser's own store and painted without an object for each line. Pure.
//
//   sheet = { layers: [{ name, color, on, n }], v, p, texts, bounds, counts }
//     v       Float64Array, four numbers a vertex: x, y (state plane feet), z (NaN when it has none), bulge
//     p       Int32Array, five numbers a path: its first vertex, how many, its layer, its flags, its color
//     flags   CLOSED | FILLED | NODE (one vertex: a point) | FAINT (a pattern's outline)
//     color   0xRRGGBB, or PEN for the drawing's own black or white; what "by layer" and "by block" come to is worked out
//     texts   [{ x, y, z, h, rot (degrees), lines, layer, color, ax, ay, w }]  ax 0, 0.5, 1: left, middle, right of (x, y);
//             ay 0 the foot of the last line, 0.5 the middle, 1 the top of the first; w: its width factor
//   sheetMaker() -> { layer(name, color, on), path(verts, layer, flags, color), text(t), done() }
//   vertsAt(sheet, i) -> [{ x, y, z, bulge? }]      shifted(sheet, move) -> the same drawing moved, turned or scaled
//   textBox(t) -> the four corners round a text      inkOf(color, pen?, dark?) -> that color for the page, as it can be seen on the drawing's ground
import { LETTER, LINE_SPACING } from '../kinds/text.js';
import { DEG } from '../geom.js';

export const CLOSED = 1, FILLED = 2, NODE = 4, FAINT = 8;
export const PEN = -1;

export function sheetMaker() {
  let v = new Float64Array(4096), p = new Int32Array(1280), nv = 0, np = 0;
  const layers = [], byName = new Map(), texts = [], b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (a, need) => { let n = a.length; while (n < need) n *= 2; if (n === a.length) return a; const c = new a.constructor(n); c.set(a); return c; };
  const see = (x, y) => { if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; };
  return {
    layers,
    get paths() { return np; },
    get vertices() { return nv; },
    /** A layer's place in the list, added when it is new; names differ whatever their capitals. */
    layer(name, color = PEN, on = true) {
      const k = String(name).toUpperCase();
      let i = byName.get(k);
      if (i === undefined) { i = layers.length; byName.set(k, i); layers.push({ name: String(name), color, on, n: 0 }); }
      return i;
    },
    path(verts, layer, flags = 0, color = PEN) {
      const n = verts.length;
      if (!n || verts.some((q) => !Number.isFinite(q.x) || !Number.isFinite(q.y))) return false;
      v = grow(v, (nv + n) * 4); p = grow(p, (np + 1) * 5);
      p.set([nv, n, layer, flags, color], np * 5);
      for (const q of verts) { const o = nv * 4; v[o] = q.x; v[o + 1] = q.y; v[o + 2] = Number.isFinite(q.z) ? q.z : NaN; v[o + 3] = q.bulge || 0; see(q.x, q.y); nv++; }
      np++; layers[layer].n++;
      return true;
    },
    text(t) {
      if (!Number.isFinite(t.x) || !Number.isFinite(t.y) || !(t.h > 0) || !t.lines.some((l) => l.trim())) return false;
      texts.push({ x: t.x, y: t.y, z: Number.isFinite(t.z) ? t.z : null, h: t.h, rot: t.rot || 0, lines: t.lines, layer: t.layer, color: t.color ?? PEN, ax: t.ax || 0, ay: t.ay || 0, w: t.w > 0 ? t.w : 1 });
      layers[t.layer].n++; see(t.x, t.y);
      return true;
    },
    done(more = {}) { return { layers, v: v.slice(0, nv * 4), p: p.slice(0, np * 5), texts, bounds: np || texts.length ? b : null, ...more }; },
  };
}

/** A path's color as CSS, one too dark (or, on paper, too light) to be seen against the ground lifted until it can be. */
export function inkOf(c, pen = '#e6ebf0', dark = true) {
  if (c === PEN) return pen;
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255, l = 0.3 * r + 0.59 * g + 0.11 * b, hex = (v) => `#${v.toString(16).padStart(6, '0')}`;
  if (dark ? l >= 60 : l <= 190) return hex(c);
  const to = dark ? 130 : 110, mix = (v) => Math.round(dark ? v + ((255 - v) * (to - l)) / 255 : (v * to) / l);
  return hex((mix(r) << 16) | (mix(g) << 8) | mix(b));
}

export const pathCount = (sheet) => sheet.p.length / 5;

export function vertsAt(sheet, i) {
  const from = sheet.p[i * 5], n = sheet.p[i * 5 + 1], v = sheet.v, out = new Array(n);
  for (let k = 0; k < n; k++) { const o = (from + k) * 4, z = v[o + 2]; out[k] = { x: v[o], y: v[o + 1], z: z === z ? z : null, ...(v[o + 3] ? { bulge: v[o + 3] } : {}) }; }
  return out;
}

/** move: { k, turn (degrees), dx, dy, dz }: scaled by k and turned about the origin, then shifted. */
export function shifted(sheet, { k = 1, turn = 0, dx = 0, dy = 0, dz = 0 }) {
  const c = Math.cos(turn * DEG) * k, s = Math.sin(turn * DEG) * k, v = new Float64Array(sheet.v), b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const see = (x, y) => { if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; };
  for (let o = 0; o < v.length; o += 4) { const x = v[o], y = v[o + 1]; v[o] = x * c - y * s + dx; v[o + 1] = x * s + y * c + dy; v[o + 2] = v[o + 2] * k + dz; see(v[o], v[o + 1]); }
  const texts = sheet.texts.map((t) => { const x = t.x * c - t.y * s + dx, y = t.x * s + t.y * c + dy; see(x, y); return { ...t, x, y, z: t.z === null ? null : t.z * k + dz, h: t.h * k, rot: t.rot + turn }; });
  return { ...sheet, v, texts, bounds: v.length || texts.length ? b : null };
}

export function textBox(t) {
  const w = Math.max(...t.lines.map((l) => l.length)) * LETTER * t.h * t.w, tall = t.h + (t.lines.length - 1) * LINE_SPACING * t.h;
  const c = Math.cos(t.rot * DEG), s = Math.sin(t.rot * DEG), x0 = -w * t.ax, y0 = -tall * t.ay;
  return [[x0, y0], [x0 + w, y0], [x0 + w, y0 + tall], [x0, y0 + tall]].map(([x, y]) => ({ x: t.x + x * c - y * s, y: t.y + x * s + y * c }));
}
