// The 3D view's camera (public/js/draw3d/camera3.js): a point on the screen and the ray under it agree, at state plane
// feet too; the GPU matrices agree with project() to a hundredth of a pixel; the named views face the right way; orbit,
// pan and zoom about the cursor keep what they should where it is; fit shows the whole box; the vertical scale stretches
// only the view; and no input, however wild, leaves a number that is not finite or turns the view upside down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCamera3, VIEWS, VSCALES, MIN_DIST, MIN_PITCH, MAX_PITCH, box3 } from '../../public/js/draw3d/camera3.js';

const SP = { x: 6636071.5, y: 1976790.3, z: 118 };   // state plane feet, as on a real job
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} is not within ${tol} of ${b}`);
const box = { x0: SP.x - 200, y0: SP.y - 100, z0: 110, x1: SP.x + 200, y1: SP.y + 100, z1: 126 };

function camAt(opts = {}) {
  const cam = createCamera3({ w: 1200, h: 800, ...opts });
  cam.fit(box);
  return cam;
}
const finiteCam = (c) => [c.target.x, c.target.y, c.target.z, c.yaw, c.pitch, c.dist, c.fov, c.zRef, c.radius].every(Number.isFinite);

test('the ray under a screen point goes back through that point, at state plane feet and with the vertical scale', () => {
  for (const vs of VSCALES) {
    const cam = camAt();
    cam.setVScale(vs);
    cam.orbitTo(37, 28);
    for (const [sx, sy] of [[600, 400], [0, 0], [1199, 799], [313, 655], [1000, 120]]) {
      const r = cam.ray(sx, sy);
      near(Math.hypot(r.dir.x, r.dir.y, r.dir.z), 1, 1e-12, 'unit ray');
      for (const t of [50, 400, 2000]) {
        const p = { x: r.origin.x + r.dir.x * t, y: r.origin.y + r.dir.y * t, z: r.origin.z + r.dir.z * t };
        const s = cam.project(p);
        assert.ok(s.ok, 'in front of the eye');
        near(s.x, sx, 1e-5, `x at ${vs} times`); near(s.y, sy, 1e-5, `y at ${vs} times`);
      }
    }
  }
});

test('the target sits in the middle of the screen at the camera distance', () => {
  const cam = camAt();
  const s = cam.project(cam.target);
  near(s.x, 600, 1e-6); near(s.y, 400, 1e-6); near(s.depth, cam.dist, 1e-6);
  const eye = cam.eye();
  near(Math.hypot(eye.x - cam.target.x, eye.y - cam.target.y, eye.z - cam.target.z), cam.dist, 1e-6, 'eye distance');
  assert.equal(cam.project({ x: eye.x, y: eye.y, z: eye.z }).ok, false, 'the eye itself is not in front of the eye');
});

test('the 32-bit matrices for the graphics card agree with project() to a hundredth of a pixel at state plane feet', () => {
  for (const [yaw, pitch, vs] of [[45, 35.264, 1], [0, 90, 1], [200, 10, 5], [300, 60, 10]]) {
    const cam = camAt();
    cam.orbitTo(yaw, pitch); cam.setVScale(vs);
    const origin = { x: SP.x + 3.25, y: SP.y - 7.5, z: 112 };
    const { mv, proj } = cam.matrices(origin);
    assert.ok(mv instanceof Float32Array && proj instanceof Float32Array);
    for (const p of [{ x: SP.x + 150.123, y: SP.y - 80.456, z: 121.789 }, { x: SP.x - 190.5, y: SP.y + 95.25, z: 110.01 }, { ...SP }]) {
      // The vertex as the drawer stores it: relative to the origin, rounded to 32 bits.
      const v = new Float32Array([p.x - origin.x, p.y - origin.y, p.z - origin.z]);
      const e = mul(mv, [v[0], v[1], v[2], 1]);
      const c = mul(proj, e);
      const sx = (c[0] / c[3] + 1) * 0.5 * cam.w, sy = (1 - c[1] / c[3]) * 0.5 * cam.h;
      const s = cam.project(p);
      near(sx, s.x, 0.01, `x for view ${yaw} ${pitch}`); near(sy, s.y, 0.01, `y for view ${yaw} ${pitch}`);
      near(-e[2], s.depth, 1e-3, 'depth');
      assert.ok(c[2] / c[3] > -1 && c[2] / c[3] < 1, 'inside the depth range');
    }
  }
});

test('Top has north up and east right; Front looks north, Right west, Left east, Back south; SW Isometric looks north-east from above', () => {
  const cam = camAt();
  const t = () => ({ ...cam.target });
  cam.view('top');
  let c = cam.project(t()), n = cam.project({ ...t(), y: t().y + 10 }), e = cam.project({ ...t(), x: t().x + 10 });
  assert.ok(n.y < c.y - 1 && Math.abs(n.x - c.x) < 1e-6, 'north is up');
  assert.ok(e.x > c.x + 1 && Math.abs(e.y - c.y) < 1e-6, 'east is right');
  cam.view('front');
  c = cam.project(t()); const up = cam.project({ ...t(), z: t().z + 10 }); e = cam.project({ ...t(), x: t().x + 10 });
  assert.ok(up.y < c.y - 1, 'higher is up the screen');
  assert.ok(e.x > c.x + 1, 'east is right');
  assert.ok(cam.project({ ...t(), y: t().y + 10 }).depth > c.depth, 'north is away from her');
  cam.view('right');
  c = cam.project(t());
  assert.ok(cam.project({ ...t(), y: t().y + 10 }).x > c.x + 1, 'north is right when looking west');
  assert.ok(cam.project({ ...t(), x: t().x - 10 }).depth > c.depth, 'west is away from her');
  cam.view('left');
  assert.ok(cam.project({ ...t(), x: t().x + 10 }).depth > cam.project(t()).depth, 'east is away from her');
  cam.view('back');
  assert.ok(cam.project({ ...t(), y: t().y - 10 }).depth > cam.project(t()).depth, 'south is away from her');
  for (const [name, dx, dy] of [['se', -1, 1], ['ne', -1, -1], ['nw', 1, -1]]) {
    cam.view(name);
    assert.ok(cam.project({ ...t(), x: t().x + 10 * dx, y: t().y + 10 * dy }).depth > cam.project(t()).depth + 5, `${name} looks the other way`);
    assert.equal(cam.named(), name);
  }
  cam.orbit(3, 0);
  assert.equal(cam.named(), null, 'turned by hand it has no name');
  cam.view('sw');
  assert.equal(cam.named(), 'sw');
  assert.equal(cam.yaw, VIEWS.sw.yaw);
  assert.ok(cam.project({ ...t(), x: t().x + 10, y: t().y + 10 }).depth > cam.project(t()).depth, 'north-east is away');
  assert.equal(cam.view('nowhere'), false);
});

test('orbit turns about the target, keeps the pitch between level and straight down, and never flips the picture', () => {
  const cam = camAt();
  const before = cam.project(cam.target);
  const v = cam.version;
  assert.ok(cam.orbit(100, 0));
  near(cam.yaw, (VIEWS.sw.yaw + 30) % 360, 1e-9);
  assert.ok(cam.version > v);
  const after = cam.project(cam.target);
  near(after.x, before.x, 1e-6); near(after.y, before.y, 1e-6);
  cam.orbit(0, 1e6);
  assert.equal(cam.pitch, MAX_PITCH);
  cam.orbit(0, -1e6);
  assert.equal(cam.pitch, MIN_PITCH);
  for (let i = 0; i < 200; i++) {
    cam.orbit(37 * Math.sin(i), 53 * Math.cos(i * 1.7));
    const { u, r } = cam.basis();
    assert.ok(u.z >= -1e-12, 'up on the screen never points down');
    near(Math.hypot(r.x, r.y, r.z), 1, 1e-12);
    assert.ok(cam.yaw >= 0 && cam.yaw < 360);
  }
  assert.equal(cam.orbit(NaN, 3), false);
  assert.equal(cam.orbit(0, 0), false);
});

test('zoom about the cursor keeps the point under it where it is, and stops at its limits', () => {
  const cam = camAt();
  // A point given (as a surface under the cursor would be).
  const p = { x: SP.x + 60, y: SP.y - 30, z: 117 };
  const s0 = cam.project(p);
  assert.ok(cam.zoomAt(s0.x, s0.y, 1.25, p));
  const s1 = cam.project(p);
  near(s1.x, s0.x, 1e-6); near(s1.y, s0.y, 1e-6);
  near(s1.depth, s0.depth / 1.25, 1e-6, 'nearer by the factor');
  // No point given: the target's level under the cursor stays put.
  const r = cam.ray(900, 600), tz = cam.target.z, t = (tz - r.origin.z) / r.dir.z;
  const q = { x: r.origin.x + r.dir.x * t, y: r.origin.y + r.dir.y * t, z: tz };
  cam.zoomAt(900, 600, 0.8);
  const sq = cam.project(q);
  near(sq.x, 900, 1e-5); near(sq.y, 600, 1e-5);
  // Flat on (Front view): it still zooms and stays finite.
  cam.view('front');
  assert.ok(cam.zoomAt(600, 100, 1.5));
  assert.ok(finiteCam(cam));
  // Limits.
  for (let i = 0; i < 200; i++) cam.zoomAt(600, 400, 3);
  near(cam.dist, MIN_DIST, 1e-9, 'nearest');
  assert.equal(cam.zoomAt(600, 400, 3), false, 'no change past the limit');
  for (let i = 0; i < 200; i++) cam.zoomAt(600, 400, 0.2);
  near(cam.dist, cam.maxDist(), 1e-6, 'farthest');
  assert.ok(finiteCam(cam));
  assert.equal(cam.zoomAt(600, 400, 0), false);
  assert.equal(cam.zoomAt(600, 400, Infinity), false);
  assert.equal(cam.zoomAt(NaN, 400, 2), false);
});

test('pan moves the drawing with the hand: a point at the target depth follows the cursor', () => {
  const cam = camAt();
  cam.orbitTo(120, 40);
  cam.setVScale(2);
  // The point under (400, 300) at the target's depth (in view space the target is cam.dist in front of the eye).
  const { f } = cam.basis(), ev = cam.eyeView(), rv = cam.rayView(400, 300);
  const k = cam.dist / (rv.dir.x * f.x + rv.dir.y * f.y + rv.dir.z * f.z);
  const p = cam.fromView({ x: ev.x + rv.dir.x * k, y: ev.y + rv.dir.y * k, z: ev.z + rv.dir.z * k });
  near(cam.project(p).x, 400, 1e-6);
  assert.ok(cam.pan(25, -40));
  const s = cam.project(p);
  near(s.x, 425, 1e-5); near(s.y, 260, 1e-5);
  assert.equal(cam.pan(0, 0), false);
  // Far away is as far as she can wander: a few drawing sizes from the drawing.
  for (let i = 0; i < 500; i++) cam.pan(5000, 3000);
  assert.ok(Math.abs(cam.target.x - SP.x) < 10 * cam.radius + 1000, 'the target stays near the drawing');
  assert.ok(finiteCam(cam));
});

test('fit shows every corner of the box on the screen, from every named view and vertical scale', () => {
  for (const name of Object.keys(VIEWS)) {
    for (const vs of VSCALES) {
      const cam = createCamera3({ w: 900, h: 500, vscale: vs });
      cam.view(name, box);
      for (let c = 0; c < 8; c++) {
        const s = cam.project({ x: c & 1 ? box.x1 : box.x0, y: c & 2 ? box.y1 : box.y0, z: c & 4 ? box.z1 : box.z0 });
        assert.ok(s.ok && s.x >= 0 && s.x <= 900 && s.y >= 0 && s.y <= 500, `${name} at ${vs} times: corner ${c} at ${s.x}, ${s.y}`);
      }
    }
  }
  const cam = createCamera3();
  assert.equal(cam.fit(null), false);
  assert.equal(cam.fit({ x0: NaN, y0: 0, x1: 1, y1: 1 }), false);
  assert.ok(cam.fit({ x0: 5, y0: 5, x1: 5, y1: 5 }), 'a single point fits');
  assert.ok(cam.dist >= MIN_DIST && finiteCam(cam));
});

test('the vertical scale stretches levels in the view only and takes only 1, 2, 5 or 10', () => {
  const cam = camAt();
  cam.view('front');
  const t = { ...cam.target };
  const h1 = cam.project(t).y - cam.project({ ...t, z: t.z + 2 }).y;
  assert.ok(cam.setVScale(5));
  const h5 = cam.project(t).y - cam.project({ ...t, z: t.z + 2 }).y;
  near(h5 / h1, 5, 1e-9, 'five times as tall');
  near(cam.target.z, t.z, 1e-12, 'the target keeps its true level');
  assert.equal(cam.setVScale(3), false);
  assert.equal(cam.setVScale(5), false, 'no change');
  assert.equal(cam.vscale, 5);
  // A ray found at 5 times meets the true point.
  const p = { x: SP.x + 20, y: SP.y + 40, z: 124 };
  const s = cam.project(p), r = cam.ray(s.x, s.y);
  const tt = (p.x - r.origin.x) / r.dir.x;
  near(r.origin.z + r.dir.z * tt, p.z, 1e-6);
  assert.ok(VSCALES.includes(cam.save().vscale));
});

test('save and restore keep the view; junk is refused; a long run of wild input never loses the camera', () => {
  const cam = camAt();
  cam.orbitTo(77, 22); cam.zoomAt(100, 100, 2);
  const v = cam.save();
  const other = createCamera3({ w: 1200, h: 800 });
  other.fit(box);
  assert.ok(other.restore(v));
  assert.deepEqual(other.save(), v);
  for (const junk of [null, {}, { target: { x: NaN, y: 0 }, yaw: 0, pitch: 0, dist: 1 }, { target: { x: 0, y: 0 }, yaw: 0, pitch: 0, dist: -1 }]) assert.equal(other.restore(junk), false);
  assert.deepEqual(other.save(), v, 'a refused restore changes nothing');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const wild = () => [1e308, -1e308, NaN, Infinity, 0, 1e-300, rnd() * 4000 - 2000][Math.floor(rnd() * 7)];
  for (let i = 0; i < 3000; i++) {
    const k = Math.floor(rnd() * 7);
    if (k === 0) cam.orbit(wild(), wild());
    else if (k === 1) cam.pan(wild(), wild());
    else if (k === 2) cam.zoomAt(wild(), wild(), Math.abs(wild()), rnd() < 0.5 ? { x: wild(), y: wild(), z: wild() } : null);
    else if (k === 3) cam.setVScale([1, 2, 5, 10, 7][Math.floor(rnd() * 5)]);
    else if (k === 6) cam.setParallel(rnd() < 0.5);
    else if (k === 4) cam.view(['top', 'front', 'right', 'sw'][Math.floor(rnd() * 4)]);
    else cam.resize(wild(), wild());
    assert.ok(finiteCam(cam), `step ${i}`);
    assert.ok(cam.dist >= MIN_DIST && cam.dist <= cam.maxDist() + 1e-6);
    assert.ok(cam.pitch >= MIN_PITCH && cam.pitch <= MAX_PITCH);
    assert.ok(cam.w >= 1 && cam.h >= 1);
    const m = cam.matrices({ x: SP.x, y: SP.y, z: 100 });
    assert.ok([...m.mv, ...m.proj].every(Number.isFinite), 'finite matrices');
  }
});

test('a parallel picture: a foot is as long near as far, parallel lines stay parallel, and the eye is behind everything', () => {
  const cam = camAt({ parallel: true });
  for (const [yaw, pitch, vs] of [[45, 35.264, 1], [0, 90, 1], [200, 10, 5], [0, 0, 10]]) {
    cam.orbitTo(yaw, pitch); cam.setVScale(vs);
    const { r } = cam.basis(), px = 1 / cam.worldPerPixel();
    for (const at of [SP, { x: SP.x - 190, y: SP.y + 95, z: 111 }, { x: SP.x + 199, y: SP.y - 99, z: 125 }]) {
      const a = cam.project(at), b = cam.project({ x: at.x + r.x * 10, y: at.y + r.y * 10, z: at.z });
      assert.ok(a.ok && b.ok, 'in front of the eye');
      near(b.x - a.x, 10 * px, 1e-6, 'ten feet across the screen'); near(b.y, a.y, 1e-6);
    }
  }
  // However near she zooms and however far she pans, nothing is cut off at the eye.
  cam.setVScale(10); cam.orbitTo(45, 20);
  for (let i = 0; i < 60; i++) cam.zoomAt(300, 200, 1.5);
  cam.pan(1e7, 1e7);
  for (let c = 0; c < 8; c++) assert.ok(cam.project({ x: c & 1 ? box.x1 : box.x0, y: c & 2 ? box.y1 : box.y0, z: c & 4 ? box.z1 : box.z0 }).ok, `corner ${c}`);
});

test('in a parallel picture the ray, the matrices, zoom about the cursor, pan and fit agree with the screen too', () => {
  const cam = camAt({ parallel: true });
  cam.orbitTo(37, 28); cam.setVScale(2);
  for (const [sx, sy] of [[600, 400], [0, 0], [1199, 799], [313, 655]]) {
    const r = cam.ray(sx, sy);
    for (const t of [50, 400, 2000]) {
      const s = cam.project({ x: r.origin.x + r.dir.x * t, y: r.origin.y + r.dir.y * t, z: r.origin.z + r.dir.z * t });
      near(s.x, sx, 1e-5); near(s.y, sy, 1e-5);
    }
  }
  const origin = { x: SP.x + 3.25, y: SP.y - 7.5, z: 112 }, { mv, proj } = cam.matrices(origin);
  for (const p of [{ x: SP.x + 150.123, y: SP.y - 80.456, z: 121.789 }, { ...SP }]) {
    const v = new Float32Array([p.x - origin.x, p.y - origin.y, p.z - origin.z]);
    const c = mul(proj, mul(mv, [v[0], v[1], v[2], 1])), s = cam.project(p);
    assert.equal(c[3], 1);
    near((c[0] + 1) * 0.5 * cam.w, s.x, 0.01); near((1 - c[1]) * 0.5 * cam.h, s.y, 0.01);
    assert.ok(c[2] > -1 && c[2] < 1, 'inside the depth range');
  }
  const p = { x: SP.x + 60, y: SP.y - 30, z: 117 }, s0 = cam.project(p);
  assert.ok(cam.zoomAt(s0.x, s0.y, 1.25, p));
  near(cam.project(p).x, s0.x, 1e-6); near(cam.project(p).y, s0.y, 1e-6);
  cam.pan(25, -40);
  near(cam.project(p).x, s0.x + 25, 1e-5); near(cam.project(p).y, s0.y - 40, 1e-5);
  // Fit takes in the whole box, and no more room than it needs: some corner is near the edge.
  for (const name of Object.keys(VIEWS)) for (const vs of VSCALES) {
    cam.setVScale(vs); cam.view(name, box);
    let least = Infinity;
    for (let c = 0; c < 8; c++) {
      const s = cam.project({ x: c & 1 ? box.x1 : box.x0, y: c & 2 ? box.y1 : box.y0, z: c & 4 ? box.z1 : box.z0 });
      least = Math.min(least, s.x, s.y, cam.w - s.x, cam.h - s.y);
    }
    assert.ok(least >= 0 && least < 60, `${name} at ${vs} times: ${least} px from the edge`);
  }
});

test('from the top, the parallel picture is the plan view: the same place at the same size in either', () => {
  const cam = camAt({ parallel: true });
  cam.restore({ target: { x: SP.x + 12, y: SP.y - 9, z: 118 }, yaw: 0, pitch: 90, dist: cam.focalPx() / 2.5 });
  for (const p of [{ x: SP.x + 80, y: SP.y + 33, z: 112 }, { x: SP.x - 70, y: SP.y - 40, z: 126 }]) {
    const s = cam.project(p);
    near(s.x, (p.x - SP.x - 12) * 2.5 + 600, 1e-6); near(s.y, 400 - (p.y - SP.y + 9) * 2.5, 1e-6);
  }
  assert.equal(cam.named(), 'top');
  assert.equal(cam.setParallel(true), false, 'no change');
  assert.ok(cam.setParallel(false) && cam.save().parallel === false);
});

test('box3 makes a box from points with or without levels', () => {
  assert.deepEqual(box3([{ x: 1, y: 2, z: 3 }, { x: -1, y: 5, z: null }, null]), { x0: -1, y0: 2, z0: 3, x1: 1, y1: 5, z1: 3 });
  assert.deepEqual(box3([{ x: 1, y: 2 }]), { x0: 1, y0: 2, z0: 0, x1: 1, y1: 2, z1: 0 });
  assert.equal(box3([]), null);
});

function mul(m, v) {
  return [0, 1, 2, 3].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3]);
}
