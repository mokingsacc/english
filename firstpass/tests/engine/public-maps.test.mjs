// The public maps: how a place is read, what is asked of each service, and what comes out of their answers. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlace, roadKey, spellings } from '../../public/js/engine/place-words.js';
import { addressUrl, crossingUrls, crossingsOf, groundGrid, groundUrl, readAddress, readCity, readGround, readPieces, readRoads, roadsUrl } from '../../public/js/engine/public-maps.js';
import { fitCenterline } from '../../public/js/engine/fit-line.js';
import { layoutOf } from '../../public/js/engine/alignment.js';
import { AT, ROADS, groundBytes, identify, landAt, mapServices } from '../map-answers.mjs';

test('a place is two roads, an address or a pair of numbers, however she writes it', () => {
  const roads = (a, b, city = null) => ({ kind: 'roads', roads: [a, b], city });
  assert.deepEqual(parsePlace('E Valley Pkwy & N Ash St, Escondido'), roads('E Valley Pkwy', 'N Ash St', 'Escondido'));
  assert.deepEqual(parsePlace('E Valley Pkwy and N Ash St, Escondido, CA 92025'), roads('E Valley Pkwy', 'N Ash St', 'Escondido'));
  assert.deepEqual(parsePlace('Lake Wohlford Rd at Valley Center Rd'), roads('Lake Wohlford Rd', 'Valley Center Rd'));
  assert.deepEqual(parsePlace('Main St / 1st St, Vista'), roads('Main St', '1st St', 'Vista'));
  assert.deepEqual(parsePlace('1600 E Valley Pkwy, Escondido'), { kind: 'address', address: '1600 E Valley Pkwy, Escondido' });
  assert.deepEqual(parsePlace('33.130471, -117.067041'), { kind: 'point', lat: 33.130471, lon: -117.067041 });
  assert.deepEqual(parsePlace('33.130471'), { kind: 'point', lat: 33.130471 });
  assert.equal(parsePlace(''), null);
});

test('one road written many ways is one road', () => {
  const same = (...names) => assert.equal(new Set(names.map((n) => { const k = roadKey(n); return `${k.base}|${k.type}|${k.dir}`; })).size, 1, names.join(', '));
  same('N Lake Wohlford Rd', 'North Lake Wohlford Road', 'n. lake wohlford rd.');
  same('First St', '1st Street');
  same('Hwy 78', 'State Rte 78', 'CA-78');
  assert.ok(spellings(roadKey('MOUNT VERNON AVE')).includes('Mt Vernon') && spellings(roadKey('MOUNT VERNON AVE')).includes('Mount Vernon'));
  assert.ok(spellings(roadKey('camino del norte')).includes('del Norte'), 'a map may keep the first word apart');
});

test('the ground comes back where it was asked for, in feet, and says how much is missing', () => {
  const q = { epsg: 2230, x: AT.x, y: AT.y, side: 1200, n: groundGrid(1200) };
  assert.equal(q.n, 121);
  // The outer points lie on the square: the box asked for is half a cell wider.
  const box = new URL(groundUrl(q)).searchParams.get('bbox').split(',').map(Number);
  assert.ok(Math.abs(box[2] - box[0] - 1210) < 0.02 && Math.abs((box[0] + box[2]) / 2 - AT.x) < 0.011);
  const g = readGround(groundBytes(q), q);
  assert.ok(g.ok);
  assert.equal(g.pts.length, 121 * 121 * 3);
  assert.equal(g.missing, 0);
  const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
  near(g.pts[0], AT.x - 600, 0.002); near(g.pts[1], AT.y + 600, 0.002);
  for (let i = 0; i < g.pts.length; i += 3 * 777) near(g.pts[i + 2], landAt(g.pts[i], g.pts[i + 1]), 0.002);
  const h = readGround(groundBytes(q, { hole: (x) => x < AT.x - 500 }), q);
  assert.equal(h.missing, 11 * 121 - 121);
  assert.equal(h.pts.length / 3 + h.missing, 121 * 121);
  assert.match(readGround(groundBytes(q, { land: () => 0 }), q).error, /in the sea/);
  assert.match(readGround(groundBytes(q, { hole: () => true }), q).error, /no elevations/);
  assert.match(readGround(new Uint8Array(100), q).error, /come through whole/);
  assert.equal(groundGrid(4000), 201);
});

