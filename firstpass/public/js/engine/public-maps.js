// The public maps a site can start from: what is asked of each, and what its answer holds. All are free services of the US
// government: the Geological Survey's elevations (3D Elevation Program, from lidar), the Census Bureau's road center lines
// (TIGER) and its address search. Pure: the server does the asking (src/worker/api/maps.js); the page and the connector read
// the answers with the same code. q is a square of the ground: { epsg, x, y, side } in state plane feet, x and y its middle.
//   groundGrid(side, most?)            how many points a side of the square has: 10 ft apart where that many are allowed
//   groundUrl(q), readGround(bytes, q) with q.n points a side: { ok, pts: [x, y, z, ...], low, high, missing } | { ok: false, error }
//   roadsUrl(q), readRoads(answer, q)  [{ name, kind, route, pts: [{ x, y }] }]: the pieces of one road joined, cut at the square,
//                                      each road once where it has two names. The best known first
//   addressUrl(text), readAddress(answer)          [{ lat, lon, name, city }] in California
//   cityUrls(name), readCity(answers)              the box round a city or town of California, in degrees, or null
//   cityAtUrls({ lat, lon }), readCityAt(answers)  the city or town a place lies in, or null
//   crossingUrls(roads, { box, exact })            the pieces of two roads, by name; readPieces(answers) -> { pieces, more }
//   crossingsOf(pieces, a, b)                      { missing: [names not found], places: [{ lat, lon, a, b }] }
import { roadKey, spellings } from './place-words.js';
import { crossings } from './roundabout/from-roads.js';

export const GROUND = { usual: 1200, min: 400, max: 4000, most: 201, credit: 'USGS National Map 3D Elevation Program (3DEP)' };
export const ROADS_CREDIT = 'US Census Bureau TIGER';
export const PIECES_MAX = 200;     // pieces of two roads asked for at once: more, and the names are common ones
const ELEVATION = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';
const CENSUS = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb';
const GEOCODER = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress';
const ROAD_LAYERS = [2, 6, 8];     // primary, secondary and local roads
const CITY_LAYERS = [4, 5];        // incorporated places, and the towns the Census counts that are not
const CALIFORNIA = '-124.6,32.4,-114.0,42.1';
const ROUND_CITY = 0.04;           // degrees, 2 or 3 miles: people name the nearest city for a road just outside it
const FT = 3937 / 1200;            // US survey feet in a meter
const HIGHEST_M = 9000;

