// How a design sits against the lines drawn as right of way.
//
// A line has a near side, where the middle of the roundabout is, and a far side the design has to keep out of. A place is
// beyond a line when the straight way to it from the middle of the roundabout crosses the line an odd number of times. So
// a closed line around the design holds it in all round, an open line holds it in along one side, and a closed line beside
// the design is a place to keep out of, such as a neighbor's lot.
//
//   limitLines(objects, center, reach) -> [{ id, name, segs }]   the lines' pieces near enough to matter, in the
//     roundabout's own coordinates (the center at 0,0); a line with none is left out
//   leastRoom(lines, places) -> the place of a list, such as the ends of the side slopes, nearest to a line
//   rightOfWay(G, lines) -> { gap, at, on, what, leg, line, legs: [the same for each leg], circle, outside }
//     gap       the least room between an outer curb and a line, ft; negative where the curb is beyond the line
//     at, on    where on the curb, and the nearest point of the line; what: the curb's name; line: { id, name }
//     outside   how much of the design lies beyond a line, sq ft

import { flatten } from '../curves.js';
import { flattenChain, primLength, primPoint, arcSweep, wrap2Pi, dist } from '../geom.js';
import { outerCurbs } from './curbs.js';

const ALONG = 1;   // ft between the places looked at along a curb; between them a curve strays 0.002 ft
export const LINE_REACH = 200; // ft; a line farther than this from every curb is not looked at

/** How far the design reaches from the middle of the roundabout, ft. */
export const designReach = (G) => Math.max(G.Ri, ...G.legs.flatMap((L) => [L.F, L.Fx].map((p) => Math.hypot(p.x, p.y))));

/** A line's points with its arcs flattened, and back round to the first when it is closed. */
function pointsOf(line) {
  const { pts } = flatten(line.points, line.closed === true);
  return line.closed === true ? [...pts, pts[0]] : pts;
}

/**
 * The place the lines are measured from. A line exactly through the middle of the roundabout has no near side, so the middle
 * is then taken a hundredth of a foot off it: the design lies across that line, and is found to.
 */
function clearOf(lines, center) {
  const through = [];
  for (const pts of lines) {
    for (let k = 1; k < pts.length; k++) {
      const ax = pts[k - 1].x - center.x, ay = pts[k - 1].y - center.y, dx = pts[k].x - pts[k - 1].x, dy = pts[k].y - pts[k - 1].y, l = Math.hypot(dx, dy);
      if (!(l > 0)) continue;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (l * l)));
      if (Math.hypot(ax + t * dx, ay + t * dy) < 0.002) through.push({ x: dx / l, y: dy / l });
    }
  }
  if (!through.length) return center;
  // Of a few ways off, the one that goes farthest from every line there.
  let best = null;
  for (let q = 0; q < 12; q++) {
    const x = Math.cos(0.1 + (q * Math.PI) / 12), y = Math.sin(0.1 + (q * Math.PI) / 12), off = Math.min(...through.map((d) => Math.abs(d.x * y - d.y * x)));
    if (!best || off > best.off) best = { x, y, off };
  }
  return { x: center.x + 0.01 * best.x, y: center.y + 0.01 * best.y };
}

export function limitLines(objects, middle, reach) {
  const out = [], lines = objects.map(pointsOf), center = clearOf(lines, middle);
  for (const [i, o] of objects.entries()) {
    const pts = lines[i], segs = [];
    for (let k = 1; k < pts.length; k++) {
      const ax = pts[k - 1].x - center.x, ay = pts[k - 1].y - center.y, dx = pts[k].x - pts[k - 1].x, dy = pts[k].y - pts[k - 1].y;
      const ll = dx * dx + dy * dy;
      if (!(ll > 0)) continue;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / ll));
      if (Math.hypot(ax + t * dx, ay + t * dy) <= reach) segs.push(ax, ay, dx, dy, ll);
    }
    if (segs.length) out.push({ id: o.id, name: o.name, segs: Float64Array.from(segs) });
  }
  return out;
}

