// The public maps through the server: a place found by its words, the roads and the ground passed on and kept, and plain
// words when a service is down or a place cannot be used. No network (tests/map-answers.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import { readGround, readRoads } from '../../public/js/engine/public-maps.js';
import { AT, landAt, mapServices } from '../map-answers.mjs';

function fakeCache() {
  const store = new Map();
  return { store, async match(req) { const h = store.get(req.url); return h ? new Response(h.body.slice(0), { headers: h.headers }) : undefined; }, async put(req, res) { store.set(req.url, { body: await res.arrayBuffer(), headers: [...res.headers] }); } };
}
const start = async (opts) => { const maps = mapServices(opts), cache = fakeCache(), t = await setup({ vars: { MAPS_FETCH: maps, TILE_CACHE: cache } }); return { t, maps, cache, get: (path, more = {}) => t.call('GET', path, more) }; };
const place = (words) => `/api/maps/place?q=${encodeURIComponent(words)}`;
const square = (what, more = {}) => `/api/maps/${what}?${new URLSearchParams({ epsg: 2230, x: AT.x, y: AT.y, side: 1200, ...more })}`;

test('a place by two roads, by an address and by numbers', async () => {
  const { get } = await start();
  const r = await get(place('Oak St & Elm Ave, Escondido'));
  assert.equal(r.status, 200);
  assert.equal(r.json.places.length, 1);
  const p = r.json.places[0];
  assert.deepEqual([p.name, p.city], ['E Oak St and Elm Ave', 'Escondido']);
  assert.ok(Math.abs(p.lat - AT.lat) < 3e-6 && Math.abs(p.lon - AT.lon) < 3e-6);
  assert.equal((await get(place('Oak St & Elm Ave'))).json.places.length, 1, 'no city: the whole state is looked through');
  assert.equal((await get(place('1600 E Oak St, Escondido'))).json.places[0].name, '1600 E Oak St, Escondido, CA 92027');
  assert.deepEqual((await get(place('33.130471, -117.067041'))).json.places, [{ lat: 33.130471, lon: -117.067041, name: null, city: null }]);
});

test('a place that is not found says what to check', async () => {
  const { get } = await start(), says = async (words, status, re) => { const r = await get(place(words)); assert.equal(r.status, status, words); assert.match(r.json.error, re); };
  await says('Birch Ln & Elm Ave, Escondido', 404, /There is no road called Birch Ln near Escondido/);
  await says('Hill Rd & Elm Ave, Springfield', 404, /no city or town called Springfield in California/);
  await says('Birch Ln & Elm Ave', 404, /There is no road called Birch Ln in California .*add the city/);
  await says('9 Nowhere Rd, Escondido', 404, /no address like "9 Nowhere Rd, Escondido"/);
  await says('36.1699, -115.1398', 400, /outside California/);
  await says('', 400, /Give an address, two roads that cross/);
  await says('somewhere nice', 404, /no address like "somewhere nice" in California. Give the number, the street and the city/);
});

test('the roads and the ground come through as they are, and the second time from what is kept', async () => {
  const { get, maps, cache } = await start();
  const roads = await get(square('roads', { side: 2200 }));
  assert.equal(roads.status, 200);
  assert.deepEqual(readRoads(roads.json, { epsg: 2230, x: AT.x, y: AT.y, side: 2200 }).map((r) => r.name), ['E Oak St', 'Elm Ave', 'Hill Rd', 'Alley']);
  const q = { epsg: 2230, x: AT.x, y: AT.y, side: 1200, n: 41 }, ask = async () => { const r = await get(square('ground', { n: 41 })); return { r, g: readGround(r.bytes, q) }; };
  const a = await ask();
  assert.equal(a.r.status, 200);
  assert.ok(a.g.ok && Math.abs(a.g.pts[2] - landAt(a.g.pts[0], a.g.pts[1])) < 0.002);
  const asked = maps.calls.length, b = await ask();
  assert.ok(b.g.ok);
  assert.equal(maps.calls.length, asked, 'nothing is asked twice');
  assert.equal(b.r.headers.get('x-map-cache'), 'hit');
  assert.equal(cache.store.size, 2);
});

