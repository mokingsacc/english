// Connector tool site_from_maps: starts a site from the public maps, as SITEDATA does on her page and with the same code
// (public/js/app/from-maps.js): finds the place, brings in the ground and the roads there, puts the option's roundabout where
// the roads cross and points its legs along them, all as one change she can undo. The maps are asked by src/worker/api/maps.js.
// The ground is a grid of GRID points a side, as it comes: thinning a finer one takes the page's own computer (SITEDATA).
import { PROJECT_ARG, OPTION_ARG, REASON_ARG, UNDO_SAY, projectFor, parseDoc, optionOf, storeRefusal, refuse } from '../common.js';
import { UNDOABLE_WRITE } from '../annotations.js';
import { applyChange } from '../../store/change.js';
import { findPlace, groundAt, roadsAt } from '../../api/maps.js';
import { objectsOf } from '../../engine.js';
import { GROUND } from '../../../../public/js/engine/public-maps.js';
import { fromLatLon, zoneFor } from '../../../../public/js/engine/crs.js';
import { listing } from '../../../../public/js/engine/format.js';
import { op, zoneWords } from '../../../../public/js/app/ops.js';
import { circleWords, planWords } from '../../../../public/js/app/road-legs.js';
import { CAUTION, crossingNear, drawnRoads, groundLine, hasPlace, lies, mapItems, roadLine } from '../../../../public/js/app/from-maps.js';
import { FAR_FT, zonesAt } from '../../../../public/js/app/import-place.js';

export const GRID = 61;
const NEAR_FT = 500, HERE_FT = 200, ROAD_ROOM = 500;
const r2 = v => Math.round(v * 100) / 100;

/** The place asked about: {epsg, x, y, words}, or a refusal that says what to give instead. */
async function placeOf(ctx, doc, opt, words) {
  if (words == null) {
    const c = opt.round.center;
    if (!zonesAt(c).some(z => z.epsg === doc.epsg)) refuse('This drawing is not at a place in California, so the maps cannot be matched to it. Give a place.');
    return { epsg: doc.epsg, x: r2(c.x), y: r2(c.y), words: opt.name, typed: false };
  }
  const r = await findPlace(ctx.env, words);
  if (r.error) refuse(r.error);
  const say = p => [p.name || `${p.lat}, ${p.lon}`, p.city].filter(Boolean).join(', ');
  if (r.places.length > 1) refuse(`There are ${r.places.length} places like that: ${r.places.map(p => `${say(p)} (${p.lat}, ${p.lon})`).join('; ')}. Ask her which one, then give its latitude and longitude as the place.`);
  const [p] = r.places, epsg = zoneFor(p.lat, p.lon), at = fromLatLon(epsg, p.lat, p.lon);
  return { epsg, x: r2(at.x), y: r2(at.y), lat: p.lat, lon: p.lon, words: say(p), typed: true };
}

