// Reads a drawing file (DXF, the text form) made by a CAD program into a sheet (sheet.js): lines, polylines, arcs, circles,
// ellipses, splines, points, text, blocks inside blocks, dimensions, leaders, tables, solids, faces, hatch outlines, and the
// pictures a Civil 3D object keeps of itself (proxy.js). What it cannot draw is counted by name, so she is told. Pure.
//   readDxfFile(text) -> { ok, error?, version, units: { code, name, k }, sheet, counts, unread, civil: { n, shown, names }, xrefs }
//     counts  { LINE: 120, INSERT: 14 }   the entities of model space      unread  { 'pictures': 2 }
//     civil   how many of the CAD original's own objects (alignments, surfaces, labels) it holds, and how many are shown
//     xrefs   the names of other drawings this one refers to: their lines are not in the file
//   unitScale(units, bounds, near) -> { k, note }   what to multiply by for US survey feet, judged by where the drawing lies
//   plainText('%%c12') and mtextLines(raw) -> words without the file's codes
import { sheetMaker, CLOSED, FILLED, NODE, FAINT, PEN, textBox } from './sheet.js';
import { proxyPrims } from './proxy.js';
import { colorHex } from '../layers.js';
import { flatten, FLAT_FT } from '../curves.js';
import { LETTER } from '../kinds/text.js';
import { DEG, TAU } from '../geom.js';

const BYLAYER = 256, BYBLOCK = 0, RGB = 0x1000000, DEEP = 16;
export const VERTEX_MAX = 6_000_000;   // a file with more is refused, so the page never runs out of room
const UNITS = { 0: ['no unit', 1], 1: ['inches', 1 / 12], 2: ['feet', 1], 4: ['millimeters', 0.0032808333333333], 5: ['centimeters', 0.032808333333333], 6: ['meters', 3937 / 1200], 21: ['US survey feet', 1] };
const NOT_READ = { IMAGE: 'pictures', WIPEOUT: null, OLE2FRAME: 'pictures', VIEWPORT: null, SEQEND: null, ATTDEF: null, RAY: 'construction lines', XLINE: 'construction lines', '3DSOLID': '3D solids', BODY: '3D solids', REGION: 'regions',
  SURFACE: '3D solids', EXTRUDEDSURFACE: '3D solids', LOFTEDSURFACE: '3D solids', REVOLVEDSURFACE: '3D solids', SWEPTSURFACE: '3D solids', PLANESURFACE: '3D solids', MESH: '3D solids', PDFUNDERLAY: 'PDF underlays', DWFUNDERLAY: 'PDF underlays', DGNUNDERLAY: 'PDF underlays', LIGHT: null, SUN: null, SECTIONOBJECT: null, GEOMAPIMAGE: 'pictures', ACDBPOINTCLOUDEX: 'point clouds', POINTCLOUD: 'point clouds' };
const CIVIL = /^(AECC|AEC_|ACAD_PROXY_ENTITY)/;

// ---------------------------------------------------------------- words

export function plainText(t) {
  return String(t).replace(/%%(\d{3}|[a-z%])/gi, (m, c) => (/^\d/.test(c) ? String.fromCharCode(Number(c)) : { c: 'Ø', d: '°', p: '±', '%': '%' }[c.toLowerCase()] ?? '')).replace(/\\U\+([0-9a-f]{4})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\M\+\d[0-9a-f]{4}/gi, '?').replace(/\^I/g, ' ').replace(/\^[JM]/g, ' ');
}

