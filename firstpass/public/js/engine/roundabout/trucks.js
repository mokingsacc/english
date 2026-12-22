// Truck turns: the best line a careful driver could steer through each movement, and how it fits.
//
// The driver is worked out rather than drawn. The truck is moved along in short steps, its front axle on circular arcs
// with the wheels at one angle in each step, the trailer towed behind (vehicles.js); what is chosen is how much the
// wheels are turned from one step to the next. Every part of the truck that would come closer than wanted to a curb, a
// splitter island or the central island is pushed away, harder the closer it is; turning the wheels fast or far costs
// too, so the line stays one a driver would steer. The tractor keeps off the truck apron; the trailer may use it, no more
// than it has to. Where no line keeps the truck clear, the answer is the one that shares out what is missing.
//
// The sum over the steps is brought down by Newton's method on the steps in order (differential dynamic programming with
// Gauss and Newton's approximation): each round goes back through the steps once, working out the best change of steering
// for any small change of place, then drives the truck forward again with it. A movement takes a few milliseconds.
//
// Everything here is in the roundabout's own coordinates (the center at 0,0) in ft and radians.

import { arc, line, dot, wrap2Pi, polar, compileChain, flattenChain, primDistance, STRIDE } from '../geom.js';
import { steerLimit, vehicleLength } from '../vehicles.js';

const ORIGIN = { x: 0, y: 0 };
const NX = 5; // x, y of the front axle, heading of the tractor, heading of the trailer, wheel angle of the step before
const MAX_STEPS = 420;

// ---------------------------------------------------------------- the curbs around one movement

/** The curbs a truck going from leg i to leg j has to keep off, ready for distances. */
export function truckCurbs(G, i, j) {
  const A = G.legs[i], B = G.legs[j];
  const reach = G.lead + 40;
  const sweep = wrap2Pi(B.theta - A.theta) + B.alphaT2x - A.alphaT2;
  const right = [line(A.P(A.sNose + reach, A.approachWidth), A.F, 'edge'), ...A.entryCurb];
  if (sweep > 1e-9) right.push(arc(A.T2, B.T2x, ORIGIN, G.Ri, true, 'curb'));
  right.push(...B.exitCurb, line(B.Fx, B.P(B.sNose + reach, -B.departWidth), 'edge'));
  const inLeft = [line(A.P(A.sNose + reach, 0), A.nose, 'centerline'), ...A.islandEntry, arc(A.Se, A.Sx, ORIGIN, G.Ri, false, 'splitter')];
  const outLeft = [arc(B.Se, B.Sx, ORIGIN, G.Ri, false, 'splitter'), ...B.islandExit, line(B.nose, B.P(B.sNose + reach, 0), 'centerline')];
  return {
    right: boxed(compileChain(right, 1)), inLeft: boxed(compileChain(inLeft, -1)), outLeft: boxed(compileChain(outLeft, -1)),
    // The two sharp ends of the islands it passes, which slip between the places watched on the truck: these are watched
    // from the curb instead, against the truck's side.
    ends: [A.Se, B.Sx], uA: A.u, uB: B.u, Rc: G.Rc, Ra: G.Ra, Ri: G.Ri,
  };
}

const REACH = 10; // ft; a curb farther than this from a place on the truck is not looked at

/** Each piece of a compiled chain gets the box it lies in, REACH ft wider all round, so far ones cost nothing. */
function boxed(cc) {
  const box = new Float64Array(4 * cc.n);
  cc.chain.forEach((p, k) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of flattenChain([p], 5, 0.2)) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    box[4 * k] = x0 - REACH; box[4 * k + 1] = y0 - REACH; box[4 * k + 2] = x1 + REACH; box[4 * k + 3] = y1 + REACH;
  });
  cc.box = box;
  return cc;
}

const D2 = new Float64Array(2);
/**
 * How far (x, y) is from a compiled chain on its free side (negative behind it), and which way is away from it:
 * out = [gap, ux, uy]. At a corner two pieces are equally near; the point is behind the curb only when it is behind both.
 * A chain farther than REACH away gives REACH.
 */
