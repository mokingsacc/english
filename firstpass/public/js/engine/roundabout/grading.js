// How high the roundabout lies: the elevation of every place on it, from the numbers in Properties and the ground.
//
// The circle is one flat plate at `elevation`, leaning `tilt` percent down toward `tiltBearing`; the circulatory roadway
// slopes outward on it. Each leg leaves the circle at its `grade`, keeps that grade for two car lengths, then runs on
// vertical curves to meet the ground at its tie-in, crowned at its center line. In between the slope across the road turns
// from the circle's to the leg's. A number that is null is worked out from the ground: the plate by least squares round
// the outer edge of the circle, the grade of each leg so that its profile keeps closest to the ground, and its tie-in the
// shortest that keeps the leg's grade and vertical curves within the limits.
//
//   heights(G, round, rr, ground) -> { used, legs, circle, top(x, y), plate(x, y), legAt(x, y), tied(leg, s) }
//     ground   null, or { at(x, y) -> elevation or null } in the roundabout's own coordinates
//     used     the numbers the surface is built with: { elevation, tilt, tiltBearing, legs: [{ grade, tieIn }] }
//     legs     [{ L, s0 (where the leg's center line meets the circle), sTie, length, profile, end (the ground it meets, or null), groundAt(d) }]
//     top      the roadway's elevation, on the circle or a leg; plate: the circle's plate carried on
//   profileOf({ z0, grade, length, landing, end: { z, grade } | null }, rr) -> { at(d), pvis, grades, length }
//     pvis     [{ d, z, length, from, to (grades, percent), k, need, kind: 'crest' | 'sag' | null }], d from the circle
//
// Elevations in ft, distances in ft, grades in percent (up is positive, going away from the circle).

import { bearingVec, bearingOf, wrap2Pi, dot, DEG } from '../geom.js';

const ROUND_TO = 100;                    // worked-out numbers are kept to 0.01, as she would type them
const r2 = (v) => { const r = Math.round(v * ROUND_TO) / ROUND_TO; return r === 0 ? 0 : r; };
export const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---------------------------------------------------------------- the circle

/** The plate through the outer edge of the circle: what she gave, and the rest from the ground. */
function plateOf(G, round, rr, at) {
  const most = Math.max(0, rr.get('grade.circle.max') - rr.get('grade.circ'));
  const pts = [];
  if (at) for (let k = 0; k < 72; k++) { const a = k * 5 * DEG, x = G.Ri * Math.cos(a), y = G.Ri * Math.sin(a), z = at(x, y); if (z !== null) pts.push({ x, y, z }); }
  let tilt = round.tilt ?? 0, bearing = round.tiltBearing ?? 0, elevation = round.elevation ?? 0;
  const known = pts.length >= 36;
  if (known) {
    const n = pts.length, mean = (f) => pts.reduce((s, p) => s + f(p), 0) / n;
    const mx = mean((p) => p.x), my = mean((p) => p.y), mz = mean((p) => p.z);
    const xx = mean((p) => (p.x - mx) ** 2), yy = mean((p) => (p.y - my) ** 2), xy = mean((p) => (p.x - mx) * (p.y - my));
    const xz = mean((p) => (p.x - mx) * (p.z - mz)), yz = mean((p) => (p.y - my) * (p.z - mz)), det = xx * yy - xy * xy;
    const a = (xz * yy - yz * xy) / det, b = (yz * xx - xz * xy) / det;     // uphill
    if (round.tiltBearing === null) bearing = Math.hypot(a, b) > 5e-5 ? r2(bearingOf({ x: -a, y: -b })) : 0;
    if (round.tilt === null) { const u = bearingVec(bearing); tilt = r2(Math.min(most, Math.max(0, -100 * (a * u.x + b * u.y)))); }
    if (round.elevation === null) { const u = bearingVec(bearing); elevation = r2(mean((p) => p.z + (tilt / 100) * (p.x * u.x + p.y * u.y))); }
  }
  const u = bearingVec(bearing), k = tilt / 100;
  return { elevation, tilt, tiltBearing: bearing, known, at: (x, y) => elevation - k * (x * u.x + y * u.y) };
}

// ---------------------------------------------------------------- a leg's profile

const EVEN = (g) => ({ d: g, length: 0 });

