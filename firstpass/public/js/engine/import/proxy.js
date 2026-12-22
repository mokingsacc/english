// The picture a Civil 3D object (an alignment, a surface, a label) keeps of itself inside a drawing file, for programs that
// do not know the object: a list of small binary records, each a line, an arc, some words or a change of color or layer
// (their layout: the Open Design Specification for DWG files, "Proxy Entity Graphics"). Turned into the same pieces as any
// other entity (dxf-file.js). Pure. A record it does not know is skipped; one that is cut short ends the picture there.
//   proxyPrims(values, layers) -> [{ verts, flags, color, layer? } | { text, color, layer? }]   layer: its place in the list
import { CLOSED, FILLED, NODE } from './sheet.js';
import { arcThrough, arcBulge, flattenArc } from '../curves.js';
import { DEG } from '../geom.js';

const BYLAYER = 256, BYBLOCK = 0, RGB = 0x1000000;

/** The bytes of the picture: the 310 lines after its length (160, or 92 in older files). */
function bytesOf(g) {
  let hex = '', on = false;
  for (let i = 0; i < g.length; i += 2) {
    if (g[i] === 160 || g[i] === 92) { if (hex) break; on = true; } else if (g[i] === 310 && on) hex += g[i + 1]; else if (hex) break;
  }
  const out = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function proxyPrims(g, layers) {
  const b = bytesOf(g), D = new DataView(b.buffer), out = [], moves = [];
  let color = BYLAYER, layer, fill = false, i = 8;
  const at = (o) => ({ x: D.getFloat64(o, true), y: D.getFloat64(o + 8, true), z: D.getFloat64(o + 16, true) });
  const moved = (p) => { const m = moves[moves.length - 1]; return m ? { x: m[0] * p.x + m[1] * p.y + m[2] * p.z + m[3], y: m[4] * p.x + m[5] * p.y + m[6] * p.z + m[7], z: m[8] * p.x + m[9] * p.y + m[10] * p.z + m[11] } : p; };
  const put = (verts, flags = 0) => { if (verts.length) out.push({ verts: verts.map((p) => ({ ...moved(p), ...(p.bulge ? { bulge: p.bulge } : {}) })), flags: verts.length === 1 ? NODE : flags, color, ...(layer === undefined ? {} : { layer }) }); fill = false; };
  const list = (o, n) => Array.from({ length: Math.min(n, 1e6) }, (_, k) => at(o + 24 * k));
  const words = (o, end, wide) => { let s = ''; if (wide) for (; o + 1 < end; o += 2) { const c = D.getUint16(o, true); if (!c) break; s += String.fromCharCode(c); } else for (; o < end && b[o]; o++) s += String.fromCharCode(b[o]); return s; };
  const after = (o, end, wide) => { if (wide) { while (o + 1 < end && D.getUint16(o, true)) o += 2; o += 2; } else { while (o < end && b[o]) o++; o++; } return (o + 3) & ~3; };
  const say = (o, line, h, w) => { const p = moved(at(o)), d = at(o + 48), m = moves[moves.length - 1], dx = m ? m[0] * d.x + m[1] * d.y : d.x, dy = m ? m[4] * d.x + m[5] * d.y : d.y; if (line.trim() && h > 0) out.push({ text: { ...p, h: h * (m ? Math.hypot(m[0], m[4]) : 1), rot: Math.atan2(dy, dx) / DEG, lines: [line], ax: 0, ay: 0, w }, color, ...(layer === undefined ? {} : { layer }) }); };
  const arc = (A, z) => put(Math.abs(A.sweep) > Math.PI ? flattenArc(A, z) : [{ x: A.c.x + A.r * Math.cos(A.a0), y: A.c.y + A.r * Math.sin(A.a0), z, bulge: arcBulge(A) }, { x: A.c.x + A.r * Math.cos(A.a0 + A.sweep), y: A.c.y + A.r * Math.sin(A.a0 + A.sweep), z }]);
  try {
    while (i + 8 <= b.length) {
      const size = D.getUint32(i, true), type = D.getUint32(i + 4, true), o = i + 8, end = Math.min(i + size, b.length);
      if (size < 8) break;
      if (type === 14) { color = D.getUint32(o, true); if (color > 256) color = BYLAYER; }
      else if (type === 16) { const k = D.getUint32(o, true); layer = k < layers.length ? k : undefined; }
      else if (type === 20) fill = D.getUint32(o, true) !== 0;
      else if (type === 22) { const v = D.getUint32(o, true), how = v >>> 24; color = how === 0xc2 ? RGB + (v & 0xffffff) : how === 0xc3 ? v & 255 : how === 0xc1 ? BYBLOCK : BYLAYER; }
      else if (type === 29 || type === 30) moves.push(Array.from({ length: 16 }, (_, k) => D.getFloat64(o + 8 * k, true)));
      else if (type === 31) moves.pop();
      else if (type === 2) { const c = at(o), r = D.getFloat64(o + 24, true); put([{ x: c.x + r, y: c.y, z: c.z, bulge: 1 }, { x: c.x - r, y: c.y, z: c.z, bulge: 1 }], CLOSED); }
      else if (type === 3) { const A = arcThrough(at(o), at(o + 24), at(o + 48)); if (A) put([{ x: A.c.x + A.r, y: A.c.y, z: at(o).z, bulge: 1 }, { x: A.c.x - A.r, y: A.c.y, z: at(o).z, bulge: 1 }], CLOSED); }
      else if (type === 4) { const c = at(o), n = at(o + 32), s = at(o + 56); arc({ c, r: D.getFloat64(o + 24, true), a0: Math.atan2(s.y, s.x), sweep: D.getFloat64(o + 80, true) * (n.z < 0 ? -1 : 1) }, c.z); }
      else if (type === 5) { const A = arcThrough(at(o), at(o + 24), at(o + 48)); if (A) arc(A, at(o).z); }
      else if (type === 6 || type === 32) { const v = list(o + 4, D.getUint32(o, true)); put(v.length === 2 && v[0].x === v[1].x && v[0].y === v[1].y && v[0].z === v[1].z ? v.slice(0, 1) : v); }
      else if (type === 7) { const f = fill; put(list(o + 4, D.getUint32(o, true)), CLOSED | (f ? FILLED : 0)); }
      else if (type === 9) {
        const n = D.getUint32(o, true), P = list(o + 4, n), from = o + 4 + 24 * n, many = D.getUint32(from, true);
        for (let k = 0; k < many;) { const e = Math.abs(D.getInt32(from + 4 + 4 * k, true)); put(Array.from({ length: e }, (_, j) => P[D.getUint32(from + 8 + 4 * (k + j), true)]).filter(Boolean), CLOSED); k += 1 + e; }
      } else if (type === 10 || type === 36) say(o, words(o + 96, end, type === 36), D.getFloat64(o + 72, true), D.getFloat64(o + 80, true));
      else if (type === 11 || type === 38) { const wide = type === 38, t = after(o + 72, end, wide) + 8; say(o, words(o + 72, end, wide), D.getFloat64(t, true), D.getFloat64(t + 8, true)); }
      i += size;
    }
  } catch { /* the picture ends here */ }
  return out;
}
