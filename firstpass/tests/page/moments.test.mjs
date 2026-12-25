// The moments a change is measured from (app/moments.js), and how the sync keeps them as the drawing changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstMoments, withStep, whichBefore, baseList, designOf, MOST_STEPS } from '../../public/js/app/moments.js';
import { createStore } from '../../public/js/app/store.js';
import { createSync } from '../../public/js/app/sync.js';
import { newGroup } from '../../public/js/app/api.js';
import { op } from '../../public/js/app/ops.js';

function page() {
  const store = createStore();
  const sync = createSync({ api: { hasKey: () => false }, store, doc: null });
  return { store, sync, start: () => sync.start(), m: () => store.get().moments, round: () => store.get().project.options[0].round };
}

test('a step for each command, measured from before it; an undo is a step of its own', async () => {
  const p = page();
  await p.start();
  const was = p.round().icd;
  assert.deepEqual(p.m().steps, []);
  assert.equal(p.m().opened.options[0].round.icd, was);
  const id = p.store.get().optionId;
  p.sync.change([op.set(id, 'icd', 150)]);
  const step = `${newGroup()}-1`;
  p.sync.change([op.set(id, 'circWidth', 19)], 'Wider roadway (part 1 of 2)', { step });
  p.sync.change([op.set(id, 'apronWidth', 11)], 'Wider roadway (part 2 of 2)', { step });
  assert.deepEqual(p.m().steps.map((s) => s.words), ['Inscribed circle diameter set to 150 ft', 'Wider roadway']);
  const last = whichBefore(p.m(), 'last', p.store.get().project, id);
  assert.equal(last.round.icd, 150);
  assert.equal(last.round.circWidth, 18, 'before the first change of the command');
  assert.equal(last.title, 'the drawing before "Wider roadway"');
  await p.sync.undo();
  assert.equal(p.m().steps.length, 3);
  assert.equal(whichBefore(p.m(), 'last', p.store.get().project, id).round.circWidth, 19);
  assert.equal(whichBefore(p.m(), 'opened', p.store.get().project, id).round.icd, was);
});

test('drawing something that no figure depends on is not a step; a right of way line is', async () => {
  const p = page();
  await p.start();
  const line = (use) => ({ kind: 'line', points: [{ x: 0, y: 0, z: null }, { x: 10, y: 0, z: null }], closed: false, use });
  p.sync.change([op.addObject(line(null))]);
  assert.equal(p.m().steps.length, 0);
  p.sync.change([op.addObject(line('right_of_way'))]);
  assert.equal(p.m().steps.length, 1);
  assert.equal(p.m().steps[0].before.lines.length, 0);
});

test('the choices: earlier changes newest first, other options, and why there is nothing to compare', () => {
  const r = (icd) => ({ icd, legs: [] }), project = (icd, more = []) => ({ id: 'p', rules: {}, options: [{ id: 'A', name: 'Option A', round: r(icd) }, ...more], objects: [] });
  let m = firstMoments(project(130)), was = project(130);
  assert.match(whichBefore(m, 'last', was, 'A').none, /^Nothing has been changed/);
  for (const icd of [131, 132, 133]) { const now = project(icd); m = withStep(m, was, now, { words: `Set to ${icd}` }, icd); was = now; }
  const now = project(133, [{ id: 'B', name: 'Wide', round: r(180) }]);
  const list = baseList(m, now, 'A');
  assert.deepEqual(list.map((b) => b.label), ['Before the last change', 'As the drawing was opened', 'Option: Wide', 'Before: Set to 132', 'Before: Set to 131']);
  assert.equal(whichBefore(m, list[3].id, now, 'A').round.icd, 131);
  assert.equal(whichBefore(m, 'option:B', now, 'A').round.icd, 180);
  assert.match(whichBefore(m, 'opened', now, 'B').none, /was not there yet/);
  assert.equal(whichBefore(m, 'last', now, 'A', true).round.icd, 133, 'while a grip is dragged, the drawing as it is kept');
  m = { ...m, marked: designOf(now) };
  assert.ok(baseList(m, now, 'A').some((b) => b.id === 'marked'));
  for (let i = 0; i < MOST_STEPS + 5; i++) { const next = project(200 + i); m = withStep(m, was, next, { words: 'x' }, 1000 + i); was = next; }
  assert.equal(m.steps.length, MOST_STEPS);
});
