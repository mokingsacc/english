// The LandXML export (public/js/engine/export/landxml.js) beyond the golden drawing, for her own surfaces and points (the
// finished surface and the legs' alignments are in graded-export.test.mjs): nothing to write refused in a plain sentence; names made safe, unique and escaped, the file plain ASCII; the units and zone words; points the
// triangulation leaves out not listed; the date and time; two surfaces; and checkLandXml finding each kind of broken file
// (not well formed, the wrong namespace or version, a face whose point is missing, a number that is not one, northing
// and easting swapped, ids repeated, a point no face uses, no surface, two surfaces with one name). Outside checks: when
// FP_EZDXF_PYTHON names a Python, its own XML parser reads the golden file and a file with awkward names; with
// FP_LANDXML_XSD naming the LandXML 1.2 schema file (kept outside the repo) and lxml in that Python, both are validated
// against the schema. After the review of 2 Dec 2026: a long thin face on a corridor-wide surface judged exactly (the
// check had refused correct files), U+FFFE and U+FFFF kept out of the file and references to characters XML forbids
// refused, and a surface wider than about 6.35 miles written at her own points to the 0.001 ft.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { toLandXml, checkLandXml, xmlText, xmlNum, LANDXML_NS } from '../../public/js/engine/export/landxml.js';
import { turn } from '../../public/js/engine/export/mesh.js';
import { validateObject, shapeOf } from '../../public/js/engine/objects.js';
import { readLandXml } from './readers/landxml-reader.mjs';

const X = 6638900, Y = 1987300;
const obj = (raw) => { const v = validateObject(raw); assert.ok(v.ok, v.problems.join(' ')); return v.value; };
const tri = (id, name, dz = 0) => obj({ id, kind: 'surface', name, points: [{ x: X, y: Y, z: 1 + dz }, { x: X + 10, y: Y, z: 2 + dz }, { x: X, y: Y + 10, z: 3 + dz }] });
const OPTS = { name: 'Elm & 5th', epsg: 2226, date: '2026-12-02', time: '09:30:00' };
const GOLDEN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'golden', 'sample.xml');

test('with no surface, no point and no roundabout it is refused in a plain sentence, and nothing is written', () => {
  for (const objects of [[], null, [obj({ id: 'L1', kind: 'line', name: 'Edge', points: [{ x: X, y: Y }, { x: X + 1, y: Y }] })]]) {
    assert.throws(() => toLandXml(null, { ...OPTS, objects }), (e) => e.refused === true
      && e.message === 'There is no surface, point or center line to put in a LandXML file. Save a DXF drawing instead.');
  }
  assert.throws(() => toLandXml(null, { ...OPTS, objects: [{ id: 'Q1', kind: 'cloud', name: 'Mist' }] }), (e) => e.refused === true && /does not know/.test(e.message));
});

test('her points: each with its number, its description and its elevation, or none when she gave none', () => {
  const pt = (id, z, more = {}) => obj({ id, kind: 'point', name: 'Spot', at: { x: X + 1, y: Y + 2, z }, ...more });
  const text = toLandXml(null, { ...OPTS, objects: [pt('P1', 101.25), pt('P12', null, { description: 'EP <edge> & "curb"' })] });
  assert.deepEqual(checkLandXml(text).problems, []);
  assert.deepEqual(checkLandXml(text).counts, { surfaces: 0, points: 0, faces: 0, cogo: 2, alignments: 0 });
  const [list] = readLandXml(text).root.children.filter((c) => c.name === 'CgPoints');
  assert.deepEqual(list.children.map((c) => [c.attrs.name, c.attrs.code, c.attrs.desc, c.text]), [
    ['1', undefined, undefined, `${Y + 2} ${X + 1} 101.25`],
    ['12', 'EP <edge> & "curb"', 'EP <edge> & "curb"', `${Y + 2} ${X + 1}`],
  ]);
});