const address = (base, q) => `${base}?${Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
const n2 = (v) => v.toFixed(2);

// ---- the ground

export const groundGrid = (side, most = GROUND.most) => Math.max(3, Math.min(most, Math.round(side / 10) + 1));

export function groundUrl({ epsg, x, y, side, n }) {
  // The service gives the middle of each cell, so the box is half a cell wider and the outer points lie on the square itself.
  const half = side / 2 + side / (n - 1) / 2;
  return address(ELEVATION, { bbox: [x - half, y - half, x + half, y + half].map(n2).join(','), bboxSR: epsg, imageSR: epsg, size: `${n},${n}`, pixelType: 'F32', interpolation: 'RSP_BilinearInterpolation', format: 'bsq', f: 'image' });
}

/** The elevations: 32 bit floats in meters, row by row from the north, then one bit for each that says whether it is known. */
export function readGround(bytes, { x, y, side, n }) {
  const need = n * n * 4;
  if (!bytes || bytes.byteLength < need) return { ok: false, error: 'The elevations did not come through whole.' };
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), view = new DataView(u.buffer, u.byteOffset, u.byteLength);
  const step = side / (n - 1), known = u.byteLength >= need + Math.ceil((n * n) / 8), pts = [];
  let low = Infinity, high = -Infinity, missing = 0;
  for (let r = 0, i = 0; r < n; r++) for (let c = 0; c < n; c++, i++) {
    const m = view.getFloat32(i * 4, true), there = !known || (u[need + (i >> 3)] >> (7 - (i & 7))) & 1;
    if (!there || !Number.isFinite(m) || Math.abs(m) > HIGHEST_M) { missing++; continue; }
    const z = Math.round(m * FT * 1000) / 1000;
    if (z < low) low = z;
    if (z > high) high = z;
    pts.push(Math.round((x - side / 2 + c * step) * 1000) / 1000, Math.round((y + side / 2 - r * step) * 1000) / 1000, z);
  }
  if (pts.length < 9) return { ok: false, error: 'There are no elevations for that place.' };
  if (low === 0 && high === 0) return { ok: false, error: 'That place is in the sea.' };
  return { ok: true, pts, low, high, missing };
}

// ---- the roads

export function roadsUrl({ epsg, x, y, side }) {
  const h = side / 2, box = [x - h, y - h, x + h, y + h].map(n2).join(',');
  return address(`${CENSUS}/Transportation/MapServer/identify`, { geometry: box, geometryType: 'esriGeometryEnvelope', sr: epsg, layers: `all:${ROAD_LAYERS.join(',')}`, tolerance: 0, mapExtent: box, imageDisplay: '600,600,96', returnGeometry: true, geometryPrecision: 2, maxAllowableOffset: 0.25, f: 'json' });
}

/** What a road with no name of its own is called, by the Census Bureau's feature class. */
const CLASS = { S1100: 'Freeway', S1200: 'Highway', S1500: 'Dirt road', S1630: 'Ramp', S1640: 'Service road', S1730: 'Alley', S1740: 'Private road', S1780: 'Parking lot road' };
const text = (v) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return /^null$/i.test(s) ? '' : s; };
const MEET = 1.5;   // ft: ends closer than this are one place
const COVER = 6;    // ft: a line this close to another all along is the same road under another name

const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
/** How far a way out of p turns from the way in: 0 straight on. */
function turnAt(before, p, after) {
  const ax = p.x - before.x, ay = p.y - before.y, bx = after.x - p.x, by = after.y - p.y;
  return Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
}
/** Pieces that go on from one another end to end, as fewer lines: at a fork the straighter way goes first. */
function joined(pieces) {
  const list = pieces.map((p) => p.slice());
  for (;;) {
    let best = null;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) for (const fi of [false, true]) for (const fj of [false, true]) {
      const A = list[i], B = list[j], end = fi ? A[0] : A[A.length - 1], start = fj ? B[B.length - 1] : B[0];
      if (gap(end, start) > MEET) continue;
      const turn = turnAt(fi ? A[1] : A[A.length - 2], end, fj ? B[B.length - 2] : B[1]);
      if (turn < Math.PI / 2 && (!best || turn < best.turn)) best = { i, j, fi, fj, turn };
    }
    if (!best) return list;
    const A = best.fi ? list[best.i].slice().reverse() : list[best.i], B = best.fj ? list[best.j].slice().reverse() : list[best.j];
    list.splice(best.j, 1);
    list[best.i] = [...A, ...B.slice(1)];
  }
}

/** The parts of a line inside the square. */
function inside(pts, { x, y, side }) {
  const h = side / 2, runs = [];
  let run = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y;
    let t0 = 0, t1 = 1;
    for (const [p, q] of [[-dx, a.x - (x - h)], [dx, x + h - a.x], [-dy, a.y - (y - h)], [dy, y + h - a.y]]) {
      if (p === 0) { if (q < 0) t0 = 2; continue; }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
    }
    if (t0 >= t1) { run = null; continue; }
    const at = (t) => (t === 0 ? a : t === 1 ? b : { x: a.x + dx * t, y: a.y + dy * t });
    if (!run || t0 > 0) runs.push(run = [at(t0)]);
    run.push(at(t1));
    if (t1 < 1) run = null;
  }
  return runs;
}

const lengthOf = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += gap(pts[i - 1], pts[i]); return s; };
function near(p, pts, d) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, w = dx * dx + dy * dy, t = w > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / w)) : 0;
    if (Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t) <= d) return true;
  }
  return false;
}
/** Whether a line lies along others all the way. */
function covered(pts, others) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil(gap(a, b) / 40));
    for (let k = 0; k <= n; k++) { const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }; if (!others.some((o) => near(p, o.pts, COVER))) return false; }
  }
  return true;
}

export function readRoads(answer, q) {
  const by = new Map();
  for (const r of (answer && answer.results) || []) {
    const at = r.attributes || {}, kind = text(at.MTFCC), own = text(at.NAME), name = own || CLASS[kind] || 'Road';
    for (const path of (r.geometry && r.geometry.paths) || []) {
      const pts = [];
      for (const [x, y] of path) if (Number.isFinite(x) && Number.isFinite(y) && !(pts.length && gap(pts[pts.length - 1], { x, y }) < 0.01)) pts.push({ x, y });
      if (pts.length < 2) continue;
      // A road with no name goes on only as a road of the same kind.
      const key = `${own}|${own ? '' : kind}`;
      if (!by.has(key)) by.set(key, { name, own: !!own, kind, route: !!own && roadKey(own).type === 'RTE', pieces: [] });
      by.get(key).pieces.push(pts);
    }
  }
  const all = [...by.values()].flatMap((g) => joined(g.pieces).flatMap((l) => inside(l, q)).filter((pts) => lengthOf(pts) >= 30).map((pts) => ({ name: g.name, own: g.own, kind: g.kind, route: g.route, pts, length: lengthOf(pts) })));
  // Streets by their names before the numbers of the routes that follow them, then the longest.
  all.sort((a, b) => (b.own - a.own) || (a.route - b.route) || (b.length - a.length));
  const out = [];
  for (const r of all) if (!covered(r.pts, out)) out.push(r);
  return out.map(({ name, kind, route, pts }) => ({ name, kind, route, pts: pts.map((p) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 })) }));
}

// ---- finding a place

export const addressUrl = (t) => address(GEOCODER, { address: /\b(ca|calif|california)\b/i.test(t) || /\b9\d{4}\b/.test(t) ? t : `${t}, CA`, benchmark: 'Public_AR_Current', format: 'json' });
/** "1600 E VALLEY PKWY, ESCONDIDO, CA, 92027" as people write it. */
const spoken = (s) => String(s || '').split(',').map((w) => w.trim()).filter(Boolean).map((w) => (/^[A-Z]{2}$/.test(w) ? w : w.toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase()))).join(', ').replace(/, CA, (\d{5})$/, ', CA $1');
export function readAddress(answer) {
  return ((answer && answer.result && answer.result.addressMatches) || [])
    .filter((m) => m.coordinates && Number.isFinite(m.coordinates.x) && Number.isFinite(m.coordinates.y) && (!m.addressComponents || !m.addressComponents.state || m.addressComponents.state === 'CA'))
    .map((m) => ({ lat: r6(m.coordinates.y), lon: r6(m.coordinates.x), name: spoken(m.matchedAddress), city: null }));
}
const r6 = (v) => Math.round(v * 1e6) / 1e6;
const quoted = (list) => list.map((s) => `'${s.replace(/'/g, "''")}'`).join(',');

