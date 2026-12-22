// The road center line and profile commands, typed as she types them: an alignment drawn with a curve at each corner,
// made from a polyline or a curb, turned round, offset and exploded to a polyline; stations and offsets read and typed
// ('SO); its profile fitted to the ground, drawn by PVIs and taken away. One Undo each.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandPage, near } from './command-page.mjs';
import { layoutOf, nearestOn } from '../../public/js/engine/alignment.js';
import { profileOf } from '../../public/js/engine/profile.js';

const hills = () => { const pts = []; for (let j = 0; j <= 20; j++) for (let i = 0; i <= 20; i++) pts.push({ x: i * 100, y: j * 100, z: 100 + 10 * Math.sin(i / 4) + j * 0.5 }); return { id: 'S1', kind: 'surface', name: 'Existing Ground', points: pts, interval: 1 }; };
const PIS = [{ x: 100, y: 500, z: null }, { x: 900, y: 500, z: null, radius: 660 }, { x: 1500, y: 1100, z: null, radius: 660 }, { x: 1900, y: 1100, z: null }];
const road = (over = {}) => ({ id: 'AL1', kind: 'alignment', name: 'Alignment 1', points: PIS.map((p) => ({ ...p })), start: 0, speed: 45, labels: 6, profile: [], ...over });
const roads = (p) => p.objects().filter((o) => o.kind === 'alignment');
const errors = (p, from = 0) => p.lines.slice(from).filter(([k]) => k === 'error').map(([, t]) => t);

test('CREATEALIGNMENTLAYOUT draws a center line whose corners get the least radius for the speed, or hers', async () => {
  const p = await commandPage({ objects: [hills()], toggles: { dyn: false } });
  await p.type('ALIGNMENT', '100,500', '1100,500', '2100,1500', '');
  const [a] = roads(p);
  assert.equal(a.kind, 'alignment');
  assert.equal(a.id, 'AL1');
  assert.deepEqual(a.points.map((q) => [q.x, q.y, q.radius ?? 0]), [[100, 500, 0], [1100, 500, 650], [2100, 1500, 0]], '45 mph with 6 percent superelevation needs 643 ft');
  assert.ok(p.lines.some(([, t]) => /^Alignment 1: 2\d\d\d\.\d\d ft, 0\+00\.00 to 2\d\+\d\d\.\d\d, 1 curve\.$/.test(t)), JSON.stringify(p.lines.slice(-3)));
  assert.deepEqual(errors(p), []);
  await p.type('U');
  assert.equal(roads(p).length, 0, 'one Undo takes it back');
  // A radius of her own, then a faster road, whose corner is too tight and is said to be.
  await p.type('CREATEALIGNMENTLAYOUT', 'Radius', '300', '100,500', '1100,500', 'Undo', '1100,600', '2100,1500', '');
  assert.deepEqual(roads(p)[0].points.map((q) => q.radius ?? 0), [0, 300, 0]);
  assert.match(errors(p).join('\n'), /radius 300 ft/);
  assert.equal(roads(p)[0].points[1].y, 600, 'Undo took the point before it');
  await p.type('ALIGNMENT', 'Speed', '25', '100,500', '1100,500', '1100,1500', '');
  assert.deepEqual([roads(p)[1].speed, roads(p)[1].points[1].radius], [25, 150], 'a new speed goes back to the least radius for it');
  // An existing road has none: nothing about it is judged, and Properties says so.
  const before = errors(p).length;
  await p.type('ALIGNMENT', 'Speed', 'None', 'Radius', '100', '100,700', '1100,700', '1100,1500', '');
  assert.equal(roads(p)[2].speed, 0);
  assert.equal(errors(p).length, before, 'a tight curve on it is not an error');
  assert.ok(p.lines.some(([, t]) => /^Design speed = none /.test(t)));
  await p.type('ALIGNMENT', 'Speed', '45', '', '');
});

test('Esc keeps what was drawn, as LINE does; one point alone makes nothing', async () => {
  const p = await commandPage({ objects: [hills()] });
  await p.type('ALIGNMENT', '100,500', '1100,500');
  await p.esc();
  assert.equal(roads(p).length, 1);
  await p.type('ALIGNMENT', '100,900', '');
  assert.equal(roads(p).length, 1);
});

test('CREATEALIGNMENTENTITIES takes a polyline with its arcs as curves, and can round the corners without one', async () => {
  const line = { id: 'L1', kind: 'line', name: 'Line 1', closed: false, points: [{ x: 0, y: 1500, z: 4 }, { x: 600, y: 1500, z: 4 }, { x: 1200, y: 1900, z: 4 }] };
  const p = await commandPage({ objects: [hills(), line] });
  await p.type('CREATEALIGNMENTENTITIES');
  await p.on('obj:L1', 300, 1500);
  await p.type('', 'Yes', '300', 'No');
  const [a] = roads(p);
  assert.ok(a, JSON.stringify(p.lines.slice(-6)));
  assert.equal(a.points[1].radius, 300);
  assert.equal(a.points[0].z, null, 'its points have no elevation: that is its profile');
  assert.ok(p.object('L1'), 'the polyline stays when it is not erased');
  await p.type('U');
  assert.equal(roads(p).length, 0);
});

