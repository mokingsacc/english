// The DXF writer's objects (public/js/engine/export/dxf.js, docs/design.md Phase 2, Downloads) in the cases the golden
// drawing does not hold: a point or a line with no level (on their own layers at level 0), a line flat at level 0, a
// closed line whose levels differ, a line with levels on only some points (drawn flat on its own layer and named, so it
// never stops the drawing), an object of a kind there is not, the objects' order, a large surface, a surface wider than
// about 6.35 miles (at her own points); and checkDxf refusing what it does not know or what is out of place (an unknown
// entity, a vertex outside a polyline, a polyline with no SEQEND, wrong flags and owners, a point outside the extents, a
// polyline that miscounts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../../public/js/engine/evaluate.js';
import { toDxf, checkDxf, objectEntities, OBJECT_LAYERS, NO_LEVEL_LAYERS } from '../../public/js/engine/export/dxf.js';
import { validateObject } from '../../public/js/engine/objects.js';
import { sampleProject } from '../../public/js/app/sample.js';
import { readDxf } from './readers/dxf-reader.mjs';

const p = sampleProject();
const res = evaluate(p.options[0].round, p.rules);
const OPTS = { name: p.name, epsg: p.epsg, option: { id: 'A', name: 'Option A' }, date: '2026-12-02' };
const X = 6638900, Y = 1987300;
const obj = (raw) => { const v = validateObject(raw); assert.ok(v.ok, v.problems.join(' ')); return v.value; };
const dxfOf = (objects) => toDxf(res, { ...OPTS, objects });

test('no objects, an empty list, or null: the same bytes as a drawing made before objects', () => {
  const before = toDxf(res, OPTS);
  assert.equal(dxfOf([]), before);
  assert.equal(dxfOf(null), before);
  assert.ok(!before.includes('FP-POINT') && !before.includes('FP-SURFACE'));
});

const noteOf = (text) => readDxf(text).entities.filter((e) => e.layer === 'FP-NOTE').map((e) => e.text);

test('a point with no level sits at level 0 on FP-POINT-NO-ELEV, a line with no level on FP-LINE-NO-ELEV; a line all at level 0 keeps elevation 0 on FP-LINE', () => {
  const objects = [
    obj({ id: 'P1', kind: 'point', name: 'No level', at: { x: X, y: Y, z: null } }),
    obj({ id: 'L1', kind: 'line', name: 'Plain', points: [{ x: X, y: Y }, { x: X + 10, y: Y + 5 }] }),
    obj({ id: 'L2', kind: 'line', name: 'Flat at 0', points: [{ x: X, y: Y, z: 0 }, { x: X + 10, y: Y, z: 0 }, { x: X + 10, y: Y + 10, z: 0 }] }),
    obj({ id: 'P2', kind: 'point', name: 'Spot', at: { x: X + 1, y: Y + 1, z: 0 } }),
  ];
  const notes = [];
  const text = toDxf(res, { ...OPTS, objects, notes });
  assert.deepEqual(checkDxf(text).problems, []);
  assert.deepEqual(notes, [], 'nothing of hers is left out, so the page has nothing to add');
  const d = readDxf(text);
  const pts = d.entities.filter((e) => e.type === 'POINT');
  assert.deepEqual(pts.map((e) => [e.layer, e.at]), [['FP-POINT-NO-ELEV', [X, Y, 0]], ['FP-POINT', [X + 1, Y + 1, 0]]]);
  const lws = d.entities.filter((e) => e.type === 'LWPOLYLINE' && /^FP-LINE/.test(e.layer));
  assert.deepEqual(lws.map((e) => e.layer), ['FP-LINE-NO-ELEV', 'FP-LINE']);
  assert.equal(lws[0].hasElevation, false, 'no level: no group 38');
  assert.deepEqual(lws[0].verts.map((v) => [v.x, v.y]), [[X, Y], [X + 10, Y + 5]]);
  assert.equal(lws[1].hasElevation, true, 'a level of 0 is still a level');
  assert.equal(lws[1].elevation, 0);
  assert.equal(lws[1].closed, false);
  for (const l of NO_LEVEL_LAYERS) assert.ok(d.tables.LAYER.some((r) => r.name === l.name && Number(r.color) === l.color), l.name);
  assert.ok(noteOf(text).includes('Points and lines with no elevation are drawn at 0 on the layers FP-POINT-NO-ELEV and FP-LINE-NO-ELEV. Leave those layers out when you build a surface from this drawing.'));
  // Only the layers in use join the table, and the note names only them.
  const onlyPoint = dxfOf([objects[0], objects[2]]);
  assert.deepEqual(readDxf(onlyPoint).tables.LAYER.map((r) => r.name).filter((n) => /NO-ELEV/.test(n)), ['FP-POINT-NO-ELEV']);
  assert.ok(noteOf(onlyPoint).includes('Points with no elevation are drawn at 0 on the layer FP-POINT-NO-ELEV. Leave that layer out when you build a surface from this drawing.'));
  const levelled = dxfOf([objects[2], objects[3]]);
  assert.ok(!levelled.includes('NO-ELEV'), 'a drawing where everything has a level has no such layer and no such note');
});