const places = (layer, q) => address(`${CENSUS}/Places_CouSub_ConCity_SubMCD/MapServer/${layer}/query`, { ...q, f: 'json' });
export const cityUrls = (name) => CITY_LAYERS.map((l) => places(l, { where: `STATE='06' AND UPPER(BASENAME)='${name.toUpperCase().replace(/^CITY OF /, '').replace(/'/g, "''")}'`, returnExtentOnly: true, outSR: 4326 }));
export function readCity(answers) {
  for (const a of answers) { const e = a && a.extent; if (e && [e.xmin, e.ymin, e.xmax, e.ymax].every((v) => typeof v === 'number' && Number.isFinite(v)) && e.xmax > e.xmin) return [e.xmin - ROUND_CITY, e.ymin - ROUND_CITY, e.xmax + ROUND_CITY, e.ymax + ROUND_CITY].map(r6); }
  return null;
}
export const cityAtUrls = ({ lat, lon }) => CITY_LAYERS.map((l) => places(l, { where: '1=1', geometry: `${lon},${lat}`, geometryType: 'esriGeometryPoint', inSR: 4326, spatialRel: 'esriSpatialRelIntersects', outFields: 'BASENAME', returnGeometry: false }));
export const readCityAt = (answers) => { for (const a of answers) { const f = a && a.features && a.features[0]; if (f && text(f.attributes.BASENAME)) return text(f.attributes.BASENAME); } return null; };

