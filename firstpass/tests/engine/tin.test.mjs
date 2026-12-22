// The triangulated surface maths (public/js/engine/tin.js): Delaunay triangles that are right on small known cases,
// exact on a plane, robust to duplicate, near-duplicate and collinear points, deterministic, never throwing, and the
// level, contours and measures read off them. The time budget is in tests/speed/tin.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triangulate, spans, sample, sampler, contours, boundary, surfaceMeasures, volumeAbove, MERGE_FT } from '../../public/js/engine/tin.js';
import { rng } from './helpers.mjs';

const X0 = 6638894.89, Y0 = 1987310.58;   // the sample site, zone 2 state plane feet
const P = (x, y, z = 0) => ({ x: X0 + x, y: Y0 + y, z });
const triangles = (m) => { const out = []; for (let i = 0; i < m.tris.length; i += 3) out.push([m.tris[i], m.tris[i + 1], m.tris[i + 2]]); return out; };
const area2 = (m, [a, b, c]) => {
  const A = m.pts[a], B = m.pts[b], C = m.pts[c];
  return (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
};
const grid = (nx, ny, step, f) => {
  const pts = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) pts.push(P(i * step, j * step, f(i * step, j * step)));
  return pts;
};

/** Every triangle counterclockwise and not flat, every edge in at most two triangles, the triangles tile the hull. */
function assertValid(m, label = '') {
  const seen = new Map();
  for (const t of triangles(m)) {
    assert.ok(area2(m, t) > 0, `${label} triangle ${t} is not counterclockwise`);
    assert.equal(new Set(t).size, 3, `${label} triangle ${t} repeats a point`);
    for (let k = 0; k < 3; k++) {
      const key = `${t[k]}>${t[(k + 1) % 3]}`;
      assert.ok(!seen.has(key), `${label} edge ${key} is used twice the same way`);
      seen.set(key, true);
    }
  }
  // The outer edge is one counterclockwise loop whose area equals the triangles' area.
  const loops = boundary(m);
  assert.equal(loops.length, 1, `${label} one outer loop`);
  let hull = 0;
  const loop = loops[0];
  for (let i = 0; i < loop.length; i++) {
    const a = m.pts[loop[i]], b = m.pts[loop[(i + 1) % loop.length]];
    hull += (a.x - X0) * (b.y - Y0) - (b.x - X0) * (a.y - Y0);
  }
  const sum = triangles(m).reduce((s, t) => s + area2(m, t), 0);
  assert.ok(Math.abs(hull - sum) <= 1e-6 * Math.max(1, Math.abs(sum)), `${label} the outer loop's area ${hull / 2} is the triangles' ${sum / 2}`);
}

/** No point strictly inside any checked triangle's circumcircle (Delaunay), within a relative tolerance. */
function assertDelaunay(m, every = 1, label = '') {
  const tris = triangles(m);
  const used = [...new Set(m.tris)];
  for (let n = 0; n < tris.length; n += every) {
    const [a, b, c] = tris[n].map((i) => ({ x: m.pts[i].x - X0, y: m.pts[i].y - Y0 }));
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    const ux = ((a.x ** 2 + a.y ** 2) * (b.y - c.y) + (b.x ** 2 + b.y ** 2) * (c.y - a.y) + (c.x ** 2 + c.y ** 2) * (a.y - b.y)) / d;
    const uy = ((a.x ** 2 + a.y ** 2) * (c.x - b.x) + (b.x ** 2 + b.y ** 2) * (a.x - c.x) + (c.x ** 2 + c.y ** 2) * (b.x - a.x)) / d;
    const r = Math.hypot(a.x - ux, a.y - uy);
    for (const i of used) {
      if (tris[n].includes(i)) continue;
      const q = m.pts[i];
      assert.ok(Math.hypot(q.x - X0 - ux, q.y - Y0 - uy) >= r * (1 - 1e-9), `${label} point ${i} is inside the circle of triangle ${tris[n]}`);
    }
  }
}

