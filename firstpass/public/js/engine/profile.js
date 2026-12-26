// The profile of a road center line: its grades and vertical curves, set out from points of vertical intersection
// (PVIs), and the ground under it. Stations are along the alignment in feet (alignment.js), elevations in feet, grades
// in percent. Vertical curves are parabolas, as highway profiles are.
//
//   profileOf(pvis) -> { pvis, start, end, low, high, steepest } or null with fewer than two PVIs   (kept with the list)
//     pvis: [{ s, z, length, in, out, change, k, kind: 'crest' | 'sag' | null, bvc, evc, turn: { s, z } | null, top }]
//       in and out are the grades before and after (null at the ends), k the feet for each percent of change, turn the
//       high or low point inside its curve, top how far the curve passes from its PVI (up positive)
//   levelAt(P, s) -> elevation or null outside it          gradeAt(P, s) -> percent or null
//   within(P, lo, hi) -> the part of a profile between two stations, as a profile; null when hardly any of it is there
//   cleanProfile(raw) -> { value, problems }   the list checked: in order of station, its curves clear of each other
//   groundAlong(L, at, step) -> [{ s, z }]   the ground under an alignment (at is ground.js groundAt); z null off it
//   compareGround(P, ground) -> { fill: {s, by} | null, cut: {s, by} | null, mean }   the most above, the most below
//   fitProfile(ground, { gradeMax, need(change) -> length, ... }) -> [{ s, z, length }]   the grades that follow the ground
//     most closely with no more PVIs than are worth having: steepest grade held, every curve as long as need() asks
import { stationText, pointAt } from './alignment.js';

export const PVI_MAX = 200;
const LEVEL = { min: -1000, max: 20000 };
const r3 = (v) => { const r = Math.round(v * 1000) / 1000; return r === 0 ? 0 : r; };
const fin = Number.isFinite;

const kept = new WeakMap();
export function profileOf(pvis) {
  if (!Array.isArray(pvis) || pvis.length < 2) return null;
  let P = kept.get(pvis);
  if (!P) { P = work(pvis); kept.set(pvis, P); }
  return P;
}

function work(list) {
  const n = list.length, g = [];
  for (let i = 0; i + 1 < n; i++) g.push(((list[i + 1].z - list[i].z) / (list[i + 1].s - list[i].s)) * 100);
  const pvis = list.map((p, i) => {
    const from = i ? g[i - 1] : null, to = i < n - 1 ? g[i] : null, inside = from !== null && to !== null, length = inside ? p.length || 0 : 0;
    const change = inside ? to - from : 0, bent = Math.abs(change) > 1e-9, bvc = p.s - length / 2, evc = p.s + length / 2;
    let turn = null;
    if (length > 0 && bent && from * to < 0) { const x = (length * -from) / change; turn = { s: bvc + x, z: p.z - (from / 100) * (length / 2) + (from / 100) * x + (change / 200 / length) * x * x }; }
    return { s: p.s, z: p.z, length, in: from, out: to, change, k: length > 0 && bent ? length / Math.abs(change) : null, kind: bent && inside ? (change < 0 ? 'crest' : 'sag') : null, bvc, evc, turn, top: (change * length) / 800 };
  });
  let low = Infinity, high = -Infinity;
  const P = { pvis, start: list[0].s, end: list[n - 1].s, steepest: g.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0) };
  for (const p of pvis) for (const s of [p.bvc, p.s, p.evc, ...(p.turn ? [p.turn.s] : [])]) { const z = levelAt(P, s); if (z !== null) { low = Math.min(low, z); high = Math.max(high, z); } }
  return Object.assign(P, { low, high });
}

/** The PVI whose curve station s is on, or the one the straight grade there starts from. */
function placeOf(P, s) {
  if (!P || s < P.start - 1e-6 || s > P.end + 1e-6) return null;
  const v = P.pvis;
  let lo = 0, hi = v.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (v[m].s <= s) lo = m; else hi = m; }
  if (v[lo].length && s < v[lo].evc) return { p: v[lo], curve: true };
  if (v[hi].length && s > v[hi].bvc) return { p: v[hi], curve: true };
  return { p: v[lo], curve: false };
}