test('names: safe for a CAD object name, unique in the file, escaped, and the whole file plain ASCII', () => {
  const objects = [tri('S1', 'Ground: north <v2> & "old"'), tri('S2', 'ground: NORTH <V2> & "OLD"', 5), tri('S3', 'Señora ? lot 4', 9)];
  const text = toLandXml(null, { ...OPTS, name: 'Calle Señora & 5th <draft>', objects });
  assert.ok(!/[^\x0a\x20-\x7e]/.test(text), 'plain ASCII');
  assert.deepEqual(checkLandXml(text).problems, []);
  const r = readLandXml(text);
  assert.deepEqual(r.surfaces.map((s) => s.name), ['Ground north v2 & old', 'ground NORTH V2 & OLD (S2)', 'Señora lot 4']);
  assert.deepEqual(r.surfaces.map((s) => s.desc), ['S1: Ground: north <v2> & "old"', 'S2: ground: NORTH <V2> & "OLD"', 'S3: Señora ? lot 4']);
  assert.equal(r.project.name, 'Calle Señora & 5th <draft>');
  assert.equal(xmlText('a\u0001b\ud800c\u{1F600}'), 'a b?c&#x1F600;');
  assert.equal(xmlNum(-0), '0');
  assert.equal(xmlNum(1e-7), '0.0000001');
  assert.equal(xmlNum(6638894.89), '6638894.89');
  assert.throws(() => xmlNum(NaN));
});

test('units and zone: US survey feet by default, feet when international is asked, the zone named', () => {
  const objects = [tri('S1', 'Ground')];
  const survey = readLandXml(toLandXml(null, { ...OPTS, objects }));
  assert.equal(survey.units.linearUnit, 'USSurveyFoot');
  assert.deepEqual(survey.coordinateSystem, {
    name: 'NAD83 / California zone 2 (ftUS)', epsgCode: '2226', horizontalDatum: 'NAD83', horizontalCoordinateSystemName: 'CA83-IIF',
    desc: 'California state plane, CCS83 zone 2 (EPSG 2226), US survey feet',
  });
  const intl = toLandXml(null, { ...OPTS, objects, units: 'international' });
  assert.equal(readLandXml(intl).units.linearUnit, 'foot');
  const a = toLandXml(null, { ...OPTS, objects }).split('\n'), b = intl.split('\n');
  assert.deepEqual(a.filter((l, i) => l !== b[i]).length, 1, 'only the units line differs');
  for (const [epsg, z] of [[2225, 'I'], [2229, 'V'], [2230, 'VI']]) assert.equal(readLandXml(toLandXml(null, { ...OPTS, epsg, objects })).coordinateSystem.horizontalCoordinateSystemName, `CA83-${z}F`);
  assert.equal(readLandXml(toLandXml(null, { ...OPTS, epsg: 3310, objects })).coordinateSystem.name, 'EPSG 3310');
});

test('points the triangulation leaves out (on top of another) are not listed, and the faces still name the right points', () => {
  const S = obj({ id: 'S1', kind: 'surface', name: 'Ground', points: [
    { x: X, y: Y, z: 1 }, { x: X, y: Y, z: 9 }, { x: X + 10, y: Y, z: 2 }, { x: X + 10, y: Y + 10, z: 3 }, { x: X, y: Y + 10, z: 4 },
  ] });
  const text = toLandXml(null, { ...OPTS, objects: [S] });
  assert.deepEqual(checkLandXml(text).problems, []);
  const s = readLandXml(text).surfaces[0];
  assert.equal(s.points.size, 4, 'the repeat of the first point is left out');
  const levels = [...s.points.values()].map((p) => p.elevation);
  assert.deepEqual(levels, [1, 2, 3, 4], 'the first of two points in one place is kept, with its level');
  for (const f of s.faces) for (const id of f) assert.ok(s.points.has(id));
});

