// The roundabout as a surface: pavement, curbs, truck apron, central island, splitter islands, the strip behind the curb
// and the side slopes out to where they meet the ground, as triangles whose edges run along every one of those lines; and
// what it takes to build it: cut, fill, and how far the slopes reach. The heights come from grading.js.
//
//   designSurface(G, round, rr, ground) -> { used, known, legs, circle, mesh: { pts, tris }, parts, lines, catches, open,
//     cut, fill, area, deepest, highest, missing }
//     ground    null, or { at(x, y) -> elevation or null } in the roundabout's own coordinates, as everything here
//     parts     what each triangle is, an index into PARTS
//     lines     [{ what, leg, closed, pts: [{ x, y, z }] }]: the lines the surface is built along, by name (LINES)
//     catches   [{ x, y, z, leg, cut (or fill), reach, from: { x, y, z } }]: where the side slopes meet the ground, and where
//               each one starts, at the back of the strip; reach is from the curb
//     outline   [{ x, y, z }]: the outside of the surface, counterclockwise
//     open      how many places a slope found no ground within reach
//     cut, fill cubic feet between the surface and the ground; area the surface's, sq ft; deepest and highest the most
//               cut and the most fill at one place, { depth, x, y }
//     missing   how many lines could not be kept as edges (none, unless two of them cross)
//
// Everything outside the curb is found square to the curb. Where two curbs share the ground between them each keeps the
// places nearer to it, so the lines never cross.

import { triangulate } from '../tin.js';
import { withBreaklines, insideOf, isInside } from '../breaklines.js';
import { line, primLength, primPoint, primTangent, arcSweep, flattenChain, rightOf, DEG } from '../geom.js';
import { heights, smooth } from './grading.js';

export const PARTS = ['road', 'curb', 'apron', 'island', 'splitter', 'berm', 'cut', 'fill'];
const PART = Object.fromEntries(PARTS.map((p, i) => [p, i]));
export const LINES = {
  gutter: 'Edge of pavement', curb: 'Top of curb', berm: 'Back of the strip behind the curb', catch: 'Side slope meets the ground',
  splitter: 'Splitter island', splitterTop: 'Splitter island, top of curb', apron: 'Truck apron', apronTop: 'Truck apron, top of curb',
  island: 'Central island', islandTop: 'Central island, top of curb', circle: 'Edge of the circulatory roadway', crown: 'Center line',
};

const ALONG = 10, ROUND_BY = 5, TURN = 6 * DEG;   // ft and ft between points on a straight line and on a curve; the most a curve turns between two
const FACE = 0.5;                                  // ft; how far a curb's face leans back, so the surface has one elevation at each place
const FADE = 20;                                   // ft past the nose over which the curb runs down into the shoulder
const GRID = 8;                                    // ft between the places in the roadway beside the circle
const SAMPLE = 9;                                  // sq ft; the size of the pieces cut and fill are counted in

/** Places by index, one for each spot: to a hundredth of a foot, and never two within that of each other. */
function placeSet() {
  const pts = [], cells = new Map(), key = (i, j) => i * 1e7 + j;
  return {
    pts,
    add(x, y, z) {
      const i = Math.round(x * 100), j = Math.round(y * 100);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const was = cells.get(key(i + a, j + b)); if (was !== undefined) return was; }
      pts.push({ x, y, z }); cells.set(key(i, j), pts.length - 1);
      return pts.length - 1;
    },
  };
}

/** Points along a chain with the way square to it, to its right: [{ x, y, nx, ny, prim, f }]. */
function along(chain) {
  const out = [];
  chain.forEach((p, k) => {
    const long = primLength(p), n = Math.max(1, Math.ceil(p.type === 'line' ? long / ALONG : Math.max(long / ROUND_BY, arcSweep(p) / TURN)));
    for (let q = k ? 1 : 0; q <= n; q++) {
      const at = primPoint(p, q / n);
      let d;
      if (p.type === 'line') d = primTangent(p, false);
      else { const rx = (at.x - p.c.x) / p.r, ry = (at.y - p.c.y) / p.r; d = p.ccw ? { x: -ry, y: rx } : { x: ry, y: -rx }; }
      if (q === n && k + 1 < chain.length) { const e = primTangent(chain[k + 1], false), l = Math.hypot(d.x + e.x, d.y + e.y); if (l > 1e-6) d = { x: (d.x + e.x) / l, y: (d.y + e.y) / l }; }
      const m = rightOf(d);
      out.push({ x: at.x, y: at.y, nx: m.x, ny: m.y, prim: p, f: q / n });
    }
  });
  return out;
}