test('a closed line whose levels differ is a closed 3D polyline (flag 9)', () => {
  const L = obj({ id: 'L1', kind: 'line', name: 'Curb', closed: true, points: [{ x: X, y: Y, z: 1 }, { x: X + 10, y: Y, z: 2 }, { x: X + 10, y: Y + 10, z: 3 }] });
  const text = dxfOf([L]);
  assert.deepEqual(checkDxf(text).problems, []);
  const poly = readDxf(text).entities.find((e) => e.type === 'POLYLINE');
  assert.equal(poly.flags, 9);
  assert.deepEqual(poly.verts.map((v) => v.at), L.points.map((q) => [q.x, q.y, q.z]));
});

test('a line with a level on some points is drawn flat on FP-LINE-NO-ELEV and named, and the rest of the drawing is written', () => {
  // The review of 2 Dec 2026: one such line used to stop every DXF, the roundabout's too.
  const L = obj({ id: 'L1', kind: 'line', name: 'Half levelled', points: [{ x: X, y: Y, z: 1 }, { x: X + 10, y: Y, z: null }, { x: X + 20, y: Y, z: 2 }] });
  const S = obj({ id: 'S1', kind: 'surface', name: 'Ground', points: [{ x: X, y: Y + 20, z: 1 }, { x: X + 10, y: Y + 20, z: 2 }, { x: X, y: Y + 30, z: 3 }] });
  const notes = [];
  const text = toDxf(res, { ...OPTS, objects: [L, S], notes });
  const c = checkDxf(text);
  assert.deepEqual(c.problems, []);
  assert.ok(c.counts.ARC > 0 && c.counts['3DFACE'] === 1, 'the roundabout and the surface are there');
  const said = 'Half levelled has an elevation on 2 of its 3 points, so it is drawn flat at 0 on the layer FP-LINE-NO-ELEV, without its elevations. Give the other points an elevation to draw it in 3D.';
  assert.deepEqual(notes, [said]);
  assert.ok(noteOf(text).includes(said), 'the drawing\'s note says it too');
  const line = readDxf(text).entities.find((e) => e.type === 'LWPOLYLINE' && e.layer === 'FP-LINE-NO-ELEV');
  assert.equal(line.hasElevation, false);
  assert.deepEqual(line.verts.map((v) => [v.x, v.y]), L.points.map((p) => [p.x, p.y]));
  assert.equal(readDxf(text).entities.filter((e) => e.type === 'POLYLINE' && e.layer === 'FP-LINE').length, 0);
  // Five such lines: three by name, then a count.
  const many = [1, 2, 3, 4, 5].map((k) => obj({ id: `L${k}`, kind: 'line', name: `Ditch ${k}`, points: [{ x: X, y: Y + k, z: 1 }, { x: X + 10, y: Y + k, z: null }] }));
  const n2 = [];
  assert.deepEqual(checkDxf(toDxf(res, { ...OPTS, objects: many, notes: n2 })).problems, []);
  assert.deepEqual(n2.map((t) => t.split(' has ')[0]).slice(0, 3), ['Ditch 1', 'Ditch 2', 'Ditch 3']);
  assert.equal(n2[3], '2 more lines have an elevation on only some of their points, and are drawn the same way.');
  assert.equal(n2.length, 4);
});

test('an object of a kind there is not is refused, never left out quietly', () => {
  assert.throws(() => dxfOf([{ id: 'Q1', kind: 'cloud', name: 'Mist' }]), (e) => e.refused === true && /^Mist is of a kind First Pass does not know/.test(e.message));
});