test('the date and time: as given, from a Date in UTC, or now', () => {
  const objects = [tri('S1', 'Ground')];
  const at = (o) => { const r = readLandXml(toLandXml(null, { ...o, objects })); return `${r.date} ${r.time}`; };
  assert.equal(at({ date: '2026-12-02', time: '17:05:09' }), '2026-12-02 17:05:09');
  assert.equal(at({ date: '2026-12-02' }), '2026-12-02 00:00:00');
  assert.equal(at({ date: new Date(Date.UTC(2026, 11, 2, 23, 4, 5)) }), '2026-12-02 23:04:05');
  assert.equal(at({ date: '2026-12-02', time: '25:00:00' }), '2026-12-02 00:00:00', 'a time that is not one is not written');
  assert.match(at({}), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});

test('two surfaces: each its own points from 1 and its own faces', () => {
  const text = toLandXml(null, { ...OPTS, objects: [tri('S1', 'Existing'), obj({ id: 'L1', kind: 'line', name: 'Edge', points: [{ x: X, y: Y }, { x: X + 1, y: Y }] }), tri('S2', 'Proposed', 2)] });
  const c = checkLandXml(text);
  assert.deepEqual(c.problems, []);
  assert.deepEqual(c.counts, { surfaces: 2, points: 6, faces: 2, cogo: 0, alignments: 0 });
  const r = readLandXml(text);
  assert.deepEqual(r.surfaces.map((s) => [s.name, [...s.points.keys()].join(' '), s.faces.length]), [['Existing', '1 2 3', 1], ['Proposed', '1 2 3', 1]]);
  assert.equal(r.surfaces[1].points.get(1).elevation, 3);
});

// ---------------------------------------------------------------- checkLandXml finds broken files

const good = toLandXml(null, { ...OPTS, objects: [obj({ id: 'S1', kind: 'surface', name: 'Ground', points: [
  { x: X, y: Y, z: 1 }, { x: X + 10, y: Y, z: 2 }, { x: X + 10, y: Y + 10, z: 3 }, { x: X, y: Y + 10, z: 4 }, { x: X + 4, y: Y + 6, z: 5 },
] })] });
const broken = (a, b) => { assert.ok(good.includes(a), `the file holds ${a}`); return checkLandXml(good.replace(a, b)).problems.join(' '); };

test('checkLandXml: the good file is clean and counted', () => {
  const c = checkLandXml(good);
  assert.deepEqual(c.problems, []);
  assert.deepEqual(c.counts, { surfaces: 1, points: 5, faces: 4, cogo: 0, alignments: 0 });
});

test('checkLandXml finds a file that is not well formed', () => {
  assert.match(broken('</Pnts>', ''), /not well formed XML: the element Pnts is closed as Definition/);
  assert.match(broken('</LandXML>', ''), /not well formed XML: the element LandXML is not closed/);
  assert.match(broken('</LandXML>', '</LandXML><LandXML/>'), /more than one root/);
  assert.match(broken('Ground', 'Ground &copy;'), /ampersand/);
  assert.match(broken('surfType="TIN"', 'surfType=TIN'), /not in quotes/);
  assert.match(broken('name="Ground"', 'name="Gr<ound"'), /holds a < sign/);
  assert.match(broken('name="Ground"', 'name="Ground" name="Other"'), /given twice/);
  assert.match(checkLandXml('').problems.join(' '), /no root element/);
  assert.match(checkLandXml('just words').problems.join(' '), /text outside the root/);
});

test('checkLandXml finds the wrong namespace or version, a missing face point, numbers that are not, and swapped columns', () => {
  assert.match(broken(LANDXML_NS + '"', 'http://www.landxml.org/schema/LandXML-1.1"'), /not in the LandXML 1\.2 namespace/);
  assert.match(broken('version="1.2"', 'version="1.1"'), /version 1\.2/);
  assert.match(broken('<F>', '<F>9 '), /not three point ids/);
  assert.match(broken(/<F>(\d+) /.exec(good)[0], '<F>99 '), /face whose points are not all in its list/);
  assert.match(broken('<P id="1">', '<P id="1">NaN '), /not three finite numbers/);
  assert.match(broken('elevMax="5"', 'elevMax="NaN"'), /elevMax of Ground is not a finite number/);
  // Northing and easting swapped in every point mirrors the plan, so every face turns clockwise.
  const swapped = good.replace(/<P id="(\d+)">(\S+) (\S+) (\S+)<\/P>/g, '<P id="$1">$3 $2 $4</P>');
  assert.match(checkLandXml(swapped).problems.join(' '), /flat or turns clockwise/);
});

test('checkLandXml finds repeated ids, a point no face uses, no surface, and two surfaces with one name', () => {
  assert.match(broken('<P id="2">', '<P id="1">'), /Two points of Ground have the id 1/);
  assert.match(broken('</Pnts>', `<P id="9">${Y} ${X} 7</P></Pnts>`), /lists 1 points that no face uses/);
  assert.match(checkLandXml(good.replace(/<Surfaces>[\s\S]*<\/Surfaces>/, '')).problems.join(' '), /The file has no surface, point or alignment\./);
  const twice = good.replace('</Surfaces>', `${/<Surface [\s\S]*<\/Surface>/.exec(good)[0]}</Surfaces>`);
  assert.match(checkLandXml(twice).problems.join(' '), /Two surfaces are called Ground/);
  assert.deepEqual(checkLandXml(good.replace('<F>', '<F i="0">')).problems, [], 'the schema\'s attributes on F are allowed');
  const firstFace = /<F>([^<]+)<\/F>/.exec(good)[0];
  assert.match(broken('</Faces>', `${firstFace}</Faces>`), /two faces that overlap/);
});

// ---------------------------------------------------------------- the review of 2 Dec 2026

/** The sign of (b - a) x (c - a) for decimal text, worked out here apart from export/mesh.js: each number as a whole
 * count of 10^-12 ft in a BigInt (the numbers First Pass writes have at most a few decimals and no exponent). */
function refTurn(ax, ay, bx, by, cx, cy) {
  const big = (t) => {
    const m = /^(-?)(\d+)(?:\.(\d{0,12}))?$/.exec(String(t));
    assert.ok(m, `a plain decimal: ${t}`);
    return BigInt(`${m[1]}${m[2]}${(m[3] || '').padEnd(12, '0')}`);
  };
  const [x0, y0, x1, y1, x2, y2] = [ax, ay, bx, by, cx, cy].map(big);
  const d = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  return d > 0n ? 1 : d < 0n ? -1 : 0;
}

/** The faces of a LandXML text's first surface with their points' text: [[[n, e], [n, e], [n, e]]]. */
function facesOf(text) {
  const pts = new Map([...text.matchAll(/<P id="(\d+)">(\S+) (\S+) \S+<\/P>/g)].map((m) => [m[1], [m[2], m[3]]]));
  return [...text.matchAll(/<F>(\d+) (\d+) (\d+)<\/F>/g)].map((m) => [m[1], m[2], m[3]].map((id) => pts.get(id)));
}
const faceTurn = (f, fn = turn) => fn(f[0][1], f[0][0], f[1][1], f[1][0], f[2][1], f[2][0]);

const CORRIDOR = [{ x: 6230834.452, y: 1963464.388, z: 100 }, { x: 6243632.111, y: 1963464.39, z: 100 }, { x: 6250030.941, y: 1963464.391, z: 100 }, { x: 6240432.696, y: 1966464.388, z: 100 }];

test('a long thin face on a corridor-wide surface is judged exactly: the file is passed, and a face really turned is refused', () => {
  // The review's case: three points nearly on one line 19,000 ft long, the middle one a hair above it. The face under
  // it has a doubled area of 1e-6 sq ft, far less than the rounding of a cross product of state plane numbers.
  const S = obj({ id: 'S1', kind: 'surface', name: 'Corridor ground', points: CORRIDOR });
  const text = toLandXml(null, { ...OPTS, objects: [S] });
  assert.deepEqual(checkLandXml(text).problems, []);
  const faces = facesOf(text);
  assert.equal(faces.length, 3);
  for (const f of faces) assert.equal(faceTurn(f, refTurn), 1, 'every face turns counterclockwise, worked out exactly');
  // The thin face (doubled area under 0.01 sq ft), turned the other way, is refused.
  const lines = [...text.matchAll(/<F>(\d+) (\d+) (\d+)<\/F>/g)];
  const k = faces.findIndex((f) => {
    const [a, b, c] = f.map(([n, e]) => [Number(e), Number(n)]);
    return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 0.01;
  });
  assert.ok(k >= 0, 'one face is the thin one');
  const turned = text.replace(lines[k][0], `<F>${lines[k][2]} ${lines[k][1]} ${lines[k][3]}</F>`);
  assert.match(checkLandXml(turned).problems.join(' '), /flat or turns clockwise/);
  const P2 = /<P id="2">(\S+) (\S+) (\S+)<\/P>/.exec(text);
  const onLine = text.replace(P2[0], `<P id="2">1963464.389 ${(6230834.452 + 6250030.941) / 2} 100</P>`);
  assert.match(checkLandXml(onLine).problems.join(' '), /flat or turns clockwise/, 'a point moved onto the line makes a flat face');
});

test('long thin faces at 3,000 to 30,000 ft: the check agrees with exact arithmetic on every one, and passes every file', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // The inverse of m modulo n (they share no factor), by Euclid's steps.
  const inverse = (m, n) => { let [a, b, x, y] = [m % n, n, 1n, 0n]; while (b) { const q = a / b; [a, b, x, y] = [b, a - q * b, y, x - q * y]; } return ((x % n) + n) % n; };
  let thin = 0, done = 0;
  for (let k = 0; done < 300 && k < 2000; k++) {
    // A and C 3,000 to 30,000 ft apart in whole thousandths; B on the grid a thousandth of a sq ft (doubled) to one side
    // of the line between them, which is as close as two points on the 0.001 ft grid can come; D 3,000 ft to one side.
    const n = BigInt(3000000 + Math.floor(rnd() * 27000000)), m = BigInt(Math.floor(rnd() * 9000000));
    let g = n, h = m; while (h) [g, h] = [h, g % h];
    if (g !== 1n) continue;
    const sign = rnd() < 0.5 ? 1n : -1n;
    const bx = ((-sign * inverse(m, n)) % n + n) % n;
    const by = (sign + m * bx) / n;
    if (bx <= 0n || n * by - m * bx !== sign) continue;
    const x0 = 6000000000 + Math.floor(rnd() * 1e9), y0 = 1900000000 + Math.floor(rnd() * 1e8);
    const at = (dx, dy, z) => ({ x: (x0 + Number(dx)) / 1000, y: (y0 + Number(dy)) / 1000, z });
    const side = rnd() < 0.5 ? 1 : -1, len = Math.hypot(Number(n), Number(m));
    const D = at(Math.round(Number(n) / 2 - side * 3000000 * Number(m) / len), Math.round(Number(m) / 2 + side * 3000000 * Number(n) / len), 103);
    const v = validateObject({ id: 'S1', kind: 'surface', name: 'Corridor', points: [at(0, 0, 100), at(bx, by, 101), at(n, m, 102), D] });
    if (!v.ok) continue;
    done++;
    const text = toLandXml(null, { ...OPTS, objects: [v.value] });
    assert.deepEqual(checkLandXml(text).problems, [], `surface ${k}: ${JSON.stringify(v.value.points)}`);
    for (const f of facesOf(text)) {
      assert.equal(faceTurn(f), faceTurn(f, refTurn), 'the quick and exact test agrees with the reference');
      assert.equal(faceTurn(f, refTurn), 1);
      const [a, b, c] = f.map(([nn, e]) => [Number(e), Number(nn)]);
      if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 0.001) thin++;
    }
  }
  assert.equal(done, 300);
  assert.ok(thin > 100, `${thin} thin faces were judged`);
});

