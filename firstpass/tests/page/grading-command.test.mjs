// GRADING and EXISTINGGROUND as she types them: each value by the ground until she sets it, one Undo a time, the cut and
// fill said after every change, a balance that an independent count of the surface agrees with, and one ground at a time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commandPage } from './command-page.mjs';
import { evaluate, balanceElevation, groundAt, defaultRoundabout } from '../../public/js/engine/index.js';

const hill = (x, y) => 100 + 4 * Math.sin(x / 140) + 3 * Math.cos(y / 170) + 0.012 * x;
/** A ground of 441 points, 60 ft apart, about the roundabout. */
const ground = (round, id = 'S1', more = {}, f = hill) => {
  const points = [];
  for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) points.push({ x: round.center.x + i * 60, y: round.center.y + j * 60, z: Math.round(f(i * 60, j * 60) * 100) / 100 });
  return { id, kind: 'surface', name: `Ground ${id.slice(1)}`, points, interval: 1, use: null, ...more };
};
const pageWith = async (...objects) => { const p = await commandPage(); return commandPage({ objects: objects.map((f) => f(p.app.round())) }); };
const notes = (p) => p.lines.filter(([k]) => k === 'note').map(([, t]) => t);

test('GRADING: an elevation by the ground until she types one, then raised, then back to the ground', async () => {
  const p = await pageWith((r) => ground(r));
  const built = () => evaluate(p.app.round(), {}, { objects: p.objects(), grading: true }).grading;
  const first = built().used.elevation;
  await p.type('GRADING');
  assert.equal(p.asks(), 'Enter an option [Elevation/Raise/Tilt/Leg/Balance/Ground] <Elevation>:');
  await p.enter();
  assert.equal(p.asks(), `Specify circle elevation or [Ground] <${first.toFixed(2)}>:`);
  await p.enter();
  assert.equal(p.said('note'), 'Nothing changed.');
  assert.equal(p.app.round().elevation ?? null, null);

  await p.type('GRADE E 104.5');
  assert.equal(p.app.round().elevation, 104.5);
  const D = built();
  assert.equal(p.said('note'), `Cut ${Math.round(D.cut).toLocaleString('en-US')} cu yd, fill ${Math.round(D.fill).toLocaleString('en-US')} cu yd: ${Math.round(Math.abs(D.net)).toLocaleString('en-US')} ${D.net >= 0 ? 'to bring in' : 'to take away'}.`);

  await p.type('GRADING R -1.25');
  assert.equal(p.app.round().elevation, 103.25);
  await p.type('GRADING E G');
  assert.equal(p.app.round().elevation, null);
  assert.equal(built().used.elevation, first);
  await p.undo();
  assert.equal(p.app.round().elevation, 103.25);
});

test('GRADING Tilt and Leg: two values one after the other are one step; Ground lets go of all of them', async () => {
  const p = await pageWith((r) => ground(r));
  await p.type('GRADING T 1.5 250');
  assert.deepEqual([p.app.round().tilt, p.app.round().tiltBearing], [1.5, 250]);
  await p.undo();
  assert.deepEqual([p.app.round().tilt ?? null, p.app.round().tiltBearing ?? null], [null, null]);
  await p.type('GRADING T 0');
  assert.deepEqual([p.app.round().tilt, p.app.round().tiltBearing ?? null], [0, null]);

  const leg = p.app.round().legs[0];
  await p.type(`GRADING L ${leg.id}`);
  assert.match(p.asks(), /^Specify grade of the North leg at the circle in percent, positive climbing away from it or \[Ground\] <-?\d+\.\d\d>:$/);
  await p.type('-1.5');
  assert.match(p.asks(), /^Specify tie-in distance beyond the splitter island or \[Ground\] <\d+\.\d\d>:$/);
  await p.type('140');
  const now = p.app.round().legs[0];
  assert.deepEqual([now.grade, now.tieIn], [-1.5, 140]);
  const D = evaluate(p.app.round(), {}, { objects: p.objects(), grading: true }).grading;
  assert.deepEqual(D.used.legs[leg.id], { grade: -1.5, tieIn: 140 });

  await p.type('GRADING G');
  assert.deepEqual([p.app.round().tilt, p.app.round().legs[0].grade, p.app.round().legs[0].tieIn], [null, null, null]);
  await p.type('GRADING G');
  assert.equal(p.said('note'), 'Every elevation and grade is by the ground already.');
  await p.undo();
  assert.deepEqual([p.app.round().tilt, p.app.round().legs[0].grade, p.app.round().legs[0].tieIn], [0, -1.5, 140]);
});

