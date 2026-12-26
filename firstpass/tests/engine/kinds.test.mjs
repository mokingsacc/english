// The kinds of object (point, line, surface) and engine/objects.js: each kind's contract, its checks refusing bad input in
// plain sentences and never throwing on junk, its shape, grips and measures, and the ids, paths and bounds of objects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KINDS, kindOf, kindList, validateObject, shapeOf, measuresOf, gripsOf, boundsOf, nextId, idNumber, pathInfo, getPath,
  setPath, objectsOf, fieldsOf, cleanName,
} from '../../public/js/engine/index.js';
import { contourStep, MAX_LEVELS } from '../../public/js/engine/kinds/surface.js';
import { rng } from './helpers.mjs';

const point = kindOf('point'), line = kindOf('line'), surface = kindOf('surface');
const m = (list) => Object.fromEntries(list.map((x) => [x.id, x.value]));

/** A sentence she can read: starts with a capital, ends with a full stop, no symbols, nothing leaked from the code. */
function plain(s) {
  assert.equal(typeof s, 'string');
  assert.match(s, /^[A-Z"]/, s);
  assert.match(s, /[.]$/, s);
  assert.doesNotMatch(s, /undefined|NaN|\[object|null|=>|->|<|>|[←-⇿]|Error/, s);
}

function grid(n, step, f, x0 = 6638000, y0 = 1987000) {
  const pts = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push({ x: x0 + i * step, y: y0 + j * step, z: f(i * step, j * step) });
  return pts;
}

test('the registry: every kind in order, each with the whole contract and its own prefix', () => {
  assert.deepEqual(KINDS.map((k) => k.kind), ['point', 'line', 'arc', 'circle', 'text', 'surface', 'alignment']);
  assert.deepEqual(KINDS.map((k) => k.prefix), ['P', 'L', 'A', 'C', 'T', 'S', 'AL']);
  for (const k of KINDS) {
    for (const key of ['kind', 'title', 'plural', 'prefix', 'order', 'fields', 'describe']) assert.ok(k[key] !== undefined, `${k.kind} ${key}`);
    for (const fn of ['create', 'validate', 'shape', 'grips', 'measures']) assert.equal(typeof k[fn], 'function', `${k.kind} ${fn}`);
    assert.match(k.prefix, /^[A-Z]+$/);
    for (const f of k.fields) {
      for (const key of ['path', 'label', 'type', 'help']) assert.ok(f[key] !== undefined, `${k.kind} ${f.path} ${key}`);
      assert.match(f.path, /^[A-Za-z]+$/);
    }
    assert.doesNotMatch(k.describe, /=>|->|<|>|[\u2190-\u21ff]/);
  }
  assert.equal(kindOf('cloud'), null);
  assert.equal(kindOf({ kind: 'line' }), line);
  assert.equal(kindOf(null), null);
  assert.equal(kindList(), 'point, line, arc, circle, text, surface and alignment');
  assert.equal(kindList('or'), 'point, line, arc, circle, text, surface or alignment');
});

test('create then validate: every kind makes a good default where she is looking', () => {
  const near = { x: 6638894.894, y: 1987310.5804 };
  for (const k of KINDS) {
    const v = k.validate(k.create({}, { near }));
    assert.equal(v.ok, true, `${k.kind}: ${v.problems.join(' ')}`);
    const b = boundsOf({ id: `${k.prefix}1`, kind: k.kind, name: 'x', ...v.value });
    assert.ok(b.minX <= 6638894.894 + 100 && b.maxX >= 6638894.894 - 50, k.kind);
  }
  assert.deepEqual(point.validate(point.create({}, { near })).value, { at: { x: 6638894.894, y: 1987310.58, z: null } });
  const s = surface.validate(surface.create({}, { near })).value;
  assert.equal(s.points.length, 25);
  assert.equal(s.interval, 1);
  // A closed shape given with its first point again at the end keeps one copy of it.
  const sq = [[0, 0, 1], [10, 0, 1], [10, 10, 1], [0, 10, 1], [0, 0, 1]];
  assert.equal(line.validate(line.create({ points: sq, closed: true })).value.points.length, 4);
  assert.equal(line.validate(line.create({ points: sq })).value.points.length, 5);
});

test('validate keeps every coordinate and level to 0.001 ft, takes points as {x, y, z} or [x, y, z], and keeps the order', () => {
  const v = line.validate({ points: [[1.00049, 2.0006, 3.12345], { x: -4, y: 5.5 }, { x: 7, y: 8, z: null }] });
  assert.equal(v.ok, true);
  assert.deepEqual(v.value, { points: [{ x: 1, y: 2.001, z: 3.123 }, { x: -4, y: 5.5, z: null }, { x: 7, y: 8, z: null }], closed: false });
  assert.deepEqual(Object.keys(v.value.points[0]), ['x', 'y', 'z']);
  const o = validateObject({ name: '  Existing\tground  ', kind: 'surface', id: 'S4', interval: 0.5, points: grid(3, 10, () => 100) });
  assert.equal(o.ok, true);
  assert.deepEqual(Object.keys(o.value), ['id', 'kind', 'name', 'points', 'interval']);
  assert.equal(o.value.name, 'Existing ground');
});

test('bad input is refused in plain sentences that say what is wrong and what is allowed', () => {
  const cases = [
    [point, {}, /Give the point its position/],
    [point, { at: { x: 'a', y: 2 } }, /Easting of the point must be a number in ft\./],
    [point, { at: { x: 1, y: 2e9 } }, /Northing of the point must be between -100,000,000 and 100,000,000 ft; 2000000000 ft is outside that range\./],
    [point, { at: { x: 1, y: 2, z: 30000 } }, /Elevation of the point must be between -1,000 and 20,000 ft; 30000 ft is outside that range\./],
    [point, { at: 5 }, /Give the point as x \(easting\), y \(northing\) and z \(elevation\), in feet\./],
    [point, { at: { x: 1, y: 2 }, color: 'red' }, /A point has no field called "color"\. Its fields are at and description\./],
    [line, { points: [{ x: 0, y: 0 }] }, /A polyline needs at least 2 points; this one has 1\./],
    [line, { points: 'abc' }, /The points of a polyline must be a list/],
    [line, { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], closed: true }, /A closed shape needs at least 3 points; this one has 2\./],
    [line, { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], closed: 'yes' }, /Closed of the polyline must be true or false\./],
    [line, { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], width: 3 }, /A polyline has no field called "width"\. Its fields are points, closed and use\./],
    [line, { points: new Array(2001).fill({ x: 0, y: 0 }) }, /A polyline has at most 2,000 points; this one has 2,001\./],
    [surface, { points: [{ x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 1 }, { x: 0, y: 1 }] }, /Elevation of point 3 must be a number in ft\. Every point of a surface needs an elevation\./],
    [surface, { points: grid(3, 1, () => 0), interval: 0 }, /Contour interval of the surface must be between 0\.1 and 100 ft; 0 ft is outside that range\./],
    [surface, { points: [{ x: 0, y: 0, z: 1 }, { x: 1, y: 1, z: 1 }, { x: 2, y: 2, z: 1 }] }, /A surface needs at least 3 points that are not all on one line/],
    [surface, { points: [{ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 2 }, { x: 0.0004, y: 0, z: 3 }] }, /not on top of each other/],
    [surface, { points: new Array(5001).fill({ x: 0, y: 0, z: 0 }) }, /A surface has at most 5,000 points; this one has 5,001\./],
  ];
  for (const [k, raw, re] of cases) {
    const v = k.validate(raw);
    assert.equal(v.ok, false, `${k.kind} ${JSON.stringify(raw).slice(0, 80)}`);
    assert.equal(v.value, null);
    assert.ok(v.problems.some((p) => re.test(p)), `${v.problems.join(' | ')} should match ${re}`);
    v.problems.forEach(plain);
  }
  // Many bad points: three spelled out, then a count.
  const bad = surface.validate({ points: [...grid(2, 1, () => 0), ...new Array(6).fill({ x: 'q', y: 1, z: 1 })] });
  assert.deepEqual(bad.problems, ['Easting of point 5 must be a number in ft.', 'Easting of point 6 must be a number in ft.',
    'Easting of point 7 must be a number in ft.', '3 more points have problems too.']);
  // Whole objects: kind, id and name.
  const w = (raw) => validateObject(raw).problems;
  assert.deepEqual(w({ kind: 'cloud', id: 'A1', name: 'x' }), ['There is no kind of object called "cloud". The kinds are point, line, arc, circle, text, surface and alignment.']);
  assert.deepEqual(w({ id: 'P1', name: 'x' }), ['Say what kind of object it is: point, line, arc, circle, text, surface or alignment.']);
  assert.deepEqual(w({ kind: 'point', id: 'S1', name: 'x', at: { x: 0, y: 0 } }), ['An id for a point is P and a number, such as P1.']);
  assert.deepEqual(w({ kind: 'point', id: 'P0', name: 'x', at: { x: 0, y: 0 } }), ['An id for a point is P and a number, such as P1.']);
  assert.deepEqual(w({ kind: 'point', id: 'P1', name: '   ', at: { x: 0, y: 0 } }), ['An object name cannot be empty.']);
  assert.deepEqual(w({ kind: 'point', id: 'P1', name: 'x'.repeat(61), at: { x: 0, y: 0 } }), ['An object name can be at most 60 characters.']);
  assert.deepEqual(w(null), ['There is no object to check.']);
  for (const raw of [{ kind: 'arc' }, {}, { kind: 'point', id: 'P1', name: 7, at: { x: 0, y: 0 } }]) w(raw).forEach(plain);
  assert.deepEqual(cleanName('a\u0000b   c'), { value: 'a b c', problem: null });
});

