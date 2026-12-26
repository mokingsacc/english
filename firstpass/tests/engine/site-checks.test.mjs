// The checks a site brings: entry and view angles against the same angles measured off the drawing another way, crosswalks
// and splitter islands, and the right of way (lines of every sort, with the room and the area beyond them counted by hand).
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, defaultRoundabout, defaultLeg, validate, derive, resolveRules, CHECKS } from '../../public/js/engine/index.js';
import { entryAngle, laneAtCircle } from '../../public/js/engine/roundabout/angles.js';
import { limitLines, rightOfWay, designReach, beyondRings, LINE_REACH } from '../../public/js/engine/roundabout/right-of-way.js';
import { flattenChain } from '../../public/js/engine/geom.js';
import { shapes } from './helpers.mjs';

const rr = resolveRules({});
const geometry = (r) => { const G = derive(validate(r).value, rr); assert.ok(G.ok, G.problems.join(' ')); return G; };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`);
const check = (e, id) => e.checks.find((c) => c.id === id);
const with_ = (change, leg = {}) => { const r = defaultRoundabout(); Object.assign(r, change); r.legs.forEach((l) => Object.assign(l, leg)); return r; };

test('the design a new roundabout starts from passes every check, its trucks included', () => {
  const e = evaluate(defaultRoundabout(), {}, { trucks: true });
  assert.ok(e.ok);
  for (const c of e.checks) assert.ok(c.status === 'pass' || c.status === 'info', `${c.id}: ${c.status}`);
  assert.deepEqual([e.headline.fails, e.headline.warns], [0, 0]);
  assert.equal(new Set(CHECKS.map((c) => c.order)).size, CHECKS.length, 'each check has its own place');
});

/** The middle of a lane as points, from its edges at stations along the leg, and where that line crosses the circle. */
function crossing(L, out, Ri) {
  const at = (s) => L.P(s, out ? -(L.exitIslandQ(s) + L.exitCurbQ(s)) / 2 : (L.entryIslandQ(s) + L.entryCurbQ(s)) / 2);
  let s = L.sBody;
  while (Math.hypot(at(s).x, at(s).y) > Ri) s -= 0.01;
  return at(s);
}

test('entry angle: the lane crosses the circle where its middle does, and heads along the curb beside it', () => {
  for (const [name, r] of Object.entries(shapes())) {
    const G = geometry(r);
    for (const L of G.legs) {
      for (const side of [L.entrySide, L.exitSide]) {
        const hit = laneAtCircle(L, side, G.Ri);
        assert.ok(hit, `${name} ${L.id}`);
        near(Math.hypot(hit.p.x, hit.p.y), G.Ri, 1e-6, `${name} ${L.id} on the circle`);
        // Half a lane from the curb's arc, square to it, when the crossing is on the curve.
        const d = Math.hypot(hit.p.x - side.O.x, hit.p.y - side.O.y);
        if (hit.p.x * L.u.x + hit.p.y * L.u.y < side.sO) near(d, side.R + side.W / 2, 1e-6, `${name} ${L.id} mid lane`);
        // The two ways of measuring the middle of the lane, square to the curb and square to the leg, agree near its start.
        near(Math.hypot(hit.p.x - crossing(L, side.exit, G.Ri).x, hit.p.y - crossing(L, side.exit, G.Ri).y), 0, 3.5, `${name} ${L.id} by stations`);
      }
    }
  }
});

test('entry angle: half the turn from entry to next exit when that exit is near, else against the circulating way', () => {
  const r = defaultRoundabout();
  const e = evaluate(r, {});
  for (const L of e.legs) {
    const A = L.entryAngle;
    assert.equal(A.method, 1);
    assert.ok(A.apart > 40 && A.apart < 100);
    const way = (p, q) => Math.atan2(q.y - p.y, q.x - p.x);
    let turn = ((way(A.a, A.b) - way(A.c, A.d)) * 180) / Math.PI;
    turn = ((turn % 360) + 540) % 360 - 180;
    near(A.phi, turn / 2, 1e-6, `${L.id} from its own lines`);
    assert.ok(A.phi > 20 && A.phi < 22);
  }
  // Far apart, the other method: the angle at the middle of the circulating roadway.
  const big = evaluate(with_({ icd: 220, circWidth: 20 }), {}).legs[0].entryAngle;
  assert.equal(big.method, 2);
  near(Math.hypot(big.c.x - 6000000, big.c.y - 2000000), 100, 1e-6, 'c is mid roadway');
  assert.ok(big.phi > 20 && big.phi < 45, String(big.phi));
  // The setting that chooses between them.
  assert.equal(evaluate(r, { 'angle.entry.near': 0 }).legs[0].entryAngle.method, 2);
  // Below 20 degrees it warns and says how to open the angle.
  const flat = check(evaluate(with_({}, { splitterWidth: 8, entryWidth: 15, exitWidth: 15 }), {}), 'entry-angle');
  assert.equal(flat.status, 'warn');
  assert.ok(flat.value < 20);
  assert.match(flat.fix, /^To open the angle on every leg, make the splitter island wider/);
  assert.equal(flat.where.lines.length, 8);
  // The legs of a T: the one with no leg on its right has the full circle ahead of it.
  const T = defaultRoundabout(); T.legs = [0, 90, 270].map((b) => defaultLeg(b));
  assert.deepEqual(evaluate(T, {}).legs.map((L) => L.entryAngle.method), [1, 1, 2]);
  assert.equal(entryAngle(geometry(T), 2, 100).apart, null);
});

test('view angle: from the entering car to the one as far back as it has to be seen', () => {
  const e = evaluate(defaultRoundabout(), {});
  for (const L of e.legs) {
    const v = L.viewAngle, tri = L.isd.entering;
    assert.deepEqual(v.to, tri.end);
    const ahead = Math.atan2(v.ahead.y - v.at.y, v.ahead.x - v.at.x), to = Math.atan2(v.to.y - v.at.y, v.to.x - v.at.x);
    near(v.angle, (((to - ahead) * 180) / Math.PI + 360) % 360, 1e-6, L.id);
  }
  assert.equal(check(e, 'view-angle').status, 'pass');
  const strict = check(evaluate(defaultRoundabout(), { 'angle.view.max': 90 }), 'view-angle');
  assert.equal(strict.status, 'warn');
  assert.equal(strict.where.legs.length, 4);
  // Turning a leg away from the one its drivers look back at opens the angle; turning it nearer closes it.
  const turned = (d) => { const r = defaultRoundabout(); r.legs[0].bearing = (d + 360) % 360; return evaluate(r, {}).legs[0].viewAngle.angle; };
  assert.ok(turned(10) > e.legs[0].viewAngle.angle + 5 && turned(-10) < e.legs[0].viewAngle.angle - 5);
});

test('crosswalks: set back from the yield line, square to the leg, with the refuge measured in the island', () => {
  const r = with_({}, { crosswalkSetback: 25, crosswalkWidth: 12 });
  r.legs[1].offsetLeft = 6;
  const G = geometry(r), e = evaluate(r, {});
  for (const [i, L] of G.legs.entries()) {
    const X = L.crosswalk, use = e.legs[i].crosswalk;
    // The yield and exit lines come no nearer than the setback.
    const lines = flattenChain([L.entrance], 0.5).concat(flattenChain([L.exitLine], 0.5));
    const farthest = Math.max(...lines.map((p) => p.x * L.u.x + p.y * L.u.y));
    near(X.s1 - farthest, 25, 0.01, `${L.id} setback`);
    near(X.s2 - X.s1, 12, 1e-9, `${L.id} width`);
    // The island's own outline, cut across at the crosswalk.
    const ring = flattenChain(L.splitter, 0.5);
    for (const s of [X.s1, X.s2]) {
      const cut = [];
      ring.forEach((p, k) => {
        const q = ring[(k + 1) % ring.length], a = p.x * L.u.x + p.y * L.u.y - s, b = q.x * L.u.x + q.y * L.u.y - s;
        if (a > 0 !== b > 0) { const t = a / (a - b), x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t; cut.push(x * L.rIn.x + y * L.rIn.y); }
      });
      assert.equal(cut.length, 2);
      assert.ok(use.refuge <= Math.abs(cut[0] - cut[1]) + 0.01, `${L.id} refuge ${use.refuge} against ${Math.abs(cut[0] - cut[1])}`);
    }
    assert.ok(use.entry >= 18 - 0.01 && use.entry < 20 && use.exit >= 21 - 0.01 && use.exit < 24, `${use.entry} ${use.exit}`);
    assert.ok(use.speedIn > 15 && use.speedIn < 30 && use.speedOut > 15 && use.speedOut < 35);
    assert.equal(e.geometry.crosswalks[i].leg, L.id);
    for (const bar of e.geometry.crosswalks[i].bars) assert.equal(bar.length, 4);
    assert.ok(e.geometry.crosswalks[i].bars.length >= 8);
  }
  assert.equal(check(e, 'crosswalks').status, 'pass');
});

test('crosswalks: too near the circle warns, nowhere to wait fails, none is only said', () => {
  const close = check(evaluate(with_({}, { crosswalkSetback: 12 }), {}), 'crosswalks');
  assert.equal(close.status, 'warn');
  assert.match(close.fix, /at least 20 ft, so a car waiting to enter does not stop on it/);
  const narrow = check(evaluate(with_({}, { splitterWidth: 4.5, crosswalkSetback: 60 }), {}), 'crosswalks');
  assert.equal(narrow.status, 'fail');
  assert.ok(narrow.value < 6 && narrow.where.points.length === 4);
  const none = evaluate(with_({}, { crosswalkSetback: 0 }), {});
  assert.equal(check(none, 'crosswalks').status, 'info');
  assert.equal(none.legs[0].crosswalk, null);
  assert.deepEqual([none.geometry.crosswalks.length, none.geometry.layers.crossing.length], [0, 0]);
  // A long way back on a short island: past its nose there is no island at all.
  const past = check(evaluate(with_({}, { splitterLength: 20, crosswalkSetback: 100, splitterWidth: 10, entryRadius: 30, exitRadius: 40, entryWidth: 13, exitWidth: 13 }), {}), 'crosswalks');
  assert.equal(past.status, 'fail');
  assert.match(past.items[0].text, /with no splitter island to wait in between/);
  assert.match(past.fix, /longer, or move the crosswalk nearer/);
  // A short island on a slow road warns; a middling one on a fast road is only a remark.
  const e = evaluate(with_({}, { splitterLength: 110, approachSpeed: 45 }), {});
  assert.ok(check(e, 'crosswalks').items.some((i) => i.status === 'info' && /150 ft or more/.test(i.text)));
});

function dense(chain) {
  const flat = flattenChain(chain, 0.05);
  return flat.flatMap((b, k) => {
    if (!k) return [b];
    const a = flat[k - 1], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05);
    return n > 40000 ? [b] : Array.from({ length: n }, (_, q) => ({ x: a.x + ((b.x - a.x) * (q + 1)) / n, y: a.y + ((b.y - a.y) * (q + 1)) / n }));
  });
}

const C = { x: 6000000, y: 2000000 };
const row = (id, pts, closed = false) => ({ id, kind: 'line', name: `Line ${id}`, use: 'right_of_way', closed, points: pts.map(([x, y, bulge]) => ({ x: C.x + x, y: C.y + y, z: null, ...(bulge ? { bulge } : {}) })) });
const measure = (lines, r = defaultRoundabout()) => { const G = geometry(r); return { G, R: rightOfWay(G, limitLines(lines, C, designReach(G) + LINE_REACH)) }; };

test('right of way: the least room to a line, on either side of it', () => {
  const { R } = measure([row('L1', [[-1, 80, 0], [80, 80], [80, -1]])]);
  // The corner of the circle nearest the square corner is inside; the legs run out past the lines.
  assert.ok(R.gap < 0);
  // A line past everything, along the east side of the north and south legs.
  const G = geometry(defaultRoundabout()), N = G.legs[0];
  const north = measure([row('L1', [[40, 300], [40, N.T1x.y]])]).R;
  // Where its curve begins, the exit curb of the north leg is 8 ft of island and 21 ft of lane from the middle of the road.
  near(north.gap, 40 - 29, 1e-6, 'room beside the north leg');
  assert.deepEqual([north.leg, north.what, north.line], ['N', 'the exit curb of the North leg', { id: 'L1', name: 'Line L1' }]);
  assert.equal(N.hw + N.exitWidth, 29);
  // Right against the circle: an arc of the circle's own shape, 5 ft out, drawn as a closed curve.
  const ring = measure([row('L2', [[-300, 0, 1], [300, 0, 1]], true)]).R;
  assert.ok(ring.gap > 0);
  near(ring.circle.gap, 300 - 65, 0.02, 'to a round line about the same middle');
});

test('right of way: a lot beside the design is a place to keep out of, and a corner that points at the curb is found', () => {
  const lot = measure([row('L3', [[44, 44], [300, 44], [300, 300], [44, 300]], true)]).R;
  assert.ok(lot.gap < 0 && lot.gap > -10, String(lot.gap));
  assert.ok(lot.outside > 0);
  const away = measure([row('L3', [[60, 60], [300, 60], [300, 300], [60, 300]], true)]).R;
  assert.ok(away.gap > 5);
  assert.equal(away.outside, 0);
  // A spike pointing at the curb between the North leg and the East leg: the room is to its tip, wherever that is.
  const { G } = measure([]);
  const curb = dense(G.corners.flatMap((c) => c.chain.filter((p) => p.tag === 'curb')));
  for (const [x, y] of [[48.8, 48.8], [50.03, 47.41], [36.7, 71.3], [80.21, 33.77]]) {
    const spike = measure([row('L4', [[x + 60, y + 90], [x, y], [x + 90, y + 60]])]).R;
    near(spike.gap, Math.min(...curb.map((p) => Math.hypot(p.x - x, p.y - y))), 0.02, `to a tip at ${x}, ${y}`);
    near(Math.hypot(spike.on.x - x, spike.on.y - y), 0, 1e-6, 'the tip is the place named');
  }
});

test('right of way: a line through the very middle is crossed, as one a hair beside it is', () => {
  const across = { straight: [[0, -400], [0, 400]], askew: [[-300, -170], [300, 170]], corner: [[0, 300], [0, 0], [300, 0]], 'an end there': [[0, 0], [250, 90]] };
  for (const [name, pts] of Object.entries(across)) {
    const on = measure([row('L1', pts)]).R, beside = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => measure([row('L1', pts.map(([x, y]) => [x + 0.011 * i, y + 0.017 * j]))]).R.gap);
    assert.ok(beside.some((g) => Math.abs(on.gap - g) < 0.05), `${name}: ${on.gap}, beside it ${beside.join(' or ')}`);
    if (name !== 'an end there') assert.ok(on.gap < -40 && on.outside > 1000, `${name}: ${on.gap}`);
  }
});

test('right of way: the area beyond it is the area counted square by square', () => {
  const lines = [row('L1', [[60, -400], [60, 400]]), row('L2', [[-400, 120], [400, 120]])];
  const { G, R } = measure(lines);
  const ring = flattenChain(G.landTake.chain, 1);
  const inside = (x, y) => { let c = false; for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) { const p = ring[a], q = ring[b]; if (p.y > y !== q.y > y && x < p.x + ((y - p.y) * (q.x - p.x)) / (q.y - p.y)) c = !c; } return c; };
  let count = 0;
  for (let x = -260; x < 260; x += 1) for (let y = -260; y < 260; y += 1) if (inside(x + 0.5, y + 0.5) && (x + 0.5 > 60 || y + 0.5 > 120)) count++;
  near(R.outside, count, count * 0.01, 'area beyond');
  // The rings the page fills cover the same ground: the east line's reach out to a far circle.
  const rings = beyondRings(lines[0], C, 500);
  assert.equal(rings.length, 1);
  assert.ok(rings[0].every((p) => Math.hypot(p.x - C.x, p.y - C.y) > 59.9));
});

test('right of way: the check in words, on every change', () => {
  const none = evaluate(defaultRoundabout(), {});
  assert.equal(none.rightOfWay, null);
  assert.equal(check(none, 'right-of-way').status, 'info');
  assert.match(check(none, 'right-of-way').explain, /^No right of way line is drawn\. Draw a polyline/);

  const line = row('L1', [[40, 300], [40, 75]]);
  const ok = evaluate(defaultRoundabout(), {}, { objects: [line, { ...line, id: 'L9', use: undefined, points: [{ x: C.x, y: C.y, z: null }, { x: C.x + 1, y: C.y, z: null }] }] });
  assert.equal(check(ok, 'right-of-way').status, 'pass');
  assert.equal(check(ok, 'right-of-way').value, ok.rightOfWay.gap);

  const wide = evaluate(with_({}, { exitWidth: 26 }), {}, { objects: [line] });
  assert.equal(check(wide, 'right-of-way').status, 'warn');
  const over = evaluate(with_({}, { exitWidth: 26, splitterWidth: 30, exitRadius: 40, entryRadius: 30 }), {}, { objects: [line] });
  const c = check(over, 'right-of-way');
  assert.equal(c.status, 'fail', String(c.value));
  assert.match(c.items.find((i) => i.leg === 'N').text, /^The exit curb of the North leg runs \d+(\.\d)? ft beyond Line L1\.$/);
  assert.match(c.items[c.items.length - 1].text, /square feet of the design lies beyond the right of way/);
  assert.ok(c.fix.includes('Line L1') && c.where.lines.length && c.where.points.length);
  const far = evaluate(defaultRoundabout(), {}, { objects: [row('L1', [[2000, 0], [2000, 50]])] });
  assert.equal(check(far, 'right-of-way').status, 'pass');
  assert.equal(far.rightOfWay.gap, null);
  // A limit of its own: ten feet kept clear for a trench.
  assert.equal(check(evaluate(defaultRoundabout(), { 'row.clear': 15 }, { objects: [line] }), 'right-of-way').status, 'fail');
});