export function profileOf({ z0, grade, length, landing, end }, rr) {
  const g1 = grade / 100;
  if (!end) return { at: (d) => z0 + g1 * d, pvis: [], grades: [grade], length };
  const kCrest = rr.get('grade.k.crest'), kSag = rr.get('grade.k.sag'), least = rr.get('grade.curve.min'), none = rr.get('grade.curve.none');
  const land = Math.min(landing, length / 3), room = length - land, g3 = end.grade / 100;
  const need = (change) => Math.max(least, Math.abs(change) * 100 * (change > 0 ? kSag : kCrest));
  const small = (change) => Math.abs(change) * 100 <= none + 1e-9;
  // The two curves, one after the landing and one before the tie-in, and the grade between them. How long the curves are
  // depends on that grade and the other way round, so it is gone through until it settles.
  let one = EVEN(land), two = EVEN(length), g2 = 0;
  const set = (l1, l2) => {
    one = { d: land + l1 / 2, length: l1 }; two = { d: length - l2 / 2, length: l2 };
    one.z = z0 + g1 * one.d; two.z = end.z - g3 * (length - two.d);
    g2 = (two.z - one.z) / (two.d - one.d);
  };
  const settle = (first, second) => {
    set(0, 0);
    for (let k = 0; k < 40; k++) {
      let l1 = first ? need(g2 - g1) : 0, l2 = second ? need(g3 - g2) : 0;
      if (l1 + l2 > room) { const f = room / (l1 + l2); l1 *= f; l2 *= f; }
      const off = Math.abs(l1 - one.length) + Math.abs(l2 - two.length);
      set(one.length + 0.7 * (l1 - one.length), two.length + 0.7 * (l2 - two.length));
      if (off < 1e-7) break;
    }
    return (first || small(g2 - g1)) && (second || small(g3 - g2));
  };
  // With no curve where the grade hardly changes; a curve comes in only where leaving it out would not do.
  for (const [first, second] of [[false, false], [false, true], [true, false], [true, true]]) if (settle(first, second)) break;
  const curve = (v, from, to) => {
    const a = (to - from) * 100;
    return { d: v.d, z: v.z, length: v.length, from: from * 100, to: to * 100, k: v.length > 0 && Math.abs(a) > 1e-9 ? v.length / Math.abs(a) : null, need: Math.abs(a) <= none ? null : a > 0 ? kSag : kCrest, kind: Math.abs(a) < 1e-9 ? null : a > 0 ? 'sag' : 'crest' };
  };
  const pvis = [curve(one, g1, g2), curve(two, g2, g3)];
  const at = (d) => {
    if (d >= length) return end.z + g3 * (d - length);
    const bend = (v, from, to) => { const x = d - (v.d - v.length / 2); return v.z - (from * v.length) / 2 + from * x + ((to - from) * x * x) / (2 * v.length); };
    if (two.length > 0 && d > two.d - two.length / 2) return bend(two, g2, g3);
    if (d > one.d + one.length / 2) return one.z + g2 * (d - one.d);
    if (one.length > 0 && d > one.d - one.length / 2) return bend(one, g1, g2);
    return z0 + g1 * d;
  };
  return { at, pvis, grades: [grade, g2 * 100, end.grade], length };
}

/** Whether a profile keeps the limits on a leg's grade and vertical curves: 0 when it does, else by how much it is out. */
function profileOut(p, rr) {
  const most = rr.get('grade.leg.max');
  let out = Math.max(0, Math.abs(p.grades[1] ?? 0) - most) / most;
  for (const v of p.pvis) if (v.need !== null) out = Math.max(out, v.need / Math.max(v.k ?? 0, 0.1) - 1);
  return out < 1e-3 ? 0 : out;
}

const SHORTEST = 50, LONGER = 25;   // ft; the tie-ins tried where she gave none