test('the codes for signs in a text become the signs, as they are typed', () => {
  const text = kindOf('text'), of = (t) => text.validate({ at: { x: 0, y: 0 }, text: t, height: 4, rotation: 0 }).value.text;
  assert.equal(of('Skew 12%%d, %%C24, 2%%p, %%uTITLE%%u'), 'Skew 12\u00b0, \u00d824, 2\u00b1, TITLE');
  assert.equal(of('Grade 5%, 100%%'), 'Grade 5%, 100%%');
});

test('junk never throws: validate, shape, grips, measures, bounds and paths answer whatever they are given', () => {
  const r = rng(20261202);
  const atoms = [null, undefined, 0, -1, 1e308, NaN, Infinity, '', 'x', true, [], {}, () => 1, Symbol('s'), 10n];
  const junk = (d) => {
    const pick = Math.floor(r() * 5);
    if (d > 3 || pick === 0) return atoms[Math.floor(r() * atoms.length)];
    if (pick === 1) return Array.from({ length: Math.floor(r() * 5) }, () => junk(d + 1));
    if (pick === 2) return { x: junk(d + 1), y: junk(d + 1), z: junk(d + 1) };
    if (pick === 3) return { kind: ['point', 'line', 'surface', 'arc'][Math.floor(r() * 4)], id: junk(d + 1), name: junk(d + 1), at: junk(d + 1), points: junk(d + 1), closed: junk(d + 1), interval: junk(d + 1) };
    return Array.from({ length: 4 }, () => ({ x: r() * 10, y: r() * 10, z: junk(d + 1) }));
  };
  const trap = { get points() { throw new Error('boom'); }, kind: 'line', id: 'L1', name: 'x' };
  const inputs = [trap, Object.create(null), new Proxy({}, { get() { throw new Error('boom'); } })];
  for (let i = 0; i < 600; i++) inputs.push(junk(0));
  for (const raw of inputs) {
    for (const k of KINDS) {
      const v = k.validate(raw);
      assert.equal(typeof v.ok, 'boolean');
      if (!v.ok) v.problems.forEach((p) => assert.equal(typeof p, 'string'));
    }
    const o = validateObject(raw);
    assert.equal(typeof o.ok, 'boolean');
    const s = shapeOf(raw);
    assert.ok(Array.isArray(s.paths) && Array.isArray(s.points) && Array.isArray(s.contours));
    assert.ok(Array.isArray(measuresOf(raw)));
    assert.ok(Array.isArray(gripsOf(raw)));
    boundsOf(raw);
    boundsOf([raw, raw]);
    for (const path of ['name', 'points', 'points.0', 'points.0.z', 'at.z', 'nope', 7]) {
      assert.equal(typeof pathInfo(raw, path).ok, 'boolean');
    }
  }
});

