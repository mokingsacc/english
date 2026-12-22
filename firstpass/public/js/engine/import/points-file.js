// Reads a point file as surveys and the CAD original write them: one point a line, its number, northing, easting,
// elevation and description in some order, between commas, tabs, semicolons or spaces. The order and what stands between
// the values are worked out from the values themselves (which column is a northing shows in its size, and in how near the
// points then lie to the roundabout) and can be told instead. Pure.
//   readPoints(text, { near?, format?, delimiter? }) -> { ok, error?, format, delimiter, formats, rows, skipped, header }
//     rows      [{ number: '101' | null, x, y, z: number | null, description }] in the file's order
//     formats   the formats the file could be in, the likeliest first: [{ id, label }]
//     skipped   [{ line, text }] the lines that hold no point in this format; header: the first line when it is column names
//   A format's letters are its columns: P point number, N northing, E easting, Z elevation, D description (the rest).
import { COORD, LEVEL } from '../kinds/fields.js';

export const POINT_FORMATS = ['PNEZD', 'PENZD', 'PNEZ', 'PENZ', 'NEZD', 'ENZD', 'NEZ', 'ENZ', 'PNED', 'PEND', 'PNE', 'PEN', 'NE', 'EN'];
export const DELIMITERS = [{ id: ',', word: 'comma' }, { id: '\t', word: 'tab' }, { id: ';', word: 'semicolon' }, { id: ' ', word: 'space' }];
export const formatLabel = (id, delimiter) => `${id} (${(DELIMITERS.find((d) => d.id === delimiter) || DELIMITERS[0]).word} delimited)`;
export const POINT_FILE_MAX = 200000;   // points read from one file

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const isNum = (t) => NUMBER.test(t);
const COMMENT = /^\s*(#|\/\/|;;|!|\*)/;

/** A line's values: between the delimiters, quotes taken off; with spaces, runs of them count once. */
function split(line, delimiter) {
  if (delimiter === ' ') return line.trim().split(/\s+/);
  if (!line.includes('"')) return line.split(delimiter).map((t) => t.trim());
  const out = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += c; }
    else if (c === '"' && !cur.trim()) { quoted = true; cur = ''; } else if (c === delimiter) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };

/** The delimiter most lines agree on: the one that gives at least two numbers on the most lines. */
function delimiterOf(lines) {
  let best = null;
  for (const d of DELIMITERS) {
    let good = 0;
    for (const l of lines) if (split(l, d.id).filter(isNum).length >= 2) good++;
    // A line with commas also splits at its spaces when a space follows each comma: the first that does as well wins.
    if (!best || good > best.good) best = { id: d.id, good };
  }
  return best && best.good ? best.id : ',';
}

/** California's state plane feet: every zone has the same false origin, so an easting and a northing cannot be mixed up. */
const inState = (x, y) => x > 5_500_000 && x < 7_700_000 && y > 1_500_000 && y < 2_900_000;

/** How likely a format is for these rows, or -1 when they are not in it. */
function scoreOf(id, rows, near) {
  const at = (c) => id.indexOf(c), n = rows.length, need = id.replace('D', '').length;
  const fits = rows.filter((r) => r.length >= need && ['N', 'E', 'Z'].every((c) => at(c) < 0 || isNum(r[at(c)])));
  if (fits.length < Math.max(1, 0.5 * n)) return -1;
  const col = (c) => fits.map((r) => Number(r[at(c)])), x = median(col('E')), y = median(col('N'));
  let s = fits.length / n;
  const d = near ? Math.hypot(x - near.x, y - near.y) : Infinity;
  s += d < 100_000 ? 4 : inState(x, y) ? 3 : inState(y, x) || (near && Math.hypot(y - near.x, x - near.y) < 100_000) ? -3 : 0;
  if (at('Z') >= 0) { const z = median(col('Z')); s += z > -500 && z < 15000 ? 1.2 : -3; }
  const first = fits.map((r) => r[0]), whole = first.filter((t) => /^\d{1,9}$/.test(t)).length / fits.length, unique = new Set(first).size / fits.length;
  const numbered = whole > 0.9 && unique > 0.95;
  if (id[0] === 'P') s += numbered ? 1 : unique > 0.95 ? 0.4 : -1.5;
  else if (numbered && Math.abs(median(first.map(Number))) < 1_000_000) s -= 1.5;
  // Every number of the line used, and words left over only where the format has a description.
  const cols = median(fits.map((r) => r.length)), words = median(fits.map((r) => r.slice(need).filter((t) => t && !isNum(t)).length)), more = median(fits.map((r) => r.slice(need).filter(isNum).length));
  s += (id.endsWith('D') ? (cols > need ? 0.5 : -0.4) : cols > need ? -0.8 : 0.3) - (more && !words ? 0.8 : 0);
  return s - POINT_FORMATS.indexOf(id) * 0.01;
}

