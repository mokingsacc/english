// The last verdicts of the checks that take a moment (app/last-verdict.js): shown while new ones are worked out, never
// kept past it, and never another option's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepVerdicts } from '../../public/js/app/last-verdict.js';
import { evaluate, defaultRoundabout } from '../../public/js/engine/index.js';

const LATE = ['truck-turns', 'grades'];
const quick = (R) => evaluate(R, {}, { trucks: 'later', grading: 'later' }), whole = (R) => evaluate(R, {}, { trucks: true, grading: true });
const by = (r, id) => r.checks.find((c) => c.id === id);

test('a quick answer says which checks are still being worked out; a whole one has none', () => {
  assert.deepEqual(quick(defaultRoundabout()).checks.filter((c) => c.late).map((c) => c.id), LATE);
  assert.ok(!whole(defaultRoundabout()).checks.some((c) => 'late' in c));
  assert.ok(!evaluate(defaultRoundabout(), {}).checks.some((c) => 'late' in c), 'left out is not the same as later');
});

test('until the whole answer is there the last verdicts show, each saying it is being worked out; then the new ones', () => {
  const v = keepVerdicts(), A = defaultRoundabout(), B = { ...A, icd: 100 };
  const first = quick(A);
  assert.equal(v.told('A', first), first, 'nothing is known yet');
  const known = whole(A);
  assert.equal(v.told('A', known), known);
  const now = quick(B), told = v.told('A', now);
  for (const id of LATE) {
    assert.equal(by(told, id).status, by(known, id).status);
    assert.equal(by(told, id).value, by(known, id).value);
    assert.match(by(told, id).explain, /show here in a moment\.$/);
    assert.equal(by(told, id).fix, null, 'no advice from a shape that is gone');
  }
  for (const c of now.checks) if (!LATE.includes(c.id)) assert.equal(by(told, c.id), c, `${c.id} is the new one`);
  assert.equal(told.headline.fails, told.checks.filter((c) => c.status === 'fail').length);
  assert.equal(told.headline.warns, told.checks.filter((c) => c.status === 'warn').length);
  assert.equal(v.told('A', now), told, 'the same object, so the panels write nothing twice');
  assert.equal(v.told('B', now), now, 'another option has its own');
  const next = whole(B);
  assert.equal(v.told('A', next), next);
  assert.notEqual(v.told('A', now), told);
  v.forget();
  assert.equal(v.told('A', now), now);
});

test('a shape that cannot be built is told as it is', () => {
  const v = keepVerdicts(), bad = evaluate({ ...defaultRoundabout(), icd: 5 }, {}, { trucks: 'later' });
  v.told('A', whole(defaultRoundabout()));
  assert.equal(v.told('A', bad), bad);
  assert.equal(v.told('A', null), null);
});