export function levelAt(P, s) {
  const at = placeOf(P, s);
  if (!at) return null;
  const { p } = at;
  if (!at.curve) return p.z + ((p.out ?? p.in) / 100) * (s - p.s);
  const x = s - p.bvc;
  return p.z - (p.in / 100) * (p.length / 2) + (p.in / 100) * x + (p.change / 200 / p.length) * x * x;
}

export function gradeAt(P, s) {
  const at = placeOf(P, s);
  if (!at) return null;
  return at.curve ? at.p.in + (at.p.change * (s - at.p.bvc)) / at.p.length : at.p.out ?? at.p.in;
}

/** A curve cut short at lo or hi stays the same parabola: its PVI goes to the middle of what is left, where the two end grades meet. */
export function within(P, lo, hi) {
  if (!P || (P.start >= lo - 0.005 && P.end <= hi + 0.005)) return P;
  const a = Math.max(P.start, lo), b = Math.min(P.end, hi);
  if (!(b - a >= 1)) return null;
  const list = [{ s: a, z: levelAt(P, a) }];
  for (const p of P.pvis) {
    const from = Math.max(p.bvc, a), to = Math.min(p.evc, b), s = (from + to) / 2;
    if (p.in === null || p.out === null || to < from || s - a < 0.01 || b - s < 0.01) continue;
    list.push(to - from > 0.02 ? { s, z: levelAt(P, from) + (gradeAt(P, from) / 100) * (s - from), length: to - from } : { s, z: levelAt(P, s) });
  }
  list.push({ s: b, z: levelAt(P, b) });
  return profileOf(list);
}

/** A profile checked: each PVI a station, an elevation and, between the ends, a curve length; put in order of station. */
export function cleanProfile(raw) {
  const bad = (t) => ({ value: null, problems: [t] });
  if (raw === undefined || raw === null) return { value: [], problems: [] };
  if (!Array.isArray(raw)) return bad('The profile must be a list of PVIs, each with s (station, ft), z (elevation, ft) and length (of its vertical curve, ft).');
  if (!raw.length) return { value: [], problems: [] };
  if (raw.length < 2) return bad('A profile needs at least 2 PVIs: one at each end.');
  if (raw.length > PVI_MAX) return bad(`A profile has at most ${PVI_MAX} PVIs; this one has ${raw.length}.`);
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const p = Array.isArray(raw[i]) ? { s: raw[i][0], z: raw[i][1], length: raw[i][2] } : raw[i], who = `PVI ${i + 1}`;
    if (!p || typeof p !== 'object') return bad(`${who} must have s (station), z (elevation) and length (its vertical curve), in ft.`);
    if (!fin(p.s) || Math.abs(p.s) > 1e7) return bad(`The station of ${who} must be a number in ft, such as 1050 for 10+50.`);
    if (!fin(p.z) || p.z < LEVEL.min || p.z > LEVEL.max) return bad(`The elevation of ${who} must be a number from ${LEVEL.min} to ${LEVEL.max} ft.`);
    const length = p.length ?? 0;
    if (!fin(length) || length < 0 || length > 1e6) return bad(`The curve length of ${who} must be a number of feet, or 0 for no curve.`);
    out.push({ s: r3(p.s), z: r3(p.z), ...(length ? { length: r3(length) } : {}) });
  }
  out.sort((a, b) => a.s - b.s);
  delete out[0].length;
  delete out[out.length - 1].length;
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i], b = out[i + 1], gap = b.s - a.s, want = ((a.length || 0) + (b.length || 0)) / 2;
    if (gap < 0.5) return bad(`Two PVIs are at station ${stationText(a.s)}. Each needs a station of its own.`);
    if (Math.abs(b.z - a.z) / gap > 1) return bad(`The grade between stations ${stationText(a.s)} and ${stationText(b.s)} is steeper than 100 percent.`);
    if (want > gap + 0.002) {
      return bad(`The vertical curves do not fit between stations ${stationText(a.s)} and ${stationText(b.s)}: they take ${want.toFixed(2)} ft and there are ${gap.toFixed(2)}. Shorten a curve, or move the PVIs apart.`);
    }
  }
  return { value: out, problems: [] };
}