function gapTo(cc, x, y, out) {
  const { buf, box } = cc;
  let best = Infinity, free = false, at = -1;
  for (let p = 0; p < cc.n; p++) {
    const q = 4 * p;
    if (x < box[q] || y < box[q + 1] || x > box[q + 2] || y > box[q + 3]) continue;
    primDistance(buf, p * STRIDE, x, y, D2);
    const f = D2[1] * cc.side > 0;
    if (D2[0] < best - 1e-9) { best = D2[0]; free = f; at = p; }
    else if (D2[0] <= best + 1e-9 && f && !free) { free = true; at = p; }
  }
  if (at < 0) { out[0] = REACH; out[1] = 0; out[2] = 0; return; }
  const o = at * STRIDE;
  let nx, ny;
  // The nearest point of that piece, for the way straight away from it.
  if (buf[o] === 0) {
    let t = (x - buf[o + 1]) * buf[o + 5] + (y - buf[o + 2]) * buf[o + 6];
    t = t < 0 ? 0 : t > buf[o + 7] ? buf[o + 7] : t;
    nx = x - (buf[o + 1] + t * buf[o + 5]); ny = y - (buf[o + 2] + t * buf[o + 6]);
    if (best < 1e-6) { nx = -buf[o + 6] * cc.side; ny = buf[o + 5] * cc.side; free = true; }
  } else {
    const vx = x - buf[o + 5], vy = y - buf[o + 6], rho = Math.sqrt(vx * vx + vy * vy) || 1;
    if (Math.abs(Math.abs(rho - buf[o + 7]) - best) < 1e-9) {
      const s = (buf[o + 8] * (buf[o + 7] - rho) * cc.side > 0) === free ? -buf[o + 8] * cc.side : buf[o + 8] * cc.side;
      out[0] = free ? best : -best; out[1] = (s * vx) / rho; out[2] = (s * vy) / rho;
      return;
    }
    const ax = x - buf[o + 1], ay = y - buf[o + 2], bx = x - buf[o + 3], by = y - buf[o + 4];
    if (ax * ax + ay * ay <= bx * bx + by * by) { nx = ax; ny = ay; } else { nx = bx; ny = by; }
  }
  const l = Math.sqrt(nx * nx + ny * ny) || 1, s = free ? 1 : -1;
  out[0] = free ? best : -best; out[1] = (s * nx) / l; out[2] = (s * ny) / l;
}

// ---------------------------------------------------------------- the places on the truck that are watched

/**
 * The places on each side of the truck that the driver watches: { trailer, f, l, left } with f ft ahead of the front axle
 * (or of the hitch, on a trailer) and l ft to the left. tire: a wheel's outer face, else the body.
 */
function watched(v) {
  const h = v.width / 2;
  const at = [];
  const both = (trailer, f, tire) => { at.push({ trailer, f, l: h, left: true, tire }, { trailer, f, l: -h, left: false, tire }); };
  both(false, v.front, false);
  both(false, 0, true);
  both(false, -v.base, true);
  if (v.trailer) {
    both(true, -v.trailer / 3, false);
    both(true, (-2 * v.trailer) / 3, false);
    both(true, -v.trailer, true);
    both(true, -v.trailer - v.rear, false);
  } else {
    both(false, -v.base / 2, false);
    both(false, -v.base - v.rear, false);
  }
  return at;
}

// ---------------------------------------------------------------- where the driver starts from

/** The line a driver would aim for first: the middle of the entry lane, the middle of the circle, the middle of the exit
 * lane, out to where the whole truck is on the road beyond. Points about `h` ft apart, smoothed. */