export function mtextLines(raw) {
  let out = '';
  const s = String(raw).replace(/\\U\+([0-9a-f]{4})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/%%([cdp])/gi, (m, c) => ({ c: 'Ø', d: '°', p: '±' }[c.toLowerCase()]));
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{' || c === '}') continue;
    if (c === '^') { const d = s[i + 1]; if (d === 'I') { out += ' '; i++; continue; } if (d === 'J' || d === 'M') { out += '\n'; i++; continue; } }
    if (c !== '\\') { out += c; continue; }
    const d = s[++i];
    if (d === undefined) break;
    if (d === 'P' || d === 'N' || d === 'X') out += '\n';
    else if (d === '~') out += ' ';
    else if ('\\{}'.includes(d)) out += d;
    else if ('LlOoKk'.includes(d)) continue;
    else if ('ACcFfHQTWp'.includes(d)) { const e = s.indexOf(';', i); if (e < 0) break; i = e; } else if (d === 'S') { const e = s.indexOf(';', i); if (e < 0) break; out += s.slice(i + 1, e).replace(/\^ ?|#/, '/').replace(/\/$/, ''); i = e; } else out += d;
  }
  return out.replace(/\r/g, '').split('\n');
}

/** Lines longer than the text's own width go on under it, as the CAD original wraps them. */
function wrapped(lines, chars) {
  if (!(chars > 4)) return lines;
  return lines.flatMap((l) => {
    if (l.length <= chars) return [l];
    const out = [];
    let cur = '';
    for (const w of l.split(' ')) { if (cur && cur.length + 1 + w.length > chars) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
    out.push(cur);
    return out;
  });
}

// ---------------------------------------------------------------- affine moves: x' = a x + c y + e, y' = b x + d y + f, z' = k z + g

const ONE = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, k: 1, g: 0 };
/** n after m. */
const then = (m, n) => ({ a: n.a * m.a + n.c * m.b, b: n.b * m.a + n.d * m.b, c: n.a * m.c + n.c * m.d, d: n.b * m.c + n.d * m.d, e: n.a * m.e + n.c * m.f + n.e, f: n.b * m.e + n.d * m.f + n.f, k: m.k * n.k, g: m.g * n.k + n.g });
const evenly = (m) => { const p = Math.hypot(m.a, m.b), q = Math.hypot(m.c, m.d); return Math.abs(p - q) <= 1e-9 * Math.max(p, q) && Math.abs(m.a * m.c + m.b * m.d) <= 1e-9 * p * q; };
function movedVerts(verts, closed, m) {
  if (m === ONE) return verts;
  const bent = verts.some((v) => v.bulge), even = !bent || evenly(m), flip = m.a * m.d - m.b * m.c < 0;
  const list = even ? verts : flatten(verts, closed).pts;
  return list.map((v) => ({ x: m.a * v.x + m.c * v.y + m.e, y: m.b * v.x + m.d * v.y + m.f, z: Number.isFinite(v.z) ? v.z * m.k + m.g : null, ...(even && v.bulge ? { bulge: flip ? -v.bulge : v.bulge } : {}) }));
}
/** The plane an entity is drawn in, by the way it faces: seen from under, east and west change places. */
function plane(nx, ny, nz) {
  const l = Math.hypot(nx, ny, nz) || 1, n = [nx / l, ny / l, nz / l];
  if (Math.abs(n[0]) < 1e-9 && Math.abs(n[1]) < 1e-9) return n[2] >= 0 ? null : { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0, k: -1, g: 0 };
  const w = Math.abs(n[0]) < 1 / 64 && Math.abs(n[1]) < 1 / 64 ? [n[2], 0, -n[0]] : [-n[1], n[0], 0], q = Math.hypot(...w), ax = w.map((v) => v / q);
  const ay = [n[1] * ax[2] - n[2] * ax[1], n[2] * ax[0] - n[0] * ax[2]];
  return { a: ax[0], b: ax[1], c: ay[0], d: ay[1], e: 0, f: 0, k: n[2], g: 0 };
}

// ---------------------------------------------------------------- curves as points

const arcVerts = (x, y, z, r, from, sweep) => {
  if (!(r > 0)) return [];
  const n = Math.abs(sweep) > Math.PI + 1e-9 ? 2 : 1, b = Math.tan(sweep / n / 4), out = [];
  for (let i = 0; i <= n; i++) { const t = from + (sweep * i) / n; out.push({ x: x + r * Math.cos(t), y: y + r * Math.sin(t), z, ...(i < n ? { bulge: b } : {}) }); }
  return out;
};
const circleVerts = (x, y, z, r) => (r > 0 ? [{ x: x + r, y, z, bulge: 1 }, { x: x - r, y, z, bulge: 1 }] : []);
function ellipseVerts(x, y, z, mx, my, ratio, from, to, turn = 1) {
  const R = Math.hypot(mx, my);
  if (!(R > 0)) return [];
  let sweep = to - from;
  while (sweep <= 1e-9) sweep += TAU;
  const n = Math.max(8, Math.min(180, Math.ceil(sweep / Math.min(Math.PI / 24, 2 * Math.acos(Math.max(-1, 1 - FLAT_FT / R)) || 1)))), out = [];
  for (let i = 0; i <= n; i++) { const t = from + (sweep * i) / n, c = Math.cos(t), s = Math.sin(t) * ratio * turn; out.push({ x: x + mx * c - my * s, y: y + my * c + mx * s, z }); }
  return out;
}
/** A spline from its control points, by de Boor's steps; without them, straight through the points it was fitted to. */
function splineVerts(degree, knots, ctrl, weights, fit) {
  const p = degree, n = ctrl.length;
  if (!(p > 0) || n <= p) return fit.length > 1 ? fit : n > 1 ? ctrl : [];
  if (knots.length < n + p + 1) knots = Array.from({ length: n + p + 1 }, (_, i) => Math.min(Math.max(i - p, 0), n - p));   // none in the file: evenly spaced
  const at = (t, k) => {
    const d = [];
    for (let j = 0; j <= p; j++) { const q = ctrl[k - p + j], w = weights[k - p + j] || 1; d.push([q.x * w, q.y * w, (q.z || 0) * w, w]); }
    for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) { const i = k - p + j, den = knots[i + p - r + 1] - knots[i], a = den > 0 ? (t - knots[i]) / den : 0; for (let q = 0; q < 4; q++) d[j][q] = (1 - a) * d[j - 1][q] + a * d[j][q]; }
    const w = d[p][3] || 1;
    return { x: d[p][0] / w, y: d[p][1] / w, z: Number.isFinite(ctrl[0].z) ? d[p][2] / w : null };
  };
  const out = [], pieces = p === 1 ? 1 : Math.max(4, Math.min(12, Math.ceil(400 / n)));
  for (let k = p; k < n; k++) {
    if (!(knots[k + 1] > knots[k])) continue;
    if (!out.length) out.push(at(knots[k], k));
    for (let i = 1; i <= pieces; i++) out.push(at(knots[k] + ((knots[k + 1] - knots[k]) * i) / pieces, k));
  }
  return out;
}