test('nothing but the place goes to a map service: no key, no name, no project', async () => {
  const maps = mapServices(), sent = [];
  const t = await setup({ vars: { MAPS_FETCH: async (url, init) => { sent.push([url, init]); return maps(url); }, TILE_CACHE: fakeCache() } });
  await t.call('GET', place('Oak St & Elm Ave, Escondido'));
  await t.call('GET', square('ground', { n: 5 }));
  for (const [url, init] of sent) {
    assert.match(url, /^https:\/\/(elevation\.nationalmap\.gov|tigerweb\.geo\.census\.gov|geocoding\.geo\.census\.gov)\//);
    assert.deepEqual(Object.keys(init.headers), ['Accept']);
    assert.ok(!url.includes(t.alice.key));
  }
});

test('a service that is down is said in plain words, asked twice when it failed at once, and not kept', async () => {
  const { get, maps, cache } = await start({ down: ['ground', 'roads'] });
  const g = await get(square('ground', { n: 5 }));
  assert.equal(g.status, 502);
  assert.equal(g.json.error, "The US Geological Survey's map service did not answer (it answered 503). Try again in a minute.");
  assert.equal(maps.calls.length, 2);
  const r = await get(square('roads'));
  assert.equal(r.status, 502);
  assert.match(r.json.error, /^The Census Bureau's map service did not answer/);
  assert.equal(cache.store.size, 0);
});

test('a square the drawing has no use for is refused before anything is asked', async () => {
  const { get, maps } = await start();
  for (const [path, re] of [
    [square('ground', { n: 1 }), /n must be 3 to 201/], [square('ground', { n: 500 }), /n must be 3 to 201/], [square('roads', { side: 90000 }), /side must be 400 to 6000 ft/],
    [square('roads', { epsg: 4326 }), /California state plane zone/], [square('roads', { x: 'north' }), /state plane feet/], [square('roads', { x: 100, y: 100 }), /outside California/],
  ]) { const r = await get(path); assert.equal(r.status, 400, path); assert.match(r.json.error, re); }
  assert.equal(maps.calls.length, 0);
  assert.equal((await get(square('roads'), { key: null })).status, 401, 'only with a First Pass link');
});

test('site_from_maps: from two road names to the ground, the roads and a roundabout on them, in one step she can undo', async () => {
  const maps = mapServices(), t = await setup({ vars: { MAPS_FETCH: maps, TILE_CACHE: fakeCache() } });
  const p = await t.newProject(), before = (await t.call('GET', `/api/projects/${p.id}`)).json.project;
  const r = await t.tool('site_from_maps', { place: 'Oak St & Elm Ave, Escondido', reason: 'A roundabout at Oak and Elm' });
  assert.ok(!r.isError, r.summary);
  assert.match(r.summary, /^Put Option A's roundabout where E Oak St and Elm Ave cross, in California zone 6 \(EPSG 2230\)\. It has 4 legs along .*Ground: 3,721 points over 1,200 ft square, elevations 6\d\d\.\d to 6\d\d\.\d ft \(NAVD88\).*Roads: E Oak St and Elm Ave as alignments, and 2 other center lines.*use a survey.*Say "undo"/);
  assert.ok(Math.hypot(r.data.center.x - AT.x, r.data.center.y - AT.y) < 1);
  assert.deepEqual(r.data.objects.map((o) => o.kind).sort(), ['alignment', 'alignment', 'line', 'line', 'surface']);
  assert.deepEqual(r.data.legs.map((l) => Math.round(l.bearing)).sort((a, b) => a - b), [79, 179, 259, 359]);
  const doc = (await t.call('GET', `/api/projects/${p.id}`)).json.project;
  assert.equal(doc.epsg, 2230);
  assert.equal(doc.objects.filter((o) => o.use === 'ground').length, 1);
  // Again at the same place: the roads are there, so only the ground is new; with no ground, nothing is.
  const again = await t.tool('site_from_maps', { ground: false, legs: false, reason: 'Again' });
  assert.match(again.summary, /^Nothing changed: those roads are in the drawing already/);
  const u = await t.tool('undo', {});
  assert.ok(!u.isError, u.summary);
  assert.deepEqual((await t.call('GET', `/api/projects/${p.id}`)).json.project.options, before.options);
});

test('site_from_maps says what to give when it cannot go on, and goes on when one map is down', async () => {
  const t = await setup({ vars: { MAPS_FETCH: mapServices({ down: ['ground'] }), TILE_CACHE: fakeCache() } }), says = async (args, re) => { const r = await t.tool('site_from_maps', { reason: 'x', ...args }); assert.ok(r.isError, r.summary); assert.match(r.summary, re); };
  await t.newProject();
  await says({ place: 'Birch Ln & Elm Ave, Escondido' }, /There is no road called Birch Ln near Escondido/);
  await says({ ground: false, roads: false }, /Say what to bring in/);
  await says({ place: '33.130471, -117.067041', legs: false }, /another state plane zone/);
  const r = await t.tool('site_from_maps', { place: '33.130471, -117.067041', reason: 'Elm and Oak' });
  assert.ok(!r.isError, r.summary);
  assert.match(r.summary, /Geological Survey's map service did not answer/);
  assert.ok(!r.data.objects.some((o) => o.kind === 'surface'));
  // What is drawn there now has a place of its own: a second, far place asks what becomes of it.
  await says({ place: '38.618855, -121.729697' }, /already holds the ground or roads of another place.*new_project.*drawn "move" or "erase"/s);
  const e = await t.tool('site_from_maps', { place: '33.130471, -117.067041', drawn: 'erase', roads: true, reason: 'Fresh' });
  assert.ok(!e.isError, e.summary);
});
