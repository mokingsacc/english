// The finished surface on the plan and in the files: its marks (engine/roundabout/grade-marks.js), the DXF's contours,
// slopes, elevations, 3D lines and triangles (engine/export/grade-entities.js), and the LandXML's finished surface and the
// legs' alignments with their profiles (engine/export/landxml.js), each read back by the tests' own readers and compared
// with the surface, the ground and each leg's profile. Outside checks: ezdxf's audit when FP_EZDXF_PYTHON names a Python
// with it, and the LandXML 1.2 schema when FP_LANDXML_XSD names it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { evaluate } from '../../public/js/engine/evaluate.js';
import { defaultRoundabout } from '../../public/js/engine/roundabout/model.js';
import { gradeMarks } from '../../public/js/engine/roundabout/grade-marks.js';
import { validateObject, shapeOf } from '../../public/js/engine/objects.js';
import { sampler } from '../../public/js/engine/tin.js';
import { toDxf, checkDxf } from '../../public/js/engine/export/dxf.js';
import { toLandXml, checkLandXml } from '../../public/js/engine/export/landxml.js';
import { readDxf } from './readers/dxf-reader.mjs';
import { readLandXml } from './readers/landxml-reader.mjs';

const round = defaultRoundabout();
const C = round.center;
const hill = (x, y) => 312 + 0.02 * x - 0.008 * y + 2 * Math.sin(x / 170) * Math.cos(y / 140);
const grid = [];
for (let i = -11; i <= 11; i++) for (let j = -11; j <= 11; j++) grid.push({ x: C.x + 40 * i, y: C.y + 40 * j, z: Math.round(hill(40 * i, 40 * j) * 100) / 100 });
const ground = validateObject({ id: 'S1', kind: 'surface', name: 'Existing: Ground', points: grid }).value;
const spot = validateObject({ id: 'P4', kind: 'point', name: 'Shot', at: { x: C.x + 10, y: C.y, z: 311.25 }, description: 'EP' }).value;
const R = evaluate(round, {}, { objects: [ground], grading: true }), D = R.grading;
const bare = evaluate(round, {}, { grading: true });
const OPTS = { name: 'Elm', epsg: 2226, option: { id: 'A', name: 'Option A' }, date: '2026-12-22', time: '10:00:00', objects: [ground, spot] };
const onDesign = sampler(D.mesh), onGround = sampler(shapeOf(ground).mesh);
const near = (a, b, by, say) => assert.ok(Math.abs(a - b) <= by, `${say}: ${a}, not ${b}`);

test('the marks: contours lie at their elevation, slope ticks run down from the top, and nothing is marked with no elevation', () => {
  assert.equal(gradeMarks(bare.grading), null, 'no ground and no elevation given: nothing to show');
  const m = gradeMarks(D);
  assert.equal(gradeMarks(D), m, 'worked out once');
  assert.equal(m.every, 1);
  assert.ok(m.contours.length > 10 && m.contours.some((c) => c.major) && m.contours.every((c) => c.major === (c.z % 5 === 0)));
  for (const c of m.contours) for (const p of c.pts) near(onDesign(p.x, p.y), c.z, 0.02, `a ${c.z} ft contour`);
  assert.ok(m.cut.length > 5 && m.fill.length > 5, 'this ground is cut on one side and filled on the other');
  for (const t of [...m.cut, ...m.fill]) assert.ok(t.a.z > t.b.z, 'a tick runs downhill');
  for (const t of m.cut) near(t.a.z, onGround(t.a.x, t.a.y), 0.02, 'a cut starts on the ground');
  const highest = m.spots.find((s) => s.text.startsWith('HP ')), lowest = m.spots.find((s) => s.text.startsWith('LP '));
  assert.ok(highest.z > lowest.z);
  assert.equal(m.spots.filter((s) => s.text.includes('HP')).length, 1);
  for (const s of m.spots) near(Number(s.text.replace(/^[HL]P /, '')), s.z, 0.005001, 'the words say its elevation');
  for (const a of m.arrows) {
    assert.ok(a.a.z > a.b.z, 'an arrow points downhill');
    near(Number(a.text.slice(0, -1)), (100 * (a.a.z - a.b.z)) / Math.hypot(a.a.x - a.b.x, a.a.y - a.b.y), 0.051, `the grade of an arrow (${a.of})`);
  }
});

