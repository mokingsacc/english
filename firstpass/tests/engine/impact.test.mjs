// The list of figures of a design (engine/measures.js) and what a change does to them (engine/impact.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, defaultRoundabout } from '../../public/js/engine/index.js';
import { MEASURES, MEASURE_GROUPS, designMeasures, measureText, measureKey, measureName } from '../../public/js/engine/measures.js';
import { impactOf, impactLines, inputsChanged, changeText, mergedRows } from '../../public/js/engine/impact.js';

const row = { id: 'o_1', kind: 'line', name: 'North side', use: 'right_of_way', closed: false, points: [{ x: 5999700, y: 2000100, z: null }, { x: 6000300, y: 2000100, z: null }] };
const design = (change = () => {}, { rules = {}, lines = [], trucks = true, grading = true } = {}) => {
  const round = defaultRoundabout();
  change(round);
  return { round, rules, lines, result: evaluate(round, rules, { objects: lines, trucks, grading }) };
};
const value = (list, id, leg = null) => list.find((m) => m.id === id && m.leg === leg);

test('every figure has a group, a unit and a reading, and the areas add up to the land take', () => {
  for (const m of MEASURES) { assert.ok(MEASURE_GROUPS.includes(m.group), m.id); assert.ok(m.unit && m.label, m.id); assert.equal([m.all, m.leg, m.truck].filter(Boolean).length, 1, m.id); }
  assert.deepEqual([...new Set(MEASURES.map((m) => m.group))], MEASURE_GROUPS, 'the rows are in the order of the groups');
  const d = design();
  const list = designMeasures(d.result, d.rules);
  assert.equal(new Set(list.map(measureKey)).size, list.length, 'no figure twice');
  for (const m of list) assert.ok(m.value === null || Number.isFinite(m.value), m.id);
  const sum = ['size.roadway', 'size.apron', 'size.splitters', 'size.island'].reduce((s, id) => s + value(list, id).value, 0);
  assert.ok(Math.abs(sum - value(list, 'size.land').value) < 0.01);
  // The central island by hand: a circle of 65 - 18 - 10 ft, and the apron the ring of 10 ft around it.
  assert.ok(Math.abs(value(list, 'size.island').value - Math.PI * 37 ** 2) < 0.5);
  assert.ok(Math.abs(value(list, 'size.apron').value - Math.PI * (47 ** 2 - 37 ** 2)) < 0.5);
  assert.equal(value(list, 'size.icd').value, 130);
});

test('a figure per leg and per truck is the one its check speaks of', () => {
  const d = design();
  const list = designMeasures(d.result, d.rules);
  for (const L of d.result.legs) assert.equal(value(list, 'speed.entry', L.id).value, Math.max(L.V.V1, L.V.V5));
  // Where a right turn enters faster than the way through, its speed is the one: here and in the headline and its check.
  const wide = design((r) => { r.icd = 200; }), fast = designMeasures(wide.result, wide.rules).filter((m) => m.id === 'speed.entry').map((m) => m.value), turns = wide.result.legs.filter((L) => L.V.V5 > L.V.V1);
  assert.ok(turns.length, 'this design has such a leg');
  assert.equal(Math.max(...fast), Math.max(...wide.result.legs.flatMap((L) => [L.V.V1, L.V.V5])));
  assert.equal(Math.max(...fast), wide.result.checks.find((c) => c.id === 'entry-speed').value);
  const wb = value(list, 'truck.gap', 'WB-50');
  assert.equal(wb.value, Math.min(...d.result.trucks.turns.filter((t) => t.vehicle === 'WB-50').map((t) => t.gap)));
  assert.equal(measureName(wb), 'WB-50, closest tire to a curb');
  assert.equal(value(list, 'row.gap').value, null, 'no right of way line, no figure');
  assert.equal(measureText(value(list, 'row.gap')), 'none');
  assert.equal(measureText(value(list, 'size.land')), '39,857 sq ft');
  assert.match(measureText(value(list, 'angle.entry', 'N')), /^\d+\.\d\u00b0$/);
  assert.equal(measureText({ unit: 'ft', places: 1 }, -0.04), '0.0 ft', 'never "-0.0"');
});