/** A closed outline moved in by `by`, dropping the places that would come nearer than that to another side of it. */
function inset(ring, by) {
  const n = ring.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i + n - 1) % n], p = ring[i], b = ring[(i + 1) % n];
    const d1 = norm(p.x - a.x, p.y - a.y), d2 = norm(b.x - p.x, b.y - p.y);
    let nx = -(d1.y + d2.y), ny = d1.x + d2.x;          // to the left: into a ring that runs counterclockwise
    const l = Math.hypot(nx, ny);
    if (l < 0.2) continue;
    nx /= l; ny /= l;
    const wide = by / Math.max(0.35, -d1.y * nx + d1.x * ny), q = { x: p.x + nx * wide, y: p.y + ny * wide };
    if (isInside(ring, q.x, q.y) && ringDistance(ring, q) >= by - 1e-3) out.push(q);
  }
  return spread(out);
}
/** A ring without the places that crowd the one before them. */
function spread(ring, least = 0.15) {
  const out = [];
  for (const p of ring) { const q = out[out.length - 1]; if (!q || Math.hypot(p.x - q.x, p.y - q.y) >= least) out.push(p); }
  while (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) < least) out.pop();
  return out;
}
const norm = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
function ringDistance(ring, q) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) best = Math.min(best, near2(q.x, q.y, ring[j].x, ring[j].y, ring[i].x, ring[i].y));
  return Math.sqrt(best);
}
function near2(x, y, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, ll = dx * dx + dy * dy;
  let t = ll > 0 ? ((x - ax) * dx + (y - ay) * dy) / ll : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = ax + t * dx - x, py = ay + t * dy - y;
  return px * px + py * py;
}

/**
 * The part of a ring on one side of the line across a leg at station s: before it (keep -1) or beyond it (1), with a place
 * on the leg's center line where the cut crosses it.
 */
function cutAt(ring, L, s, keep) {
  const off = (p) => keep * (p.x * L.u.x + p.y * L.u.y - s), out = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], a = off(p), b = off(q);
    if (a >= 0) out.push(p);
    if (a > 1e-9 && b < -1e-9 || a < -1e-9 && b > 1e-9) { const f = a / (a - b); out.push({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, cut: true }); }
  }
  return out.flatMap((p, k) => { const q = out[(k + 1) % out.length]; return p.cut && q.cut && L.lat(p) * L.lat(q) < -1 ? [p, { ...L.P(s, 0), crown: true }] : [p]; });
}

