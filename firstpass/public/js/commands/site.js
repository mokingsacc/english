// SITE (LOCATE): places the roundabout at a place in California: its latitude and longitude as Google Maps copies them
// ("34.0522, -118.2437"; degrees, minutes and seconds with N, S, E, W work too), a street address, or two roads that cross,
// which the server looks up on the Census Bureau's map (app/api.js findPlace). The set_site op (app/ops.js) picks the place's
// state plane zone and moves every option by one shift so the option on screen lands there; then the view zooms to it and the
// command line says which zone it chose. NEW and SITEDATA ask with the same words.
//   askSite(ctx, { def, text, join, keywords }) -> { lat, lon, name? }, one of the keywords, or null for Enter
//   findSite(ctx, typed) -> { lat, lon, name?, roads? } or null, having said why; roads: its two roads' names, when she gave roads
import { roughExtents } from '../app/model-index.js';
import { placeSite, OpRefused } from '../app/ops.js';
import { parseLatLon, parsePlace } from '../engine/place-words.js';
import { compassName, whole } from '../engine/format.js';

export { parseLatLon };

const HOW = 'Enter the latitude and longitude as Google Maps copies them, such as 34.0522, -118.2437.';

/** A place in California and its zone, or why not: placeSite on a one-option probe, so any project will take it. */
function refusal(place) {
  try { placeSite({ options: [{ id: 'A', round: { center: { x: 0, y: 0 } } }] }, place); return null; } catch (e) {
    if (e instanceof OpRefused) return e.message;
    throw e;
  }
}

/** The place she typed, looked up when it is not a pair of numbers. */
export async function findSite(ctx, typed) {
  const p = parsePlace(typed);
  let got = p && p.kind === 'point' ? { lat: p.lat, lon: p.lon } : null;
  if (got && got.lon === undefined) {
    const more = parseLatLon(await ctx.text({ text: 'Enter the longitude' }));
    got = more && more.lon === undefined ? { lat: got.lat, lon: more.lat } : null;
    if (!got) { ctx.echo(HOW, 'error'); return null; }
  }
  if (!got) {
    const api = ctx.app && ctx.app.api;
    if (!p || !api || !api.hasKey || !api.hasKey()) { ctx.echo(p && api ? `Looking up a place by its name needs your First Pass link. ${HOW}` : HOW, 'error'); return null; }
    const r = await ctx.wait(api.findPlace(String(typed).trim()), `Looking for ${String(typed).trim()}...`);
    if (!r.ok) { ctx.echo(r.error, 'error'); return null; }
    got = await oneOf(ctx, r.data.places);
    if (p.kind === 'roads') got.roads = got.at;
    delete got.at;
  }
  const why = refusal(got);
  if (why) { ctx.echo(why, 'error'); return null; }
  return got;
}
const placeWords = (q) => `${q.name || `${q.lat}, ${q.lon}`}${q.city ? `, ${q.city}` : ''}`;
/** Which way and how far a place lies from the first of the list: two roads can cross twice within one town. */
function beside(q, first) {
  const FT_PER_DEG = 364000, n = (q.lat - first.lat) * FT_PER_DEG, e = (q.lon - first.lon) * FT_PER_DEG * Math.cos((first.lat * Math.PI) / 180), d = Math.hypot(n, e);
  return `${d < 10000 ? `${whole(Math.round(d / 50) * 50)} ft` : `${(d / 5280).toFixed(1)} miles`} ${compassName((Math.atan2(e, n) * 180) / Math.PI).name.toLowerCase()} of 1`;
}
/** The one found, or the one she chooses of several (the same two roads can cross in two towns). */
async function oneOf(ctx, places) {
  if (places.length > 1) places.forEach((q, i) => ctx.echo(`${i + 1}  ${placeWords(q)}  (${q.lat}, ${q.lon}${i ? `, ${beside(q, places[0])}` : ''})`));
  const n = places.length > 1 ? await ctx.number({ text: 'Which one', def: 1, min: 1, max: places.length, whole: true }) : 1, q = places[n - 1];
  ctx.echo(`Found ${placeWords(q)}: ${q.lat}, ${q.lon}.`);
  return { lat: q.lat, lon: q.lon, name: placeWords(q), at: q.name };
}

/** Asks for a site until she gives one in California. def is shown in angle brackets; Enter there, or on nothing, is null. Esc cancels the command. */
export async function askSite(ctx, { def = null, text = 'Enter the site as an address, two roads that cross, or latitude, longitude', join = undefined, keywords = null } = {}) {
  for (;;) {
    const typed = await ctx.text({ text, rest: true, ...(keywords ? { join, keywords } : {}), ...(def ? { def } : {}) });
    if (typed === null || typed === def || !String(typed).trim()) return null;
    if (keywords && keywords.includes(typed)) return typed;
    const got = await findSite(ctx, typed);
    if (got) return got;
  }
}

/** Frames the roundabout on screen where it now stands. */
export function zoomToRound(ctx) {
  const b = roughExtents(ctx.round());
  ctx.view.window({ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 });
}

export default {
  name: 'SITE',
  aliases: ['LOCATE'],
  description: 'Places the roundabout at a place in California: an address, two roads that cross, or the latitude and longitude Google Maps gives.',
  ribbon: [
    { tab: 'insert', panel: 'Location', label: 'Set Location', icon: 'place', size: 'large' },
    { tab: 'roundabout', panel: 'Circle', label: 'Location', icon: 'place' },
  ],
  async run(ctx) {
    const p = ctx.project();
    const here = p && p.site ? `${p.site.lat}, ${p.site.lon}` : null;
    const place = await askSite(ctx, { def: here });
    if (!place) return;
    const opt = ctx.option();
    const r = ctx.change([ctx.op.setSite(place.lat, place.lon, null, opt ? opt.id : null)]);
    if (r.ok && !r.nothing) zoomToRound(ctx);
  },
};