test('turn: exact on decimal text and numbers, near a line and on it, and never fooled by large coordinates', () => {
  assert.equal(turn(0, 0, 1, 0, 0, 1), 1);
  assert.equal(turn(0, 0, 0, 1, 1, 0), -1);
  assert.equal(turn(0, 0, 1, 1, 2, 2), 0);
  // The review's points 1, 3, 2: point 2 is a hair north of the line from 1 to 3, though a cross product in floating point
  // of these numbers cannot tell.
  assert.equal(turn('6230834.452', '1963464.388', '6250030.941', '1963464.391', '6243632.111', '1963464.39'), 1);
  assert.equal(turn('6230834.452', '1963464.388', '6243632.111', '1963464.39', '6250030.941', '1963464.391'), -1);
  assert.equal(turn('6000000.001', '2000000', '6000000.002', '2000000', '6000000.003', '2000000'), 0, 'on one line, exactly');
  assert.equal(turn('6.230834452e6', '1963464.388', '6250030.941', '1963464.391', '6243632.111', '1963464.39'), 1, 'an exponent reads the same');
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 2000; k++) {
    const x0 = 6000000 + Math.floor(rnd() * 1e9) / 1000, y0 = 2000000 + Math.floor(rnd() * 1e8) / 1000;
    const dx = Math.floor(rnd() * 3e7) / 1000, dy = Math.floor(rnd() * 2e6) / 1000, t = Math.floor(rnd() * 1000) / 1000;
    const r3 = (v) => (Math.round(v * 1000) / 1000).toString();
    const p = [r3(x0), r3(y0), r3(x0 + dx), r3(y0 + dy), r3(x0 + t * dx), r3(y0 + t * dy + (Math.floor(rnd() * 3) - 1) / 1000)];
    assert.equal(turn(...p), refTurn(...p), p.join(' '));
    assert.equal(turn(...p.map(Number)), refTurn(...p), 'numbers count as the text they are written as');
  }
});

