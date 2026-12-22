// Opening a file (public/js/app/import-session.js, engine/import/open.js): what it is told by its bytes, what the window is
// told of it, and the objects its chosen parts become, each one taken by the drawing's own checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createImport } from '../../public/js/app/import-session.js';
import { openFile } from '../../public/js/engine/import/open.js';
import { resolveObjectOp, applyObjectOp } from '../../public/js/app/object-ops.js';
import { op } from '../../public/js/app/ops.js';

const X = 6638900, Y = 1987300, near = { x: X, y: Y }, bytes = (s) => new TextEncoder().encode(s);
const ok = (r) => { assert.ok(r.ok, r.error); return r; };
/** Every object put in a drawing by the ops the page sends: the kept objects. */
function placed(t) {
  const doc = { options: [{ id: 'A', round: { center: near } }] }, state = { ids: new Set() };
  for (const l of t.layers) { const r = ok(resolveObjectOp(doc, op.putLayer(l), state)); r.ops.forEach((o) => applyObjectOp(doc, o)); }
  for (const { id, name, ...o } of t.objects) { const r = ok(resolveObjectOp(doc, op.addObject(o, { id, name }), state)); r.ops.forEach((q) => applyObjectOp(doc, q)); }
  return doc;
}

test('what a file is, by its first bytes', () => {
  const type = (s) => { const r = openFile(typeof s === 'string' ? bytes(s) : s); return r.ok ? r.type : r.error; };
  assert.equal(type('\ufeff<?xml version="1.0"?><LandXML/>'), 'landxml');
  assert.equal(type('  0\r\nSECTION\r\n  2\r\nHEADER\r\n'), 'dxf');
  assert.equal(type('999\nmade by\n0\nSECTION\n2\nENTITIES\n'), 'dxf');
  assert.equal(type('1,2,3,4,EP\n'), 'points');
  assert.match(type('AC1032\0\0\0'), /DWG/);
  assert.match(type('%PDF-1.7'), /PDF/);
  assert.match(type('PK\x03\x04'), /zip/);
  assert.match(type(new Uint8Array([1, 0, 2, 0, 0])), /does not know/);
  assert.match(type(''), /empty/);
  // Letters of an old code page: a degree sign as one byte.
  const old = new Uint8Array([...bytes('  0\nSECTION\n  2\nHEADER\n  9\n$DWGCODEPAGE\n  3\nANSI_1252\n  1\n90'), 0xb0, 10]);
  assert.ok(openFile(old).text.includes('90°'));
  assert.ok(openFile(new Uint8Array([0xff, 0xfe, ...[...'<LandXML/>'].flatMap((c) => [c.charCodeAt(0), 0])])).text.endsWith('<LandXML/>'));
});

test('a LandXML file: told about, then its surface, alignment, points and lines as objects', () => {
  const s = createImport(), P = (i, x, y, z) => `<P id="${i}">${Y + y} ${X + x} ${z}</P>`;
  const xml = `<LandXML version="1.2"><Units><Imperial linearUnit="USSurveyFoot"/></Units><CoordinateSystem epsgCode="2227"/><Application name="Survey" version="3"/>
    <Surfaces><Surface name="EG"><Definition surfType="TIN"><Pnts>${P(1, 0, 0, 10)}${P(2, 100, 0, 11)}${P(3, 100, 100, 12)}${P(4, 0, 100, 10)}</Pnts><Faces><F>1 2 3</F><F>1 3 4</F></Faces></Definition></Surface></Surfaces>
    <Alignments><Alignment name="Main" length="100" staStart="1000"><CoordGeom><Line><Start>${Y} ${X}</Start><End>${Y} ${X + 100}</End></Line></CoordGeom><Profile><ProfAlign name="FG"><PVI>1000 10</PVI><PVI>1100 12</PVI></ProfAlign></Profile></Alignment>
    <Alignment name="Ramp" length="50"><CoordGeom><Line><Start>${Y} ${X}</Start><End>${Y + 50} ${X}</End></Line><Line><Start>${Y + 90} ${X}</Start><End>${Y + 190} ${X}</End></Line></CoordGeom></Alignment></Alignments>
    <CgPoints><CgPoint name="101" code="EP">${Y + 5} ${X + 5} 10.2</CgPoint><CgPoint name="CP-1">${Y + 6} ${X + 6} 10.4</CgPoint></CgPoints>
    <Parcels><Parcel name="Lot 4"><CoordGeom><Line><Start>${Y} ${X}</Start><End>${Y} ${X + 50}</End></Line><Line><Start>${Y} ${X + 50}</Start><End>${Y + 50} ${X + 50}</End></Line><Line><Start>${Y + 50} ${X + 50}</Start><End>${Y} ${X}</End></Line></CoordGeom></Parcel></Parcels>
    <PipeNetworks><PipeNetwork name="Storm"/></PipeNetworks></LandXML>`;
  const r = ok(s.read({ name: 'site.xml', bytes: bytes(xml), near }));
  assert.deepEqual([r.type, r.program, r.zone, r.points, r.lines, r.left], ['landxml', 'Survey 3', 2227, 2, 1, { 'pipe networks': 1 }]);
  assert.deepEqual(r.surfaces.map((q) => [q.name, q.points, q.triangles]), [['EG', 4, 2]]);
  assert.deepEqual(r.alignments.map((q) => [q.name, q.curves, q.profile]), [['Main', 0, true], ['Ramp', 0, false]]);
  assert.deepEqual(r.box, { x0: X, y0: Y, x1: X + 100, y1: Y + 190 });
  const t = ok(s.take({ surfaces: [0], ground: 0, alignments: [0, 1], points: true, lines: true, near, reach: 800 })), doc = placed(t);
  assert.deepEqual(doc.objects.map((o) => [o.id, o.kind, o.name]), [['S1', 'surface', 'EG'], ['AL1', 'alignment', 'Main'], ['L1', 'line', 'Ramp'], ['P101', 'point', 'Point 101'], ['P102', 'point', 'CP-1'], ['L2', 'line', 'Lot 4']]);
  assert.equal(doc.objects[0].use, 'ground');
  assert.deepEqual(doc.objects[1].profile, [{ s: 1000, z: 10 }, { s: 1100, z: 12 }]);
  assert.equal(doc.objects[2].layer, 'FP-ALIGNMENT');
  assert.equal(doc.objects[3].description, 'EP');
  assert.deepEqual([doc.objects[5].closed, doc.objects[5].points.length], [true, 3]);
  assert.match(t.notes.join('\n'), /EG: all 4 points\./);
  assert.match(t.notes.join('\n'), /Ramp has a shape First Pass alignments cannot have/);
  assert.match(t.notes.join('\n'), /Not read: 1 pipe networks/);
  assert.match(s.read({ name: 'x.xml', bytes: bytes('<LandXML><PipeNetworks><PipeNetwork/></PipeNetworks></LandXML>') }).error, /no surfaces, alignments, points or lines/);
});

