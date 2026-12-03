// The 3D view's scene (public/js/draw3d/scene3.js): buffer counts for a known surface, normals facing up, the level
// tint low to high, state plane feet kept to a thousandth of a foot in 32-bit floats, missing levels on the ground (or
// at 0), the curbs draped on the surface, contour majors, the selection outline and grips, grips shown only with room
// on screen, the highest of two surfaces as the ground, and bad input that never throws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScene3, groundSampler, levelRGB, niceStep, rgba, gripSetsShown, levelsIn, LINE_GROUPS, LEVEL_STOPS } from '../../public/js/draw3d/scene3.js';
import { createCamera3 } from '../../public/js/draw3d/camera3.js';

const SP = { x: 6636000.25, y: 1976700.75 };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} is not within ${tol} of ${b}`);

/** A grid surface nx by ny, step ft apart, from (x0, y0), levels from zf(x, y) in local feet. */
function grid(nx, ny, step, zf, x0 = SP.x, y0 = SP.y) {
  const pts = [], tris = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) pts.push({ x: x0 + i * step, y: y0 + j * step, z: zf(i * step, j * step) });
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; tris.push([a, a + 1, a + nx + 1], [a, a + nx + 1, a + nx]); }
  return { pts, tris };
}
const surface = (id, mesh, extra = {}) => ({ id, kind: 'surface', shape: { paths: [], points: [], mesh, contours: [] }, ...extra });
/** Local point i of a flat Float32 list, back in true feet. */
const at = (scene, arr, i) => ({ x: scene.origin.x + arr[i * 3], y: scene.origin.y + arr[i * 3 + 1], z: scene.origin.z + arr[i * 3 + 2] });

test('a 3 by 3 surface gives 9 vertices, 8 triangles, 16 edges, normals facing up and a low to high tint', () => {
  const mesh = grid(3, 3, 10, (x) => 100 + 0.1 * x);
  const s = buildScene3([surface('S1', mesh)]);
  assert.equal(s.counts.verts, 9);
  assert.equal(s.counts.tris, 8);
  assert.equal(s.surf.idx.length, 24);
  assert.equal(s.counts.edges, 16, 'each edge once');
  assert.equal(s.counts.sel, 0, 'nothing selected');
  assert.equal(s.counts.grips, 0);
  for (let i = 0; i < 9; i++) {
    const n = [s.surf.nrm[i * 3], s.surf.nrm[i * 3 + 1], s.surf.nrm[i * 3 + 2]];
    near(Math.hypot(...n), 1, 1e-6, 'unit normal');
    assert.ok(n[2] > 0.99, 'faces up');
    assert.ok(n[0] < 0, 'leans away from the rise to the east');
  }
  // West edge is lowest (bluest), east edge highest.
  const lo = [...s.surf.col.subarray(0, 4)], hi = [...s.surf.col.subarray(8, 12)];
  assert.deepEqual(lo.slice(0, 3), LEVEL_STOPS[0][1]);
  assert.deepEqual(hi.slice(0, 3), LEVEL_STOPS[LEVEL_STOPS.length - 1][1]);
  for (const g of LINE_GROUPS) {
    const L = s.lines[g];
    assert.equal(L.seg.length, L.n * 6); assert.equal(L.col.length, L.n * 4); assert.equal(L.wid.length, L.n);
  }
  assert.ok(s.counts.grid > 4, 'a ground grid');
  assert.deepEqual(s.bounds, { x0: SP.x, y0: SP.y, z0: 100, x1: SP.x + 20, y1: SP.y + 20, z1: 102 });
});

test('state plane feet keep a thousandth of a foot: every buffer is relative to the scene origin', () => {
  const mesh = grid(20, 20, 7.123, (x, y) => 250 + 0.01 * x - 0.02 * y);
  mesh.pts[17].x += 0.0042;
  const line = { id: 'L1', kind: 'line', shape: { paths: [{ pts: [{ x: SP.x + 1.001, y: SP.y + 2.002, z: 251.003 }, { x: SP.x + 99.999, y: SP.y + 50.505, z: 249.997 }], closed: false, tag: 'line' }], points: [], mesh: null, contours: [] } };
  const pt = { id: 'P1', kind: 'point', shape: { paths: [], points: [{ x: SP.x + 33.333, y: SP.y + 44.444, z: 255.555, label: 'A' }], mesh: null, contours: [] } };
  const s = buildScene3([surface('S1', mesh), line, pt]);
  assert.ok(Math.abs(s.origin.x - SP.x) < 200 && Math.abs(s.origin.y - SP.y) < 200, 'the origin is the middle of the drawing');
  for (let i = 0; i < mesh.pts.length; i++) {
    const p = at(s, s.surf.pos, i);
    near(p.x, mesh.pts[i].x, 1e-3); near(p.y, mesh.pts[i].y, 1e-3); near(p.z, mesh.pts[i].z, 1e-3);
  }
  const L = s.lines.paths;
  near(s.origin.x + L.seg[0], SP.x + 1.001, 1e-3); near(s.origin.y + L.seg[4], SP.y + 50.505, 1e-3); near(s.origin.z + L.seg[5], 249.997, 1e-3);
  const P = at(s, s.points.pos, 0);
  near(P.x, SP.x + 33.333, 1e-3); near(P.y, SP.y + 44.444, 1e-3); near(P.z, 255.555, 1e-3);
  for (const v of s.surf.pos) assert.ok(Math.abs(v) < 1000, 'small numbers only');
  assert.equal(s.labels[0].text, 'A 255.56');
});

test('a missing level sits on the ground under it (the highest surface), or at 0 where there is none', () => {
  const low = grid(5, 5, 25, () => 100), high = grid(3, 3, 25, () => 140);
  const pts = [{ x: SP.x + 10, y: SP.y + 10, z: null, label: 'On both' }, { x: SP.x + 90, y: SP.y + 90, z: null }, { x: SP.x + 500, y: SP.y + 500, z: null }];
  const s = buildScene3([surface('S1', low), surface('S2', high), { id: 'P', kind: 'point', shape: { paths: [], points: pts, mesh: null, contours: [] } }]);
  near(at(s, s.points.pos, 0).z, 140, 1e-3, 'the higher surface');
  near(at(s, s.points.pos, 1).z, 100, 1e-3, 'only the lower one there');
  near(at(s, s.points.pos, 2).z, 0, 1e-3, 'no surface');
  assert.equal(s.labels[0].text, 'On both', 'no level written when it has none');
  const g = groundSampler([low.pts && low, high]);
  assert.equal(g(SP.x + 30, SP.y + 30), 140);
  assert.equal(g(SP.x - 1, SP.y), null);
  assert.equal(g(NaN, 3), null);
  assert.equal(groundSampler([])(1, 2), null);
  assert.equal(groundSampler([{ pts: [{ x: 0, y: 0, z: 1 }], tris: [[0, 5, 9]] }])(0, 0), null, 'a triangle with a missing corner is left out');
  // No surfaces at all: everything at 0 or its own level.
  const flat = buildScene3([{ id: 'L', kind: 'line', shape: { paths: [{ pts: [{ x: 1, y: 2, z: null }, { x: 3, y: 4, z: null }], closed: false }], points: [] } }]);
  assert.equal(flat.counts.paths, 1);
  near(flat.origin.z + flat.lines.paths.seg[2], 0, 1e-9);
});

test('draped curbs follow the surface between their points, and a closed ring closes', () => {
  const mesh = grid(21, 21, 10, (x, y) => 100 + 5 * Math.exp(-((x - 100) ** 2 + (y - 100) ** 2) / 2000));
  const ring = { tag: 'curb', closed: true, pts: Array.from({ length: 12 }, (_, i) => ({ x: SP.x + 100 + 60 * Math.cos(i / 2), y: SP.y + 100 + 60 * Math.sin(i / 2) })) };
  const s = buildScene3([surface('S1', mesh)], { drapes: [ring] });
  const L = s.lines.paths;
  assert.ok(L.n > 12 * 3, `densified: ${L.n} pieces`);
  const g = groundSampler([mesh]);
  for (let k = 0; k < L.n * 2; k++) {
    const p = at(s, L.seg, k);
    near(p.z, g(p.x, p.y), 2e-3, 'on the ground');
  }
  // The last piece ends where the first began.
  const first = at(s, L.seg, 0), last = at(s, L.seg, L.n * 2 - 1);
  near(first.x, last.x, 1e-3); near(first.y, last.y, 1e-3);
  assert.deepEqual([...L.col.subarray(0, 4)], rgba('#ffffff'), 'the curb layer colour');
  // A line with its own levels does not drape.
  const own = buildScene3([surface('S1', mesh), { id: 'L', kind: 'line', shape: { paths: [{ pts: [{ x: SP.x, y: SP.y, z: 130 }, { x: SP.x + 200, y: SP.y + 200, z: 131 }] }] } }]);
  assert.equal(own.counts.paths, 1);
});

test('contours split into minor and major lines (every fifth interval) at their own level', () => {
  const mesh = grid(3, 3, 10, () => 100);
  const contours = [108, 109, 110, 111].map((z) => ({ z, pts: [{ x: SP.x, y: SP.y + z - 100 }, { x: SP.x + 10, y: SP.y + z - 100 }, { x: SP.x + 20, y: SP.y + z - 100 }] }));
  const s = buildScene3([{ id: 'S1', kind: 'surface', shape: { paths: [], points: [], mesh, contours } }]);
  assert.equal(s.counts.majors, 2, '110 only, two pieces');
  assert.equal(s.counts.contours, 6);
  near(s.origin.z + s.lines.majors.seg[2], 110, 1e-4);
  assert.ok(s.lines.majors.wid[0] > s.lines.contours.wid[0], 'majors are heavier');
});

test('a selected object shows its outline and grips; the grips are the kind\'s own when given', () => {
  const mesh = grid(4, 3, 10, () => 50);
  const line = { id: 'L1', kind: 'line', selected: true, shape: { paths: [{ pts: [{ x: SP.x, y: SP.y, z: 50 }, { x: SP.x + 10, y: SP.y, z: 51 }, { x: SP.x + 10, y: SP.y + 10, z: 52 }], closed: true, tag: 'line' }], points: [] },
    grips: [{ path: 'points.0', x: SP.x, y: SP.y, z: 50 }, { path: 'points.1', x: SP.x + 10, y: SP.y, z: 51 }, { path: 'points.2', x: SP.x + 10, y: SP.y + 10, z: 52 }] };
  const s = buildScene3([surface('S1', mesh, { selected: true }), line]);
  // Surface outline: 2 * (3 + 2) boundary edges; closed line: 3 pieces.
  assert.equal(s.counts.sel, 10 + 3);
  assert.equal(s.counts.paths, 3, 'closed adds the closing piece');
  assert.equal(s.counts.grips, 12 + 3, 'derived for the surface, given for the line');
  assert.deepEqual(s.grips.list.slice(12).map((g) => g.path), ['points.0', 'points.1', 'points.2']);
  assert.deepEqual(s.grips.sets.map((x) => [x.id, x.first, x.count]), [['S1', 0, 12], ['L1', 12, 3]]);
  assert.equal(s.grips.list[0].path, null, 'a derived grip has no path');
  // Selected surface colours lean toward the selection blue.
  const plain = buildScene3([surface('S1', mesh)]);
  assert.ok(s.surf.col[2] > plain.surf.col[2] || s.surf.col[0] !== plain.surf.col[0]);
  // A grip with no level is on the ground, and says so.
  const g = buildScene3([surface('S1', mesh), { id: 'P', kind: 'point', selected: true, shape: { points: [{ x: SP.x + 5, y: SP.y + 5, z: null }] }, grips: [{ path: 'at', x: SP.x + 5, y: SP.y + 5, z: null }] }]);
  assert.equal(g.grips.list[0].level, null);
  near(g.grips.list[0].z, 50, 1e-9);
});

test('a crowded set of grips is hidden until she zooms in; a lone grip always shows', () => {
  const mesh = grid(71, 71, 4, () => 0);   // 5,041 points, 280 ft square
  const s = buildScene3([surface('S1', mesh, { selected: true }), { id: 'P', kind: 'point', selected: true, shape: { points: [{ x: SP.x + 1, y: SP.y + 1, z: 0 }] } }]);
  const cam = createCamera3({ w: 1200, h: 800 });
  cam.fit(s.bounds);
  assert.deepEqual(gripSetsShown(s, cam), [false, true]);
  cam.zoomAt(600, 400, 12);
  assert.deepEqual(gripSetsShown(s, cam), [true, true]);
  assert.deepEqual(gripSetsShown(buildScene3([]), cam), []);
});

test('the level tint runs low to high and a grid step is a round number', () => {
  assert.deepEqual(levelRGB(0), LEVEL_STOPS[0][1]);
  assert.deepEqual(levelRGB(1), LEVEL_STOPS[LEVEL_STOPS.length - 1][1]);
  assert.deepEqual(levelRGB(-5), LEVEL_STOPS[0][1]);
  assert.deepEqual(levelRGB(NaN), LEVEL_STOPS[0][1]);
  const mid = levelRGB(0.125);
  for (let k = 0; k < 3; k++) assert.ok(mid[k] >= Math.min(LEVEL_STOPS[0][1][k], LEVEL_STOPS[1][1][k]) && mid[k] <= Math.max(LEVEL_STOPS[0][1][k], LEVEL_STOPS[1][1][k]));
  // Bright enough to read on the dark model space: every stop is well above the background.
  for (const [, c] of LEVEL_STOPS) assert.ok(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 90);
  assert.deepEqual([12, 33, 70, 0.4, 1500].map(niceStep), [10, 20, 50, 0.5, 2000]);
  assert.equal(niceStep(-1), 10);
  assert.deepEqual(rgba('rgba(1,2,3,0.5)'), [1, 2, 3, 128]);
  assert.deepEqual(rgba('#abc'), [170, 187, 204, 255]);
});

test('a ground grid covers the drawing and is sized to it', () => {
  const s = buildScene3([surface('S1', grid(5, 5, 100, () => 7))]);
  const G = s.lines.grid;
  let x0 = Infinity, x1 = -Infinity;
  for (let k = 0; k < G.n * 2; k++) { const p = at(s, G.seg, k); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); near(p.z, 7, 1e-6, 'at the lowest level'); }
  assert.ok(x0 <= SP.x && x1 >= SP.x + 400, 'covers the drawing');
  assert.ok(x1 - x0 < 1200, 'not much larger');
  assert.equal(s.grid.step, 50);
});

test('bad input never throws and gives an empty but usable scene', () => {
  const junk = [null, undefined, 3, {}, { id: 'A' }, { id: 'B', shape: null }, { id: 'C', shape: { paths: [null, { pts: [null, { x: NaN, y: 1 }, { x: 1, y: 1 }] }], points: [null, { x: 'a' }], mesh: { pts: [{ x: 1, y: 1, z: 1 }], tris: [[0, 1, 2]] }, contours: [null, { z: NaN, pts: [] }, { z: 1, pts: [null, { x: 1, y: 2 }] }] } },
    { id: 'D', selected: true, shape: { mesh: { pts: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: NaN }, { x: 0, y: 1, z: 0 }, null], tris: [[0, 1, 2], [0, 0, 1], [0, 2, 9], null] } }, grips: [null, { x: NaN }] }];
  const s = buildScene3(junk, { drapes: [null, { pts: null }, { pts: [{ x: 1, y: 1 }] }] });
  assert.ok(s.surf.pos.every(Number.isFinite));
  for (const g of LINE_GROUPS) assert.ok(s.lines[g].seg.every(Number.isFinite), g);
  assert.ok(Number.isFinite(s.radius) && Number.isFinite(s.origin.x));
  const empty = buildScene3(null);
  assert.equal(empty.counts.verts, 0);
  assert.ok(empty.counts.grid > 0, 'an empty drawing still has a grid');
  assert.ok(buildScene3([]).version > empty.version, 'every build is a new version');
});

test('a 5,000 point surface with contours builds quickly enough to rebuild on a drag', () => {
  const mesh = grid(100, 50, 4, (x, y) => 120 - 0.02 * x + 5 * Math.exp(-((x - 200) ** 2 + (y - 100) ** 2) / 3500));
  const items = [surface('S1', mesh, { selected: true })];
  buildScene3(items); buildScene3(items);
  const t0 = performance.now();
  const s = buildScene3(items, { drapes: [{ tag: 'curb', closed: true, pts: Array.from({ length: 96 }, (_, i) => ({ x: SP.x + 200 + 65 * Math.cos(i / 15.28), y: SP.y + 100 + 65 * Math.sin(i / 15.28) })) }] });
  const ms = performance.now() - t0;
  assert.equal(s.counts.verts, 5000);
  assert.equal(s.counts.tris, 99 * 49 * 2);
  assert.ok(ms < 250, `built in ${ms.toFixed(1)} ms`);
});

test('levelsIn: the levels drawn inside a plan box, for ZOOM Object and Window in 3D', () => {
  // The review's case: a surface at 1,480 ft away from a roundabout at 100 ft. Framing the surface must use its own
  // levels, not every level of the drawing (which drew it 70 by 22 px, half under the view bar).
  const high = grid(11, 11, 20, (x) => 1480 + 0.01 * x, SP.x + 1000, SP.y + 1000);
  const low = grid(11, 11, 20, () => 100);
  const line = { id: 'L1', kind: 'line', shape: { paths: [{ pts: [{ x: SP.x - 300, y: SP.y + 1100, z: 1490 }, { x: SP.x + 3000, y: SP.y + 1100, z: 1490 }], closed: false, tag: 'line' }], points: [], mesh: null, contours: [] } };
  const s = buildScene3([surface('HIGH', high), surface('LOW', low)]);
  near(s.bounds.z0, 100, 1e-6);
  const box = { x0: SP.x + 1000, y0: SP.y + 1000, x1: SP.x + 1200, y1: SP.y + 1200 };
  const lv = levelsIn(s, box);
  near(lv.z0, 1480, 1e-3); near(lv.z1, 1482, 1e-3);
  // A line crossing the box with both ends outside it still counts, where it crosses.
  const s2 = buildScene3([surface('HIGH', high), surface('LOW', low), line]);
  const lv2 = levelsIn(s2, box);
  near(lv2.z0, 1480, 1e-3); near(lv2.z1, 1490, 1e-3);
  // A window over the low surface; a window between them over nothing takes the ground's level there.
  near(levelsIn(s, { x0: SP.x, y0: SP.y, x1: SP.x + 50, y1: SP.y + 50 }).z1, 100, 1e-3);
  const gap = levelsIn(s, { x0: SP.x + 500, y0: SP.y + 500, x1: SP.x + 520, y1: SP.y + 520 });
  assert.ok(gap && Number.isFinite(gap.z0) && Number.isFinite(gap.z1));
  // Fitted to those levels, the surface fills the view; fitted to every level it was small.
  const cam = createCamera3({ w: 864, h: 375 });
  const size = () => { const q = [high.pts[0], high.pts[10], high.pts[110], high.pts[120]].map((p) => cam.project(p)); return Math.max(...q.map((p) => p.y)) - Math.min(...q.map((p) => p.y)); };
  cam.fit({ ...box, z0: s.bounds.z0, z1: s.bounds.z1 });
  const before = size();
  cam.fit({ ...box, ...lv });
  assert.ok(size() > 2.5 * before, `${size().toFixed(0)} px tall now, ${before.toFixed(0)} px before`);
  assert.equal(levelsIn(null, box), null);
  assert.equal(levelsIn(s, null), null);
});
