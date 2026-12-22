// Find a design: the shape that keeps every limit and is best at one thing, looked for by trying many. She says what may
// change and how far, what has to be kept (the standards' limits, her own), and what to make best; the search tries
// shapes, each worked out by the same evaluate() as the drawing, and learns from every round where the good ones lie
// (CMA-ES, covariance matrix adaptation: Hansen, "The CMA Evolution Strategy: A Tutorial", arXiv 1604.00772).
//
//   const s = createSearch({ round, rules, lines, vary, each, goal, standard, trucks, seed })
//   s.next() -> { tried, best, kept, cost }        one round of shapes; call it until s.done() or she stops it
//   s.answers(3) -> [{ round, ok, broken, cost, result }]        the best different shapes, each worked out in full
//
//   vary: [{ path, min, max }] with the paths of the parameter table ('icd', 'legs.*.entryRadius'), and { path: 'center',
//     max } for how far the center may move. each: every leg has values of its own; without it, one value for all of them.
//   goal: a GOALS id.
// Every value tried is a whole step of its parameter (1 ft of radius, half a foot of width), so what it finds can be built
// as it is and reads clean. It runs in a worker on the page (app/search-worker.js); nothing in it is random but its seed.

import { evaluate } from './evaluate.js';
import { derive } from './roundabout/derive.js';
import { resolveRules } from './rules.js';
import { paramFor, legField } from './roundabout/params.js';
import { VEHICLES, vehicleLength } from './vehicles.js';
import { measuresOfShape, measureById } from './measures.js';
import { limitsOf, standardLimits, past } from './limits.js';

/** What a search can change, with the range to start from (single lane: NCHRP Research Report 1043, chapter 10) and whether it is ticked at first. */
export const VARY = [
  { path: 'icd', min: 100, max: 180, on: true }, { path: 'circWidth', min: 14, max: 22, on: true }, { path: 'apronWidth', min: 0, max: 16, on: true },
  { path: 'legs.*.entryWidth', min: 14, max: 20, on: true }, { path: 'legs.*.entryRadius', min: 50, max: 100, on: true },
  { path: 'legs.*.exitWidth', min: 15, max: 24, on: true }, { path: 'legs.*.exitRadius', min: 50, max: 200, on: true },
  { path: 'legs.*.offsetLeft', min: 0, max: 20, on: true }, { path: 'legs.*.splitterWidth', min: 6, max: 24, on: true }, { path: 'center', max: 20, on: false },
];
export const varyLabel = (path) => (path === 'center' ? 'Center, moved by at most' : (paramFor(path) || {}).label || path);

export const GOALS = [
  { id: 'closest', label: 'Change as little as possible' },
  { id: 'size.land', label: 'Least land taken' },
  { id: 'row.gap', label: 'Most room to the right of way line' },
  { id: 'speed.entry', label: 'Slowest fastest entry' },
  { id: 'truck.gap', label: 'Most room between trucks and curbs' },
  { id: 'angle.entry', label: 'Entry angles nearest 30 degrees' },
  { id: 'cross.entry', label: 'Shortest crossings' },
];

// How much of each unit counts as one step past a limit, so a foot, a mile an hour and a few degrees weigh alike.
const SCALE = { ft: 1, mph: 1, degrees: 2, 'sq ft': 500 };
const ROOM = 0.15;                                 // how far inside a limit counts as clear of it, in the same steps
// What a shape is marked with: it cannot be built, a limit on its sizes and angles is broken, one on its speeds, a truck
// does not fit. The first two take a fraction of the time, so the slow parts are worked out for good shapes only.
const BUILT = 1e6, SIZES = 1e5, SPEEDS = 1e4, TRUCKS = 1e3;

/** A repeatable source of random numbers (mulberry32), and normal ones from it. */
function random(seed) {
  let a = seed >>> 0, spare = null;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const normal = () => { if (spare !== null) { const s = spare; spare = null; return s; } let u, v, q; do { u = 2 * next() - 1; v = 2 * next() - 1; q = u * u + v * v; } while (q >= 1 || q === 0); const k = Math.sqrt((-2 * Math.log(q)) / q); spare = v * k; return u * k; };
  return { next, normal };
}