test('the roads: pieces joined, cut at the square, one road once under its street name, the unnamed ones last', () => {
  const q = { epsg: 2230, x: AT.x, y: AT.y, side: 2200 }, url = new URL(roadsUrl(q));
  assert.equal(url.searchParams.get('layers'), 'all:2,6,8');
  const roads = readRoads(identify(url.searchParams.get('geometry').split(',').map(Number)), q);
  assert.deepEqual(roads.map((r) => r.name), ['E Oak St', 'Elm Ave', 'Hill Rd', 'Alley']);
  const oak = roads.find((r) => r.name === 'E Oak St').pts, inside = (p) => Math.abs(p.x - AT.x) <= 1100.01 && Math.abs(p.y - AT.y) <= 1100.01;
  assert.ok(oak.every(inside));
  assert.ok(Math.abs(Math.abs(oak[0].x - AT.x) - 1100) < 0.02 && Math.abs(Math.abs(oak.at(-1).x - AT.x) - 1100) < 0.02, 'one line across the whole square');
  assert.deepEqual(readRoads(null, q), []);
  assert.deepEqual(readRoads({ results: [{ attributes: null, geometry: { paths: [[[1, 2]]] } }] }, q), []);
});

test('two roads by name: where they cross, the carriageways of one junction taken as one, and what is missing', async () => {
  const maps = mapServices(), answers = await Promise.all(crossingUrls(['Oak Street', 'Elm Ave'], { exact: true }).map(async (u) => (await maps(u)).json()));
  const { pieces, more } = readPieces(answers);
  assert.equal(more, false);
  const r = crossingsOf(pieces, 'Oak Street', 'Elm Ave');
  assert.equal(r.places.length, 1);
  assert.ok(Math.abs(r.places[0].lat - AT.lat) < 3e-6 && Math.abs(r.places[0].lon - AT.lon) < 3e-6);
  assert.deepEqual([r.places[0].a, r.places[0].b], ['E Oak St', 'Elm Ave']);
  assert.deepEqual(crossingsOf(pieces, 'Oak St', 'Birch Ln').missing, ['Birch Ln']);
  const d = ROADS[2].pts.map(([x, y]) => [x + 60, y]), deg = (p) => { const k = 1 / 364000; return [-117 + (p[0] - AT.x) * k * 1.19, 33 + (p[1] - AT.y) * k]; };
  const two = [{ name: 'Elm Ave', path: ROADS[2].pts.map(deg) }, { name: 'Elm Ave', path: d.map(deg) }, { name: 'E Oak St', path: ROADS[0].pts.concat(ROADS[1].pts.slice(1)).map(deg) }];
  assert.equal(crossingsOf(two, 'Elm Ave', 'Oak St').places.length, 1, 'a divided road crosses once');
  assert.deepEqual(readPieces([{ exceededTransferLimit: true, features: [] }]), { pieces: [], more: true });
});

test('addresses and cities as the services answer them, junk left out', () => {
  assert.match(addressUrl('12 Elm Ave, Vista'), /address=12%20Elm%20Ave%2C%20Vista%2C%20CA&/);
  assert.deepEqual(readAddress({ result: { addressMatches: [
    { coordinates: { x: -117.1, y: 33.1 }, addressComponents: { state: 'CA' }, matchedAddress: '12 ELM AVE, VISTA, CA, 92083' },
    { coordinates: { x: -77, y: 38.9 }, addressComponents: { state: 'DC' }, matchedAddress: '12 ELM AVE, WASHINGTON, DC, 20500' },
  ] } }), [{ lat: 33.1, lon: -117.1, name: '12 Elm Ave, Vista, CA 92083', city: null }]);
  assert.deepEqual(readAddress(null), []);
  assert.equal(readCity([{ extent: { xmin: 'NaN', ymin: 'NaN', xmax: 'NaN', ymax: 'NaN' } }, {}]), null);
});

test('a digitized road becomes tangents and curves an alignment can hold, never farther than it says', () => {
  // A 600 ft curve between two tangents, drawn as a map draws it: a point every 60 ft, to the nearest foot or so.
  const turn = (50 * Math.PI) / 180, R = 600, pts = [{ x: -800, y: 0 }, { x: -400, y: 0 }];
  for (let i = 0; i <= 9; i++) { const a = (turn * i) / 9; pts.push({ x: R * Math.sin(a) + (i % 2 ? 0.6 : -0.4), y: R * (1 - Math.cos(a)) }); }
  pts.push({ x: pts.at(-1).x + 700 * Math.cos(turn), y: pts.at(-1).y + 700 * Math.sin(turn) });
  const f = fitCenterline(pts), L = layoutOf({ points: f.points, start: 0 });
  assert.ok(L.ok);
  assert.equal(f.points.length, 3, 'two tangents and one curve');
  assert.ok(Math.abs(f.points[1].radius - R) < 40, `radius ${f.points[1].radius}`);
  assert.ok(f.worst < 3, `worst ${f.worst}`);
  // A street corner stays a corner; a straight road is two points.
  assert.deepEqual(fitCenterline([{ x: 0, y: 0 }, { x: 100, y: 0.2 }, { x: 200, y: 0 }]).points, [{ x: 0, y: 0 }, { x: 200, y: 0 }]);
  const corner = fitCenterline([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }]);
  assert.equal(corner.points.length, 3);
  assert.equal(corner.points[1].radius, undefined);
});