test('objects are written in their order, each on its layer, and the three layers join the table', () => {
  const objects = [
    obj({ id: 'S1', kind: 'surface', name: 'Ground', points: [{ x: X, y: Y, z: 1 }, { x: X + 10, y: Y, z: 2 }, { x: X, y: Y + 10, z: 3 }] }),
    obj({ id: 'P1', kind: 'point', name: 'Spot', at: { x: X + 3, y: Y + 3, z: 4 } }),
  ];
  const ents = objectEntities(objects);
  assert.deepEqual(ents.map((e) => [e.kind, e.layer, e.object]), [['POLYLINE', 'FP-SURFACE', 'S1'], ['3DFACE', 'FP-SURFACE', 'S1'], ['POINT', 'FP-POINT', 'P1'],
    ['TEXT', 'FP-POINT-TEXT', 'P1'], ['TEXT', 'FP-POINT-TEXT', 'P1']]);
  const d = readDxf(dxfOf(objects));
  const used = new Set(ents.map((e) => e.layer));
  for (const l of OBJECT_LAYERS) assert.equal(!l.optional || used.has(l.name), d.tables.LAYER.some((r) => r.name === l.name && Number(r.color) === l.color), l.name);
});

test('a point is a cross with its number, elevation and description beside it, one under the other and clear of it', () => {
  const objects = [
    obj({ id: 'P12', kind: 'point', name: 'Point 12', at: { x: X, y: Y, z: 104.256 }, description: 'EP, top of curb' }),
    obj({ id: 'P13', kind: 'point', name: 'Point 13', at: { x: X + 40, y: Y, z: null } }),
    obj({ id: 'P14', kind: 'point', name: 'Point 14', at: { x: X + 80, y: Y, z: 99 }, layer: 'C-SURVEY' }),
  ];
  const d = readDxf(toDxf(res, { ...OPTS, objects, layers: [{ name: 'C-SURVEY', color: 3 }] }));
  assert.equal(Number(d.header.$PDMODE[70]), 3);
  assert.equal(Number(d.header.$PDSIZE[40]), 1.5);
  const words = d.entities.filter((e) => e.type === 'TEXT' && /^(FP-POINT|C-SURVEY)/.test(e.layer)).map((e) => [e.layer, e.text, e.at[0] - X, e.at[1] - Y, e.at[2]]);
  assert.deepEqual(words.map(([l, t, , , z]) => [l, t, z]), [
    ['FP-POINT-TEXT', '12', 104.256], ['FP-POINT-TEXT', '104.256', 104.256], ['FP-POINT-TEXT', 'EP, top of curb', 104.256],
    ['FP-POINT-TEXT', '13', 0], ['C-SURVEY', '14', 99], ['C-SURVEY', '99', 99],
  ]);
  for (const [, , dx] of words) assert.ok(dx % 40 >= 0.75 && dx % 40 < 3, `right of the cross, which reaches 0.75 ft: ${dx}`);
  assert.ok(words[0][3] - words[1][3] >= 2 && words[1][3] - words[2][3] >= 2, 'lines at least their height apart');
  const none = readDxf(dxfOf([]));
  assert.ok(!('$PDMODE' in none.header), 'nothing said about points in a drawing with none');
});

test('a 5,000 point surface writes and checks well within a second or two', () => {
  const points = [];
  for (let j = 0; j < 50; j++) for (let i = 0; i < 100; i++) points.push({ x: X + i * 2.5 + (j % 2) * 0.7, y: Y + j * 2.5 + (i % 3) * 0.3, z: 100 + Math.round(Math.sin(i / 7) * Math.cos(j / 5) * 1000) / 1000 });
  const S = obj({ id: 'S1', kind: 'surface', name: 'Big', points });
  const t0 = performance.now();
  const text = dxfOf([S]);
  const c = checkDxf(text);
  const ms = performance.now() - t0;
  assert.deepEqual(c.problems, []);
  assert.ok(c.counts['3DFACE'] > 9000, `${c.counts['3DFACE']} faces`);
  assert.ok(ms < 4000, `took ${ms.toFixed(0)} ms`);
});

test('a surface more than 6.35 miles across: every 3D face corner and its outer edge at her own points, to the 0.001 ft', () => {
  const pts = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) pts.push({ x: X + i * 12000 + 0.003, y: Y + j * 100 + 0.007, z: 100 + i + j * 0.001 });
  const S = obj({ id: 'S1', kind: 'surface', name: 'Wide', points: pts });
  const notes = [];
  const text = toDxf(res, { ...OPTS, objects: [S], notes });
  assert.deepEqual(checkDxf(text).problems, []);
  assert.deepEqual(notes, []);
  const mine = new Set(S.points.map((p) => `${p.x} ${p.y} ${p.z}`));
  const d = readDxf(text);
  const faces = d.entities.filter((e) => e.type === '3DFACE');
  assert.ok(faces.length >= 18);
  for (const f of faces) for (const c of f.corners) assert.ok(mine.has(c.join(' ')), `corner ${c.join(' ')} is one of her points`);
  const edge = d.entities.find((e) => e.type === 'POLYLINE' && e.layer === 'FP-SURFACE');
  for (const v of edge.verts) assert.ok(mine.has(v.at.join(' ')), `edge vertex ${v.at.join(' ')} is one of her points`);
});

