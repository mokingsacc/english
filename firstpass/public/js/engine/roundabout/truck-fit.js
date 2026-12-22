// How a truck driven along a line fits a roundabout: the tracks of its tires, the ground its whole body sweeps, and the
// closest its tires and its body come to a curb.
//
// The places come from the driver (trucks.js) or from a line she drew (follow() in vehicles.js), a couple of feet apart.
// Everything is in the roundabout's own coordinates (the center at 0,0), ft.

import { compileChain, primDistance, STRIDE } from '../geom.js';
import { bodiesAt, axlesAt, vehicleLength, TRAILER_NOSE } from '../vehicles.js';
import { outerCurbs, islandName } from './curbs.js';

const D2 = new Float64Array(2);

/**
 * The curbs a truck is measured against: each corner's outer curb and each splitter island, without the parts along the
 * flares, where the road is only a lane wide and the lane itself decides. Each row keeps a name for every piece.
 */
export function curbsOf(G) {
  const rows = [];
  const add = (chain, side, nameOf) => {
    if (!chain.length) return;
    const cc = compileChain(chain, side);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of chain) {
      const r = p.type === 'arc' ? p.r : 0;
      for (const q of r ? [{ x: p.c.x - r, y: p.c.y - r }, { x: p.c.x + r, y: p.c.y + r }] : [p.a, p.b]) {
        x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
      }
    }
    rows.push({ cc, names: chain.map(nameOf), box: [x0, y0, x1, y1] });
  };
  for (const c of outerCurbs(G)) {
    const kept = c.prims.map((p, k) => k).filter((k) => !c.flares[k]);
    add(kept.map((k) => c.prims[k]), 1, (p, k) => c.names[kept[k]]);
  }
  for (const L of G.legs) add(L.splitter.filter((p) => p.a !== L.nose && p.b !== L.nose), -1, () => islandName(L));
  // The sharp ends of the splitter islands, measured from the curb to the track rather than the other way round.
  const ends = G.legs.flatMap((L) => [L.Se, L.Sx].map((p) => ({ x: p.x, y: p.y, name: islandName(L) })));
  // On a leg, the road past where its splitter island starts to taper: only a lane wide, so not measured.
  const roads = G.legs.map((L) => ({ ux: L.u.x, uy: L.u.y, rx: L.rIn.x, ry: L.rIn.y, offset: L.offset, from: L.sBody, wide: L.hw + Math.max(L.entryWidth, L.exitWidth) + 15 }));
  const onRoad = (x, y) => roads.some((r) => x * r.ux + y * r.uy > r.from && Math.abs(x * r.rx + y * r.ry + r.offset) < r.wide);
  return { rows, ends, onRoad, Rc: G.Rc, Ra: G.Ra, Ri: G.Ri };
}

const NEAR = { gap: Infinity, name: null };
/** The nearest of those curbs to (x, y): { gap (negative behind the curb), name }. */
export function nearestCurb(curbs, x, y) {
  let best = Infinity, gap = Infinity, name = null;
  for (const row of curbs.rows) {
    const [x0, y0, x1, y1] = row.box;
    const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0, dy = y < y0 ? y0 - y : y > y1 ? y - y1 : 0;
    if (dx * dx + dy * dy >= best * best) continue;
    const { cc } = row;
    for (let p = 0; p < cc.n; p++) {
      primDistance(cc.buf, p * STRIDE, x, y, D2);
      if (D2[0] > best + 1e-9) continue;
      const g = D2[1] * cc.side > 0 ? D2[0] : -D2[0];
      if (D2[0] < best - 1e-9 || g > gap) { best = D2[0]; gap = g; name = row.names[p]; }
    }
  }
  NEAR.gap = gap; NEAR.name = name;
  return NEAR;
}

/** How far the point e is to the left of a track (points in order), or null when the track does not pass beside it. */
function leftOfTrack(track, e, within) {
  let best = Infinity, out = null;
  for (let k = 1; k < track.length; k++) {
    const a = track[k - 1], b = track[k];
    const dx = b.x - a.x, dy = b.y - a.y, wx = e.x - a.x, wy = e.y - a.y;
    const ll = dx * dx + dy * dy;
    if (!(ll > 0)) continue;
    const t = (wx * dx + wy * dy) / ll;
    if (t < 0 || t > 1) continue;
    const l = (dx * wy - dy * wx) / Math.sqrt(ll);
    if (Math.abs(l) < best && Math.abs(l) < within) { best = Math.abs(l); out = { gap: l, x: a.x + t * dx, y: a.y + t * dy }; }
  }
  return out;
}

/**
 * The tracks of the tires' outer faces: { frontLeft, frontRight, driveLeft, driveRight, rearLeft, rearRight }, each a list
 * of points. Without a trailer the drive axle is the rear one, so there are four.
 */
export function tireTracks(places, v) {
  const h = v.width / 2;
  const names = v.trailer ? ['front', 'drive', 'rear'] : ['front', 'rear'];
  const out = Object.fromEntries(names.flatMap((n) => [[`${n}Left`, []], [`${n}Right`, []]]));
  for (const s of places) {
    axlesAt(s, v).forEach((p, k) => {
      const t = k === 2 ? s.b : s.a;
      const nx = -Math.sin(t) * h, ny = Math.cos(t) * h;
      out[`${names[k]}Left`].push({ x: p.x + nx, y: p.y + ny });
      out[`${names[k]}Right`].push({ x: p.x - nx, y: p.y - ny });
    });
  }
  return out;
}

