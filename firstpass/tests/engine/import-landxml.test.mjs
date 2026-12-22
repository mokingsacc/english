// LandXML files from other programs (public/js/engine/import/landxml-file.js): a file laid out the way the CAD original
// writes one (surfaces with hidden triangles, alignments with curves and spirals, profiles, points, parcels, a coordinate
// system), metric files, files with a prefix on every name, files without triangles, and files that are cut short, are
// something else or hold what First Pass does not read. The page's own export is read back to the same numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readLandXmlFile, vertsOf, alignmentOf, zoneOf, FT_PER_M } from '../../public/js/engine/import/landxml-file.js';
import { layoutOf } from '../../public/js/engine/alignment.js';
import { toLandXml } from '../../public/js/engine/export/landxml.js';

const X0 = 6638000, Y0 = 1987000, near = (a, b, tol, words) => assert.ok(Math.abs(a - b) <= tol, `${words || ''} ${a} is not ${b}`);
const units = (inner) => `<Units>${inner}</Units>`;
const FEET = units('<Imperial areaUnit="squareFoot" linearUnit="USSurveyFoot" volumeUnit="cubicYard" temperatureUnit="fahrenheit" pressureUnit="inchHG" diameterUnit="inch" angularUnit="decimal degrees" directionUnit="decimal degrees"></Imperial>');
const file = (body, { head = FEET, version = '1.2' } = {}) => `<?xml version="1.0"?>
<LandXML xmlns="http://www.landxml.org/schema/LandXML-${version}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="${version}" language="English">
${head}
<CoordinateSystem desc="NAD83 California State Planes, Zone II, US Foot" epsgCode="2226" horizontalCoordinateSystemName="CA83-IIF"></CoordinateSystem>
<Project name="C:\\Jobs\\Main &amp; 3rd.dwg"></Project>
<Application name="A survey program" version="2024" note="a > b"></Application>
<!-- a comment with <P id="9">1 2 3</P> in it -->
${body}
</LandXML>`;
const P = (id, x, y, z) => `<P id="${id}">${(Y0 + y).toFixed(6)} ${(X0 + x).toFixed(6)} ${z.toFixed(6)}</P>`;
const SURFACE = `<Surfaces><Surface name="EG" desc="July survey"><SourceData><Breaklines><Breakline><PntList3D>1 2 3 4 5 6</PntList3D></Breakline></Breaklines></SourceData>
<Definition surfType="TIN" area2DSurf="1" elevMax="12." elevMin="10."><Pnts>${P(1, 0, 0, 10)}${P(2, 100, 0, 11)}${P(3, 100, 100, 12)}${P(4, 0, 100, 10.5)}${P(7, 50, 160, 10.25)}</Pnts>
<Faces><F n="0 2 0">1 2 3</F><F n="1 0 3">1 3 4</F><F i="1">4 3 7</F></Faces></Definition></Surface></Surfaces>`;

test('a surface: its points in easting and northing, its triangles, the hidden ones left out', () => {
  const r = readLandXmlFile(file(SURFACE));
  assert.ok(r.ok, r.error);
  assert.deepEqual([r.version, r.project, r.zone, r.epsg, r.units.name, r.units.scale], ['1.2', 'C:\\Jobs\\Main & 3rd.dwg', 2, 2226, 'USSurveyFoot', 1]);
  assert.equal(r.application, 'A survey program 2024');
  const [s] = r.surfaces;
  assert.deepEqual([s.name, s.desc, s.pts.length / 3, s.tris.length / 3, s.hidden, s.from], ['EG', 'July survey', 5, 2, 1, 'faces']);
  assert.deepEqual([...s.pts.slice(6, 9)], [X0 + 100, Y0 + 100, 12]);
  assert.deepEqual([...s.tris], [0, 1, 2, 0, 2, 3]);
});

test('meters become US survey feet, and a prefix on every name makes no difference', () => {
  const metric = file(SURFACE.replaceAll(/<P id="(\d)">([\d.]+) ([\d.]+) ([\d.]+)<\/P>/g, (m, id, y, x, z) => `<P id="${id}">${[y, x, z].map((v) => Number(v) / FT_PER_M).join(' ')}</P>`), { head: units('<Metric linearUnit="meter" areaUnit="squareMeter" volumeUnit="cubicMeter"/>') });
  const r = readLandXmlFile(metric);
  assert.equal(r.units.metric, true);
  [X0 + 100, Y0 + 100, 12].forEach((v, i) => near(r.surfaces[0].pts[6 + i], v, 1e-6));
  const pre = readLandXmlFile(file(SURFACE).replace(/<(\/?)([A-Z]\w*)/g, '<$1lx:$2').replace('xmlns=', 'xmlns:lx='));
  assert.ok(pre.ok, pre.error);
  assert.equal(pre.surfaces[0].tris.length, 6);
});