test('a number she gives for the elevation sets the surface at it with no ground drawn, so it is marked', () => {
  const r = structuredClone(round);
  r.elevation = 100;
  const m = gradeMarks(evaluate(r, {}, { grading: true }).grading);
  assert.ok(m && m.contours.length && !m.cut.length && !m.fill.length);
});

test('the DXF: contours at their elevation, the foot of the slopes on the ground, and the triangles on a layer that is off', () => {
  const d = readDxf(toDxf(R, OPTS)), on = (layer, type) => d.entities.filter((e) => e.layer === layer && (!type || e.type === type));
  assert.deepEqual(checkDxf(toDxf(R, OPTS)).problems, []);
  const contours = on('FP-FG-CONTOUR', 'LWPOLYLINE');
  assert.equal(contours.length, gradeMarks(D).contours.length);
  for (const c of contours) { assert.ok(c.hasElevation); for (const v of c.verts) near(onDesign(v.x, v.y), c.elevation, 0.02, 'a contour'); }
  const labels = on('FP-FG-CONTOUR', 'TEXT');
  assert.ok(labels.length >= 2 && labels.every((t) => Number(t.text) === t.at[2]), 'each label is its contour\'s elevation');
  const foot = on('FP-DAYLIGHT');
  assert.ok(foot.length && foot.every((e) => e.type === 'POLYLINE' && e.is3d));
  for (const e of foot) for (const v of e.verts) near(v.at[2], onGround(v.at[0], v.at[1]), 0.02, 'the foot of a slope');
  assert.equal(on('FP-FG-SURFACE', '3DFACE').length, D.mesh.tris.length / 3);
  let area = 0;
  for (const { corners: [a, b, c] } of on('FP-FG-SURFACE')) { const t = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; assert.ok(t > 0, 'every triangle faces up'); area += t; }
  near(area, D.area, 0.5, 'the area under the triangles');
  const color = (n) => Number(d.tables.LAYER.find((l) => l.name === n).color);
  assert.ok(color('FP-FG-SURFACE') < 0 && color('FP-FG-LINE') < 0, 'its triangles and 3D lines arrive turned off');
  assert.ok(color('FP-FG-CONTOUR') > 0 && color('FP-DAYLIGHT') > 0 && color('FP-SURFACE') > 0);
  assert.ok(d.entities.some((e) => e.type === 'TEXT' && /turned off, its lines in 3D on FP-FG-LINE and its triangles on FP-FG-SURFACE/.test(e.text)), 'the note says where they are');
  // Drawn with no ground and no elevation, the drawing is the flat plan it always was.
  const flat = readDxf(toDxf(bare, { ...OPTS, objects: [] }));
  assert.ok(!flat.entities.some((e) => /^FP-(FG|DAY|SLOPE)/.test(e.layer)) && !flat.tables.LAYER.some((l) => /^FP-(FG|DAY|SLOPE)/.test(l.name)));
});

