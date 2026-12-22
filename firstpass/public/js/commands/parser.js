// The command line's words, in the manner of a CAD command line, as pure functions (tests/page/commands.test.mjs): finding a command
// by name or alias, prompt text with options in square brackets and the shortcut letters in capitals ("[Undo/eXit]"),
// matching what she types against those options, numbers ("110", "110 ft", "110'"), angles and bearings, points and the
// autocomplete list.
//
// A point (parsePoint) is typed as in the CAD original:
//   x,y or x,y,z      easting, northing and elevation    #x,y or *x,y      the same, always from 0,0
//   @dx,dy[,dz]       from the last point                @dist<angle or dist<angle   that far that way from it
//   @                 the last point itself
// An angle is degrees counterclockwise from east ("45", "45.5", "45d30'15\""), or a bearing ("N45d30'E", "S 12.5 W").
// Where a bearing is asked for (parseBearing), a plain number is degrees clockwise from north.

/** The shortcut of an option keyword: its capital letters ("eXit" gives "X", "Extents" gives "E", "pHoto" gives "H"). */
export function shortcutOf(kw) {
  const caps = String(kw).match(/[A-Z]+/g);
  return caps ? caps.join('') : String(kw).toUpperCase();
}

/** The option keyword she means by `input`, or null: its shortcut, or the start of the word at least that long. */
export function matchKeyword(keywords, input) {
  const s = String(input || '').trim().toUpperCase();
  if (!s || !keywords) return null;
  for (const kw of keywords) if (shortcutOf(kw) === s) return kw;
  for (const kw of keywords) {
    const full = kw.toUpperCase();
    if (full === s) return kw;
  }
  for (const kw of keywords) {
    const full = kw.toUpperCase();
    if (full.startsWith(s) && s.length >= shortcutOf(kw).length && full.indexOf(shortcutOf(kw)) < s.length) return kw;
  }
  return null;
}

/** A number typed at a prompt: "110", "110.5", "-3", "110ft", "110 ft", "110'". Null when it is not one. */
export function parseNumber(input) {
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*(?:ft|feet|foot|'|mph|deg|degrees?)?\s*$/i.exec(String(input ?? ''));
  return m ? Number(m[1]) : null;
}

const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)';
const DMS = "(\\d+(?:\\.\\d*)?|\\.\\d+)(?:\\s*(?:d|\\u00b0)\\s*(?:(\\d+(?:\\.\\d*)?)\\s*(?:'|\\u2032|m)?\\s*(?:(\\d+(?:\\.\\d*)?)\\s*(?:\"|\\u2033|s)?)?)?)?";
const turnOf = (d, m, s) => (m !== undefined && Number(m) >= 60) || (s !== undefined && Number(s) >= 60) ? null : Number(d) + Number(m || 0) / 60 + Number(s || 0) / 3600;

/** An angle typed at a prompt, in degrees counterclockwise from east: "45", "-30", "45d30'15\"", "N45d30'E". Null when it is none. */
export function parseAngle(input) {
  const t = String(input ?? '').trim();
  const q = new RegExp(`^([NS])\\s*${DMS}\\s*([EW])$`, 'i').exec(t);
  if (q) {
    const a = turnOf(q[2], q[3], q[4]);
    if (a === null || a > 90) return null;
    const north = /n/i.test(q[1]), east = /e/i.test(q[5]);
    return north ? (east ? 90 - a : 90 + a) : (east ? a - 90 : 270 - a) % 360;
  }
  const m = new RegExp(`^([-+])?\\s*${DMS}\\s*(?:deg|degrees?)?$`, 'i').exec(t);
  if (!m) return null;
  const a = turnOf(m[2], m[3], m[4]);
  return a === null ? null : m[1] === '-' ? -a : a;
}

const POINTS_OF_COMPASS = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };

/** A bearing typed at a prompt, in degrees clockwise from north: "89.4", "89d24'", "N89d24'E", "NE". Null when it is none. */
export function parseBearing(input) {
  const t = String(input ?? '').trim(), named = POINTS_OF_COMPASS[t.toUpperCase()];
  if (named !== undefined) return named;
  const a = parseAngle(t);
  if (a === null) return null;
  const b = ((/^[NS]/i.test(t) ? 90 - a : a) % 360 + 360) % 360;
  return Math.round(b * 1e6) / 1e6 % 360;
}

/** A pair this large is a place in the state plane, never a step from the last point. */
export const PLACE_FT = 100000;

/**
 * A point typed at a prompt (see the head of this file), or null when it is not one. base: the point it is measured
 * from. relative: a plain x,y is a step from base, as with Dynamic Input on, unless both numbers are state plane size.
 */