test('a surface without triangles gives the data it was made from', () => {
  const r = readLandXmlFile(file(`<Surfaces><Surface name="Shots"><SourceData><DataPoints><PntList3D>${Y0} ${X0} 10 ${Y0} ${X0 + 50} 11 ${Y0 + 50} ${X0} 12</PntList3D></DataPoints>
    <Contours><Contour elev="15"><PntList2D>${Y0 + 90} ${X0} ${Y0 + 90} ${X0 + 60}</PntList2D></Contour></Contours></SourceData></Surface><Surface name="Empty"/></Surfaces>`));
  const [s] = r.surfaces;
  assert.deepEqual([s.from, s.pts.length / 3, s.tris], ['points', 5, null]);
  assert.deepEqual([...s.pts.slice(9, 12)], [X0, Y0 + 90, 15]);
  assert.deepEqual(r.left, { 'empty surfaces': 1 });
});

const pt = (n, x, y) => `<${n}>${Y0 + y} ${X0 + x}</${n}>`;
const LINE_ARC = `<Alignments name=""><Alignment name="Main St" length="${(300 + 200 * Math.PI / 2 + 300).toFixed(6)}" staStart="1000." desc="">
<CoordGeom><Line dir="0" length="300">${pt('Start', 0, 0)}${pt('End', 300, 0)}</Line>
<Curve rot="ccw" crvType="arc" radius="200">${pt('Start', 300, 0)}${pt('Center', 300, 200)}${pt('End', 500, 200)}${pt('PI', 500, 0)}</Curve>
<Line dir="90" length="300">${pt('Start', 500, 200)}${pt('End', 500, 500)}</Line></CoordGeom>
<Profile name="Main St"><ProfSurf desc="" name="EG"><PntList2D>1000 310 1100 311</PntList2D></ProfSurf>
<ProfAlign name="FG"><PVI>1000. 310.</PVI><ParaCurve length="200.">1400. 318.</ParaCurve><PVI>1900. 312.</PVI></ProfAlign></Profile></Alignment></Alignments>`;

test('an alignment comes back as its points of intersection with their radii, its stations and its profile', () => {
  const r = readLandXmlFile(file(LINE_ARC)), al = r.alignments[0], a = alignmentOf(al);
  assert.deepEqual([al.name, al.start, al.elements.map((e) => e.type)], ['Main St', 1000, ['line', 'arc', 'line']]);
  assert.deepEqual(a.points, [{ x: X0, y: Y0, z: null }, { x: X0 + 500, y: Y0, z: null, radius: 200 }, { x: X0 + 500, y: Y0 + 500, z: null }]);
  assert.deepEqual([a.start, a.profileName], [1000, 'FG']);
  assert.deepEqual(a.profile, [{ s: 1000, z: 310 }, { s: 1400, z: 318, length: 200 }, { s: 1900, z: 312 }]);
  near(layoutOf(a).length, al.length, 0.01);
  const v = vertsOf(al.elements);
  assert.equal(v.length, 4);
  near(v[1].bulge, Math.tan(Math.PI / 8), 1e-9);
});

test('a spiral cannot be points of intersection: it comes as a polyline along the curve', () => {
  // 200 ft of spiral into a 500 ft curve: at its end it has turned 200 / (2 x 500) radians.
  const turn = 0.2, N = 20000;
  let x = 0, y = 0;
  for (let i = 0; i < N; i++) { const s = ((i + 0.5) * 200) / N, t = (s * s) / (2 * 500 * 200); x += (200 / N) * Math.cos(t); y += (200 / N) * Math.sin(t); }
  const body = `<Alignments><Alignment name="Ramp" length="300" staStart="0"><CoordGeom><Line>${pt('Start', -100, 0)}${pt('End', 0, 0)}</Line>
    <Spiral length="200" radiusEnd="500" radiusStart="INF" rot="ccw" spiType="clothoid">${pt('Start', 0, 0)}${pt('PI', x - y / Math.tan(turn), 0)}${pt('End', x, y)}</Spiral></CoordGeom></Alignment></Alignments>`;
  const al = readLandXmlFile(file(body)).alignments[0];
  assert.equal(alignmentOf(al), null);
  assert.equal(al.spirals, 1);
  const v = vertsOf(al.elements), mid = v[1 + 12];
  assert.equal(v.length, 26);
  let mx = 0, my = 0;
  for (let i = 0; i < N / 2; i++) { const s = ((i + 0.5) * 200) / N, t = (s * s) / (2 * 500 * 200); mx += (200 / N) * Math.cos(t); my += (200 / N) * Math.sin(t); }
  near(mid.x, X0 + mx, 0.005); near(mid.y, Y0 + my, 0.005);
});

