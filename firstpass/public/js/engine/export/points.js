// The points as a file a survey or the CAD original's point import reads, one a line: number, northing, easting, elevation,
// description (PNEZD, comma delimited), or the same in another order. Two sorts go in: her own points under their numbers, and
// the layout points of the roundabout, numbered from the next thousand: the center, and for each leg where its entry and
// exit curbs begin and end curving, its splitter island's nose and its corners at the circle, and the outer ends of its
// curbs, each at the level of the finished surface there (left empty when there is no ground to set it on). Pure.
//   toPoints(result, { objects, points: { which: 'all' | 'layout' | 'mine', format: 'PNEZD' }, notes }) -> text
//   layoutPoints(result) -> [{ x, y, z: number | null, description }]     POINT_ORDERS: the formats, by their columns
//   checkPoints(text) -> { ok, problems, counts: { points } }              pointsRefusal(result, objects, which?) -> null | a sentence
import { sample } from '../tin.js';
import { nearestOn } from '../edit.js';
import { whole } from '../format.js';

export const POINT_ORDERS = ['PNEZD', 'PENZD', 'NEZ', 'ENZ'];   // P number, N northing, E easting, Z elevation, D description
const ON_LINE = 0.25;   // ft: a layout point this near an edge of the finished surface takes the edge's own level
const EDGES = new Set(['gutter', 'splitter', 'apron', 'island']);
const SPOTS = [
  ['T1', 'ENTRY CURB PC'], ['T2', 'ENTRY CURB PT'], ['T1x', 'EXIT CURB PT'], ['T2x', 'EXIT CURB PC'], ['nose', 'SPLITTER NOSE'], ['Se', 'SPLITTER ENTRY CORNER'], ['Sx', 'SPLITTER EXIT CORNER'], ['F', 'ENTRY CURB BEGIN'], ['Fx', 'EXIT CURB END'],
];

const refuse = (text) => Object.assign(new Error(text), { refused: true });
const mine = (objects) => (objects || []).filter((o) => o && o.kind === 'point' && o.at);

/** The level of the finished surface at a layout point: of the edge it lies on, else of the surface; null with no ground. */
function levelAt(D, p) {
  if (!D || !D.placed) return null;
  let best = null;
  for (const l of D.lines) {
    if (!EDGES.has(l.what)) continue;
    for (let i = 0; i < l.pts.length - (l.closed ? 0 : 1); i++) {
      const a = l.pts[i], b = l.pts[(i + 1) % l.pts.length];
      if (Math.min(a.x, b.x) > p.x + ON_LINE || Math.max(a.x, b.x) < p.x - ON_LINE || Math.min(a.y, b.y) > p.y + ON_LINE || Math.max(a.y, b.y) < p.y - ON_LINE) continue;
      const q = nearestOn({ type: 'line', a, b }, p);
      if (q.d < (best ? best.d : ON_LINE)) best = { d: q.d, z: a.z + (b.z - a.z) * (Math.hypot(q.x - a.x, q.y - a.y) / (Math.hypot(b.x - a.x, b.y - a.y) || 1)) };
    }
  }
  return best ? best.z : sample(D.mesh, p.x, p.y);
}

export function layoutPoints(result) {
  if (!result || !result.ok) return [];
  const G = result.geometry, D = result.grading || null, out = [];
  const put = (p, description) => { if (p) { const z = levelAt(D, p); out.push({ x: p.x, y: p.y, z: z === null || z === undefined ? null : z, description }); } };
  put(G.center, 'CENTER');
  for (const L of G.legs) for (const [key, word] of SPOTS) put(L[key], `${L.name.toUpperCase()} ${word}`);
  return out;
}

export function pointsRefusal(result, objects, which = 'all') {
  const design = which !== 'mine' && result && result.ok, own = which !== 'layout' && mine(objects).length > 0;
  if (design || own) return null;
  if (which === 'mine') return 'There are no points in this drawing.';
  return result && !result.ok ? `This option cannot be built, so there is no point of it to save${which === 'all' ? ', and the drawing has none of its own' : ''}.` : 'There is no roundabout to take points from.';
}

const text = (s) => String(s || '').replace(/[,\r\n\t"]+/g, ' ').replace(/ +/g, ' ').trim();
const num = (v, d) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d);

export function toPoints(result, { objects = [], points: { which = 'all', format = 'PNEZD' } = {}, notes = null } = {}) {
  const nothing = pointsRefusal(result, objects, which);
  if (nothing) throw refuse(nothing);
  const say = (t) => { if (Array.isArray(notes)) notes.push(t); };
  const own = which === 'layout' ? [] : mine(objects).map((o) => ({ number: Number(/\d+$/.exec(o.id)[0]), x: o.at.x, y: o.at.y, z: o.at.z ?? null, description: o.description || '' })).sort((a, b) => a.number - b.number);
  const design = which === 'mine' ? [] : layoutPoints(result), first = (Math.floor(own.reduce((m, p) => Math.max(m, p.number), 0) / 1000) + 1) * 1000 + 1;
  const all = [...own, ...design.map((p, i) => ({ ...p, number: first + i }))];
  if (which !== 'mine' && result && !result.ok) say('This option cannot be built, so only your own points are in the file.');
  if (design.length) say(`${whole(design.length)} layout points of the roundabout are numbered ${first} to ${first + design.length - 1}.${design.every((p) => p.z === null) ? ' They have no elevation, because there is no ground under it.' : ''}`);
  const cell = { P: (p) => String(p.number), N: (p) => num(p.y, 4), E: (p) => num(p.x, 4), Z: (p) => (p.z === null ? '' : num(p.z, 3)), D: (p) => text(p.description) };
  return `${all.map((p) => [...format].map((c) => cell[c](p)).join(',')).join('\r\n')}\r\n`;
}

const FINITE = /^-?\d+(\.\d+)?$/;
export function checkPoints(file) {
  const problems = [], lines = String(file || '').split('\r\n'), seen = new Set();
  if (lines.pop() !== '') problems.push('The last line is not finished.');
  if (!lines.length) problems.push('The file holds no point.');
  // Every line has the same columns: five with a number and a description, three without.
  const wide = (lines[0] || '').split(',').length, named = wide === 5;
  if (wide !== 5 && wide !== 3) problems.push('The first line has neither three nor five values.');
  lines.forEach((l, i) => {
    const v = l.split(','), at = named ? v.slice(1, 4) : v;
    if (v.length !== wide || !FINITE.test(at[0]) || !FINITE.test(at[1]) || (at[2] !== '' && !FINITE.test(at[2]))) { if (problems.length < 5) problems.push(`Line ${i + 1} is not a point.`); return; }
    if (named && (!/^\d+$/.test(v[0]) || seen.has(v[0]))) { if (problems.length < 5) problems.push(`The number ${v[0]} is used twice.`); return; }
    seen.add(v[0]);
  });
  return { ok: !problems.length, problems, counts: { points: lines.length } };
}

/** The export part (export/index.js lists it). */
export default {
  id: 'points',
  label: 'point file',
  ext: 'txt',
  mime: 'text/plain',
  keyword: 'Points',
  how: 'Import it as points from a file, in the format PNEZD (comma delimited).',
  build: toPoints,
  check: checkPoints,
  refusal: pointsRefusal,
};
