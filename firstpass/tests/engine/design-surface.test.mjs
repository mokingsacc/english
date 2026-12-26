// The roundabout as a surface (engine/roundabout/design-surface.js) and as evaluate() hands it out (graded.js): its
// triangles against the heights it is made from, cut and fill against a plain count, side slopes against their rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designSurface, PARTS } from '../../public/js/engine/roundabout/design-surface.js';
import { derive } from '../../public/js/engine/roundabout/derive.js';
import { resolveRules } from '../../public/js/engine/rules.js';
import { defaultRoundabout, defaultLeg, validate } from '../../public/js/engine/roundabout/model.js';
import { evaluate, groundOf, groundAt } from '../../public/js/engine/index.js';
import { boundary, sampler } from '../../public/js/engine/tin.js';
import { shapes, rng } from './helpers.mjs';

const rr = resolveRules(null);
const wavy = (x, y) => 100 + 4 * Math.sin(x / 90) + 3 * Math.cos(y / 70) + 0.02 * x;
const build = (round, at, rules = rr) => { const R = validate(round).value, G = derive(R, rules); return { G, D: designSurface(G, R, rules, at ? { at } : null) }; };
const areaOf = (D, part) => { let sum = 0; const { pts: P, tris: T } = D.mesh; for (let t = 0; t < T.length; t += 3) if (PARTS[D.parts[t / 3]] === part) { const [a, b, c] = [P[T[t]], P[T[t + 1]], P[T[t + 2]]]; sum += ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2; } return sum; };