test('small known cases: one triangle, a square, a square with its middle, all counterclockwise', () => {
  const one = triangulate([P(0, 0), P(0, 10), P(10, 0)]);
  assert.equal(one.tris.length, 3);
  assert.ok(area2(one, triangles(one)[0]) > 0);
  assert.deepEqual(one.unused, []);

  const sq = triangulate([P(0, 0), P(10, 0), P(10, 10), P(0, 10)]);
  assert.equal(sq.tris.length, 6);
  assertValid(sq, 'square');

  const mid = triangulate([P(0, 0), P(10, 0), P(10, 10), P(0, 10), P(5, 5)]);
  assert.equal(mid.tris.length, 12);
  for (const t of triangles(mid)) assert.ok(t.includes(4), 'every triangle meets the middle point');
  assertValid(mid, 'square with its middle');

  // A thin triangle stays one triangle; a point on an edge splits it.
  const edge = triangulate([P(0, 0), P(10, 0), P(5, 8), P(5, 0)]);
  assert.equal(edge.tris.length, 6);
  assertValid(edge, 'point on the long edge');
});

test('the copy of the points keeps their order, so a triangle\'s index is the object\'s point number', () => {
  const input = [P(0, 0, 1), P(10, 0, 2), P(0, 10, 3)];
  const m = triangulate(input);
  assert.deepEqual(m.pts, input);
  assert.notEqual(m.pts[0], input[0], 'a copy, not the same objects');
  assert.deepEqual([...m.tris].sort(), [0, 1, 2]);
});

test('a grid on a known plane: every sample and every contour point is on the plane', () => {
  // Falls 1 in 32 to the east and rises 1 in 64 to the north, from level 100 at the south west corner (slopes a power of
  // two, so every grid level is exact and some lie exactly on a contour level).
  const plane = (x, y) => 100 - x / 32 + y / 64;
  const pts = grid(21, 21, 10, plane);
  const m = triangulate(pts);
  assert.equal(m.tris.length / 3, 2 * 20 * 20);
  assertValid(m, 'grid');
  assertDelaunay(m, 1, 'grid');
  const rand = rng(11);
  const at = sampler(m);
  for (let i = 0; i < 400; i++) {
    const x = rand() * 200, y = rand() * 200;
    const z = at(X0 + x, Y0 + y);
    assert.ok(Math.abs(z - plane(x, y)) < 1e-9, `sample at ${x}, ${y}: ${z}`);
  }
  for (const p of pts) assert.equal(sample(m, p.x, p.y), p.z);
  assert.equal(sample(m, X0 + 100, Y0 + 100), plane(100, 100));
  assert.equal(sample(m, X0 - 1, Y0 + 100), null, 'outside to the west');
  assert.equal(sample(m, X0 + 100, Y0 + 200.5), null, 'outside to the north');
  assert.equal(sample(m, X0 + 200, Y0 + 200), plane(200, 200), 'the far corner is on the surface');

  // Levels 94 to 103 run straight across: each line is open, crosses the whole grid and lies on the plane.
  const lines = contours(m, 1);
  assert.deepEqual(lines.map((c) => c.z), [94, 95, 96, 97, 98, 99, 100, 101, 102, 103]);
  for (const c of lines) {
    assert.equal(c.closed, false);
    for (const q of c.pts) {
      assert.equal(q.z, c.z);
      assert.ok(Math.abs(plane(q.x - X0, q.y - Y0) - c.z) < 1e-9, `contour ${c.z} at ${q.x - X0}, ${q.y - Y0}`);
    }
    const ends = [c.pts[0], c.pts[c.pts.length - 1]];
    for (const e of ends) {
      const ex = e.x - X0, ey = e.y - Y0;
      assert.ok(Math.min(ex, ey, 200 - ex, 200 - ey) < 1e-9, 'each end is on the edge of the grid');
    }
    // Higher ground on the left: a step to the left of the line's direction is higher.
    const [a, b] = c.pts;
    const lx = -(b.y - a.y), ly = b.x - a.x, len = Math.hypot(lx, ly);
    const mx = (a.x + b.x) / 2 - X0, my = (a.y + b.y) / 2 - Y0;
    assert.ok(plane(mx + lx / len * 0.1, my + ly / len * 0.1) > c.z);
  }
});

test('duplicate and near-duplicate points are left out, the earlier one kept, and the triangles do not change', () => {
  const base = grid(6, 6, 10, (x, y) => x + y);
  const clean = triangulate(base);
  const extra = [...base, { ...base[7] }, { ...base[14], z: 999 }, P(10 + MERGE_FT / 3, 10 - MERGE_FT / 3, 5), base[0]];
  const m = triangulate(extra);
  assert.deepEqual(m.unused, [36, 37, 38, 39]);
  assert.deepEqual(m.tris, clean.tris, 'the same triangles on the first 36 points');
  assert.equal(sample(m, base[14].x, base[14].y), base[14].z, 'the first level is kept, not the duplicate\'s 999');
  // Points apart by more than MERGE_FT are kept, even this close.
  const near = triangulate([P(0, 0), P(10, 0), P(0, 10), P(MERGE_FT * 2, 0), P(10, 10)]);
  assert.deepEqual(near.unused, []);
  assertValid(near, 'near but apart');
});

