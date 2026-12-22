// Finding what lies near a place in an attached drawing (public/js/engine/import/sheet-index.js): the tree of boxes gives what looking
// at every path gives, for scattered, clustered and far-flung drawings, and a path's own ends, middles and pieces.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetMaker, CLOSED, NODE } from '../../public/js/engine/import/sheet.js';
import { createSheetIndex } from '../../public/js/engine/import/sheet-index.js';
import { flatten } from '../../public/js/engine/curves.js';
import { rng } from './helpers.mjs';

const X = 6638900, Y = 1987300;

test('a window finds exactly the paths whose box meets it, however the drawing is spread', () => {
  const r = rng(7), m = sheetMaker(), a = m.layer('A'), b = m.layer('B');
  for (let i = 0; i < 3000; i++) {
    const far = i % 97 === 0 ? 1e6 : 0, x = X + far + r() * (i % 3 ? 400 : 20000), y = Y + r() * (i % 3 ? 400 : 9000), n = 1 + Math.floor(r() * 5), size = r() * (i % 11 ? 12 : 900);
    m.path(Array.from({ length: n }, () => ({ x: x + r() * size, y: y + r() * size, bulge: r() < 0.3 ? (r() - 0.5) * 4 : 0 })), i % 2 ? a : b, n === 1 ? NODE : i % 5 === 0 ? CLOSED : 0);
  }
  const s = m.done(), ix = createSheetIndex(s);
  assert.equal(ix.n, 3000);
  for (let q = 0; q < 200; q++) {
    const x0 = X - 200 + r() * 1200, y0 = Y - 200 + r() * 1200, w = r() * (q % 4 ? 60 : 3000), x1 = x0 + w, y1 = y0 + w * r();
    const want = [];
    for (let i = 0; i < ix.n; i++) { const t = ix.box(i); if (t[0] <= x1 && t[2] >= x0 && t[1] <= y1 && t[3] >= y0) want.push(i); }
    assert.deepEqual([...ix.within(x0, y0, x1, y1)], want);
  }
  // The box holds all of the path, its arcs too, and is no wider than an arc could ask for.
  for (let i = 0; i < ix.n; i += 7) {
    const at = s.p[i * 5], n = s.p[i * 5 + 1], pts = Array.from({ length: n }, (_, k) => ({ x: s.v[(at + k) * 4], y: s.v[(at + k) * 4 + 1], bulge: s.v[(at + k) * 4 + 3] })), t = ix.box(i);
    for (const p of n > 1 ? flatten(pts, (s.p[i * 5 + 3] & CLOSED) > 0).pts : pts) assert.ok(p.x >= t[0] - 1e-6 && p.x <= t[2] + 1e-6 && p.y >= t[1] - 1e-6 && p.y <= t[3] + 1e-6);
  }
  const all = ix.within(-Infinity, -Infinity, Infinity, Infinity, 5);
  assert.ok(all.length < 3000 && [...all].every((i) => { const t = ix.box(i); return t[2] - t[0] >= 5 || t[3] - t[1] >= 5 || s.p[i * 5 + 3] & NODE; }), 'small ones are left out, points are not');
});

test('the nearest path, and what of it the cursor can be held by', () => {
  const m = sheetMaker(), a = m.layer('ROW'), b = m.layer('EP');
  m.path([{ x: 0, y: 0, z: 10 }, { x: 100, y: 0, z: 12 }, { x: 100, y: 50 }], a);
  m.path([{ x: 0, y: 5, bulge: 1 }, { x: 20, y: 5 }], b);
  m.path([{ x: 60, y: 20, z: 3 }], b, NODE);
  const s = m.done(), ix = createSheetIndex(s);
  assert.equal(ix.nearest(50, 0.6, 1).i, 0);
  assert.equal(ix.nearest(50, 3, 1), null);
  assert.equal(ix.nearest(10, -4.6, 1).i, 1, 'on the arc, which runs below its ends');
  assert.equal(ix.nearest(60.4, 20, 1).i, 2);
  assert.equal(ix.nearest(50, 0.6, 1, (l) => l === b), null, 'a layer that is off is not there');
  const it = ix.item(0), arc = ix.item(1);
  assert.deepEqual(it.snaps.map((q) => [q.kind, q.x, q.y, q.z]), [['end', 0, 0, 10], ['end', 100, 0, 12], ['end', 100, 50, null], ['mid', 50, 0, 11], ['mid', 100, 25, null]]);
  assert.deepEqual(arc.snaps.map((q) => q.kind), ['end', 'end', 'mid', 'center']);
  assert.ok(Math.hypot(arc.snaps[2].x - 10, arc.snaps[2].y + 5) < 1e-9 && Math.hypot(arc.snaps[3].x - 10, arc.snaps[3].y - 5) < 1e-9);
  assert.equal(arc.segs[0].type, 'arc');
  const none = createSheetIndex(sheetMaker().done());
  assert.deepEqual([none.n, none.within(0, 0, 1, 1).length, none.nearest(0, 0, 9)], [0, 0, null]);
});