/**
 * The pieces of the roads named, on each layer. exact: by the maps' own spelling, which their index answers in half a second for
 * the whole state; else in any letters, for a city's box (slow over the state).
 */
export function crossingUrls(roads, { box = null, exact = false } = {}) {
  const names = [...new Set(roads.flatMap((r) => spellings(roadKey(r))))], field = exact ? 'BASENAME' : 'UPPER(BASENAME)';
  const where = `${field} IN (${quoted(exact ? names : [...new Set(names.map((s) => s.toUpperCase()))])})`;
  return ROAD_LAYERS.map((l) => address(`${CENSUS}/Transportation/MapServer/${l}/query`, { where, geometry: box ? box.join(',') : CALIFORNIA, geometryType: 'esriGeometryEnvelope', inSR: 4326, outSR: 4326, outFields: 'NAME,MTFCC', returnGeometry: true, geometryPrecision: 7, resultRecordCount: PIECES_MAX, f: 'json' }));
}
export function readPieces(answers) {
  const pieces = [];
  let more = false;
  for (const a of answers) {
    if (a && a.exceededTransferLimit) more = true;
    for (const f of (a && a.features) || []) for (const path of (f.geometry && f.geometry.paths) || []) if (path.length > 1) pieces.push({ name: text(f.attributes && f.attributes.NAME), path });
  }
  return { pieces, more };
}

// Degrees as feet on a flat sheet over California, near enough to see what meets what.
const NORTH = 364_000, EAST = 364_000 * Math.cos((36.5 * Math.PI) / 180), LAT0 = 36.5, LON0 = -119.5;
const TOGETHER = 130;   // ft: crossings of the same two roads closer than this are the carriageways of one junction
const ALONG = 12;       // degrees: two roads that meet at less run along each other there (a route and the street it follows)

export function crossingsOf(pieces, a, b) {
  const want = [roadKey(a), roadKey(b)], keys = new Map(), keyOf = (n) => { if (!keys.has(n)) keys.set(n, roadKey(n)); return keys.get(n); };
  const keyed = pieces.map((p) => ({ name: p.name, key: keyOf(p.name), pts: p.path.map(([lon, lat]) => ({ x: (lon - LON0) * EAST, y: (lat - LAT0) * NORTH })) }));
  const of = want.map((k) => keyed.filter((p) => p.key.base === k.base)), missing = [a, b].filter((_, i) => !of[i].length);
  if (missing.length) return { missing, places: [] };
  // First the roads just as she wrote them, then any kind of street with those names.
  for (const like of [(k) => (p) => (!k.type || p.key.type === k.type) && (!k.dir || !p.key.dir || p.key.dir === k.dir), () => () => true]) {
    const [A, B] = of.map((list, i) => list.filter(like(want[i])));
    if (!A.length || !B.length) continue;
    const groups = [];
    for (const c of crossings([...A, ...B], null, (i, j) => i < A.length && j >= A.length)) {
      if (c.angle < ALONG) continue;
      const g = groups.find((q) => q.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < TOGETHER));
      if (g) g.push(c); else groups.push([c]);
    }
    if (!groups.length) continue;
    return { missing: [], places: groups.map((g) => {
      const x = g.reduce((s, c) => s + c.x, 0) / g.length, y = g.reduce((s, c) => s + c.y, 0) / g.length;
      return { lat: r6(y / NORTH + LAT0), lon: r6(x / EAST + LON0), a: A[g[0].a].name, b: B[g[0].b - A.length].name };
    }) };
  }
  return { missing: [], places: [] };
}