test('collinear points: all on one line give no triangles; on an edge they join in', () => {
  const line = Array.from({ length: 12 }, (_, i) => P(i * 3, i * 1.5, i));
  const m = triangulate(line);
  assert.deepEqual(m.tris, []);
  assert.equal(m.unused.length, 12);
  assert.deepEqual(boundary(m), []);
  assert.equal(sample(m, X0, Y0), null);
  assert.deepEqual(contours(m, 1), []);
  // Collinear first, then one off the line: every point is used and the fan is valid.
  const fan = triangulate([...line, P(0, 30, 0)]);
  assert.deepEqual(fan.unused, []);
  assertValid(fan, 'fan');
  assertDelaunay(fan, 1, 'fan');
  // The edges of a grid are long collinear runs on the hull.
  const g = triangulate(grid(30, 3, 5, () => 0));
  assert.deepEqual(g.unused, []);
  assertValid(g, 'thin grid');
});

test('the same points in the same order always give the same triangles', () => {
  const rand = rng(5);
  const pts = Array.from({ length: 800 }, () => P(rand() * 500, rand() * 300, rand() * 10));
  const a = triangulate(pts), b = triangulate(JSON.parse(JSON.stringify(pts)));
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('random points: valid, every point used, the empty circle property holds', () => {
  for (const [seed, n, w, h] of [[1, 2000, 1000, 1000], [2, 500, 5000, 20], [3, 300, 5, 5], [4, 1500, 52800, 52800]]) {
    const rand = rng(seed);
    const pts = Array.from({ length: n }, () => P(rand() * w, rand() * h, rand() * 50));
    const m = triangulate(pts);
    assert.deepEqual(m.unused, [], `seed ${seed}`);
    assertValid(m, `seed ${seed}`);
    assertDelaunay(m, 7, `seed ${seed}`);
    const hullCount = boundary(m)[0].length;
    assert.equal(m.tris.length / 3, 2 * n - hullCount - 2, 'Euler: triangles = 2n - hull - 2');
  }
});

test('cocircular and integer points (a rotated grid, a circle with its center) stay valid', () => {
  const ring = Array.from({ length: 64 }, (_, i) => P(100 * Math.cos(i * Math.PI / 32), 100 * Math.sin(i * Math.PI / 32), i));
  const m = triangulate([P(0, 0, 5), ...ring]);
  assertValid(m, 'ring');
  assert.deepEqual(m.unused, []);
  const rot = [];
  for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) rot.push(P(i * 7 - j * 7, i * 7 + j * 7, 0));
  const r = triangulate(rot);
  assertValid(r, 'rotated grid');
  assertDelaunay(r, 1, 'rotated grid');
});

test('bad input never throws: junk is left out and listed', () => {
  for (const junk of [undefined, null, 3, 'points', {}, [], [null], [1, 2, 3], [{ x: 'a', y: 1, z: 1 }], [P(0, 0), P(1, 1)]]) {
    const m = triangulate(junk);
    assert.deepEqual(m.tris, []);
    assert.equal(sample(m, X0, Y0), null);
    assert.deepEqual(contours(m, 1), []);
    assert.equal(surfaceMeasures(m).triangles, 0);
    assert.equal(volumeAbove(m, 0), 0);
  }
  const m = triangulate([P(0, 0), { x: NaN, y: 0, z: 0 }, P(10, 0), { x: 1, y: 2 }, P(0, 10), null, { x: Infinity, y: 1, z: 1 }]);
  assert.deepEqual(m.unused, [1, 3, 5, 6]);
  assert.equal(m.tris.length, 3);
  assert.deepEqual(m.pts[1], { x: null, y: 0, z: 0 });
  assert.deepEqual(m.pts[5], { x: null, y: null, z: null });
  assert.deepEqual(contours(m, 0), []);
  assert.deepEqual(contours(m, -1), []);
  assert.deepEqual(contours(m, NaN), []);
  assert.equal(sample(m, 'x', 1), null);
});

test('state plane coordinates keep their precision: a 1 ft square at 6.6 million feet, points 0.002 ft apart', () => {
  const m = triangulate([P(0, 0, 1), P(1, 0, 2), P(1, 1, 3), P(0, 1, 4), P(0.5, 0.5, 2.5), P(0.502, 0.5, 2.6)]);
  assert.deepEqual(m.unused, []);
  assertValid(m, 'small');
  assertDelaunay(m, 1, 'small');
});

test('contours around a mound close on themselves; a vertex exactly on a level adds no stray points', () => {
  // A cone 10 ft high, radius 100 ft, on a 5 ft grid.
  const cone = (x, y) => Math.max(0, 10 - Math.hypot(x - 100, y - 100) / 10);
  const m = triangulate(grid(41, 41, 5, cone));
  const lines = contours(m, 2);
  assert.deepEqual([...new Set(lines.map((c) => c.z))], [2, 4, 6, 8, 10].filter((z) => z < 10));
  for (const c of lines) {
    assert.equal(c.closed, true, `level ${c.z} closes`);
    for (let i = 1; i < c.pts.length; i++) assert.ok(c.pts[i].x !== c.pts[i - 1].x || c.pts[i].y !== c.pts[i - 1].y, 'no repeated point');
    const rad = c.pts.map((q) => Math.hypot(q.x - X0 - 100, q.y - Y0 - 100));
    const want = (10 - c.z) * 10;
    assert.ok(Math.max(...rad) <= want + 1e-6 && Math.min(...rad) >= want - 1.5, `level ${c.z} at about ${want} ft`);
    // Higher ground on the left: the loop runs clockwise round the top.
    let a = 0;
    for (let i = 0; i < c.pts.length; i++) {
      const p = c.pts[i], q = c.pts[(i + 1) % c.pts.length];
      a += (p.x - X0) * (q.y - Y0) - (q.x - X0) * (p.y - Y0);
    }
    assert.ok(a > 0, 'counterclockwise with the top inside, so the top is on the left');
  }
});

test('measures: plan and surface area, lowest, highest, steepest slope and volume above a level', () => {
  // z = x / 100 on a 100 ft square: plan 10,000 sq ft; slope 1%; volume above 0 is 5,000 cu ft; above 0.5 is 1,250.
  const m = triangulate(grid(11, 11, 10, (x) => x / 100));
  const s = surfaceMeasures(m);
  assert.equal(s.triangles, 200);
  assert.equal(s.points, 121);
  assert.ok(Math.abs(s.planArea - 10000) < 1e-6);
  assert.ok(Math.abs(s.surfaceArea - 10000 * Math.hypot(1, 0.01)) < 1e-6);
  assert.equal(s.lowest, 0);
  assert.equal(s.highest, 1);
  assert.ok(Math.abs(s.steepest - 0.01) < 1e-12);
  assert.ok(Math.abs(volumeAbove(m, 0) - 5000) < 1e-6);
  assert.ok(Math.abs(volumeAbove(m, 0.5) - 1250) < 1e-6);
  assert.ok(Math.abs(volumeAbove(m, -2) - 25000) < 1e-6);
  assert.equal(volumeAbove(m, 1), 0);
  // A pyramid 30 ft high on a 60 ft square: a third of its box.
  const pyr = triangulate([P(0, 0, 0), P(60, 0, 0), P(60, 60, 0), P(0, 60, 0), P(30, 30, 30)]);
  assert.ok(Math.abs(volumeAbove(pyr, 0) - 60 * 60 * 30 / 3) < 1e-6);
  assert.ok(Math.abs(volumeAbove(pyr, 15) - 30 * 30 * 15 / 3) < 1e-6, 'the top half: an eighth');
  assert.ok(Math.abs(surfaceMeasures(pyr).steepest - 1) < 1e-12);
});

test('spans tells a real surface from points on one line without triangulating, and never says yes to one that has no triangle', () => {
  const at = (...xy) => xy.map(([x, y]) => ({ x: 6300000 + x, y: 1900000 + y, z: 0 }));
  assert.equal(spans(at([0, 0], [100, 0], [50, 40])), true);
  assert.equal(spans(at([0, 0], [100, 0], [50, 0])), false);
  assert.equal(spans(at([5, 5], [5, 5], [5, 5])), false);
  const next = rng(11);
  for (let i = 0; i < 200; i++) {
    const thin = i % 2 ? 1 : 10 ** -(1 + next() * 4), pts = at(...Array.from({ length: 3 + Math.floor(next() * 6) }, () => { const t = next() * 500; return [t, t * 0.3 + next() * thin]; }));
    if (spans(pts)) assert.ok(triangulate(pts).tris.length, JSON.stringify(pts));
  }
});
