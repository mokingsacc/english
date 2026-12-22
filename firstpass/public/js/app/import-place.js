// Where a file lies next to the roundabout, and the changes that take the roundabout to it. Pure; the Import window
// (ui/import-view.js) asks and commands/import.js makes the changes.
//   FAR_FT                  farther than this from the roundabout, a file is offered with the roundabout moved to it
//   apart(p, box)           feet from a place to a box ({ x0, y0, x1, y1 }), 0 inside it
//   zonesAt(p)              the state plane zones in which these numbers are a place in California: [{ epsg, lat, lon, own }], own
//                           when the place is in that zone's own counties. None: the numbers are not on California's grid
//   likelyZone(p, wanted)   the zone to offer: the first of the wanted ones that fits, else the first in its own counties
//   moveOps(...)            the changes: a site (set_site) where the zone is known, the centers alone where it is not
import { toLatLon, zoneFor } from '../engine/crs.js';
import { CA_ZONES, inCalifornia } from './ops.js';
import { boundsOf } from '../engine/objects.js';

export const FAR_FT = 5000;
export const apart = (p, b) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));

export function zonesAt(p) {
  const out = [];
  for (const epsg of CA_ZONES) {
    let g;
    try { g = toLatLon(epsg, p.x, p.y); } catch { continue; }
    if (!Number.isFinite(g.lat) || !Number.isFinite(g.lon) || !inCalifornia(g.lat, g.lon)) continue;
    out.push({ epsg, lat: g.lat, lon: g.lon, own: zoneFor(g.lat, g.lon) === epsg });
  }
  return out;
}

export function likelyZone(p, wanted = []) {
  const all = zonesAt(p);
  for (const w of wanted) { const z = all.find((x) => x.epsg === w); if (z) return z; }
  return all.find((z) => z.own) || all[0] || null;
}

/** Whether what is drawn goes along: not when any of it lies nearer the new place than the roundabout does now. */
export function staysPut(objects, from, to) {
  const half = Math.hypot(to.x - from.x, to.y - from.y) / 2;
  return objects.some((o) => { const b = boundsOf(o); return !!b && apart(to, { x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY }) < half; });
}

/** The changes that put the option's roundabout at a place, the other options by the same shift: a list for ctx.changeAll. */
export function moveOps({ op, project, option, to, epsg = null }) {
  const from = option.round.center, objects = project.objects || [], stay = staysPut(objects, from, to);
  if (epsg) { const g = toLatLon(epsg, to.x, to.y); return [op.setSite(g.lat, g.lon, epsg, option.id, { stay })]; }
  const r2 = (v) => Math.round(v * 100) / 100, dx = r2(to.x) - from.x, dy = r2(to.y) - from.y;
  return [
    ...project.options.map((o) => [op.set(o.id, 'center.x', r2(o.round.center.x + dx)), op.set(o.id, 'center.y', r2(o.round.center.y + dy))]),
    ...(stay ? [] : objects.map((o) => op.moveObject(o.id, Math.round(dx * 1000) / 1000, Math.round(dy * 1000) / 1000))),
  ];
}
