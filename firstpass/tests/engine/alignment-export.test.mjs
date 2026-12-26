// Her alignments in the downloads: in the LandXML each is an alignment with true curves, the stations she starts at, its
// finished profile and the ground under it; in the DXF a polyline with true arcs, its stations as text and its finished
// line as a 3D polyline. Read back by the tests' own readers and set against the engine's own geometry, and (outside
// checks) by lxml with the LandXML 1.2 schema and by ezdxf.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { toLandXml, checkLandXml, landXmlRefusal } from '../../public/js/engine/export/landxml.js';
import { toDxf, checkDxf } from '../../public/js/engine/export/dxf.js';
import { validateObject } from '../../public/js/engine/objects.js';
import { layoutOf } from '../../public/js/engine/alignment.js';
import { groundOf, groundAt } from '../../public/js/engine/ground.js';
import { evaluate } from '../../public/js/engine/index.js';
import { defaultRoundabout } from '../../public/js/engine/roundabout/model.js';
import { readLandXml } from './readers/landxml-reader.mjs';
import { readDxf } from './readers/dxf-reader.mjs';

const X = 6638900, Y = 1987300, near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const obj = (raw) => { const v = validateObject(raw); assert.ok(v.ok, v.problems.join(' ')); return v.value; };
const ground = () => { const points = []; for (let j = 0; j <= 12; j++) for (let i = 0; i <= 12; i++) points.push({ x: X + i * 100, y: Y + j * 100, z: 300 + 6 * Math.sin(i / 3) + j * 0.4 }); return obj({ id: 'S1', kind: 'surface', name: 'Existing Ground', points }); };
const road = (over = {}) => obj({ id: 'AL1', kind: 'alignment', name: 'Elm / Oak "Road"', start: 1000, speed: 35, points: [{ x: X + 50, y: Y + 300 }, { x: X + 600, y: Y + 320, radius: 400 }, { x: X + 900, y: Y + 700, radius: 350 }, { x: X + 1400, y: Y + 720 }],
  profile: [{ s: 1000, z: 301 }, { s: 1300, z: 308, length: 200 }, { s: 1800, z: 300, length: 260 }, { s: 2100, z: 304 }], ...over });
const OPTS = { name: 'Elm & 5th', epsg: 2226, date: '2026-12-22', time: '09:30:00' };
const kids = (el, name) => (el ? el.children.filter((c) => c.name === name) : []), kid = (el, name) => kids(el, name)[0] || null, nums = (el) => el.text.trim().split(/\s+/).map(Number);

test('an alignment goes into the LandXML with its curves, its stations, its finished profile and the ground under it', () => {
  const objects = [ground(), road()], text = toLandXml(null, { ...OPTS, objects }), got = checkLandXml(text), L = layoutOf(road());
  assert.deepEqual(got.problems, []);
  assert.deepEqual(got.alignments.map((a) => a.name), ['Elm Oak Road']);
  const A = kid(kid(readLandXml(text).root, 'Alignments'), 'Alignment'), parts = kid(A, 'CoordGeom').children;
  assert.equal(A.attrs.staStart, '1000');
  near(Number(A.attrs.length), L.length);
  assert.deepEqual(parts.map((p) => p.name), ['Line', 'Curve', 'Line', 'Curve', 'Line']);
  assert.deepEqual(parts.map((p) => p.attrs.rot).filter(Boolean), ['ccw', 'cw'], 'a left turn, then a right');
  assert.deepEqual(parts.map((p) => p.attrs.radius).filter(Boolean).map(Number), [400, 350]);
  parts.forEach((p, i) => { const s = nums(kid(p, 'Start')), e = L.elements[i]; near(s[0], e.a.y); near(s[1], e.a.x); near(Number(p.attrs.staStart), 1000 + e.d0); });
  const P = kid(A, 'Profile'), F = kid(P, 'ProfAlign'), G = kid(P, 'ProfSurf');
  assert.deepEqual(F.children.map((c) => [c.name, ...nums(c), c.attrs.length === undefined ? 0 : Number(c.attrs.length)]), [['PVI', 1000, 301, 0], ['ParaCurve', 1300, 308, 200], ['ParaCurve', 1800, 300, 260], ['PVI', 2100, 304, 0]]);
  // The ground: the surface's own elevation at each place; it stops where the surface does.
  const at = groundAt(groundOf(objects)), list = nums(kid(G, 'PntList2D'));
  near(list[0], 1000);
  near(list[1], at(X + 50, Y + 300));
  const last = list[list.length - 2];
  assert.ok(last < L.end - 50 && last > 1000, `the ground ends at ${last}, before the road does at ${L.end}`);
});