// ---------------------------------------------------------------- one entity's values: codes and values one after the other

const num = (t) => { const v = Number(t); return Number.isFinite(v) ? v : 0; };
const first = (g, code, def = null) => { for (let i = 0; i < g.length; i += 2) if (g[i] === code) return g[i + 1]; return def; };
const nth = (g, code, def = 0) => { const v = first(g, code); return v === null ? def : num(v); };
const all = (g, code) => { const o = []; for (let i = 0; i < g.length; i += 2) if (g[i] === code) o.push(num(g[i + 1])); return o; };
/** The places of a list: each cx starts one, its y and z follow (cx + 10, cx + 20). */
function places(g, cx) {
  const o = [];
  for (let i = 0; i < g.length; i += 2) { const c = g[i]; if (c === cx) o.push({ x: num(g[i + 1]), y: 0, z: null }); else if (o.length && c === cx + 10) o[o.length - 1].y = num(g[i + 1]); else if (o.length && c === cx + 20) o[o.length - 1].z = num(g[i + 1]); }
  return o;
}
const place = (g, cx = 10) => ({ x: nth(g, cx), y: nth(g, cx + 10), z: nth(g, cx + 20) });

const colorOf = (g) => { const rgb = first(g, 420); if (rgb !== null) return RGB + (num(rgb) & 0xffffff); const c = first(g, 62); return c === null ? BYLAYER : Math.abs(num(c)) & 511; };