export default {
  name: 'site_from_maps',
  title: 'Start from the public maps',
  description: 'Start from a real place: brings in the ground (USGS lidar) as a surface and the roads (Census) as alignments and lines, puts the option\'s roundabout where the roads cross and points its legs along them, as one step she can undo. place: an address, two roads that cross ("E Valley Pkwy & N Ash St, Escondido") or "latitude, longitude", in California; left out: where the roundabout is. For a first look only, not a survey: pass that on.',
  inputSchema: {
    type: 'object',
    properties: {
      project: PROJECT_ARG,
      option: OPTION_ARG,
      place: { type: 'string', minLength: 1, maxLength: 200 },
      ground: { type: 'boolean', description: 'false to leave the ground out.' },
      roads: { type: 'boolean', description: 'false to leave the roads out.' },
      legs: { type: 'boolean', description: 'false to leave the roundabout\'s place and legs alone.' },
      width: { type: 'integer', minimum: GROUND.min, maximum: GROUND.max, description: `Width of the square of ground, ft (${GROUND.usual}).` },
      drawn: { type: 'string', enum: ['leave', 'move', 'erase'], description: 'What becomes of objects drawn at the old place when the new one is far away.' },
      reason: REASON_ARG,
    },
    required: ['reason'],
    additionalProperties: false,
  },
  annotations: { ...UNDOABLE_WRITE, openWorldHint: true },
  async run(ctx, args) {
    const row = await projectFor(ctx, args), doc = parseDoc(row), opt = args.option != null ? optionOf(doc, args.option) : doc.options[0];
    if (args.ground === false && args.roads === false) refuse('Say what to bring in: the ground, the roads, or both.');
    const at = await placeOf(ctx, doc, opt, args.place), side = args.width ?? GROUND.usual, notes = [];
    const got = args.roads === false ? { ok: true, roads: [] } : await roadsAt(ctx.env, null, { epsg: at.epsg, x: at.x, y: at.y, side: side + 2 * ROAD_ROOM });
    if (!got.ok) notes.push(got.error);
    const found = got.ok ? got.roads : [], cross = args.legs === false ? null : crossingNear(found, at, at.typed ? NEAR_FT : HERE_FT);
    const to = cross ? { x: r2(cross.x), y: r2(cross.y) } : at.typed && args.legs !== false ? { x: at.x, y: at.y } : null, place = to ? { ...at, ...to } : at;
    // Objects drawn at another place: they cannot stay in a zone they were not drawn in, and data with a place of its own should not move.
    const objects = objectsOf(doc), c = opt.round.center, zone = at.epsg !== doc.epsg;
    const far = objects.length > 0 && (to || zone) && (zone || (Math.hypot(place.x - c.x, place.y - c.y) > FAR_FT && !lies(objects, place, FAR_FT)));
    if (zone && !to) refuse(`That place is in another state plane zone than this drawing (${zoneWords(at.epsg)}), so the roundabout has to go there with it. Leave legs out, or start a new project there with new_project.`);
    if (far && !args.drawn && hasPlace(objects)) refuse(`This project already holds the ground or roads of another place. Start a new project there with new_project (its place), or say what becomes of what is drawn: drawn "move" or "erase"${zone ? '' : ', or "leave"'}.`);
    if (far && zone && args.drawn === 'leave') refuse('The new place is in another state plane zone, so what is drawn cannot stay where it is. Use drawn "move" or "erase".');
    const keep = far ? args.drawn || 'move' : 'leave', gone = keep === 'erase' ? objects : [];
    const ground = args.ground === false ? null : await groundAt(ctx.env, null, { epsg: at.epsg, x: place.x, y: place.y, side, n: GRID });
    if (ground && !ground.ok) notes.push(ground.error);
    const surface = ground && ground.ok ? { points: Array.from({ length: ground.pts.length / 3 }, (_, i) => ({ x: ground.pts[3 * i], y: ground.pts[3 * i + 1], z: ground.pts[3 * i + 2] })) } : null;
    const roads = drawnRoads(found, { center: place, icd: opt.round.icd });
    if (!surface && !roads.length) refuse(notes.join(' ') || 'The maps have nothing there.');
    const m = mapItems({ op, project: gone.length ? { ...doc, objects: [] } : doc, option: opt, to, epsg: at.epsg, stay: keep === 'leave', follow: !!cross, roads, surface });
    const ops = [...gone.map(o => op.removeObject(o.id)), ...m.items].flat();
    if (!ops.length) return { text: 'Nothing changed: those roads are in the drawing already.', data: { project: { id: row.id, seq: row.seq }, nothing: true } };
    const r = await applyChange(ctx.db, row, { ops, actor: 'claude', summary: args.reason });
    if (!r.ok) storeRefusal(r);
    if (r.nothing) return { text: 'Nothing changed: the drawing already has all of that.', data: { project: { id: row.id, seq: r.seq }, nothing: true } };
    const now = r.doc.options.find(o => o.id === opt.id), was = new Set(objects.map(o => o.id));
    const lines = [to ? `Put ${opt.name}'s roundabout ${cross ? `where ${listing(cross.names)} cross` : `at ${at.words}`}, in ${zoneWords(at.epsg)}.` : `Brought in the maps round ${opt.name}.`];
    if (m.plan && m.plan.ok) { lines.push(`It has ${planWords(m.plan)}.`); const w = circleWords(opt.round, m.plan); if (w) lines.push(w); } else if (m.plan) lines.push(m.plan.why);
    else if (to) lines.push('No roads cross there on the map, so its legs are as they were.');
    if (surface) lines.push(groundLine({ points: surface.points.length, side, low: ground.low, high: ground.high }));
    if (m.ground === 'other') lines.push('The ground already under the roundabout stays the ground it ties into.');
    if (roads.length) lines.push(roadLine({ roads, counts: m.counts }));
    lines.push(...notes, CAUTION, `get_option gives the checks now. ${UNDO_SAY}`);
    return {
      text: lines.join(' '),
      data: { project: { id: row.id, seq: r.seq }, change: { seq: r.change.seq, summary: r.change.summary }, option: opt.id, center: now.round.center, icd: now.round.icd, epsg: r.doc.epsg, site: r.doc.site,
        legs: now.round.legs.map(l => ({ id: l.id, name: l.name, bearing: l.bearing })), objects: objectsOf(r.doc).filter(o => !was.has(o.id)).map(o => ({ id: o.id, kind: o.kind, name: o.name })),
        ...(surface ? { ground_ft: { low: ground.low, high: ground.high } } : {}), ...(notes.length ? { notes } : {}) },
    };
  },
};
