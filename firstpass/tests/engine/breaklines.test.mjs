// Tests for breaklines (public/js/engine/breaklines.js): the lines asked for become edges, the triangles still cover the
// same ground once, and a boundary takes away what is outside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triangulate } from '../../public/js/engine/tin.js';
import { withBreaklines, insideOf, isInside } from '../../public/js/engine/breaklines.js';
import { rng } from './helpers.mjs';

const has = (tris, a, b) => { for (let t = 0; t < tris.length; t += 3) for (let e = 0; e < 3; e++) { const p = tris[t + e], q = tris[t + ((e + 1) % 3)]; if ((p === a && q === b) || (p === b && q === a)) return true; } return false; };
const area = ({ pts, tris }) => { let s = 0; for (let t = 0; t < tris.length; t += 3) { const [a, b, c] = [pts[tris[t]], pts[tris[t + 1]], pts[tris[t + 2]]]; const d = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); assert.ok(d > 0, 'a triangle is flat or turned over'); s += d / 2; } return s; };

test('a line across a grid of points becomes edges, split at the points it runs through', () => {
  const pts = [];
  for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) pts.push({ x: 6000000 + i * 10, y: 2000000 + j * 10, z: i + j });
  const at = (i, j) => j * 9 + i, mesh = triangulate(pts), was = area(mesh);
  const m = withBreaklines(mesh, [[at(0, 0), at(8, 4)], [at(8, 0), at(1, 7)], [at(0, 8), at(7, 7)]]);
  // The first line meets a point at (2, 1), (4, 2) and (6, 3); the second crosses it at (5.33, 2.67), away from every point.
  for (const [a, b] of [[0, 2], [2, 4], [4, 6], [6, 8]]) assert.ok(has(m.tris, at(a, a / 2), at(b, b / 2)), `${a} to ${b}`);
  assert.equal(m.missing.length, 1, 'the line that crosses the first one is said to be missing');
  assert.ok(has(m.tris, at(0, 8), at(7, 7)));
  assert.ok(Math.abs(area(m) - was) < 1e-6);
  assert.equal(m.tris.length, mesh.tris.length);
});

test('random points with random lines that do not cross: every one is kept, and the ground is covered once', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const r = rng(seed), pts = Array.from({ length: 300 }, () => ({ x: 1000 + 400 * r(), y: 5000 + 300 * r(), z: 10 * r() }));
    // Rings round the middle never cross one another.
    const runs = [40, 80, 120].map((R) => Array.from({ length: 24 }, (_, k) => { const a = (k / 24) * 2 * Math.PI; pts.push({ x: 1200 + R * Math.cos(a), y: 5150 + R * Math.sin(a), z: R / 10 }); return pts.length - 1; })).map((l) => [...l, l[0]]);
    const mesh = triangulate(pts), m = withBreaklines(mesh, runs);
    assert.deepEqual(m.missing, []);
    for (const run of runs) for (let i = 1; i < run.length; i++) assert.ok(has(m.tris, run[i - 1], run[i]), `seed ${seed}, ${run[i - 1]} to ${run[i]}`);
    assert.ok(Math.abs(area(m) - area(mesh)) < 1e-6 * area(mesh));
    // Inside the largest ring and outside the smallest: the area of a ring of 24 sides.
    const inner = insideOf(m, [runs[2], runs[0]].map((l) => l.slice(0, -1).map((i) => m.pts[i]))), poly = (R) => 12 * R * R * Math.sin(Math.PI / 12);
    assert.ok(Math.abs(area(inner) - (poly(120) - poly(40))) < 1, `${area(inner)}`);
  }
});

test('thin curbs: two lines half a foot apart, points 10 ft apart along them, stay two lines', () => {
  const pts = [], a = [], b = [];
  for (let k = 0; k <= 20; k++) { const x = k * 10, y = 3 * Math.sin(k / 3); a.push(pts.push({ x, y, z: 0 }) - 1); b.push(pts.push({ x: x + 3, y: y + 0.5, z: 0.5 }) - 1); }
  for (let k = 0; k < 40; k++) pts.push({ x: 5 * k + 1, y: (k % 2 ? 12 : -12) + (k % 5), z: 0 });
  const m = withBreaklines(triangulate(pts), [a, b]);
  assert.deepEqual(m.missing, []);
  for (const run of [a, b]) for (let i = 1; i < run.length; i++) assert.ok(has(m.tris, run[i - 1], run[i]));
  area(m);
});

test('a place inside a loop, and nothing at all', () => {
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  assert.ok(isInside(sq, 5, 5)); assert.ok(!isInside(sq, 15, 5)); assert.ok(!isInside(sq, -1, 5));
  const none = withBreaklines(triangulate([{ x: 0, y: 0, z: 0 }]), [[0, 0]]);
  assert.deepEqual(none.tris, []);
});