/** An entity as what it draws: [{ verts, flags } | { text } | { insert }], in the coordinates it is written in. */
function primsOf(type, g, more, unread) {
  const facing = (list) => { const N = [nth(g, 210), nth(g, 220), nth(g, 230, 1)], O = plane(...N); return O ? list.map((q) => ({ ...q, move: O })) : list; };
  const path = (verts, flags = 0) => (verts.length ? [{ verts, flags }] : []);
  switch (type) {
    case 'LINE': return path([place(g), place(g, 11)]);
    case 'POINT': return path([place(g)], NODE);
    case 'CIRCLE': { const c = place(g); return facing(path(circleVerts(c.x, c.y, c.z, nth(g, 40)), CLOSED)); }
    case 'ARC': { const c = place(g), a = nth(g, 50) * DEG; let s = nth(g, 51) * DEG - a; s = ((s % TAU) + TAU) % TAU || TAU; return facing(path(arcVerts(c.x, c.y, c.z, nth(g, 40), a, s))); }
    case 'ELLIPSE': {
      const c = place(g), m = place(g, 11), from = nth(g, 41), to = nth(g, 42, TAU), whole = Math.abs(to - from - TAU) < 1e-6;
      const v = ellipseVerts(c.x, c.y, c.z, m.x, m.y, nth(g, 40, 1), from, to, nth(g, 230, 1) < 0 ? -1 : 1);
      return path(whole ? v.slice(0, -1) : v, whole ? CLOSED : 0);
    }
    case 'SPLINE': { const v = splineVerts(nth(g, 71, 3), all(g, 40), places(g, 10), all(g, 41), places(g, 11)); return path(v); }
    case 'LWPOLYLINE': {
      const z = nth(g, 38), verts = [];
      for (let i = 0; i < g.length; i += 2) { const c = g[i]; if (c === 10) verts.push({ x: num(g[i + 1]), y: 0, z }); else if (verts.length && c === 20) verts[verts.length - 1].y = num(g[i + 1]); else if (verts.length && c === 42) { const b = num(g[i + 1]); if (b) verts[verts.length - 1].bulge = b; } }
      return facing(path(verts, nth(g, 70) & 1 ? CLOSED : 0));
    }
    case 'POLYLINE': {
      const f = nth(g, 70), vs = more.map((q) => ({ g: q, f: nth(q, 70) })), closed = f & 1 ? CLOSED : 0;
      if (f & 64) {
        const P = vs.filter((q) => q.f & 64).map((q) => place(q.g));
        return vs.filter((q) => q.f & 128 && !(q.f & 64)).flatMap((q) => path([71, 72, 73, 74].map((c) => P[Math.abs(nth(q.g, c)) - 1]).filter(Boolean), CLOSED));
      }
      if (f & 16) {
        const P = vs.map((q) => place(q.g)), M = nth(g, 71), N = nth(g, 72), out = [];
        for (let i = 0; i < M; i++) out.push(...path(P.slice(i * N, i * N + N), f & 32 ? CLOSED : 0));
        for (let j = 0; j < N; j++) out.push(...path(Array.from({ length: M }, (_, i) => P[i * N + j]).filter(Boolean), closed));
        return out;
      }
      const z = nth(g, 30), verts = vs.filter((q) => !(q.f & 16)).map((q) => { const p = place(q.g), b = nth(q.g, 42); return { ...p, z: f & 8 ? p.z : z, ...(b && !(f & 8) ? { bulge: b } : {}) }; });
      return f & 8 ? path(verts, closed) : facing(path(verts, closed));
    }
    case 'TEXT': case 'ATTRIB': {
      if (type === 'ATTRIB' && nth(g, 70) & 1) return [];
      const H = nth(g, 72), V = nth(g, type === 'ATTRIB' ? 74 : 73), a = place(g), b = first(g, 11) === null ? a : place(g, 11), h = nth(g, 40);
      const between = H === 3 || H === 5, at = !H && !V ? a : between ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: a.z } : b;
      const rot = between ? Math.atan2(b.y - a.y, b.x - a.x) / DEG : nth(g, 50);
      return facing([{ text: { ...at, h, rot, lines: [plainText(first(g, 1, ''))], ax: H === 1 || H === 4 || between ? 0.5 : H === 2 ? 1 : 0, ay: H === 4 || V === 2 ? 0.5 : V === 3 ? 1 : 0, w: nth(g, 41, 1) } }]);
    }
    case 'MTEXT': {
      let raw = '';
      for (let i = 0; i < g.length; i += 2) if (g[i] === 3 || g[i] === 1) raw += g[i + 1];
      const h = nth(g, 40), at = nth(g, 71, 1), dir = first(g, 11) === null ? null : place(g, 11), rot = dir ? Math.atan2(dir.y, dir.x) / DEG : nth(g, 50);
      return [{ text: { ...place(g), h, rot, lines: wrapped(mtextLines(raw), nth(g, 41) / (h * LETTER)), ax: ((at - 1) % 3) / 2, ay: 1 - Math.floor((at - 1) / 3) / 2, w: 1 } }];
    }
    case 'INSERT': case 'ACAD_TABLE': {
      const table = type === 'ACAD_TABLE', d = table && first(g, 11) !== null ? place(g, 11) : null;
      return facing([{ insert: { block: first(g, 2, ''), at: place(g), sx: table ? 1 : nth(g, 41, 1), sy: table ? 1 : nth(g, 42, 1), sz: table ? 1 : nth(g, 43, 1), rot: d ? Math.atan2(d.y, d.x) / DEG : table ? 0 : nth(g, 50),
        cols: table ? 1 : Math.max(1, nth(g, 70, 1)), rows: table ? 1 : Math.max(1, nth(g, 71, 1)), dc: table ? 0 : nth(g, 44), dr: table ? 0 : nth(g, 45) } }]);
    }
    case 'DIMENSION': case 'ARC_DIMENSION': case 'LARGE_RADIAL_DIMENSION': return first(g, 2) ? [{ insert: { block: first(g, 2), at: { x: 0, y: 0, z: 0 }, sx: 1, sy: 1, sz: 1, rot: 0, cols: 1, rows: 1, dc: 0, dr: 0 } }] : [];
    case 'LEADER': return path(places(g, 10));
    case 'MLINE': return path(places(g, 11), nth(g, 71) & 2 ? CLOSED : 0);
    case 'MULTILEADER': case 'MLEADER': return leaderPrims(g);
    case 'SOLID': case 'TRACE': { const q = [10, 11, 13, 12].filter((c) => first(g, c) !== null).map((c) => place(g, c)); return facing(path(q, CLOSED | FILLED)); }
    case '3DFACE': { const q = [10, 11, 12, 13].filter((c) => first(g, c) !== null).map((c) => place(g, c)); return path(q.filter((v, i) => !i || v.x !== q[i - 1].x || v.y !== q[i - 1].y || v.z !== q[i - 1].z), CLOSED); }
    case 'HATCH': case 'MPOLYGON': return facing(hatchPrims(g));
    default:
      if (Object.hasOwn(NOT_READ, type)) { if (NOT_READ[type]) unread[NOT_READ[type]] = (unread[NOT_READ[type]] || 0) + 1; } else if (!CIVIL.test(type)) { const w = `${type} objects`; unread[w] = (unread[w] || 0) + 1; }
      return [];
  }
}

