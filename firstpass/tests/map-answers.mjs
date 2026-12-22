// The public map services as the tests know them: a fetch that answers each request in the services' own form (3DEP's bytes,
// TIGERweb's identify and query, the Census geocoder), for one made-up junction in Escondido. No network. Shared by the
// engine, worker, page and browser tests.
//   const maps = mapServices({ down: ['ground'] });  maps(url) -> Response;  maps.calls -> [url]      AT: the junction
import { fromLatLon, toLatLon } from '../public/js/engine/crs.js';

const FT = 3937 / 1200;
/** Where Elm Ave and Oak St cross, in zone 6 (EPSG 2230). */
export const AT = (() => { const ll = { lat: 33.130471, lon: -117.067041 }, p = fromLatLon(2230, ll.lat, ll.lon); return { ...ll, epsg: 2230, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 }; })();
/** The land in feet: it falls 2% to the south west, with a mound north east of the junction. */
export const landAt = (x, y) => 650 + (x - AT.x) * 0.014 + (y - AT.y) * 0.014 + 12 * Math.exp(-((x - AT.x - 350) ** 2 + (y - AT.y - 300) ** 2) / 20000);

const arc = (cx, cy, r, from, to, n) => Array.from({ length: n + 1 }, (_, i) => { const a = ((from + ((to - from) * i) / n) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
const at = (list) => list.map(([x, y]) => [Math.round((AT.x + x) * 100) / 100, Math.round((AT.y + y) * 100) / 100]);
/** The roads: Oak St in two pieces that meet, Elm Ave under two names, a curved road that comes to neither, and an alley without a name. */
export const ROADS = [
  { name: 'E Oak St', kind: 'S1400', layer: 8, pts: at([[-1500, -300], [-400, -80], [0, 0]]) },
  { name: 'E Oak St', kind: 'S1400', layer: 8, pts: at([[0, 0], [500, 100], [1500, 300]]) },
  { name: 'Elm Ave', kind: 'S1200', layer: 6, pts: at([[30, -1500], [4, -200], [0, 0], [-8, 400], [-30, 1500]]) },
  { name: 'State Rte 78', kind: 'S1200', layer: 6, pts: at([[30, -1500], [4, -200], [0, 0], [-8, 400], [-30, 1500]]) },
  { name: 'Hill Rd', kind: 'S1400', layer: 8, pts: at([[-900, 500], ...arc(-300, 300, 350, 145, 60, 9), [600, 250]]) },
  { name: null, kind: 'S1730', layer: 8, pts: at([[200, -400], [420, -390]]) },
];

/** What exportImage gives for a square: floats in meters from the north, then a bit for each. hole: points without an elevation. */
export function groundBytes({ x, y, side, n }, { land = landAt, hole = () => false } = {}) {
  const buf = new ArrayBuffer(n * n * 4 + Math.ceil((n * n) / 8)), view = new DataView(buf), bits = new Uint8Array(buf, n * n * 4), step = side / (n - 1);
  for (let r = 0, i = 0; r < n; r++) for (let c = 0; c < n; c++, i++) {
    const X = x - side / 2 + c * step, Y = y + side / 2 - r * step, gone = hole(X, Y);
    view.setFloat32(i * 4, gone ? -3.4e38 : land(X, Y) / FT, true);
    if (!gone) bits[i >> 3] |= 128 >> (i & 7);
  }
  return new Uint8Array(buf);
}
const meets = (pts, [x0, y0, x1, y1]) => pts.some((p, i) => i > 0 && Math.max(p[0], pts[i - 1][0]) >= x0 && Math.min(p[0], pts[i - 1][0]) <= x1 && Math.max(p[1], pts[i - 1][1]) >= y0 && Math.min(p[1], pts[i - 1][1]) <= y1);
/** What identify gives: every road that meets the box, whole. */
export const identify = (box, roads = ROADS) => ({ results: roads.filter((r) => meets(r.pts, box)).map((r) => ({ layerId: r.layer, attributes: { BASENAME: r.name ? r.name.replace(/^E | (St|Ave|Rd)$/g, '').replace(/^State Rte /, '') : 'Null', NAME: r.name || 'Null', MTFCC: r.kind, RTTYP: 'M' }, geometryType: 'esriGeometryPolyline', geometry: { paths: [r.pts] } })) });

const say = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json;charset=UTF-8' } });

/** down: the services that do not answer ('ground', 'roads', 'places', 'addresses'); roads, land, hole: another place than the usual. */
export function mapServices({ down = [], roads = ROADS, land, hole } = {}) {
  const calls = [];
  const f = async (url) => {
    calls.push(String(url));
    const u = new URL(url), q = u.searchParams, off = (k) => down.includes(k) && new Response('Service Unavailable', { status: 503 });
    if (u.pathname.endsWith('/exportImage')) {
      const [x0, , x1, y1] = q.get('bbox').split(',').map(Number), n = Number(q.get('size').split(',')[0]), cell = (x1 - x0) / n;
      return off('ground') || new Response(groundBytes({ x: (x0 + x1) / 2, y: y1 - (x1 - x0) / 2, side: cell * (n - 1), n }, { ...(land ? { land } : {}), ...(hole ? { hole } : {}) }), { headers: { 'Content-Type': 'image/bsq' } });
    }
    if (u.pathname.endsWith('/identify')) return off('roads') || say(identify(q.get('geometry').split(',').map(Number), roads));
    if (u.pathname.includes('/onelineaddress')) {
      const ok = /^1600 e oak st/i.test(q.get('address'));
      return off('addresses') || say({ result: { addressMatches: ok ? [{ coordinates: { x: AT.lon + 0.002, y: AT.lat + 0.001 }, addressComponents: { state: 'CA' }, matchedAddress: '1600 E OAK ST, ESCONDIDO, CA, 92027' }] : [] } });
    }
    if (u.pathname.includes('/Places_')) {
      if (off('places')) return off('places');
      const city = u.pathname.includes('/4/'), where = q.get('where');
      if (q.get('returnExtentOnly')) return say({ extent: city && /'ESCONDIDO'/.test(where) ? { xmin: -117.15, ymin: 33.06, xmax: -117.0, ymax: 33.2 } : { xmin: 'NaN', ymin: 'NaN', xmax: 'NaN', ymax: 'NaN' } });
      return say({ features: city ? [{ attributes: { BASENAME: 'Escondido' } }] : [] });
    }
    // The roads by name, in degrees.
    if (off('places')) return off('places');
    const names = [...q.get('where').matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].toUpperCase()), layer = Number(u.pathname.split('/').at(-2));
    const hits = roads.filter((r) => r.name && r.layer === layer && names.includes(r.name.replace(/^E | (St|Ave|Rd)$/g, '').replace(/^State Rte /, '').toUpperCase()));
    return say({ features: hits.map((r) => ({ attributes: { NAME: r.name, MTFCC: r.kind }, geometry: { paths: [r.pts.map(([x, y]) => { const g = toLatLon(2230, x, y); return [g.lon, g.lat]; })] } })) });
  };
  f.calls = calls;
  return f;
}
