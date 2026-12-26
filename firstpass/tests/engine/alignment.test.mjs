// The road center line (engine/alignment.js), its profile (engine/profile.js) and what its speed asks (road-criteria.js):
// curves and vertical curves against figures worked by hand and out of a surveying textbook's example, stations, the
// closest point, a polyline turned into PIs, curves that do not fit, and the grade line fitted to a ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stationText, parseStation, layoutOf, pointAt, nearestOn, beside, pisOf, roundCorners } from '../../public/js/engine/alignment.js';
import { profileOf, levelAt, gradeAt, within, cleanProfile, groundAlong, compareGround, fitProfile } from '../../public/js/engine/profile.js';
import { minRadius, stopping, curveNeed, roadCriteria } from '../../public/js/engine/road-criteria.js';
import { resolveRules } from '../../public/js/engine/rules.js';
import { roadCheck, roadChecks, curveJudged } from '../../public/js/engine/road-checks.js';
import { rng, median } from './helpers.mjs';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what || ''} ${a} is not ${b} (within ${tol})`);
const DEG = Math.PI / 180;

test('stations are written and read the way plans write them', () => {
  assert.equal(stationText(1050.25), '10+50.25');
  assert.equal(stationText(80), '0+80.00');
  assert.equal(stationText(5), '0+05.00');
  assert.equal(stationText(1000, 0), '10+00');
  assert.equal(stationText(999.999), '10+00.00');
  assert.equal(stationText(-25), '-0+25.00');
  assert.equal(stationText(-0.001), '0+00.00');
  assert.equal(stationText(1234567.8), '12345+67.80');
  for (const [t, v] of [['10+50.25', 1050.25], ['1050.25', 1050.25], ['10+50', 1050], [' 0+05 ', 5], ['-0+25', -25], ['1,050', 1050], ['3+00 ft', 300], ["5+00'", 500]]) assert.equal(parseStation(t), v, t);
  for (const t of ['', 'abc', '10+', '10+150', '1+2+3', '10 50']) assert.equal(parseStation(t), null, t);
});

test('a quarter turn: tangent, length, external and stations as worked by hand', () => {
  const L = layoutOf({ points: [{ x: 0, y: 0 }, { x: 1000, y: 0, radius: 500 }, { x: 1000, y: 1000 }], start: 1000 });
  assert.equal(L.ok, true);
  const [c] = L.curves;
  near(c.tangent, 500, 1e-9); near(c.length, 500 * Math.PI / 2, 1e-9); near(c.external, 500 * (Math.SQRT2 - 1), 1e-9);
  near(c.dPC, 500, 1e-9); near(c.dPT, 500 + 785.39816, 1e-4); assert.equal(c.left, true);
  near(c.c.x, 500, 1e-9); near(c.c.y, 500, 1e-9);
  near(L.length, 1785.39816, 1e-4); near(L.end, 2785.39816, 1e-4);
  assert.deepEqual(L.elements.map((e) => e.type), ['line', 'arc', 'line']);
  near(L.verts[1].bulge, Math.tan(Math.PI / 8), 1e-12);
  // The middle of the curve is 45 degrees round, and the line there heads northeast.
  const q = pointAt(L, (c.dPC + c.dPT) / 2);
  near(q.x, 500 + 500 * Math.SQRT1_2, 1e-9); near(q.y, 500 - 500 * Math.SQRT1_2, 1e-9); near(q.dir, Math.PI / 4, 1e-9);
});

test('a curve to the right of 24 degrees: the figures of a curve table', () => {
  const R = 1145.92, a = 24 * DEG;            // a 5 degree curve
  const L = layoutOf({ points: [{ x: 0, y: 0 }, { x: 0, y: 800, radius: R }, { x: 900 * Math.sin(a), y: 800 + 900 * Math.cos(a) }], start: 0 });
  const [c] = L.curves;
  near(c.tangent, 243.57, 0.01); near(c.length, 480, 0.01); near(c.external, 25.6, 0.01); assert.equal(c.left, false);
  near(L.start + c.dPC, 556.43, 0.01); near(L.start + c.dPT, 1036.43, 0.01);
});

test('points along and beside the line come back from the closest point', () => {
  const next = rng(7);
  for (let k = 0; k < 40; k++) {
    let dir = next() * 6.28, at = { x: 6000000 + next() * 1000, y: 2000000 + next() * 1000 };
    const points = [{ ...at }];
    for (let i = 0; i < 5; i++) { const d = 500 + next() * 700; at = { x: at.x + d * Math.cos(dir), y: at.y + d * Math.sin(dir) }; points.push({ ...at, ...(i < 4 ? { radius: 150 + next() * 250 } : {}) }); dir += (next() - 0.5) * 1.6; }
    const L = layoutOf({ points, start: 0 });
    assert.equal(L.ok, true, L.problems.join(' '));
    near(L.verts.length, L.elements.length + 1, 0);
    for (let j = 0; j < 12; j++) {
      const d = next() * L.length, off = (next() - 0.5) * 120, P = beside(L, d, off), n = nearestOn(L, P);
      near(n.away, Math.abs(off), 1e-6, 'distance'); near(n.d, d, 1e-5, 'station'); near(n.offset, off, 1e-6, 'offset');
    }
    // A step along the line is as long as the stations say, on lines and curves alike.
    const n = 4000; let sum = 0, p = pointAt(L, 0);
    for (let i = 1; i <= n; i++) { const q = pointAt(L, (L.length * i) / n); sum += Math.hypot(q.x - p.x, q.y - p.y); p = q; }
    near(sum, L.length, 0.01, 'length');
  }
});

test('a point to the right of the way it runs has a positive offset', () => {
  const L = layoutOf({ points: [{ x: 0, y: 0 }, { x: 0, y: 100 }], start: 0 });
  near(nearestOn(L, { x: 12, y: 40 }).offset, 12, 1e-9); near(nearestOn(L, { x: -12, y: 40 }).offset, -12, 1e-9);
  near(nearestOn(L, { x: 0, y: -30 }).d, 0, 1e-9);
  const q = beside(L, 40, 12); near(q.x, 12, 1e-9); near(q.y, 40, 1e-9);
});

test('curves that do not fit are named, with the radius that would', () => {
  const pts = (r1, r2) => ({ points: [{ x: 0, y: 0 }, { x: 300, y: 0, radius: r1 }, { x: 300, y: 300, radius: r2 }, { x: 600, y: 300 }], start: 0 });
  assert.equal(layoutOf(pts(150, 150)).ok, true);
  const both = layoutOf(pts(150, 160));
  assert.equal(both.ok, false);
  assert.match(both.problems[0], /curves at points 2 and 3 do not fit: they need 310\.00 ft between the points and have 300\.00 ft/);
  const one = layoutOf(pts(400, 0));
  assert.match(one.problems[0], /curve at point 2 does not fit: it needs 400\.00 ft of straight and has 300\.00 ft\. A radius of 300 ft or less fits/);
  assert.equal(layoutOf(pts(300, 0)).ok, true);
  assert.match(layoutOf({ points: [{ x: 0, y: 0 }, { x: 100, y: 0, radius: 20 }, { x: 0, y: 1 }], start: 0 }).problems[0], /turns back on itself at point 2/);
  // A corner without a curve is allowed: a line of points is a line.
  assert.equal(layoutOf({ points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }], start: 0 }).curves.length, 0);
});

test('a polyline of lines and arcs turns into the PIs that draw it again', () => {
  const next = rng(11);
  for (let k = 0; k < 30; k++) {
    let dir = next() * 6.28, at = { x: next() * 100, y: next() * 100 };
    const points = [{ ...at }];
    for (let i = 0; i < 4; i++) { const d = 600 + next() * 300; at = { x: at.x + d * Math.cos(dir), y: at.y + d * Math.sin(dir) }; points.push({ ...at, ...(i < 3 ? { radius: 100 + next() * 200 } : {}) }); dir += (next() < 0.5 ? -1 : 1) * (0.2 + next() * 0.9); }
    const L = layoutOf({ points, start: 0 }), back = pisOf(L.verts);
    assert.equal(L.ok, true);
    assert.equal(back.length, points.length);
    back.forEach((p, i) => { near(p.x, points[i].x, 0.002); near(p.y, points[i].y, 0.002); near(p.radius || 0, points[i].radius || 0, 0.01); });
  }
  // An arc of more than half a turn has no single PI: it comes as two or more that keep its shape.
  const big = [{ x: 0, y: 0, z: null, bulge: Math.tan((230 * DEG) / 4) }, { x: 100, y: 0, z: null }], M = layoutOf({ points: pisOf(big), start: 0 });
  assert.equal(M.ok, true, M.problems.join(' '));
  const r = 50 / Math.sin(115 * DEG);
  near(M.length, r * 230 * DEG, 0.05);
});

test('a vertical curve station by station, as a surveying textbook tabulates it', () => {
  // Grades of +3.00 and -2.40 percent meet at 46+70, elevation 853.48, with a 600 ft curve.
  const pvis = [{ s: 4000, z: 853.48 - 670 * 0.03 }, { s: 4670, z: 853.48, length: 600 }, { s: 5200, z: 853.48 - 530 * 0.024 }], P = profileOf(pvis), v = P.pvis[1];
  near(v.in, 3, 1e-9); near(v.out, -2.4, 1e-9); near(v.change, -5.4, 1e-9); near(v.k, 111.111, 0.001); assert.equal(v.kind, 'crest');
  assert.equal(stationText(v.bvc), '43+70.00'); assert.equal(stationText(v.evc), '49+70.00');
  for (const [s, z] of [[4370, 844.48], [4400, 845.34], [4500, 847.62], [4600, 849.0], [4700, 849.48], [4800, 849.06], [4900, 847.74], [4970, 846.28]]) near(levelAt(P, s), z, 0.006, stationText(s));
  assert.equal(stationText(v.turn.s), '47+03.33'); near(v.turn.z, 849.48, 0.005);
  near(P.high, 849.48, 0.005); near(P.low, 833.38, 0.001);
  near(gradeAt(P, 4370), 3, 1e-9); near(gradeAt(P, 4670), 0.3, 1e-9); near(gradeAt(P, 5000), -2.4, 1e-9);
  assert.equal(levelAt(P, 3999), null); assert.equal(levelAt(P, 5201), null);
  near(P.steepest, 3, 1e-9);
  // The curve leaves its PVI by A L / 800.
  near(v.top, (-5.4 * 600) / 800, 1e-9); near(levelAt(P, 4670), 853.48 + v.top, 1e-9);
});

test('a profile is put in order and one that cannot be built is refused in plain words', () => {
  const ok = cleanProfile([{ s: 500, z: 20, length: 200 }, { s: 0, z: 10, length: 90 }, [1000, 12]]);
  assert.deepEqual(ok, { value: [{ s: 0, z: 10 }, { s: 500, z: 20, length: 200 }, { s: 1000, z: 12 }], problems: [] });
  assert.deepEqual(cleanProfile([]).value, []);
  const says = (raw, re) => { const r = cleanProfile(raw); assert.equal(r.value, null); assert.match(r.problems[0], re); };
  says([{ s: 0, z: 1 }], /at least 2 PVIs/);
  says([{ s: 0, z: 1 }, { s: 0, z: 2 }], /Two PVIs are at station 0\+00\.00/);
  says([{ s: 0, z: 1 }, { s: 100, z: 1, length: 220 }, { s: 400, z: 2 }], /do not fit between stations 0\+00\.00 and 1\+00\.00: they take 110\.00 ft and there are 100\.00/);
  says([{ s: 0, z: 1 }, { s: 10, z: 40 }], /steeper than 100 percent/);
  says([{ s: 'a', z: 1 }, { s: 10, z: 2 }], /station of PVI 1 must be a number/);
  says('x', /must be a list/);
});

test('the least radius, stopping sight distance and curve lengths are the manual\'s', () => {
  // Tables 202.2A to E round to the foot; Figures 201.4 and 201.5 and Index 204.4 for the curves.
  near(minRadius(45, 4), 711, 1); near(minRadius(45, 6), 643, 1); near(minRadius(55, 6), 1060, 2); near(minRadius(25, 4), 154, 1);
  assert.equal(stopping(45), 360); assert.equal(stopping(35), 250); near(stopping(47.5), 395, 1e-9); assert.equal(stopping(5), 50);
  const crest = curveNeed(-5.4, 45); near(crest.length, (5.4 * 360 * 360) / 1329, 1e-6); near(crest.k, 97.5, 0.05); assert.equal(crest.why, 'sight');
  const sag = curveNeed(4, 45); near(sag.length, 450, 1e-9); assert.equal(sag.why, 'least'); near(sag.k, 78.07, 0.01);
  near(curveNeed(-1, 60).length, 200, 1e-9);                       // under 2 percent: 200 ft at least
  near(curveNeed(-3, 60).length, (3 * 580 * 580) / 1329, 1e-6);
  assert.equal(curveNeed(0.5, 60).length, 0);
  const c = roadCriteria(resolveRules({}), 45); near(c.radius, 643, 1); assert.equal(c.gradeMax, 6); assert.equal(c.gradeMin, 0.3);
});

test('the ground along a line, and the most above and below it', () => {
  const L = layoutOf({ points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }], start: 500 }), at = (x) => (x > 900 ? null : 100 + x * 0.02);
  const g = groundAlong(L, at, 50);
  assert.equal(g.length, 21); assert.equal(g[0].s, 500); near(g[2].z, 102, 1e-9); assert.equal(g[20].z, null);
  const d = compareGround(profileOf([{ s: 500, z: 99 }, { s: 1500, z: 124 }]), g);
  near(d.cut.by, -1, 1e-9); near(d.cut.s, 500, 1e-9); near(d.fill.by, 3.5, 1e-9); near(d.fill.s, 1400, 1e-9);
  assert.deepEqual(groundAlong(L, null), []);
});

test('the fitted grade line follows the ground within the grades and curves its speed asks for', () => {
  const need = (v) => (a) => curveNeed(a, v).length;
  // A plain slope needs its two ends and no more.
  const slope = Array.from({ length: 101 }, (_, i) => ({ s: i * 10, z: 50 + i * 0.3 }));
  assert.deepEqual(fitProfile(slope, { gradeMax: 6, need: need(45) }), [{ s: 0, z: 50 }, { s: 1000, z: 80 }]);
  const hills = [
    { name: 'a hill', f: (s) => 100 + 20 * Math.sin((s / 4000) * Math.PI), len: 4000, v: 45, rms: 2 },
    { name: 'a valley', f: (s) => 100 - 12 * Math.sin((s / 3000) * Math.PI), len: 3000, v: 35, rms: 1.5 },
    { name: 'rolling ground', f: (s) => 200 + 9 * Math.sin(s / 420) + 4 * Math.sin(s / 170 + 1), len: 6000, v: 40, rms: 4.5 },
    { name: 'a cliff', f: (s) => (s < 1500 ? 100 : 180), len: 3000, v: 45, rms: 40 },
  ];
  for (const h of hills) {
    const g = Array.from({ length: h.len / 10 + 1 }, (_, i) => ({ s: 1000 + i * 10, z: h.f(i * 10) }));
    const fit = fitProfile(g, { gradeMax: 6, need: need(h.v) });
    const c = cleanProfile(fit);
    assert.deepEqual(c.problems, [], h.name);
    const P = profileOf(c.value);
    assert.ok(Math.abs(P.steepest) <= 6.01, `${h.name}: steepest ${P.steepest}`);
    for (const p of P.pvis.slice(1, -1)) assert.ok(p.length >= curveNeed(p.change, h.v).length - 1, `${h.name}: a curve of ${p.length} ft at ${p.s} where ${curveNeed(p.change, h.v).length} is needed`);
    let sum = 0;
    for (const q of g) sum += (levelAt(P, q.s) - q.z) ** 2;
    const rms = Math.sqrt(sum / g.length);
    assert.ok(rms <= h.rms, `${h.name}: ${rms.toFixed(2)} ft off on average with ${P.pvis.length} PVIs`);
    near(P.start, 1000, 0); near(P.end, 1000 + h.len, 0);
  }
  assert.equal(fitProfile([{ s: 0, z: null }, { s: 10, z: 5 }], { gradeMax: 6, need: need(45) }), null);
});

test('corners are rounded with the radius asked for, or the largest that fits', () => {
  const sq = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 600 }, { x: 2000, y: 600 }];
  assert.deepEqual(roundCorners(sq, 250).map((p) => p.radius), [undefined, 250, 250, undefined]);
  assert.deepEqual(roundCorners(sq, 400).map((p) => p.radius), [undefined, 300, 300, undefined]);     // 600 ft shared by two
  // A curve that is there keeps its size: the other gets what is left.
  assert.deepEqual(roundCorners([sq[0], { ...sq[1], radius: 450 }, sq[2], sq[3]], 400).map((p) => p.radius), [undefined, 450, 150, undefined]);
  const next = rng(5);
  for (let k = 0; k < 200; k++) {
    const pts = Array.from({ length: 6 }, () => ({ x: next() * 2000, y: next() * 2000 }));
    const L = layoutOf({ points: roundCorners(pts, 50 + next() * 900), start: 0 });
    assert.equal(L.ok, true, L.problems.join(' '));
  }
});

test('a road is judged by its design speed, line by line, in plain words', () => {
  const road = (over = {}) => ({ id: 'AL1', kind: 'alignment', name: 'Main Street', start: 0, speed: 45, labels: 6,
    points: [{ x: 0, y: 0, z: null }, { x: 1500, y: 0, z: null, radius: 700 }, { x: 3000, y: 900, z: null }], profile: [{ s: 0, z: 100 }, { s: 1000, z: 130, length: 500 }, { s: 2800, z: 100 }], ...over });
  const good = roadCheck(road(), {});
  assert.equal(good.status, 'pass', JSON.stringify(good.items)); assert.equal(good.value, 0); assert.equal(good.fix, null); assert.equal(good.id, 'road:AL1');
  assert.match(good.explain, /^Main Street as a road for 45 mph: 1 curve, the tightest 700 ft, grades to 3 percent\. It is held to a radius of 643 ft, 6 percent of grade and 360 ft of stopping sight distance\.$/);
  const tight = roadCheck(road({ points: [{ x: 0, y: 0, z: null }, { x: 1500, y: 0, z: null, radius: 400 }, { x: 3000, y: 900, z: null }] }), {});
  assert.equal(tight.status, 'fail'); assert.match(tight.items[0].text, /^Curve at point 2: radius 400 ft; 643 ft is the least at 45 mph with 6 percent superelevation\.$/);
  assert.equal(tight.fix, 'Make the tight curves 650 ft or more, or lower its design speed.'); assert.equal(tight.where.points.length, 1);
  // The same road at 35 mph passes; a project that allows more superelevation asks for less radius.
  assert.equal(roadCheck(road({ speed: 35, points: [{ x: 0, y: 0, z: null }, { x: 1500, y: 0, z: null, radius: 400 }, { x: 3000, y: 900, z: null }] }), {}).status, 'pass');
  assert.match(roadCheck(road(), { 'align.e': 10 }).explain, /radius of 540 ft/);
  const steep = roadCheck(road({ profile: [{ s: 0, z: 100 }, { s: 1000, z: 170 }, { s: 2800, z: 169 }] }), {});
  assert.deepEqual(steep.items.filter((i) => i.status === 'fail' || i.status === 'warn').map((i) => [i.status, i.text]), [
    ['fail', 'The grade from 0+00.00 to 10+00.00 is 7 percent; 6 percent is the steepest allowed.'],
    ['warn', 'The grade from 10+00.00 to 28+00.00 is -0.06 percent; a road needs 0.3 percent to drain along its curbs.'],
    ['fail', `PVI at 10+00.00: the grade changes by 7.06 percent with no curve; ${Math.round((7.0556 * 360 * 360) / 1329)} ft is needed at 45 mph.`],
  ]);
  // Long enough to see over but shorter than is usual: a warning, not a failure.
  const p = { kind: 'crest', change: -2.5, length: 300 };
  assert.deepEqual(curveJudged(p, 45), { status: 'warn', need: 450, text: 'The crest curve is 300 ft long; at least 450 ft is usual at 45 mph.' });
  assert.equal(curveJudged({ kind: 'crest', change: -4, length: 300 }, 45).status, 'fail');
  assert.match(roadCheck(road({ points: [{ x: 0, y: 0, z: null }, { x: 1500, y: 0, z: null }, { x: 3000, y: 900, z: null }], profile: [] }), {}).items.map((i) => i.text).join(' '), /Point 2 is a corner of 31 degrees with no curve\..*no finished profile yet/);
});

test('a road with no design speed, as an existing road is, is not judged; the others still are', () => {
  const road = (over) => ({ id: 'AL1', kind: 'alignment', name: 'Main Street', start: 0, speed: 45, labels: 6, points: [], profile: [], ...over });
  const tight = [{ x: 0, y: 0, z: null }, { x: 1500, y: 0, z: null, radius: 100 }, { x: 3000, y: 900, z: null }];
  assert.equal(roadCheck(road({ speed: 0, points: tight }), {}), null);
  const list = roadChecks([road({ speed: 0, points: tight }), road({ id: 'AL2', points: tight })], {});
  assert.deepEqual(list.map((c) => c.id), ['road:AL2']);
  assert.equal(list[0].status, 'fail');
});

test('the part of a profile on its road is the same line: a curve cut short stays the same parabola', () => {
  const P = profileOf([{ s: 0, z: 100 }, { s: 300, z: 109, length: 200 }, { s: 700, z: 97, length: 100 }, { s: 1000, z: 100 }]);
  assert.equal(within(P, 0, 1000), P);
  assert.equal(within(P, -5, 999.996), P);
  for (const [lo, hi] of [[0, 900], [0, 720], [0, 690], [0, 660], [0, 500], [0, 250], [120, 1000], [250, 1000], [250, 330], [390, 1000], [400, 1000], [610, 690], [500, 600]]) {
    const Q = within(P, lo, hi);
    assert.deepEqual([Q.start, Q.end], [lo, hi]);
    for (let s = lo; s <= hi; s += 0.5) near(levelAt(Q, s), levelAt(P, s), 1e-6, `${lo} to ${hi} at ${s}`);
    assert.deepEqual(cleanProfile(Q.pvis.map((p) => ({ s: p.s, z: p.z, length: p.length }))).problems, []);
  }
  assert.equal(within(P, 1000, 2000), null);
  assert.equal(within(P, 2000, 3000), null);
});