export function groundAlong(L, at, step = 10) {
  const out = [];
  if (!at || !L.elements.length) return out;
  const n = Math.max(1, Math.min(4000, Math.ceil(L.length / step)));
  for (let i = 0; i <= n; i++) { const d = (L.length * i) / n, q = pointAt(L, d), z = at(q.x, q.y); out.push({ s: L.start + d, z: fin(z) ? z : null }); }
  return out;
}

export function compareGround(P, ground) {
  let fill = null, cut = null, sum = 0, n = 0;
  for (const q of ground) {
    if (q.z === null) continue;
    const z = levelAt(P, q.s);
    if (z === null) continue;
    const by = z - q.z;
    sum += by; n++;
    if (by > 0 && (!fill || by > fill.by)) fill = { s: q.s, by };
    if (by < 0 && (!cut || by < cut.by)) cut = { s: q.s, by };
  }
  return { fill, cut, mean: n ? sum / n : null };
}

/**
 * The profile that follows the ground most closely. Its two ends stay on the ground. For each number of PVIs the
 * stations and elevations are moved, by ever smaller steps, as long as the ground is met better (the mean of the squares
 * of the heights between them), with the steepest grade held and every curve as long as need(change) asks. The number of
 * PVIs kept is the one past which another no longer brings the grades closer by the share asked for (better). The work is
 * on at most 160 places along the line, and moving a PVI is judged on the pieces it touches alone, so it is quick.
 */