/** The eigenvectors and eigenvalues of a small symmetric matrix (Jacobi's rotations): { V, w }, V[row][column]. */
export function eigen(M) {
  const n = M.length, A = M.map((r) => r.slice()), V = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(A[p][q]) < 1e-300) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const x = A[p][k], y = A[q][k]; A[p][k] = c * x - s * y; A[q][k] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
    }
  }
  return { V, w: A.map((r, i) => r[i]) };
}

/** The variables of a search: each { label, min, max, step, start, put(round, value) }. */
export function variablesOf(round, vary, each = false) {
  const out = [];
  for (const v of vary) {
    if (v.path === 'center') {
      for (const k of ['x', 'y']) out.push({ key: `center.${k}`, min: -v.max, max: v.max, step: 0.5, start: 0, put: (r, d) => { r.center[k] = Math.round((round.center[k] + d) * 1000) / 1000; } });
      continue;
    }
    const p = paramFor(v.path);
    if (!p) continue;
    const lo = Math.max(p.min, Math.min(v.min, v.max)), hi = Math.min(p.max, Math.max(v.min, v.max));
    const one = (key, values, put, more = {}) => out.push({ key, ...more, min: lo, max: hi, step: p.step, start: Math.min(hi, Math.max(lo, values.reduce((a, b) => a + b, 0) / values.length)), put });
    if (!p.path.startsWith('legs.*.')) { one(p.path, [round[p.path]], (r, x) => { r[p.path] = x; }); continue; }
    const f = legField(p);
    if (each) round.legs.forEach((L, i) => one(`legs.${L.id}.${f}`, [L[f]], (r, x) => { r.legs[i][f] = x; }, { field: f, legs: [i] }));
    else one(p.path, round.legs.map((L) => L[f]), (r, x) => { for (const L of r.legs) L[f] = x; }, { field: f, legs: round.legs.map((_, i) => i) });
  }
  return out;
}

