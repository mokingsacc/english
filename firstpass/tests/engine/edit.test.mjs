// The geometry of the editing commands (public/js/engine/edit.js): crossings, nearest and square points, offset, trim,
// extend, explode, join, break, reverse and stretch, each checked against geometry worked out by hand or a second way, at state
// plane coordinates, and with random shapes for what must always hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crossings, nearestOn, footOf, nearestPiece, offsetObject, trimObject, extendObject, explodeObject, joinObjects, stretchObject, breakObject, reverseObject, segAt } from '../../public/js/engine/edit.js';
import { boxRegion } from '../../public/js/draw/region.js';
import { segmentsOf as piecesOf, segLength, flatten } from '../../public/js/engine/curves.js';
import { validateObject, segmentsOf, measuresOf } from '../../public/js/engine/objects.js';
import { rng } from './helpers.mjs';

const X = 6638900, Y = 1987300;
let n = 0;
const obj = (kind, raw) => { const v = validateObject({ id: `${{ line: 'L', arc: 'A', circle: 'C', text: 'T', point: 'P', surface: 'S' }[kind]}${++n}`, kind, name: 'x', ...raw }); assert.ok(v.ok, v.problems.join(' ')); return v.value; };
const line = (pts, closed = false) => obj('line', { points: pts.map((p) => [X + p[0], Y + p[1], p[2] ?? null, p[3] ?? 0]), closed });
const as = (o, fields) => { const v = validateObject({ ...o, ...fields }); assert.ok(v.ok, v.problems.join(' ')); return v.value; };
const near = (a, b, tol = 2e-3, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} against ${b}`);
const at = (x, y) => ({ x: X + x, y: Y + y });
const local = (p) => [Math.round((p.x - X) * 1000) / 1000, Math.round((p.y - Y) * 1000) / 1000];
const len = (o) => segmentsOf(o).reduce((s, q) => s + segLength(q), 0);
const seg = (o, i = 0) => segmentsOf(o)[i];

test('crossings: line and line, line and arc, arc and arc, inside and past the ends', () => {
  const a = seg(line([[0, 0], [10, 10]])), b = seg(line([[0, 10], [10, 0]]));
  assert.deepEqual(crossings(a, b).map((q) => [...local(q), q.s, q.t]), [[5, 5, 0.5, 0.5]]);
  const short = seg(line([[20, 0], [20, 5]]));
  assert.deepEqual(crossings(a, short), []);
  assert.deepEqual(local(crossings(a, short, { extS: true, extT: true })[0]), [20, 20]);
  assert.deepEqual(crossings(a, seg(line([[1, 0], [11, 10]])), { extS: true, extT: true }), [], 'parallel lines never meet');
  const ring = seg(obj('circle', { center: [X, Y, null], radius: 5 }));
  assert.deepEqual(crossings(seg(line([[-10, 3], [10, 3]])), ring).map(local).sort((p, q) => p[0] - q[0]), [[-4, 3], [4, 3]]);
  assert.equal(crossings(seg(line([[-10, 5], [10, 5]])), ring).length, 1, 'a tangent touches once');
  const other = seg(obj('circle', { center: [X + 6, Y, null], radius: 5 }));
  assert.deepEqual(crossings(ring, other).map(local).sort((p, q) => p[1] - q[1]), [[3, -4], [3, 4]]);
  assert.deepEqual(crossings(ring, seg(obj('circle', { center: [X + 20, Y, null], radius: 5 }))), []);
  // An arc is met only where it runs, unless it is extended.
  const quarter = seg(obj('arc', { center: { x: X, y: Y }, radius: 5, start: 0, end: 90 }));
  assert.equal(crossings(seg(line([[-10, 3], [10, 3]])), quarter).length, 1);
  const past = crossings(seg(line([[-10, 3], [10, 3]])), quarter, { extT: true });
  assert.equal(past.length, 2);
  assert.ok(past.some((q) => q.t > 1) && past.some((q) => q.t > 0 && q.t < 1));
});

test('the nearest place and the square place on a line and an arc', () => {
  const s = seg(line([[0, 0], [10, 0]]));
  assert.deepEqual([local(nearestOn(s, at(4, 7))), nearestOn(s, at(4, 7)).d], [[4, 0], 7]);
  assert.deepEqual(local(nearestOn(s, at(-3, 4))), [0, 0]);
  assert.deepEqual(footOf(s, at(4, 7)).map(local), [[4, 0]]);
  assert.deepEqual(footOf(s, at(14, 7)), []);
  const q = seg(obj('arc', { center: { x: X, y: Y }, radius: 5, start: 0, end: 90 }));
  near(nearestOn(q, at(10, 10)).d, Math.hypot(10, 10) - 5);
  assert.deepEqual(local(nearestOn(q, at(-10, 1))), [0, 5]);
  assert.equal(footOf(q, at(10, 10)).length, 1);
  assert.equal(footOf(seg(obj('circle', { center: [X, Y, null], radius: 5 })), at(10, 0)).length, 2);
});

test('offset: a line, a circle, an arc, an L, a square in and out, to the side she clicks', () => {
  const L = line([[0, 0, 100], [100, 0, 102]]);
  assert.deepEqual(as(L, offsetObject(L, 12, at(50, 30)).fields).points.map((p) => [...local(p), p.z]), [[0, 12, 100], [100, 12, 102]]);
  assert.deepEqual(as(L, offsetObject(L, 12, at(50, -1)).fields).points.map(local), [[0, -12], [100, -12]]);
  const C = obj('circle', { center: [X, Y, null], radius: 50 });
  assert.equal(offsetObject(C, 5, at(80, 0)).fields.radius, 55);
  assert.equal(offsetObject(C, 5, at(10, 0)).fields.radius, 45);
  assert.equal(offsetObject(C, 60, at(10, 0)).error, 'Offset distance is too large for this object.');
  const bend = line([[0, 0], [100, 0], [100, 80]]);
  assert.deepEqual(as(bend, offsetObject(bend, 10, at(50, 30)).fields).points.map(local), [[0, 10], [90, 10], [90, 80]]);
  assert.deepEqual(as(bend, offsetObject(bend, 10, at(120, -20)).fields).points.map(local), [[0, -10], [110, -10], [110, 80]], 'outside the corner');
  const square = line([[0, 0], [40, 0], [40, 40], [0, 40]], true);
  assert.deepEqual(as(square, offsetObject(square, 5, at(20, 20)).fields).points.map(local), [[5, 5], [35, 5], [35, 35], [5, 35]]);
  assert.deepEqual(as(square, offsetObject(square, 5, at(20, 50)).fields).points.map(local), [[-5, -5], [45, -5], [45, 45], [-5, 45]]);
  assert.equal(offsetObject(square, 25, at(20, 20)).error, 'Offset distance is too large for this object.');
  // A short side closes up and its neighbors meet.
  const nick = line([[0, 0], [50, 0], [52, 2], [52, 60]]);
  const inside = as(nick, offsetObject(nick, 20, at(20, 30)).fields);
  assert.deepEqual(inside.points.map(local), [[0, 20], [32, 20], [32, 60]]);
  assert.match(offsetObject(obj('text', { at: { x: X, y: Y }, text: 'a', height: 4, rotation: 0 }), 3, at(1, 1)).error, /Cannot offset/);
});

test('offset of a polyline with arcs stays the same distance away all along, both sides', () => {
  const P = line([[0, 0, null, 0], [100, 0, null, 0.41421356], [130, 30, null, 0], [130, 120, null, -0.3], [170, 160]]);
  for (const side of [at(60, 40), at(60, -40)]) {
    const Q = as(P, offsetObject(P, 12, side).fields);
    // Along each piece away from its corners, where two pieces that do not run on smoothly meet farther out.
    for (const s of segmentsOf(Q)) for (const t of [0.2, 0.5, 0.8]) near(nearestPiece(P, segAt(s, t)).d, 12, 0.003);
    for (const p of flatten(Q.points, false).pts) assert.ok(nearestPiece(P, p).d > 11.99, 'never nearer');
    assert.equal(segmentsOf(Q).filter((s) => s.type === 'arc').length, 2);
  }
});

test('trim: a line between two edges, past one, a circle, a closed shape, an arc; nothing to cut is said', () => {
  const edges = [seg(line([[30, -50], [30, 50]])), seg(line([[70, -50], [70, 50]]))];
  const L = line([[0, 0, 10], [100, 0, 20]]);
  const mid = trimObject(L, edges, at(50, 1)).parts;
  assert.deepEqual(mid.map((p) => as(L, p.fields).points.map((q) => [...local(q), q.z])), [[[0, 0, 10], [30, 0, 13]], [[70, 0, 17], [100, 0, 20]]]);
  assert.deepEqual(trimObject(L, edges, at(90, 1)).parts.map((p) => p.fields.points.map(local)), [[[0, 0], [70, 0]]]);
  assert.equal(trimObject(L, [seg(line([[0, 50], [100, 50]]))], at(50, 0)).error, 'Object does not intersect an edge.');
  const C = obj('circle', { center: [X, Y, 7], radius: 50 });
  const [left] = trimObject(C, [seg(line([[30, -80], [30, 80]]))], at(50, 0)).parts;
  assert.equal(left.kind, 'arc');
  const A = obj('arc', left.fields);
  near(len(A), 50 * (2 * Math.PI - 2 * Math.acos(0.6)), 0.01);
  assert.equal(A.center.z, 7);
  assert.ok(nearestPiece(A, at(-50, 0)).d < 0.01 && nearestPiece(A, at(50, 0)).d > 10, 'the side she clicked is gone');
  const sq = line([[0, 0], [40, 0], [40, 40], [0, 40]], true);
  const cut = trimObject(sq, [seg(line([[20, -9], [20, 90]]))], at(40, 20)).parts;
  assert.deepEqual(cut.map((p) => p.fields.points.map(local)), [[[20, 40], [0, 40], [0, 0], [20, 0]]]);
  const cut2 = trimObject(sq, [seg(line([[20, -9], [20, 90]]))], at(0, 20)).parts;
  assert.deepEqual(cut2.map((p) => p.fields.points.map(local)), [[[20, 0], [40, 0], [40, 40], [20, 40]]]);
  assert.equal(trimObject(sq, [seg(line([[20, -9], [20, 10]]))], at(0, 20)).error, 'Object does not intersect an edge.');
});

test('trim never loses or adds length: what is left and what went make the whole, for random polylines and edges', () => {
  const r = rng(20261222);
  const P = () => [r() * 200 - 100, r() * 200 - 100];
  for (let k = 0; k < 200; k++) {
    const L = line(Array.from({ length: 2 + Math.floor(r() * 5) }, () => [...P(), null, r() < 0.4 ? r() * 1.6 - 0.8 : 0]), false);
    const edges = Array.from({ length: 3 }, () => seg(line([P(), P()])));
    const s = segmentsOf(L), pickSeg = s[Math.floor(r() * s.length)], pick = segAt(pickSeg, r());
    const got = trimObject(L, edges, pick);
    if (got.error) { assert.ok(!s.some((q) => edges.some((e) => crossings(q, e).some((c) => c.s > 1e-6 && c.s < 1 - 1e-6))), 'an edge crosses it'); continue; }
    const kept = got.parts.map((p) => obj('line', p.fields));
    const left = kept.reduce((t, o) => t + len(o), 0);
    assert.ok(left < len(L) + 0.01, 'never longer');
    for (const o of kept) for (const q of flatten(o.points, false).pts) assert.ok(nearestPiece(L, q).d < 0.02, 'what is left lies on what was');
    const gone = len(L) - left;
    assert.ok(gone > 0.0001, 'something went');
  }
});

test('extend: to the nearest edge from the end nearer the click; an arc grows; a grade goes on', () => {
  const L = line([[0, 0, 10], [50, 0, 15]]);
  const wall = [seg(line([[80, -20], [80, 20]])), seg(line([[60, -20], [60, 20]])), seg(line([[-10, -20], [-10, 20]]))];
  assert.deepEqual(extendObject(L, wall, at(40, 0)).fields.points.map((p) => [...local(p), p.z]), [[0, 0, 10], [60, 0, 16]]);
  assert.deepEqual(extendObject(L, wall, at(5, 0)).fields.points.map((p) => [...local(p), p.z]), [[-10, 0, 9], [50, 0, 15]]);
  assert.equal(extendObject(L, [seg(line([[80, 5], [80, 20]]))], at(40, 0)).error, 'Object does not intersect an edge.');
  const A = obj('arc', { center: { x: X, y: Y }, radius: 50, start: 0, end: 45 });
  const B = as(A, extendObject(A, [seg(line([[-20, 0], [-20, 80]]))], at(35, 35)).fields);
  near(B.start, 0); near(B.end, Math.acos(-0.4) * 180 / Math.PI, 1e-3);
  const P = line([[0, 0], [50, 0, null, 0.2], [80, 20]]);
  const Q = as(P, extendObject(P, [seg(line([[0, 60], [200, 60]]))], at(80, 20)).fields);
  near(Q.points[2].y, Y + 60);
  const [was, now] = [segmentsOf(P)[1], segmentsOf(Q)[1]];
  near(was.r, now.r, 0.02, 'the same circle'); near(was.c.x, now.c.x, 0.02); near(was.c.y, now.c.y, 0.02);
});

test('explode and join undo each other; objects that do not touch are left', () => {
  const P = line([[0, 0, 5], [100, 0, 5, 0.41421356], [130, 30, 5], [130, 120, 5]]);
  const parts = explodeObject(P).map((p) => obj(p.kind, p.fields));
  assert.deepEqual(parts.map((p) => p.kind), ['line', 'arc', 'line']);
  const far = line([[500, 0], [600, 0]]);
  const j = joinObjects([parts[2], far, parts[0], parts[1]]);
  assert.deepEqual(j.left, [far.id]);
  const back = as(P, j.fields);
  near(len(back), len(P), 0.01);
  assert.equal(back.points.length, 4);
  for (const q of flatten(back.points, false).pts) assert.ok(nearestPiece(P, q).d < 0.01);
  assert.deepEqual(explodeObject(line([[0, 0], [5, 5]])), [], 'a line is as simple as it gets');
  const ring = [[0, 0, 40, 0], [40, 0, 40, 40], [40, 40, 0, 0]].map(([a, b, c, d]) => line([[a, b], [c, d]]));
  assert.equal(joinObjects(ring).fields.closed, true);
  assert.equal(joinObjects(ring).fields.points.length, 3);
  assert.equal(joinObjects([ring[0], line([[500, 9], [600, 0]])]).error, 'No ends touch, so nothing was joined.');
  // Lines in one line become one line, across a gap and whichever way each runs.
  const gapped = joinObjects([line([[0, 0, 1], [10, 0, 2]]), line([[30, 0, 4], [20, 0, 3]])]);
  assert.deepEqual([gapped.fields.points.map((p) => [...local(p), p.z]), gapped.fields.closed, gapped.left], [[[0, 0, 1], [30, 0, 4]], false, []]);
});

test('stretch: the points inside the window go, the rest stay', () => {
  const box = boxRegion({ x0: X + 50, y0: Y - 10, x1: X + 150, y1: Y + 10 });
  const P = line([[0, 0], [100, 0], [100, 80]]);
  assert.deepEqual(stretchObject(P, box, 20, 5).points.map(local), [[0, 0], [120, 5], [100, 80]]);
  assert.equal(stretchObject(line([[0, 50], [10, 50]]), box, 20, 5), null);
  assert.deepEqual(local(stretchObject(obj('circle', { center: [X + 60, Y, 3], radius: 5 }), box, 1, 2).center), [61, 2]);
  assert.equal(stretchObject(obj('circle', { center: [X, Y, 3], radius: 60 }), box, 1, 2), null);
  const A = obj('arc', { center: { x: X, y: Y }, radius: 100, start: 0, end: 90 });
  const B = as(A, stretchObject(A, box, 30, 0));
  const S = obj('surface', { points: [[60, 0, 1], [140, 5, 2], [100, 9, 3], [70, 8, 2]].map(([x, y, z]) => ({ x: X + x, y: Y + y, z })) });
  assert.deepEqual(stretchObject(S, box, 20, 5).points.map((p) => [...local(p), p.z]), [[80, 5, 1], [160, 10, 2], [120, 14, 3], [90, 13, 2]], 'a surface wholly inside goes');
  assert.equal(stretchObject({ ...S, points: [...S.points, { x: X, y: Y, z: 4 }] }, box, 20, 5), null, 'one that is not stays as it was surveyed');
  const R = obj('alignment', { id: 'AL1', points: [{ x: X, y: Y }, { x: X + 100, y: Y }, { x: X + 100, y: Y + 80 }] });
  assert.deepEqual(stretchObject(R, box, 20, 5).points.map(local), [[0, 0], [120, 5], [100, 80]]);
  assert.ok(piecesOf && nearestPiece(B, at(130, 0)).d < 0.01 && nearestPiece(B, at(0, 100)).d < 0.01, 'one end moved, the other stayed');
});

test('break: a gap between two places, a cut at one, a circle and a closed shape; what is left adds up', () => {
  const L = line([[0, 0, 10], [100, 0, 20]]);
  const two = breakObject(L, at(30, 2), at(60, -1)).parts;
  assert.deepEqual(two.map((p) => p.fields.points.map((q) => [...local(q), q.z])), [[[0, 0, 10], [30, 0, 13]], [[60, 0, 16], [100, 0, 20]]]);
  assert.deepEqual(breakObject(L, at(60, 0), at(30, 0)).parts.length, 2, 'either order');
  assert.deepEqual(breakObject(L, at(40, 0)).parts.map((p) => p.fields.points.map(local)), [[[0, 0], [40, 0]], [[40, 0], [100, 0]]]);
  assert.deepEqual(breakObject(L, at(40, 0), at(130, 0)).parts.map((p) => p.fields.points.map(local)), [[[0, 0], [40, 0]]], 'past the end takes the end off');
  assert.match(breakObject(L, at(-5, 0)).error, /nothing to cut/);
  // A circle loses the part from the first place counterclockwise to the second.
  const C = obj('circle', { center: [X, Y, 3], radius: 10 });
  const [arc] = breakObject(C, at(10, 0), at(0, 10)).parts;
  const A = obj('arc', arc.fields);
  near(A.start, 90); near(A.end, 0); near(len(A), 15 * Math.PI, 0.01);
  assert.match(breakObject(C, at(10, 0)).error, /two places/);
  const sq = line([[0, 0], [40, 0], [40, 40], [0, 40]], true);
  assert.deepEqual(breakObject(sq, at(10, 0), at(40, 10)).parts.map((p) => p.fields.points.map(local)), [[[40, 10], [40, 40], [0, 40], [0, 0], [10, 0]]]);
  const open = breakObject(sq, at(20, 0)).parts;
  assert.deepEqual(open.map((p) => [p.fields.closed, p.fields.points.map(local)]), [[false, [[20, 0], [40, 0], [40, 40], [0, 40], [0, 0], [20, 0]]]]);
  assert.match(breakObject(obj('text', { at: { x: X, y: Y }, text: 'a', height: 4, rotation: 0 }), at(0, 0)).error, /Cannot BREAK/);
});

test('reverse: the same line run the other way, open and closed, and twice is the same again', () => {
  for (const closed of [false, true]) {
    const P = line([[0, 0, 1], [100, 0, 2, 0.4], [130, 30, 3], [130, 120, 4, closed ? -0.3 : 0]], closed);
    const Q = as(P, reverseObject(P).fields);
    assert.deepEqual(Q.points.map((p) => p.z), [4, 3, 2, 1]);
    near(len(Q), len(P), 0.001);
    for (const p of flatten(Q.points, closed).pts) assert.ok(nearestPiece(P, p).d < 0.01, 'on the same line');
    for (const p of flatten(P.points, closed).pts) assert.ok(nearestPiece(Q, p).d < 0.01);
    assert.deepEqual(as(Q, reverseObject(Q).fields), P);
  }
  assert.equal(reverseObject(obj('circle', { center: [X, Y, 3], radius: 10 })), null);
});
