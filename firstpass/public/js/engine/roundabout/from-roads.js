// The legs of a roundabout from the center lines of the roads that meet there, so a design starts on the real roads: one leg
// for each way a road goes out from the circle, with the bearing and the offset of the straight line that lies closest to the
// road over the length of a leg. Pure; FITLEGS, the Import window, the public roads and the connector all use it.
//   armsAt(center, icd, roads)      [{ bearing, offsetLeft, road, name, speed }] clockwise from north
//     roads [{ name?, speed?, pts: [{ x, y }] }], the first the most important: at most LEG_COUNT.max arms, none within NARROW of another
//   crossings(roads, near?, only?)  [{ x, y, a, b, angle }] where two of them (roads a and b) cross, or one ends at the other, and at what angle
//                                   (degrees, 90 square); nearest to near first. only(a, b): the pairs to look at
//   legsFrom(round, roads, { center?, rules? })  the change to the legs: { ok, why?, set: [{ id, was, values }], add: [{ values }],
//     remove: [id], arms, icd: null or the circle these legs take when the one there is too small to build them on, tight: true when
//     no circle up to ROOM ft wider holds them }
//     Each arm takes the leg that points most nearly its way, with all that leg's own sizes; a leg no road goes to is removed
//     when three roads or more come in. values holds bearing and offsetLeft, the road's speed when it is known, and a name when the leg's
//     was one of ours ("East leg" becomes "Lake Wohlford Rd east leg").
import { LEG_COUNT, paramFor } from './params.js';
import { compassName } from '../format.js';
import { DEG } from '../geom.js';
import { derive } from './derive.js';
import { defaultLeg } from './model.js';
import { resolveRules } from '../rules.js';

const OUT = 15;        // ft beyond the circle where a leg's straight run begins
const RUN = 220;       // ft of road the leg is laid along
const LEAST = 60;      // ft of road that make an arm: a stub shorter than this is not one
const GAP = 60;        // ft a road may stop short of the circle's curb and still come to it
const STEP = 5;        // ft between the places of a road looked at
const SAME = 6;        // degrees: two lines closer than this are one road, drawn as two carriageways or twice
const NARROW = 25;     // degrees: two roads closer than this cannot both be legs; the first one is
const ROOM = 100;      // ft a circle is made wider, at most, to hold legs that stand close together
const NAME_MAX = 40;
const ENDS = 40;       // ft from another road at which a road that ends there meets it (a T junction drawn short of the center line)
const APART = 60;      // ft: one crossing of the same two roads closer than this to another is the same place
const OURS = /^(?:.+ )?(?:north|northeast|east|southeast|south|southwest|west|northwest) leg(?: \d+)?$/i;
const UNNAMED = /^(?:alignment|polyline|line|road|feature line|centerline|center line)?[\s#-]*\d*$/i;

const turn = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const r2 = (v) => Math.round(v * 100) / 100 + 0;   // never minus nothing

/** The places along a road within reach of the circle, every STEP ft, in runs that go out from it. */
function runsOf(C, r1, r2out, pts) {
  const runs = [];
  let run = null, before = Infinity;
  const end = () => { if (run && run.pts.length > 1) runs.push(run); run = null; };
  const look = (x, y) => {
    const d = Math.hypot(x - C.x, y - C.y);
    if (d >= r1 && d <= r2out) { if (!run) run = { pts: [], from: before }; run.pts.push({ x, y, d }); } else { if (run) run.to = d; end(); }
    before = d;
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(len / STEP));
    // A long straight far from here is passed over in one step.
    const t = len > 0 ? Math.max(0, Math.min(1, ((C.x - a.x) * (b.x - a.x) + (C.y - a.y) * (b.y - a.y)) / (len * len))) : 0;
    if (Math.hypot(a.x + (b.x - a.x) * t - C.x, a.y + (b.y - a.y) * t - C.y) > r2out) { if (run) run.to = Infinity; end(); before = Infinity; continue; }
    for (let k = i ? 1 : 0; k <= n; k++) look(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n);
  }
  if (run) run.to = Infinity;
  end();
  // One that comes from inside the circle, or whose end lies close to its curb.
  return runs.filter((r) => {
    const a = r.pts[0].d, b = r.pts[r.pts.length - 1].d, reach = Math.max(...r.pts.map((p) => p.d)) - Math.min(...r.pts.map((p) => p.d));
    return reach >= LEAST && (r.from < r1 || r.to < r1 || Math.min(a, b) < r1 + GAP);
  });
}

