// The Profile window's numbers: how a road seen from the side is framed, zoomed and panned, what is under the cursor,
// how far a PVI and a vertical curve can go beside their neighbors, and a leg of the roundabout as a profile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roundStep, scaleOf, frameOf, zoomBox, panBox, hitProfile, PAD, STRETCH } from '../../public/js/draw/profile-chart.js';
import { movedPvi, curveRoom, legProfile } from '../../public/js/ui/profile-view.js';
import { profileOf, levelAt } from '../../public/js/engine/profile.js';
import { evaluate } from '../../public/js/engine/index.js';
import { defaultRoundabout } from '../../public/js/engine/roundabout/model.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const PVIS = [{ s: 0, z: 100 }, { s: 400, z: 112, length: 300 }, { s: 900, z: 104, length: 200 }, { s: 1200, z: 107 }];

test('the whole profile is in view, stretched upward by a round number', () => {
  const box = frameOf({ start: 0, end: 1200, low: 100, high: 112 }, 800, 260), S = scaleOf(box, 800, 260);
  assert.ok(STRETCH.some((k) => Math.abs(k - S.stretch) < 1e-6), `${S.stretch} times`);
  assert.ok(S.x(0) >= PAD.left && S.x(1200) <= 800 - PAD.right);
  assert.ok(S.y(112) >= PAD.top && S.y(100) <= 260 - PAD.bottom);
  near(S.s(S.x(333)), 333); near(S.z(S.y(107.25)), 107.25);
  // A flat road, and one with nothing under it, still make a frame.
  for (const q of [{ start: 0, end: 500, low: 80, high: 80 }, { start: 0, end: 0, low: 0, high: 0 }]) { const b = frameOf(q, 600, 200); assert.ok(b.s1 > b.s0 && b.z1 > b.z0 && Object.values(b).every(Number.isFinite), JSON.stringify(b)); }
});

test('the wheel zooms about the cursor and stops at the limits; a drag pans', () => {
  const box = frameOf({ start: 0, end: 1200, low: 100, high: 112 }, 800, 260), S = scaleOf(box, 800, 260), z = zoomBox(box, S, 300, 100, 2), T = scaleOf(z, 800, 260);
  near(T.s(300), S.s(300)); near(T.z(100), S.z(100));
  near(T.kx, 2 * S.kx); near(T.stretch, S.stretch);
  let b = box;
  for (let i = 0; i < 40; i++) b = zoomBox(b, scaleOf(b, 800, 260), 300, 100, 2);
  assert.ok(b.s1 - b.s0 >= 20, 'never past 20 ft across');
  const p = panBox(box, S, 50, -20), Q = scaleOf(p, 800, 260);
  near(Q.x(400), S.x(400) + 50); near(Q.y(105), S.y(105) - 20);
});

test('what is under the cursor: a curve end before its PVI, a PVI, the line, or nothing', () => {
  const P = profileOf(PVIS), S = scaleOf(frameOf({ start: 0, end: 1200, low: 100, high: 112 }, 800, 260), 800, 260), at = (s, z, dx = 0, dy = 0) => hitProfile(P, S, S.x(s) + dx, S.y(z) + dy);
  assert.deepEqual(at(400, 112, 2, 2), { what: 'pvi', i: 1 });
  assert.deepEqual(at(250, levelAt(P, 250)), { what: 'bvc', i: 1 });
  assert.deepEqual(at(1000, levelAt(P, 1000), 1, 1), { what: 'evc', i: 2 });
  assert.deepEqual(at(120, levelAt(P, 120), 0, 4), { what: 'line', i: 0 });
  assert.deepEqual(at(680, levelAt(P, 680)), { what: 'line', i: 1 });
  assert.equal(at(680, levelAt(P, 680), 0, 30), null);
  assert.equal(hitProfile(null, S, 10, 10), null);
});

test('grid lines come at 1, 2 or 5 times a power of ten', () => {
  for (const [per, px, want] of [[1, 62, 100], [0.4, 62, 50], [0.02, 24, 0.5], [0.0101, 62, 1], [3, 62, 200]]) near(roundStep(per, px), want);
});

test('a PVI stays between its neighbors with room for every curve, and a curve only as long as fits', () => {
  assert.deepEqual(movedPvi(PVIS, 1, 420, 115)[1], { s: 420, z: 115, length: 300 });
  assert.equal(movedPvi(PVIS, 1, 890, 110)[1].s, 650, '900 less half of each curve');
  assert.equal(movedPvi(PVIS, 1, -50, 110)[1].s, 150);
  assert.equal(movedPvi(PVIS, 0, -80, 99, { lo: 0, hi: 1200 })[0].s, 0, 'not off the alignment');
  assert.equal(movedPvi(PVIS, 3, 5000, 99, { lo: 0, hi: 1250 })[3].s, 1250);
  assert.deepEqual(movedPvi(PVIS, 1, 420, 115).filter((_, i) => i !== 1), PVIS.filter((_, i) => i !== 1));
  assert.equal(curveRoom(PVIS, 1), 800, 'the grade before it is the shorter one');
  assert.equal(curveRoom(PVIS, 2), 600);
  const moved = profileOf(movedPvi(PVIS, 1, 890, 110));
  assert.ok(moved.pvis[1].evc <= moved.pvis[2].bvc + 1e-6);
});

test("a leg's profile is the finished surface's, from the circle out", () => {
  const round = defaultRoundabout(), points = [], c = round.center;
  for (let j = -9; j <= 9; j++) for (let i = -9; i <= 9; i++) points.push({ x: c.x + i * 50, y: c.y + j * 50, z: 300 + 0.03 * i * 50 + 2 * Math.sin(j / 2) });
  const r = evaluate(round, {}, { objects: [{ id: 'S1', kind: 'surface', name: 'Existing Ground', points, interval: 1 }], grading: true, trucks: false });
  const L = r.grading.legs[0], got = legProfile(L);
  assert.equal(got.P.start, 0);
  near(got.P.end, L.length);
  near(levelAt(got.P, 0), L.start.z); near(levelAt(got.P, L.length), L.tie.z);
  L.profile.d.forEach((d, i) => { if (d < L.length) near(levelAt(got.P, d), L.profile.z[i], 0.02); });
  const end = got.placeAt(L.length);
  near(end.x, L.tie.x, 1e-6); near(end.y, L.tie.y, 1e-6);
  assert.equal(got.need.length, got.P.pvis.length);
  assert.equal(legProfile(null), null);
});