/**
 * The edges of the ground its body sweeps: { left, right }, points in order along the way it goes. Every place along
 * each side of its bodies is put against the line of its front axle, and the farthest out on each side is kept for every
 * couple of feet.
 */
export function sweptEdges(places, v) {
  const n = places.length;
  if (n < 2) return { left: [], right: [] };
  const at = new Float64Array(n);
  for (let k = 1; k < n; k++) at[k] = at[k - 1] + Math.hypot(places[k].x - places[k - 1].x, places[k].y - places[k - 1].y);
  const left = new Array(n).fill(null), right = new Array(n).fill(null);
  const gap = at[n - 1] / (n - 1);
  const put = (x, y, guess) => {
    // The nearest place of the front axle's line, from a guess: downhill along it.
    let k = Math.max(0, Math.min(n - 1, guess));
    const far = (q) => (places[q].x - x) ** 2 + (places[q].y - y) ** 2;
    let d = far(k);
    while (k + 1 < n && far(k + 1) < d) d = far(++k);
    while (k > 0 && far(k - 1) < d) d = far(--k);
    const a = places[Math.max(0, k - 1)], b = places[Math.min(n - 1, k + 1)];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    const p = places[k];
    const along = ((x - p.x) * dx + (y - p.y) * dy) / l;
    if ((k === 0 && along < -gap) || (k === n - 1 && along > gap)) return; // before its start or past its end
    const off = (dx * (y - p.y) - dy * (x - p.x)) / l;
    if (!left[k] || off > left[k].off) left[k] = { x, y, off, s: at[k] + along };
    if (!right[k] || off < right[k].off) right[k] = { x, y, off, s: at[k] + along };
  };
  places.forEach((s, k) => {
    bodiesAt(s, v).forEach((q, body) => {
      const ahead = body ? TRAILER_NOSE - v.base : v.front;
      for (const [f, b] of [[q[0], q[3]], [q[1], q[2]]]) {
        const long = Math.hypot(b.x - f.x, b.y - f.y), m = Math.max(1, Math.ceil(long / 3));
        for (let t = 0; t <= m; t++) put(f.x + ((b.x - f.x) * t) / m, f.y + ((b.y - f.y) * t) / m, k + Math.round((ahead - (long * t) / m) / gap));
      }
    });
  });
  const edge = (list) => list.filter(Boolean).sort((a, b) => a.s - b.s).map(({ x, y }) => ({ x, y }));
  return { left: edge(left), right: edge(right) };
}

/**
 * How it fits: { tires: { gap, at, name }, body: { gap, at, name }, cab, trailer, room }.
 *   tires, body   the closest a tire's outer face, or any of its body, comes to a curb, where, and which curb
 *   cab           the farthest the tires of the tractor (or of a truck with no trailer) run onto the truck apron, ft
 *   trailer       the same for the trailer's tires
 *   room          what is left of the apron between them and the raised center island
 * A gap is negative when it runs over the curb. The raised center island counts as a curb.
 */
export function fitOf(places, v, curbs, { tracks = tireTracks(places, v), edges = sweptEdges(places, v) } = {}) {
  const { Rc, Ra } = curbs;
  const closest = () => ({ gap: Infinity, at: null, name: null });
  const tires = closest(), body = closest();
  const take = (into, gap, x, y, name) => { if (gap < into.gap) { into.gap = gap; into.at = { x, y }; into.name = name; } };
  const center = { what: Ra < Rc - 1e-6 ? 'the raised center island' : 'the central island', leg: null };
  let cab = 0, trailer = 0, room = Infinity;
  const measure = (into, list) => {
    for (const p of list) {
      if (curbs.onRoad(p.x, p.y)) continue;
      const c = nearestCurb(curbs, p.x, p.y);
      take(into, c.gap, p.x, p.y, c.name);
      const r = Math.sqrt(p.x * p.x + p.y * p.y);
      if (r < curbs.Ri) take(into, r - Ra, p.x, p.y, center);
    }
  };
  for (const [name, list] of Object.entries(tracks)) {
    measure(tires, list);
    if (!name.endsWith('Left')) continue;
    for (const e of curbs.ends) {
      const l = leftOfTrack(list, e, 12);
      if (l && l.gap > -v.width) take(tires, l.gap, e.x, e.y, e.name);
    }
    const towed = v.trailer && name === 'rearLeft';
    for (const p of list) {
      const r = Math.sqrt(p.x * p.x + p.y * p.y);
      if (towed) { trailer = Math.max(trailer, Rc - r); room = Math.min(room, r - Ra); } else cab = Math.max(cab, Rc - r);
    }
  }
  measure(body, edges.left);
  measure(body, edges.right);
  for (const e of curbs.ends) {
    const l = leftOfTrack(edges.left, e, 12);
    if (l && l.gap > -v.width) take(body, l.gap, e.x, e.y, e.name);
  }
  return { tires, body, cab, trailer, room: Number.isFinite(room) ? room : null, length: vehicleLength(v) };
}