test('the LandXML: the finished surface beside her own, her points, and each leg\'s center line with its profile', () => {
  const notes = [], text = toLandXml(R, { ...OPTS, notes }), x = readLandXml(text), k = checkLandXml(text);
  assert.deepEqual([k.problems, notes], [[], []]);
  assert.deepEqual(k.counts, { surfaces: 2, points: ground.points.length + x.surfaces[1].points.size, faces: 22 * 22 * 2 + D.mesh.tris.length / 3, cogo: 1, alignments: 4 });
  assert.deepEqual(x.surfaces.map((s) => s.name), ['Existing Ground', 'Option A Finished Ground']);
  const S = x.surfaces[1], back = sampler({ pts: S.ids.map((i) => { const p = S.points.get(i); return { x: p.easting, y: p.northing, z: p.elevation }; }), tris: S.faces.flat().map((i) => i - 1) });
  for (let a = 0; a < 6.28; a += 0.37) for (const r of [10, 45, 60, 90, 140]) { const p = [C.x + r * Math.cos(a), C.y + r * Math.sin(a)], z = onDesign(...p); if (z !== null) near(back(...p), z, 1e-6, 'the surface read back'); }
  const el = (e, name) => e.children.filter((c) => c.name === name);
  const [cg] = el(x.root, 'CgPoints'), [p] = el(cg, 'CgPoint');
  assert.deepEqual([p.attrs.name, p.attrs.code, p.text], ['4', 'EP', `${spot.at.y} ${spot.at.x} 311.25`]);
  const lines = el(el(x.root, 'Alignments')[0], 'Alignment');
  assert.deepEqual(lines.map((a) => a.attrs.name), D.legs.map((L) => `Option A ${L.name}`));
  lines.forEach((a, i) => {
    const L = D.legs[i], [line] = el(el(a, 'CoordGeom')[0], 'Line'), at = (n) => el(line, n)[0].text.split(' ').map(Number);
    assert.deepEqual([at('Start'), at('End')], [[L.start.y, L.start.x], [L.tie.y, L.tie.x]]);
    near(Number(a.attrs.length), L.length, 1e-4, 'its length');
    // The finished profile, followed by hand through its PVIs and parabolas, gives the surface's height along the leg.
    const [prof] = el(a, 'Profile'), pvi = el(prof, 'ProfAlign')[0].children.map((v) => { const [s, z] = v.text.split(' ').map(Number); return { s, z, long: Number(v.attrs.length || 0) }; });
    const height = (s) => {
      const k = Math.max(1, pvi.findIndex((v) => v.s >= s)), a0 = pvi[k - 1], b0 = pvi[k], g = (b0.z - a0.z) / (b0.s - a0.s);
      let z = a0.z + g * (s - a0.s);
      for (const [v, other, side] of [[a0, pvi[k - 2], 1], [b0, pvi[k + 1], -1]]) {
        if (!v.long || !other || Math.abs(s - v.s) >= v.long / 2) continue;
        const g2 = (other.z - v.z) / (other.s - v.s), change = side > 0 ? g - g2 : g2 - g;
        z += (change * (v.long / 2 - Math.abs(s - v.s)) ** 2) / (2 * v.long);
      }
      return z;
    };
    for (let s = 2; s < L.length; s += 7) near(height(s), L.profile.z[Math.round(s / 5)] + (height(s) - height(Math.round(s / 5) * 5)), 0.01, `${a.attrs.name} at ${s} ft`);
    const [surf] = el(prof, 'ProfSurf'), list = el(surf, 'PntList2D')[0].text.split(' ').map(Number);
    for (let q = 0; q < list.length; q += 2) near(list[q + 1], L.profile.ground[list[q] / 5], 1e-3, 'the ground profile');
    assert.equal(surf.attrs.name, `${a.attrs.name} Existing Ground`, 'a name her CAD program takes');
    assert.ok(list[list.length - 2] <= L.length, 'inside the alignment');
  });
});

test('with no ground the LandXML still has the shape in 3D, at elevation 0, and says so', () => {
  const notes = [], text = toLandXml(bare, { ...OPTS, objects: [], notes });
  assert.equal(checkLandXml(text).ok, true);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^There is no ground under the roundabout, so its finished surface is at elevation 0\./);
  assert.equal(readLandXml(text).surfaces.length, 1);
  const el = (e, name) => e.children.filter((c) => c.name === name);
  assert.equal(el(el(el(readLandXml(text).root, 'Alignments')[0], 'Alignment')[0], 'Profile')[0].children.filter((c) => c.name === 'ProfSurf').length, 0, 'no ground profile');
});