test('a name holding U+FFFE or U+FFFF: left out of the surface name, a question mark elsewhere, and the file reads', () => {
  const objects = [tri('S1', 'Ground \uffff'), tri('S2', 'Fill \ufffe pad', 3)];
  const text = toLandXml(null, { ...OPTS, name: 'Job \uffff', objects });
  assert.deepEqual(checkLandXml(text).problems, []);
  assert.ok(!/&#x(FFFE|FFFF);/i.test(text), 'no reference to a character XML forbids');
  const r = readLandXml(text);
  assert.deepEqual(r.surfaces.map((s) => [s.name, s.desc]), [['Ground', 'S1: Ground ?'], ['Fill pad', 'S2: Fill ? pad']]);
  assert.equal(r.project.name, 'Job ?');
  assert.equal(xmlText('a\uffffb\ufffec\ufffd'), 'a?b?c&#xFFFD;', 'U+FFFD is a character XML allows');
});

test('checkLandXml refuses a reference to a character XML does not allow, in a name or in text, and never throws', () => {
  for (const ref of ['&#xFFFF;', '&#xfffe;', '&#65535;', '&#xD800;', '&#x1;', '&#0;', '&#x110000;', '&#99999999999;']) {
    assert.match(broken('name="Ground"', `name="Ground ${ref}"`), /refers to a character XML does not allow/, ref);
    assert.match(broken('<P id="1">', `<P id="1">${ref}`), /refers to a character XML does not allow/, ref);
  }
  for (const ref of ['&#x9;', '&#xA;', '&#xD;', '&#x20;', '&#xFFFD;', '&#x10000;', '&#x10FFFF;', '&#xE9;']) {
    assert.doesNotMatch(broken('name="Ground"', `name="Ground ${ref}"`), /refers to a character/, ref);
  }
  // Inside CDATA a reference is only text: the file is well formed, the point is not three numbers, and nothing throws.
  assert.match(broken('<P id="1">', '<P id="1"><![CDATA[&#x110000;]]>'), /not three finite numbers/);
});

test('checkLandXml takes decimal numbers only, as the schema does: no hex, no infinity', () => {
  const P1 = /<P id="1">(\S+) (\S+) (\S+)<\/P>/.exec(good);
  for (const bad of ['0x10', 'Infinity', '1e999', '+-1', '.', '1.2.3']) {
    assert.match(broken(P1[0], `<P id="1">${P1[1]} ${P1[2]} ${bad}</P>`), /Point 1 of Ground is not three finite numbers/, bad);
  }
  for (const ok of ['1', '-1.5', '+2.', '.5', '1E2', '1.5e-3']) {
    assert.deepEqual(checkLandXml(good.replace(P1[0], `<P id="1">${P1[1]} ${P1[2]} ${ok}</P>`)).problems, [], ok);
  }
});

/** A 16 point surface 36,000 ft east to west, its points 0.003 ft east and 0.007 ft north of round numbers. */
function wideSurface() {
  const pts = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) pts.push({ x: 6000000 + i * 12000 + 0.003, y: 2000000 + j * 100 + 0.007, z: 100 + i + j * 0.001 });
  return obj({ id: 'S1', kind: 'surface', name: 'Wide', points: pts });
}

