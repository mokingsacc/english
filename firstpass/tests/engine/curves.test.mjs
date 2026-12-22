// Arcs, circles and texts, layers, and the moves that turn, scale and mirror them (engine/curves.js, kinds/arc.js,
// circle.js, text.js, layers.js, transform.js): checked against plain geometry worked out here a second way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bulgeArc, arcAt, arcThrough, bulgeThrough, flatten, segmentsOf, segLength, arcBulge, FLAT_FT } from '../../public/js/engine/curves.js';
import { validateObject, shapeOf, measuresOf, gripsOf, boundsOf, snapsOf, typeNameOf, setPath, getPath, kindOf, objectWith } from '../../public/js/engine/objects.js';
import { moveBy, rotateAbout, scaleAbout, mirrorAcross, transformed } from '../../public/js/engine/transform.js';
import { layersOf, layerNamed, layerOf, colorHex, colorName, parseColor, cleanLayer, defaultLayer } from '../../public/js/engine/layers.js';

const near = (a, b, tol = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} against ${b}`);
const nearPt = (p, q, tol = 1e-6, msg = '') => { near(p.x, q.x, tol, `${msg} x`); near(p.y, q.y, tol, `${msg} y`); };
const X = 6638900, Y = 1987300;
const obj = (raw) => { const v = validateObject({ name: 'x', ...raw }); assert.ok(v.ok, v.problems.join(' ')); return v.value; };
const m = (o) => Object.fromEntries(measuresOf(o).map((r) => [r.id, r.value]));

test('a bulge is the tangent of a quarter of the sweep: a half circle, a quarter turn, either way, at state plane size', () => {
  for (const [ox, oy] of [[0, 0], [X, Y]]) {
    const a = { x: ox, y: oy }, b = { x: ox + 20, y: oy };
    const half = bulgeArc(a, b, 1);
    nearPt(half.c, { x: ox + 10, y: oy }); near(half.r, 10);
    nearPt(arcAt(half, 0.5), { x: ox + 10, y: oy - 10 }, 1e-6, 'a left turn bulges to the right of the chord');
    nearPt(arcAt(half, 1), b);
    const quarter = bulgeArc(a, b, -Math.tan(Math.PI / 8));
    near(quarter.r, 10 * Math.SQRT2); near(quarter.sweep, -Math.PI / 2);
    nearPt(arcAt(quarter, 1), b);
    near(arcBulge(quarter), -Math.tan(Math.PI / 8));
  }
  assert.equal(bulgeArc({ x: 0, y: 0 }, { x: 1, y: 0 }, 0), null);
  assert.equal(bulgeArc({ x: 3, y: 4 }, { x: 3, y: 4 }, 1), null);
});

test('an arc through three points passes through them in order, and three on a line are none', () => {
  for (const pts of [[[0, 0], [10, 10], [20, 0]], [[0, 0], [10, -4], [20, 0]], [[5, 5], [-3, 2], [4, -9]], [[X, Y], [X + 100, Y + 1], [X + 200, Y]]]) {
    const [p, q, s] = pts.map(([x, y]) => ({ x, y }));
    const arc = arcThrough(p, q, s);
    nearPt(arcAt(arc, 0), p, 1e-5); nearPt(arcAt(arc, 1), s, 1e-5);
    near(Math.hypot(q.x - arc.c.x, q.y - arc.c.y), arc.r, 1e-5);
    // q is met on the way, not on the other side of the circle.
    const best = Math.min(...Array.from({ length: 2001 }, (_, i) => { const z = arcAt(arc, i / 2000); return Math.hypot(z.x - q.x, z.y - q.y); }));
    assert.ok(best < arc.r * 0.01 + 0.05, `the way misses the middle point by ${best}`);
    nearPt(arcAt(bulgeArc(p, s, bulgeThrough(p, q, s)), 0.5), arcAt(arc, 0.5), 1e-4);
  }
  assert.equal(arcThrough({ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 10 }), null);
});

test('a polyline with an arc: its flat pieces stay within a hundredth of a foot, its length, area, box, grips and snaps', () => {
  // A 100 by 40 stadium: two straight sides and two half circles of radius 20.
  const S = obj({ id: 'L1', kind: 'line', closed: true, points: [[X, Y, 10], [X + 100, Y, 10, 1], [X + 100, Y + 40, 10], [X, Y + 40, 10, 1]] });
  assert.equal(S.points[1].bulge, 1);
  assert.deepEqual(Object.keys(S.points[0]), ['x', 'y', 'z']);
  near(m(S).length, 200 + 40 * Math.PI, 1e-3);
  near(m(S).area, 4000 + 400 * Math.PI, 0.01);
  const box = boundsOf(S);
  near(box.minX, X - 20, 0.011); near(box.maxX, X + 120, 0.011); near(box.minY, Y, 1e-9); near(box.maxY, Y + 40, 1e-9);
  const { pts, seg } = flatten(S.points, true);
  assert.equal(seg.length, pts.length, 'a closed line has a piece from every point');
  for (const p of pts) if (p.x > X + 100) assert.ok(Math.abs(Math.hypot(p.x - X - 100, p.y - Y - 20) - 20) <= FLAT_FT);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (a.x > X + 100 && b.x > X + 100) assert.ok(20 - Math.hypot(mid.x - X - 100, mid.y - Y - 20) <= FLAT_FT + 1e-9);
  }
  assert.deepEqual(segmentsOf(S.points, true).map((s) => s.type), ['line', 'arc', 'line', 'arc']);
  near(segLength(segmentsOf(S.points, true)[1]), 20 * Math.PI, 1e-6);
  assert.deepEqual(gripsOf(S).map((g) => g.path), ['points.0', 'points.1', 'points.2', 'points.3', 'mid.0', 'mid.1', 'mid.2', 'mid.3']);
  nearPt(gripsOf(S)[5], { x: X + 120, y: Y + 20 });
  const kinds = snapsOf(S).map((s) => s.kind);
  assert.deepEqual([kinds.filter((k) => k === 'end').length, kinds.filter((k) => k === 'mid').length, kinds.filter((k) => k === 'center').length], [4, 4, 2]);
  assert.equal(typeNameOf(S), 'Polyline');
  assert.equal(shapeOf(S).paths[0].verts, S.points, 'the true vertices come with the flat ones, for the drawing file');
});

test('grips: a middle dragged moves its piece, an arc\'s middle bends it, a quadrant sets the radius, an arc\'s end keeps the other', () => {
  const L = obj({ id: 'L1', kind: 'line', points: [[0, 0, 1], [10, 0, 2], [10, 10, 3]] });
  const k = kindOf('line');
  assert.deepEqual(k.dragGrip(L, 'mid.0', { x: 5, y: -3, z: 9 }).points, [{ x: 0, y: -3, z: 1 }, { x: 10, y: -3, z: 2 }, { x: 10, y: 10, z: 3 }]);
  const bent = obj({ id: 'L2', kind: 'line', points: [[0, 0, null, 1], [20, 0]] });
  const wider = { ...bent, ...k.dragGrip(bent, 'mid.0', { x: 10, y: -4, z: null }) };
  nearPt(gripsOf(wider)[2], { x: 10, y: -4 }, 1e-5);
  const C = obj({ id: 'C1', kind: 'circle', center: [5, 5, null], radius: 10 });
  assert.deepEqual(kindOf('circle').dragGrip(C, gripsOf(C).find((g) => g.virtual).path, { x: 5, y: 30, z: null }), { radius: 25 });
  const A = obj({ id: 'A1', kind: 'arc', center: { x: 0, y: 0 }, radius: 10, start: 0, end: 90 });
  const B = { ...A, ...kindOf('arc').dragGrip(A, 'to.0', { x: -12, y: 1, z: null }) };
  nearPt(gripsOf(B)[0], { x: 10, y: 0 }, 2e-3); nearPt(gripsOf(B)[2], { x: -12, y: 1 }, 2e-3);
  assert.deepEqual(kindOf('arc').dragGrip(A, 'mid.0', { x: 5, y: 5, z: null }), {}, 'three points on a line make no arc, so it stays');
});

test('a circle and an arc: shape, measures and snaps', () => {
  const C = obj({ id: 'C1', kind: 'circle', center: { x: X, y: Y, z: 50 }, radius: 65 });
  assert.equal(m(C).radius, 65);
  near(m(C).area, Math.PI * 65 * 65, 0.01);
  assert.equal(shapeOf(C).paths[0].closed, true);
  assert.deepEqual(shapeOf(C).paths[0].circle, { c: { x: X, y: Y }, r: 65, z: 50 });
  assert.deepEqual(boundsOf(C), { minX: X - 65, maxX: X + 65, minY: Y - 65, maxY: Y + 65, minZ: 50, maxZ: 50 });
  assert.equal(snapsOf(C).filter((s) => s.kind === 'quadrant').length, 4);
  const A = obj({ id: 'A1', kind: 'arc', center: { x: X, y: Y, z: null }, radius: 100, start: 350, end: 20 });
  near(m(A).length, 100 * Math.PI / 6, 1e-3); near(m(A).total, 30);
  assert.equal(typeNameOf(A), 'Arc');
  for (const p of shapeOf(A).paths[0].pts) { const d = Math.atan2(p.y - Y, p.x - X) * 180 / Math.PI; assert.ok(d > -10.001 && d < 20.001, `${d}`); }
});

/** How far a point is from the nearest piece of some paths. */
function offPath(p, paths) {
  let best = Infinity;
  for (const { pts, closed } of paths) for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y));
  }
  return best;
}

test('move, rotate, scale and mirror give what plain geometry gives, and a mirror twice or a turn back is the same object', () => {
  const objects = [
    obj({ id: 'P1', kind: 'point', at: { x: X + 10, y: Y, z: 5 }, description: 'EP' }),
    obj({ id: 'L1', kind: 'line', points: [[X, Y, 1, 0.5], [X + 20, Y, 2], [X + 20, Y + 30, 3]] }),
    obj({ id: 'C1', kind: 'circle', center: { x: X + 5, y: Y + 5, z: null }, radius: 12 }),
    obj({ id: 'A1', kind: 'arc', center: { x: X, y: Y, z: null }, radius: 40, start: 10, end: 70 }),
    obj({ id: 'T1', kind: 'text', at: { x: X, y: Y, z: null }, text: 'N', height: 4, rotation: 30 }),
    obj({ id: 'S1', kind: 'surface', points: [[X, Y, 1], [X + 50, Y, 2], [X, Y + 50, 3]] }),
  ];
  const base = { x: X, y: Y, z: 1 };
  for (const o of objects) {
    const check = (T, map, what) => {
      const q = transformed(o, T);
      assert.ok(validateObject(q).ok, `${o.id} ${what}: ${validateObject(q).problems.join(' ')}`);
      const a = shapeOf(o), b = shapeOf(q);
      const spots = (s) => [...s.points, ...(s.texts || []), ...(s.mesh ? s.mesh.pts : [])];
      for (const p of spots(a).map(map)) assert.ok(spots(b).some((r) => Math.hypot(r.x - p.x, r.y - p.y) < 0.002), `${o.id} ${what} misses a point`);
      for (const p of a.paths.flatMap((x) => x.pts).map(map)) assert.ok(offPath(p, b.paths) < 0.03, `${o.id} ${what} leaves its line by ${offPath(p, b.paths)}`);
      return q;
    };
    const turned = check(rotateAbout(base, 90), (p) => ({ x: X - (p.y - Y), y: Y + (p.x - X) }), 'rotate');
    assert.deepEqual(transformed(turned, rotateAbout(base, -90)), o, `${o.id} turned back`);
    const flipped = check(mirrorAcross({ x: X, y: Y }, { x: X, y: Y + 9 }), (p) => ({ x: 2 * X - p.x, y: p.y }), 'mirror');
    if (o.kind !== 'text') assert.deepEqual(transformed(flipped, mirrorAcross({ x: X, y: Y }, { x: X, y: Y + 9 })), o, `${o.id} mirrored back`);
    check(scaleAbout(base, 2), (p) => ({ x: X + (p.x - X) * 2, y: Y + (p.y - Y) * 2 }), 'scale');
    assert.deepEqual(transformed(transformed(o, moveBy(3, -4, 2)), moveBy(-3, 4, -2)), o);
  }
  assert.equal(transformed(objects[2], scaleAbout(base, 2)).radius, 24);
  assert.equal(transformed(objects[0], scaleAbout(base, 2)).at.z, 9, 'elevations grow from the base point\'s own');
  assert.equal(transformed(objects[0], scaleAbout({ x: X, y: Y }, 2)).at.z, 5, 'and stay when the base point has none');
  assert.equal(transformed(objects[1], mirrorAcross({ x: X, y: Y }, { x: X + 1, y: Y })).points[0].bulge, -0.5);
});

test('layers: her own after the drawing\'s, a built-in one recolored, colors and names checked in plain words', () => {
  const doc = { layers: [{ name: 'C-ROAD-CURB', color: 30, linetype: 'Dashed' }, { name: 'fp-curb', color: 1, linetype: 'Continuous' }] };
  const all = layersOf(doc);
  assert.equal(all[0].name, '0');
  assert.equal(all.find((l) => l.name === 'FP-CURB').color, 1, 'an entry with a drawing layer\'s name recolors it');
  assert.deepEqual(all[all.length - 1], { name: 'C-ROAD-CURB', color: 30, linetype: 'Dashed', what: '', own: true, id: null });
  assert.equal(all.filter((l) => l.name.toLowerCase() === 'fp-curb').length, 1);
  assert.equal(layerNamed(doc, 'c-road-curb').name, 'C-ROAD-CURB');
  assert.equal(layerNamed(doc, 'nope'), null);
  assert.equal(layerOf({ kind: 'circle' }), 'FP-LINE');
  assert.equal(layerOf({ kind: 'line', use: 'right_of_way' }), 'FP-RIGHT-OF-WAY');
  assert.equal(layerOf({ kind: 'line', layer: 'C-ROAD-CURB' }), 'C-ROAD-CURB');
  assert.equal(defaultLayer('surface'), 'FP-SURFACE');
  assert.deepEqual([colorHex(1), colorHex(7), colorHex(30), colorHex(5)], ['#ff0000', '#ffffff', '#ff7f00', '#0000ff']);
  assert.deepEqual([colorName(1), colorName(8), colorName(140), parseColor('Red'), parseColor('30'), parseColor('256'), parseColor('pink')], ['red', '8', '140', 1, 30, null, null]);
  assert.deepEqual(cleanLayer({ name: 'A', color: 'cyan' }).value, { name: 'A', color: 4, linetype: 'Continuous' });
  for (const [raw, re] of [[{ name: 'a/b' }, /cannot have any of these/], [{ name: '' }, /cannot be empty/], [{ name: 'A', color: 300 }, /from 1 to 255/], [{ name: 'A', linetype: 'wavy' }, /must be one of Continuous, Dashed, Hidden, Center or Phantom/]]) assert.match(cleanLayer(raw).problem, re);
});

test('an empty bulge, layer, description or use is not stored, so a drawing from before them reads the same', () => {
  const L = obj({ id: 'L1', kind: 'line', points: [[0, 0], [10, 0], [10, 10]] });
  const was = JSON.stringify(L);
  for (const [path, v] of [['points.1.bulge', 0.5], ['layer', 'C-ROAD'], ['use', 'right_of_way']]) {
    const before = getPath(L, path);
    assert.ok(before === null || before === 0, path);
    assert.equal(setPath(L, path, v), true);
    assert.equal(getPath(L, path), v);
    assert.equal(validateObject(L).ok, true, path);
    setPath(L, path, before);
    assert.equal(JSON.stringify(L), was, path);
  }
  assert.deepEqual(Object.keys(objectWith({ id: 'P1', kind: 'point', name: 'a', layer: null }, { at: 1 })), ['id', 'kind', 'name', 'at']);
});