test('a point file: its format found, or told; points with their own numbers and a surface from them', () => {
  const s = createImport(), text = Array.from({ length: 30 }, (_, i) => `${200 + i},${Y + (i % 6) * 20},${X + Math.floor(i / 6) * 20},${300 + i * 0.1},EP`).join('\n');
  const r = ok(s.read({ name: 'shots.txt', bytes: bytes(text), near }));
  assert.deepEqual([r.type, r.format, r.count, r.levels, r.rows.length, r.skipped], ['points', 'PNEZD', 30, 30, 30, 0]);
  assert.equal(ok(s.read({ near, format: 'PENZD' })).format, 'PENZD');
  ok(s.read({ near }));
  const t = ok(s.take({ points: true, surface: true, surfaceName: 'July shots', ground: true })), doc = placed(t);
  assert.deepEqual([doc.objects[0].kind, doc.objects[0].name, doc.objects[0].points.length, doc.objects[0].use], ['surface', 'July shots', 30, 'ground']);
  assert.deepEqual(doc.objects.slice(1).map((o) => o.id), Array.from({ length: 30 }, (_, i) => `P${200 + i}`));
  assert.match(s.take({ points: false }).error, /Choose points/);
  assert.match(createImport().take({}).error, /no file/);
});

test('a drawing inserted: its lines, arcs, circles, texts and points as the drawing\'s own, on its layers', () => {
  const s = createImport(), r = ok(s.read({ name: 'base.dxf', bytes: new Uint8Array(fs.readFileSync(new URL('../engine/fixtures/one-of-each.dxf', import.meta.url))), near }));
  assert.equal(r.type, 'dxf');
  assert.ok(r.layers.some((l) => l.name === 'ARC' && l.n === 1 && l.on));
  const t = ok(s.take({ how: 'insert', layers: ['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'TEXT', 'MTEXT', 'HATCH-EDGE'] })), doc = placed(t);
  const on = (l) => doc.objects.filter((o) => o.layer === l);
  assert.deepEqual(on('LINE')[0].points, [{ x: X, y: Y, z: 1 }, { x: X + 100, y: Y + 50, z: 3 }]);
  assert.deepEqual([on('CIRCLE')[0].kind, on('CIRCLE')[0].radius, on('CIRCLE')[0].center], ['circle', 25, { x: X + 10, y: Y + 10, z: null }]);
  const a = on('ARC')[0];
  assert.deepEqual([a.kind, a.radius, a.center.x, a.center.y, Math.round(a.start * 1e4) / 1e4, Math.round(a.end * 1e4) / 1e4], ['arc', 40, X, Y, 30, 300]);
  assert.deepEqual([on('LWPOLYLINE')[0].closed, on('LWPOLYLINE')[0].points.length, on('LWPOLYLINE')[0].points[1].bulge, on('LWPOLYLINE')[0].points[0].z], [true, 4, 0.6, 7]);
  assert.deepEqual([on('TEXT')[0].text, on('TEXT')[0].at, on('TEXT')[0].height, on('TEXT')[0].rotation], ['Right of way', { x: X + 7, y: Y + 9, z: null }, 4, 30]);
  assert.equal(on('MTEXT')[0].text, 'First line\nSecond Ø12');
  assert.deepEqual(doc.layers.map((l) => [l.name, l.color]).slice(0, 2), [['LINE', 1], ['CIRCLE', 2]]);
  assert.match(t.notes.join(' '), /1 hatch came in as its outline/);
  assert.match(s.take({ how: 'insert', layers: [] }).error, /nothing on the layers/);
});

test('a drawing attached: its own layers, some of them off, and none of it an object', () => {
  const s = createImport();
  ok(s.read({ name: 'base.dxf', bytes: new Uint8Array(fs.readFileSync(new URL('../engine/fixtures/one-of-each.dxf', import.meta.url))), near }));
  const t = ok(s.take({ how: 'attach', layers: ['LINE', 'TEXT'] }));
  assert.deepEqual(t.objects, []);
  assert.deepEqual(t.sheet.layers.filter((l) => l.on).map((l) => l.name), ['LINE', 'TEXT']);
  assert.ok(t.sheet.v instanceof Float64Array && t.sheet.p instanceof Int32Array);
});