test('REVERSEALIGNMENTDIRECTION and REVERSE turn it round with its profile', async () => {
  for (const words of [['REVERSEALIGNMENTDIRECTION'], ['REVERSE']]) {
    const p = await commandPage({ objects: [road({ start: 1000, profile: [{ s: 1000, z: 100 }, { s: 1400, z: 110, length: 200 }, { s: 1000 + layoutOf(road()).length, z: 104 }] })], selection: ['obj:AL1'] });
    const L = layoutOf(road());
    await p.type(...words, ...(words[0] === 'REVERSE' ? [''] : []));
    const a = p.object('AL1');
    assert.deepEqual(a.points.map((q) => q.x), [1900, 1500, 900, 100]);
    assert.ok(near(a.profile[0].z, 104) && near(a.profile[1].z, 110) && near(a.profile[2].z, 100));
    assert.ok(near(a.profile[1].s, 1000 + L.length - 400, 0.01), `${a.profile[1].s}`);
  }
});

test('OFFSET beside an alignment and EXPLODE give polylines with true arcs', async () => {
  const p = await commandPage({ objects: [road()] });
  await p.type('OFFSET', '12');
  await p.on('obj:AL1', 300, 500);
  await p.at(300, 480);
  await p.type('');
  const edge = p.objects().find((o) => o.kind === 'line');
  assert.ok(edge, JSON.stringify(p.lines.slice(-4)));
  const L = layoutOf(road());
  for (const q of edge.points) { const n = nearestOn(L, q); assert.ok(near(n.offset, 12, 0.01), `${n.offset} at ${q.x},${q.y}`); }
  assert.equal(edge.points.filter((q) => q.bulge).length, 2, 'its curves are arcs');
  await p.type('EXPLODE');
  await p.on('obj:AL1', 300, 500);
  await p.type('');
  assert.equal(p.object('AL1'), undefined);
  const plain = p.objects().filter((o) => o.kind === 'line');
  assert.equal(plain.length, 2);
  assert.equal(plain[1].points.length, 6);
  await p.type('U');
  assert.ok(p.object('AL1'));
});

test('STATIONOFFSET reads a place beside it, and \'SO gives a point from a station and an offset', async () => {
  const p = await commandPage({ objects: [hills(), road({ start: 1000, profile: [{ s: 1000, z: 100 }, { s: 2000, z: 110 }] })] });
  let n = p.lines.length;
  await p.type('STATIONOFFSET', '500,480', '50,500', '');
  const said = p.lines.slice(n).map(([, t]) => t);
  assert.ok(said.some((t) => /^Station 14\+00\.00 {3}Offset 20\.00 ft right {3}Finished 104\.00 {3}Ground at the point \d+\.\d\d$/.test(t)), said.join('\n'));
  assert.ok(said.some((t) => /past the start/.test(t)));
  n = p.lines.length;
  await p.type('LINE', "'SO", '14+00', '-20', "'SO", '99+00', '15+00', '0', '');
  const line = p.objects().find((o) => o.kind === 'line');
  assert.ok(near(line.points[0].x, 500) && near(line.points[0].y, 520), JSON.stringify(line.points));
  assert.ok(near(line.points[1].x, 600) && near(line.points[1].y, 500));
  assert.ok(errors(p, n).some((t) => /Enter a station from 10\+00\.00 to \d+\+\d\d\.\d\d/.test(t)));
  // With no alignment it says what draws one, and the line's prompt goes on.
  const q = await commandPage();
  await q.type('LINE', "'SO", '0,0', '10,0', '');
  assert.match(errors(q)[0], /CREATEALIGNMENTLAYOUT/);
  assert.equal(q.objects().length, 1);
});

test('CREATEPROFILELAYOUT fits, draws and removes a profile', async () => {
  const p = await commandPage({ objects: [hills(), road()] });
  await p.type('CREATEPROFILELAYOUT', 'Fit');
  const fit = p.object('AL1').profile;
  assert.ok(fit.length >= 3, `${fit.length} PVIs`);
  assert.ok(Math.abs(profileOf(fit).steepest) <= 6);
  assert.deepEqual(errors(p), []);
  await p.type('U');
  assert.deepEqual(p.object('AL1').profile, []);
  await p.type('PROFILELAYOUT', 'Points', '0+00', '100', '8+00', '108', '16+00', '104', '');
  const drawn = p.object('AL1').profile;
  assert.deepEqual(drawn.map((q) => [q.s, q.z]), [[0, 100], [800, 108], [1600, 104]]);
  assert.equal(drawn[1].length, 200, 'the shortest usual curve, for a change of 1.5 percent');
  await p.type('PROFILELAYOUT', 'Remove');
  assert.deepEqual(p.object('AL1').profile, []);
  // With no ground there is nothing to fit to.
  const q = await commandPage({ objects: [road()] });
  await q.type('CREATEPROFILELAYOUT', 'Fit');
  assert.match(errors(q).join('\n'), /no existing ground|surface/i);
});