/** A multileader keeps its words, then its leaders (a landing point and a shelf around each line), in nested lists. */
function leaderPrims(g) {
  const out = [], T = { text: '', x: null, y: null, h: 0, dx: 1, dy: 0, side: 1 };
  let L = null, pts = null;
  for (let i = 0; i < g.length; i += 2) {
    const c = g[i], v = g[i + 1];
    if (c === 301) break;   // the end of what is drawn; its style follows
    if (c === 302) L = { x: null, y: 0, dx: 0, dy: 0, d: 0 };
    else if (c === 303) L = null;
    else if (c === 304 && String(v).startsWith('LEADER_LINE')) pts = [];
    else if (c === 304) T.text = v;
    else if (c === 305) {
      if (pts && L && L.x !== null) pts.push({ x: L.x, y: L.y, z: 0 }, ...(L.d > 0 ? [{ x: L.x + L.dx * L.d, y: L.y + L.dy * L.d, z: 0 }] : []));
      if (pts && pts.length > 1) out.push({ verts: pts, flags: 0 });
      pts = null;
    } else if (pts) { if (c === 10) pts.push({ x: num(v), y: 0, z: 0 }); else if (c === 20 && pts.length) pts[pts.length - 1].y = num(v); }
    else if (L) { if (c === 10) L.x = num(v); else if (c === 20) L.y = num(v); else if (c === 11) L.dx = num(v); else if (c === 21) L.dy = num(v); else if (c === 40) L.d = num(v); }
    else { const to = { 12: 'x', 22: 'y', 13: 'dx', 23: 'dy', 41: 'h', 171: 'side' }[c]; if (to) T[to] = num(v); }
  }
  if (T.text && T.x !== null && T.h > 0) out.push({ text: { x: T.x, y: T.y, z: 0, h: T.h, rot: Math.atan2(T.dy, T.dx) / DEG, lines: mtextLines(T.text), ax: (Math.min(3, Math.max(1, T.side)) - 1) / 2, ay: 1, w: 1 } });
  return out;
}

