// The golden files (tests/golden/) read back with the readers written apart from the writers (tests/engine/readers/) and
// compared, number by number, with the fixed sample drawing they were made from (tests/golden/sample-drawing.mjs): every
// point, vertex, level and face corner; the counts; closed flags; elevations; layers; handles and owners; extents with
// levels; the units, zone and names of the LandXML. The surface's triangles are judged by what any correct
// triangulation of those points must be (every point used, counterclockwise, covering the points' convex hull exactly,
// 2n - 2 - h triangles, no point inside another triangle's circle), not by the engine's own triangulation, and the DXF
// faces and the LandXML faces must be the same triangles. The roundabout in sample.dxf must be the roundabout of
// roundabout.dxf, entity for entity, and that one must be the engine's chains and paths.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDxf, handlesOf } from './readers/dxf-reader.mjs';
import { readLandXml } from './readers/landxml-reader.mjs';
import { sampleDrawing, fullDrawing, LAYERS_OFF, MORE_LAYERS, GOLDEN_OPTS } from '../golden/sample-drawing.mjs';
import { evaluate } from '../../public/js/engine/evaluate.js';
import { shownTurns, turnShape } from '../../public/js/engine/roundabout/turn-shapes.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'golden');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'latin1');
const drawing = sampleDrawing();
const byId = Object.fromEntries(drawing.objects.map((o) => [o.id, o]));
const dxf = readDxf(read('sample.dxf'));
const plain = readDxf(read('roundabout.dxf'));
const xml = readLandXml(read('sample.xml'));
const OBJECT_LAYERS = ['FP-POINT', 'FP-POINT-TEXT', 'FP-LINE', 'FP-SURFACE'];
const isObjectEntity = (e) => OBJECT_LAYERS.includes(e.layer);
const same = (a, b, msg) => assert.ok(a === b, `${msg}: ${a} is not ${b}`);
/** The same place, but for the last digits another kind of chip gives a computed one (golden.test.mjs says more). */
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.001, `${msg}: ${a} is not ${b}`);
const nearPt = (p, q, msg) => { near(p[0], q.x, `${msg} x`); near(p[1], q.y, `${msg} y`); same(p[2], q.z, `${msg} z`); };
const samePt = (p, q, msg) => { same(p[0], q.x, `${msg} x`); same(p[1], q.y, `${msg} y`); same(p[2], q.z, `${msg} z`); };

// ---------------------------------------------------------------- what any correct triangulation must be