test('GRADING with a leg selected asks for its grade; a value out of range is asked for again', async () => {
  const p = await pageWith((r) => ground(r));
  p.app.select([`leg:${p.app.round().legs[1].id}`]);
  await p.type('GRADING');
  assert.match(p.asks(), /<Leg>:$/);
  await p.type('', '40');
  assert.equal(p.said('error'), 'Enter a number from -12 to 12 percent.');
  await p.esc();
  assert.equal(p.app.round().legs[1].grade ?? null, null);
});

test('GRADING Balance: cut equals fill, by an independent count of both surfaces', async () => {
  const p = await pageWith((r) => ground(r));
  await p.type('GRADING B');
  const z = p.app.round().elevation;
  assert.ok(Number.isFinite(z), 'an elevation is set');
  assert.match(p.lines.filter(([k]) => k === 'done').at(-1)[1], /^(Raised|Lowered) the roundabout \d+\.\d\d ft to balance cut and fill\.?$/);
  const D = evaluate(p.app.round(), {}, { objects: p.objects(), grading: true }).grading;
  assert.ok(Math.abs(D.net) < 25, `net ${D.net}`);
  // Counted by itself: every triangle of the finished surface in small pieces, against the ground's own elevation there.
  const at = groundAt(p.objects()[0]), { pts, tris } = D.mesh;
  let net = 0;
  for (let m = 0; m < tris.length; m += 3) {
    const [a, b, c] = [pts[tris[m]], pts[tris[m + 1]], pts[tris[m + 2]]], area = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2, n = Math.max(1, Math.ceil(Math.sqrt(area) / 6));
    for (let u = 0; u < n; u++) for (let v = 0; v < n - u; v++) for (const up of v < n - u - 1 ? [1, 2] : [1]) {
      const s = (u + up / 3) / n, t = (v + up / 3) / n, w = 1 - s - t;
      net += (area / (n * n)) * (w * a.z + s * b.z + t * c.z - at(w * a.x + s * b.x + t * c.x, w * a.y + s * b.y + t * c.y));
    }
  }
  assert.ok(Math.abs(net / 27) < 30, `counted ${net / 27} cu yd`);
  await p.undo();
  assert.equal(p.app.round().elevation ?? null, null, 'one Undo');
});

test('Balance on other grounds, and what it says where there is none', () => {
  const R = defaultRoundabout();
  for (const f of [(x, y) => 300 + 0.05 * x - 0.03 * y, () => 50, (x, y) => 20 + (x * x + y * y) / 20000]) {
    const b = balanceElevation(R, {}, ground(R, 'S1', {}, f));
    assert.ok(b.ok && Math.abs(b.net) < 25, JSON.stringify(b));
  }
  assert.match(balanceElevation(R, {}, null).error, /^There is no ground/);
  const far = ground(R); far.points = far.points.map((q) => ({ ...q, x: q.x + 5000 }));
  assert.match(balanceElevation(R, {}, far).error, /does not reach under the whole circle/);
});

test('GRADING with no ground: the elevation she types is where it lies; nothing to balance', async () => {
  const p = await commandPage();
  await p.type('GRADING B');
  assert.match(p.said('error'), /^There is no ground to balance/);
  await p.type('GRADING E 250');
  assert.equal(p.app.round().elevation, 250);
  assert.ok(!notes(p).some((t) => /^Cut/.test(t)), 'no earthwork without a ground');
});

test('EXISTINGGROUND: one surface is the ground, and marking another takes the mark off it in the same step', async () => {
  const p = await pageWith((r) => ground(r, 'S1', { use: 'ground' }), (r) => ground(r, 'S2', {}, () => 60));
  const uses = () => p.objects().map((o) => o.use ?? null);
  const z = () => evaluate(p.app.round(), {}, { objects: p.objects(), grading: true }).grading.used.elevation;
  const before = z();
  p.app.select(['obj:S2']);
  await p.type('EXISTINGGROUND');
  assert.deepEqual(uses(), [null, 'ground']);
  assert.ok(Math.abs(z() - 60) < 0.5 && Math.abs(before - 60) > 20);
  await p.undo();
  assert.deepEqual(uses(), ['ground', null]);
  await p.redo();
  assert.deepEqual(uses(), [null, 'ground']);
  await p.type('EG');
  await p.type('S2');
  assert.equal(p.said('note'), 'Ground 2 is the existing ground already.');
  // The same in Properties, and by a surface added as the ground.
  p.app.change([p.app.op.setObject('S1', 'use', 'ground')]);
  assert.deepEqual(uses(), ['ground', null]);
  p.app.change([p.app.op.addObject({ kind: 'surface', points: [{ x: 0, y: 0, z: 1 }, { x: 9, y: 0, z: 1 }, { x: 0, y: 9, z: 1 }], interval: 1, use: 'ground' })]);
  assert.deepEqual(uses(), [null, null, 'ground']);
});