function hatchPrims(g) {
  const out = [], z = nth(g, 30);
  let i = 0;
  const to = (code) => { while (i < g.length && g[i] !== code) i += 2; const v = i < g.length ? num(g[i + 1]) : 0; i += 2; return v; };
  const paths = to(91);
  for (let q = 0; q < paths && i < g.length; q++) {
    const kind = to(92), verts = [];
    if (kind & 2) {
      const bent = to(72), closed = to(73), n = to(93);
      for (let k = 0; k < n && i < g.length; k++) { const x = to(10), y = to(20); let b = 0; if (bent && g[i] === 42) b = to(42); verts.push({ x, y, z, ...(b ? { bulge: b } : {}) }); }
      if (verts.length > 1) out.push({ verts, flags: (closed ? CLOSED : 0) | FAINT });
    } else {
      const n = to(93);
      for (let k = 0; k < n && i < g.length; k++) {
        const e = to(72);
        let v = [];
        if (e === 1) v = [{ x: to(10), y: to(20), z }, { x: to(11), y: to(21), z }];
        else if (e === 2) { const x = to(10), y = to(20), r = to(40), a = to(50), b = to(51), left = to(73), s = (((b - a) % 360) + 360) % 360 || 360; v = arcVerts(x, y, z, r, (left ? a : -a) * DEG, (left ? 1 : -1) * s * DEG); } else if (e === 3) { const x = to(10), y = to(20), mx = to(11), my = to(21), ratio = to(40), a = to(50), b = to(51), left = to(73); v = ellipseVerts(x, y, z, mx, my, ratio, a * DEG, b * DEG, left ? 1 : -1); } else if (e === 4) {
          const deg = to(94), nk = (to(73), to(74), to(95)), nc = to(96), knots = [], ctrl = [], ws = [];
          for (let j = 0; j < nk; j++) knots.push(to(40));
          for (let j = 0; j < nc; j++) { ctrl.push({ x: to(10), y: to(20), z }); if (g[i] === 42) ws.push(to(42)); }
          v = splineVerts(deg, knots, ctrl, ws, []);
        }
        if (v.length) { const l = verts[verts.length - 1]; if (l && !l.bulge && Math.hypot(l.x - v[0].x, l.y - v[0].y) < 1e-6) verts.pop(); verts.push(...v); }
      }
      if (verts.length > 1) out.push({ verts, flags: CLOSED | FAINT });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the file

export function readDxfFile(source) {
  const text = String(source ?? ''), n = text.length, S = sheetMaker();
  const out = { ok: true, version: null, units: null, counts: {}, unread: {}, civil: { n: 0, shown: 0, names: {} }, xrefs: [], sheet: null };
  const bad = (error) => ({ ...out, ok: false, error });
  let at = 0, code = 0, value = '';
  const line = () => { const e = text.indexOf('\n', at); let s; if (e < 0) { s = text.slice(at); at = n; } else { s = text.slice(at, e > at && text.charCodeAt(e - 1) === 13 ? e - 1 : e); at = e + 1; } return s; };
  const next = () => { if (at >= n) return false; code = parseInt(line(), 10); value = line(); return true; };
  if (/^AutoCAD Binary DXF/.test(text)) return bad('This is a binary DXF. In your CAD program, save it again as an ASCII DXF: Save As, DXF, then Tools, Options, DXF Options, ASCII.');
  while (at < n && /^\s*999\s*$/.test(text.slice(at, text.indexOf('\n', at) + 1))) { line(); line(); }
  if (!next() || code !== 0 || value.trim() !== 'SECTION') return bad('This is not a DXF file First Pass can read.');

  /** The values up to the next 0, codes and values one after the other. value is then the next entity's type. */
  const group = () => { const g = []; while (next() && code !== 0) g.push(code, code === 1 || code === 3 || code === 304 ? value : value.trim()); return g; };
  const layerColor = [], blocks = new Map();
  const head = {}, layerAt = new Map();
  const layerIndex = (name) => { let i = layerAt.get(name); if (i === undefined) { i = S.layer(name); layerAt.set(name, i); } return i; };
  const pen = (c) => (c >= RGB ? c - RGB : c === 7 || c < 1 || c > 255 ? PEN : parseInt(colorHex(c).slice(1), 16));
  const shade = (c, layer, ctx) => (c === BYLAYER ? layerColor[layer] ?? PEN : c === BYBLOCK ? ctx.color : pen(c));
  let full = false;

  const draw = (list, own, ctx) => {
    if (full) return 0;
    const name = own.layer === '0' && ctx.layer !== null ? ctx.layer : own.layer, layer = layerIndex(name);
    let drawn = 0;
    for (const q of list) {
      const m = q.move ? then(q.move, ctx.m) : ctx.m, on = q.layer ?? layer, color = shade(q.color ?? own.color, on, ctx);
      if (q.verts) { if (S.path(movedVerts(q.verts, (q.flags & CLOSED) > 0, m), on, q.flags, color)) drawn++; if (S.vertices > VERTEX_MAX) full = true; } else if (q.text) {
        const t = q.text, a = t.rot * DEG, dx = m.a * Math.cos(a) + m.c * Math.sin(a), dy = m.b * Math.cos(a) + m.d * Math.sin(a), det = m.a * m.d - m.b * m.c, flip = det < 0, len = Math.hypot(dx, dy) || 1;
        if (S.text({ ...t, x: m.a * t.x + m.c * t.y + m.e, y: m.b * t.x + m.d * t.y + m.f, z: Number.isFinite(t.z) ? t.z * m.k + m.g : null, h: (t.h * Math.abs(det)) / len, w: t.w * (len * len) / (Math.abs(det) || 1), rot: Math.atan2(flip ? -dy : dy, flip ? -dx : dx) / DEG, ax: flip ? 1 - t.ax : t.ax, layer: on, color })) drawn++;
      } else if (q.insert && ctx.depth < DEEP) {
        const I = q.insert, B = blocks.get(I.block.toUpperCase());
        if (!B) continue;
        const c = Math.cos(I.rot * DEG), s = Math.sin(I.rot * DEG);
        for (let r = 0; r < I.rows && !full; r++) for (let k = 0; k < I.cols && !full; k++) {
          const ox = k * I.dc, oy = r * I.dr, put = { a: c * I.sx, b: s * I.sx, c: -s * I.sy, d: c * I.sy, e: I.at.x + c * ox - s * oy, f: I.at.y + s * ox + c * oy, k: I.sz, g: I.at.z };
          const base = { ...ONE, e: -B.base.x, f: -B.base.y, g: -B.base.z };
          for (const e of B.list) drawn += draw(made(e), e, { m: then(then(base, put), m), layer: name, color, depth: ctx.depth + 1 });
        }
      }
    }
    return drawn;
  };
  /** An entity's drawing, worked out once however many times its block is placed. */
  const made = (e) => { if (!e.prims) { e.prims = CIVIL.test(e.type) ? proxyPrims(e.g, S.layers) : primsOf(e.type, e.g, e.more, e.block ? {} : out.unread); e.g = null; e.more = null; } return e.prims; };
  /** The next entity: value holds its type. A polyline's vertices come with it. */
  const entity = (block) => {
    const type = value.trim().toUpperCase(), g = group(), e = { type, g, more: null, block, layer: first(g, 8, '0'), color: colorOf(g), hidden: nth(g, 60) === 1, paper: nth(g, 67) === 1, prims: null };
    if (type === 'POLYLINE') { e.more = []; while (value.trim() === 'VERTEX' && code === 0) e.more.push(group()); }
    return e;
  };

  do {
    if (code !== 0) continue;
    const word = value.trim();
    if (word === 'EOF') break;
    if (word !== 'SECTION') continue;
    if (!next()) break;
    const section = value.trim();
    if (section === 'HEADER') {
      let name = '';
      while (next() && code !== 0) { if (code === 9) name = value.trim(); else if (head[name] === undefined) head[name] = value.trim(); }
      out.version = head.$ACADVER || null;
    } else if (section === 'TABLES') {
      next();
      while (code === 0 && value.trim() !== 'ENDSEC' && at < n) {
        if (value.trim() !== 'LAYER') { group(); continue; }
        const g = group(), name = first(g, 2);
        if (name === null || name === undefined) continue;
        const c = nth(g, 62, 7), rgb = first(g, 420), i = S.layer(name, rgb !== null ? num(rgb) & 0xffffff : pen(Math.abs(c)), c >= 0 && !(nth(g, 70) & 1));
        layerColor[i] = S.layers[i].color; S.layers[i].aci = Math.abs(c) || 7;
      }
    } else if (section === 'BLOCKS') {
      next();
      while (code === 0 && value.trim() !== 'ENDSEC' && at < n) {
        if (value.trim() !== 'BLOCK') { group(); continue; }
        const g = group(), name = first(g, 2, ''), list = [], flags = nth(g, 70);
        while (code === 0 && value.trim() !== 'ENDBLK' && value.trim() !== 'ENDSEC' && at < n) { const e = entity(true); if (!e.hidden && e.type !== 'ATTDEF' && e.type !== 'SEQEND') list.push(e); }
        if (flags & 4 || flags & 8) { const file = String(first(g, 1, '') || name).split(/[\\/]/).pop(); if (file && !list.length) out.xrefs.push(file); }
        if (!/^\*(MODEL|PAPER)_SPACE/i.test(name)) blocks.set(name.toUpperCase(), { base: place(g), list });
        if (value.trim() === 'ENDBLK') group();
      }
    } else if (section === 'ENTITIES') {
      next();
      while (code === 0 && value.trim() !== 'ENDSEC' && value.trim() !== 'EOF' && at <= n) {
        const e = entity(false);
        if (at >= n && !e.type) break;
        if (!e.paper && !e.hidden && e.type !== 'SEQEND') {
          if (NOT_READ[e.type] !== null) out.counts[e.type] = (out.counts[e.type] || 0) + 1;
          const drawn = draw(made(e), e, { m: ONE, layer: null, color: PEN, depth: 0 });
          if (CIVIL.test(e.type)) { out.civil.n++; if (drawn) out.civil.shown++; out.civil.names[e.type] = (out.civil.names[e.type] || 0) + 1; }
        }
        if (full) return bad(`The drawing has more than ${(VERTEX_MAX / 1e6).toFixed(0)} million points in its lines, which is more than First Pass opens. Freeze or delete the layers you don't need, then save it again.`);
        if (at >= n) break;
      }
      break;   // what comes after the entities (dictionaries, a thumbnail) draws nothing
    }
  } while (next());
  const u = Number(head.$INSUNITS ?? 0), known = UNITS[u] || UNITS[0];
  out.units = { code: u, name: known[0], k: known[1] };
  out.sheet = S.done();
  // A text's far end counts in the drawing's extents too.
  if (out.sheet.bounds) for (const t of out.sheet.texts) for (const c of textBox(t)) { const b = out.sheet.bounds; b.x0 = Math.min(b.x0, c.x); b.x1 = Math.max(b.x1, c.x); b.y0 = Math.min(b.y0, c.y); b.y1 = Math.max(b.y1, c.y); }
  if (!out.sheet.bounds) return bad(out.civil.n ? 'The drawing holds only Civil 3D objects, and their pictures are not in the file. In Civil 3D, use the application menu, Export, DXF, which turns them into lines, and open that file.' : 'The drawing has nothing in model space that First Pass can show.');
  return out;
}

/**
 * What a drawing's numbers are multiplied by to be US survey feet. Many drawings carry a wrong unit, so where the drawing
 * lies decides first: as it stands or, in meters, once turned to feet, in California's state plane range or near the
 * roundabout. Otherwise the unit the file names.
 */
export function unitScale(units, bounds, near = null) {
  const x = (bounds.x0 + bounds.x1) / 2, y = (bounds.y0 + bounds.y1) / 2;
  const there = (k) => (near && Math.hypot(x * k - near.x, y * k - near.y) < 50000) || (x * k > 5_500_000 && x * k < 7_700_000 && y * k > 1_500_000 && y * k < 2_900_000);
  if (there(1)) return { k: 1, note: units.k === 1 ? null : `The file says its unit is ${units.name}, but it lies in state plane feet, so it is taken as feet.` };
  const m = 3937 / 1200;
  if (there(m)) return { k: m, note: 'The drawing is in meters; it is turned into US survey feet.' };
  return { k: units.k, note: units.k === 1 ? null : `The drawing is in ${units.name}; it is turned into feet.` };
}
