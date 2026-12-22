// Find a design: the shape that keeps every limit and is best at one thing, looked for by trying many. She says what may
// change and how far, what has to be kept (the standards' limits, her own), and what to make best; the search tries
// shapes, each worked out by the same evaluate() as the drawing, and learns from every round where the good ones lie
// (CMA-ES, covariance matrix adaptation: Hansen, "The CMA Evolution Strategy: A Tutorial", arXiv 1604.00772).
//
//   const s = createSearch({ round, rules, lines, vary, each, goal, standard, trucks, seed })
//   s.next() -> { tried, best, kept }        one round of shapes; call it until s.done() or she stops it
//   s.answers(3) -> [{ round, ok, broken, cost, result }]        the best different shapes, each worked out in full
//
//   vary: [{ path, min, max }] with the paths of the parameter table ('icd', 'legs.*.entryRadius'), and { path: 'center',
//     max } for how far the center may move. each: every leg's values on their own, or the same change... one value for all.
//   goal: a GOALS id.
// Every value tried is a whole step of its parameter (1 ft of radius, half a foot of width), so what it finds can be built
// as it is and reads clean. It runs in a worker on the page (app/search-worker.js); nothing in it is random but its seed.

import { evaluate } from './evaluate.js';
import { resolveRules } from './rules.js';
import { PARAMS, paramFor, legField } from './roundabout/params.js';
import { VEHICLES, vehicleLength } from './vehicles.js';
import { measuresOfShape, measureById } from './measures.js';
import { limitsOf, standardLimits, past } from './limits.js';

/** What a search can change, with the range to start from (single lane: NCHRP Research Report 1043, chapter 10) and whether it is ticked at first. */
export const VARY = [
  { path: 'icd', min: 100, max: 180, on: true }, { path: 'circWidth', min: 14, max: 22, on: true }, { path: 'apronWidth', min: 0, max: 16, on: true },
  { path: 'legs.*.entryWidth', min: 14, max: 20, on: true }, { path: 'legs.*.entryRadius', min: 50, max: 100, on: true },
  { path: 'legs.*.exitWidth', min: 15, max: 24, on: true }, { path: 'legs.*.exitRadius', min: 50, max: 200, on: true },
  { path: 'legs.*.offsetLeft', min: 0, max: 20, on: false }, { path: 'legs.*.splitterWidth', min: 6, max: 24, on: false }, { path: 'center', max: 20, on: false },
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
const BUILT = 1e6, QUICK = 1e4, TRUCKS = 1e3;      // a shape that cannot be built, one past a limit, one a truck does not fit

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
    const one = (key, values, put) => out.push({ key, min: lo, max: hi, step: p.step, start: Math.min(hi, Math.max(lo, values.reduce((a, b) => a + b, 0) / values.length)), put });
    if (!p.path.startsWith('legs.*.')) { one(p.path, [round[p.path]], (r, x) => { r[p.path] = x; }); continue; }
    const f = legField(p);
    if (each) round.legs.forEach((L, i) => one(`legs.${L.id}.${f}`, [L[f]], (r, x) => { r.legs[i][f] = x; }));
    else one(p.path, round.legs.map((L) => L[f]), (r, x) => { for (const L of r.legs) L[f] = x; });
  }
  return out;
}