test('a surface more than 6.35 miles across is written at her own points, to the 0.001 ft', () => {
  const S = wideSurface();
  const grid = shapeOf(S).mesh.pts;
  assert.ok(grid.some((q, i) => q.x !== S.points[i].x || q.y !== S.points[i].y), 'the triangulation works on a coarser grid here');
  const notes = [];
  const text = toLandXml(null, { ...OPTS, objects: [S], notes });
  assert.deepEqual(checkLandXml(text).problems, []);
  assert.deepEqual(notes, []);
  const s = readLandXml(text).surfaces[0];
  assert.equal(s.points.size, 16);
  [...s.points.values()].forEach((p, i) => assert.deepEqual([p.easting, p.northing, p.elevation], [S.points[i].x, S.points[i].y, S.points[i].z], `point ${i + 1}`));
  assert.ok(text.includes('<P id="1">2000000.007 6000000.003 100</P>'));
});

test('when her own points would turn a thin face the wrong way, the grid\'s points are written and she is told by how much', () => {
  // 40,000 ft across (a 0.01 ft grid); on the grid the middle point is above the line from end to end, at her points below.
  const X0 = 6000000, Y0 = 2000000;
  const S = obj({ id: 'S1', kind: 'surface', name: 'Long', points: [{ x: X0, y: Y0 + 0.024, z: 100 }, { x: X0 + 20000, y: Y0 + 0.015, z: 101 }, { x: X0 + 40000, y: Y0 + 0.014, z: 102 }, { x: X0 + 20000, y: Y0 + 3000, z: 103 }] });
  const notes = [];
  const text = toLandXml(null, { ...OPTS, objects: [S], notes });
  assert.deepEqual(checkLandXml(text).problems, []);
  const said = 'Long is written with its points to the nearest 0.01 ft, the grid its triangles were worked out on, so every triangle stays valid. The largest move is 0.005 ft.';
  assert.deepEqual(notes, [said]);
  assert.equal(readLandXml(text).surfaces[0].desc, `S1: Long. ${said}`);
  assert.ok(text.includes('<P id="2">2000000.02 6020000 101</P>'), 'the grid\'s point');
});