test('a road made shorter after its profile: the file holds the part of the profile on the road, and says so', () => {
  const o = road({ points: [{ x: X + 50, y: Y + 300 }, { x: X + 600, y: Y + 320, radius: 400 }, { x: X + 900, y: Y + 700 }] }), L = layoutOf(o), notes = [];
  assert.ok(L.end < 2100 && L.end > 1700, String(L.end));
  const text = toLandXml(null, { ...OPTS, objects: [ground(), o], notes });
  assert.deepEqual(checkLandXml(text).problems, []);
  const F = kid(kid(kid(kid(readLandXml(text).root, 'Alignments'), 'Alignment'), 'Profile'), 'ProfAlign').children, last = nums(F[F.length - 1]);
  assert.equal(F[F.length - 1].name, 'PVI');
  near(last[0], L.end);
  assert.ok(notes.some((n) => /^The profile of Elm Oak Road runs past the end of its road, from 10\+00\.00 to \d+\+\d\d\.\d\d: the file holds the part on the road\.$/.test(n)), notes.join(' '));
  // None of it on the road: the road goes without it.
  const away = toLandXml(null, { ...OPTS, objects: [road({ start: 9000 })], notes });
  assert.deepEqual(checkLandXml(away).problems, []);
  assert.ok(!away.includes('<ProfAlign'));
  assert.match(notes[notes.length - 1], /^The profile of Elm Oak Road is not on its road, which runs from 90\+00\.00 to /);
});

test('an alignment alone is enough for a file, one with no profile has none, and names stay apart from the legs', () => {
  const plain = road({ profile: [] });
  assert.equal(landXmlRefusal(null, [plain]), null);
  const text = toLandXml(null, { ...OPTS, objects: [plain] });
  assert.deepEqual(checkLandXml(text).problems, []);
  assert.ok(!text.includes('<Profile'));
  const round = defaultRoundabout(), r = evaluate(round, {}, { objects: [], grading: true, trucks: false });
  const both = toLandXml(r, { ...OPTS, option: { id: 'A', name: 'Option A' }, objects: [road({ name: 'Option A North leg' })] }), got = checkLandXml(both);
  assert.deepEqual(got.problems, []);
  assert.deepEqual(got.alignments.map((a) => a.name).slice(0, 2), ['Option A North leg', 'Option A North leg (2)']);
});

test('in the DXF it is a polyline with true arcs, its stations as text, and its finished line in 3D', () => {
  const o = road(), r = evaluate(defaultRoundabout(), {}, { objects: [], trucks: false }), text = toDxf(r, { ...OPTS, objects: [o] });
  assert.deepEqual(checkDxf(text).problems, []);
  const mine = readDxf(text).entities.filter((e) => e.layer === 'FP-ALIGNMENT'), L = layoutOf(o);
  const line = mine.find((e) => e.type === 'LWPOLYLINE' && e.verts.length === L.verts.length);
  assert.ok(line, mine.map((e) => e.type).join(' '));
  assert.equal(line.verts.filter((p) => Math.abs(p.bulge || 0) > 1e-9).length, 2);
  line.verts.forEach((p, i) => { near(p.x, L.verts[i].x); near(p.y, L.verts[i].y); });
  assert.ok(mine.some((e) => e.type === 'TEXT' && /^1\d\+00$/.test(e.text)), 'its stations');
  const three = mine.find((e) => e.type === 'POLYLINE');
  assert.ok(three && new Set(three.verts.map((p) => p.at[2])).size > 5, 'the finished line has its elevations');
});

const PY = process.env.FP_EZDXF_PYTHON, XSD = process.env.FP_LANDXML_XSD;
test('outside check: the schema takes the LandXML and ezdxf reads the DXF with no errors', { skip: PY && XSD ? false : 'set FP_EZDXF_PYTHON and FP_LANDXML_XSD to run it' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-align-')), xml = path.join(dir, 'a.xml'), dxf = path.join(dir, 'a.dxf'), objects = [ground(), road(), road({ id: 'AL2', name: 'Second', profile: [], start: -50 })];
  const r = evaluate(defaultRoundabout(), {}, { objects: [], grading: true, trucks: false });
  fs.writeFileSync(xml, toLandXml(r, { ...OPTS, option: { id: 'A', name: 'Option A' }, objects }));
  fs.writeFileSync(dxf, toDxf(r, { ...OPTS, objects }));
  const script = ['import sys, ezdxf', 'from lxml import etree', 'schema = etree.XMLSchema(etree.parse(sys.argv[1]))', 'ok = schema.validate(etree.parse(sys.argv[2]))', 'print("valid" if ok else str(list(schema.error_log)[:3]))',
    'doc = ezdxf.readfile(sys.argv[3])', 'a = doc.audit()', 'print(len(a.errors), len(a.fixes), len(doc.modelspace().query("*[layer==\\"FP-ALIGNMENT\\"]")))'].join('\n');
  const out = execFileSync(PY, ['-I', '-c', script, XSD, xml, dxf], { encoding: 'utf8' }).trim().split('\n');
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(out[0], 'valid');
  assert.match(out[1], /^0 0 [1-9]\d*$/);
});