export function createSearch({ round, rules = {}, lines = [], vary, each = false, goal = 'closest', standard = true, trucks = true, seed = 1, most = 2500 } = {}) {
  const vars = variablesOf(round, vary, each), n = vars.length;
  if (!n) throw new Error('Tick at least one thing that may change.');
  const rr = resolveRules(rules), rnd = random(seed);
  // The longest truck she checks stands for the others while it searches; the answers are steered with all of them.
  const [longest] = VEHICLES.filter((v) => rr.get(`truck.${v.id}`) >= 0.5).sort((a, b) => vehicleLength(b) - vehicleLength(a));
  const holds = [...(standard ? standardLimits(rr) : []), ...limitsOf(rules)];
  const isTruck = (l) => l.measure.startsWith('truck.');
  const steer = trucks && !!longest && (holds.some(isTruck) || goal === 'truck.gap');
  const row = goal === 'closest' ? null : measureById(goal);

  const snap = (v, x) => { const s = v.min + Math.round((x * (v.max - v.min)) / v.step) * v.step; return Math.round(Math.min(v.max, Math.max(v.min, s)) * 1e6) / 1e6; };
  const roundAt = (values) => { const r = structuredClone(round); vars.forEach((v, i) => v.put(r, values[i])); return r; };
  const start = vars.map((v) => (v.max > v.min ? (v.start - v.min) / (v.max - v.min) : 0));

  /** How far past the limits the figures are, each leg's and truck's own share added up. */
  const over = (figures, list) => {
    let sum = 0;
    for (const l of list) for (const m of figures) if (m.id === l.measure && (!l.leg || m.leg === l.leg) && m.value !== null) sum += Math.max(0, past(l, m.value)) / (SCALE[m.unit] || 1);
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

  /** How far curves and islands had to be built from what was asked: an answer has to read as it is built. */
  const bent = (r, res) => {
    if (!res.checks.some((c) => c.id === 'geometry' && c.status === 'warn')) return 0;
    return 0.1 + res.legs.reduce((a, L, i) => a + Math.abs(r.legs[i].entryRadius - L.entryRadiusBuilt) / 10 + Math.abs(r.legs[i].exitRadius - L.exitRadiusBuilt) / 10 + Math.abs(L.splitterLengthBuilt - r.legs[i].splitterLength) / 25, 0);
  };

  const seen = new Map();
  let tried = 0;
  /** What a shape is worth: less is better. Trucks are steered only through a shape that keeps every other limit. */
  function worth(values) {
    const key = values.join('|');
    if (seen.has(key)) return seen.get(key);
    tried++;
    const r = roundAt(values), quick = evaluate(r, rules, { objects: lines, trucks: 'later' });
    let cost;
    if (!quick.ok) cost = BUILT + quick.problems.length;
    else {
      const figures = measuresOfShape(quick, rr), off = over(figures, holds.filter((l) => !isTruck(l))) + bent(r, quick);
      if (off > 0) cost = QUICK + off;
      else if (steer) {
        const full = evaluate(r, rules, { objects: lines, trucks: { vehicles: [longest.id], outline: false } });
        const f2 = measuresOfShape(full, rr), stuck = over(f2, holds.filter(isTruck));
        cost = stuck > 0 ? TRUCKS + stuck : wanted(f2, values);
      } else cost = wanted(figures, values);
    }
    const got = { values, cost };
    seen.set(key, got);
    return got;
  }

  // ---- the strategy itself, in a box from 0 to 1 for each variable
  let lambda, mu, weights, muEff, cs, ds, cc, c1, cmu, chiN, mean, sigma, C, ps, pc, B, D, stale, best = null, runs = 0, rounds = 0;
  const found = [];
  function restart(at, size) {
    lambda = size; mu = Math.floor(lambda / 2);
    const w = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1)), sum = w.reduce((a, b) => a + b, 0);
    weights = w.map((x) => x / sum); muEff = 1 / weights.reduce((a, x) => a + x * x, 0);
    cs = (muEff + 2) / (n + muEff + 5); ds = 1 + 2 * Math.max(0, Math.sqrt((muEff - 1) / (n + 1)) - 1) + cs;
    cc = (4 + muEff / n) / (n + 4 + (2 * muEff) / n); c1 = 2 / ((n + 1.3) ** 2 + muEff);
    cmu = Math.min(1 - c1, (2 * (muEff - 2 + 1 / muEff)) / ((n + 2) ** 2 + muEff));
    chiN = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));
    mean = at.slice(); sigma = 0.22; C = mean.map((_, i) => mean.map((__, j) => (i === j ? 1 : 0)));
    ps = mean.map(() => 0); pc = mean.map(() => 0); B = C.map((r) => r.slice()); D = mean.map(() => 1);
    stale = 0; rounds = 0; runs++;
  }
  restart(start, Math.max(6, 4 + Math.floor(3 * Math.log(n))));
  best = worth(vars.map((v, i) => snap(v, start[i])));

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
    if (!trim) settled = best;
  }

  function next() {
    if (trim) { polish(); return { tried, best: roundAt(best.values), kept: best.cost < TRUCKS }; }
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
      restart(runs % 2 ? best.values.map((v, i) => (vars[i].max > vars[i].min ? (v - vars[i].min) / (vars[i].max - vars[i].min) : 0)) : mean.map(() => rnd.next()), Math.min(40, Math.round(lambda * 1.5)));
    }
    return { tried, best: roundAt(best.values), kept: best.cost < TRUCKS };
  }

  return {
    vars, holds, next,
    done: () => tried >= most || runs > 6,
    tried: () => tried,
    /** Goes to the last step, bettering the best shape value by value; next() then runs it until settled() says it is done. */
    finish() { if (settled !== best) trim = trim || 4; },
    settled: () => settled === best,
    /** The best shapes found that differ from one another, each worked out in full with every truck. */
    answers(count = 3) {
      const out = [], list = [...new Set([best, ...found])].sort((a, b) => a.cost - b.cost);
      const apart = (a, b) => Math.max(...vars.map((v, i) => (v.max > v.min ? Math.abs(a.values[i] - b.values[i]) / (v.max - v.min) : 0)));
      for (const g of list) {
        if (out.length >= count || (out.length && g.cost >= TRUCKS)) break;
        if (g.cost >= BUILT || out.some((o) => apart(o, g) < 0.15)) continue;
        const r = roundAt(g.values), result = evaluate(r, rules, { objects: lines, trucks: true });
        const figures = measuresOfShape(result, rr), broken = holds.filter((l) => over(figures, [l]) > 1e-9);
        // The longest truck stood for the others while it searched: a shape one of them does not fit is left out.
        if (broken.length && g.cost < TRUCKS) continue;
        out.push({ values: g.values, round: r, ok: !broken.length, broken, cost: g.cost, result });
      }
      return out;
    },
  };
}

/** The parameters a search may be asked to change, in the table's order. */
export const canVary = PARAMS.map((p) => p.path);
