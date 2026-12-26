// LandXML export: what the drawing holds in 3D as a LandXML 1.2 file, which her CAD program imports as its own objects:
// surfaces as TIN surfaces, points as COGO points, and road center lines as alignments with their profiles.
// Pure: no DOM, no Node APIs, no clock unless no date is given; the page builds the file in her browser.
//
//   toLandXml(result, { name, epsg, option, date?, time?, units?, objects, notes? }) -> string
//   checkLandXml(text)   see landxml-check.js; run on every file before it is handed over
//
// What is written, in the standard namespace http://www.landxml.org/schema/LandXML-1.2 with version="1.2" and the date and
// time the schema asks for:
//   <Units><Imperial ...> square feet, US survey feet (linearUnit "foot" when units is 'international', as the DXF's
//     units setting, for a drawing set to feet; the numbers are the same), cubic yards, decimal degrees.
//   <CoordinateSystem> naming the California state plane zone and its EPSG code.
//   <Project> and <Application>.
//   <CgPoints>: each point as <CgPoint name="12" code="EP">northing easting elevation</CgPoint>, its number and its raw
//     description; one with no elevation has the first two numbers only.
//   <Surfaces>: each object whose shape has triangles (every surface), then the option's finished surface
//     (result.grading, roundabout/graded.js: roadway, curbs, islands and side slopes, called "<option> Finished Ground"), as
//     <Surface name> with <Definition surfType="TIN">: <Pnts> the points the triangles use, as <P id>northing easting
//     elevation</P> with ids from 1, and <Faces> one <F>a b c</F> per triangle, counterclockwise seen from above. Points the
//     triangulation left out (on top of another point) are not listed. Contour lines are not written: the CAD program makes
//     its own.
//   <Alignments>: her alignments, their curves as <Curve> and their stations from the one she starts at, then the center
//     line of each leg from the edge of the circle outward, called "<option> North leg"; each with its finished profile when
//     it has one (<ProfAlign>: PVIs, a vertical curve as a <ParaCurve>) and the ground under it (<ProfSurf>).
// With no ground drawn the finished surface lies at the elevation she gave the roundabout, or 0; opts.notes says so.
// Her points are written as she stored them (export/mesh.js exportMesh), not the triangulation's grid copy, unless that
// would turn a triangle the wrong way (a long thin one on a surface more than about 6 miles across): then the grid's are
// written and the surface's desc, and opts.notes, say by how much they moved.
// Names are made safe for a CAD object name (no < > / \ " : ; ? * | , = or backquote) and unique among their kind (the
// schema asks for that); every name is XML escaped, and any letter outside plain ASCII is written as a character
// reference, so the file is ASCII whatever her names hold (a character XML cannot hold at all becomes a question mark).
// Numbers are the shortest text that reads back as the same number. Nothing to write is refused in a plain sentence.
// opts.notes, when it is a list, gets a plain sentence for anything in the file she should know (the page echoes them).

import { kindOf, shapeOf } from '../objects.js';
import { surfaceMeasures } from '../tin.js';
import { layoutOf, stationText } from '../alignment.js';
import { profileOf, within, groundAlong } from '../profile.js';
import { groundOf, groundAt } from '../ground.js';
import { exportMesh, turn, shiftNote } from './mesh.js';
import { checkLandXml, LANDXML_NS } from './landxml-check.js';