/** The straight line closest to a run, heading out from the circle: its bearing and how far it passes to the left of the center. */
function lineOf(C, run) {
  let mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
  for (const p of run) { mx += p.x - C.x; my += p.y - C.y; }
  mx /= run.length; my /= run.length;
  for (const p of run) { const dx = p.x - C.x - mx, dy = p.y - C.y - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
  const a = Math.atan2(2 * xy, xx - yy) / 2;
  let ux = Math.cos(a), uy = Math.sin(a);
  if (ux * mx + uy * my < 0) { ux = -ux; uy = -uy; }
  return { bearing: ((Math.atan2(ux, uy) / DEG) % 360 + 360) % 360, offsetLeft: mx * uy - my * ux };
}

const boxOf = (pts) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; } return { x0, y0, x1, y1 }; };
const apart = (a, b, m) => a.x0 > b.x1 + m || b.x0 > a.x1 + m || a.y0 > b.y1 + m || b.y0 > a.y1 + m;
/** The closest place to P on a line, and how far. */
function closest(P, pts) {
  let best = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, w = dx * dx + dy * dy, t = w > 0 ? Math.max(0, Math.min(1, ((P.x - a.x) * dx + (P.y - a.y) * dy) / w)) : 0;
    const x = a.x + dx * t, y = a.y + dy * t, d = Math.hypot(P.x - x, P.y - y);
    if (!best || d < best.d) best = { x, y, d, i };
  }
  return best;
}

/** The angle two segments cross at, 0 to 90 degrees. */
const angleOf = (a, b, c, d) => { const g = Math.abs(Math.atan2((b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x), (b.x - a.x) * (d.x - c.x) + (b.y - a.y) * (d.y - c.y))) / DEG; return g > 90 ? 180 - g : g; };

export function crossings(roads, near = null, only = null) {
  const L = (roads || []).map((r) => ({ pts: r.pts || [], box: boxOf(r.pts || []) })), out = [];
  const add = (x, y, a, b, angle) => { if (!out.some((c) => c.a === a && c.b === b && Math.hypot(c.x - x, c.y - y) < APART)) out.push({ x, y, a, b, angle }); };
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    if ((only && !only(i, j)) || L[i].pts.length < 2 || L[j].pts.length < 2 || apart(L[i].box, L[j].box, ENDS)) continue;
    const A = L[i].pts, B = L[j].pts;
    for (let p = 0; p + 1 < A.length; p++) {
      const a = A[p], b = A[p + 1], box = boxOf([a, b]);
      if (apart(box, L[j].box, 0)) continue;
      for (let q = 0; q + 1 < B.length; q++) {
        const c = B[q], d = B[q + 1], D = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
        if (Math.abs(D) < 1e-9) continue;
        const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / D, u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / D;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) add(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, i, j, angleOf(a, b, c, d));
      }
    }
    for (const [from, to] of [[A, B], [B, A]]) for (const [e, on] of [[from[0], from[1]], [from[from.length - 1], from[from.length - 2]]]) { const c = closest(e, to); if (c && c.d <= ENDS) add(c.x, c.y, i, j, angleOf(e, on, to[c.i], to[c.i + 1])); }
  }
  return near ? out.sort((a, b) => Math.hypot(a.x - near.x, a.y - near.y) - Math.hypot(b.x - near.x, b.y - near.y)) : out;
}

export function armsAt(center, icd, roads) {
  const r1 = icd / 2 + OUT, out = [];
  (roads || []).forEach((road, i) => {
    for (const run of runsOf(center, r1, r1 + RUN, road.pts || [])) {
      const arm = { ...lineOf(center, run.pts), road: i, name: String(road.name || '').trim(), speed: Number.isFinite(road.speed) ? road.speed : null, n: 1 };
      const near = out.map((o) => ({ o, d: turn(o.bearing, arm.bearing) })).sort((a, b) => a.d - b.d)[0];
      if (near && near.d < SAME) {
        // The same road again: the line between the two.
        const o = near.o, step = ((arm.bearing - o.bearing + 540) % 360) - 180;
        o.n += 1;
        o.bearing = ((o.bearing + step / o.n) % 360 + 360) % 360;
        o.offsetLeft += (arm.offsetLeft - o.offsetLeft) / o.n;
        if (!o.name) o.name = arm.name;
        if (o.speed === null) o.speed = arm.speed;
      } else if (!near || near.d >= NARROW) out.push(arm);
    }
  });
  const side = paramFor('legs.*.offsetLeft');
  return out.slice(0, LEG_COUNT.max).map(({ n, bearing, offsetLeft, ...a }) => ({ bearing: r2(bearing) % 360, offsetLeft: r2(Math.max(side.min, Math.min(side.max, offsetLeft))), ...a })).sort((a, b) => a.bearing - b.bearing);
}

