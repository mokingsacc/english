// The page's side of Find a Design and of a design that is only shown: the drawing stays as it is until she takes an
// answer, a change is refused while something else is on show, and taking one is a single step for U.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commandPage } from './command-page.mjs';
import { opsBetween } from '../../public/js/ui/search-view.js';
import { shownRound } from '../../public/js/app/store.js';
import { nextOptionId } from '../../public/js/app/ops.js';

/** A round of other values, some for every leg and one leg on its own. */
function other(round) {
  const r = structuredClone(round);
  r.icd = 141; r.apronWidth = 9;
  for (const L of r.legs) L.entryRadius = 61;
  r.legs[1].exitRadius = 77;
  r.center.x += 4.5;
  return r;
}

test('the ops between two shapes make the one into the other, with one op where every leg takes the same value', async () => {
  const p = await commandPage(), o = p.app.option(), to = other(o.round), ops = opsBetween(p.app.op, o.id, o.round, to);
  assert.deepEqual(ops.map((x) => x.path).sort(), ['apronWidth', 'center.x', 'icd', 'legs.*.entryRadius', `legs.${to.legs[1].id}.exitRadius`].sort());
  assert.ok(p.app.change(ops, 'Took it').ok);
  assert.deepEqual(p.app.round(), to);
  assert.deepEqual(opsBetween(p.app.op, o.id, p.app.round(), to), []);
  await p.undo();
  assert.deepEqual(p.app.round(), o.round);
});

test('a design on show changes nothing: the drawing keeps its own, and a change to it is refused with the reason', async () => {
  const p = await commandPage(), o = p.app.option(), to = other(o.round);
  p.app.setPreview(to, 'Showing design 1');
  assert.equal(shownRound(p.store.get()), to);
  assert.equal(p.app.round(), o.round);
  const r = p.app.change([p.app.op.set(o.id, 'icd', 150)]);
  assert.equal(r.ok, false);
  assert.match(r.error, /does not hold yet/);
  assert.deepEqual(p.app.round(), o.round);
  // Her own limits belong to the project, so they can change meanwhile, and the design stays on show.
  assert.ok(p.app.change([p.app.op.setRule('own.max.speed.entry', 22)]).ok);
  assert.equal(shownRound(p.store.get()), to);
  p.app.setPreview(null);
  assert.equal(shownRound(p.store.get()), p.app.round());
  assert.ok(p.app.change([p.app.op.set(o.id, 'icd', 150)]).ok);
});

test('an answer kept as an option carries its own shape, and one U takes it away', async () => {
  const p = await commandPage(), o = p.app.option(), to = other(o.round), id = nextOptionId(p.app.project());
  p.app.setPreview(to);
  assert.ok(p.app.change([p.app.op.putOption({ id, name: `Option ${id}`, round: to })], `Added Option ${id}`).ok);
  p.app.setOption(id);
  assert.equal(p.store.get().preview, null, 'the option on screen is the drawing again');
  assert.deepEqual(p.app.round(), to);
  assert.deepEqual(p.app.project().options[0].round, o.round);
  await p.undo();
  assert.deepEqual(p.app.project().options.map((x) => x.id), [o.id]);
});

test('the design under it changing takes the show away: what she sees is never measured from something else', async () => {
  const p = await commandPage(), o = p.app.option();
  assert.ok(p.app.change([p.app.op.set(o.id, 'icd', 150)]).ok);
  p.app.setPreview(other(p.app.round()));
  await p.undo();
  assert.equal(p.store.get().preview, null);
});