/** A leg from the circle to its tie-in: with the grade and the tie-in she gave, or the ones the ground asks for. */
function legProfile(G, L, lg, plate, rr, at) {
  const s0 = Math.sqrt(G.Ri * G.Ri - L.offset * L.offset), P0 = L.P(s0, 0), z0 = plate.at(P0.x, P0.y), landing = rr.get('grade.landing');
  const groundAt = (d) => { if (!at) return null; const p = L.P(s0 + d, 0); return at(p.x, p.y); };
  const far = L.sNose + G.lead - s0, STEP = 5, line = [];
  if (at) for (let d = 0; d <= far + 1e-6; d += STEP) line.push(groundAt(d));

  const build = (tieIn, most) => {
    const length = L.sNose + Math.min(tieIn, G.lead) - s0, zEnd = groundAt(length);
    let end = null;
    if (zEnd !== null) {
      const before = groundAt(length - 25), after = groundAt(length + 25);
      const slope = before !== null && after !== null ? (after - before) / 50 : after !== null ? (after - zEnd) / 25 : before !== null ? (zEnd - before) / 25 : 0;
      end = { z: zEnd, grade: Math.max(-12, Math.min(12, slope * 100)) };
    }
    const make = (grade) => profileOf({ z0, grade, length, landing, end }, rr);
    let grade = lg.grade ?? 0;
    if (lg.grade === null && end) {
      const off = (g) => {
        const p = make(g);
        let sum = 0;
        for (let k = 1; k * STEP < length && k < line.length; k += 2) if (line[k] !== null) sum += (p.at(k * STEP) - line[k]) ** 2;
        return sum;
      };
      // The best of 9 grades, then the bottom of the parabola through it and the two beside it.
      const step = most / 4, tries = Array.from({ length: 9 }, (_, k) => off((k - 4) * step));
      const k = tries.indexOf(Math.min(...tries));
      grade = (k - 4) * step;
      if (k > 0 && k < 8) { const [a, b, c] = [tries[k - 1], tries[k], tries[k + 1]], q = a - 2 * b + c; if (q > 0) grade += (step * (a - c)) / (2 * q); }
      grade = r2(Math.max(-most, Math.min(most, grade)));
    }
    const profile = make(grade);
    return { L, s0, sTie: s0 + length, length, z0, grade, tieIn, profile, end, groundAt, out: profileOut(profile, rr) };
  };

  const want = rr.get('grade.entry.want'), steepest = Math.max(want, rr.get('grade.entry.max'));
  const reaches = [];
  if (lg.tieIn !== null) reaches.push(lg.tieIn);
  else if (!at) reaches.push(Math.min(100, G.lead));
  else { for (let d = Math.min(SHORTEST, G.lead); d < G.lead; d += LONGER) reaches.push(d); reaches.push(G.lead); }
  let best = null;
  for (const most of lg.grade === null ? [want, steepest] : [want]) {
    for (const d of reaches) {
      const q = build(d, most);
      if (!best || (q.end && !best.end) || (!!q.end === !!best.end && q.out < best.out - 1e-9)) best = q;
      if (best.end && best.out === 0) return best;
    }
  }
  return best;
}

// ---------------------------------------------------------------- every place

export function heights(G, round, rr, ground) {
  const at = ground ? ground.at : null;
  const plate = plateOf(G, round, rr, at);
  const circ = rr.get('grade.circ') / 100, lane = rr.get('grade.lane') / 100, blend = rr.get('grade.blend');
  const legs = G.legs.map((L, i) => legProfile(G, L, round.legs[i], plate, rr, plate.known ? at : null));

  // Which leg a place belongs to: between two legs the ray through the middle of the corner parts them, softly.
  const order = G.ccw.map((i, k) => {
    const A = G.legs[i], B = G.legs[G.ccw[(k + 1) % G.ccw.length]], gap = wrap2Pi(B.theta - A.theta);
    const from = A.alphaT2, to = gap + B.alphaT2x, half = Math.max((to - from) / 2, Math.min(6 * DEG, gap / 6));
    return { a: i, b: B.idx, theta: A.theta, gap, mid: (from + to) / 2, half };
  });
  const legAt = (x, y) => {
    const t = Math.atan2(y, x);
    for (const c of order) {
      const off = wrap2Pi(t - c.theta);
      if (off <= c.gap) return { a: c.a, b: c.b, f: smooth((off - c.mid + c.half) / (2 * c.half)) };
    }
    return { a: order[0].a, b: order[0].b, f: 0 };
  };
  /** How far along the last stretch before the tie-in a place is, where everything draws down to the ground: 0 to 1. */
  const tied = (i, s) => {
    const q = legs[i];
    if (!q.end) return 0;
    const stretch = Math.max(10, Math.min(50, q.length / 3));
    return smooth((s - (q.sTie - stretch)) / stretch);
  };
  const onLeg = (i, x, y, r) => {
    const { L, s0, profile, z0 } = legs[i], p = { x, y }, s = dot(p, L.u), t = dot(p, L.rIn) + L.offset;
    const w = smooth((r - G.Ri) / blend), d = (1 - w) * (r - G.Ri) + w * (s - s0), k = G.Ri / r;
    const z = profile.at(d) + (1 - w) * (plate.at(x * k, y * k) - z0) - w * lane * Math.abs(t);
    const e = tied(i, s);
    if (!(e > 0)) return z;
    const g = at(x, y);
    return g === null ? z : z + e * (g - z);
  };
  const top = (x, y) => {
    const r = Math.hypot(x, y);
    if (r <= G.Ri) return plate.at(x, y) + circ * (G.Ri - Math.max(r, G.Rc));
    const { a, b, f } = legAt(x, y);
    return f <= 0 ? onLeg(a, x, y, r) : f >= 1 ? onLeg(b, x, y, r) : (1 - f) * onLeg(a, x, y, r) + f * onLeg(b, x, y, r);
  };
  return {
    used: { elevation: plate.elevation, tilt: plate.tilt, tiltBearing: plate.tiltBearing, legs: legs.map((q) => ({ grade: q.grade, tieIn: q.tieIn })) },
    known: plate.known, plate: plate.at, legs, legAt, tied, top,
  };
}