export function createSearch({ round, rules = {}, lines = [], vary, each = false, goal = 'closest', standard = true, trucks = true, seed = 1, most = 2500 } = {}) {
  const vars = variablesOf(round, vary, each), n = vars.length;
  if (!n) throw new Error('Tick at least one thing that may change.');
  const rr = resolveRules(rules), rnd = random(seed);
  // The longest truck she checks stands for the others while it searches; the answers are steered with all of them.
  const [longest] = VEHICLES.filter((v) => rr.get(`truck.${v.id}`) >= 0.5).sort((a, b) => vehicleLength(b) - vehicleLength(a));
  const isTruck = (l) => l.measure.startsWith('truck.');
  // Limits on grades and earthwork are judged on the answers only: setting every shape in the ground would take too long.
  const isEarth = (l) => /^(grade|earth)\./.test(l.measure);
  const all = [...(standard ? standardLimits(rr) : []), ...limitsOf(rules)].filter((l) => trucks || !isTruck(l));
  const holds = all.filter((l) => !isEarth(l)), after = all.filter(isEarth);
  const steer = trucks && !!longest && (holds.some(isTruck) || goal === 'truck.gap');
  const row = goal === 'closest' ? null : measureById(goal);

  const snap = (v, x) => { const s = v.min + Math.round((x * (v.max - v.min)) / v.step) * v.step; return Math.round(Math.min(v.max, Math.max(v.min, s)) * 1e6) / 1e6; };
  const roundAt = (values) => { const r = structuredClone(round); vars.forEach((v, i) => v.put(r, values[i])); return r; };
  const start = vars.map((v) => (v.max > v.min ? (v.start - v.min) / (v.max - v.min) : 0));

  /** How far past the limits the figures are, each leg's and truck's own share added up; room: how far inside to stay. */
  const over = (figures, list, room = 0) => {
    let sum = 0;
    for (const l of list) for (const m of figures) if (m.id === l.measure && (!l.leg || m.leg === l.leg) && m.value !== null) sum += Math.max(0, past(l, m.value) / (SCALE[m.unit] || 1) + room);
    return sum;
  };
  const wanted = (figures, values) => {
    // Among shapes as good as each other, the nearest to the drawing.
    let far = 0;
    vars.forEach((v, i) => { if (v.max > v.min) far += ((values[i] - v.start) / (v.max - v.min)) ** 2; });
    far = Math.sqrt(far / n);
    if (!row) return far;
    const mine = figures.filter((m) => m.id === goal && m.value !== null);
    if (!mine.length) return far;
    const costs = mine.map((m) => (goal === 'angle.entry' ? Math.abs(m.value - 30) : m.cost) / (SCALE[m.unit] || 1));
    return Math.max(...costs) + 0.05 * far;
  };

  // Where a curve has to be built tighter than asked, the asked radius becomes the one that is built, a whole step down:
  // the same shape, that reads as it is built. What is left (legs too close together for the smallest radius she allows)
  // is no broken limit, only a mark against a shape.
  const RADII = { entryRadius: 'entrySide', exitRadius: 'exitSide' };
  function fitted(asked) {
    let values = asked;
    for (let k = 0; ; k++) {
      const r = roundAt(values), G = derive(r, rr);
      if (!G.ok) return { values, round: r, problems: G.problems.length };
      const next = values.map((x, i) => {
        const v = vars[i], side = v.field && RADII[v.field];
        if (!side) return x;
        const built = Math.min(...v.legs.map((j) => G.legs[j][side].R));
        return built < x - 1e-6 ? Math.max(v.min, Math.round((v.min + Math.floor((built - v.min) / v.step + 1e-6) * v.step) * 1e6) / 1e6) : x;
      });
      if (k === 4 || next.every((x, i) => x === values[i])) {
        return { values, round: r, problems: 0, bent: G.warnings.length ? 3 + G.legs.reduce((sum, L) => sum + Math.abs(L.entryRadius - L.entrySide.R) / 10 + Math.abs(L.exitRadius - L.exitSide.R) / 10, 0) : 0 };
      }
      values = next;
    }
  }

  const seen = new Map();
  let tried = 0, slow = 0;   // every shape, and those whose fastest paths were worked out
  /** What a shape is worth: less is better. Trucks are steered only through a shape that keeps every other limit. */
  function worth(asked) {
    const key = asked.join('|');
    if (seen.has(key)) return seen.get(key);
    const { values, round: r, problems, bent } = fitted(asked), same = values.join('|');
    let got = seen.get(same);
    if (!got) {
      tried++;
      got = { values, round: r, cost: problems ? BUILT + problems : costOf(r, values, bent) };
      seen.set(same, got);
    }
    seen.set(key, got);
    return got;
  }
  function costOf(r, values, bent) {
    // While a limit is broken, one only just kept counts against a shape too: that leads in from the edge, where a
    // step the right way for one limit breaks another.
    const mine = holds.filter((l) => !isTruck(l)), sizes = evaluate(r, rules, { objects: lines, paths: false });
    if (!sizes.ok) return BUILT + sizes.problems.length;
    const plain = measuresOfShape(sizes, rr);
    if (over(plain, mine) > 0) return SIZES + over(plain, mine, ROOM);
    slow++;
    const quick = evaluate(r, rules, { objects: lines, trucks: 'later' });
    if (!quick.ok) return BUILT + quick.problems.length;
    const figures = measuresOfShape(quick, rr);
    if (over(figures, mine) > 0) return SPEEDS + over(figures, mine, ROOM);
    if (!steer) return wanted(figures, values) + bent;
    const full = evaluate(r, rules, { objects: lines, trucks: { vehicles: [longest.id], outline: false } });
    const all = measuresOfShape(full, rr), trucksOwn = holds.filter(isTruck);
    return over(all, trucksOwn) > 0 ? TRUCKS + over(all, trucksOwn, ROOM) : wanted(all, values) + bent;
  }

  // ---- the strategy itself, in a box from 0 to 1 for each variable
  let lambda, mu, weights, muEff, cs, ds, cc, c1, cmu, chiN, mean, sigma, C, ps, pc, B, D, stale, best = null, runs = 0, rounds = 0;
  const found = [];
  function restart(at, size, width) {
    lambda = size; mu = Math.floor(lambda / 2);
    const w = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1)), sum = w.reduce((a, b) => a + b, 0);
    weights = w.map((x) => x / sum); muEff = 1 / weights.reduce((a, x) => a + x * x, 0);
    cs = (muEff + 2) / (n + muEff + 5); ds = 1 + 2 * Math.max(0, Math.sqrt((muEff - 1) / (n + 1)) - 1) + cs;
    cc = (4 + muEff / n) / (n + 4 + (2 * muEff) / n); c1 = 2 / ((n + 1.3) ** 2 + muEff);
    cmu = Math.min(1 - c1, (2 * (muEff - 2 + 1 / muEff)) / ((n + 2) ** 2 + muEff));
    chiN = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));
    mean = at.slice(); sigma = width; C = mean.map((_, i) => mean.map((__, j) => (i === j ? 1 : 0)));
    ps = mean.map(() => 0); pc = mean.map(() => 0); B = C.map((r) => r.slice()); D = mean.map(() => 1);
    stale = 0; rounds = 0; runs++;
  }
  const size0 = Math.max(6, 4 + Math.floor(3 * Math.log(n)));
  best = worth(vars.map((v, i) => snap(v, start[i])));
  found.push(best);

  // ---- first of all, shapes from all over the ranges: the good ones often lie far from the drawing, with roads that
  // come in further to the left and wider islands. The strategy then goes on from the best of them.
  let scatter = goal === 'closest' && best.cost < 1e-9 ? 0 : 1;
  const widely = 60 + 10 * Math.min(n, 10);
  if (!scatter) restart(start, size0, 0.22);
  const ways = [...new Set(vars.map((v) => v.field || v.key))];
  function spread() {
    for (let k = 0, was = slow; k < 80 && slow < was + 10; k++) {
      // With values for each leg, the legs start out much alike, as good designs do.
      const base = new Map(ways.map((w) => [w, rnd.next()]));
      const got = worth(vars.map((v) => snap(v, base.get(v.field || v.key) + (each && v.field ? 0.16 * (rnd.next() - 0.5) : 0))));
      found.push(got);
      if (got.cost < best.cost) best = got;
    }
    if (slow >= widely || tried >= 30 * widely) { scatter = 0; restart(inBox(best), size0, 0.15); }
  }
  const inBox = (g) => g.values.map((v, i) => (vars[i].max > vars[i].min ? (v - vars[i].min) / (vars[i].max - vars[i].min) : 0));

  // ---- once it has settled: every value of the best shape a few steps either way, then one, until no step betters it
  let trim = 0, settled = null;
  function polish() {
    const from = best;
    vars.forEach((v, i) => {
      for (const d of [-trim, trim]) {
        const values = from.values.slice();
        values[i] = snap(v, v.max > v.min ? (values[i] + d * v.step - v.min) / (v.max - v.min) : 0);
        if (values[i] === from.values[i]) continue;
        const got = worth(values);
        found.push(got);
        if (got.cost < best.cost - 1e-9) best = got;
      }
    });
    if (best === from) trim = Math.floor(trim / 2);
    if (!trim) { if (best.cost >= TRUCKS && paired !== best) { paired = best; twos(); if (best !== paired) { trim = 2; return; } } settled = best; }
  }
  /** Two values at once, a step or two each way: what is left to try when a shape still breaks a limit and no single step helps. */
  let paired = null;
  function twos() {
    const from = best;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const values = from.values.slice();
      for (const [k, d] of [[i, a], [j, b]]) values[k] = snap(vars[k], vars[k].max > vars[k].min ? (values[k] + 2 * d * vars[k].step - vars[k].min) / (vars[k].max - vars[k].min) : 0);
      const got = worth(values);
      found.push(got);
      if (got.cost < best.cost - 1e-9) best = got;
    }
  }

  function next() {
    if (scatter) { spread(); return { tried, best: best.round, kept: best.cost < TRUCKS, cost: best.cost }; }
    if (trim) { polish(); return { tried, best: best.round, kept: best.cost < TRUCKS, cost: best.cost }; }
    const many = [];
    for (let k = 0; k < lambda; k++) {
      const z = mean.map(() => rnd.normal()), y = mean.map((_, i) => B[i].reduce((a, b, j) => a + b * D[j] * z[j], 0));
      const x = mean.map((m, i) => m + sigma * y[i]), held = x.map((v) => Math.min(1, Math.max(0, v)));
      const out = x.reduce((a, v, i) => a + (v - held[i]) ** 2, 0), got = worth(held.map((v, i) => snap(vars[i], v)));
      many.push({ y, cost: got.cost + out, got });
      if (got.cost < best.cost) { best = got; stale = 0; }
      found.push(got);
    }
    many.sort((a, b) => a.cost - b.cost);
    const step = mean.map((_, i) => weights.reduce((a, w, k) => a + w * many[k].y[i], 0));
    mean = mean.map((m, i) => Math.min(1, Math.max(0, m + sigma * step[i])));
    // C^(-1/2) step = B D^-1 B' step
    const t = D.map((d, j) => B.reduce((a, r, i) => a + r[j] * step[i], 0) / d), inv = mean.map((_, i) => B[i].reduce((a, b, j) => a + b * t[j], 0));
    const ks = Math.sqrt(cs * (2 - cs) * muEff);
    ps = ps.map((p, i) => (1 - cs) * p + ks * inv[i]);
    const len = Math.hypot(...ps);
    rounds++;
    const hs = len / Math.sqrt(1 - (1 - cs) ** (2 * rounds)) < (1.4 + 2 / (n + 1)) * chiN ? 1 : 0, kc = Math.sqrt(cc * (2 - cc) * muEff);
    pc = pc.map((p, i) => (1 - cc) * p + hs * kc * step[i]);
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let up = 0;
      for (let k = 0; k < mu; k++) up += weights[k] * many[k].y[i] * many[k].y[j];
      C[i][j] = C[j][i] = (1 - c1 - cmu) * C[i][j] + c1 * (pc[i] * pc[j] + (1 - hs) * cc * (2 - cc) * C[i][j]) + cmu * up;
    }
    sigma *= Math.exp((cs / ds) * (len / chiN - 1));
    const e = eigen(C);
    B = e.V; D = e.w.map((v) => Math.sqrt(Math.max(v, 1e-14)));
    stale++;
    // Settled, or stuck: start again from another place with a larger round, keeping the best so far.
    if (sigma * Math.max(...D) < 0.004 || stale > 12 + Math.floor(3 * n)) {
      if (settled !== best) trim = 4;
      // Every other time from the best so far with a wider look around, else from a new place altogether.
      restart(runs % 2 ? inBox(best) : mean.map(() => rnd.next()), Math.min(40, Math.round(lambda * 1.5)), 0.22);
    }
    return { tried, best: best.round, kept: best.cost < TRUCKS, cost: best.cost };
  }

  return {
    vars, holds, next,
    // With nothing to better (the drawing keeps every limit, and the fewest changes are asked for), the drawing is the answer.
    done: () => slow >= most || runs > 6 || (!row && best.cost < 1e-9),
    tried: () => tried,
    /** Goes to the last step, bettering the best shape value by value; next() then runs it until settled() says it is done. */
    finish() { scatter = 0; if (settled !== best) trim = trim || 4; },
    settled: () => settled === best,
    /** The best shapes found that differ from one another, each worked out in full with every truck and set in the ground. */
    answers(count = 3) {
      const out = [], second = [], list = [...new Set([best, ...found])].sort((a, b) => a.cost - b.cost);
      const apart = (a, b) => Math.max(...vars.map((v, i) => (v.max > v.min ? Math.abs(a.values[i] - b.values[i]) / (v.max - v.min) : 0)));
      for (const g of list) {
        if (out.length >= count || out.length + second.length >= 4 * count || (out.length + second.length && g.cost >= TRUCKS)) break;
        if (g.cost >= BUILT || [...out, ...second].some((o) => apart(o, g) < 0.15)) continue;
        const r = g.round, result = evaluate(r, rules, { objects: lines, trucks: trucks || 'later', grading: true });
        const figures = measuresOfShape(result, rr), broken = holds.filter((l) => over(figures, [l]) > 1e-9);
        // The longest truck stood for the others while it searched: a shape one of them does not fit is left out.
        if (broken.length && g.cost < TRUCKS) continue;
        // One that breaks only a limit on grades or earthwork is shown when too few keep those as well.
        const dug = after.filter((l) => over(figures, [l]) > 1e-9);
        (dug.length ? second : out).push({ values: g.values, round: r, ok: !broken.length && !dug.length, broken: [...broken, ...dug], cost: g.cost, result });
      }
      return [...out, ...second].slice(0, count);
    },
  };
}
