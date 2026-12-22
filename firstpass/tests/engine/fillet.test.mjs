// The rounding of corners (public/js/engine/fillet.js): each fillet is checked against geometry worked out by hand or by
// what a fillet must be: its arc touches both parts, square to their radii, at the ends of what is left of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filletObjects, filletCorner, filletAll, filletSides, tangentCircle } from '../../public/js/engine/fillet.js';
import { nearestPiece, segAt } from '../../public/js/engine/edit.js';
import { segLength, flatten } from '../../public/js/engine/curves.js';
import { validateObject, segmentsOf, measuresOf } from '../../public/js/engine/objects.js';
import { rng } from './helpers.mjs';

const X = 6638900, Y = 1987300;
let n = 0;
const obj = (kind, raw) => { const v = validateObject({ id: `${{ line: 'L', arc: 'A', circle: 'C', text: 'T' }[kind]}${++n}`, kind, name: 'x', ...raw }); assert.ok(v.ok, v.problems.join(' ')); return v.value; };
const line = (pts, closed = false) => obj('line', { points: pts.map((p) => [X + p[0], Y + p[1], p[2] ?? null, p[3] ?? 0]), closed });
const as = (o, fields) => { const v = validateObject({ ...o, ...fields }); assert.ok(v.ok, v.problems.join(' ')); return v.value; };
const near = (a, b, tol = 2e-3, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} against ${b}`);
const at = (x, y) => ({ x: X + x, y: Y + y });
const local = (p) => [Math.round((p.x - X) * 1000) / 1000, Math.round((p.y - Y) * 1000) / 1000];
const len = (o) => segmentsOf(o).reduce((s, q) => s + segLength(q), 0);
const ends = (o) => { const s = segmentsOf(o); return [segAt(s[0], 0), segAt(s[s.length - 1], 1)]; };
const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

test('two lines: a radius, a corner, a radius too large, no trimming, and an elevation carried on', () => {
  const A = line([[0, 0, 10], [100, 0, 20]]), B = line([[60, -40], [60, 100]]);
  const f = filletObjects(A, at(20, 0), B, at(60, 60), 10);
  assert.deepEqual(f.a.points.map((p) => [...local(p), p.z]), [[0, 0, 10], [50, 0, 15]]);
  assert.deepEqual(f.b.points.map(local), [[60, 10], [60, 100]]);
  const arc = obj('arc', f.arc.fields);
  assert.deepEqual([local(arc.center), arc.radius, arc.center.z], [[50, 10], 10, null]);
  near(len(arc), 5 * Math.PI, 0.01);
  const corner = filletObjects(A, at(90, 0), B, at(60, -30), 0);
  assert.equal(corner.arc, null);
  assert.deepEqual([corner.a.points.map(local), corner.b.points.map(local)], [[[60, 0], [100, 0]], [[60, -40], [60, 0]]]);
  // Lines that do not reach each other are run on to the corner.
  const far = filletObjects(line([[0, 0], [40, 0]]), at(20, 0), line([[60, 20], [60, 100]]), at(60, 60), 0);
  assert.deepEqual([far.a.points.map(local), far.b.points.map(local)], [[[0, 0], [60, 0]], [[60, 0], [60, 100]]]);
  assert.equal(filletObjects(A, at(20, 0), B, at(60, 60), 500).error, 'Radius is too large.');
  // Clicked nearer the corner than the arc begins, the same parts are kept.
  assert.deepEqual(filletObjects(A, at(58, 0), B, at(60, 3), 10).a.points.map(local), [[0, 0], [50, 0]]);
  const kept = filletObjects(A, at(20, 0), B, at(60, 60), 10, { trim: false });
  assert.deepEqual([kept.a, kept.b, kept.arc.fields.radius], [null, null, 10]);
  assert.match(filletObjects(obj('text', { at: at(0, 0), text: 'a', height: 4, rotation: 0 }), at(0, 0), A, at(1, 0), 5).error, /FILLET takes/);
});

test('parallel lines are joined by a half circle, whichever way each was drawn', () => {
  for (const flip of [false, true]) {
    const A = line([[0, 0], [100, 0]]), B = line(flip ? [[80, 20], [-10, 20]] : [[-10, 20], [80, 20]]);
    const f = filletObjects(A, at(90, 0), B, at(70, 20), 3);
    const arc = obj('arc', f.arc.fields);
    assert.deepEqual([local(arc.center), arc.radius], [[100, 10], 10]);
    assert.ok(nearestPiece(arc, at(110, 10)).d < 0.01, 'it bends outward');
    assert.ok(ends(as(B, f.b)).some((p) => gap(p, at(100, 20)) < 0.002) && ends(as(B, f.b)).some((p) => gap(p, at(-10, 20)) < 0.002));
  }
  assert.match(filletObjects(line([[0, 0], [100, 0]]), at(1, 0), line([[0, 5], [100, 5]]), at(1, 5), 0).error, /parallel/);
  assert.match(filletObjects(line([[0, 0], [10, 0]]), at(1, 0), line([[20, 0], [30, 0]]), at(21, 0), 5).error, /one line/);
});

test('a line and a circle, as an entry curb meets the inscribed circle; the circle is not cut', () => {
  const C = obj('circle', { center: [X, Y, null], radius: 65 });
  const A = line([[20, -300], [20, 0]]);
  const f = filletObjects(A, at(20, -120), C, at(45, -50), 60);
  assert.equal(f.b, null);
  const a = as(A, f.a), arc = obj('arc', f.arc.fields);
  // Outside the circle: its center is 65 + 60 from the circle's and 60 from the line.
  near(gap(arc.center, at(0, 0)), 125, 0.01);
  near(Math.abs(arc.center.x - X - 20), 60, 0.01);
  assert.ok(ends(arc).some((p) => gap(p, a.points[1]) < 0.005), 'the line ends where the arc begins');
  assert.ok(ends(arc).some((p) => Math.abs(gap(p, at(0, 0)) - 65) < 0.005), 'the arc ends on the circle');
});

test('two arcs, and a line with an arc: the arc touches both where they now end', () => {
  const A = obj('arc', { center: at(0, 0), radius: 50, start: 0, end: 120 }), B = obj('arc', { center: at(90, 0), radius: 50, start: 60, end: 180 });
  const f = filletObjects(A, at(20, 45), B, at(70, 45), 15);
  const a = as(A, f.a), b = as(B, f.b), arc = obj('arc', f.arc.fields);
  for (const e of ends(arc)) assert.ok([...ends(a), ...ends(b)].some((p) => gap(p, e) < 0.005), 'end to end');
  near(gap(arc.center, a.center), 65, 0.01); near(gap(arc.center, b.center), 65, 0.01);
});

test('random lines and arcs: a fillet always touches both parts smoothly and keeps an end of each', () => {
  const r = rng(61222);
  let made = 0;
  for (let k = 0; k < 600; k++) {
    const thing = () => (r() < 0.6 ? line([[r() * 200, r() * 200], [r() * 200, r() * 200]]) : obj('arc', { center: at(r() * 200, r() * 200), radius: 10 + r() * 80, start: r() * 360, end: r() * 360 }));
    const A = thing(), B = thing(), radius = 1 + r() * 30;
    const pa = segAt(segmentsOf(A)[0], r()), pb = segAt(segmentsOf(B)[0], r());
    const f = filletObjects(A, pa, B, pb, radius);
    if (f.error) continue;
    made++;
    const a = as(A, f.a), b = as(B, f.b), arc = obj('arc', f.arc.fields), e = ends(arc);
    for (const [was, now] of [[A, a], [B, b]]) assert.ok(ends(was).some((p) => ends(now).some((q) => gap(p, q) < 0.005)), 'one end of each stays where it was');
    const touches = (o) => Math.min(...e.map((p) => Math.min(...ends(o).map((q) => gap(p, q)))));
    assert.ok(touches(a) < 0.02 && touches(b) < 0.02, `${touches(a)} ${touches(b)}`);
    // Smooth: the arc's middle lies no nearer to either center line than its ends allow, checked by its radius to each.
    for (const o of [a, b]) {
      if (o.kind === 'arc') { const d = gap(arc.center, o.center); assert.ok(Math.abs(d - (o.radius + arc.radius)) < 0.02 || Math.abs(d - Math.abs(o.radius - arc.radius)) < 0.02); }
      else { const [p, q] = o.points; near(Math.abs((q.x - p.x) * (arc.center.y - p.y) - (q.y - p.y) * (arc.center.x - p.x)) / gap(p, q), arc.radius, 0.05); }
    }
  }
  assert.ok(made > 150, `${made} fillets made`);
});

test('the end of a polyline and a line become one polyline; its middle pieces are refused', () => {
  const P = line([[0, 0], [0, 60], [80, 60]]), L = line([[120, 0], [120, 40]]);
  const f = filletObjects(P, at(70, 60), L, at(120, 20), 12);
  const joined = as(P, f.joined);
  assert.deepEqual(joined.points.map(local), [[0, 0], [0, 60], [108, 60], [120, 48], [120, 0]]);
  near(Math.abs(joined.points[2].bulge), Math.tan(Math.PI / 8), 1e-6);
  assert.match(filletObjects(P, at(0, 30), L, at(120, 20), 12).error || 'ok', /first or last piece|too large|ok/);
  const M = line([[0, 0], [50, 0], [50, 50], [100, 50]]);
  assert.match(filletObjects(M, at(50, 25), line([[70, 20], [200, 20]]), at(150, 20), 5).error, /first or last piece/);
});

test('a polyline corner, straight or curved, every corner, and a radius too large', () => {
  const P = line([[0, 0], [100, 0], [100, 80], [40, 120]]);
  const one = as(P, filletCorner(P, 1, 20).fields);
  assert.deepEqual(one.points.map(local), [[0, 0], [80, 0], [100, 20], [100, 80], [40, 120]]);
  near(one.points[1].bulge, Math.tan(Math.PI / 8), 1e-6);
  const s = segmentsOf(one)[1];
  assert.deepEqual([local(s.c), Math.round(s.r * 1000) / 1000], [[80, 20], 20]);
  const all = filletAll(P, 20);
  assert.equal(all.done, 2);
  assert.equal(segmentsOf(as(P, all.fields)).filter((q) => q.type === 'arc').length, 2);
  const sq = line([[0, 0], [40, 0], [40, 40], [0, 40]], true);
  assert.equal(filletAll(sq, 10).done, 4);
  const pill = as(sq, filletAll(sq, 10).fields);
  near(Object.fromEntries(measuresOf(pill).map((m) => [m.id, m.value])).area, 1600 - (4 - Math.PI) * 100, 0.05);
  const tight = filletAll(sq, 30);
  assert.deepEqual([tight.done, tight.left], [2, 2], 'the corners with no room left stay square');
  assert.equal(filletAll(sq, 50).left, 4);
  assert.match(filletCorner(line([[0, 0], [50, 0], [100, 0]]), 1, 5).error, /one line/);
  // A straight side and an arc that leaves it at an angle.
  const Q = line([[0, 0], [100, 0, null, 0.5], [160, 60]]);
  const f = as(Q, filletCorner(Q, 1, 8).fields), segs = segmentsOf(f);
  assert.deepEqual(segs.map((x) => x.type), ['line', 'arc', 'arc']);
  near(segs[1].r, 8, 0.02);
  const was = segmentsOf(Q)[1];
  near(segs[2].r, was.r, 0.01, 'the arc keeps its circle'); near(segs[2].c.x, was.c.x, 0.01); near(segs[2].c.y, was.c.y, 0.01);
  for (const p of flatten(f.points.slice(2), false).pts) assert.ok(nearestPiece(Q, p).d < 0.01);
  // Smooth at both joints: the arcs' centers and the joint lie on one line.
  near(gap(segs[1].c, segs[2].c), Math.abs(segs[2].r + (Math.sign(segs[1].sweep) === Math.sign(segs[2].sweep) ? -8 : 8)), 0.03);
});

test('a circle that touches two things, nearest where they were picked', () => {
  const s = segmentsOf(line([[0, 0], [100, 0]]))[0], t = segmentsOf(line([[0, 0], [0, 100]]))[0];
  const g = tangentCircle(s, at(30, 0), t, at(0, 30), 10);
  assert.deepEqual([local(g.c), local(g.a), local(g.b)], [[10, 10], [10, 0], [0, 10]]);
  assert.deepEqual(local(tangentCircle(s, at(-30, 0), t, at(0, 30), 10).c), [-10, 10]);
  assert.equal(tangentCircle(s, at(1, 0), segmentsOf(line([[0, 50], [100, 50]]))[0], at(1, 50), 10), null);
});

test('two sides of one polyline: neighbours, across the start of a closed one, and round an arc already there', () => {
  const sq = line([[0, 0], [40, 0], [40, 40], [0, 40]], true);
  assert.deepEqual(as(sq, filletSides(sq, 0, 1, 10).fields).points.map(local), [[0, 0], [30, 0], [40, 10], [40, 40], [0, 40]]);
  assert.deepEqual(as(sq, filletSides(sq, 3, 0, 10).fields).points.map(local), [[0, 10], [10, 0], [40, 0], [40, 40], [0, 40]]);
  assert.match(filletSides(sq, 0, 2, 10).error, /Pick two sides that meet/);
  assert.match(filletSides(sq, 0, 1, 0).error, /already meet/);
  const P = line([[0, 0], [100, 0], [100, 80]]);
  const small = as(P, filletSides(P, 0, 1, 10).fields);
  // A radius already there is changed, or taken out again.
  const large = as(P, filletSides(small, 0, 2, 25).fields);
  assert.deepEqual(large.points.map(local), [[0, 0], [75, 0], [100, 25], [100, 80]]);
  near(segmentsOf(large)[1].r, 25, 0.002);
  assert.deepEqual(as(P, filletSides(large, 2, 0, 0).fields).points.map(local), [[0, 0], [100, 0], [100, 80]]);
  const pill = as(sq, filletAll(sq, 10).fields);
  const one = as(sq, filletSides(pill, pill.points.length - 1, 1, 0).fields);
  assert.equal(segmentsOf(one).filter((s) => s.type === 'arc').length, 3);
});