test('every shape: one outline, every line kept as edges, the roadway within a tenth of a foot of its own heights', () => {
  for (const [name, round] of Object.entries({ start: defaultRoundabout(), ...shapes() })) {
    const { D } = build(round, wavy), P = D.mesh.pts, T = D.mesh.tris, rand = rng(7);
    assert.equal(D.missing, 0, name);
    assert.equal(D.open, 0, name);
    assert.equal(boundary(D.mesh).length, 1, `${name}: one outline`);
    assert.ok(P.every((p) => Number.isFinite(p.x + p.y + p.z)));
    let worst = 0;
    for (let t = 0; t < T.length; t += 3) {
      const [a, b, c] = [P[T[t]], P[T[t + 1]], P[T[t + 2]]];
      assert.ok((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0, `${name}: a triangle turned over`);
      if (PARTS[D.parts[t / 3]] !== 'road') continue;
      let f = rand(), g = rand();
      if (f + g > 1) { f = 1 - f; g = 1 - g; }
      const x = a.x + (b.x - a.x) * f + (c.x - a.x) * g, y = a.y + (b.y - a.y) * f + (c.y - a.y) * g;
      worst = Math.max(worst, Math.abs(a.z + (b.z - a.z) * f + (c.z - a.z) * g - D.top(x, y)));
    }
    assert.ok(worst < (name === 'big' ? 0.25 : 0.1), `${name}: the roadway is ${worst} ft off`);
  }
});

test('cut and fill agree with a plain count on a 2.5 ft grid', () => {
  const { D } = build(defaultRoundabout(), wavy), z = sampler(D.mesh);
  let cut = 0, fill = 0, area = 0;
  for (let x = -460; x < 460; x += 2.5) for (let y = -460; y < 460; y += 2.5) { const v = z(x + 0.3, y + 0.7); if (v === null) continue; area += 6.25; const d = v - wavy(x + 0.3, y + 0.7); if (d > 0) fill += d * 6.25; else cut -= d * 6.25; }
  assert.ok(Math.abs(D.cut - cut) < 0.005 * cut, `cut ${D.cut}, counted ${cut}`);
  assert.ok(Math.abs(D.fill - fill) < 0.005 * fill, `fill ${D.fill}, counted ${fill}`);
  assert.ok(Math.abs(D.area - area) < 0.005 * area);
});

test('level ground, the circle 3 ft above it: every number by hand', () => {
  const r = defaultRoundabout();
  Object.assign(r, { elevation: 103, tilt: 0 });
  const { G, D } = build(r, () => 100);
  assert.ok(D.cut < 0.02 * D.fill, 'hardly any cut: only where the road\'s edges dip under the ground at the tie-ins');
  // The circle's own disk alone holds at least 3 ft of fill over its area.
  assert.ok(D.fill > Math.PI * G.Ri ** 2 * 3);
  // Beside the circle the strip's back is 0.5 ft of curb and 2 percent of 10 ft up: 103.7, so a 4 to 1 slope runs 14.8 ft.
  const beside = D.catches.filter((c) => c.leg === null);
  assert.ok(beside.length > 4, `${beside.length} places beside the circle`);
  for (const c of beside) { assert.ok(Math.abs(c.z - 100) < 1e-3); assert.equal(c.cut, false); assert.ok(Math.abs(c.reach - (0.5 + 10 + 4 * 3.7)) < 0.02, `reach ${c.reach}`); }
  assert.ok(Math.abs(D.highest.depth - (103 + 0.36 + 0.25 + 0.2 + 0.5 + (37 - 0.5) / 10 - 100)) < 0.1, `the top of the mound: ${D.highest.depth}`);
  // The island and the apron fill the circle inside the roadway, but for their two curb faces (0.5 and 0.3 ft wide).
  const island = areaOf(D, 'island') + areaOf(D, 'apron') + 2 * Math.PI * (G.Ra * 0.5 + G.Rc * 0.3);
  assert.ok(Math.abs(island - Math.PI * G.Rc ** 2) < 30, `${island}, not ${Math.PI * G.Rc ** 2}`);
});

test('side slopes: four across for one up or down from the strip behind the curb, and they end on the ground', () => {
  const { D } = build(defaultRoundabout(), wavy), { pts: P, tris: T } = D.mesh;
  for (const c of D.catches) assert.ok(Math.abs(c.z - wavy(c.x, c.y)) < 0.08, `${c.x}, ${c.y}`);
  let steep = 0, n = 0;
  for (let t = 0; t < T.length; t += 3) {
    if (!['cut', 'fill'].includes(PARTS[D.parts[t / 3]])) continue;
    const [a, b, c] = [P[T[t]], P[T[t + 1]], P[T[t + 2]]], ux = b.x - a.x, uy = b.y - a.y, vx = c.x - a.x, vy = c.y - a.y, d = ux * vy - uy * vx;
    if (d < 6) continue;
    n++;
    steep = Math.max(steep, Math.hypot(((b.z - a.z) * vy - (c.z - a.z) * uy) / d, ((c.z - a.z) * ux - (b.z - a.z) * vx) / d));
  }
  assert.ok(n > 100 && steep < 0.32, `the steepest side slope is ${steep}`);
});

test('a walker crosses the splitter island at street level', () => {
  const { G, D } = build(defaultRoundabout(), () => 100), z = sampler(D.mesh);
  for (const L of G.legs) {
    const s = (L.crosswalk.s1 + L.crosswalk.s2) / 2, inIt = L.P(s, 0), past = L.P(L.crosswalk.s2 + 8, 0);
    assert.ok(Math.abs(z(inIt.x, inIt.y) - D.top(inIt.x, inIt.y)) < 0.02, `${L.id}: level in the crosswalk`);
    assert.ok(z(past.x, past.y) - D.top(past.x, past.y) > 0.4, `${L.id}: a curb's height beyond it`);
  }
});

test('random designs on random ground all build', () => {
  const rand = rng(11);
  let built = 0;
  for (let k = 0; built < 12 && k < 400; k++) {
    const R = defaultRoundabout(), n = 3 + Math.floor(rand() * 3);
    R.center = { x: 0, y: 0 }; R.icd = 100 + 120 * rand();
    let b = rand() * 90;
    R.legs = Array.from({ length: n }, (_, i) => { const L = { ...defaultLeg(b % 360, `L${i}`, `Leg ${i}`), entryRadius: 40 + 60 * rand(), splitterLength: 60 + 200 * rand(), crosswalkSetback: 10 + 30 * rand(), grade: rand() < 0.3 ? 6 * rand() - 3 : null, tieIn: rand() < 0.3 ? 250 * rand() : null }; b += (360 / n) * (0.8 + 0.4 * rand()); return L; });
    const v = validate(R), G = v.ok ? derive(v.value, rr) : null;
    if (!G || !G.ok) continue;
    built++;
    const A = 6 * rand(), B = 50 + 150 * rand(), C = 0.08 * (rand() - 0.5), edge = rand() < 0.25 ? 180 : 1e9;
    const D = designSurface(G, v.value, rr, { at: (x, y) => (x > edge ? null : 100 + A * Math.sin(x / B) + A * Math.cos(y / B) + C * x) });
    assert.equal(D.missing, 0, `${k}: a line lost`);
    assert.equal(boundary(D.mesh).length, 1, `${k}: one outline`);
    assert.ok(Number.isFinite(D.cut + D.fill + D.area));
  }
  assert.equal(built, 12);
});

// ---------------------------------------------------------------- as evaluate hands it out

const grid = (f, { half = 480, step = 48, ...more } = {}) => {
  const c = defaultRoundabout().center, points = [];
  for (let x = -half; x <= half; x += step) for (let y = -half; y <= half; y += step) points.push({ x: c.x + x, y: c.y + y, z: f(x, y) });
  return { id: 'o_9', kind: 'surface', name: 'Existing Ground', layer: null, points, interval: 1, use: null, ...more };
};
const run = (objects, change = () => {}, rules = {}) => { const r = defaultRoundabout(); change(r); return evaluate(r, rules, { objects, grading: true }); };
const check = (r) => r.checks.find((c) => c.id === 'grades');

test('which surface is the ground: the one marked, else the first that is not marked drawing only', () => {
  const a = grid(() => 1, { id: 'a' }), b = grid(() => 2, { id: 'b' }), c = grid(() => 3, { id: 'c' });
  assert.equal(groundOf([]), null);
  assert.equal(groundOf([{ kind: 'line' }, a, b]), a);
  assert.equal(groundOf([{ ...a, use: 'other' }, b, c]), b);
  assert.equal(groundOf([a, { ...b, use: 'ground' }]).id, 'b');
  assert.equal(groundOf([{ ...a, use: 'other' }]), null);
  assert.equal(groundAt(a)(6000010, 2000010), 1);
  assert.equal(groundAt(a)(6009999, 2000010), null, 'nothing outside it');
});

test('without a surface nothing is judged; without asking for it nothing is worked out', () => {
  const none = run([]);
  assert.equal(none.grading.ground, null);
  assert.equal(none.grading.cut, null);
  assert.equal(check(none).status, 'info');
  assert.match(check(none).explain, /There is no ground in this drawing/);
  assert.equal(evaluate(defaultRoundabout(), {}, { objects: [grid(() => 5)] }).grading, null);
  assert.match(check(evaluate(defaultRoundabout(), {}, { grading: 'later' })).explain, /show here in a moment/);
  // A number of her own is judged with no ground too: 5 percent beside the circle is over the 3 that is the most.
  const own = run([], (r) => { r.legs[0].grade = 5; });
  assert.equal(check(own).status, 'fail');
  assert.match(check(own).items[0].text, /^The North leg leaves the circle 5% up\.$/);
});

test('on level ground it passes, in the drawing\'s own coordinates, with cut and fill in cubic yards', () => {
  const r = run([grid(() => 50)]), g = r.grading, c = defaultRoundabout().center;
  assert.deepEqual(g.ground, { id: 'o_9', name: 'Existing Ground', interval: 1, covers: true });
  assert.deepEqual([g.used.elevation, g.used.tilt, g.used.legs.N.tieIn], [50, 0, 50]);
  assert.equal(check(r).status, 'pass');
  assert.ok(g.mesh.pts.every((p) => Math.hypot(p.x - c.x, p.y - c.y) < 450));
  // The mound alone, by hand: a cone 3.65 ft high on a 36.5 ft circle, about 189 cubic yards, on top of its lift.
  assert.ok(g.fill > 189 && g.fill < 900, `${g.fill}`);
  assert.ok(Math.abs(g.net - (g.fill - g.cut)) < 1e-9);
  assert.ok(g.lines.some((l) => l.what === 'gutter') && g.lines.filter((l) => l.what === 'splitter').length === 8);
  assert.equal(g.legs[0].profile.z.length, g.legs[0].profile.ground.length);
});

test('the check: steep beside the circle, slopes over the right of way, and ground that stops short', () => {
  const steep = check(run([grid((x) => 100 + 0.05 * x)], (r) => { r.legs[1].grade = 4; }));
  assert.equal(steep.status, 'fail');
  assert.ok(steep.items.some((i) => i.leg === 'E' && i.status === 'fail' && /leaves the circle 4% up/.test(i.text)));
  assert.match(steep.fix, /[Ff]latten the East leg beside the circle/);
  const c = defaultRoundabout().center;
  const line = { id: 'o_1', kind: 'line', name: 'North side', use: 'right_of_way', closed: false, points: [{ x: c.x - 500, y: c.y + 95, z: null }, { x: c.x - 60, y: c.y + 95, z: null }] };
  const r = run([grid(() => 100), line], (d) => { d.elevation = 108; }), k = check(r);
  assert.ok(r.grading.room && r.grading.room.gap < 0, JSON.stringify(r.grading.room));
  assert.ok(k.items.some((i) => i.status === 'fail' && /runs \d+(\.\d)? ft beyond North side\.$/.test(i.text)), JSON.stringify(k.items.map((i) => i.text)));
  // The row's two figures are the ones of the line that decides: here the room, not the grade beside the circle.
  assert.deepEqual([k.items[0].status, k.value, k.limit, k.unit], ['fail', r.grading.room.gap, 10, 'ft']);
  assert.deepEqual([steep.value, steep.limit, steep.unit], [4, 3, 'percent']);
  const small = run([grid(() => 100, { half: 120, step: 24 })]);
  assert.equal(small.grading.ground.covers, true);
  assert.ok(small.grading.legs.every((L) => !L.met));
  assert.ok(check(small).items.some((i) => /does not reach the end of the North leg/.test(i.text)));
});