/** What the leg along an arm is called: the road's name with the side it lies on. */
function nameFor(arm, taken) {
  const side = compassName(arm.bearing).name;
  let name = `${side} leg`;
  if (arm.name && !UNNAMED.test(arm.name)) {
    const tail = ` ${side.toLowerCase()} leg`, room = NAME_MAX - tail.length - 2;
    name = `${arm.name.length > room ? arm.name.slice(0, room).trim() : arm.name}${tail}`;
  }
  let out = name;
  for (let n = 2; taken.has(out); n++) out = `${name} ${n}`;
  taken.add(out);
  return out;
}

/** The round as a plan leaves it, at this circle. */
function planned(round, center, { set, add, remove }, icd) {
  const legs = round.legs.filter((l) => !remove.includes(l.id)).map((l) => { const s = set.find((x) => x.id === l.id); return s ? { ...l, ...s.values } : l; });
  add.forEach(({ values }, i) => legs.push({ ...defaultLeg(values.bearing), id: `new${i}`, ...values }));
  return { ...round, center, icd, legs };
}
/** The smallest circle, in steps of 5 ft from the one there, the planned legs can be built on: null when that is the one there. */
function circleFor(round, center, plan, rules) {
  const rr = resolveRules(rules || {}), most = Math.min(round.icd + ROOM, paramFor('icd').max);
  if (derive(planned(round, center, plan, round.icd), rr).ok) return { icd: null, tight: false };
  for (let d = Math.floor(round.icd / 5) * 5 + 5; d <= most; d += 5) if (derive(planned(round, center, plan, d), rr).ok) return { icd: d, tight: false };
  return { icd: null, tight: true };
}

export function legsFrom(round, roads, { center = round.center, rules = null } = {}) {
  const arms = armsAt(center, round.icd, roads), speed = paramFor('legs.*.approachSpeed');
  if (!arms.length) return { ok: false, why: 'None of these roads comes to the circle.', arms, set: [], add: [], remove: [], icd: null, tight: false };
  const pairs = arms.flatMap((arm, a) => round.legs.map((leg, l) => ({ a, l, d: turn(arm.bearing, leg.bearing) }))).sort((p, q) => p.d - q.d);
  const legOf = new Map(), used = new Set();
  for (const p of pairs) if (!legOf.has(p.a) && !used.has(p.l)) { legOf.set(p.a, p.l); used.add(p.l); }
  // Three roads or more are the whole junction, so a leg no road goes to is taken away; one road alone leaves the legs across it.
  const remove = arms.length >= LEG_COUNT.min ? round.legs.filter((leg, l) => !used.has(l)).map((leg) => leg.id) : [];
  const taken = new Set(round.legs.filter((leg, l) => !remove.includes(leg.id) && !(used.has(l) && OURS.test(leg.name))).map((leg) => leg.name));
  const values = (arm, leg) => ({
    bearing: arm.bearing, offsetLeft: arm.offsetLeft,
    ...(arm.speed !== null && arm.speed >= speed.min && arm.speed <= speed.max ? { approachSpeed: arm.speed } : {}),
    ...(!leg || OURS.test(leg.name) ? { name: nameFor(arm, taken) } : {}),
  });
  const set = [], add = [];
  arms.forEach((arm, a) => {
    const leg = legOf.has(a) ? round.legs[legOf.get(a)] : null, v = values(arm, leg);
    if (leg) set.push({ id: leg.id, was: leg, values: v }); else add.push({ values: v });
  });
  return { ok: true, arms, set, add, remove, ...circleFor(round, center, { set, add, remove }, rules) };
}