function aim(G, i, j, v, h) {
  const A = G.legs[i], B = G.legs[j];
  const long = vehicleLength(v);
  const mid = (L, side, s) => {
    const q = side > 0 ? 0.5 * (L.entryIslandQ(s) + L.entryCurbQ(s)) : 0.5 * (L.exitIslandQ(s) + L.exitCurbQ(s));
    return L.P(s, side * q);
  };
  // It starts straight on the road before the splitter island, or beside a very long one, already in line with its lane.
  const beside = A.sBody + 130, s0 = beside + long < A.sNose ? beside : A.sNose + 12, s1 = B.sBody + long + 12;
  const pts = [];
  const step = 10;
  const sE = dot(A.entranceMid, A.u), sX = dot(B.exitMid, B.u);
  // A short straight piece first, in line with the lane, so the truck starts straight behind its front axle.
  for (let s = s0; s > sE + 6; s -= step) pts.push(mid(A, 1, s));
  pts.push(A.entranceMid);
  const th0 = Math.atan2(A.entranceMid.y, A.entranceMid.x), th1 = Math.atan2(B.exitMid.y, B.exitMid.x);
  const turn = wrap2Pi(th1 - th0), lead = 0.35;
  if (turn > 2 * lead + 0.05) {
    const n = Math.max(2, Math.ceil((turn - 2 * lead) / 0.15));
    for (let k = 0; k <= n; k++) pts.push(polar(G.Rm, th0 + lead + ((turn - 2 * lead) * k) / n));
  } else pts.push(polar(G.Rm + G.circWidth / 4, th0 + turn / 2));
  pts.push(B.exitMid);
  for (let s = sX + step; s < s1; s += step) pts.push(mid(B, -1, s));
  pts.push(mid(B, -1, s1));
  return { pts: smoothed(pts, h), start: s0 > A.sNose ? { x: -A.u.x, y: -A.u.y } : null };
}

function smoothed(pts, h) {
  let p = resampled(pts, 5);
  for (let round = 0; round < 6; round++) {
    p = p.map((q, k) => (k === 0 || k === p.length - 1 ? q : { x: (p[k - 1].x + 2 * q.x + p[k + 1].x) / 4, y: (p[k - 1].y + 2 * q.y + p[k + 1].y) / 4 }));
  }
  return resampled(p, h);
}