// ---------------------------------------------------------------- outside checks

const PY = process.env.FP_EZDXF_PYTHON;
const XSD = process.env.FP_LANDXML_XSD;

test('outside check: Python\'s own XML parser reads the files, with the same counts', { skip: PY ? false : 'set FP_EZDXF_PYTHON to a Python to run it' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-xml-'));
  const odd = path.join(dir, 'odd.xml');
  fs.writeFileSync(odd, toLandXml(null, { ...OPTS, name: 'Calle Señora & 5th <draft> \uffff', objects: [tri('S1', 'Ground: north <v2> & "old" \ufffe'), tri('S2', 'ground: NORTH', 4)] }));
  const script = [
    'import sys, json, xml.etree.ElementTree as ET',
    'ns = {"l": "http://www.landxml.org/schema/LandXML-1.2"}',
    'out = []',
    'for f in sys.argv[1:]:',
    '  r = ET.parse(f).getroot()',
    '  out.append([r.tag, r.get("version"), [[s.get("name"), len(s.findall("l:Definition/l:Pnts/l:P", ns)), len(s.findall("l:Definition/l:Faces/l:F", ns))] for s in r.findall("l:Surfaces/l:Surface", ns)]])',
    'print(json.dumps(out))',
  ].join('\n');
  const got = JSON.parse(execFileSync(PY, ['-I', '-c', script, GOLDEN, odd], { encoding: 'utf8' }));
  fs.rmSync(dir, { recursive: true, force: true });
  const tag = `{${LANDXML_NS}}LandXML`;
  const golden = checkLandXml(fs.readFileSync(GOLDEN, 'utf8'));
  assert.deepEqual(got[0], [tag, '1.2', golden.surfaces.map((s) => [s.name, s.points, s.faces])]);
  assert.deepEqual(got[1], [tag, '1.2', [['Ground north v2 & old', 3, 1], ['ground NORTH', 3, 1]]]);
});

test('outside check: the files are valid against the LandXML 1.2 schema', { skip: PY && XSD ? false : 'set FP_EZDXF_PYTHON to a Python with lxml and FP_LANDXML_XSD to LandXML-1.2.xsd to run it' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-xsd-'));
  const odd = path.join(dir, 'odd.xml');
  fs.writeFileSync(odd, toLandXml(null, { ...OPTS, epsg: 2229, units: 'international', objects: [tri('S1', 'Ground: north \uffff'), tri('S2', 'ground north', 4), obj({ id: 'S3', kind: 'surface', name: 'Corridor', points: CORRIDOR })] }));
  const script = [
    'import sys',
    'from lxml import etree',
    'schema = etree.XMLSchema(etree.parse(sys.argv[1]))',
    'for f in sys.argv[2:]:',
    '  ok = schema.validate(etree.parse(f))',
    '  print("valid" if ok else "invalid: " + "; ".join(str(e) for e in list(schema.error_log)[:3]))',
  ].join('\n');
  const out = execFileSync(PY, ['-I', '-c', script, XSD, GOLDEN, odd], { encoding: 'utf8' }).trim().split('\n');
  fs.rmSync(dir, { recursive: true, force: true });
  assert.deepEqual(out, ['valid', 'valid']);
});