export function readPoints(text, { near = null, format = null, delimiter = null } = {}) {
  const lines = String(text ?? '').replace(/^\ufeff/, '').split(/\r\n|\n|\r/), full = [];
  lines.forEach((t, i) => { if (t.trim() && !COMMENT.test(t)) full.push({ line: i + 1, text: t }); });
  if (!full.length) return { ok: false, error: 'The file has no points in it.', rows: [], formats: [], skipped: [] };
  const some = full.slice(0, 300), d = delimiter || delimiterOf(some.map((l) => l.text));
  const cut = some.map((l) => split(l.text, d)), ranked = POINT_FORMATS.map((id) => ({ id, s: scoreOf(id, cut, near) })).filter((f) => f.s > -1).sort((a, b) => b.s - a.s);
  const formats = ranked.map((f) => ({ id: f.id, label: formatLabel(f.id, d) }));
  const id = format && POINT_FORMATS.includes(format) ? format : ranked.length ? ranked[0].id : null;
  if (!id) return { ok: false, error: 'First Pass cannot find a northing and an easting on the lines of this file. Each line should be a point, such as 101,1987300.50,6638900.25,314.2,EP.', rows: [], formats, delimiter: d, skipped: full.slice(0, 5) };
  const at = (c) => id.indexOf(c), P = at('P'), N = at('N'), E = at('E'), Z = at('Z'), D = at('D'), need = id.replace('D', '').length;
  const rows = [], skipped = [];
  let header = null;
  for (const l of full) {
    if (rows.length >= POINT_FILE_MAX) return { ok: false, error: `The file has more than ${POINT_FILE_MAX.toLocaleString('en-US')} points, which is more than First Pass reads.`, rows: [], formats, delimiter: d, skipped };
    const v = split(l.text, d), x = isNum(v[E] ?? '') ? Number(v[E]) : NaN, y = isNum(v[N] ?? '') ? Number(v[N]) : NaN;
    if (!(x >= COORD.min && x <= COORD.max && y >= COORD.min && y <= COORD.max)) {
      if (!rows.length && !skipped.length && !v.some(isNum)) header = l.text.trim(); else skipped.push(l);
      continue;
    }
    // An elevation that is missing, not a number, or the -99999 some programs write for none.
    const z = Z >= 0 && isNum(v[Z] ?? '') ? Number(v[Z]) : null;
    rows.push({ number: P >= 0 ? (v[P] || null) : null, x, y, z: z !== null && z >= LEVEL.min && z <= LEVEL.max ? z : null, description: D >= 0 ? v.slice(need).join(d === ' ' ? ' ' : `${d} `).trim().replace(/[\s,;]+$/, '') : '' });
  }
  if (!rows.length) return { ok: false, error: `No line of the file reads as ${formatLabel(id, d)}.`, format: id, delimiter: d, rows, formats, skipped, header };
  return { ok: true, format: id, delimiter: d, formats, rows, skipped, header };
}