export { checkLandXml, LANDXML_NS };
const XSI = 'http://www.w3.org/2001/XMLSchema-instance';
const SCHEMA = `${LANDXML_NS} http://www.landxml.org/schema/LandXML-1.2/LandXML-1.2.xsd`;
const ZONES = { 2225: 'I', 2226: 'II', 2227: 'III', 2228: 'IV', 2229: 'V', 2230: 'VI' };
const ZONE_NUMBER = { 2225: 1, 2226: 2, 2227: 3, 2228: 4, 2229: 5, 2230: 6 };
/** The linear unit each units setting writes: the same as the DXF's $INSUNITS choice. */
export const LANDXML_UNITS = { survey: 'USSurveyFoot', international: 'foot' };
const BAD_NAME = /[<>/\\":;?*|,=`]/g;
// A surrogate pair (one letter outside the basic plane, kept) or a lone half of one (which XML cannot hold).
const SURROGATES = /[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g;

const refuse = (message) => Object.assign(new Error(message), { refused: true });

/** Why there is nothing to write, in a plain sentence, or null: every option that builds has its finished surface. */
export function landXmlRefusal(result, objects = []) {
  if ((result && result.ok) || (objects || []).some((o) => o && (o.kind === 'surface' || o.kind === 'point' || o.kind === 'alignment'))) return null;
  if (!result) return 'There is no surface, point or center line to put in a LandXML file. Save a DXF drawing instead.';
  return `This option cannot be built, so there is no surface to put in a LandXML file. ${whyNot(result)}`;
}
const whyNot = (result) => (result.problems && result.problems[0]) || 'Its shape does not work.';

/** A number as LandXML text: the shortest form that reads back to the same double, never with an exponent. */
export function xmlNum(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`The file has a number that is not finite (${v}).`);
  if (v === 0) return '0';
  let s = String(v);
  if (/e/i.test(s)) s = v.toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
  return s;
}

/** Text for an attribute: control characters as spaces, the five XML specials escaped, and anything outside plain ASCII
 * as a character reference. A character XML cannot hold even as a reference (a lone half of a surrogate pair, U+FFFE,
 * U+FFFF) becomes a question mark. */
export function xmlText(s) {
  return String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
    .replace(SURROGATES, (m) => (m.length === 2 ? m : '?'))
    .replace(/[\ufffe\uffff]/g, '?')
    .replace(/[^ -~]/gu, (c) => `&#x${c.codePointAt(0).toString(16).toUpperCase()};`);
}

/** The date and time of the file's header: "YYYY-MM-DD" and "HH:MM:SS", from the options (a Date gives its UTC day and
 * time), or now (UTC) when none is given. A day given as text with no time is taken at midnight. */
function stamp(date, time) {
  const pad = (n) => String(n).padStart(2, '0');
  let day = null, at = null;
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) { day = date; at = '00:00:00'; }
  else {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    at = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }
  if (typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time)) at = time;
  return { day, at };
}

/** The coordinate system element's attributes for a zone. */
function coordinateSystem(epsg) {
  const z = ZONES[epsg];
  if (!z) return { name: `EPSG ${epsg}`, epsgCode: String(epsg), desc: `The coordinate system EPSG ${epsg}, in feet` };
  return {
    name: `NAD83 / California zone ${ZONE_NUMBER[epsg]} (ftUS)`,
    epsgCode: String(epsg),
    horizontalDatum: 'NAD83',
    horizontalCoordinateSystemName: `CA83-${z}F`,
    desc: `California state plane, CCS83 zone ${ZONE_NUMBER[epsg]} (EPSG ${epsg}), US survey feet`,
  };
}

const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => ` ${k}="${xmlText(v)}"`).join('');

