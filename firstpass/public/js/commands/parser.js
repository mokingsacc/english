// The command line's words, in the manner of a CAD command line, as pure functions (tests/page/commands.test.mjs): finding a command
// by name or alias, prompt text with options in square brackets and the shortcut letters in capitals ("[Undo/eXit]"),
// matching what she types against those options, numbers ("110", "110 ft", "110'"), points ("x,y" for easting and
// northing, "@dx,dy" from the last point) and the autocomplete list.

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

/** A point typed at a prompt: "x,y" (easting, northing), "x,y,z" (and level), or "@dx,dy" (from `base`). Null when it is not one. */
export function parsePoint(input, base) {
  const N = '([-+]?(?:\\d+\\.?\\d*|\\.\\d+))';
  const m = new RegExp(`^\\s*(@)?\\s*${N}\\s*,\\s*${N}(?:\\s*,\\s*${N})?\\s*$`).exec(String(input ?? ''));
  if (!m) return null;
  const a = Number(m[2]), b = Number(m[3]);
  // A third number is the level: "6012345.5,2110340.25,104.5" (relative to the last point's level after @).
  const z = m[4] === undefined ? null : Number(m[4]);
  if (m[1]) {
    if (!base) return null;
    const out = { x: base.x + a, y: base.y + b };
    if (z !== null) out.z = Number.isFinite(base.z) ? base.z + z : z;
    return out;
  }
  return z === null ? { x: a, y: b } : { x: a, y: b, z };
}

/** A default value as the prompt shows it: two decimals for numbers. */
export function showDefault(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v.toFixed(2);
  return String(v);
}

/** The prompt line: "Specify inscribed circle diameter <130.00>:" or "Enter an option [Extents/Window] <Extents>:". */
export function formatPrompt({ text, keywords = [], def = null, join = ' or ' } = {}) {
  const opts = keywords.length ? `${join}[${keywords.join('/')}]` : '';
  const d = showDefault(def);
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
