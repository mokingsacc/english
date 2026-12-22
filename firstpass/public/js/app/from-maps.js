// What a place on the public maps becomes in the drawing: the ground as a surface, the roads that meet at the roundabout as
// alignments and the others as lines, and the roundabout put where they cross with its legs along them. Pure; SITEDATA
// (commands/site-data.js) makes the change on the page, and the connector's own tool makes the same one on the server.
//   MAP_LAYER                                  the layer the other roads go on
//   crossingNear(roads, at, within)            { x, y, names } where roads (public-maps.js readRoads) cross nearest to a place, or null
//   drawnRoads(roads, { center, icd })         [{ name, main, points, pts }]: each as it will be drawn, tangents and curves; main: it comes to the circle
//   mapItems({ op, project, option, to, epsg, stay, follow, roads, surface })
//       -> { items, plan, counts: { alignments, lines, had }, ground: 'ground' | 'other' | null }
//     to: where the roundabout goes, or null to leave it; stay: whether what is drawn stays where it is when it goes; follow: its
//     legs go along the roads; roads: drawnRoads' answer; surface: { points, boundary? } of the ground
//   groundLine(r), roadLine(r, credit), CAUTION   what it says of them
import { fitCenterline } from '../engine/fit-line.js';
import { crossings, legsFrom } from '../engine/roundabout/from-roads.js';
import { layoutOf } from '../engine/alignment.js';
import { flatten } from '../engine/curves.js';
import { groundOf, groundAt } from '../engine/ground.js';
import { boundsOf } from '../engine/objects.js';
import { layerNamed } from '../engine/layers.js';
import { toLatLon } from '../engine/crs.js';
import { listing, whole } from '../engine/format.js';
import { legOps } from './road-legs.js';

export const MAP_LAYER = { name: 'V-ROAD-CNTR', color: 2, linetype: 'Center' };
export const GROUND_NAME = 'USGS Ground';
const REACH = 60;      // ft beyond the circle's curb within which a road comes to it
const SAME = 2;        // ft: a road whose ends lie this near another's of the same name is already here
export const CAUTION = 'For a first look only: the road lines can be tens of feet off, so check them on the aerial photo, and use a survey before you rely on the ground or the roads.';

const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
function away(p, pts) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, w = dx * dx + dy * dy, t = w > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / w)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
  }
  return best;
}

/** Where the roads cross nearest to a place: streets of different names, not one that only runs along another. */
export function crossingNear(roads, at, within) {
  const c = crossings(roads, at, (i, j) => roads[i].name !== roads[j].name).find((q) => q.angle >= 12);
  return c && gap(c, at) <= within ? { x: c.x, y: c.y, names: [roads[c.a].name, roads[c.b].name] } : null;
}

export function drawnRoads(roads, { center, icd }) {
  const taken = new Map();
  return roads.map((r) => {
    const { points } = fitCenterline(r.pts), L = layoutOf({ points, start: 0 }), pts = flatten(L.verts, false).pts, n = (taken.get(r.name) || 0) + 1;
    taken.set(r.name, n);
    return { name: n > 1 ? `${r.name} ${n}` : r.name, road: r.name, main: away(center, pts) <= icd / 2 + REACH, points, verts: L.verts, pts };
  });
}

/** Whether a road of that name with those ends is in the drawing. */
function here(objects, road) {
  const a = road.pts[0], b = road.pts[road.pts.length - 1];
  return objects.some((o) => (o.kind === 'alignment' || o.kind === 'line') && o.name === road.name && o.points && o.points.length > 1 && (() => { const p = o.points[0], q = o.points[o.points.length - 1]; return (gap(a, p) < SAME && gap(b, q) < SAME) || (gap(a, q) < SAME && gap(b, p) < SAME); })());
}

export function mapItems({ op, project, option, to = null, epsg = project.epsg, stay = true, follow = false, roads = [], surface = null }) {
  const round = option.round, center = to || round.center, objects = project.objects || [], items = [], moved = to && !(gap(to, round.center) < 0.02 && epsg === project.epsg);
  if (moved) { const g = toLatLon(epsg, to.x, to.y); items.push(op.setSite(g.lat, g.lon, epsg, option.id, { stay: stay && objects.length > 0 })); }
  const plan = follow && roads.length ? legsFrom(round, roads.map((r) => ({ name: r.road, pts: r.pts })), { center, rules: project.rules }) : null;
  if (plan && plan.ok) items.push(...legOps(option, plan));
  let ground = null;
  if (surface) {
    // A ground of hers that lies under the roundabout stays the ground it ties into.
    const mine = groundOf(objects), under = mine && (!moved || stay) ? groundAt(mine)(center.x, center.y) !== null : false;
    ground = under ? 'other' : 'ground';
    items.push(op.addObject({ kind: 'surface', points: surface.points, ...(surface.boundary ? { boundary: surface.boundary } : {}), use: ground }, { name: GROUND_NAME }));
  }
  const fresh = roads.filter((r) => !here(stay || !moved ? objects : [], r)), lines = fresh.filter((r) => !r.main);
  if (lines.length && !layerNamed(project, MAP_LAYER.name)) items.push(op.putLayer(MAP_LAYER));
  for (const r of fresh.filter((q) => q.main)) items.push(op.addObject({ kind: 'alignment', points: r.points.map((p) => ({ ...p, z: null })), speed: 0 }, { name: r.name }));
  for (const r of lines) items.push(op.addObject({ kind: 'line', layer: MAP_LAYER.name, points: r.verts.map((p) => ({ ...p, z: null })), closed: false }, { name: r.name }));
  return { items, plan, ground, counts: { alignments: fresh.length - lines.length, lines: lines.length, had: roads.length - fresh.length } };
}

/** Whether anything drawn is data with a real place of its own (a surface, an alignment), which a move of the roundabout leaves behind. */
export const hasPlace = (objects) => objects.some((o) => o.kind === 'surface' || o.kind === 'alignment');
/** Whether any of it lies within reach of a place. */
export const lies = (objects, at, reach) => objects.some((o) => { const b = boundsOf(o); return !!b && Math.hypot(Math.max(b.minX - at.x, 0, at.x - b.maxX), Math.max(b.minY - at.y, 0, at.y - b.maxY)) <= reach; });

export const groundLine = ({ points, side, low, high, worst = null, mean = null }) => `Ground: ${whole(points)} points over ${whole(side)} ft square, elevations ${low.toFixed(1)} to ${high.toFixed(1)} ft (NAVD88), from the US Geological Survey's lidar.${worst === null || worst < 0.05 ? '' : ` The points left out lie within ${worst.toFixed(1)} ft of it${mean === null ? '' : `, ${mean < 0.05 ? 'under 0.05' : mean.toFixed(2)} ft on average`}.`}`;
export function roadLine({ roads, counts }) {
  const main = [...new Set(roads.filter((r) => r.main).map((r) => r.road))], had = counts.had ? ` ${counts.had === 1 ? 'One' : whole(counts.had)} of them ${counts.had === 1 ? 'was' : 'were'} here already.` : '';
  const other = counts.lines ? `${main.length ? ', and ' : ''}${whole(counts.lines)} other center line${counts.lines === 1 ? '' : 's'} as polylines on layer ${MAP_LAYER.name}` : '';
  return `Roads: ${main.length ? `${listing(main)} as ${main.length === 1 ? 'an alignment' : 'alignments'}` : ''}${other}, from the Census Bureau's map.${had}`;
}