test('points with their numbers and codes, parcels, feature lines, and what is not read is counted', () => {
  const r = readLandXmlFile(file(`<CgPoints><CgPoint name="101" code="EP" oID="7">${Y0 + 5} ${X0 + 6} 311.5</CgPoint><CgPoint name="102" desc="TBM &quot;A&quot;">${Y0 + 7} ${X0 + 8}</CgPoint></CgPoints>
    <Parcels><Parcel name="Lot 4"><CoordGeom><Line><Start pntRef="101"/><End pntRef="102"/></Line></CoordGeom></Parcel></Parcels>
    <PlanFeatures><PlanFeature name="Top of curb"><CoordGeom><IrregularLine>${pt('Start', 0, 0)}${pt('End', 9, 9)}<PntList3D>${Y0} ${X0} 10 ${Y0 + 4} ${X0 + 5} 11 ${Y0 + 9} ${X0 + 9} 12</PntList3D></IrregularLine></CoordGeom></PlanFeature></PlanFeatures>
    <PipeNetworks><PipeNetwork name="Storm"/><PipeNetwork name="Sewer"/></PipeNetworks>`));
  assert.deepEqual(r.points, [{ number: '101', x: X0 + 6, y: Y0 + 5, z: 311.5, description: 'EP' }, { number: '102', x: X0 + 8, y: Y0 + 7, z: null, description: 'TBM "A"' }]);
  assert.deepEqual(r.lines.map((l) => [l.name, l.what, vertsOf(l.elements).length]), [['Lot 4', 'parcel', 2], ['Top of curb', 'feature', 3]]);
  assert.equal(vertsOf(r.lines[1].elements)[1].z, 11);
  assert.deepEqual(r.left, { 'pipe networks': 2 });
});

test('the zone is read from its code or its words', () => {
  for (const [a, z] of [[{ epsgCode: '2226' }, 2], [{ epsgCode: '26945' }, 5], [{ name: 'CA83-VIF' }, 6], [{ name: 'CA83-IVF' }, 4], [{ desc: 'NAD83 California zone 3 (ftUS)' }, 3], [{ desc: 'NAD83 / California State Planes, Zone V' }, 5], [{ name: 'TX83-SCF' }, null], [{}, null]]) assert.equal(zoneOf(a), z, JSON.stringify(a));
});

test('a file cut short, damaged or of another sort is refused in a plain sentence', () => {
  const whole = file(SURFACE);
  assert.match(readLandXmlFile(whole.slice(0, whole.indexOf('</Pnts>') - 20)).error, /stops in the middle/);
  assert.match(readLandXmlFile(whole.replace('</Faces>', '')).error, /damaged/);
  assert.match(readLandXmlFile('<kml><Document/></kml>').error, /not a LandXML file/);
  assert.match(readLandXmlFile('0\nSECTION\n').error, /not a LandXML file/);
  assert.match(readLandXmlFile('').error, /not a LandXML file/);
});

test('an export of First Pass reads back to the same alignment, surface and points', () => {
  const objects = [
    { id: 'AL1', kind: 'alignment', name: 'Main St', points: [{ x: X0, y: Y0, z: null }, { x: X0 + 800, y: Y0 + 60, z: null, radius: 900 }, { x: X0 + 1500, y: Y0 - 200, z: null }], start: 500, speed: 45, labels: true, profile: [{ s: 500, z: 310 }, { s: 1200, z: 320, length: 300 }, { s: 1900, z: 311 }] },
    { id: 'S1', kind: 'surface', name: 'Ground', points: [[0, 0, 1], [900, 0, 2], [900, 700, 3], [0, 700, 4], [400, 300, 9]].map(([x, y, z]) => ({ x: X0 + x, y: Y0 + y, z })), interval: 1 },
    { id: 'P7', kind: 'point', name: 'Point 7', at: { x: X0 + 3, y: Y0 + 4, z: 311 }, description: 'EP' },
  ];
  const r = readLandXmlFile(toLandXml(null, { name: 'Read back', epsg: 2226, date: '2026-12-22', time: '09:30:00', objects }));
  assert.ok(r.ok, r.error);
  const a = alignmentOf(r.alignments.find((x) => x.name === 'Main St'));
  assert.deepEqual(a.points, objects[0].points);
  assert.deepEqual(a.profile, objects[0].profile);
  assert.deepEqual([...r.surfaces.find((s) => s.name === 'Ground').pts], objects[1].points.flatMap((p) => [p.x, p.y, p.z]));
  assert.deepEqual(r.points.map((p) => [p.number, p.description]), [['7', 'EP']]);
});