const NEAR = { gap: Infinity, x: 0, y: 0, line: null };
/** The room at (x, y): to the nearest line, negative when (x, y) is beyond it. */
function roomAt(lines, x, y) {
  NEAR.gap = Infinity; NEAR.line = null;
  const pp = x * x + y * y;
  for (const L of lines) {
    const q = L.segs;
    let best = Infinity, bx = 0, by = 0, beyond = false;
    for (let o = 0; o < q.length; o += 5) {
      const ax = q[o], ay = q[o + 1], dx = q[o + 2], dy = q[o + 3];
      let t = ((x - ax) * dx + (y - ay) * dy) / q[o + 4];
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const nx = ax + t * dx, ny = ay + t * dy, d = (x - nx) * (x - nx) + (y - ny) * (y - ny);
      if (d < best) { best = d; bx = nx; by = ny; }
      const s0 = x * ay - y * ax, s1 = x * (ay + dy) - y * (ax + dx);
      if (s0 > 0 !== s1 > 0) {
        const u = s0 / (s0 - s1), k = (ax + u * dx) * x + (ay + u * dy) * y;
        if (k > 0 && k <= pp) beyond = !beyond;
      }
    }
    const gap = beyond ? -Math.sqrt(best) : Math.sqrt(best);
    if (gap < NEAR.gap) { NEAR.gap = gap; NEAR.x = bx; NEAR.y = by; NEAR.line = L; }
  }
  return NEAR;
}

/** The place with the least room to a line: { gap, at, on, line, place }, or null where no line is near. places: [{ x, y }]. */
export function leastRoom(lines, places) {
  let best = null;
  for (const p of places) {
    const r = roomAt(lines, p.x, p.y);
    if (r.line && (!best || r.gap < best.gap - 1e-9)) best = { gap: r.gap, at: { x: p.x, y: p.y }, on: { x: r.x, y: r.y }, line: { id: r.line.id, name: r.line.name }, place: p };
  }
  return best;
}

/** The point of a piece of curb nearest to p, when it is not one of its ends; else null. */
function nearestInside(prim, p) {
  if (prim.type === 'line') {
    const dx = prim.b.x - prim.a.x, dy = prim.b.y - prim.a.y;
    const t = ((p.x - prim.a.x) * dx + (p.y - prim.a.y) * dy) / (dx * dx + dy * dy);
    return t > 0 && t < 1 ? { x: prim.a.x + t * dx, y: prim.a.y + t * dy } : null;
  }
  const a0 = Math.atan2(prim.a.y - prim.c.y, prim.a.x - prim.c.x), at = Math.atan2(p.y - prim.c.y, p.x - prim.c.x);
  const t = wrap2Pi(prim.ccw ? at - a0 : a0 - at);
  return t > 0 && t < arcSweep(prim) ? { x: prim.c.x + prim.r * Math.cos(at), y: prim.c.y + prim.r * Math.sin(at) } : null;
}

export function rightOfWay(G, lines) {
  const best = new Map(); // by the curb's name
  const look = (name, x, y) => {
    const r = roomAt(lines, x, y);
    const b = best.get(name.what);
    if (r.line && (!b || r.gap < b.gap - 1e-9)) best.set(name.what, { gap: r.gap, at: { x, y }, on: { x: r.x, y: r.y }, what: name.what, leg: name.leg, line: { id: r.line.id, name: r.line.name } });
  };
  const corners = lines.flatMap(({ segs: q }) => {
    const out = [];
    for (let o = 0; o < q.length; o += 5) {
      // The start of each piece, and its end where the next piece does not begin there.
      out.push({ x: q[o], y: q[o + 1] });
      const x = q[o] + q[o + 2], y = q[o + 1] + q[o + 3];
      if (!(Math.abs(q[o + 5] - x) + Math.abs(q[o + 6] - y) < 1e-6)) out.push({ x, y });
    }
    return out;
  });
  for (const { prims, names } of outerCurbs(G)) {
    prims.forEach((p, k) => {
      const n = Math.max(1, Math.ceil(primLength(p) / ALONG));
      for (let q = 0; q <= n; q++) { const at = primPoint(p, q / n); look(names[k], at.x, at.y); }
      // A corner of a line can point at the curb between two of those places.
      for (const v of corners) {
        const at = nearestInside(p, v), b = best.get(names[k].what);
        if (at && b && b.gap >= 0 && dist(at, v) < b.gap + ALONG) look(names[k], at.x, at.y);
      }
    });
  }
  const all = [...best.values()];
  if (!all.length) return { gap: null, at: null, on: null, what: null, leg: null, line: null, legs: [], circle: null, outside: 0 };
  const least = (list) => list.reduce((a, b) => (a === null || b.gap < a.gap - 1e-9 ? b : a), null);
  const legs = G.legs.map((L) => least(all.filter((b) => b.leg === L.id))).filter(Boolean);
  const worst = least(all);
  return { ...worst, legs, circle: least(all.filter((b) => b.leg === null)), outside: worst.gap < 0 ? areaBeyond(G, lines) : 0 };
}