/** The convex hull of plan points, counterclockwise, by the monotone chain (collinear points left out). */
function hull(points) {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (const q of [...p].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
const area2 = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const polygonArea = (poly) => poly.reduce((s, p, i) => s + area2(poly[0], p, poly[(i + 1) % poly.length]), 0) / 2;

/** True when d lies strictly inside the circle through a, b, c (counterclockwise), beyond a small tolerance. */
function inCircle(a, b, c, d) {
  const [ax, ay] = [a.x - d.x, a.y - d.y], [bx, by] = [b.x - d.x, b.y - d.y], [cx, cy] = [c.x - d.x, c.y - d.y];
  const det = (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay);
  const scale = (ax * ax + ay * ay + bx * bx + by * by + cx * cx + cy * cy) ** 2;
  return det > 1e-9 * scale;
}

/** Checks triangles [[a, b, c]] of points [{x, y, z}] (indices) are a triangulation of all of them. */
function assertTriangulation(pts, tris, what) {
  const h = hull(pts);
  assert.equal(tris.length, 2 * pts.length - 2 - h.length, `${what}: ${tris.length} triangles, as any triangulation of ${pts.length} points with ${h.length} on the hull has`);
  const used = new Set(tris.flat());
  assert.equal(used.size, pts.length, `${what}: every point is used`);
  let total = 0;
  const edges = new Set();
  for (const [a, b, c] of tris) {
    const A = area2(pts[a], pts[b], pts[c]);
    assert.ok(A > 0, `${what}: triangle ${a} ${b} ${c} runs counterclockwise seen from above`);
    total += A / 2;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      assert.ok(!edges.has(`${p} ${q}`), `${what}: the edge ${p} ${q} belongs to one triangle on each side at most`);
      edges.add(`${p} ${q}`);
    }
    pts.forEach((d, k) => { if (k !== a && k !== b && k !== c) assert.ok(!inCircle(pts[a], pts[b], pts[c], d), `${what}: point ${k} is inside the circle of triangle ${a} ${b} ${c}`); });
  }
  assert.ok(Math.abs(total - polygonArea(h)) < 1e-6, `${what}: the triangles cover the hull exactly (${total} against ${polygonArea(h)} sq ft)`);
  return h;
}

/** A triangle as a key that keeps its turning: the rotation that starts at its smallest index. */
const triKey = (t) => { const k = t.indexOf(Math.min(...t)); return [t[k], t[(k + 1) % 3], t[(k + 2) % 3]].join(' '); };

// ---------------------------------------------------------------- the DXF

test('DXF read back: the file, its version and units, its sections', () => {
  assert.equal(dxf.lineEnding, 'CRLF');
  assert.deepEqual(dxf.sectionNames, ['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS']);
  assert.equal(dxf.header.$ACADVER[1], 'AC1015');
  assert.equal(dxf.header.$INSUNITS[70], '21');
});

test('DXF read back: the point is a POINT at its position and level on FP-POINT', () => {
  const pts = dxf.entities.filter((e) => e.type === 'POINT');
  assert.equal(pts.length, 1);
  assert.equal(pts[0].layer, 'FP-POINT');
  assert.deepEqual(pts[0].markers, ['AcDbEntity', 'AcDbPoint']);
  samePt(pts[0].at, byId.P1.at, 'P1');
});

test('DXF read back: the open line with levels that differ is a 3D polyline, vertex for vertex', () => {
  const polys = dxf.entities.filter((e) => e.type === 'POLYLINE' && e.layer === 'FP-LINE');
  assert.equal(polys.length, 1);
  const p = polys[0];
  assert.deepEqual(p.markers, ['AcDbEntity', 'AcDb3dPolyline']);
  assert.equal(p.flags, 8, 'a 3D polyline, open');
  assert.equal(p.closed, false);
  const dummy = [10, 20, 30].map((c) => Number(p.raw.find((q) => q[0] === c)[1]));
  assert.deepEqual(dummy, [0, 0, 0], 'its dummy point is 0,0,0');
  assert.equal(p.raw.find((q) => q[0] === 66)[1], '1', 'it says its vertices follow');
  assert.equal(p.verts.length, byId.L1.points.length);
  p.verts.forEach((v, i) => {
    samePt(v.at, byId.L1.points[i], `L1 vertex ${i + 1}`);
    assert.equal(v.flags, 32, 'a 3D polyline vertex');
    assert.equal(v.owner, p.handle, 'owned by its polyline');
    assert.equal(v.layer, 'FP-LINE');
    assert.deepEqual(v.markers, ['AcDbEntity', 'AcDbVertex', 'AcDb3dPolylineVertex']);
  });
  assert.equal(p.seqend.owner, p.handle, 'the SEQEND is owned by its polyline');
  assert.equal(p.seqend.layer, 'FP-LINE');
  assert.deepEqual(p.seqend.markers, ['AcDbEntity']);
});

test('DXF read back: the closed flat shape is a closed light polyline at its level', () => {
  const lw = dxf.entities.filter((e) => e.type === 'LWPOLYLINE' && e.layer === 'FP-LINE');
  assert.equal(lw.length, 1);
  const e = lw[0];
  assert.equal(e.closed, true);
  assert.equal(e.flags, 1);
  assert.equal(e.hasElevation, true, 'group 38 is written');
  assert.equal(e.elevation, 102.5);
  assert.equal(e.verts.length, byId.L2.points.length);
  e.verts.forEach((v, i) => { same(v.x, byId.L2.points[i].x, `L2 ${i} x`); same(v.y, byId.L2.points[i].y, `L2 ${i} y`); same(v.bulge, 0, 'straight'); });
});

test('DXF read back: the surface is one 3DFACE per triangle at the points\' own levels, and its outer edge a closed 3D polyline', () => {
  const S = byId.S1.points;
  const faces = dxf.entities.filter((e) => e.type === '3DFACE');
  assert.ok(faces.every((f) => f.layer === 'FP-SURFACE'));
  const index = (c) => {
    const k = S.findIndex((p) => p.x === c[0] && p.y === c[1] && p.z === c[2]);
    assert.ok(k >= 0, `the corner ${c.join(', ')} is one of the surface's points, level and all`);
    return k;
  };
  const tris = faces.map((f) => {
    assert.deepEqual(f.markers, ['AcDbEntity', 'AcDbFace']);
    assert.deepEqual(f.corners[3], f.corners[2], 'a triangle: the fourth corner is the third again');
    assert.equal(f.edgeFlags, 0, 'every edge shows');
    return f.corners.slice(0, 3).map(index);
  });
  const h = assertTriangulation(S, tris, 'the DXF faces');
  const edge = dxf.entities.filter((e) => e.type === 'POLYLINE' && e.layer === 'FP-SURFACE');
  assert.equal(edge.length, 1, 'one outer edge');
  assert.equal(edge[0].flags, 9, 'a closed 3D polyline');
  const ring = edge[0].verts.map((v) => S[index(v.at)]);
  assert.equal(ring.length, h.length, 'the outer edge runs through the hull points');
  assert.ok(Math.abs(polygonArea(ring) - polygonArea(h)) < 1e-6 && polygonArea(ring) > 0, 'counterclockwise, round the whole surface');
  assert.equal(dxf.entities.filter((e) => e.layer === 'FP-SURFACE').length, faces.length + 1, 'no contour lines: the CAD program makes its own');
});

test('DXF read back: extents hold every coordinate, levels too, and are tight on the levels', () => {
  const lo = [10, 20, 30].map((c) => Number(dxf.header.$EXTMIN[c])), hi = [10, 20, 30].map((c) => Number(dxf.header.$EXTMAX[c]));
  const inside = (p, what) => p.forEach((v, k) => assert.ok(v >= lo[k] - 1e-9 && v <= hi[k] + 1e-9, `${what} lies inside the extents`));
  for (const e of dxf.entities) {
    if (e.type === 'LINE') { inside(e.a, 'a line'); inside(e.b, 'a line'); }
    if (e.type === 'POINT') inside(e.at, 'a point');
    if (e.type === 'LWPOLYLINE') for (const v of e.verts) inside([v.x, v.y, e.elevation], 'a light polyline');
    if (e.type === 'POLYLINE') for (const v of e.verts) inside(v.at, 'a 3D polyline');
    if (e.type === '3DFACE') for (const c of e.corners) inside(c, 'a face');
  }
  const levels = drawing.objects.flatMap((o) => (o.points || [o.at]).map((p) => p.z));
  assert.equal(lo[2], Math.min(0, ...levels), 'the lowest level, the roundabout being at 0');
  assert.equal(hi[2], Math.max(0, ...levels), 'the highest level');
  const layout = dxf.objects.find((o) => o.type === 'LAYOUT' && o.raw.some(([c, v]) => c === 1 && v === 'Model'));
  const lz = layout.raw.filter(([c]) => c === 34 || c === 35).map(([, v]) => Number(v));
  assert.deepEqual(lz, [lo[2], hi[2]], 'the model layout\'s extents carry the levels too');
});

test('DXF read back: the layers, the handles and owners, and the note', () => {
  const layers = dxf.tables.LAYER.map((r) => r.name);
  for (const l of OBJECT_LAYERS) assert.ok(layers.includes(l), `${l} is in the layer table`);
  for (const l of OBJECT_LAYERS) assert.ok(!plain.tables.LAYER.some((r) => r.name === l), `${l} is not added to a drawing without objects`);
  assert.equal(dxf.tableCounts.LAYER, layers.length, 'the layer table counts its records');
  assert.equal(dxf.tableCounts.LAYER, plain.tableCounts.LAYER + OBJECT_LAYERS.length, 'the layers of the objects, and no other, more than the roundabout alone');
  for (const e of dxf.entities) assert.ok(layers.includes(e.layer), `${e.type} is on a layer of the table`);
  const all = handlesOf(dxf);
  assert.equal(new Set(all).size, all.length, 'every handle is used once');
  assert.ok(all.every((x) => parseInt(x, 16) < dxf.seed), '$HANDSEED is past every handle');
  const ms = dxf.tables.BLOCK_RECORD.find((r) => r.name === '*Model_Space').handle;
  for (const e of dxf.entities) assert.equal(e.owner, ms, `${e.type} is owned by the model space`);
  const note = dxf.entities.filter((e) => e.layer === 'FP-NOTE').map((e) => e.text);
  assert.ok(note.some((t) => /roundabout is drawn flat at elevation 0/.test(t)), 'the note says the roundabout is flat');
  assert.ok(!plain.entities.some((e) => e.layer === 'FP-NOTE' && /elevation 0/.test(e.text)), 'a drawing without objects keeps its old note');
});

test('DXF read back: the roundabout in the drawing with objects is the roundabout alone, entity for entity', () => {
  const strip = (e) => JSON.stringify(e.raw.filter(([c]) => c !== 5 && c !== 330));
  const mine = dxf.entities.filter((e) => !isObjectEntity(e) && e.layer !== 'FP-NOTE');
  const theirs = plain.entities.filter((e) => e.layer !== 'FP-NOTE');
  assert.equal(mine.length, theirs.length);
  mine.forEach((e, i) => assert.equal(strip(e), strip(theirs[i]), `entity ${i} (${e.type} on ${e.layer}) is the same apart from its handle`));
  const notes = (d) => d.entities.filter((e) => e.layer === 'FP-NOTE').map((e) => e.text);
  assert.deepEqual(notes(dxf).slice(0, 3), notes(plain), 'the note keeps its three lines and adds one');
  assert.equal(notes(dxf).length, 4);
});

test('DXF read back: the roundabout alone is the engine\'s chains and fastest paths, coordinate for coordinate', () => {
  const res = evaluate(drawing.option.round, drawing.project.rules);
  const L = res.geometry.layers;
  const layerOf = { curb: 'FP-CURB', edge: 'FP-EDGE', centerline: 'FP-CENTERLINE', entrance: 'FP-YIELD', exit: 'FP-EXIT', inscribed: 'FP-INSCRIBED', crossing: 'FP-CROSSWALK' };
  for (const [id, layer] of Object.entries(layerOf)) {
    const ents = plain.entities.filter((e) => e.layer === layer && e.type !== 'LWPOLYLINE');
    assert.equal(ents.length, L[id].length, `${layer}: one entity per primitive`);
    L[id].forEach((p, i) => {
      if (p.type === 'line') { assert.equal(ents[i].type, 'LINE'); nearPt(ents[i].a, { ...p.a, z: 0 }, `${layer} ${i} start`); nearPt(ents[i].b, { ...p.b, z: 0 }, `${layer} ${i} end`); }
      else { assert.equal(ents[i].type, 'ARC'); nearPt(ents[i].c, { ...p.c, z: 0 }, `${layer} ${i} center`); near(ents[i].r, p.r, `${layer} ${i} radius`); }
    });
  }
  const paths = plain.entities.filter((e) => e.layer === 'FP-PATH');
  const moving = res.movements.filter((m) => m.ok && m.path);
  assert.equal(paths.length, moving.length);
  moving.forEach((m, i) => {
    assert.equal(paths[i].verts.length, m.path.n);
    paths[i].verts.forEach((v, k) => { near(v.x, m.path.x[k], `${m.id} ${k} x`); near(v.y, m.path.y[k], `${m.id} ${k} y`); });
  });
});

test('DXF read back: each painted bar of a crosswalk is a closed polyline of its own four corners', () => {
  const res = evaluate(drawing.option.round, drawing.project.rules);
  const bars = res.geometry.crosswalks.flatMap((c) => c.bars);
  const drawn = plain.entities.filter((e) => e.layer === 'FP-CROSSWALK' && e.type === 'LWPOLYLINE');
  assert.ok(bars.length >= 16, `${bars.length} bars on four legs`);
  assert.equal(drawn.length, bars.length);
  bars.forEach((bar, i) => {
    assert.equal(drawn[i].closed, true);
    assert.equal(drawn[i].verts.length, 4);
    drawn[i].verts.forEach((v, k) => { near(v.x, bar[k].x, `bar ${i} ${k} x`); near(v.y, bar[k].y, `bar ${i} ${k} y`); });
  });
});

// ---------------------------------------------------------------- the DXF with everything in it

const full = readDxf(read('full.dxf'));
const everything = fullDrawing();
const obj = Object.fromEntries(everything.objects.map((o) => [o.id, o]));

test('DXF read back: arcs, circles, texts and a polyline with a curb return are the true ones, on her layers', () => {
  const on = (layer, type) => full.entities.filter((e) => e.layer === layer && e.type === type);
  const [ret] = on('C-ROAD-CURB', 'LWPOLYLINE');
  assert.equal(on('C-ROAD-CURB', 'LWPOLYLINE').length, 1);
  assert.deepEqual([ret.closed, ret.elevation], [false, 100]);
  ret.verts.forEach((v, i) => { same(v.x, obj.L3.points[i].x, `x ${i}`); same(v.bulge, obj.L3.points[i].bulge || 0, `bulge ${i}`); });
  const [arc] = on('C-ROAD-CURB', 'ARC');
  assert.deepEqual([arc.c, arc.r, arc.start, arc.end], [[6638720, 1987500, 0], 25, 30, 200]);
  const [hole] = on('C-UTIL', 'CIRCLE');
  assert.deepEqual([hole.c, hole.r], [[6639100, 1987150, 99.5], 2]);
  const text = on('FP-TEXT', 'TEXT');
  assert.deepEqual(text.map((t) => t.text), ['PARCEL 12', 'NO TAKE'], 'one TEXT for each line');
  const [row] = on('FP-RIGHT-OF-WAY', 'LWPOLYLINE');
  assert.deepEqual([row.closed, row.hasElevation, row.verts.length], [true, false, 4]);
});

test('DXF read back: her layers keep their color and linetype, and the ones that are off arrive turned off', () => {
  const table = new Map(full.tables.LAYER.map((r) => [r.name, r]));
  const color = (name) => Number(table.get(name).raw.find(([c]) => c === 62)[1]), type = (name) => table.get(name).raw.find(([c]) => c === 6)[1];
  for (const l of MORE_LAYERS) assert.deepEqual([Math.abs(color(l.name)), type(l.name)], [l.color, l.linetype], l.name);
  for (const [name] of table) assert.equal(color(name) < 0, LAYERS_OFF.includes(name), `${name} is ${LAYERS_OFF.includes(name) ? 'off' : 'on'}`);
  const types = full.tables.LTYPE.map((r) => r.name);
  for (const t of ['Dashed', 'Hidden']) assert.ok(types.includes(t), `${t} is loaded`);
});

test('DXF read back: the tightest turn of each truck, its tires, its body and the ground it sweeps', () => {
  const res = evaluate(everything.option.round, everything.project.rules, { objects: everything.objects, trucks: true });
  const turns = shownTurns(res);
  assert.deepEqual(turns.map((t) => t.vehicle).sort(), ['WB-40', 'WB-50']);
  const lines = full.entities.filter((e) => e.type === 'LWPOLYLINE' && e.layer === 'FP-TRUCK' && !e.closed), bodies = full.entities.filter((e) => e.layer === 'FP-TRUCK' && e.closed);
  const swept = full.entities.filter((e) => e.layer === 'FP-TRUCK-BODY');
  const want = turns.map((t) => turnShape(t));
  assert.equal(lines.length, want.reduce((n, s) => n + Object.keys(s.tracks).length, 0), 'one line for each tire track');
  assert.equal(bodies.length, 4, 'a tractor and a trailer for each');
  assert.equal(swept.length, 4, 'two edges for each');
  const [left] = want[0].edges.left;
  same(swept[0].verts[0].x, left.x, 'the first swept edge starts where the engine\'s does');
  const said = full.entities.filter((e) => e.layer === 'FP-TRUCK' && e.type === 'TEXT').map((e) => e.text);
  assert.equal(said.length, 2);
  for (const t of said) assert.match(t, /^WB-[45]0 \w+ to \w+, \d\.\d ft from the .+ of the \w+ leg$/);
});

// ---------------------------------------------------------------- the LandXML

test('LandXML read back: the namespace, version, date and time, units, zone, project and application', () => {
  assert.match(xml.declaration, /^xml version="1\.0" encoding="UTF-8"$/);
  assert.equal(xml.ns, 'http://www.landxml.org/schema/LandXML-1.2');
  assert.equal(xml.version, '1.2');
  assert.equal(xml.date, GOLDEN_OPTS.date);
  assert.equal(xml.time, GOLDEN_OPTS.time);
  assert.equal(xml.unitSystem, 'Imperial');
  assert.deepEqual(xml.units, {
    areaUnit: 'squareFoot', linearUnit: 'USSurveyFoot', volumeUnit: 'cubicYard', temperatureUnit: 'fahrenheit',
    pressureUnit: 'inHG', angularUnit: 'decimal degrees', directionUnit: 'decimal degrees',
  });
  assert.equal(xml.coordinateSystem.epsgCode, '2226');
  assert.match(xml.coordinateSystem.name, /California zone 2/);
  assert.equal(xml.coordinateSystem.horizontalDatum, 'NAD83');
  assert.equal(xml.project.name, GOLDEN_OPTS.name);
  assert.equal(xml.application.name, 'First Pass');
  assert.equal(xml.root.children.map((c) => c.name).join(), 'Units,CoordinateSystem,Project,Application,CgPoints,Surfaces');
});

test('LandXML read back: the surface\'s points are northing, easting and level, ids from 1, and its faces a triangulation', () => {
  assert.equal(xml.surfaces.length, 1, 'one surface: the only object with triangles');
  const s = xml.surfaces[0];
  const S = byId.S1.points;
  assert.equal(s.name, 'Existing ground');
  assert.equal(s.surfType, 'TIN');
  assert.deepEqual(s.ids, S.map((_, i) => i + 1), 'ids from 1, in the surface\'s order');
  S.forEach((p, i) => {
    const q = s.points.get(i + 1);
    same(q.northing, p.y, `point ${i + 1} northing`);
    same(q.easting, p.x, `point ${i + 1} easting`);
    same(q.elevation, p.z, `point ${i + 1} level`);
  });
  for (const f of s.faces) for (const id of f) assert.ok(s.points.has(id), `face point ${id} exists`);
  const tris = s.faces.map((f) => f.map((id) => id - 1));
  const h = assertTriangulation(S, tris, 'the LandXML faces');
  same(Number(s.definition.elevMin), Math.min(...S.map((p) => p.z)), 'elevMin');
  same(Number(s.definition.elevMax), Math.max(...S.map((p) => p.z)), 'elevMax');
  assert.ok(Math.abs(Number(s.definition.area2DSurf) - polygonArea(h)) <= 0.005 + 1e-9, 'area2DSurf is the plan area to 0.01 sq ft');
  assert.ok(Number(s.definition.area3DSurf) >= Number(s.definition.area2DSurf), 'the area along the ground is no less than in plan');
});

test('the DXF faces and the LandXML faces are the same triangles, turning the same way', () => {
  const S = byId.S1.points;
  const fromDxf = dxf.entities.filter((e) => e.type === '3DFACE').map((f) => triKey(f.corners.slice(0, 3).map((c) => S.findIndex((p) => p.x === c[0] && p.y === c[1]))));
  const fromXml = xml.surfaces[0].faces.map((f) => triKey(f.map((id) => id - 1)));
  assert.deepEqual([...fromDxf].sort(), [...fromXml].sort());
});
