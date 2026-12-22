// LandXML export: the project's surfaces as a LandXML 1.2 file, to bring them into her CAD program as TIN surfaces.
// Pure: no DOM, no Node APIs, no clock unless no date is given, so the page builds the file in her browser and the
// Worker builds the same text for GET /api/projects/:id/export/<option>.xml.
//
//   toLandXml(result, { name, epsg, date?, time?, units?, objects }) -> string
//   checkLandXml(text) -> { ok, problems: [plain sentences], counts: { surfaces, points, faces }, surfaces: [...] }
//
// What is written (docs/design.md, Phase 2, Downloads), in the standard namespace http://www.landxml.org/schema/LandXML-1.2
// with version="1.2" and the date and time the schema asks for:
//   <Units><Imperial ...> square feet, US survey feet (linearUnit "foot" when units is 'international', as the DXF's
//     units setting, for a drawing set to feet; the numbers are the same), cubic yards, decimal degrees.
//   <CoordinateSystem> naming the California state plane zone and its EPSG code.
//   <Project> and <Application>.
//   <Surfaces>: each object whose shape has triangles (every surface) as <Surface name> with <Definition surfType="TIN">:
//     <Pnts> the points the triangles use, in the object's order, as <P id>northing easting level</P> (that order) with
//     ids from 1, and <Faces> one <F>a b c</F> per triangle, counterclockwise seen from above. Points the triangulation
//     left out (on top of another point) are not listed. Contour lines are not written: the CAD program makes its own.
// The points are hers as she stored them (export/mesh.js exportMesh), not the triangulation's grid copy, unless that
// would turn a triangle the wrong way (a long thin one on a surface more than about 6 miles across): then the grid's are
// written and the surface's desc, and opts.notes, say by how much they moved.
// Surface names are made safe for a CAD object name (no < > / \ " : ; ? * | , = or backquote) and unique in the file
// (the schema asks for that); every name is XML escaped, and any letter outside plain ASCII is written as a character
// reference, so the file is ASCII whatever her names hold (a character XML cannot hold at all becomes a question mark).
// A project with no surface is refused in a plain sentence rather than written empty. Numbers are the shortest text that
// reads back as the same number. The roundabout, points and lines are not part of this file: they go in the DXF.
// opts.notes, when it is a list, gets a plain sentence for anything in the file she should know (the page echoes them).

import { kindOf, shapeOf } from '../objects.js';
import { surfaceMeasures } from '../tin.js';
import { exportMesh, turn, shiftNote } from './mesh.js';

export const LANDXML_NS = 'http://www.landxml.org/schema/LandXML-1.2';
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

