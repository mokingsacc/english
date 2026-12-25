// Public maps for a site, asked here so the page talks to First Pass alone and nothing but the place leaves it. What is asked
// of each service, and what its answer holds, is public/js/engine/public-maps.js; this file does the asking.
//   GET /api/maps/place?q=E Valley Pkwy %26 N Ash St, Escondido     { places: [{ lat, lon, name, city }] }, at most PLACES_MAX
//   GET /api/maps/roads?epsg=2230&x=...&y=...&side=1200             the Census Bureau's answer as it came, for readRoads
//   GET /api/maps/ground?epsg=2230&x=...&y=...&side=1200&n=121      the elevations as they came (bytes), for readGround
// The answers for roads and ground are kept in the Cache API (30 days). A place outside California, or a square larger than
// the drawing needs, is refused (400); a service that does not answer is a 502 in plain words. findPlace, roadsAt and groundAt
// are what the connector's own tool calls. The fetch and the cache can be handed in through env (MAPS_FETCH, TILE_CACHE).
import { json, errorResponse } from '../http.js';
import { parsePlace } from '../../../public/js/engine/place-words.js';
import {
  GROUND, groundUrl, readGround, roadsUrl, readRoads, addressUrl, readAddress, cityUrls, readCity, cityAtUrls, readCityAt, crossingUrls, readPieces, crossingsOf,
} from '../../../public/js/engine/public-maps.js';
import { toLatLon } from '../../../public/js/engine/crs.js';
import { inCalifornia, CA_ZONES } from '../../../public/js/app/ops.js';

export const MAPS = { groundMs: 45_000, roadsMs: 20_000, placeMs: 25_000, keep: 30 * 86_400, sideMax: GROUND.max + 2000, again: 6000 };
export const PLACES_MAX = 6;
const HOW = 'Give an address, two roads that cross, such as E Valley Pkwy & N Ash St, Escondido, or a latitude and longitude from Google Maps.';
const NAMES = { ground: 'The US Geological Survey', census: 'The Census Bureau' };

const fetchOf = env => env.MAPS_FETCH || fetch;
const cacheOf = env => env.TILE_CACHE || (typeof caches !== 'undefined' && caches.default) || null;
const after = (ctx, p) => { if (ctx && typeof ctx.waitUntil === 'function') { ctx.waitUntil(p); return null; } return p; };

/** One request: the bytes of the answer and its kind, or {error} in a few words. Never throws. */
async function once(env, url, ms) {
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), ms), from = Date.now();
  try {
    const res = await fetchOf(env)(url, { signal: ac.signal, headers: { Accept: '*/*' } });
    const bytes = await res.arrayBuffer(), type = (res.headers.get('Content-Type') || '').split(';')[0].trim();
    if (!res.ok) return { error: `it answered ${res.status}`, soon: Date.now() - from < MAPS.again && res.status >= 500 };
    // These services answer 200 with a JSON {error} when they could not do it.
    if (/json|text/i.test(type)) {
      let data = null;
      try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { return { error: 'its answer could not be read', soon: true }; }
      if (data && data.error) return { error: 'it could not work that out', soon: Date.now() - from < MAPS.again };
      return { bytes, type, data };
    }
    return { bytes, type };
  } catch (e) {
    return { error: e && e.name === 'AbortError' ? `no answer within ${Math.round(ms / 1000)} seconds` : 'it could not be reached', soon: !(e && e.name === 'AbortError') };
  } finally {
    clearTimeout(timer);
  }
}
/** The same, asked once more when it failed at once. */
async function ask(env, url, ms) {
  const got = await once(env, url, ms);
  return got.error && got.soon ? once(env, url, ms) : got;
}

