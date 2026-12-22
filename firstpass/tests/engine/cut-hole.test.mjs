// The hole cut in a surface along a closed line (public/js/engine/cut-hole.js), for the 3D view's ground under the
// roundabout: what is taken out is exactly what lies inside the line, everything else keeps its height, its own points
// keep their numbers, every triangle still faces up, on fine and coarse ground, with the line inside one triangle,
// through corners and along edges; a line at another height joins the surface only where it is close to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cutHole } from '../../public/js/engine/cut-hole.js';
import { triangulate, sampler, surfaceMeasures } from '../../public/js/engine/tin.js';
import { isInside } from '../../public/js/engine/breaklines.js';
import { rng } from './helpers.mjs';

const X = 6638900, Y = 1987300;
const ground = (n, step, f) => { const pts = []; for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) pts.push({ x: X + i * step, y: Y + j * step, z: f(i * step, j * step) }); return triangulate(pts); };
const hill = (x, y) => Math.round((300 + 0.03 * x - 0.02 * y + Math.sin(x / 60) * 2) * 100) / 100;
const areaOf = (loop) => Math.abs(loop.reduce((s, p, i) => { const q = loop[(i + 1) % loop.length]; return s + (p.x - X) * (q.y - Y) - (q.x - X) * (p.y - Y); }, 0) / 2);
const star = (r1, r2, n, at) => Array.from({ length: n }, (_, k) => { const a = (k / n) * 2 * Math.PI, r = k % 2 ? r1 : r2, x = X + Math.round(r * Math.cos(a) * 1000) / 1000, y = Y + Math.round(r * Math.sin(a) * 1000) / 1000; return at ? { x, y, z: at(x, y) } : { x, y }; });

test('what lies inside the line goes, and everything else stays as it was', () => {
  const rnd = rng(5);
  for (const [n, step] of [[10, 25], [3, 90], [1, 260], [25, 9]]) {
    const mesh = ground(n, step, hill), at = sampler(mesh), before = JSON.stringify(mesh);
    for (const loop of [star(60, 110, 24), star(33.3, 33.3, 90), star(80, 140, 6)]) {   // no heights: the surface's own
      const h = cutHole(mesh, loop), now = sampler(h);
      assert.ok(Math.abs(surfaceMeasures(mesh).planArea - surfaceMeasures(h).planArea - areaOf(loop)) < 0.6, 'the area of the hole');
      for (let k = 0; k < mesh.pts.length; k++) assert.equal(h.pts[k], mesh.pts[k], 'its own points, by their own numbers');
      for (let t = 0; t < h.tris.length; t += 3) { const [a, b, c] = [0, 1, 2].map((q) => h.pts[h.tris[t + q]]); assert.ok((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0, 'faces up'); }
      for (let k = 0; k < 400; k++) {
        const x = X + (rnd() * 2 - 1) * n * step * 0.99, y = Y + (rnd() * 2 - 1) * n * step * 0.99, z = now(x, y);
        if (isInside(loop, x, y)) assert.ok(z === null || near(loop, x, y), 'nothing inside'); else if (z !== null) assert.ok(Math.abs(z - at(x, y)) < 0.02, `${z} where it was ${at(x, y)}`); else assert.ok(near(loop, x, y), 'nothing missing outside');
      }
    }
    assert.equal(JSON.stringify(mesh), before, 'the surface it was given is not changed');
  }
});
const near = (loop, x, y) => loop.some((p, i) => { const q = loop[(i + 1) % loop.length], dx = q.x - p.x, dy = q.y - p.y, t = Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy))); return Math.hypot(p.x + dx * t - x, p.y + dy * t - y) < 0.01; });

test('a line through corners and along edges of the triangles, one right round the surface, and one beside it', () => {
  const mesh = ground(4, 20, () => 10), box = (r) => [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => ({ x: X + x, y: Y + y, z: 10 }));
  const h = cutHole(mesh, box(40));
  assert.ok(Math.abs(surfaceMeasures(h).planArea - (160 * 160 - 80 * 80)) < 1e-6);
  assert.equal(cutHole(mesh, box(500)).tris.length, 0, 'all of it is inside');
  const beside = box(10).map((p) => ({ ...p, x: p.x + 900 }));
  assert.deepEqual(cutHole(mesh, beside).tris, mesh.tris);
  assert.deepEqual(cutHole(mesh, []).tris, mesh.tris, 'no line, no hole');
  assert.deepEqual(cutHole({ pts: [], tris: [] }, box(10)).tris, []);
});

test('along the line the ground meets it where it is close, and keeps its own height where it is not', () => {
  const mesh = ground(5, 30, () => 100), loop = (z) => star(50, 50, 40, () => z);
  const edge = (h) => h.pts.slice(mesh.pts.length).map((p) => p.z);
  assert.ok(edge(cutHole(mesh, loop(100.2))).every((z) => Math.abs(z - 100.2) < 1e-6));
  assert.ok(edge(cutHole(mesh, loop(108))).every((z) => Math.abs(z - 100) < 1e-6));
});