test('a point: its shape, grip and measures', () => {
  const p = { id: 'P1', kind: 'point', name: 'Spot level', at: { x: 10, y: 20, z: 102.5 } };
  assert.deepEqual(shapeOf(p), { paths: [], points: [{ x: 10, y: 20, z: 102.5, label: '102.5', number: '1', description: '' }], mesh: null, contours: [] });
  assert.deepEqual(gripsOf(p), [{ path: 'at', x: 10, y: 20, z: 102.5 }]);
  assert.deepEqual(m(measuresOf(p)), { easting: 10, northing: 20, level: 102.5 });
  assert.equal(shapeOf({ ...p, at: { x: 1, y: 2, z: null } }).points[0].label, '');
});

test('a line: length, length along the slope, area when closed, levels and steepest grade', () => {
  const open = { id: 'L1', kind: 'line', name: 'Edge', closed: false, points: [{ x: 0, y: 0, z: 100 }, { x: 30, y: 40, z: 105 }, { x: 30, y: 100, z: 102 }] };
  const a = m(measuresOf(open));
  assert.equal(a.points, 3);
  assert.equal(a.length, 110);
  assert.equal(a.length3d, Math.round((Math.hypot(50, 5) + Math.hypot(60, 3)) * 1000) / 1000);
  assert.equal(a.lowest, 100);
  assert.equal(a.highest, 105);
  assert.equal(a.steepest, 10);
  assert.equal(a.area, undefined);
  assert.equal(measuresOf(open).find((x) => x.id === 'length').label, 'Length');
  const pad = { id: 'L2', kind: 'line', name: 'Pad', closed: true, points: [{ x: 0, y: 0, z: null }, { x: 40, y: 0, z: null }, { x: 40, y: 25, z: null }, { x: 0, y: 25, z: null }] };
  const b = m(measuresOf(pad));
  assert.equal(b.length, 130);
  assert.equal(b.area, 1000);
  assert.equal(b.length3d, undefined);
  assert.equal(b.lowest, null);
  assert.equal(b.steepest, null);
  assert.equal(measuresOf(pad).find((x) => x.id === 'length').label, 'Perimeter');
  // Clockwise or far from the origin, the area is the same.
  const far = { ...pad, points: pad.points.slice().reverse().map((p) => ({ x: p.x + 6638000, y: p.y + 1987000, z: null })) };
  assert.equal(m(measuresOf(far)).area, 1000);
  const s = shapeOf(pad);
  assert.deepEqual(s.paths[0].tag, 'shape');
  assert.equal(s.paths[0].closed, true);
  assert.equal(shapeOf(open).paths[0].tag, 'line');
  assert.deepEqual(gripsOf(open).map((g) => g.path), ['points.0', 'points.1', 'points.2', 'mid.0', 'mid.1']);
});