/** An answer that is kept: from the cache, or asked for and put there. {bytes, type, data?} or {error}. */
async function kept(env, ctx, url, ms) {
  const cache = cacheOf(env), key = new Request(url);
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) { const bytes = await hit.arrayBuffer(); return { bytes, type: hit.headers.get('Content-Type') || '', hit: true }; }
    } catch { /* a cache that cannot be read is skipped */ }
  }
  const got = await ask(env, url, ms);
  if (!got.error && cache) await after(ctx, Promise.resolve().then(() => cache.put(key, new Response(got.bytes.slice(0), { headers: { 'Content-Type': got.type, 'Cache-Control': `public, max-age=${MAPS.keep}` } }))).catch(() => {}));
  return got;
}

const wrong = (who, why) => `${NAMES[who]}'s map service did not answer (${why}). Try again in a minute.`;
const isJson = got => got.data || (() => { try { return JSON.parse(new TextDecoder().decode(got.bytes)); } catch { return null; } })();

/** The elevations of a square: {ok, pts, ...} as readGround gives them, or {ok: false, error}. */
export async function groundAt(env, ctx, q) {
  const got = await kept(env, ctx, groundUrl(q), MAPS.groundMs);
  if (got.error) return { ok: false, error: wrong('ground', got.error) };
  const r = readGround(got.bytes, q);
  return r.ok ? r : { ok: false, error: r.error };
}
/** The roads of a square: {ok, roads} or {ok: false, error}. */
export async function roadsAt(env, ctx, q) {
  const got = await kept(env, ctx, roadsUrl(q), MAPS.roadsMs);
  if (got.error) return { ok: false, error: wrong('census', got.error) };
  const data = isJson(got);
  return data ? { ok: true, roads: readRoads(data, q) } : { ok: false, error: wrong('census', 'its answer could not be read') };
}

async function askAll(env, urls) {
  const got = await Promise.all(urls.map(u => ask(env, u, MAPS.placeMs))), bad = got.find(g => g.error || !g.data);
  return bad ? { error: wrong('census', bad.error || 'its answer could not be read') } : { data: got.map(g => g.data) };
}

/** Where a place is: {places: [{lat, lon, name, city}]}, or {error, status}. name is null for a latitude and longitude. */
export async function findPlace(env, words) {
  const p = parsePlace(words), no = (error, status = 404) => ({ error, status });
  if (!p || (p.kind === 'point' && p.lon === undefined)) return no(HOW, 400);
  if (p.kind === 'point') return inCalifornia(p.lat, p.lon) ? { places: [{ lat: p.lat, lon: p.lon, name: null, city: null }] } : no(`${p.lat}, ${p.lon} is outside California. First Pass draws on California's state plane grid.`, 400);
  if (p.kind === 'address') {
    const a = await askAll(env, [addressUrl(p.address)]);
    if (a.error) return no(a.error, 502);
    const places = readAddress(a.data[0]).filter(q => inCalifornia(q.lat, q.lon));
    return places.length ? { places: places.slice(0, PLACES_MAX) } : no(`The Census Bureau has no address like "${p.address.slice(0, 60)}" in California. Give the number, the street and the city, or two roads that cross, such as E Valley Pkwy & N Ash St, Escondido.`);
  }
  const [a, b] = p.roads, near = p.city ? ` near ${p.city}` : '';
  let box = null;
  if (p.city) {
    const c = await askAll(env, cityUrls(p.city));
    if (c.error) return no(c.error, 502);
    box = readCity(c.data);
    if (!box) return no(`There is no city or town called ${p.city.slice(0, 40)} in California on the Census Bureau's map. Check its spelling, or leave it out.`);
  }
  let got = await askAll(env, crossingUrls(p.roads, { box, exact: !box }));
  if (got.error) return no(got.error, 502);
  let { pieces, more } = readPieces(got.data);
  const common = no(`Many places in California have roads called ${a} and ${b}. Add the city: ${a} & ${b}, Escondido.`);
  if (more) return common;
  let r = crossingsOf(pieces, a, b);
  if (r.missing.length && !box) {
    // Not under the map's own spelling: looked for once more in any letters, which takes the service several seconds.
    got = await askAll(env, crossingUrls(r.missing, { exact: false }));
    if (got.error) return no(got.error, 502);
    const late = readPieces(got.data);
    if (late.more) return common;
    pieces = pieces.concat(late.pieces);
    r = crossingsOf(pieces, a, b);
  }
  if (r.missing.length) return no(`There is no road called ${r.missing[0]}${near || ' in California'} on the Census Bureau's map. Check its spelling${p.city ? '' : ', or add the city'}.`);
  if (!r.places.length) return no(`${a} and ${b} do not cross${near || ' in California'} on the Census Bureau's map.`);
  if (r.places.length > PLACES_MAX) return common;
  const cities = await Promise.all(r.places.map(async q => { const c = await askAll(env, cityAtUrls(q)); return c.error ? null : readCityAt(c.data); }));
  return { places: r.places.map((q, i) => ({ lat: q.lat, lon: q.lon, name: `${q.a} and ${q.b}`, city: cities[i] })) };
}

