// SITEDATA (PUBLICDATA): starts a site from the public maps. For a place she types (an address, two roads that cross, or a
// latitude and longitude), or for the roundabout's own place, it brings in the ground from the Geological Survey as a surface and
// the road center lines from the Census Bureau as alignments and lines, puts the roundabout where the roads cross and points its
// legs along them. The server asks the maps (app/api.js mapRoads, mapGround); app/from-maps.js decides what is drawn. All of it is
// one step for U. When one of the two maps does not answer, the other still comes in.
import { fromLatLon, zoneFor } from '../engine/crs.js';
import { GROUND, groundGrid, readGround, readRoads } from '../engine/public-maps.js';
import { listing, whole } from '../engine/format.js';
import { CAUTION, crossingNear, drawnRoads, groundLine, hasPlace, lies, mapItems, roadLine } from '../app/from-maps.js';
import { FAR_FT, zonesAt } from '../app/import-place.js';
import { circleWords, planWords } from '../app/road-legs.js';
import { thinPoints } from '../app/import-file.js';
import { zoneWords } from '../app/ops.js';
import { askSite } from './site.js';

const NEAR_TYPED = 500, NEAR_HERE = 200;   // ft from the place within which a crossing is taken to be the one she means
const ROAD_ROOM = 500;                     // ft the roads run on past each side of the ground
const VIEW = 400;                          // ft shown round the roundabout when it is done
const r2 = (v) => Math.round(v * 100) / 100;

/** Where to look: the roundabout's own place, or one she types. { epsg, x, y, words, typed } or null when she has none. */
async function placeOf(ctx) {
  for (;;) {
    const got = await askSite(ctx, { text: 'Enter an address, two roads that cross, a latitude and longitude', join: ', or ', keywords: ['Here'], def: 'Here' });
    if (got && got !== 'Here') {
      const epsg = zoneFor(got.lat, got.lon), p = fromLatLon(epsg, got.lat, got.lon);
      return { epsg, x: r2(p.x), y: r2(p.y), words: got.name || `${got.lat}, ${got.lon}`, roads: got.roads || null, typed: true };
    }
    const { epsg } = ctx.project(), c = ctx.round().center;
    if (zonesAt(c).some((z) => z.epsg === epsg)) return { epsg, x: r2(c.x), y: r2(c.y), words: 'the roundabout', typed: false };
    ctx.echo('The numbers of this drawing are not a place in California, so the maps cannot be matched to it. Type the place instead.', 'error');
  }
}

/** What she wants of it: { ground, roads, side }. */
async function wanted(ctx) {
  let side = GROUND.usual;
  for (;;) {
    const kw = await ctx.keyword({ text: 'Bring in', join: ' ', keywords: ['Both', 'Ground', 'Roads', 'Width'], def: 'Both' });
    if (kw !== 'Width') return { ground: kw !== 'Roads', roads: kw !== 'Ground', side };
    side = await ctx.number({ text: 'Width and depth of the ground, in feet', def: side, min: GROUND.min, max: GROUND.max, whole: true });
  }
}

async function roadsNear(ctx, at, side) {
  const q = { epsg: at.epsg, x: at.x, y: at.y, side }, r = await ctx.wait(ctx.app.api.mapRoads(q), 'Getting the roads from the Census Bureau...');
  if (!r.ok) { ctx.echo(r.error, 'error'); return []; }
  const roads = readRoads(r.data, q);
  if (!roads.length) ctx.echo('The Census Bureau has no roads there.');
  return roads;
}

/** The ground as a surface's points, thinned to what a drawing holds: { points, side, low, high, worst, mean } or null, having said why. */
async function groundNear(ctx, at, side) {
  const q = { epsg: at.epsg, x: at.x, y: at.y, side, n: groundGrid(side) };
  const get = async () => {
    const r = await ctx.app.api.mapGround(q);
    if (!r.ok) return r;
    let bytes;
    try { bytes = await r.data.arrayBuffer(); } catch { return { ok: false, error: 'The elevations did not come through whole. Try SITEDATA again.' }; }
    const g = readGround(bytes, q);
    if (!g.ok) return g;
    const t = await thinPoints(g.pts);
    return t.ok ? { ...g, points: t.points, worst: t.worst, mean: t.mean } : t;
  };
  const g = await ctx.wait(get(), 'Getting the ground from the US Geological Survey. It can take half a minute...');
  if (!g.ok) { ctx.echo(g.error, 'error'); return null; }
  return { points: g.points, side, low: g.low, high: g.high, worst: g.worst, mean: g.mean };
}