export function parsePoint(input, base = null, { relative = false } = {}) {
  const t = String(input ?? '').trim();
  if (t === '@') return base ? { x: base.x, y: base.y, ...(Number.isFinite(base.z) ? { z: base.z } : {}) } : null;
  const polar = /^(@|#|\*)?\s*([^<,]+)<([^,]+)(?:,(.+))?$/.exec(t);
  if (polar) {
    const d = parseNumber(polar[2]), a = parseAngle(polar[3]), z = polar[4] === undefined ? 0 : parseNumber(polar[4]);
    const from = polar[1] === '#' || polar[1] === '*' ? { x: 0, y: 0 } : base;
    if (d === null || a === null || z === null || !from) return null;
    const r = (a * Math.PI) / 180, k = ((a % 360) + 360) % 360;
    // Along an axis exactly, so 100<90 goes straight north.
    const c = k === 90 || k === 270 ? 0 : Math.cos(r), s = k === 0 || k === 180 ? 0 : Math.sin(r);
    return { x: from.x + d * c, y: from.y + d * s, ...(polar[4] !== undefined ? { z: (Number.isFinite(from.z) ? from.z : 0) + z } : {}) };
  }
  const m = new RegExp(`^(@|#|\\*)?\\s*(${NUM})\\s*,\\s*(${NUM})(?:\\s*,\\s*(${NUM}))?$`).exec(t);
  if (!m) return null;
  const a = Number(m[2]), b = Number(m[3]), z = m[4] === undefined ? null : Number(m[4]);
  const step = m[1] === '@' || (!m[1] && relative && !!base && !(Math.abs(a) >= PLACE_FT && Math.abs(b) >= PLACE_FT));
  if (!step) return z === null ? { x: a, y: b } : { x: a, y: b, z };
  if (!base) return null;
  const out = { x: base.x + a, y: base.y + b };
  if (z !== null) out.z = Number.isFinite(base.z) ? base.z + z : z;
  return out;
}

/** A default value as the prompt shows it: a number with so many decimals, or 'trim' for only the ones it has (four at most). */
export function showDefault(v, decimals = 2) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return decimals === 'trim' ? String(Math.round(v * 1e4) / 1e4) : v.toFixed(decimals);
  return String(v);
}

/** The prompt line: "Specify inscribed circle diameter <130.00>:" or "Enter an option [Extents/Window] <Extents>:". */
export function formatPrompt({ text, keywords = [], def = null, join = ' or ', decimals = 2 } = {}) {
  const opts = keywords.length ? `${join}[${keywords.join('/')}]` : '';
  const d = showDefault(def, decimals);
  return `${text}${opts}${d !== null ? ` <${d}>` : ''}:`;
}

/** The command named by `word` (its name or an alias, any case), or null. */
export function findCommand(list, word) {
  const w = String(word || '').trim().toUpperCase();
  if (!w) return null;
  return list.find((c) => c.name === w) || list.find((c) => (c.aliases || []).includes(w)) || null;
}

/**
 * The autocomplete list for what she has typed: commands whose name or an alias starts with it, an exact name or
 * alias first, then by name. [{ name, via, description }] where via is the alias that matched (or the name).
 */
export function suggest(list, typed, max = 8) {
  const w = String(typed || '').trim().toUpperCase();
  if (!w || /\s/.test(w)) return [];
  const out = [];
  for (const c of list) {
    if (c.hidden) continue;
    const words = [c.name, ...(c.aliases || [])];
    const via = words.find((x) => x === w) || words.find((x) => x.startsWith(w));
    if (via) out.push({ name: c.name, via, description: c.description || '', exact: via === w });
  }
  out.sort((a, b) => (b.exact - a.exact) || (a.name.length - b.name.length) || a.name.localeCompare(b.name));
  return out.slice(0, max);
}

/** Splits a typed line into words; a space ends a word as Enter does, as on a CAD command line. */
export function words(line) {
  return String(line || '').trim().split(/\s+/).filter(Boolean);
}

const fold = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The id of the item she named, or null: its id or its whole name in any case (spaces counted once), else the one
 * name that starts with what she typed. A start never ends inside a number, so "Point 1" is never "Point 10".
 * items: [{ id, name }].
 */
export function nameMatch(items, text) {
  const t = fold(text);
  if (!t || !items || !items.length) return null;
  const byId = items.find((x) => fold(x.id) === t) || items.find((x) => fold(x.name) === t);
  if (byId) return byId.id;
  const starts = items.filter((x) => { const n = fold(x.name); return n.startsWith(t) && !(/\d$/.test(t) && /^\d/.test(n.slice(t.length))); });
  return starts.length === 1 ? starts[0].id : null;
}

/** Whether a name goes on past what she typed with a space ("Point" of "Point 1"): a space there is part of the name. */
export function nameGoesOn(names, text) {
  const t = fold(text);
  return !!t && (names || []).some((n) => fold(n).startsWith(`${t} `));
}

/**
 * How many of the words typed name one thing, for a prompt that takes a name ("Point 1", "North leg"): the longest run
 * from the first word that find(text) knows, else 1, so no part of a name answers the next prompt.
 */
export function nameWords(ws, find) {
  for (let k = ws.length; k > 1; k--) if (find && find(ws.slice(0, k).join(' '))) return k;
  return Math.min(1, ws.length);
}