test('the check of a LandXML file finds broken points, alignments and profiles', () => {
  const good = toLandXml(R, OPTS), broken = (a, b) => { const bad = good.replace(a, b); assert.notEqual(bad, good, `the file holds ${a}`); return checkLandXml(bad).problems.join(' '); };
  assert.match(broken('<CgPoint name="4"', '<CgPoint'), /A point has no number/);
  assert.match(broken('</CgPoints>', '<CgPoint name="4">1 2 3</CgPoint></CgPoints>'), /Two points have the number 4/);
  assert.match(broken(' 311.25</CgPoint>', ' high</CgPoint>'), /Point 4 is not a northing, an easting and an elevation/);
  assert.match(broken('<Alignment name="Option A East leg"', '<Alignment name="Option A North leg"'), /Two alignments are called Option A North leg/);
  assert.match(broken(/<Alignment name="Option A North leg" length="[\d.]+"/, '<Alignment name="Option A North leg" length="12"'), /is not as long as it says/);
  assert.match(broken(/<End>[^<]+<\/End>/, ''), /has a line without its end/);
  assert.match(broken(/<PVI>0 [\d.]+<\/PVI>/, '<PVI>900 1</PVI>'), /runs past the end of its alignment.*stations that are not in order/);
  // A curve: its ends at one radius from its center, and as long as the turn between them.
  const curve = (rot, end, length) => good.replace(/<Line [^>]*>[\s\S]*?<\/Line>/, `<Curve rot="${rot}" radius="100"><Start>0 100</Start><Center>0 0</Center><End>${end}</End></Curve>`).replace(/(<Alignment name="Option A North leg" length=)"[\d.]+"/, `$1"${length}"`).replace(/<Profile name="Option A North leg">[\s\S]*?<\/Profile>/, '');
  assert.deepEqual(checkLandXml(curve('ccw', '100 0', (100 * Math.PI) / 2)).problems, [], 'a quarter turn from east to north');
  assert.deepEqual(checkLandXml(curve('cw', '100 0', 150 * Math.PI)).problems, [], 'three quarters the other way');
  assert.match(checkLandXml(curve('ccw', '90 0', (100 * Math.PI) / 2)).problems.join(' '), /a curve whose ends are not at its radius/);
});

const PY = process.env.FP_EZDXF_PYTHON, XSD = process.env.FP_LANDXML_XSD;
const inPython = (script, name, text, ...more) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-graded-')), file = path.join(dir, name);
  fs.writeFileSync(file, text);
  try { return execFileSync(PY, ['-I', '-c', script, file, ...more], { encoding: 'utf8' }).trim(); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

test('outside check: ezdxf reads the drawing with its finished surface and its audit finds nothing', { skip: PY ? false : 'set FP_EZDXF_PYTHON to a Python with ezdxf to run it' }, () => {
  const out = JSON.parse(inPython(['import sys, json, ezdxf', 'doc = ezdxf.readfile(sys.argv[1]); a = doc.audit(); m = doc.modelspace()',
    'print(json.dumps([len(a.errors), len(a.fixes), len(m.query("3DFACE[layer==\\"FP-FG-SURFACE\\"]")), sorted(l.dxf.name for l in doc.layers if l.is_off())]))'].join('\n'), 'graded.dxf', toDxf(R, OPTS)));
  assert.deepEqual(out, [0, 0, D.mesh.tris.length / 3, ['FP-FG-LINE', 'FP-FG-SURFACE']]);
});

test('outside check: the LandXML file is valid against the LandXML 1.2 schema', { skip: PY && XSD ? false : 'set FP_EZDXF_PYTHON to a Python with lxml, and FP_LANDXML_XSD to the schema file, to run it' }, () => {
  const out = inPython(['import sys', 'from lxml import etree', 'x = etree.XMLSchema(etree.parse(sys.argv[2])); d = etree.parse(sys.argv[1])', 'print(x.validate(d), [str(e) for e in x.error_log][:3])'].join('\n'), 'graded.xml', toLandXml(R, OPTS), XSD);
  assert.equal(out, 'True []');
});