/** What becomes of what is drawn when the roundabout goes far away: 'Leave' it, 'Move' it along, or 'Erase' it. */
async function rest(ctx, at) {
  const objects = ctx.objects(), project = ctx.project(), c = ctx.round().center, zone = at.epsg !== project.epsg;
  if (!objects.length || (!zone && (Math.hypot(at.x - c.x, at.y - c.y) <= FAR_FT || lies(objects, at, FAR_FT)))) return 'Leave';
  const one = objects.length === 1;
  ctx.echo(`${one ? 'One object is' : `${whole(objects.length)} objects are`} drawn at the old place${zone ? `, in another state plane zone, so ${one ? 'it' : 'they'} cannot stay` : ''}.`);
  return ctx.keyword({ text: `What becomes of ${one ? 'it' : 'them'}`, join: ' ', keywords: zone ? ['Move', 'Erase'] : ['Leave', 'Move', 'Erase'], def: zone || !hasPlace(objects) ? 'Move' : 'Leave' });
}

export default {
  name: 'SITEDATA',
  aliases: ['PUBLICDATA'],
  description: 'Starts from the public maps: the ground and the roads at a place, with the roundabout where the roads cross.',
  ribbon: [
    { tab: 'insert', panel: 'Location', label: 'Ground and Roads', icon: 'siteData', size: 'large' },
    { tab: 'home', panel: 'Create Ground Data', label: 'From Public Maps', icon: 'siteData' },
  ],
  async run(ctx) {
    const { app } = ctx;
    if (!app.api || !app.api.hasKey || !app.api.hasKey()) { ctx.echo('The public maps come through the First Pass server. Open First Pass from your own link and try again.', 'error'); return; }
    const at = await placeOf(ctx), want = await wanted(ctx), option = ctx.option(), round = option.round;
    const found = want.roads ? await roadsNear(ctx, at, want.side + 2 * ROAD_ROOM) : [];
    const cross = crossingNear(found, at, at.typed ? NEAR_TYPED : NEAR_HERE);
    let to = at.typed ? { x: at.x, y: at.y } : null, follow = false;
    // Three or four roads can meet at one place: it is called by the names she gave.
    const meet = cross && (at.roads || listing(cross.names));
    if (cross) {
      const there = Math.hypot(cross.x - round.center.x, cross.y - round.center.y) < 0.02 && at.epsg === ctx.project().epsg;
      follow = await ctx.keyword({ text: `${there ? 'Point the legs along the roads' : `Put the roundabout where ${meet} cross, with its legs along the roads`}`, join: ' ', keywords: ['Yes', 'No'], def: at.typed ? 'Yes' : 'No' }) === 'Yes';
      if (follow) to = { x: r2(cross.x), y: r2(cross.y) };
    }
    const place = to ? { ...at, ...to } : at, keep = to ? await rest(ctx, place) : 'Leave';
    const ground = want.ground ? await groundNear(ctx, place, want.side) : null;
    const roads = drawnRoads(found, { center: place, icd: round.icd });
    // Both maps failed, or have nothing there: a typed place still puts the roundabout there.
    const before = ctx.project(), gone = keep === 'Erase' ? before.objects || [] : [], project = gone.length ? { ...before, objects: [] } : before;
    const m = mapItems({ op: ctx.op, project, option, to, epsg: at.epsg, stay: keep === 'Leave', follow, roads, surface: ground });
    const items = [...gone.map((o) => ctx.op.removeObject(o.id)), ...m.items];
    if (!items.length) { if (roads.length) ctx.echo('Those roads are in the drawing already.'); return; }
    const got = [ground && 'the ground', m.counts.alignments + m.counts.lines > 0 && 'the roads'].filter(Boolean);
    const r = ctx.changeAll(items, got.length ? `Brought in ${listing(got)} at ${follow ? meet : at.words}` : `Moved the roundabout to ${at.words}`);
    if (!r.ok) return;
    if (to && at.epsg !== before.epsg) ctx.echo(`The drawing is now in ${zoneWords(at.epsg)}.`);
    if (m.plan && m.plan.ok) { ctx.echo(`The roundabout has ${planWords(m.plan)}.`); const c = circleWords(round, m.plan); if (c) ctx.echo(c, m.plan.tight ? 'error' : 'note'); }
    else if (m.plan) ctx.echo(m.plan.why, 'error');
    else if (to && roads.some((q) => q.main)) ctx.echo('Its legs are as they were. FITLEGS points them along the roads.');
    if (ground) ctx.echo(groundLine({ ...ground, points: ground.points.length }));
    if (m.ground === 'other') ctx.echo('The ground of your own under the roundabout stays the ground it ties into. EXISTINGGROUND changes that.');
    if (m.counts.alignments + m.counts.lines + m.counts.had > 0) ctx.echo(roadLine({ roads, counts: m.counts }));
    if (got.length) ctx.echo(CAUTION);
    const c = ctx.round().center;
    ctx.view.window({ x: c.x - VIEW, y: c.y - VIEW }, { x: c.x + VIEW, y: c.y + VIEW });
    if (at.typed && !app.store.get().display.photo) ctx.toggleDisplay('photo');
  },
};