test('when her own points would turn a thin face the wrong way, the grid\'s points are drawn and the note says by how much', () => {
  const S = obj({ id: 'S1', kind: 'surface', name: 'Long', points: [{ x: X, y: Y + 0.024, z: 100 }, { x: X + 20000, y: Y + 0.015, z: 101 }, { x: X + 40000, y: Y + 0.014, z: 102 }, { x: X + 20000, y: Y + 3000, z: 103 }] });
  const notes = [];
  const text = toDxf(res, { ...OPTS, objects: [S], notes });
  assert.deepEqual(checkDxf(text).problems, []);
  const said = 'Long is written with its points to the nearest 0.01 ft, the grid its triangles were worked out on, so every triangle stays valid. The largest move is 0.005 ft.';
  assert.deepEqual(notes, [said]);
  assert.ok(noteOf(text).includes(said));
  for (const f of readDxf(text).entities.filter((e) => e.type === '3DFACE')) {
    const [a, b, c] = f.corners;
    assert.ok((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0, 'counterclockwise from above');
  }
});

// ---------------------------------------------------------------- checkDxf refuses what it does not know

const good = dxfOf([
  obj({ id: 'L1', kind: 'line', name: 'Up', points: [{ x: X, y: Y, z: 1 }, { x: X + 10, y: Y, z: 2 }] }),
  obj({ id: 'P1', kind: 'point', name: 'Spot', at: { x: X + 3, y: Y + 3, z: 4 } }),
]);
const swap = (a, b) => { assert.ok(good.includes(a), `the file holds ${JSON.stringify(a)}`); return good.replace(a, b); };
const problemsOf = (text) => checkDxf(text).problems.join(' ');

test('checkDxf: the drawing with objects is clean', () => {
  const c = checkDxf(good);
  assert.deepEqual(c.problems, []);
  assert.equal(c.counts.POLYLINE, 1);
  assert.equal(c.counts.VERTEX, 2);
  assert.equal(c.counts.POINT, 1);
});

test('checkDxf refuses an entity First Pass does not write', () => {
  assert.match(problemsOf(swap('  0\r\nPOINT\r\n', '  0\r\nSPLINE\r\n')), /holds SPLINE, which First Pass does not write/);
});

test('checkDxf refuses a 3D polyline that is not one, a vertex out of place, and a polyline with no SEQEND', () => {
  assert.match(problemsOf(swap(' 70\r\n8\r\n', ' 70\r\n0\r\n')), /not a 3D polyline/);
  assert.match(problemsOf(swap(' 70\r\n32\r\n', ' 70\r\n0\r\n')), /not marked as a 3D polyline vertex/);
  assert.match(problemsOf(swap('  0\r\nSEQEND\r\n', '  0\r\nPOINT\r\n')), /3D polyline does not end with SEQEND|has no group code|markers/);
  const noPoly = good.replace(/  0\r\nPOLYLINE\r\n[\s\S]*?(?=  0\r\nVERTEX\r\n)/, '');
  assert.match(problemsOf(noPoly), /VERTEX is not inside a 3D polyline/);
});

test('checkDxf refuses wrong owners, missing markers, a point outside the extents, and a miscounted polyline', () => {
  const d = readDxf(good);
  const poly = d.entities.find((e) => e.type === 'POLYLINE');
  const v = poly.verts[0];
  assert.match(problemsOf(swap(`  5\r\n${v.handle}\r\n330\r\n${poly.handle}\r\n`, `  5\r\n${v.handle}\r\n330\r\n1\r\n`)), /VERTEX is not owned by its 3D polyline/);
  const pt = d.entities.find((e) => e.type === 'POINT');
  assert.match(problemsOf(swap(`  5\r\n${pt.handle}\r\n330\r\n${pt.owner}\r\n`, `  5\r\n${pt.handle}\r\n330\r\n${poly.handle}\r\n`)), /POINT is not owned by the model space/);
  assert.match(problemsOf(swap('100\r\nAcDb3dPolylineVertex\r\n', '100\r\nAcDb2dVertex\r\n')), /VERTEX does not have the markers/);
  const high = good.replace(/(AcDbPoint\r\n 10\r\n[^\r]+\r\n 20\r\n[^\r]+\r\n 30\r\n)4\.0\r\n/, '$1400.0\r\n');
  assert.notEqual(high, good);
  assert.match(problemsOf(high), /point lies outside the drawing extents/);
  const miscounted = good.replace(/(AcDbPolyline\r\n 90\r\n)(\d+)\r\n/, (m, a, n) => `${a}${Number(n) + 1}\r\n`);
  assert.notEqual(miscounted, good);
  assert.match(problemsOf(miscounted), /light polyline does not have the number of vertices it says/);
});

test('circles, arcs, polylines with arcs and texts are written as what they are, on their layers, at their elevations', () => {
  const objects = [
    obj({ id: 'C1', kind: 'circle', name: 'Ring', center: { x: X, y: Y, z: 12 }, radius: 65 }),
    obj({ id: 'A1', kind: 'arc', name: 'Bend', center: { x: X, y: Y, z: null }, radius: 40, start: 350, end: 80 }),
    obj({ id: 'L1', kind: 'line', name: 'Curb', layer: 'C-ROAD-CURB', points: [[X, Y, 5, 0.41421356], [X + 30, Y + 30, 5], [X + 30, Y + 90, 5]] }),
    obj({ id: 'L2', kind: 'line', name: 'Sloping', points: [[X, Y, 5, 1], [X + 30, Y, 6]] }),
    obj({ id: 'L3', kind: 'line', name: 'ROW', use: 'right_of_way', points: [[X - 200, Y], [X + 200, Y]] }),
    obj({ id: 'T1', kind: 'text', name: 'Label', at: { x: X, y: Y, z: 3 }, text: 'BEGIN 50\u00b0\nCURVE', height: 4, rotation: 90 }),
    obj({ id: 'P1', kind: 'point', name: 'Spot', layer: 'V-NODE', at: { x: X, y: Y, z: null } }),
  ];
  const layers = [{ name: 'C-ROAD-CURB', color: 30, linetype: 'Dashed' }, { name: 'V-NODE', color: 5, linetype: 'Continuous' }, { name: 'FP-CURB', color: 1, linetype: 'Center' }];
  const notes = [];
  const text = toDxf(res, { ...OPTS, objects, layers, notes });
  const c = checkDxf(text);
  assert.deepEqual(c.problems, []);
  assert.deepEqual(notes, []);
  assert.equal(c.counts.CIRCLE, 1);
  const d = readDxf(text);
  const on = (layer) => d.entities.filter((e) => e.layer === layer);
  const [ring, bend] = [d.entities.find((e) => e.type === 'CIRCLE'), on('FP-LINE-NO-ELEV').find((e) => e.type === 'ARC')];
  assert.deepEqual([ring.layer, ring.c, ring.r], ['FP-LINE', [X, Y, 12], 65]);
  assert.deepEqual([bend.r, bend.start, bend.end], [40, 350, 80]);
  const curb = on('C-ROAD-CURB')[0];
  assert.deepEqual([curb.type, curb.elevation, curb.verts.map((v) => v.bulge || 0)], ['LWPOLYLINE', 5, [0.4142136, 0, 0]]);
  const sloping = d.entities.find((e) => e.type === 'POLYLINE');
  assert.ok(sloping.verts.length > 10, 'an arc that climbs is written as short pieces of a 3D polyline');
  assert.deepEqual([on('FP-RIGHT-OF-WAY').length, on('V-NODE')[0].type], [1, 'POINT']);
  const words = on('FP-TEXT');
  assert.deepEqual(words.map((e) => [e.text, e.rotation, e.at[2]]), [['BEGIN 50\\U+00B0', 90, 3], ['CURVE', 90, 3]]);
  // Turned a quarter turn, the second line sits to the right of the first: 5/3 of the height away.
  assert.ok(Math.abs(words[1].at[0] - words[0].at[0] - 4 * 5 / 3) < 1e-8 && Math.abs(words[1].at[1] - words[0].at[1]) < 1e-8);
  // The layer table: hers with their colors and linetypes, the recolored one, and the linetypes they need.
  const row = (n) => d.tables.LAYER.find((r) => r.name === n);
  assert.deepEqual([Number(row('C-ROAD-CURB').color), Number(row('FP-CURB').color), Number(row('V-NODE').color)], [30, 1, 5]);
  assert.deepEqual([row('C-ROAD-CURB').linetype, row('FP-CURB').linetype, row('V-NODE').linetype], ['Dashed', 'Center', 'Continuous']);
  assert.deepEqual(d.tables.LTYPE.map((r) => r.name), ['ByBlock', 'ByLayer', 'Continuous', 'Dashed', 'Center']);
  assert.ok(text.includes('$LTSCALE'));
  assert.ok(!dxfOf([objects[0]]).includes('$LTSCALE'), 'a file with no dashes is as it was');
});
