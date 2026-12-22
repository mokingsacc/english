// One path or text of a drawing read from a file (sheet.js), as the drawing's own objects: a polyline in pieces of at most
// 2,000 points, an arc or a circle where its bulges make one, a point, or a text. Used when a drawing is inserted
// (app/import-session.js) and when one line of an attached drawing is copied (NCOPY). Pure.
//   pathObjects(sheet, i) -> [{ kind, ...fields }] (empty for nothing to draw)      textObject(t) -> { kind: 'text', ... }
//   pieces(verts, closed) -> [{ points, closed }]      level(z) -> an elevation the drawing takes, or null
import { vertsAt, textBox, CLOSED, NODE } from './sheet.js';
import { kindOf } from '../objects.js';
import { bulgeArc } from '../curves.js';
import { arcFields } from '../kinds/arc.js';
import { r3, LEVEL } from '../kinds/fields.js';
import { DEG } from '../geom.js';

const field = (kind, path) => kindOf(kind).fields.find((f) => f.path === path);
export const LINE_MAX = field('line', 'points').max;
const TEXT_MAX = field('text', 'text').max, HEIGHTS = field('text', 'height');

export const level = (z) => (Number.isFinite(z) && z >= LEVEL.min && z <= LEVEL.max ? r3(z) : null);
/** A drawing file cannot say "no elevation": it writes 0, so what lies at 0 all along has none. */
const lifted = (v) => (v.some((p) => p.z) ? v : v.map((p) => ({ ...p, z: null })));

/** A polyline's points as the drawing keeps them, in pieces of at most 2,000: every point rounded, none twice in a row. */
export function pieces(verts, closed) {
  const v = [];
  for (const p of verts) { const q = { x: r3(p.x), y: r3(p.y), z: level(p.z), ...(p.bulge ? { bulge: p.bulge } : {}) }, l = v[v.length - 1]; if (l && l.x === q.x && l.y === q.y) { v[v.length - 1] = { ...q, z: q.z ?? l.z }; continue; } v.push(q); }
  if (closed && v.length > 2 && v[0].x === v[v.length - 1].x && v[0].y === v[v.length - 1].y) v.pop();
  if (v.length < 2) return [];
  if (v.length <= LINE_MAX) return [{ points: v, closed: closed && v.length > 2 }];
  const all = closed ? [...v, { ...v[0], bulge: undefined }] : v, out = [];
  for (let i = 0; i < all.length - 1; i += LINE_MAX - 1) out.push({ points: all.slice(i, i + LINE_MAX), closed: false });
  return out;
}

/** An arc or a whole circle kept as a polyline's bulges, as the drawing's own arc or circle; null for anything else. */
function roundOf(v, closed) {
  if (v.length > 3 || !v[0].bulge) return null;
  if (closed) {
    if (v.length !== 2 || Math.abs(Math.abs(v[0].bulge) - 1) > 1e-6 || Math.abs(v[1].bulge - v[0].bulge) > 1e-6) return null;
    return { kind: 'circle', center: { x: r3((v[0].x + v[1].x) / 2), y: r3((v[0].y + v[1].y) / 2), z: level(v[0].z) }, radius: r3(Math.hypot(v[1].x - v[0].x, v[1].y - v[0].y) / 2) };
  }
  const arcs = v.slice(0, -1).map((p, i) => bulgeArc(p, v[i + 1], p.bulge));
  if (arcs.some((a) => !a) || (arcs.length === 2 && (Math.hypot(arcs[0].c.x - arcs[1].c.x, arcs[0].c.y - arcs[1].c.y) > 0.01 || Math.abs(arcs[0].r - arcs[1].r) > 0.01))) return null;
  return { kind: 'arc', ...arcFields({ ...arcs[0], sweep: arcs.reduce((s, a) => s + a.sweep, 0) }) };
}

export function pathObjects(S, i) {
  const flags = S.p[i * 5 + 3], closed = (flags & CLOSED) > 0, v = lifted(vertsAt(S, i));
  if (flags & NODE) return [{ kind: 'point', at: { x: r3(v[0].x), y: r3(v[0].y), z: level(v[0].z) } }];
  const round = roundOf(v, closed);
  return round ? [round] : pieces(v, closed).map((p) => ({ kind: 'line', ...p }));
}

export function textObject(t) {
  const h = Math.max(HEIGHTS.min, Math.min(HEIGHTS.max, t.h)), top = textBox(t)[3], a = t.rot * DEG;
  return { kind: 'text', at: { x: r3(top.x + h * Math.sin(a)), y: r3(top.y - h * Math.cos(a)), z: t.z ? level(t.z) : null }, text: t.lines.join('\n').slice(0, TEXT_MAX), height: r3(h), rotation: Math.round((((t.rot % 360) + 360) % 360) * 1000) / 1000 };
}