export function designSurface(G, round, rr, ground) {
  const H = heights(G, round, rr, ground), at = H.known ? ground.at : null;
  const curb = rr.get('grade.curb'), lip = rr.get('grade.apron.lip'), wide = rr.get('grade.berm'), rise = rr.get('grade.berm.slope') / 100;
  const lane = rr.get('grade.lane') / 100, circ = rr.get('grade.circ') / 100, apron = rr.get('grade.apron') / 100;
  const slope = rr.get('grade.slope'), reach = rr.get('grade.reach'), mound = 1 / rr.get('grade.mound');
  const P = placeSet(), runs = [], lines = [];
  const keep = (what, leg, idx, closed = false) => {
    const run = idx.filter((v, k) => v !== null && v !== idx[k - 1]);
    if (closed && run.length > 2 && run[0] !== run[run.length - 1]) run.push(run[0]);
    if (run.length < 2) return;
    runs.push(run);
    if (what) lines.push({ what, leg, closed, pts: (closed ? run.slice(0, -1) : run).map((i) => P.pts[i]) });
  };
  const drawn = (i, x, y, z) => {   // toward the tie-in everything comes down to the ground
    const L = G.legs[i], e = H.tied(i, x * L.u.x + y * L.u.y);
    if (!(e > 0)) return z;
    const g = at(x, y);
    return g === null ? z : z + e * (g - z);
  };

  // ---- the outer curbs, one corner at a time, counterclockwise: from one leg's tie-in to the next leg's
  const corners = G.corners.map((c) => {
    const A = G.legs[c.from], B = G.legs[c.to], a = H.legs[c.from], b = H.legs[c.to];
    const chain = c.chain.filter((p) => p.tag !== 'edge');
    if (a.sTie - A.sNose > 0.01) chain.unshift(line(A.P(a.sTie, A.approachWidth), A.F, 'edge'));
    if (b.sTie - B.sNose > 0.01) chain.push(line(B.Fx, B.P(b.sTie, -B.departWidth), 'edge'));
    const base = along(chain);
    for (const q of base) {
      const w = H.legAt(q.x, q.y);
      q.i = Math.hypot(q.x, q.y) <= G.Ri + 0.01 ? null : w.f < 0.5 ? w.a : w.b;
      const L = q.i === null ? null : G.legs[q.i], past = L ? q.x * L.u.x + q.y * L.u.y - L.sNose : -1;
      q.curbed = 1 - smooth(past / FADE);
      q.z = H.top(q.x, q.y);
    }
    return { ...c, base };
  });
  const segs = [];
  for (const c of corners) for (let k = 1; k < c.base.length; k++) segs.push(c.base[k - 1].x, c.base[k - 1].y, c.base[k].x, c.base[k].y);
  /** Whether no curb is nearer to a place than the one it was measured from. */
  const own = (x, y, by) => {
    const least = (by - 0.12) * (by - 0.12);
    for (let k = 0; k < segs.length; k += 4) if (near2(x, y, segs[k], segs[k + 1], segs[k + 2], segs[k + 3]) < least) return false;
    return true;
  };
  const catches = [];
  let open = 0;
  /** Down or up a side slope from the back of the strip, to the ground: { x, y, z, cut } or null when it is not met. */
  const toGround = (q, z2, out) => {
    const f = (t) => { const g = at(q.x + q.nx * (out + t), q.y + q.ny * (out + t)); return g === null ? null : z2 - g; };
    const d0 = f(0);
    if (d0 === null) return null;
    if (Math.abs(d0) < 0.02) return { t: 0, cut: d0 < 0 };
    const s = d0 > 0 ? -1 : 1;            // a fill slopes down, a cut slopes up
    let t0 = 0, v0 = d0;
    for (let t = 3; t <= reach + 3; t += 3) {
      const u = Math.min(t, reach), g = f(u);
      if (g === null) return null;
      const v = g + (s * u) / slope;
      if (v0 > 0 !== v > 0 || v === 0) {
        let lo = t0, hi = u, a = v0, b = v;
        for (let k = 0; k < 30 && hi - lo > 1e-4; k++) { let m = lo + ((hi - lo) * a) / (a - b); m = Math.min(hi - (hi - lo) * 0.05, Math.max(lo + (hi - lo) * 0.05, m)); const w = f(m); if (w === null) return null; const e = w + (s * m) / slope; if (a > 0 !== e > 0) { hi = m; b = e; } else { lo = m; a = e; } }
        return { t: (lo + hi) / 2, cut: d0 < 0 };
      }
      t0 = u; v0 = v;
      if (u >= reach) return null;
    }
    return null;
  };
  /** Whether a row of places goes on the way its curb does: near the middle of a curve they would crowd and turn back. */
  const onward = (q, x, y, was) => !was || (x - was.x) * -q.ny + (y - was.y) * q.nx > 0.05;
  const loop = [], across = [];          // the outside of the surface, and the rows of places where a leg ends
  corners.forEach((c) => {
    const rows = { gutter: [], curb: [], berm: [], catch: [] }, outer = [];
    let lastBack = null, lastCatch = null;
    c.base.forEach((q) => {
      const leg = q.i, up = curb * q.curbed * (leg === null || !at ? 1 : 1 - H.tied(leg, q.x * G.legs[leg].u.x + q.y * G.legs[leg].u.y));
      const i0 = P.add(q.x, q.y, q.z), end = [i0];
      rows.gutter.push(i0);
      let last = i0;
      if (up > 0.005) { last = P.add(q.x + q.nx * FACE, q.y + q.ny * FACE, q.z + up); rows.curb.push(last); end.push(last); } else rows.curb.push(null);
      const out = FACE + wide, x2 = q.x + q.nx * out, y2 = q.y + q.ny * out;
      const flat = q.z + up + wide * (rise * q.curbed - lane * (1 - q.curbed)), z2 = leg === null || !at ? flat : drawn(leg, x2, y2, flat);
      let there = null;
      if (wide > 0.5 && own(x2, y2, out) && onward(q, x2, y2, lastBack)) { last = P.add(x2, y2, z2); there = last; end.push(last); lastBack = P.pts[last]; }
      rows.berm.push(there);
      let met = null, held = true;
      if (at && (there !== null || wide <= 0.5)) {
        const from = wide > 0.5 ? { out, z: z2 } : { out: up > 0.005 ? FACE : 0, z: q.z + up };
        const g = toGround(q, from.z, from.out);
        if (!g) open++;
        else {
          const by = from.out + g.t, x3 = q.x + q.nx * by, y3 = q.y + q.ny * by;
          if ((g.t < 0.3 || own(x3, y3, by)) && onward(q, x3, y3, lastCatch)) {
            // A slope too short to draw: the back of the strip itself goes onto the ground, a few hundredths of a foot off.
            if (g.t < 0.3) { met = last; if (there !== null) P.pts[last].z = at(P.pts[last].x, P.pts[last].y) ?? P.pts[last].z; }
            else { met = P.add(x3, y3, from.z + (g.cut ? g.t : -g.t) / slope); end.push(met); }
            lastCatch = P.pts[met];
            catches.push({ x: x3, y: y3, z: P.pts[met].z, leg: leg === null ? null : G.legs[leg].id, cut: g.cut, reach: by, from: { x: q.x + q.nx * from.out, y: q.y + q.ny * from.out, z: from.z } });
          } else held = false;
        }
      } else if (there === null && wide > 0.5) held = false;
      rows.catch.push(met);
      q.end = end;
      q.back = last;
      if (!held && q === c.base[c.base.length - 1]) {   // the leg's end is always the end: what ran past it goes
        while (outer.length && !onward(q, q.x, q.y, P.pts[outer[outer.length - 1]])) outer.pop();
        held = true;
      }
      if (held) outer.push(met ?? last);
    });
    // Where another curb has the ground, the places on either side of the gap are joined.
    for (const what of at ? ['gutter', 'curb', 'berm', 'catch'] : ['gutter', 'curb', 'berm']) keep(what, null, rows[what]);
    loop.push(...outer.filter((v, k) => v !== outer[k - 1]));
    // Across the end of the leg the corner comes to: from this side's outermost place in to the road's edge, the center
    // line, and out again on the entry side, which is where the next corner starts.
    const B = G.legs[c.to], b = H.legs[c.to], e = B.P(b.sTie, 0);
    const mid = P.add(e.x, e.y, H.top(e.x, e.y)), next = corners[(corners.indexOf(c) + 1) % corners.length];
    across.push({ last: c.base[c.base.length - 1], mid, next });
    loop.push(...c.base[c.base.length - 1].end.slice(0, -1).reverse(), mid);
    loop.push(-1 - corners.indexOf(next));   // filled in below, once the next corner's own places are known
  });
  const outline = loop.flatMap((v) => (v < 0 ? corners[-1 - v].base[0].end.slice(0, -1) : [v])).filter((v, k, l) => v !== l[k - 1]);
  for (const a of across) keep(null, null, [...a.last.end.slice().reverse(), a.mid, ...a.next.base[0].end]);

  // ---- the center line of each leg, and the edge of the circle across its mouth
  G.legs.forEach((L, i) => {
    const q = H.legs[i], n = Math.max(1, Math.ceil((q.sTie - L.sNose) / ALONG)), row = [];
    for (let k = 0; k <= n; k++) { const p = L.P(L.sNose + ((q.sTie - L.sNose) * k) / n, 0); row.push(P.add(p.x, p.y, H.top(p.x, p.y))); }
    keep('crown', L.id, row);
    for (const p of [L.exitLine, L.entrance]) keep('circle', L.id, along([p]).map((v) => P.add(v.x, v.y, H.plate(v.x, v.y))));
  });

  // ---- the splitter islands, each open at street level where the crosswalk passes through it
  const islands = [];
  G.legs.forEach((L) => {
    const whole = flattened(L.splitter), C = L.crosswalk;
    // A crosswalk so near the circle that hardly any island is left between them has none there.
    const reachesOut = Math.max(...whole.filter((p) => Math.hypot(p.x, p.y) < G.Ri + 0.01).map((p) => p.x * L.u.x + p.y * L.u.y));
    const pieces = C && C.refuge > 0.5 && !C.short ? [...(C.s1 > reachesOut + 3 ? [cutAt(whole, L, C.s1, -1)] : []), cutAt(whole, L, C.s2, 1)] : [whole];
    for (const piece of pieces) {
      const ring = spread(piece);
      if (ring.length < 3) continue;
      const top = inset(ring, FACE);
      keep('splitter', L.id, ring.map((p) => P.add(p.x, p.y, H.top(p.x, p.y))), true);
      if (top.length < 3) continue;
      keep('splitterTop', L.id, top.map((p) => P.add(p.x, p.y, H.top(p.x, p.y) + curb)), true);
      islands.push(ring);
    }
    if (pieces.length === 2 && pieces.every((piece) => piece.some((p) => p.crown))) keep(null, L.id, [L.P(C.s1, 0), L.P(C.s2, 0)].map((p) => P.add(p.x, p.y, H.top(p.x, p.y))));
  });

  // ---- the truck apron and the central island
  const ringOf = (R, z) => { const n = Math.max(12, Math.ceil((2 * Math.PI * R) / 6)); return Array.from({ length: n }, (_, k) => { const a = (k / n) * 2 * Math.PI, x = R * Math.cos(a), y = R * Math.sin(a); return P.add(x, y, z(x, y)); }); };
  const { Rc, Ra } = G, inner = (x, y) => H.plate(x, y) + circ * (G.Ri - Rc);
  const hasApron = Rc - Ra > 1.5, r0 = hasApron ? Ra : Rc;
  if (hasApron) {
    keep('apron', null, ringOf(Rc, inner), true);
    keep('apronTop', null, ringOf(Rc - lip - 0.05, (x, y) => inner(x, y) + lip), true);
  }
  const over = (x, y) => inner(x, y) + (hasApron ? lip + apron * (Rc - Ra) : 0);
  if (r0 > 2) {
    keep('island', null, ringOf(r0, over), true);
    keep('islandTop', null, ringOf(r0 - FACE, (x, y) => over(x, y) + curb), true);
    const hill = (r) => (x, y) => over(x, y) + curb + mound * (r0 - FACE - r);
    for (const f of [2 / 3, 1 / 3]) if (r0 * f > 4) ringOf(r0 * f, hill(r0 * f));
    P.add(0, 0, hill(0)(0, 0));
  } else P.add(0, 0, over(0, 0));

  // ---- the roadway beside the circle, where it turns from the circle's slope to the leg's
  const far = G.Ri + rr.get('grade.blend') + GRID;
  for (let j = -Math.ceil(far / GRID); j <= far / GRID; j++) {
    for (let i = -Math.ceil(far / GRID); i <= far / GRID; i++) {
      const x = (i + (j & 1) / 2) * GRID, y = j * GRID * 0.866, r = Math.hypot(x, y);
      if (r < G.Ri + 3 || r > far) continue;
      const { a, b, f } = H.legAt(x, y), L = G.legs[f < 0.5 ? a : b], s = x * L.u.x + y * L.u.y, t = x * L.rIn.x + y * L.rIn.y + L.offset, q = Math.abs(t), entry = t > 0;
      const T2 = entry ? L.T2 : L.T2x;
      if (s < T2.x * L.u.x + T2.y * L.u.y || s > H.legs[L.idx].sTie - 3) continue;
      if (q < (entry ? L.entryIslandQ(s) : L.exitIslandQ(s)) + 2.5 || q > (entry ? L.entryCurbQ(s) : L.exitCurbQ(s)) - 2.5) continue;
      P.add(x, y, H.top(x, y));
    }
  }

  // ---- the triangles
  const held = withBreaklines(triangulate(P.pts), runs), rim = outline.map((i) => held.pts[i]);
  const mesh = compact(insideOf(held, [rim]));
  const edge = corners.flatMap((c) => [...c.base.map((q) => ({ x: q.x, y: q.y }))]);
  const boxes = islands.map((ring) => ({ ring, x0: Math.min(...ring.map((p) => p.x)), x1: Math.max(...ring.map((p) => p.x)), y0: Math.min(...ring.map((p) => p.y)), y1: Math.max(...ring.map((p) => p.y)) }));
  const strip = corners.flatMap((c) => c.base.map((q) => P.pts[q.back]));
  const M = mesh.pts, T = mesh.tris, parts = new Array(T.length / 3);
  let cut = 0, fill = 0, area = 0, unknown = 0, deepest = null, highest = null;
  const most = (up, x, y) => { if (up > (highest ? highest.depth : 0)) highest = { depth: up, x, y }; else if (-up > (deepest ? deepest.depth : 0)) deepest = { depth: -up, x, y }; };
  if (at) for (const p of M) { const g = at(p.x, p.y); if (g !== null) most(p.z - g, p.x, p.y); }
  for (let t = 0; t < T.length; t += 3) {
    const a = M[T[t]], b = M[T[t + 1]], c = M[T[t + 2]], x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, r = Math.hypot(x, y);
    const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - a.x, vy = c.y - a.y, A = (ux * vy - uy * vx) / 2;
    const zx = ((b.z - a.z) * vy - (c.z - a.z) * uy) / (2 * A), zy = ((c.z - a.z) * ux - (b.z - a.z) * vx) / (2 * A), steep = Math.hypot(zx, zy) > 0.45;
    area += A;
    // Cut and fill, in pieces small enough to follow the ground.
    const n = at ? Math.max(1, Math.ceil(Math.sqrt(A / SAMPLE))) : 0, each = A / (n * n || 1);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n - i; j++) {
        for (let k = 0; k < (i + j < n - 1 ? 2 : 1); k++) {
          const f = (i + (k ? 2 : 1) / 3) / n, g = (j + (k ? 2 : 1) / 3) / n, px = a.x + ux * f + vx * g, py = a.y + uy * f + vy * g;
          const z = at(px, py);
          if (z === null) { unknown += each; continue; }
          const up = a.z + (b.z - a.z) * f + (c.z - a.z) * g - z;
          sum += up;
          most(up, px, py);
          if (up > 0) fill += up * each; else cut -= up * each;
        }
      }
    }
    let part;
    if (r < Rc) part = steep && r > r0 - FACE - 0.3 ? PART.curb : hasApron && r > r0 - 0.01 ? PART.apron : PART.island;
    else if (r < G.Ri || isInside(edge, x, y)) {
      const on = r > G.Ri - 0.01 && boxes.some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1 && isInside(q.ring, x, y));
      part = on ? (steep ? PART.curb : PART.splitter) : PART.road;
    } else if (isInside(strip, x, y)) part = steep ? PART.curb : PART.berm;
    else part = sum > 0 ? PART.fill : PART.cut;
    parts[t / 3] = part;
  }

  const ringZ = Array.from({ length: 72 }, (_, k) => { const a = k * 5 * DEG, x = G.Ri * Math.cos(a), y = G.Ri * Math.sin(a); return { x, y, z: H.plate(x, y), ground: at ? at(x, y) : null }; });
  return {
    used: H.used, known: H.known, legs: H.legs, top: H.top,
    circle: { high: ringZ.reduce((p, q) => (q.z > p.z ? q : p)), low: ringZ.reduce((p, q) => (q.z < p.z ? q : p)), outward: rr.get('grade.circ') + H.used.tilt },
    mesh, parts, lines, catches, outline: rim, open, cut, fill, area, unknown, deepest, highest, missing: held.missing.length,
  };
}

/** A mesh without the points no triangle of it uses. */
function compact(mesh) {
  const to = new Int32Array(mesh.pts.length).fill(-1), pts = [];
  const tris = Array.from(mesh.tris, (i) => { if (to[i] < 0) { to[i] = pts.length; pts.push(mesh.pts[i]); } return to[i]; });
  return { pts, tris };
}

/** A closed chain as points, near enough together for the surface to follow a curve and a grade. */
function flattened(chain) {
  const out = along(chain).map(({ x, y }) => ({ x, y }));
  if (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) < 1e-6) out.pop();
  return out.filter((p, k) => !k || Math.hypot(p.x - out[k - 1].x, p.y - out[k - 1].y) > 1e-6);
}
