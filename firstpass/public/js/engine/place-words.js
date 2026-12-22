// What she types for a place: a latitude and longitude as Google Maps copies them, a street address, or two roads that
// cross. Pure; the page (SITE, SITEDATA), the server and the connector read a place with the same words.
//   parseLatLon('34.0522, -118.2437')                       { lat, lon }, { lat } when only one number came, or null
//   parsePlace('Lake Wohlford Rd & Oak Hill Dr, Escondido')  { kind: 'roads', roads: [a, b], city: 'Escondido' | null }
//   parsePlace('1600 Main St, Vista')                       { kind: 'address', address }    a pair of numbers: { kind: 'point', lat, lon }
//   roadKey('N Lake Wohlford Road')                         { base: 'LAKE WOHLFORD', type: 'RD', dir: 'N', said: 'Lake Wohlford' }
//   spellings(key)                                          the ways a map may spell its base name, in the capitals maps use

/**
 * A latitude and longitude from what she typed or pasted: {lat, lon}, {lat} when only one number came (the longitude
 * may follow as the next word), or null. Hemisphere letters set the sign and say which is which.
 */
export function parseLatLon(text) {
  const s = String(text ?? '').toUpperCase().replace(/[’′]/g, "'").replace(/[”″]/g, '"');
  const re = /(-?\d+(?:\.\d+)?)\s*°?\s*(?:(\d+(?:\.\d+)?)\s*'\s*)?(?:(\d+(?:\.\d+)?)\s*"\s*)?([NSEW])?/g;
  const vals = [];
  for (const m of s.matchAll(re)) {
    const deg = Number(m[1]);
    let v = Math.abs(deg) + (m[2] ? Number(m[2]) / 60 : 0) + (m[3] ? Number(m[3]) / 3600 : 0);
    if (m[1].startsWith('-') || m[4] === 'S' || m[4] === 'W') v = -v;
    vals.push({ v, axis: m[4] === 'N' || m[4] === 'S' ? 'lat' : m[4] === 'E' || m[4] === 'W' ? 'lon' : null });
  }
  if (!vals.length || vals.length > 2) return null;
  if (vals.length === 1) return vals[0].axis === 'lon' ? null : { lat: vals[0].v };
  const [a, b] = vals;
  if (a.axis === 'lon' || b.axis === 'lat') return { lat: b.v, lon: a.v };
  return { lat: a.v, lon: b.v };
}

// Each kind of street with the ways it is written; the first is the short form the maps use.
const TYPES = 'ST STREET STR|AVE AVENUE AV|RD ROAD|DR DRIVE DRV|BLVD BOULEVARD BL|LN LANE|WAY WY|CT COURT|PL PLACE|PKWY PARKWAY PKY|HWY HIGHWAY|CIR CIRCLE|TER TERRACE|TRL TRAIL TR|EXPY EXPRESSWAY|FWY FREEWAY|ALY ALLEY|LOOP|PATH|ROW|RUN|PASS|GRADE GRD|CV COVE|SQ SQUARE|XING CROSSING|RTE ROUTE|HTS HEIGHTS|GLN GLEN|RDG RIDGE';
const TYPE = new Map(TYPES.split('|').flatMap((t) => { const w = t.split(' '); return w.map((x) => [x, w[0]]); }));
const DIR = new Map('N NORTH|S SOUTH|E EAST|W WEST|NE NORTHEAST|NW NORTHWEST|SE SOUTHEAST|SW SOUTHWEST'.split('|').flatMap((t) => { const [a, b] = t.split(' '); return [[a, a], [b, a]]; }));
/** Words that stand before the number of a numbered road: State Rte 78, Co Hwy S6, I-15, US 101. */
const BEFORE = new Set('STATE US U S CA CAL CALIFORNIA COUNTY CO INTERSTATE I SR CR SH HWY HIGHWAY RTE ROUTE RD ROAD AVE AVENUE OLD'.split(' '));
const ROUTE = new Set('STATE US U S CA CAL CALIFORNIA INTERSTATE I SR CR SH HWY HIGHWAY RTE ROUTE'.split(' '));
const ORDINAL = new Map('FIRST 1ST|SECOND 2ND|THIRD 3RD|FOURTH 4TH|FIFTH 5TH|SIXTH 6TH|SEVENTH 7TH|EIGHTH 8TH|NINTH 9TH|TENTH 10TH'.split('|').map((t) => t.split(' ')));
/** Words the maps write both ways. */
const SWAPS = [['MOUNT', 'MT'], ['SAINT', 'ST'], ['FORT', 'FT']];
/** First words that a map keeps apart from the name itself. */
const APART = new Set('VIA CAMINO CALLE AVENIDA PASEO CORTE PLAZA PLACITA RUE OLD'.split(' '));
const SMALL = new Set('de del la las los el y of the and'.split(' '));

/** The parts of a road's name, so "North Lake Wohlford Road" and "N Lake Wohlford Rd" are one road. */
export function roadKey(name) {
  let said = String(name ?? '').replace(/\./g, '').replace(/[’`]/g, "'").replace(/[^A-Za-z0-9']+/g, ' ').trim().split(' ').filter(Boolean);
  const up = (w) => w.toUpperCase().replace(/'/g, '');
  let type = null, dir = null;
  // A number with nothing but words such as "State Rte" before it (and "Bus" after it).
  const num = said.findIndex((w) => /^[A-Za-z]?\d+[A-Za-z]?$/.test(w));
  if (num > 0 && said.slice(0, num).every((w) => BEFORE.has(up(w)) || DIR.has(up(w)))) {
    const words = said.slice(0, num).map(up);
    return { base: up(said[num]), type: words.some((w) => ROUTE.has(w)) ? 'RTE' : TYPE.get(words[words.length - 1]) || null, dir: null, said: said[num].toUpperCase() };
  }
  const only = (list) => list.length === 1 || list.every((w, i) => i === 0 || TYPE.has(up(w)));
  if (said.length > 1 && DIR.has(up(said[0])) && !only(said)) dir = DIR.get(up(said.shift()));
  if (said.length > 2 && DIR.has(up(said[said.length - 1]))) dir = DIR.get(up(said.pop()));
  if (said.length > 1 && TYPE.has(up(said[said.length - 1]))) type = TYPE.get(up(said.pop()));
  said = said.map((w) => ORDINAL.get(up(w)) || w);
  const base = said.map(up).map((w) => { const s = SWAPS.find((q) => q[0] === w); return s ? s[1] : w; }).join(' ');
  return { base, type, dir, said: said.join(' ') };
}

const title = (w, i, small) => {
  const l = w.toLowerCase();
  if (small && i && SMALL.has(l)) return l;
  if (/^\d/.test(l)) return l;
  const t = l.charAt(0).toUpperCase() + l.slice(1);
  return /^o'./.test(l) ? `O'${l.charAt(2).toUpperCase()}${l.slice(3)}` : t;
};

/** The ways a map may write a road's base name: "Mount Vernon" and "Mt Vernon", "del Norte" and "Del Norte", with and without a first "Via". */
export function spellings(key) {
  const words = key.said.split(' '), lists = [words];
  for (const [a, b] of SWAPS) for (const [from, to] of [[a, b], [b, a]]) if (words.some((w) => w.toUpperCase() === from)) lists.push(words.map((w) => (w.toUpperCase() === from ? to : w)));
  for (const l of lists.slice()) if (l.length > 1 && APART.has(l[0].toUpperCase())) lists.push(l.slice(1));
  const out = new Set();
  for (const l of lists) {
    for (const small of [true, false]) out.add(l.map((w, i) => title(w, i, small)).join(' '));
    // A small word may stand first when a word before it was set apart: Camino | del Norte.
    if (SMALL.has(l[0].toLowerCase())) out.add([l[0].toLowerCase(), ...l.slice(1).map((w) => title(w, 1, true))].join(' '));
    if (l.some((w) => /^mc.{2}/i.test(w))) out.add(l.map((w, i) => (/^mc.{2}/i.test(w) ? `Mc${w.charAt(2).toUpperCase()}${w.slice(3).toLowerCase()}` : title(w, i, true))).join(' '));
    if (/^[A-Za-z]\d/.test(l[l.length - 1])) out.add(l.map((w, i) => (i === l.length - 1 ? w.toUpperCase() : title(w, i, true))).join(' '));
  }
  return [...out];
}

const isRoad = (s) => { const w = s.trim().split(/\s+/); return w.length > 1 && (TYPE.has(w[w.length - 1].toUpperCase().replace(/\./g, '')) || (BEFORE.has(w[0].toUpperCase().replace(/\./g, '')) && /\d/.test(s))); };
/** The city of "Escondido, CA 92025": null for nothing but a state or a ZIP code. */
const cityOf = (parts) => parts.map((p) => p.replace(/\b\d{5}(-\d{4})?\b/g, '').replace(/^\s*(ca|calif|california|usa|us)\.?\s*$/i, '').replace(/\s+(ca|calif|california)\.?\s*$/i, '').trim()).find(Boolean) || null;

export function parsePlace(text) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (/\d/.test(s) && /^[\d\s.,°'"′″’”+\-NSEWnsew]+$/.test(s)) {
    const p = parseLatLon(s);
    return p ? { kind: 'point', ...p } : null;
  }
  const parts = s.split(',').map((p) => p.trim()).filter(Boolean), numbered = /^\d+[a-z]?\s+\S/i.test(s);
  const pair = parts[0].split(/\s*[&@/]\s*/).length === 2 ? parts[0].split(/\s*[&@/]\s*/) : numbered ? null : parts[0].split(/\s+(?:and|at|x)\s+/i);
  if (pair && pair.length === 2 && pair.every((p) => p.trim())) return { kind: 'roads', roads: pair.map((p) => p.trim()), city: cityOf(parts.slice(1)) };
  if (!numbered && parts.length > 1 && isRoad(parts[0]) && isRoad(parts[1])) return { kind: 'roads', roads: parts.slice(0, 2), city: cityOf(parts.slice(2)) };
  return { kind: 'address', address: s };
}
