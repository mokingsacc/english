import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES, ruleById, resolveRules } from '../../public/js/engine/rules.js';

test('every rule row is complete and its value lies within its own range', () => {
  const ids = new Set();
  for (const r of RULES) {
    assert.ok(typeof r.id === 'string' && /^[a-z]+(\.[A-Za-z0-9-]+)+$/.test(r.id), r.id);
    assert.ok(!ids.has(r.id), `duplicate ${r.id}`);
    ids.add(r.id);
    for (const k of ['value', 'min', 'max']) assert.ok(Number.isFinite(r[k]), `${r.id} ${k}`);
    assert.ok(r.min <= r.value && r.value <= r.max, r.id);
    assert.ok(typeof r.unit === 'string' && r.unit.length, r.id);
    assert.ok(typeof r.label === 'string' && r.label.length > 10, r.id);
    assert.ok(typeof r.source === 'string' && r.source.length > 5, r.id);
    assert.equal(ruleById(r.id), r);
  }
});

test('every number taken from a report says where in it', () => {
  let from = 0;
  for (const r of RULES) {
    if (!/NCHRP/.test(r.source)) continue;
    from++;
    assert.match(r.source, /(page|pages|section|sections|equation|equations|exhibit) [\dA]+[-.]\d+/i, `${r.id}: ${r.source}`);
  }
  assert.ok(from > 20, String(from));
  // Read in the reports themselves on 22 December 2026 (672: pages 6-27, 6-54, 6-57 to 6-59, 6-64 and 6-83 to 6-87; 1043: pages 9-7, 9-11,
  // 9-12, 9-17, 9-19, 10-27 to 10-30, 10-49, 10-55 and A-6).
  const read = {
    'speed.eq.pos.k': 3.4415, 'speed.eq.pos.p': 0.3861, 'speed.eq.neg.k': 3.4614, 'speed.eq.neg.p': 0.3673, 'speed.accel': 6.9,
    'speed.entry.max': 25, 'fp.offset.curb': 5, 'fp.offset.centerline': 5, 'fp.offset.paint': 3, 'fp.window': 65,
    'sight.isd.criticalHeadway': 5, 'angle.entry.min': 20, 'angle.entry.max': 40, 'angle.view.max': 105, 'cross.setback.min': 20,
    'cross.refuge.min': 6, 'cross.width.shared': 10, 'splitter.length.min': 50, 'splitter.length.fast': 150,
    'grade.circ': 2, 'grade.apron': 2, 'grade.circle.max': 4, 'grade.entry.want': 2, 'grade.entry.max': 3, 'grade.apron.lip': 0.25, 'grade.landing': 50,
  };
  for (const [id, v] of Object.entries(read)) assert.equal(ruleById(id).value, v, id);
});

test('project overrides are applied, and bad ones are reported without being used', () => {
  const ok = resolveRules({ 'speed.entry.max': 20 });
  assert.equal(ok.get('speed.entry.max'), 20);
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(ok.overridden, ['speed.entry.max']);

  const bad = resolveRules({ 'speed.entry.max': 500, 'fp.offset.curb': 'five', 'no.such.rule': 3 });
  assert.equal(bad.get('speed.entry.max'), 25);
  assert.equal(bad.get('fp.offset.curb'), 5);
  assert.equal(bad.problems.length, 2);
  for (const p of bad.problems) assert.match(p, /^The project setting for the /);

  for (const junk of [null, undefined, 3, 'x', []]) {
    const r = resolveRules(junk);
    assert.equal(r.get('fp.window'), 65);
    assert.deepEqual(r.problems, []);
  }
  assert.throws(() => resolveRules({}).get('not.a.rule'));
});