/** The area inside the outer curbs that lies beyond a line, counted along strips a foot wide. */
function areaBeyond(G, lines) {
  const ring = flattenChain(G.landTake.chain, 1);
  let y0 = Infinity, y1 = -Infinity;
  for (const p of ring) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const strips = Math.max(1, Math.ceil(y1 - y0)), high = (y1 - y0) / strips;
  let area = 0;
  for (let k = 0; k < strips; k++) {
    const y = y0 + (k + 0.5) * high;
    const inside = [], cuts = [];
    for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
      const p = ring[a], q = ring[b];
      if (p.y > y !== q.y > y) inside.push(p.x + ((y - p.y) * (q.x - p.x)) / (q.y - p.y));
    }
    inside.sort((a, b) => a - b);
    for (const { segs: q } of lines) {
      for (let o = 0; o < q.length; o += 5) {
        const ya = q[o + 1], yb = ya + q[o + 3];
        if (ya > y !== yb > y) cuts.push(q[o] + ((y - ya) * q[o + 2]) / q[o + 3]);
        // Past the end of a line the far side is bounded by the way straight out from the middle through that end.
        for (const [x, v] of [[q[o], ya], [q[o] + q[o + 2], yb]]) if (v !== 0 && y / v >= 1) cuts.push((x * y) / v);
      }
    }
    cuts.sort((a, b) => a - b);
    for (let a = 0; a + 1 < inside.length; a += 2) {
      let from = inside[a];
      for (const c of [...cuts.filter((c) => c > from && c < inside[a + 1]), inside[a + 1]]) {
        if (c - from > 1e-6 && beyondAny(lines, (from + c) / 2, y)) area += (c - from) * high;
        from = c;
      }
    }
  }
  return area;
}

const beyondAny = (lines, x, y) => lines.some((L) => roomAt([L], x, y).gap < 0);

/**
 * The ground beyond one line, for drawing: rings to be filled by the even-odd rule, reaching `far` ft from the middle of the
 * roundabout. points: the line's own, in drawing coordinates.
 */
export function beyondRings(line, center, far) {
  const pts = pointsOf(line);
  const out = (p) => {
    const dx = p.x - center.x, dy = p.y - center.y, d = Math.hypot(dx, dy) || 1;
    return { x: center.x + (dx * far) / d, y: center.y + (dy * far) / d };
  };
  // From the line straight out to a far circle, one piece at a time, so that a line that turns back is still right.
  return pts.slice(1).map((b, k) => {
    const a = pts[k], ring = [a, b];
    const t0 = Math.atan2(b.y - center.y, b.x - center.x), t1 = Math.atan2(a.y - center.y, a.x - center.x);
    let sweep = t1 - t0; sweep -= 2 * Math.PI * Math.round(sweep / (2 * Math.PI));
    ring.push(out(b));
    const n = Math.ceil(Math.abs(sweep) / 0.2);
    for (let q = 1; q < n; q++) ring.push({ x: center.x + far * Math.cos(t0 + (sweep * q) / n), y: center.y + far * Math.sin(t0 + (sweep * q) / n) });
    ring.push(out(a));
    return ring;
  });
}