function resampled(pts, h) {
  let total = 0;
  for (let k = 1; k < pts.length; k++) total += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
  const n = Math.max(2, Math.round(total / h)), gap = total / n;
  const out = [pts[0]];
  let k = 1, done = 0, seg = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  for (let q = 1; q < n; q++) {
    while (k < pts.length - 1 && done + seg < q * gap) { done += seg; k++; seg = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y); }
    const f = seg > 0 ? (q * gap - done) / seg : 0;
    out.push({ x: pts[k - 1].x + (pts[k].x - pts[k - 1].x) * f, y: pts[k - 1].y + (pts[k].y - pts[k - 1].y) * f });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// ---------------------------------------------------------------- one step of the truck

const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** The truck one step of h ft on from z (at oz) with its wheels at angle d, into out (at oo). */
function step(z, oz, d, h, v, out, oo) {
  const a = z[oz + 2], b = z[oz + 3];
  const turn = (h * Math.sin(d)) / v.base;      // how far the tractor turns
  const chord = h * (1 - (turn * turn) / 24);   // the straight distance along that arc
  const way = a + 0.5 * turn + d;
  out[oo] = z[oz] + chord * Math.cos(way);
  out[oo + 1] = z[oz + 1] + chord * Math.sin(way);
  out[oo + 2] = a + turn;
  if (v.trailer) {
    const c = Math.cos(d) / v.trailer, am = a + 0.5 * turn;
    const bm = b + 0.5 * h * c * Math.sin(am - b);
    out[oo + 3] = b + h * c * Math.sin(am - bm);
  } else out[oo + 3] = a + turn;
  out[oo + 4] = d;
}

/** The slopes of step(): how the next place changes with this one's heading a, trailer heading b and wheel angle d. */
function slopes(z, oz, d, h, v, J) {
  const a = z[oz + 2], b = z[oz + 3];
  const sd = Math.sin(d), cd = Math.cos(d);
  const turn = (h * sd) / v.base, dt = (h * cd) / v.base;
  const chord = h * (1 - (turn * turn) / 24), dc = (-h * turn * dt) / 12;
  const way = a + 0.5 * turn + d, sw = Math.sin(way), cw = Math.cos(way), dw = 0.5 * dt + 1;
  J[0] = -chord * sw;                 // x with a
  J[1] = -chord * sw * dw + dc * cw;  // x with d
  J[2] = chord * cw;                  // y with a
  J[3] = chord * cw * dw + dc * sw;   // y with d
  J[4] = dt;                          // tractor heading with d
  if (v.trailer) {
    const L = v.trailer, am = a + 0.5 * turn;
    const s1 = Math.sin(am - b), c1 = Math.cos(am - b);
    const bm = b + (0.5 * h * cd * s1) / L;
    const s2 = Math.sin(am - bm), c2 = Math.cos(am - bm);
    const bmB = 1 - (0.5 * h * cd * c1) / L, bmA = (0.5 * h * cd * c1) / L, bmD = (-0.5 * h * sd * s1) / L;
    const k = (h * cd * c2) / L;
    J[5] = k * (1 - bmA);                                              // trailer heading with a
    J[6] = 1 - k * bmB;                                                // with b
    J[7] = (-h * sd * s2) / L - k * bmD + J[5] * 0.5 * dt;             // with d
  } else { J[5] = 1; J[6] = 0; J[7] = dt; }
}

// ---------------------------------------------------------------- what a place costs

const GAP = new Float64Array(3);

/**
 * The cost of the truck being at z, and with g and H given the slope and the bend of that cost (Gauss and Newton's: only
 * the slopes squared). `want` holds the clearances wanted: curb, island (the tractor to the apron's outer edge), inner
 * (the trailer to the apron's inner edge).
 */
function placeCost(z, oz, S, g, og, H, oH) {
  const { v, C, at, want, per } = S;
  const x = z[oz], y = z[oz + 1], a = z[oz + 2], b = z[oz + 3], d = z[oz + 4];
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  const hx = -v.base * ca, hy = -v.base * sa; // from the front axle to the hitch
  let cost = 0;
  const add = (short, ux, uy, ta, tb, share) => {
    // short: how many ft closer than wanted. Mild up to a foot short, then steeply more.
    const s2 = short * short, weight = share * per, w = weight * (1 + 2 * s2);
    cost += weight * s2 * (1 + s2);
    if (!g) return;
    const k1 = -2 * short * w, k2 = 2 * weight * (1 + 6 * s2);
    g[og] += k1 * ux; g[og + 1] += k1 * uy; g[og + 2] += k1 * ta; g[og + 3] += k1 * tb;
    H[oH] += k2 * ux * ux; H[oH + 1] += k2 * ux * uy; H[oH + 2] += k2 * ux * ta; H[oH + 3] += k2 * ux * tb;
    H[oH + 4] += k2 * uy * uy; H[oH + 5] += k2 * uy * ta; H[oH + 6] += k2 * uy * tb;
    H[oH + 7] += k2 * ta * ta; H[oH + 8] += k2 * ta * tb; H[oH + 9] += k2 * tb * tb;
  };
  for (let q = 0; q < at.length; q++) {
    const w = at[q];
    let rx, ry, px, py; // from the front axle (or the hitch) to the point, and the point
    if (w.trailer) {
      rx = w.f * cb - w.l * sb; ry = w.f * sb + w.l * cb;
      px = x + hx + rx; py = y + hy + ry;
    } else {
      rx = w.f * ca - w.l * sa; ry = w.f * sa + w.l * ca;
      px = x + rx; py = y + ry;
    }
    const slope = (ux, uy, short, weight) => {
      if (w.trailer) add(short, ux, uy, -uy * v.base * ca + ux * v.base * sa, uy * rx - ux * ry, weight);
      else add(short, ux, uy, uy * rx - ux * ry, 0, weight);
    };
    const r = Math.sqrt(px * px + py * py);
    if (!w.left) {
      gapTo(C.right, px, py, GAP);
      if (GAP[0] < want.curb) slope(GAP[1], GAP[2], want.curb - GAP[0], 1);
      continue;
    }
    if (r > C.Ri - 12) {
      gapTo(px * C.uA.x + py * C.uA.y >= px * C.uB.x + py * C.uB.y ? C.inLeft : C.outLeft, px, py, GAP);
      if (GAP[0] < want.curb) slope(GAP[1], GAP[2], want.curb - GAP[0], 1);
    }
    if (r < C.Ri && r > 1e-6) {
      const inner = w.trailer ? C.Ra + want.inner : C.Rc + want.island;
      if (r < inner) slope(px / r, py / r, inner - r, 1);
      // The trailer keeps off the apron where it can, for a little.
      if (w.trailer && w.tire && r < C.Rc) slope(px / r / 8, py / r / 8, (C.Rc - r) / 8, S.keepOff);
    }
  }
  // The islands' sharp ends against the truck's left side.
  const half = v.width / 2;
  for (let e = 0; e < 2; e++) {
    const E = C.ends[e];
    let ex = E.x - x, ey = E.y - y;
    let f = ex * ca + ey * sa, l = -ex * sa + ey * ca;
    if (f <= v.front && f >= -v.base && l > -half && l < half + want.curb) add(half + want.curb - l, sa, -ca, -f, 0, 1);
    if (!v.trailer) continue;
    ex -= hx; ey -= hy;
    f = ex * cb + ey * sb; l = -ex * sb + ey * cb;
    if (f <= 0 && f >= -v.trailer && l > -half && l < half + want.curb) add(half + want.curb - l, sb, -cb, -hy * sb - hx * cb, -f, 1);
  }
  // Turning the wheels far.
  cost += S.steer * per * d * d;
  if (g) { g[og + 4] += 2 * S.steer * per * d; H[oH + 14] += 2 * S.steer * per; }
  return cost;
}

/** At the end the truck is in the middle of the lane, lined up with the road. */
function endCost(z, oz, S, g, og, H, oH) {
  const { end } = S;
  const off = (z[oz] - end.x) * end.nx + (z[oz + 1] - end.y) * end.ny;
  const da = wrap(z[oz + 2] - end.way), db = wrap(z[oz + 3] - end.way);
  const cost = 2 * off * off + 400 * (da * da + db * db);
  if (g) {
    g[og] += 4 * off * end.nx; g[og + 1] += 4 * off * end.ny; g[og + 2] += 800 * da; g[og + 3] += 800 * db;
    H[oH] += 4 * end.nx * end.nx; H[oH + 1] += 4 * end.nx * end.ny; H[oH + 4] += 4 * end.ny * end.ny; H[oH + 7] += 800; H[oH + 9] += 800;
  }
  return cost;
}

// ---------------------------------------------------------------- the solver

export function createTruckWorkspace() {
  const n = MAX_STEPS + 2;
  return {
    z: new Float64Array(NX * n), zNew: new Float64Array(NX * n), u: new Float64Array(n), uNew: new Float64Array(n),
    k: new Float64Array(n), K: new Float64Array(NX * n), V: new Float64Array(25), Vx: new Float64Array(5),
    M: new Float64Array(25), Q: new Float64Array(25), Qx: new Float64Array(5), g: new Float64Array(5), H: new Float64Array(15), J: new Float64Array(8),
  };
}

// The place of each pair in H, which keeps the upper half of a 5 by 5 matrix.
const UP = [[0, 1, 2, 3, 10], [1, 4, 5, 6, 11], [2, 5, 7, 8, 12], [3, 6, 8, 9, 13], [10, 11, 12, 13, 14]];

function totalCost(z, u, n, S) {
  let c = 0;
  for (let k = 1; k <= n; k++) {
    c += placeCost(z, k * NX, S, null, 0, null, 0);
    c += S.rate * u[k - 1] * u[k - 1];
  }
  return c + endCost(z, n * NX, S, null, 0, null, 0);
}

/**
 * One truck through one movement. mv = { i, j } (leg indexes). Returns { n, h, z (the places, 5 numbers each), rounds,
 * cost } or null when the way through is too long to work out.
 */
export function steerThrough(G, mv, v, opts, ws) {
  const h = opts.step;
  const C = truckCurbs(G, mv.i, mv.j);
  const { pts: ref, start } = aim(G, mv.i, mv.j, v, h);
  const n = ref.length - 1;
  if (n > MAX_STEPS) return null;
  const B = G.legs[mv.j];
  const out = { x: B.u.x, y: B.u.y };
  const S = {
    v, C, at: watched(v), want: opts.want, limit: steerLimit(v), per: h / 4,
    steer: 0.4, rate: opts.rate / h, keepOff: v.apron ? 0.6 : 0,
    end: { x: ref[n].x, y: ref[n].y, nx: -out.y, ny: out.x, way: Math.atan2(out.y, out.x) },
  };
  const { z, zNew, u, uNew } = ws;
  // Start: the front axle follows the line aimed for, which gives the wheel angles; then drive it.
  const a0 = start ? Math.atan2(start.y, start.x) : Math.atan2(ref[1].y - ref[0].y, ref[1].x - ref[0].x);
  z[0] = ref[0].x; z[1] = ref[0].y; z[2] = a0; z[3] = a0; z[4] = 0;
  for (let k = 0; k < n; k++) {
    // Aim a little ahead of the next point, as a driver does, which keeps the first line steady.
    const t = ref[Math.min(n, k + 3)];
    const way = Math.atan2(t.y - z[k * NX + 1], t.x - z[k * NX]);
    let d = wrap(way - z[k * NX + 2]);
    if (d > S.limit) d = S.limit; else if (d < -S.limit) d = -S.limit;
    u[k] = d - z[k * NX + 4];
    step(z, k * NX, d, h, v, z, (k + 1) * NX);
  }
  let cost = totalCost(z, u, n, S);
  let damp = 1e-3, rounds = 0;
  const { V, Vx, M, Q, Qx, g, H, J, k: kk, K } = ws;
  for (; rounds < opts.rounds; rounds++) {
    // Back through the steps: V and Vx are the bend and slope of the cost still to come.
    g.fill(0); H.fill(0);
    placeCost(z, n * NX, S, g, 0, H, 0);
    endCost(z, n * NX, S, g, 0, H, 0);
    for (let p = 0; p < 5; p++) { Vx[p] = g[p]; for (let q = 0; q < 5; q++) V[p * 5 + q] = H[UP[p][q]]; }
    let gain = 0;
    for (let k = n - 1; k >= 0; k--) {
      const oz = k * NX;
      slopes(z, oz, z[oz + NX + 4], h, v, J);
      // M = V A, with A's few entries written out: columns x and y are V's own, a gathers x, y, a, b; b its own; d all.
      for (let p = 0; p < 5; p++) {
        const o = p * 5, vx = V[o], vy = V[o + 1], va = V[o + 2], vb = V[o + 3], vd = V[o + 4];
        M[o] = vx; M[o + 1] = vy;
        M[o + 2] = vx * J[0] + vy * J[2] + va + vb * J[5];
        M[o + 3] = vb * J[6];
        M[o + 4] = vx * J[1] + vy * J[3] + va * J[4] + vb * J[7] + vd;
      }
      for (let q = 0; q < 5; q++) {
        const mx = M[q], my = M[5 + q], ma = M[10 + q], mb = M[15 + q], md = M[20 + q];
        Q[q] = mx; Q[5 + q] = my;
        Q[10 + q] = mx * J[0] + my * J[2] + ma + mb * J[5];
        Q[15 + q] = mb * J[6];
        Q[20 + q] = mx * J[1] + my * J[3] + ma * J[4] + mb * J[7] + md;
      }
      Qx[0] = Vx[0]; Qx[1] = Vx[1];
      Qx[2] = Vx[0] * J[0] + Vx[1] * J[2] + Vx[2] + Vx[3] * J[5];
      Qx[3] = Vx[3] * J[6];
      Qx[4] = Vx[0] * J[1] + Vx[1] * J[3] + Vx[2] * J[4] + Vx[3] * J[7] + Vx[4];
      // The steering's own: it changes the wheel angle, so its slopes are the wheel angle's.
      const quu = Q[24] + 2 * S.rate, qu = Qx[4] + 2 * S.rate * u[k];
      const inv = 1 / (quu * (1 + damp) + 1e-9);
      kk[k] = -qu * inv;
      gain += qu * qu * inv;
      for (let q = 0; q < 5; q++) K[oz + q] = -Q[20 + q] * inv;
      for (let p = 0; p < 5; p++) {
        Vx[p] = Qx[p] + Q[20 + p] * kk[k] + K[oz + p] * (qu + quu * kk[k]);
        for (let q = 0; q < 5; q++) V[p * 5 + q] = Q[p * 5 + q] + Q[20 + p] * K[oz + q] + K[oz + p] * Q[20 + q] + quu * K[oz + p] * K[oz + q];
      }
      if (k > 0) {
        g.fill(0); H.fill(0);
        placeCost(z, oz, S, g, 0, H, 0);
        for (let p = 0; p < 5; p++) { Vx[p] += g[p]; for (let q = 0; q < 5; q++) V[p * 5 + q] += H[UP[p][q]]; }
      }
    }
    // Forward again with the change, less of it when it does not help.
    let ok = false, next = cost;
    for (let t = 1; t > 0.02; t *= 0.5) {
      for (let q = 0; q < NX; q++) zNew[q] = z[q];
      for (let k = 0; k < n; k++) {
        const o = k * NX;
        let du = t * kk[k];
        for (let q = 0; q < NX; q++) du += K[o + q] * (zNew[o + q] - z[o + q]);
        uNew[k] = u[k] + du;
        let d = zNew[o + 4] + uNew[k];
        if (d > S.limit) d = S.limit; else if (d < -S.limit) d = -S.limit;
        uNew[k] = d - zNew[o + 4];
        step(zNew, o, d, h, v, zNew, o + NX);
      }
      next = totalCost(zNew, uNew, n, S);
      if (next < cost) { ok = true; break; }
    }
    if (!ok) { damp = damp * 10 + 1e-3; if (damp > 1e3) break; continue; }
    z.set(zNew.subarray(0, (n + 1) * NX)); u.set(uNew.subarray(0, n));
    const fell = cost - next;
    cost = next;
    damp *= 0.3;
    if (fell < opts.enough * (1 + cost)) { rounds++; break; }
  }
  return { n, h, z: z.slice(0, (n + 1) * NX), rounds, cost, curbs: C };
}

/** The truck's places along a steered way, no more than `fine` ft apart: { x, y, a, b, steer } as follow() gives them. */
export function placesOf(run, v, fine = 2.5) {
  const parts = Math.max(1, Math.ceil(run.h / fine));
  const out = [], a = new Float64Array(5), b = new Float64Array(5);
  a.set(run.z.subarray(0, 5));
  out.push({ x: a[0], y: a[1], a: a[2], b: a[3], steer: 0 });
  for (let k = 0; k < run.n; k++) {
    const d = run.z[(k + 1) * NX + 4];
    a.set(run.z.subarray(k * NX, k * NX + 5));
    for (let q = 1; q <= parts; q++) {
      step(a, 0, d, run.h / parts, v, b, 0);
      out.push({ x: b[0], y: b[1], a: b[2], b: b[3], steer: d });
      a.set(b);
    }
  }
  return out;
}