test('a wider entry: what was changed, and which figures get better and worse', () => {
  const before = design(), after = design((r) => { r.legs[0].entryRadius = 90; });
  const I = impactOf(before, after);
  assert.deepEqual(I.inputs.map((i) => i.text), ['Entry curb radius of the North leg: 55 to 90 ft']);
  const entry = I.rows.find((r) => r.id === 'speed.entry' && r.leg === 'N');
  assert.equal(entry.verdict, 'worse');
  assert.ok(entry.after > entry.before);
  assert.equal(entry.status, 'fail');
  assert.equal(entry.was, 'pass');
  assert.match(changeText(entry), /^\+\d\.\d mph$/);
  assert.equal(I.rows.find((r) => r.id === 'speed.entry' && r.leg === 'S').verdict, 'same');
  assert.match(I.text, /^The fastest entry goes from 24\.6 to \d\d\.\d mph/);
  assert.match(I.text, /Entry speed now fails/);
  assert.ok(I.better + I.worse > 0);
  const lines = impactLines(I, 'Elm and 5th, Option A');
  assert.equal(lines[0], 'Elm and 5th, Option A');
  assert.ok(lines.some((l) => /^ {2}Fastest entry, North leg: 24\.6 to \d\d\.\d mph \(worse\)$/.test(l)));
  assert.ok(!lines.some((l) => /South leg/.test(l) && /same/.test(l)), 'only what changed');
});

test('the same change on every leg is one line, and nothing changed says so', () => {
  const before = design(), after = design((r) => { for (const L of r.legs) L.entryWidth = 19; });
  assert.deepEqual(inputsChanged(before, after).map((i) => i.text), ['Entry width of every leg: 18 to 19 ft']);
  const I = impactOf(before, after), [one] = mergedRows(I.rows).filter((r) => r.id === 'speed.entry');
  assert.equal(one.name, 'every leg');
  assert.deepEqual(one.legs, ['N', 'E', 'S', 'W']);
  assert.match(impactLines(I).join('\n'), /\n {2}Fastest entry, every leg: 24\.6 to /);
  const same = impactOf(before, design());
  assert.equal(same.text, 'Nothing has changed.');
  assert.ok(same.rows.length > 40 && same.rows.every((r) => r.verdict === 'same'));
});

test('rules, right of way lines, legs added and removed, and a moved center are all named', () => {
  const far = { ...row, points: row.points.map((p) => ({ ...p, y: p.y + 20 })) };
  const before = design(() => {}, { lines: [row] });
  const after = design((r) => { r.center.x += 3; r.center.y += 4; }, { lines: [far], rules: { 'speed.entry.max': 24 } });
  const I = impactOf(before, after);
  assert.deepEqual(I.inputs.map((i) => i.text).slice(0, 1), ['The center moved 5 ft']);
  assert.ok(I.inputs.some((i) => /25 to 24 mph$/.test(i.text)), JSON.stringify(I.inputs));
  assert.ok(I.inputs.some((i) => i.text === 'Right of way line North side was changed'));
  const gap = I.rows.find((r) => r.id === 'row.gap');
  assert.ok(Math.abs(gap.after - gap.before - 16) < 1e-6, 'the line went 20 ft away and the circle 4 ft towards it');
  assert.equal(gap.verdict, 'better');
  const three = design((r) => { r.legs.splice(3, 1); });
  const J = impactOf(design(), three);
  assert.ok(J.inputs.some((i) => /was removed$/.test(i.text)));
  const gone = J.rows.find((r) => r.id === 'speed.entry' && r.leg === 'W');
  assert.equal(gone.after, null);
  assert.equal(gone.verdict, 'changed');
});

test('truck figures wait for the truck turns, and a shape that cannot be built says so', () => {
  const before = design(() => {}, { trucks: true }), quick = design((r) => { r.icd = 140; }, { trucks: 'later', grading: 'later' });
  const I = impactOf(before, quick);
  assert.ok(I.waiting);
  assert.ok(I.rows.filter((r) => /^(truck|grade|earth)\./.test(r.id)).every((r) => r.verdict === 'waiting'));
  assert.ok(I.rows.some((r) => r.id === 'earth.cut') && I.rows.some((r) => r.id === 'truck.gap'));
  const bad = design((r) => { r.circWidth = 40; r.apronWidth = 30; r.icd = 70; });
  assert.equal(bad.result.ok, false);
  const J = impactOf(before, bad);
  assert.equal(J.ok, false);
  assert.match(J.text, /^The shape cannot be built now/);
});