test('a surface: triangles, boundary, contours with every fifth major, and measures on a sloping plane', () => {
  // z = 100 + x / 20 over a 200 by 200 ft square (11 by 11 points): 5 percent, levels 100 to 110.
  const pts = grid(11, 20, (x) => 100 + x / 20);
  const s = { id: 'S1', kind: 'surface', name: 'Ground', points: pts, interval: 1 };
  const shape = shapeOf(s);
  assert.equal(shape.mesh.tris.length / 3, 200);
  assert.equal(shape.paths.length, 1);
  assert.equal(shape.paths[0].tag, 'boundary');
  assert.equal(shape.paths[0].pts.length, 40);
  assert.equal(shape.interval, 1);
  // A level counts as above when the ground is at it or higher, so the lowest level (all ground at or above) draws none.
  assert.deepEqual(shape.contours.map((c) => c.z), [101, 102, 103, 104, 105, 106, 107, 108, 109, 110]);
  assert.deepEqual(shape.contours.filter((c) => c.major).map((c) => c.z), [105, 110]);
  for (const c of shape.contours.filter((x) => x.z > 100 && x.z < 110)) {
    for (const p of c.pts) assert.ok(Math.abs(p.x - (6638000 + (c.z - 100) * 20)) < 1e-6);
  }
  const a = m(measuresOf(s, shape));
  assert.equal(a.points, 121);
  assert.equal(a.triangles, 200);
  assert.equal(a.planArea, 40000);
  assert.equal(a.acres, Math.round(40000 / 43560 * 10000) / 10000);
  assert.equal(a.surfaceArea, Math.round(40000 * Math.hypot(1, 0.05) * 100) / 100);
  assert.equal(a.lowest, 100);
  assert.equal(a.highest, 110);
  assert.equal(a.steepest, 5);
  assert.equal(a.volume, Math.round(40000 * 5 / 27 * 10) / 10);
  assert.equal(a.unused, undefined);
  assert.deepEqual(m(measuresOf(s)), a);
  // A point on top of another is left out, and said so.
  const twice = { ...s, points: [...pts, { ...pts[5], z: 300 }] };
  assert.equal(m(measuresOf(twice)).unused, 1);
  assert.equal(gripsOf(twice).length, 122);
  // A steep surface at a small interval draws a multiple of it, so at most MAX_LEVELS levels.
  const steep = { ...s, points: grid(11, 20, (x) => x * 10), interval: 0.1 };
  const st = shapeOf(steep);
  assert.equal(st.interval, 10);
  assert.ok(st.contours.length <= MAX_LEVELS + 1);
  assert.deepEqual([contourStep(1, 0, 150), contourStep(1, 0, 300), contourStep(0.5, 0, 900), contourStep(2, 0, 4000), contourStep(1, 5, 5)], [1, 2, 5, 20, 1]);
});