export function fitProfile(ground, { gradeMax, need, most = 40, better = 0.12, close = 0.25, step = 10 }) {
  const known = ground.filter((q) => q.z !== null);
  if (known.length < 2) return null;
  const every = Math.max(1, Math.floor(known.length / 160)), g = known.filter((q, i) => i % every === 0 || i === known.length - 1);
  const s0 = g[0].s, all = g[g.length - 1].s - s0, G = gradeMax / 100;
  if (!(all > 20)) return null;
  const z0 = g[0].z, z1 = Math.max(z0 - G * all, Math.min(z0 + G * all, g[g.length - 1].z));   // the far end, unless the steepest grade cannot reach it
  const from = (s) => { let lo = 0, hi = g.length; while (lo < hi) { const m = (lo + hi) >> 1; if (g[m].s < s) lo = m + 1; else hi = m; } return lo; };
  const groundAt = (s) => { const i = Math.max(1, Math.min(g.length - 1, from(s))), p = g[i - 1], q = g[i]; return p.z + ((q.z - p.z) * (s - p.s)) / (q.s - p.s); };
  const grade = (v, i) => (v[i + 1].z - v[i].z) / (v[i + 1].s - v[i].s);
  /** The curve at PVI i: as long as its change of grade asks, in whole steps for the finished profile. */
  const curve = (v, i, whole) => { if (i < 1 || i > v.length - 2) return 0; const l = need((grade(v, i) - grade(v, i - 1)) * 100); return whole && l ? Math.ceil(l / step - 1e-6) * step : l; };
  /** What the piece from PVI i to the next costs: squares of its heights off the ground, and all that is wrong with it. */
  const piece = (v, i, whole) => {
    const a = v[i], b = v[i + 1], gr = grade(v, i), la = curve(v, i, whole), lb = curve(v, i + 1, whole);
    const steep = Math.max(0, Math.abs(gr) - G) * 4000, tight = Math.max(0, (la + lb) / 2 - (b.s - a.s)) * 0.5;
    const ka = la ? (gr - grade(v, i - 1)) / (2 * la) : 0, kb = lb ? (grade(v, i + 1) - gr) / (2 * lb) : 0;
    let sum = 0;
    for (let k = from(a.s), end = i + 2 === v.length ? g.length : from(b.s); k < end; k++) {
      const q = g[k], x = la / 2 - (q.s - a.s), y = lb / 2 - (b.s - q.s);
      let off = a.z + gr * (q.s - a.s) - q.z;
      if (x > 0) off += ka * x * x;
      if (y > 0) off += kb * y * y;
      sum += off * off;
    }
    return sum + (steep * steep + tight * tight + (whole && steep + tight > 1e-6 ? 1e6 : 0)) * g.length;   // round figures have to be right, not nearly
  };
  /** Moves the PVIs between the ends to where the ground is met best. whole: stations stay on the step, elevations round. */
  const improve = (v, whole = false) => {
    const n = v.length - 1, cost = Array.from({ length: n }, (_, i) => piece(v, i, whole)), total = () => cost.reduce((t, c) => t + c, 0) / g.length;
    const least = whole ? step : 2, fine = whole ? 0.01 : 0.02, now = new Array(4);
    let ds = whole ? step * 4 : all / (v.length * 3), dz = whole ? 0.64 : Math.max(1, Math.sqrt(total()));
    for (let round = 0; round < 80; round++) {
      let moved = false;
      for (let i = 1; i < n; i++) {
        for (const [ks, kz] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const was = v[i], next = { s: was.s + ks * ds, z: was.z + kz * dz };
          if (whole) next.z = Math.round(next.z * 100) / 100;
          if (next.s - v[i - 1].s < 20 || v[i + 1].s - next.s < 20) continue;
          v[i] = next;
          const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 1);
          let gain = 0;
          for (let k = a; k <= b; k++) { now[k - a] = piece(v, k, whole); gain += cost[k] - now[k - a]; }
          if (gain > 1e-7 * g.length) { for (let k = a; k <= b; k++) cost[k] = now[k - a]; moved = true; } else v[i] = was;
        }
      }
      if (moved) continue;
      if (ds <= least && dz <= fine) break;
      ds = Math.max(least, whole ? Math.round(ds / 2 / step) * step : ds / 2);
      dz = Math.max(fine, dz / 2);
    }
    return total();
  };
  const spaced = (n) => Array.from({ length: n }, (_, i) => { const s = s0 + (all * i) / (n - 1); return { s, z: i === 0 ? z0 : i === n - 1 ? z1 : groundAt(s) }; });
  // One more PVI at a time, put in where the grades are farthest from the ground, looking well past the best so far: over
  // rolling ground the gain comes only once there are enough of them.
  const worth = -2 * Math.log(1 - better), score = (c, n) => Math.log(Math.max(c, 1e-6)) + worth * n;
  let now = spaced(2), best = now, c = improve(now), top = score(c, 2);
  for (let n = 3, past = 0; n <= most && past < 4 + n / 2 && Math.sqrt(c) > close && all / (n - 1) > 60; n++) {
    const tries = n <= 6 ? [spaced(n)] : [];
    let far = 0, where = null, i = 0;
    for (const q of g) {
      while (i < now.length - 2 && q.s > now[i + 1].s) i++;
      const away = Math.abs(now[i].z + grade(now, i) * (q.s - now[i].s) - q.z);
      if (away > far && q.s - now[i].s > 25 && now[i + 1].s - q.s > 25) { far = away; where = { i, q }; }
    }
    if (where) { const v = now.map((p) => ({ ...p })); v.splice(where.i + 1, 0, { s: where.q.s, z: where.q.z }); tries.push(v); }
    if (!tries.length) break;
    c = Infinity;
    for (const v of tries) { const k = improve(v); if (k < c) { c = k; now = v; } }
    const mine = score(c, n);
    if (mine < top) { best = now; top = mine; past = 0; } else past++;
  }
  // Round figures: stations to the step, elevations to a hundredth, curves up to the next step; then settled once more.
  const v = best.map((p, i) => (i === 0 || i === best.length - 1 ? { ...p } : { s: Math.round(p.s / step) * step, z: Math.round(p.z * 100) / 100 }));
  improve(v, true);
  const lengths = v.map((_, i) => curve(v, i, true));
  // What still does not fit (ground too broken for the speed) is cut to the room there is; the checks then say it is short.
  for (let i = 0; i + 1 < v.length; i++) {
    const gap = v[i + 1].s - v[i].s, want = (lengths[i] + lengths[i + 1]) / 2;
    if (want > gap) for (const k of [i, i + 1]) lengths[k] = Math.floor((lengths[k] * gap) / want);
  }
  return v.map((p, i) => ({ s: r3(p.s), z: r3(p.z), ...(lengths[i] ? { length: r3(lengths[i]) } : {}) }));
}