/** A surface's name made safe for a CAD object name and unique in the file (case does not count). */
function surfaceName(obj, taken) {
  // A character XML cannot hold (U+FFFE, U+FFFF, half a surrogate pair) goes too: xmlText would make it a question mark.
  let base = String(typeof obj.name === 'string' ? obj.name : '').replace(/[\u0000-\u001f\u007f\ufffe\uffff]/g, ' ')
    .replace(SURROGATES, (m) => (m.length === 2 ? m : ' ')).replace(BAD_NAME, ' ').replace(/\s+/g, ' ').trim();
  if (!base) base = `Surface ${obj.id || taken.size + 1}`;
  let name = base;
  for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${base} (${obj.id && k === 2 ? obj.id : k})`;
  taken.add(name.toLowerCase());
  return name;
}

/**
 * The surfaces of a list of objects: [{ id, name, desc, pts: [{ x, y, z }], faces: [[a, b, c]] (ids from 1), mesh }],
 * mesh being the triangles with the points written. Every object whose shape has triangles counts. Throws a refusal for
 * an object of a kind First Pass does not know. notes, when a list, gets a sentence for a surface whose points moved.
 */
export function surfacesOf(objects, notes = null) {
  const out = [];
  const taken = new Set();
  for (const obj of Array.isArray(objects) ? objects : []) {
    if (!kindOf(obj)) throw refuse(`${obj && obj.name ? obj.name : 'An object'} is of a kind First Pass does not know, so the file cannot be written. Use Report a problem so it can be fixed.`);
    const shape = shapeOf(obj);
    const mesh = shape.mesh;
    if (!mesh || !Array.isArray(mesh.tris) || mesh.tris.length < 3) {
      if (obj.kind === 'surface') throw refuse(`${obj.name || obj.id} has no triangles, so it cannot be written as a surface. Give it at least 3 points that are not on one line.`);
      continue;
    }
    // The points the triangles use, in the object's own order, numbered from 1: hers as she stored them (export/mesh.js).
    const em = exportMesh(obj, mesh);
    const id = new Map();
    const pts = [];
    const used = new Uint8Array(em.pts.length);
    for (const i of em.tris) used[i] = 1;
    for (let i = 0; i < em.pts.length; i++) if (used[i]) { id.set(i, pts.length + 1); pts.push(em.pts[i]); }
    const faces = [];
    for (let t = 0; t + 2 < em.tris.length; t += 3) faces.push([id.get(em.tris[t]), id.get(em.tris[t + 1]), id.get(em.tris[t + 2])]);
    const name = surfaceName(obj, taken);
    const moved = em.shift ? shiftNote(name, em) : null;
    if (moved && Array.isArray(notes)) notes.push(moved);
    const desc = `${obj.id}${obj.name ? `: ${obj.name}` : ''}${moved ? `. ${moved}` : ''}`;
    out.push({ id: obj.id, name, desc, pts, faces, mesh: { pts: em.pts, tris: em.tris, unused: mesh.unused } });
  }
  return out;
}

/** The project's surfaces as LandXML 1.2 text. Throws an Error with refused: true and a plain sentence when the project
 * has no surface. result (the option's roundabout) is not used: the file holds the surfaces, which every option shares. */
export function toLandXml(result, { name = 'First Pass project', epsg = 2226, date, time, units = 'survey', objects = [], notes = null } = {}) {
  const surfaces = surfacesOf(objects, notes);
  if (!surfaces.length) throw refuse('This project has no surface, so there is nothing to put in a LandXML file. Make a surface first, or save a DXF drawing instead.');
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
  out.push('  <Surfaces>');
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
  out.push('  </Surfaces>');
  out.push('</LandXML>');
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------- the checker

const NAME = /^[A-Za-z_:][A-Za-z0-9._:-]*$/;
const ENTITY = /&(?!(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);)/;
const BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/;
const CHAR_REF = /&#(?:x([0-9a-fA-F]+)|([0-9]+));/g;
const NAME_AT = /[^\s/>]+/y;
const SPACE_AT = /\s*/y;
// A number as the schema's xs:double writes it in decimal (no hex, no INF or NaN): what a point's three numbers must be.
const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/** True for a character XML 1.0 allows (its Char rule), as a code point. */
const xmlChar = (c) => c === 0x9 || c === 0xa || c === 0xd || (c >= 0x20 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd) || (c >= 0x10000 && c <= 0x10ffff);

/** True when every character reference in the text (&#...; or &#x...;) names a character XML allows. */
function charRefsOk(s) {
  CHAR_REF.lastIndex = 0;
  for (let m = CHAR_REF.exec(s); m; m = CHAR_REF.exec(s)) {
    const code = m[1] !== undefined ? parseInt(m[1], 16) : Number(m[2]);
    if (!xmlChar(code)) return false;
  }
  return true;
}

/** True when the text holds half of a surrogate pair on its own (a character XML cannot hold). */
function loneSurrogate(text) {
  SURROGATES.lastIndex = 0;
  for (let m = SURROGATES.exec(text); m; m = SURROGATES.exec(text)) if (m[0].length === 1) return true;
  return false;
}

/**
 * Reads XML text as a stream of tags and text, checking it is well formed (one root, tags closed in order, attributes
 * quoted and not repeated, entities known, no characters XML forbids). Calls on.open(name, attrs), on.close(name) and
 * on.text(text) in order. Returns the first problem as a plain sentence, or null.
 */
function scanXml(text, on) {
  if (BAD_CHARS.test(text) || loneSurrogate(text)) return 'The file holds a character XML does not allow.';
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  if (text.startsWith('<?xml', i)) {
    const e = text.indexOf('?>', i);
    if (e < 0) return 'The XML declaration is not closed.';
    i = e + 2;
  }
  const stack = [];
  let roots = 0;
  const entityOk = (s) => !ENTITY.test(s);
  const BAD_REF = 'The file refers to a character XML does not allow.';
  while (i < n) {
    const lt = text.indexOf('<', i);
    const end = lt < 0 ? n : lt;
    if (end > i) {
      const s = text.slice(i, end);
      if (!stack.length) { if (/\S/.test(s)) return 'There is text outside the root element.'; }
      else {
        if (!entityOk(s)) return 'The file has an ampersand that does not start a known entity.';
        if (!charRefsOk(s)) return BAD_REF;
        if (s.includes(']]>')) return 'The file has the characters ]]> in its text.';
        on.text(s);
      }
      i = end;
      continue;
    }
    if (text.startsWith('<!--', i)) {
      const e = text.indexOf('-->', i + 4);
      if (e < 0) return 'A comment is not closed.';
      if (text.slice(i + 4, e).includes('--')) return 'A comment holds two dashes in a row.';
      i = e + 3;
      continue;
    }
    if (text.startsWith('<?', i)) {
      const e = text.indexOf('?>', i + 2);
      if (e < 0) return 'A processing instruction is not closed.';
      i = e + 2;
      continue;
    }
    if (text.startsWith('<![CDATA[', i)) {
      if (!stack.length) return 'There is text outside the root element.';
      const e = text.indexOf(']]>', i + 9);
      if (e < 0) return 'A CDATA section is not closed.';
      on.text(text.slice(i + 9, e));
      i = e + 3;
      continue;
    }
    if (text.startsWith('<!', i)) return 'The file has a document type or other declaration First Pass does not write.';
    if (text.startsWith('</', i)) {
      const e = text.indexOf('>', i + 2);
      if (e < 0) return 'A closing tag is not finished.';
      const name = text.slice(i + 2, e).trim();
      const open = stack.pop();
      if (open !== name) return open ? `The element ${open} is closed as ${name}.` : `The closing tag ${name} has no opening tag.`;
      on.close(name);
      i = e + 1;
      continue;
    }
    // An opening tag: its name, then attributes name="value" or name='value', then > or />.
    NAME_AT.lastIndex = i + 1;
    const nm = NAME_AT.exec(text);
    if (!nm) return 'A tag has no name.';
    const name = nm[0];
    if (!NAME.test(name)) return `The tag name ${name.slice(0, 30)} is not a valid name.`;
    let j = i + 1 + name.length;
    const at = {};
    for (;;) {
      SPACE_AT.lastIndex = j;
      const ws = SPACE_AT.exec(text)[0].length;
      j += ws;
      if (text.startsWith('/>', j) || text[j] === '>') break;
      if (j >= n) return `The tag ${name} is not finished.`;
      if (!ws) return `The tag ${name} needs a space before each attribute.`;
      const eq = text.indexOf('=', j);
      if (eq < 0) return `An attribute of ${name} has no value.`;
      const an = text.slice(j, eq).trim();
      if (!NAME.test(an)) return `An attribute of ${name} has a name that is not valid.`;
      let k = eq + 1;
      while (/\s/.test(text[k] || '')) k++;
      const q = text[k];
      if (q !== '"' && q !== "'") return `The attribute ${an} of ${name} is not in quotes.`;
      const close = text.indexOf(q, k + 1);
      if (close < 0) return `The attribute ${an} of ${name} is not closed.`;
      const value = text.slice(k + 1, close);
      if (value.includes('<')) return `The attribute ${an} of ${name} holds a < sign.`;
      if (!entityOk(value)) return `The attribute ${an} of ${name} has an ampersand that does not start a known entity.`;
      if (!charRefsOk(value)) return BAD_REF;
      if (Object.prototype.hasOwnProperty.call(at, an)) return `The attribute ${an} is given twice on ${name}.`;
      at[an] = value;
      j = close + 1;
    }
    const selfClosing = text.startsWith('/>', j);
    if (!stack.length) { roots++; if (roots > 1) return 'The file has more than one root element.'; }
    on.open(name, at);
    if (selfClosing) on.close(name);
    else stack.push(name);
    i = j + (selfClosing ? 2 : 1);
  }
  if (stack.length) return `The element ${stack[stack.length - 1]} is not closed.`;
  if (!roots) return 'The file has no root element.';
  return null;
}

/** Text with its entities and character references read (a reference to a character XML does not allow, which the
 * reader has already refused outside CDATA, reads as a question mark, so this never throws). */
const unescape = (s) => s.replace(/&(amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/g, (m, e) => {
  if (e === 'amp') return '&';
  if (e === 'lt') return '<';
  if (e === 'gt') return '>';
  if (e === 'quot') return '"';
  if (e === 'apos') return "'";
  const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return xmlChar(code) ? String.fromCodePoint(code) : '?';
});

/**
 * A check of LandXML text, for Check myself, the EXPORT command, the server's export route and the tests: well formed;
 * the root LandXML in the 1.2 namespace with version 1.2, a date and a time; units given; at least one surface, each a
 * TIN with a unique name, at least 3 points and 1 face; every point an id (a whole number from 1, unique in its surface)
 * with three finite decimal numbers; every face three different ids of points that exist, counterclockwise and not flat
 * in plan, judged exactly for the numbers as written (export/mesh.js turn), so a long thin triangle on a wide surface is
 * judged right; no edge run the same way twice; every point used by a face, so the counts match; no number NaN or
 * infinite; no character reference to a character XML does not allow.
 * { ok, problems: [plain sentences], counts: { surfaces, points, faces }, surfaces: [{ name, points, faces }] }
 */
export function checkLandXml(text) {
  const problems = [];
  const surfaces = [];
  const path = [];
  let root = null, units = null, s = null, buf = null, pointsOpen = false, facesOpen = false;
  const done = (sf) => {
    const who = `The surface ${sf.name}`;
    if (sf.pts.size < 3) problems.push(`${who} has fewer than 3 points.`);
    if (!sf.faces.length) problems.push(`${who} has no faces.`);
    if (sf.surfType !== 'TIN') problems.push(`${who} is not a TIN surface.`);
    const used = new Set();
    const edges = new Set();
    for (const f of sf.faces) {
      const p = f.map((id) => sf.pts.get(id));
      if (p.some((q) => !q)) { problems.push(`${who} has a face whose points are not all in its list of points.`); continue; }
      f.forEach((id) => used.add(id));
      // P holds northing, easting, level: easting is x and northing is y. Judged exactly on the text as written.
      if (turn(p[0].text[1], p[0].text[0], p[1].text[1], p[1].text[0], p[2].text[1], p[2].text[0]) !== 1) problems.push(`${who} has a face that is flat or turns clockwise in plan.`);
      for (let k = 0; k < 3; k++) {
        const e = `${f[k]} ${f[(k + 1) % 3]}`;
        if (edges.has(e)) problems.push(`${who} has two faces that overlap.`);
        edges.add(e);
      }
    }
    if (used.size !== sf.pts.size) problems.push(`${who} lists ${sf.pts.size - used.size} points that no face uses.`);
    surfaces.push({ name: sf.name, points: sf.pts.size, faces: sf.faces.length });
  };
  const err = scanXml(String(text || ''), {
    open(name, at) {
      path.push(name);
      const parent = path[path.length - 2];
      if (path.length === 1) {
        root = name;
        if (name !== 'LandXML') problems.push(`The root element is ${name}, not LandXML.`);
        if (at.xmlns !== LANDXML_NS) problems.push(`The file is not in the LandXML 1.2 namespace (${LANDXML_NS}).`);
        if (at.version !== '1.2') problems.push('The file does not say it is LandXML version 1.2.');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(at.date || '') || !/^\d{2}:\d{2}:\d{2}$/.test(at.time || '')) problems.push('The file has no date and time in its header.');
      }
      if (name === 'Imperial' || name === 'Metric') {
        if (parent !== 'Units') problems.push(`${name} units are not inside Units.`);
        units = at.linearUnit || null;
        if (!units) problems.push('The units do not say what a length is measured in.');
      }
      if (name === 'Surface') {
        if (parent !== 'Surfaces') problems.push('A Surface is not inside Surfaces.');
        const nm = at.name === undefined ? null : unescape(at.name);
        if (!nm) problems.push('A surface has no name.');
        else if (surfaces.some((x) => x.name.toLowerCase() === nm.toLowerCase()) || (s && s.name.toLowerCase() === nm.toLowerCase())) problems.push(`Two surfaces are called ${nm}.`);
        s = { name: nm || '(no name)', surfType: null, pts: new Map(), faces: [] };
      }
      if (name === 'Definition' && s) {
        s.surfType = at.surfType || null;
        for (const k of ['area2DSurf', 'area3DSurf', 'elevMax', 'elevMin']) {
          if (at[k] !== undefined && !(at[k].trim() !== '' && Number.isFinite(Number(at[k])))) problems.push(`The ${k} of ${s.name} is not a finite number.`);
        }
      }
      if (name === 'Pnts') pointsOpen = true;
      if (name === 'Faces') facesOpen = true;
      if (name === 'P' || name === 'F') {
        if (!s || (name === 'P' && (!pointsOpen || parent !== 'Pnts')) || (name === 'F' && (!facesOpen || parent !== 'Faces'))) problems.push(`A ${name} is not inside a surface's ${name === 'P' ? 'Pnts' : 'Faces'}.`);
        buf = { name, at, text: '' };
      }
    },
    text(t) { if (buf) buf.text += t; },
    close(name) {
      path.pop();
      if (name === 'P' && buf && s) {
        const id = buf.at.id;
        const nums = unescape(buf.text).trim().split(/\s+/);
        if (!/^[1-9][0-9]*$/.test(id || '')) problems.push(`A point of ${s.name} has an id that is not a whole number from 1.`);
        else if (s.pts.has(Number(id))) problems.push(`Two points of ${s.name} have the id ${id}.`);
        if (nums.length !== 3 || !nums.every((v) => DECIMAL.test(v) && Number.isFinite(Number(v)))) problems.push(`Point ${id} of ${s.name} is not three finite numbers (northing, easting, level).`);
        else if (/^[1-9][0-9]*$/.test(id || '') && !s.pts.has(Number(id))) s.pts.set(Number(id), { text: nums, value: nums.map(Number) });
        buf = null;
      } else if (name === 'F' && buf && s) {
        const ids = unescape(buf.text).trim().split(/\s+/);
        if (ids.length !== 3 || !ids.every((v) => /^[1-9][0-9]*$/.test(v))) problems.push(`A face of ${s.name} is not three point ids.`);
        else if (new Set(ids).size !== 3) problems.push(`A face of ${s.name} uses one point twice.`);
        else s.faces.push(ids.map(Number));
        buf = null;
      } else if (name === 'Pnts') pointsOpen = false;
      else if (name === 'Faces') facesOpen = false;
      else if (name === 'Surface' && s) { done(s); s = null; }
    },
  });
  if (err) problems.unshift(`The file is not well formed XML: ${err.replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase())}.`);
  else {
    if (root === 'LandXML' && !units) problems.push('The file does not give its units.');
    if (!surfaces.length) problems.push('The file has no surface.');
  }
  const counts = { surfaces: surfaces.length, points: surfaces.reduce((a, x) => a + x.points, 0), faces: surfaces.reduce((a, x) => a + x.faces, 0) };
  return { ok: !problems.length, problems: [...new Set(problems)].slice(0, 8), counts, surfaces };
}

/** The export part (export/index.js lists it): the project's surfaces as LandXML. One file for the whole project, since
 * every option shares the surfaces: it is named <project>-surfaces.xml. */
export default {
  id: 'landxml',
  label: 'LandXML surfaces',
  ext: 'xml',
  mime: 'application/xml',
  scope: 'project',
  // The option at EXPORT's file type question: XML in capitals, so "XML" and the whole word "LandXML" both answer.
  keyword: 'landXML',
  fileTag: 'surfaces',
  how: 'Import it as a LandXML file.',
  build: toLandXml,
  check: checkLandXml,
};