test('ids: the prefix and one more than the highest of that kind in use or taken', () => {
  const objects = [{ id: 'S1', kind: 'surface' }, { id: 'S7', kind: 'surface' }, { id: 'L3', kind: 'line' }, { id: 'P12', kind: 'point' }];
  assert.equal(nextId(objects, surface), 'S8');
  assert.equal(nextId(objects, line), 'L4');
  assert.equal(nextId(objects, point), 'P13');
  assert.equal(nextId([], point), 'P1');
  assert.equal(nextId(objects, surface, ['S9', 'L20']), 'S10');
  assert.equal(nextId(null, line), 'L1');
  assert.equal(idNumber('S12'), 12);
  assert.equal(idNumber('S12', line), null);
  for (const bad of ['S0', 'S01', 's1', 'S', '1', 'S1.5', 'S1234567', null, 5]) assert.equal(idNumber(bad), null, String(bad));
  assert.deepEqual(objectsOf({}), []);
  assert.deepEqual(objectsOf({ objects: [1] }), [1]);
  assert.deepEqual(fieldsOf({ id: 'P1', kind: 'point', name: 'a', at: 1 }), { at: 1 });
});

test('paths into an object: name, a field, one point, one number of it; refused with the parts it has', () => {
  const s = { id: 'S1', kind: 'surface', name: 'Ground', points: grid(2, 10, () => 100), interval: 1 };
  const p = { id: 'P1', kind: 'point', name: 'Spot', at: { x: 1, y: 2, z: null } };
  assert.deepEqual(pathInfo(s, 'name'), { ok: true, path: 'name', part: 'name' });
  assert.equal(pathInfo(s, 'points').part, 'field');
  assert.equal(pathInfo(s, 'interval').part, 'field');
  const i = pathInfo(s, 'points.03.z');
  assert.deepEqual([i.ok, i.path, i.part, i.index, i.coord], [true, 'points.3.z', 'coord', 3, 'z']);
  assert.deepEqual([pathInfo(s, 'points.2').part, pathInfo(s, 'points.2').index], ['point', 2]);
  assert.deepEqual([pathInfo(p, 'at').part, pathInfo(p, 'at.z').part, pathInfo(p, 'at.z').coord], ['field', 'coord', 'z']);
  assert.equal(pathInfo(s, 'points.4').error, 'There is no points.4: Ground has 4 points, points.0 to points.3.');
  assert.equal(pathInfo(s, 'color').error,
    'Ground has no part called "color". Its parts are name, layer, points (one point is points.0, its elevation points.0.z), interval, use, boundary (one point is boundary.1) and longest. Points count from 0.');
  assert.equal(pathInfo(p, 'level').error, 'Spot has no part called "level". Its parts are name, layer, at (its elevation is at.z) and description.');
  assert.equal(pathInfo(p, 'points.0').ok, false);
  assert.equal(pathInfo(s, 'at.z').ok, false);
  assert.equal(pathInfo(s, 'points.1.w').ok, false);
  assert.equal(pathInfo({ kind: 'cloud' }, 'name').error, 'That object is not of a kind First Pass knows.');
  assert.equal(getPath(s, 'points.3.z'), 100);
  assert.deepEqual(getPath(s, 'points.1'), { x: 6638010, y: 1987000, z: 100 });
  assert.equal(getPath(p, 'at.z'), null);
  assert.equal(getPath(s, 'nope'), undefined);
  assert.equal(setPath(s, 'points.3.z', 102.5), true);
  assert.equal(s.points[3].z, 102.5);
  assert.equal(setPath(p, 'at', { x: 5, y: 6, z: 7 }), true);
  assert.deepEqual(p.at, { x: 5, y: 6, z: 7 });
  assert.equal(setPath(p, 'name', 'B'), true);
  assert.equal(p.name, 'B');
  assert.equal(setPath(s, 'points.9', {}), false);
});

test('bounds: round one object or many, levels included, null for nothing', () => {
  const a = { id: 'P1', kind: 'point', name: 'a', at: { x: 10, y: -5, z: null } };
  const b = { id: 'L1', kind: 'line', name: 'b', closed: false, points: [{ x: -3, y: 4, z: 7 }, { x: 2, y: 40, z: -1 }] };
  assert.deepEqual(boundsOf(a), { minX: 10, minY: -5, maxX: 10, maxY: -5, minZ: null, maxZ: null });
  assert.deepEqual(boundsOf([a, b]), { minX: -3, minY: -5, maxX: 10, maxY: 40, minZ: -1, maxZ: 7 });
  assert.equal(boundsOf([]), null);
  assert.equal(boundsOf([{ kind: 'cloud' }]), null);
});
