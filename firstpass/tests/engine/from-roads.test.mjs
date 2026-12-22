// The legs worked out from the roads that meet (engine/roundabout/from-roads.js) and the changes that make them so
// (app/road-legs.js), the same on the page and the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armsAt, crossings, legsFrom } from '../../public/js/engine/roundabout/from-roads.js';
import { defaultRoundabout, defaultLeg } from '../../public/js/engine/roundabout/model.js';
import { derive } from '../../public/js/engine/roundabout/derive.js';
import { resolveRules } from '../../public/js/engine/rules.js';
import { circleWords, legOps, planWords, roadOf } from '../../public/js/app/road-legs.js';
import { applyOps } from '../../public/js/app/ops.js';
import { resolveAndApply } from '../../src/worker/store/ops.js';
import { rng } from './helpers.mjs';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} is not within ${tol} of ${b}`);
const X = 6638000, Y = 1987000, C = { x: X, y: Y };
/** A straight road through a place at a bearing, passing `off` ft to the left of someone driving in along it from there. */
const through = (bearing, { from = 900, to = 900, off = 0, name, speed } = {}) => {
  const b = (bearing * Math.PI) / 180, u = { x: Math.sin(b), y: Math.cos(b) }, ox = X + off * u.y, oy = Y - off * u.x;
  return { name, speed, pts: [{ x: ox - u.x * from, y: oy - u.y * from }, { x: ox + u.x * to, y: oy + u.y * to }] };
};
const round = (over = {}) => ({ ...defaultRoundabout(), center: { ...C }, ...over });
const bearings = (arms) => arms.map((a) => a.bearing);

test('two roads that cross give four legs at their own bearings', () => {
  const arms = armsAt(C, 130, [through(74.6, { name: 'Lake Wohlford Rd', speed: 45 }), through(4.16, { name: 'Oak Hill Dr' })]);
  assert.deepEqual(bearings(arms), [4.16, 74.6, 184.16, 254.6]);
  assert.deepEqual(arms.map((a) => a.name), ['Oak Hill Dr', 'Lake Wohlford Rd', 'Oak Hill Dr', 'Lake Wohlford Rd']);
  assert.deepEqual(arms.map((a) => a.speed), [null, 45, null, 45]);
  for (const a of arms) near(a.offsetLeft, 0, 0.01);
});

test('a road beside the center gives its legs the offset the drawing uses', () => {
  const road = through(90, { off: 12 }), [a, b] = armsAt(C, 130, [road]);
  assert.deepEqual([a.bearing, b.bearing], [90, 270]); near(a.offsetLeft, 12, 0.01); near(b.offsetLeft, -12, 0.01);
  // The leg's own center line, as the roundabout builds it, lies on the road.
  const r = round(); r.legs = [{ ...defaultLeg(90), id: 'E', offsetLeft: a.offsetLeft }, defaultLeg(210), defaultLeg(330)];
  const g = derive(r, resolveRules({}));
  assert.equal(g.ok, true, JSON.stringify(g.problems));
  const leg = r.legs[0], u = { x: 1, y: 0 }, rIn = { x: -u.y, y: u.x }, onAxis = { x: X + 200 * u.x - leg.offsetLeft * rIn.x, y: Y + 200 * u.y - leg.offsetLeft * rIn.y };
  near(onAxis.y, road.pts[0].y, 0.01);
  // Farther off than a leg can be shifted, it is held at the most; past the circle and its reach there is no leg at all.
  near(armsAt(C, 130, [through(90, { off: 44 })])[0].offsetLeft, 30, 1e-9);
  assert.equal(armsAt(C, 130, [through(90, { off: 340 })]).length, 0);
});

test('a road that bends, one that ends at the other, and one drawn as two carriageways', () => {
  // A curve of 900 ft radius through the center: each side leaves on its own bearing.
  const R = 900, arc = Array.from({ length: 121 }, (_, i) => { const t = ((i - 60) * Math.PI) / 180; return { x: X + R * Math.sin(t), y: Y + R * (1 - Math.cos(t)) }; });
  const [e, w] = armsAt(C, 130, [{ pts: arc }]);
  near(e.bearing, 90 - 11.9, 1.5); near(w.bearing, 270 + 11.9, 1.5); assert.ok(e.offsetLeft > 5 && w.offsetLeft < -5, `the straight line along each side passes south of the center: ${e.offsetLeft} ${w.offsetLeft}`);
  // A side road that stops 20 ft short of the main road's center line, and one that stops at the edge of the junction.
  assert.deepEqual(bearings(armsAt(C, 130, [through(90), through(0, { from: -20 })])), [0, 90, 270]);
  assert.deepEqual(bearings(armsAt(C, 130, [through(90), through(0, { from: -110 })])), [0, 90, 270]);
  assert.deepEqual(bearings(armsAt(C, 130, [through(90), through(0, { from: -190 })])), [90, 270], 'a road that ends well before the circle is not a leg');
  assert.deepEqual(bearings(armsAt(C, 130, [through(90), through(0, { from: 900, to: 100 })])), [90, 180, 270], 'nor is a stub');
  const two = armsAt(C, 130, [through(90, { off: 22 }), through(90, { off: -22 }), through(0)]);
  assert.deepEqual(bearings(two), [0, 90, 180, 270]); near(two[1].offsetLeft, 0, 0.01);
  // Two roads too close together to both be legs: the first one is.
  assert.deepEqual(armsAt(C, 130, [through(90, { name: 'Main' }), through(75, { name: 'Alley' })]).map((a) => a.name), ['Main', 'Main']);
});

test('any two roads through a place come back at the bearings they were drawn at', () => {
  const next = rng(11);
  for (let i = 0; i < 300; i++) {
    const a = next() * 180, b = (a + 30 + next() * 120) % 180, icd = 80 + next() * 200, offs = [next() * 40 - 20, next() * 40 - 20];
    const arms = armsAt(C, icd, [through(a, { off: offs[0] }), through(b, { off: offs[1] })]);
    const want = [a, a + 180, b, b + 180].map((v) => v % 360).sort((p, q) => p - q);
    assert.equal(arms.length, 4);
    arms.forEach((m, k) => near(m.bearing, want[k], 0.02, `${a} ${b}`));
  }
});

test('crossings: where roads cross or meet, the nearest first', () => {
  const at = crossings([through(90), through(0), through(0, { from: 0, off: 500 })], { x: X + 400, y: Y });
  assert.deepEqual(at.map((c) => [Math.round(c.x - X), Math.round(c.y - Y), c.a, c.b]), [[500, 0, 0, 2], [0, 0, 0, 1]]);
  assert.deepEqual(crossings([through(90), through(0, { from: -35 })]).map((c) => [Math.round(c.x - X), Math.round(c.y - Y)]), [[0, 0]], 'a road that stops 35 ft short still meets it');
  assert.deepEqual(crossings([through(90), through(0, { from: -80 })]), []);
  assert.deepEqual(crossings([]), []); assert.deepEqual(crossings([through(10)]), []);
});

test('a plan keeps each leg\'s sizes, names it after its road, and takes away a leg no road goes to', () => {
  const r = round({ icd: 160 }); r.legs[1].entryRadius = 72; r.legs[3].name = 'School driveway';
  const roads = [through(80, { name: 'Lake Wohlford Rd', speed: 45 }), through(10, { name: 'Oak Hill Dr', from: -10 })];
  const plan = legsFrom(r, roads);
  assert.equal(plan.ok, true); assert.deepEqual(plan.remove, ['S']); assert.equal(plan.add.length, 0); assert.equal(plan.icd, null);
  assert.equal(planWords(plan), '3 legs along Oak Hill Dr and Lake Wohlford Rd'); assert.equal(circleWords(r, plan), null);
  const project = { epsg: 2226, rules: {}, objects: [], layers: [], options: [{ id: 'A', name: 'Option A', kind: 'roundabout', round: r }] };
  const out = applyOps(project, legOps(project.options[0], plan)).options[0].round;
  assert.deepEqual(out.legs.map((l) => [l.id, l.name, l.bearing, l.entryRadius, l.approachSpeed]), [
    ['N', 'Oak Hill Dr north leg', 10, 55, 45], ['E', 'Lake Wohlford Rd east leg', 80, 72, 45], ['W', 'School driveway', 260, 55, 45]]);
  // A second time there is nothing left to change; the names it gave are its own to change again.
  assert.deepEqual(legOps({ id: 'A', round: out }, legsFrom(out, roads)), []);
  const moved = applyOps({ ...project, options: [{ ...project.options[0], round: out }] }, legOps({ id: 'A', round: out }, legsFrom(out, [through(100, { name: 'Valley Center Pkwy' }), roads[1]]))).options[0].round;
  assert.deepEqual(moved.legs.map((l) => l.name), ['Oak Hill Dr north leg', 'Valley Center Pkwy east leg', 'School driveway']);
  // A long road name still fits a leg's name; roads called nothing in particular leave the compass names.
  assert.ok(legsFrom(r, [through(0, { name: 'Pacific Coast Highway Extension Frontage Road' }), through(90)]).set.every((s) => !s.values.name || s.values.name.length <= 40));
  assert.deepEqual(legsFrom(round(), [through(5, { name: 'Alignment 1' }), through(95, { name: 'Polyline 3' })]).set.map((s) => s.values.name), ['North leg', 'East leg', 'South leg', 'West leg']);
});

test('one road keeps the legs across it; six roads are six legs, never more or fewer on the way', () => {
  const one = legsFrom(round(), [through(90)]);
  assert.deepEqual([one.set.map((s) => s.id), one.remove], [['E', 'W'], []], 'the road across it may only not be drawn');
  const star = [0, 60, 120].map((b) => through(b)), plan = legsFrom(round({ icd: 200 }), star);
  assert.equal(plan.arms.length, 6); assert.equal(plan.add.length, 2);
  for (const [n, roads] of [[6, star], [3, [through(90), through(0, { from: -10 })]], [4, [through(45), through(135)]]]) {
    const six = round({ icd: 200 }); six.legs = [0, 60, 120, 180, 240, 300].map((b) => defaultLeg(b)).map((l, i) => ({ ...l, id: `L${i}`, name: `Leg ${i}` }));
    for (const start of [round({ icd: 200 }), six]) {
      const doc = { id: 'p', name: 'P', version: 1, epsg: 2226, site: null, rules: {}, objects: [], layers: [], options: [{ id: 'A', name: 'Option A', kind: 'roundabout', round: start }] };
      const ops = legOps(doc.options[0], legsFrom(start, roads));
      if (!ops.length) { assert.equal(n, 6); continue; }   // six legs already along six roads
      const page = applyOps(doc, ops).options[0].round;   // refuses a seventh leg, and fewer than three
      assert.equal(page.legs.length, n);
      const copy = resolveAndApply(JSON.parse(JSON.stringify(doc)), ops).doc;
      assert.deepEqual(copy.options[0].round.legs, page.legs, 'the server makes the same legs');
    }
  }
});

test('legs too close for the circle there take the smallest circle that holds them, and it builds', () => {
  const plan = legsFrom(round(), [through(74.5), through(4.2)]);
  assert.ok(plan.icd > 130 && plan.icd <= 160 && plan.icd % 5 === 0, String(plan.icd));
  assert.match(circleWords(round(), plan), /^The circle is now \d+ ft across: legs this close together do not fit on 130 ft\.$/);
  const doc = { epsg: 2226, rules: {}, objects: [], layers: [], options: [{ id: 'A', name: 'A', kind: 'roundabout', round: round() }] };
  const out = applyOps(doc, legOps(doc.options[0], plan)).options[0].round, rr = resolveRules({});
  assert.equal(derive(out, rr).ok, true); assert.equal(derive({ ...out, icd: plan.icd - 5 }, rr).ok, false);
  const sharp = legsFrom(round({ icd: 80 }), [through(90), through(64)]);
  if (sharp.tight) assert.match(circleWords(round(), sharp), /too sharp an angle/); else assert.ok(sharp.icd > 80);
  assert.deepEqual(legsFrom(round(), [through(90, { off: 900 })]).ok, false);
});

test('a road is taken from an alignment, a line or an arc of the drawing', () => {
  const line = { id: 'L1', kind: 'line', name: 'Polyline 1', closed: false, points: [{ x: 0, y: 0, z: null }, { x: 100, y: 0, z: null, bulge: 0.4 }, { x: 200, y: 0, z: null }] };
  assert.ok(roadOf(line).pts.length > 3); assert.equal(roadOf({ kind: 'circle' }), null); assert.equal(roadOf(null), null);
  const road = roadOf({ id: 'AL1', kind: 'alignment', name: 'Main St', start: 0, speed: 35, labels: 6, profile: [], points: [{ x: 0, y: 0, z: null }, { x: 500, y: 0, z: null, radius: 300 }, { x: 900, y: 400, z: null }] });
  assert.equal(road.name, 'Main St'); assert.equal(road.speed, 35); assert.ok(road.pts.length > 5);
});