/** Whether both services answer now, for Check myself: a small square asked for afresh of each, past the cache. The names of those that did not. */
export async function mapsDown(env, place, ms) {
  const q = { ...place, side: GROUND.min, n: 11 };
  const [g, r] = await Promise.all([ask(env, groundUrl(q), ms), ask(env, roadsUrl(q), ms)]);
  return [[!g.error && readGround(g.bytes, q).ok, 'ground', g.error], [!r.error && isJson(r), 'census', r.error]].filter(([ok]) => !ok).map(([, who, why]) => ({ name: NAMES[who], why: why || 'its answer could not be read' }));
}

/** The square a request asks about, checked: {q} or {error}. */
export function squareOf(params, { grid = false } = {}) {
  const num = k => { const v = params.get(k); return v === null || v.trim() === '' ? NaN : Number(v); };
  const q = { epsg: num('epsg'), x: num('x'), y: num('y'), side: num('side') };
  if (!CA_ZONES.includes(q.epsg)) return { error: 'epsg must be a California state plane zone, 2225 to 2230.' };
  if (![q.x, q.y].every(v => Number.isFinite(v) && Math.abs(v) < 1e8)) return { error: 'x and y must be state plane feet.' };
  if (!(q.side >= GROUND.min && q.side <= MAPS.sideMax)) return { error: `side must be ${GROUND.min} to ${MAPS.sideMax} ft.` };
  let at;
  try { at = toLatLon(q.epsg, q.x, q.y); } catch { at = null; }
  if (!at || !inCalifornia(at.lat, at.lon)) return { error: 'That place is outside California.' };
  if (grid) {
    q.n = num('n');
    if (!Number.isInteger(q.n) || q.n < 3 || q.n > GROUND.most) return { error: `n must be 3 to ${GROUND.most}.` };
  }
  // Whole hundredths, so the same place asked again is the same request.
  q.x = Math.round(q.x * 100) / 100;
  q.y = Math.round(q.y * 100) / 100;
  return { q };
}

async function place(request, env, ctx, params, url) {
  const words = (url.searchParams.get('q') || '').slice(0, 200), r = await findPlace(env, words);
  return r.error ? errorResponse(r.status, r.error) : json(r);
}

const passOn = (who, make, ms, grid) => async (request, env, ctx, params, url) => {
  const s = squareOf(url.searchParams, { grid });
  if (s.error) return errorResponse(400, s.error);
  const got = await kept(env, ctx, make(s.q), ms);
  if (got.error) return errorResponse(502, wrong(who, got.error));
  return new Response(got.bytes, { headers: { 'Content-Type': got.type || 'application/octet-stream', 'Cache-Control': 'private, max-age=86400', 'X-Map-Cache': got.hit ? 'hit' : 'miss' } });
};

export const routes = [
  { method: 'GET', pattern: '/api/maps/place', handler: place, slow: true },
  { method: 'GET', pattern: '/api/maps/roads', handler: passOn('census', roadsUrl, MAPS.roadsMs, false), slow: true },
  { method: 'GET', pattern: '/api/maps/ground', handler: passOn('ground', groundUrl, MAPS.groundMs, true), slow: true },
];
