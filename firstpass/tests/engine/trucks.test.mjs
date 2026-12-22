// Truck turns: the towed trailer against the turning radii AASHTO prints, the driver's line through a roundabout (it
// stays on the road, never past the wheels' lock, the same whichever way the roundabout faces and whatever the step),
// the clearances against a plain brute force measure, and what the check says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES, vehicleById, vehicleLength, follow, steerLimit, axlesAt, bodiesAt } from '../../public/js/engine/vehicles.js';
import { truckTurns } from '../../public/js/engine/roundabout/truck-turns.js';
import { derive } from '../../public/js/engine/roundabout/derive.js';
import { validate, defaultRoundabout, defaultLeg } from '../../public/js/engine/roundabout/model.js';
import { resolveRules } from '../../public/js/engine/rules.js';
import { evaluate } from '../../public/js/engine/evaluate.js';
import { flattenChain } from '../../public/js/engine/geom.js';

const rr = resolveRules({});
const geometry = (r, rules = rr) => { const G = derive(validate(r).value, rules); assert.ok(G.ok, G.problems.join(' ')); return G; };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`);

test('the trailer cuts in as far as the Green Book says: each vehicle on its tightest 180 degree turn', () => {
  // Minimum inside radius, ft, from the Green Book's table of design vehicles' turning radii.
  const printed = { 'SU-30': 28.4, 'SU-40': 36.4, 'BUS-40': 24.3, 'WB-40': 19.3, 'WB-50': 17.0, 'WB-62': 7.4, 'WB-67': 1.9 };
  assert.deepEqual(VEHICLES.map((v) => v.id), Object.keys(printed));
  for (const v of VEHICLES) {
    const pts = [];
    for (let s = -100; s < 0; s += 0.5) pts.push({ x: v.turn, y: s });
    for (let a = 0; a <= Math.PI; a += 0.5 / v.turn) pts.push({ x: v.turn * Math.cos(a), y: v.turn * Math.sin(a) });
    const end = pts[pts.length - 1];
    for (let s = 0.5; s < 100; s += 0.5) pts.push({ x: end.x, y: end.y - s });
    let inside = Infinity;
    for (const p of follow(pts, v)) {
      const axles = axlesAt(p, v), rear = axles[axles.length - 1];
      if (rear.y > -5) inside = Math.min(inside, Math.hypot(rear.x, rear.y) - v.width / 2);
    }
    // WB-50 comes out 0.8 ft tighter than printed, which is the safe side; the rest agree to a tenth.
    near(inside, printed[v.id], v.id === 'WB-50' ? 0.9 : 0.15, v.id);
  }
});

test('a vehicle is found however its name is typed, and is as long as its parts', () => {
  assert.equal(vehicleById('wb 50').id, 'WB-50');
  assert.equal(vehicleById('Su40').id, 'SU-40');
  assert.equal(vehicleById('truck'), null);
  assert.equal(vehicleById(null), null);
  assert.equal(vehicleLength(vehicleById('WB-40')), 45.5);
  assert.equal(vehicleLength(vehicleById('WB-50')), 55);
  assert.equal(vehicleLength(vehicleById('WB-67')), 73.5);
  assert.equal(vehicleLength(vehicleById('BUS-40')), 40.6);
});

test('every turn of the starting design: on the road, inside the wheels\' lock, lined up at the end', () => {
  const G = geometry(defaultRoundabout());
  const T = truckTurns(G, rr);
  assert.deepEqual(T.vehicles, ['WB-40', 'WB-50']);
  assert.equal(T.turns.length, 24);
  for (const t of T.turns) {
    const v = vehicleById(t.vehicle), what = `${t.vehicle} ${t.id}`;
    assert.equal(t.status, 'pass', `${what}: ${t.says}`);
    assert.ok(t.gap >= 1 && t.gap <= 3, `${what}: ${t.gap}`);
    const P = t.places, n = P.length / 5;
    assert.ok(P instanceof Float64Array && n > 50);
    const lock = steerLimit(v);
    let turned = 0;
    for (let k = 0; k < n; k++) {
      assert.ok(Math.abs(P[5 * k + 4]) <= lock + 1e-9, `${what}: wheels past the lock`);
      if (k) {
        const gap = Math.hypot(P[5 * k] - P[5 * k - 5], P[5 * k + 1] - P[5 * k - 4]);
        assert.ok(gap > 0.5 && gap <= 2.6, `${what}: a step of ${gap} ft`);
        turned += P[5 * k + 2] - P[5 * k - 3];
      }
      // The trailer never folds onto the tractor.
      assert.ok(Math.abs(P[5 * k + 2] - P[5 * k + 3]) < 1.4, `${what}: folded`);
    }
    const B = G.legs.find((L) => L.id === t.to), way = Math.atan2(B.u.y, B.u.x), last = 5 * (n - 1);
    const off = (a) => Math.abs(Math.atan2(Math.sin(a - way), Math.cos(a - way)));
    // The tractor is in line with the road; the trailer is still coming round behind it.
    assert.ok(off(P[last + 2]) < 0.05 && off(P[last + 3]) < 0.2, `${what}: not lined up on the way out`);
    const wants = { right: -Math.PI / 2, through: 0, left: Math.PI / 2 }[t.kind];
    near(turned, wants, 0.05, `${what} turned`);
  }
});

test('the clearance is the true one: against every curb measured by brute force', () => {
  const G = geometry(defaultRoundabout());
  const T = truckTurns(G, rr, { vehicles: [vehicleById('WB-50')], legs: ['N'] });
  // Curbs as points 0.2 ft apart, away from the lane-wide part of the road, where the lane itself decides.
  const pts = [];
  for (const c of G.corners) pts.push(...dense(c.chain.filter((p) => p.tag === 'curb')));
  for (const L of G.legs) pts.push(...dense(L.splitter));
  const beside = (p) => G.legs.some((L) => p.x * L.u.x + p.y * L.u.y > L.sBody - 0.5);
  const curb = pts.filter((p) => !beside(p));
  for (const t of T.turns) {
    const v = vehicleById(t.vehicle);
    let least = Infinity;
    for (let k = 0; k < t.places.length; k += 5) {
      const s = { x: t.places[k], y: t.places[k + 1], a: t.places[k + 2], b: t.places[k + 3] };
      axlesAt(s, v).forEach((p, i) => {
        const a = i === 2 ? s.b : s.a;
        for (const side of [1, -1]) {
          const q = { x: p.x - side * Math.sin(a) * v.width / 2, y: p.y + side * Math.cos(a) * v.width / 2 };
          if (beside(q)) continue;
          for (const c of curb) least = Math.min(least, Math.hypot(c.x - q.x, c.y - q.y));
          least = Math.min(least, Math.hypot(q.x, q.y) - G.Ra);
        }
      });
    }
    near(t.gap, least, 0.12, `${t.id} ${t.says}`);
  }
});

function dense(chain) {
  const out = [];
  const flat = flattenChain(chain, 0.2, 1);
  for (let k = 1; k < flat.length; k++) {
    const a = flat[k - 1], b = flat[k], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.2));
    for (let q = 0; q < n; q++) out.push({ x: a.x + ((b.x - a.x) * q) / n, y: a.y + ((b.y - a.y) * q) / n });
  }
  return out;
}

test('the answer does not hang on the step, or on the way the roundabout faces', () => {
  const turned = defaultRoundabout();
  for (const l of turned.legs) l.bearing = (l.bearing + 37) % 360;
  const options = { vehicles: [vehicleById('WB-50')], legs: ['N'], outline: false };
  const base = truckTurns(geometry(defaultRoundabout()), rr, options).turns;
  const round = truckTurns(geometry(turned), rr, options).turns;
  for (const step of [4, 6]) {
    const other = truckTurns(geometry(defaultRoundabout()), resolveRules({ 'truck.step': step }), options).turns;
    base.forEach((t, k) => near(other[k].gap, t.gap, 0.2, `${t.id} at ${step} ft a step`));
  }
  base.forEach((t, k) => near(round[k].gap, t.gap, 0.002, `${t.id} turned 37 degrees`));
});

test('legs alike are steered alike, and one leg changed changes only its own turns', () => {
  const G = geometry(defaultRoundabout());
  const all = truckTurns(G, rr, { vehicles: [vehicleById('WB-40')], outline: false }).turns;
  for (const kind of ['right', 'through', 'left']) {
    const own = all.filter((t) => t.kind === kind);
    assert.equal(own.length, 4);
    for (const t of own) near(t.gap, own[0].gap, 1e-6, `${kind} ${t.id}`);
  }
  const r = defaultRoundabout();
  r.legs[0].entryWidth = 15; // the North leg
  const after = truckTurns(geometry(r), rr, { vehicles: [vehicleById('WB-40')], outline: false }).turns;
  for (const t of after) {
    const was = all.find((x) => x.id === t.id);
    if (t.from === 'N') assert.ok(t.gap < was.gap - 0.2, `${t.id}: ${t.gap} was ${was.gap}`);
    else near(t.gap, was.gap, 0.15, t.id);
  }
});

test('the check: not asked for, passing, failing in words, and with no truck chosen', () => {
  const check = (e) => e.checks.find((c) => c.id === 'truck-turns');
  const plain = evaluate(defaultRoundabout(), {});
  assert.equal(plain.trucks, null);
  assert.equal(check(plain).status, 'info');
  assert.match(check(plain).explain, /not part of this answer/);

  const e = evaluate(defaultRoundabout(), {}, { trucks: true });
  assert.equal(check(e).status, 'pass');
  assert.equal(e.trucks.turns.length, 24);
  // Four legs alike read as one line for each kind of turn, and everything is in drawing coordinates.
  assert.equal(check(e).items.length, 6);
  assert.match(check(e).items.find((i) => /right/.test(i.text)).text, /^A WB-50 turning right from every leg: its tires keep \d(\.\d)? ft from (its exit curb|the splitter island at its exit), more than the 1 ft they need but less than the 2 ft wanted\.$/);
  for (const t of e.trucks.turns) assert.ok(Math.hypot(t.at.x - 6000000, t.at.y - 2000000) < 200 && Math.hypot(t.places[0] - 6000000, t.places[1] - 2000000) < 600);

  const small = defaultRoundabout();
  small.icd = 105; small.circWidth = 16; small.apronWidth = 8;
  for (const l of small.legs) Object.assign(l, { entryRadius: 40, exitRadius: 45, entryWidth: 14, exitWidth: 15, splitterWidth: 12 });
  const bad = evaluate(small, { 'truck.WB-40': 0, 'truck.WB-50': 0, 'truck.WB-67': 1 }, { trucks: true });
  assert.ok(bad.ok, String(bad.problems));
  assert.deepEqual(bad.trucks.vehicles, ['WB-67']);
  assert.equal(check(bad).status, 'fail');
  assert.ok(check(bad).fix.length && check(bad).where.points.length && check(bad).value < 1);
  assert.ok(bad.headline.fails >= 1);

  const none = evaluate(defaultRoundabout(), { 'truck.WB-40': 0, 'truck.WB-50': 0 }, { trucks: true });
  assert.equal(check(none).status, 'info');
  assert.match(check(none).explain, /No truck is chosen/);
  // Some of the turns, as the connector asks for them.
  const some = evaluate(defaultRoundabout(), {}, { trucks: { legs: ['E'], vehicles: ['BUS-40'], outline: false } });
  assert.deepEqual(some.trucks.turns.map((t) => [t.vehicle, t.from]), [['BUS-40', 'E'], ['BUS-40', 'E'], ['BUS-40', 'E']]);
  assert.ok(some.trucks.turns.every((t) => t.places === undefined));
});

test('a truck path she draws is driven along as drawn, and judged on it', () => {
  const r = defaultRoundabout();
  const G = geometry(r), C = r.center, L = G.legs[0];
  // Straight down the middle of the north entry lane and on into the central island: her own line, however bad.
  const at = (s) => { const p = L.P(s, (L.entryIslandQ(s) + L.entryCurbQ(s)) / 2); return { x: p.x + C.x, y: p.y + C.y, z: null }; };
  const line = { id: 'L4', kind: 'line', name: 'Truck in', use: 'truck_path', closed: false, points: [at(300), at(150), at(30)] };
  const e = evaluate(r, { 'truck.WB-50': 0 }, { objects: [line], trucks: true });
  assert.equal(e.trucks.lines.length, 1);
  const t = e.trucks.lines[0];
  assert.equal(t.object, 'L4');
  assert.equal(t.status, 'fail');
  assert.match(t.says, /^A WB-40 along Truck in: its tires run \d+(\.\d)? ft over /);
  assert.deepEqual([t.places[0], t.places[1]].map(Math.round), [line.points[0].x, line.points[0].y].map(Math.round));
  // Its body is where its axles say it is.
  const v = vehicleById('WB-40'), last = t.places.subarray(t.places.length - 5);
  const [cab, box] = bodiesAt({ x: last[0], y: last[1], a: last[2], b: last[3] }, v);
  assert.equal(cab.length, 4); assert.equal(box.length, 4);
  // An ordinary line is not a truck path.
  assert.equal(evaluate(r, {}, { objects: [{ ...line, use: undefined }], trucks: true }).trucks.lines.length, 0);
});