/** An object's name made safe for a CAD object name and unique among those taken (case does not count). what: 'Surface'. */
function safeName(obj, taken, what = 'Surface') {
  // A character XML cannot hold (U+FFFE, U+FFFF, half a surrogate pair) goes too: xmlText would make it a question mark.
  let base = String(typeof obj.name === 'string' ? obj.name : '').replace(/[\u0000-\u001f\u007f\ufffe\uffff]/g, ' ')
    .replace(SURROGATES, (m) => (m.length === 2 ? m : ' ')).replace(BAD_NAME, ' ').replace(/\s+/g, ' ').trim();
  if (!base) base = `${what} ${obj.id || taken.size + 1}`;
  let name = base;
  for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${base} (${obj.id && k === 2 ? obj.id : k})`;
  taken.add(name.toLowerCase());
  return name;
}

/** The points a mesh's triangles use, numbered from 1 in their order, and its triangles by those numbers. */
function numbered(mesh) {
  const id = new Map(), pts = [], used = new Uint8Array(mesh.pts.length), faces = [];
  for (const i of mesh.tris) used[i] = 1;
  for (let i = 0; i < mesh.pts.length; i++) if (used[i]) { id.set(i, pts.length + 1); pts.push(mesh.pts[i]); }
  for (let t = 0; t + 2 < mesh.tris.length; t += 3) faces.push([id.get(mesh.tris[t]), id.get(mesh.tris[t + 1]), id.get(mesh.tris[t + 2])]);
  return { pts, faces };
}

/**
 * The surfaces of a list of objects: [{ id, name, desc, pts: [{ x, y, z }], faces: [[a, b, c]] (ids from 1), mesh }],
 * mesh being the triangles with the points written. Every object whose shape has triangles counts. Throws a refusal for
 * an object of a kind First Pass does not know. notes, when a list, gets a sentence for a surface whose points moved.
 */
export function surfacesOf(objects, notes = null, taken = new Set()) {
  const out = [];
  for (const obj of Array.isArray(objects) ? objects : []) {
    if (!kindOf(obj)) throw refuse(`${obj && obj.name ? obj.name : 'An object'} is of a kind First Pass does not know, so the file cannot be written. Use Report a problem so it can be fixed.`);
    const shape = shapeOf(obj);
    const mesh = shape.mesh;
    if (!mesh || !Array.isArray(mesh.tris) || mesh.tris.length < 3) {
      if (obj.kind === 'surface') throw refuse(`${obj.name || obj.id} has no triangles, so it cannot be written as a surface. Give it at least 3 points that are not on one line.`);
      continue;
    }
    // Her points as she stored them (export/mesh.js), in the object's own order.
    const em = exportMesh(obj, mesh);
    const name = safeName(obj, taken);
    const moved = em.shift ? shiftNote(name, em) : null;
    if (moved && Array.isArray(notes)) notes.push(moved);
    const desc = `${obj.id}${obj.name ? `: ${obj.name}` : ''}${moved ? `. ${moved}` : ''}`;
    out.push({ id: obj.id, name, desc, ...numbered(em), mesh: { pts: em.pts, tris: em.tris, unused: mesh.unused } });
  }
  return out;
}

/** The option's finished surface as surfacesOf gives a surface. A triangle the rounding left flat is left out. */
function finishedSurface(D, option, taken) {
  const { pts } = D.mesh, tris = [];
  for (let t = 0; t + 2 < D.mesh.tris.length; t += 3) {
    const [i, j, k] = D.mesh.tris.slice(t, t + 3), [a, b, c] = [pts[i], pts[j], pts[k]];
    if (turn(a.x, a.y, b.x, b.y, c.x, c.y) === 1) tris.push(i, j, k);
  }
  const name = safeName({ name: `${option} Finished Ground` }, taken);
  return { id: null, name, desc: `The finished surface of ${option}: roadway, curbs, islands and side slopes`, ...numbered({ pts, tris }), mesh: { pts, tris } };
}

/** The project's points, each with its number, its description and its place. */
const cogoOf = (objects) => (objects || []).flatMap((o) => (o.kind === 'point' ? shapeOf(o).points : [])).map((p) => ({ name: p.number, code: p.description || null, x: p.x, y: p.y, z: p.z }));

/** The center line of each leg, from the edge of the circle outward, with its finished profile and the ground under it. */
function legLines(D, option, taken) {
  return D.legs.map((L) => {
    const name = safeName({ name: `${option} ${L.name}` }, taken, 'Alignment'), ground = [], names = new Set();
    let run = null;
    L.profile.ground.forEach((z, i) => { if (z === null || L.profile.d[i] > L.length) { run = null; return; } if (!run) ground.push(run = []); run.push([L.profile.d[i], z]); });
    return {
      name, desc: `Center line of the ${L.name}, from the edge of the circle outward`, start: 0, length: L.length, elements: [{ type: 'line', a: L.start, b: L.tie, length: L.length }],
      profiles: [{ name: safeName({ name: `${name} Finished Grade` }, names, 'Profile'), pvis: [{ s: 0, z: L.start.z }, ...L.pvis.filter((v) => v.d > 0.01 && v.d < L.length - 0.01).map((v) => ({ s: v.d, z: v.z, length: v.length })), { s: L.length, z: L.tie.z }] }],
      ground: D.ground && ground.some((r) => r.length > 1) ? [{ name: safeName({ name: `${name} ${D.ground.name}` }, names, 'Profile'), runs: ground.filter((r) => r.length > 1) }] : [],
    };
  });
}

/** Her alignments, each with its curves, its finished profile as far as the road goes, and the ground under it every 10 ft. */
function roadLines(objects, taken, say) {
  const roads = (objects || []).filter((o) => o.kind === 'alignment'), ground = roads.length ? groundOf(objects) : null, at = ground ? groundAt(ground) : null;
  return roads.map((o) => {
    const L = layoutOf(o), all = profileOf(o.profile), P = within(all, L.start, L.end), name = safeName(o, taken, 'Alignment'), names = new Set(), runs = [];
    if (P !== all) say(P ? `The profile of ${name} runs past the end of its road, from ${stationText(L.start)} to ${stationText(L.end)}: the file holds the part on the road.` : `The profile of ${name} is not on its road, which runs from ${stationText(L.start)} to ${stationText(L.end)}, so it is not in the file.`);
    let run = null;
    for (const q of groundAlong(L, at)) { if (q.z === null) { run = null; continue; } if (!run) runs.push(run = []); run.push([q.s, q.z]); }
    return {
      name, desc: `${o.id}: ${o.name}${o.speed ? `, ${o.speed} mph` : ''}`, start: L.start, length: L.length,
      elements: L.elements.map((e) => ({ type: e.type, a: r6(e.a), b: r6(e.b), length: e.length, ...(e.type === 'arc' ? { c: r6(e.c), r: e.r, ccw: e.sweep > 0 } : {}) })),
      profiles: P ? [{ name: safeName({ name: `${name} Finished Grade` }, names, 'Profile'), pvis: P.pvis.map((p) => ({ s: p.s, z: p.z, length: p.length })) }] : [],
      ground: runs.some((r) => r.length > 1) ? [{ name: safeName({ name: `${name} ${ground.name || 'Existing Ground'}` }, names, 'Profile'), runs: runs.filter((r) => r.length > 1) }] : [],
    };
  });
}
const r6 = (p) => ({ x: Math.round(p.x * 1e6) / 1e6, y: Math.round(p.y * 1e6) / 1e6 });

const r4 = (v) => Math.round(v * 1e4) / 1e4;
const place = (p) => `${xmlNum(p.y)} ${xmlNum(p.x)}`;

function writeAlignment(out, A) {
  out.push(`    <Alignment${attrs({ name: A.name, length: xmlNum(r4(A.length)), staStart: xmlNum(A.start), desc: A.desc })}>`, '      <CoordGeom>');
  let s = A.start;
  for (const e of A.elements) {
    const at = { staStart: xmlNum(r4(s)), length: xmlNum(r4(e.length)) };
    if (e.type === 'arc') out.push(`        <Curve${attrs({ rot: e.ccw ? 'ccw' : 'cw', crvType: 'arc', radius: xmlNum(e.r), ...at })}>`, `          <Start>${place(e.a)}</Start>`, `          <Center>${place(e.c)}</Center>`, `          <End>${place(e.b)}</End>`, '        </Curve>');
    else out.push(`        <Line${attrs(at)}>`, `          <Start>${place(e.a)}</Start>`, `          <End>${place(e.b)}</End>`, '        </Line>');
    s += e.length;
  }
  out.push('      </CoordGeom>');
  if (A.profiles.length || A.ground.length) {
    out.push(`      <Profile${attrs({ name: A.name })}>`);
    for (const g of A.ground) {
      out.push(`        <ProfSurf${attrs({ name: g.name })}>`);
      for (const run of g.runs) out.push(`          <PntList2D>${run.map(([d, z]) => `${xmlNum(r4(d))} ${xmlNum(r4(z))}`).join(' ')}</PntList2D>`);
      out.push('        </ProfSurf>');
    }
    for (const p of A.profiles) {
      out.push(`        <ProfAlign${attrs({ name: p.name })}>`);
      for (const v of p.pvis) out.push(v.length > 0 ? `          <ParaCurve${attrs({ length: xmlNum(r4(v.length)) })}>${xmlNum(r4(v.s))} ${xmlNum(r4(v.z))}</ParaCurve>` : `          <PVI>${xmlNum(r4(v.s))} ${xmlNum(r4(v.z))}</PVI>`);
      out.push('        </ProfAlign>');
    }
    out.push('      </Profile>');
  }
  out.push('    </Alignment>');
}

/** The option's finished surface and the project's surfaces, points and center lines as LandXML 1.2 text. Throws an Error
 * with refused: true and a plain sentence when there is none of them. result: evaluate() with grading: true. */
export function toLandXml(result, { name = 'First Pass project', epsg = 2226, option = null, date, time, units = 'survey', objects = [], notes = null } = {}) {
  const say = (t) => { if (Array.isArray(notes)) notes.push(t); };
  const opt = (option && (option.name || (option.id && `Option ${option.id}`))) || 'The option', taken = new Set();
  const surfaces = surfacesOf(objects, notes, taken), points = cogoOf(objects), D = (result && result.ok && result.grading) || null;
  const nothing = landXmlRefusal(result, objects);
  if (nothing) throw refuse(nothing);
  if (D) {
    surfaces.push(finishedSurface(D, opt, taken));
    if (!D.placed) say('There is no ground under the roundabout, so its finished surface is at elevation 0. To set it at its real height, draw or import the ground, or give the roundabout an elevation in Properties.');
  }
  const named = new Set(), lines = [...roadLines(objects, named, say), ...(D ? legLines(D, opt, named) : [])];
  if (result && !result.ok) say(`${opt} cannot be built, so its finished surface is not in the file. ${whyNot(result)}`);
  if (result && result.ok && !D) throw new Error('the finished surface was not worked out');
  const { day, at } = stamp(date, time);
  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push(`<LandXML${attrs({ xmlns: LANDXML_NS, 'xmlns:xsi': XSI, 'xsi:schemaLocation': SCHEMA, date: day, time: at, version: '1.2' })}>`);
  out.push('  <Units>');
  out.push(`    <Imperial${attrs({ areaUnit: 'squareFoot', linearUnit: LANDXML_UNITS[units] || LANDXML_UNITS.survey, volumeUnit: 'cubicYard', temperatureUnit: 'fahrenheit', pressureUnit: 'inHG', angularUnit: 'decimal degrees', directionUnit: 'decimal degrees' })}/>`);
  out.push('  </Units>');
  out.push(`  <CoordinateSystem${attrs(coordinateSystem(epsg))}/>`);
  out.push(`  <Project${attrs({ name: String(name || 'First Pass project'), desc: `First Pass sketch, made ${day}. A first look for testing ideas: check it before you build on it.` })}/>`);
  out.push(`  <Application${attrs({ name: 'First Pass', desc: 'Roundabout and ground sketches', manufacturer: 'First Pass' })}/>`);
  if (points.length) {
    out.push(`  <CgPoints${attrs({ name: 'Points' })}>`);
    for (const p of points) out.push(`    <CgPoint${attrs({ name: p.name, oID: p.name, code: p.code, desc: p.code })}>${place(p)}${p.z === null ? '' : ` ${xmlNum(p.z)}`}</CgPoint>`);
    out.push('  </CgPoints>');
  }
  if (lines.length) {
    out.push('  <Alignments>');
    for (const A of lines) writeAlignment(out, A);
    out.push('  </Alignments>');
  }
  if (surfaces.length) out.push('  <Surfaces>');
  for (const s of surfaces) {
    const m = surfaceMeasures(s.mesh);
    const r2 = (v) => Math.round(v * 100) / 100;
    out.push(`    <Surface${attrs({ name: s.name, desc: s.desc })}>`);
    out.push(`      <Definition${attrs({ surfType: 'TIN', area2DSurf: xmlNum(r2(m.planArea)), area3DSurf: xmlNum(r2(m.surfaceArea)), elevMax: xmlNum(m.highest), elevMin: xmlNum(m.lowest) })}>`);
    out.push('        <Pnts>');
    s.pts.forEach((p, i) => out.push(`          <P id="${i + 1}">${xmlNum(p.y)} ${xmlNum(p.x)} ${xmlNum(p.z)}</P>`));
    out.push('        </Pnts>');
    out.push('        <Faces>');
    for (const f of s.faces) out.push(`          <F>${f[0]} ${f[1]} ${f[2]}</F>`);
    out.push('        </Faces>');
    out.push('      </Definition>');
    out.push('    </Surface>');
  }
  if (surfaces.length) out.push('  </Surfaces>');
  out.push('</LandXML>');
  return out.join('\n') + '\n';
}

/** The export part (export/index.js lists it): one file for each option, named <project>-<option>.xml. */
export default {
  id: 'landxml',
  label: 'LandXML file',
  ext: 'xml',
  mime: 'application/xml',
  // The option at EXPORT's file type question: XML in capitals, so "XML" and the whole word "LandXML" both answer.
  keyword: 'landXML',
  how: 'Import it as a LandXML file: its surfaces, points and alignments come in as such.',
  build: toLandXml,
  check: checkLandXml,
  refusal: landXmlRefusal,
};
