// The 3D view's picking (public/js/draw3d/pick3.js): the nearest grip within a few pixels, one behind a surface or in a
// crowded set skipped; lines and points by distance on screen; surfaces by the ray, at the right point at state plane
// feet; the nearest to the eye winning, a line on a surface winning over it; and the two drag helpers (a point moved
// level with the ground, the level changed by an Alt drag) answering finite, sensible numbers even when the ray runs flat
// or straight down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pick3, hitSurface, pointUnder, levelPoint, levelChange, levelOnUpright, promptPoint } from '../../public/js/draw3d/pick3.js';
import { buildScene3 } from '../../public/js/draw3d/scene3.js';
import { createCamera3 } from '../../public/js/draw3d/camera3.js';

const SP = { x: 6636000.25, y: 1976700.75 };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} is not within ${tol} of ${b}`);

function grid(nx, ny, step, zf, x0 = SP.x, y0 = SP.y) {
  const pts = [], tris = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) pts.push({ x: x0 + i * step, y: y0 + j * step, z: zf(i * step, j * step) });
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; tris.push([a, a + 1, a + nx + 1], [a, a + nx + 1, a + nx]); }
  return { pts, tris };
}
const surface = (id, mesh, extra = {}) => ({ id, kind: 'surface', shape: { paths: [], points: [], mesh, contours: [] }, ...extra });
const lineObj = (id, pts, extra = {}) => ({ id, kind: 'line', shape: { paths: [{ pts, closed: false, tag: 'line' }], points: [], mesh: null, contours: [] }, ...extra });
const pointObj = (id, p, extra = {}) => ({ id, kind: 'point', shape: { paths: [], points: [p], mesh: null, contours: [] }, ...extra });
// Each of these is checked in a perspective picture and in a parallel one: picking is the same in both.
let parallel = false;
const both = (name, fn) => {
  for (const p of [false, true]) test(p ? `${name} (in a parallel picture)` : name, () => { parallel = p; try { fn(); } finally { parallel = false; } });
};
function camFor(scene, view = 'sw', w = 1200, h = 800) {
  const cam = createCamera3({ w, h, parallel });
  cam.view(view, scene.bounds);
  return cam;
}

both('a click on a surface finds the right point on it, at state plane feet', () => {
  const slope = (x, y) => 100 + 0.02 * x - 0.01 * y;
  const s = buildScene3([surface('S1', grid(21, 21, 10, slope))]);
  const cam = camFor(s);
  for (const [sx, sy] of [[600, 400], [520, 380], [680, 430]]) {
    const h = hitSurface(s, cam, sx, sy);
    assert.ok(h, 'something under the cursor');
    assert.equal(h.id, 'S1');
    near(h.point.z, slope(h.point.x - SP.x, h.point.y - SP.y), 1e-3, 'on the plane');
    const back = cam.project(h.point);
    near(back.x, sx, 0.01); near(back.y, sy, 0.01);
    const p = pick3(s, cam, sx, sy);
    assert.deepEqual([p.type, p.id, p.part], ['object', 'S1', 'surface']);
    assert.deepEqual(pointUnder(s, cam, sx, sy), h.point);
  }
  assert.equal(pick3(s, cam, 5, 5), null, 'empty space');
  assert.equal(pointUnder(s, cam, 5, 5), null);
});

both('of two surfaces one above the other the nearer to the eye wins, from above and from below the upper one', () => {
  const s = buildScene3([surface('LOW', grid(11, 11, 20, () => 100)), surface('HIGH', grid(11, 11, 20, () => 130))]);
  const cam = camFor(s, 'top');
  assert.equal(pick3(s, cam, 600, 400).id, 'HIGH');
  // From between them, looking north level: down the screen meets the lower one, up the screen the upper one from below.
  const mid = createCamera3({ w: 1000, h: 700, target: { x: SP.x + 100, y: SP.y + 100, z: 115 }, yaw: 0, pitch: 0, dist: 150 });
  assert.equal(pick3(s, mid, 500, 500).id, 'LOW');
  assert.equal(pick3(s, mid, 500, 200).id, 'HIGH');
  near(pick3(s, mid, 500, 200).point.z, 130, 1e-3);
});

both('a line within a few pixels is picked, and a line lying on a surface wins over the surface', () => {
  const flat = (x, y) => 50;
  const s = buildScene3([surface('S1', grid(11, 11, 20, flat)), lineObj('L1', [{ x: SP.x + 20, y: SP.y + 100, z: null }, { x: SP.x + 180, y: SP.y + 100, z: null }])]);
  const cam = camFor(s);
  const m = cam.project({ x: SP.x + 100, y: SP.y + 100, z: 50 });
  const on = pick3(s, cam, m.x + 2, m.y + 3);
  assert.deepEqual([on.id, on.part], ['L1', 'line']);
  near(on.point.z, 50, 1e-3);
  assert.ok(Math.abs(on.point.y - (SP.y + 100)) < 1e-3, 'the point on the line');
  const off = pick3(s, cam, m.x, m.y + 30);
  assert.equal(off.id, 'S1', 'away from the line the surface is picked');
});

both('a line or point hidden under a surface is not picked through it; one above it is', () => {
  const s = buildScene3([
    surface('S1', grid(11, 11, 20, () => 50)),
    lineObj('UNDER', [{ x: SP.x + 20, y: SP.y + 100, z: 40 }, { x: SP.x + 180, y: SP.y + 100, z: 40 }]),
    lineObj('OVER', [{ x: SP.x + 100, y: SP.y + 20, z: 60 }, { x: SP.x + 100, y: SP.y + 180, z: 60 }]),
    pointObj('PU', { x: SP.x + 60, y: SP.y + 60, z: 30 }),
  ]);
  const cam = camFor(s);
  let q = cam.project({ x: SP.x + 50, y: SP.y + 100, z: 40 });
  assert.equal(pick3(s, cam, q.x, q.y).id, 'S1', 'the surface hides the line under it');
  q = cam.project({ x: SP.x + 100, y: SP.y + 150, z: 60 });
  assert.equal(pick3(s, cam, q.x, q.y).id, 'OVER');
  q = cam.project({ x: SP.x + 60, y: SP.y + 60, z: 30 });
  assert.equal(pick3(s, cam, q.x, q.y).id, 'S1', 'the point under it too');
  // With no surface in the way the same line is picked.
  const bare = buildScene3([lineObj('UNDER', [{ x: SP.x + 20, y: SP.y + 100, z: 40 }, { x: SP.x + 180, y: SP.y + 100, z: 40 }])]);
  const c2 = camFor(bare);
  q = c2.project({ x: SP.x + 50, y: SP.y + 100, z: 40 });
  assert.equal(pick3(bare, c2, q.x, q.y).id, 'UNDER');
});

test('two lines at one place on screen: the one nearer the eye wins', () => {
  const s = buildScene3([
    lineObj('FAR', [{ x: SP.x, y: SP.y + 200, z: 0 }, { x: SP.x + 200, y: SP.y + 200, z: 0 }]),
    lineObj('NEAR', [{ x: SP.x, y: SP.y, z: 0 }, { x: SP.x + 200, y: SP.y, z: 0 }]),
  ]);
  const cam = createCamera3({ w: 1000, h: 700 });
  cam.fit(s.bounds);
  cam.orbitTo(0, 0);   // Front: both lines on the horizon line of the screen
  const a = cam.project({ x: SP.x + 100, y: SP.y, z: 0 }), b = cam.project({ x: SP.x + 100, y: SP.y + 200, z: 0 });
  assert.ok(Math.abs(a.y - b.y) < 6, 'they meet on screen');
  assert.equal(pick3(s, cam, a.x, (a.y + b.y) / 2).id, 'NEAR');
});

test('a segment running behind the eye is cut there and still picked by its visible part', () => {
  const s = buildScene3([lineObj('L', [{ x: SP.x - 5000, y: SP.y, z: 10 }, { x: SP.x + 5000, y: SP.y, z: 10 }])]);
  const cam = createCamera3({ w: 800, h: 600, target: { x: SP.x, y: SP.y - 20, z: 0 }, dist: 30, yaw: 90, pitch: 10 });
  const r = cam.project({ x: SP.x + 40, y: SP.y, z: 10 });
  assert.ok(r.ok);
  const p = pick3(s, cam, r.x, r.y);
  assert.ok(p && p.id === 'L');
  assert.ok(Number.isFinite(p.point.x) && Number.isFinite(p.depth));
});

both('the nearest grip within a few pixels is caught first, and one behind a surface is not', () => {
  const pts = [{ x: SP.x, y: SP.y, z: 10 }, { x: SP.x + 30, y: SP.y, z: 10 }, { x: SP.x + 30.001, y: SP.y + 300, z: 10 }];
  const s = buildScene3([lineObj('L', pts, { selected: true, grips: pts.map((p, i) => ({ path: `points.${i}`, ...p })) })]);
  const cam = camFor(s);
  const g = cam.project(pts[1]);
  const hit = pick3(s, cam, g.x + 3, g.y - 2);
  assert.deepEqual([hit.type, hit.id, hit.path, hit.index], ['grip', 'L', 'points.1', 1]);
  near(hit.point.x, SP.x + 30, 1e-9);
  const mid = cam.project({ x: SP.x + 15, y: SP.y, z: 10 });
  assert.ok(Math.hypot(mid.x - g.x, mid.y - g.y) > 10);
  assert.deepEqual([pick3(s, cam, mid.x, mid.y).type, pick3(s, cam, mid.x, mid.y).part], ['object', 'line'], 'too far for a grip, on the line');
  assert.equal(pick3(s, cam, g.x + 3, g.y, { objects: false }).type, 'grip');
  assert.equal(pick3(s, cam, g.x + 40, g.y + 40, { objects: false }), null, 'grips only: nothing there');

  // A point under a roof: its grip is hidden from above, seen from below the roof's level looking across.
  const roof = grid(5, 5, 50, () => 100);
  const under = { x: SP.x + 100, y: SP.y + 100, z: 50 };
  const s2 = buildScene3([surface('ROOF', roof), pointObj('P', under, { selected: true, grips: [{ path: 'at', ...under }] })]);
  const top = camFor(s2, 'top');
  const q = top.project(under);
  const p = pick3(s2, top, q.x, q.y);
  assert.equal(p.id, 'ROOF', 'the roof, not the hidden grip');
});

both('a 5,000 point surface: its grips cannot be caught while too crowded to show, and can once she zooms in', () => {
  const mesh = grid(100, 50, 4, (x) => 120 - 0.02 * x);
  const grips = mesh.pts.map((p, i) => ({ path: `points.${i}`, ...p }));
  const s = buildScene3([surface('S1', mesh, { selected: true, grips })]);
  const cam = camFor(s);
  const v = mesh.pts[2550], q = cam.project(v);
  assert.equal(pick3(s, cam, q.x, q.y).type, 'object', 'crowded: the surface itself');
  cam.zoomAt(q.x, q.y, 10, v);
  const q2 = cam.project(v);
  const g = pick3(s, cam, q2.x, q2.y);
  assert.deepEqual([g.type, g.path], ['grip', 'points.2550']);
});

both('levelPoint: the cursor meets the grip\'s own level, so the point moves level with the ground', () => {
  const s = buildScene3([surface('S1', grid(11, 11, 20, () => 100))]);
  const cam = camFor(s);
  const anchor = { x: SP.x + 100, y: SP.y + 100, z: 104.5 };
  for (const [sx, sy] of [[600, 400], [300, 500], [900, 250]]) {
    const p = levelPoint(cam, sx, sy, anchor.z, anchor);
    assert.equal(p.z, 104.5);
    const back = cam.project(p);
    near(back.x, sx, 1e-4); near(back.y, sy, 1e-4);
  }
  // Front view: the level plane is edge on. The point still moves sideways with the cursor and keeps its level.
  cam.view('front');
  const a = cam.project(anchor);
  const p1 = levelPoint(cam, a.x + 50, a.y + 200, anchor.z, anchor);
  assert.equal(p1.z, 104.5);
  assert.ok(Number.isFinite(p1.x) && Number.isFinite(p1.y));
  assert.ok(p1.x > anchor.x + 1, 'east with the cursor');
  near(p1.y, anchor.y, 1e-6, 'no lurch toward or away from her');
  // Top view: straight down, exact.
  cam.view('top');
  const t = cam.project({ x: SP.x + 30, y: SP.y + 70, z: 104.5 });
  const p2 = levelPoint(cam, t.x, t.y, 104.5, anchor);
  near(p2.x, SP.x + 30, 1e-6); near(p2.y, SP.y + 70, 1e-6);
  // The ray pointing up, away from a level below: no wild answer.
  cam.view('sw');
  const sky = levelPoint(cam, 600, 0, -5000, anchor);
  assert.ok([sky.x, sky.y, sky.z].every(Number.isFinite));
  assert.ok(Math.hypot(sky.x - anchor.x, sky.y - anchor.y) < 20 * cam.radius + cam.far());
  const nothing = levelPoint(cam, NaN, NaN, NaN, null);
  assert.ok([nothing.x, nothing.y, nothing.z].every(Number.isFinite));
});

test('levelPoint at 2, 5 and 10 times vertical scale: the grip stays under the cursor, as at true scale', () => {
  // The review's case: a corner view of a 300 ft drawing 0 to 110 ft high, a grip at 100 ft, the cursor moved 20 and
  // 40 px up and down. The flatness test was made on the true ray, whose climb is divided by the scale, so at 10 times
  // every ray counted as flat and the point moved only sideways, 20 to 40 px from the cursor.
  const box = { x0: 6638800, y0: 1987200, z0: 0, x1: 6639100, y1: 1987500, z1: 110 };
  const g = { x: 6638950, y: 1987350, z: 100 };
  for (const vs of [1, 2, 5, 10]) {
    const cam = createCamera3({ w: 864, h: 375, vscale: vs });
    cam.view('sw', box);
    const s = cam.project(g);
    for (const dy of [-40, -20, 20, 40]) {
      const p = levelPoint(cam, s.x, s.y + dy, g.z, g);
      assert.equal(p.z, 100, 'the level stays');
      const back = cam.project(p);
      near(Math.hypot(back.x - s.x, back.y - (s.y + dy)), 0, 1e-3, `at ${vs} times, ${dy} px: the point lands under the cursor`);
      assert.ok(Math.hypot(p.x - g.x, p.y - g.y) > 5, `at ${vs} times, ${dy} px: the point moved`);
    }
  }
  // Seen nearly edge on in view space (Front at 10 times), the upright plane still takes over: no wild answer.
  const cam = createCamera3({ w: 864, h: 375, vscale: 10, target: g, yaw: 0, pitch: 0, dist: 300 });
  const a = cam.project(g);
  const side = levelPoint(cam, a.x + 50, a.y + 3, g.z, g);
  assert.ok(side.x > g.x + 1, 'east with the cursor');
  near(side.y, g.y, 1e-6, 'no lurch toward or away from her');
});

both('levelChange: a drag up raises the point, by the feet the cursor moved up the upright line through it', () => {
  const s = buildScene3([surface('S1', grid(11, 11, 20, () => 100))]);
  const cam = camFor(s);
  cam.view('front');
  const anchor = { x: SP.x + 100, y: SP.y + 100, z: 100 };
  const a = cam.project(anchor), b = cam.project({ ...anchor, z: 110 });
  near(levelChange(cam, anchor, { x: a.x, y: a.y }, { x: b.x, y: b.y }), 10, 1e-6, 'exactly 10 ft up');
  assert.ok(levelChange(cam, anchor, { x: a.x, y: a.y }, { x: a.x + 80, y: a.y }) === 0 || Math.abs(levelChange(cam, anchor, { x: a.x, y: a.y }, { x: a.x + 80, y: a.y })) < 1e-6, 'sideways changes nothing');
  cam.setVScale(5);
  const b5 = cam.project({ ...anchor, z: 110 });
  near(levelChange(cam, anchor, cam.project(anchor), b5), 10, 1e-6, 'true feet at 5 times');
  // Corner view.
  cam.view('sw');
  const c0 = cam.project(anchor), c1 = cam.project({ ...anchor, z: 97 });
  near(levelChange(cam, anchor, c0, c1), -3, 1e-6);
  // Straight down: the upright line is a dot on screen; a pixel up counts a pixel's worth of feet.
  cam.view('top');
  const d0 = cam.project(anchor);
  const up = levelChange(cam, anchor, d0, { x: d0.x, y: d0.y - 20 });
  near(up, (20 * cam.worldPerPixel(d0.depth)) / cam.vscale, 1e-6);
  assert.ok(up > 0);
  assert.equal(levelOnUpright(cam, 600, 400, { x: cam.target.x, y: cam.target.y }), null, 'the ray runs along the line');
  // Junk in, a finite answer out.
  assert.equal(levelChange(cam, null, d0, d0), 0);
  assert.equal(levelChange(cam, anchor, { x: NaN, y: 0 }, d0), 0);
  const huge = levelChange(cam, anchor, d0, { x: d0.x, y: d0.y - 1e9 });
  assert.ok(Number.isFinite(huge) && Math.abs(huge) <= Math.max(1000, 10 * cam.radius));
});

both('a click at a point prompt takes a level only from a surface or a point that has one (the plan view\'s rule)', () => {
  // The review: a grip's drawn level, a curb's or a line's draped level was taken as the point's level, so a line drawn
  // from the surface to a curb off it dropped 103 ft, and POINT on a no-level grip saved level 0.
  const ground = grid(11, 11, 20, () => 103);
  const edge = [{ x: SP.x + 40, y: SP.y + 60, z: null }, { x: SP.x + 160, y: SP.y + 60, z: null }];
  const curb = [{ x: SP.x + 400, y: SP.y, z: null }, { x: SP.x + 400, y: SP.y + 200, z: null }];
  const spot = { x: SP.x + 300, y: SP.y + 300, z: 104.25 };
  const s = buildScene3([
    surface('S1', ground),
    lineObj('L1', edge, { selected: true, grips: edge.map((p, i) => ({ path: `points.${i}`, ...p })) }),
    lineObj('L2', curb),
    pointObj('P1', spot),
  ], { drapes: [{ pts: [{ x: SP.x + 500, y: SP.y }, { x: SP.x + 500, y: SP.y + 200 }], tag: 'curb', id: 'leg:S' }] });
  const cam = createCamera3({ w: 1200, h: 800, parallel });
  cam.view('top', s.bounds);
  const nodes = { L1: edge, L2: curb, P1: [spot], S1: ground.pts };
  const opts = { snap: true, nodesOf: (id) => nodes[id] || null };
  const at = (w) => { const q = cam.project({ ...w, z: Number.isFinite(w.z) ? w.z : s.levelAt(w.x, w.y) }); return [q.x, q.y]; };
  // A grip of a line with no level: its exact place and no level (it is drawn on the ground at 103 ft).
  let r = promptPoint(s, cam, ...at(edge[0]), opts);
  assert.equal(r.kind, 'grip');
  assert.deepEqual(r.point, { x: edge[0].x, y: edge[0].y });
  // A point on the surface: its level there.
  r = promptPoint(s, cam, ...at({ x: SP.x + 33.3, y: SP.y + 147.7, z: 103 }), { snap: false });
  assert.equal(r.kind, 'surface');
  near(r.point.z, 103, 1e-3);
  // A line off the surface with no level, and a draped curb: the plan place only, never the level they are drawn at.
  r = promptPoint(s, cam, ...at({ x: SP.x + 400, y: SP.y + 77, z: null }), opts);
  assert.deepEqual([r.kind, r.id, 'z' in r.point], ['line', 'L2', false]);
  near(r.point.y, SP.y + 77, 0.5);
  r = promptPoint(s, cam, ...at({ x: SP.x + 500, y: SP.y + 120, z: null }), opts);
  assert.deepEqual([r.kind, r.id, 'z' in r.point], ['line', 'leg:S', false]);
  // Object snap: the end of the curb (no level) and the spot level (104.25 ft) are taken exactly, as in the plan view.
  const end = at(curb[1]);
  r = promptPoint(s, cam, end[0] + 4, end[1] + 3, opts);
  assert.deepEqual([r.kind, r.id, r.point], ['node', 'L2', { x: curb[1].x, y: curb[1].y }]);
  const sp = at(spot);
  r = promptPoint(s, cam, sp[0] + 2, sp[1] - 2, opts);
  assert.deepEqual([r.kind, r.id, r.point], ['node', 'P1', spot]);
  // Snap off: the spot gives its plan place only.
  r = promptPoint(s, cam, sp[0] + 2, sp[1] - 2, { snap: false });
  assert.equal('z' in r.point, false);
  // Empty space: nothing (the page then takes the plan place under the cursor, with no level).
  assert.equal(promptPoint(s, cam, 2, 2, opts), null);
});

test('picking answers null on empty scenes and junk, and never throws', () => {
  const cam = createCamera3();
  assert.equal(pick3(null, cam, 1, 2), null);
  assert.equal(pick3(buildScene3([]), cam, 400, 300), null);
  assert.equal(pick3(buildScene3([]), cam, NaN, 300), null);
  assert.equal(hitSurface(buildScene3([]), cam, 1, 1), null);
});
