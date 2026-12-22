// Reads a LandXML file's text back and says what is wrong with it, for Check myself, the EXPORT command and the tests: the
// file is not handed over unless this finds nothing. It shares no code with the writer (landxml.js) but the exact test of
// which way three points turn (mesh.js). Pure: no DOM.
//   checkLandXml(text) -> { ok, problems: [plain sentences],
//     counts: { surfaces, points, faces, cogo, alignments }, surfaces: [{ name, points, faces }], alignments: [{ name, length, profiles }] }
import { turn } from './mesh.js';

export const LANDXML_NS = 'http://www.landxml.org/schema/LandXML-1.2';
// A surrogate pair (one letter outside the basic plane, kept) or a lone half of one (which XML cannot hold).
const SURROGATES = /[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g;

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

const ID = /^[1-9][0-9]*$/;
const numbers = (text) => { const v = unescape(text).trim().split(/\s+/); return v.every((t) => DECIMAL.test(t) && Number.isFinite(Number(t))) ? v.map(Number) : null; };
const NEAR = 0.002;              // ft: how far apart two ends that meet may be written

/**
 * A check of LandXML text: well formed; the root LandXML in the 1.2 namespace with version 1.2, a date and a time; units
 * given; something in it. Each surface a TIN with a unique name, at least 3 points and 1 face; every point an id (a whole
 * number from 1, unique in its surface) with three finite decimal numbers; every face three different ids of points that
 * exist, counterclockwise and not flat in plan, judged exactly for the numbers as written (mesh.js turn), so a long thin
 * triangle on a wide surface is judged right; no edge run the same way twice; every point used by a face, so the counts
 * match. Each COGO point a unique number and two or three finite numbers. Each alignment a unique name, its lines and
 * curves end to end and as long as it says, every curve's ends at its radius from its center; its profiles' stations in
 * order and inside it, with no vertical curve running into the next. No number NaN or infinite; no character reference to
 * a character XML does not allow.
 */
export function checkLandXml(text) {
  const problems = [], surfaces = [], alignments = [], cogo = new Set(), path = [];
  let root = null, units = null, s = null, buf = null, pointsOpen = false, facesOpen = false, A = null, el = null, prof = null;
  const say = (t) => problems.push(t);
  const surfaceDone = (sf) => {
    const who = `The surface ${sf.name}`;
    if (sf.pts.size < 3) say(`${who} has fewer than 3 points.`);
    if (!sf.faces.length) say(`${who} has no faces.`);
    if (sf.surfType !== 'TIN') say(`${who} is not a TIN surface.`);
    const used = new Set(), edges = new Set();
    for (const f of sf.faces) {
      const p = f.map((id) => sf.pts.get(id));
      if (p.some((q) => !q)) { say(`${who} has a face whose points are not all in its list of points.`); continue; }
      f.forEach((id) => used.add(id));
      // P holds northing, easting, level: easting is x and northing is y. Judged exactly on the text as written.
      if (turn(p[0].text[1], p[0].text[0], p[1].text[1], p[1].text[0], p[2].text[1], p[2].text[0]) !== 1) say(`${who} has a face that is flat or turns clockwise in plan.`);
      for (let k = 0; k < 3; k++) {
        const e = `${f[k]} ${f[(k + 1) % 3]}`;
        if (edges.has(e)) say(`${who} has two faces that overlap.`);
        edges.add(e);
      }
    }
    if (used.size !== sf.pts.size) say(`${who} lists ${sf.pts.size - used.size} points that no face uses.`);
    surfaces.push({ name: sf.name, points: sf.pts.size, faces: sf.faces.length });
  };
  const apart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const alignmentDone = (a) => {
    const who = `The alignment ${a.name}`;
    if (!a.parts.length) say(`${who} has no lines or curves.`);
    let long = 0;
    a.parts.forEach((e, i) => {
      const need = e.type === 'Curve' ? ['Start', 'Center', 'End'] : ['Start', 'End'];
      if (need.some((k) => !e[k])) { say(`${who} has a ${e.type.toLowerCase()} without its ${need.find((k) => !e[k]).toLowerCase()}.`); return; }
      if (i && a.parts[i - 1].End && apart(a.parts[i - 1].End, e.Start) > NEAR) say(`${who} has a gap between two of its parts.`);
      if (e.type === 'Line') { long += apart(e.Start, e.End); return; }
      const r = apart(e.Start, e.Center), at = (p) => Math.atan2(p[0] - e.Center[0], p[1] - e.Center[1]);   // northing first
      if (Math.abs(r - apart(e.End, e.Center)) > 2 * NEAR || (Number.isFinite(e.radius) && Math.abs(r - e.radius) > 2 * NEAR)) say(`${who} has a curve whose ends are not at its radius.`);
      const sweep = (e.rot === 'cw' ? at(e.Start) - at(e.End) : at(e.End) - at(e.Start)) % (2 * Math.PI);
      long += r * (sweep <= 0 ? sweep + 2 * Math.PI : sweep);
    });
    if (!(Math.abs(long - a.length) <= 0.01 + NEAR * a.parts.length)) say(`${who} is not as long as it says.`);
    alignments.push({ name: a.name, length: a.length, profiles: a.profiles });
  };
  const profileDone = (p) => {
    const who = `The profile ${p.name} of ${A.name}`, end = A.start + A.length;
    if (p.at.length < 2) { say(`${who} has fewer than 2 points.`); return; }
    p.at.forEach((v, i) => {
      if (v.s < A.start - 0.01 || v.s > end + 0.01) say(`${who} runs past the end of its alignment.`);
      const b = p.at[i - 1];
      if (b && !(v.s > b.s)) say(`${who} has stations that are not in order.`);
      if (b && v.s - v.length / 2 < b.s + b.length / 2 - 0.01) say(`${who} has a vertical curve that runs into the next one.`);
    });
    A.profiles++;
  };
  const unique = (list, name, what) => { if (list.some((x) => x.name.toLowerCase() === name.toLowerCase())) say(`Two ${what} are called ${name}.`); };
  const err = scanXml(String(text || ''), {
    open(name, at) {
      path.push(name);
      const parent = path[path.length - 2];
      if (path.length === 1) {
        root = name;
        if (name !== 'LandXML') say(`The root element is ${name}, not LandXML.`);
        if (at.xmlns !== LANDXML_NS) say(`The file is not in the LandXML 1.2 namespace (${LANDXML_NS}).`);
        if (at.version !== '1.2') say('The file does not say it is LandXML version 1.2.');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(at.date || '') || !/^\d{2}:\d{2}:\d{2}$/.test(at.time || '')) say('The file has no date and time in its header.');
      }
      if (name === 'Imperial' || name === 'Metric') {
        if (parent !== 'Units') say(`${name} units are not inside Units.`);
        units = at.linearUnit || null;
        if (!units) say('The units do not say what a length is measured in.');
      }
      if (name === 'Surface') {
        if (parent !== 'Surfaces') say('A Surface is not inside Surfaces.');
        const nm = at.name === undefined ? null : unescape(at.name);
        if (!nm) say('A surface has no name.');
        else unique(surfaces, nm, 'surfaces');
        s = { name: nm || '(no name)', surfType: null, pts: new Map(), faces: [] };
      }
      if (name === 'Definition' && s) {
        s.surfType = at.surfType || null;
        for (const k of ['area2DSurf', 'area3DSurf', 'elevMax', 'elevMin']) {
          if (at[k] !== undefined && !(at[k].trim() !== '' && Number.isFinite(Number(at[k])))) say(`The ${k} of ${s.name} is not a finite number.`);
        }
      }
      if (name === 'Pnts') pointsOpen = true;
      if (name === 'Faces') facesOpen = true;
      if (name === 'P' || name === 'F') {
        if (!s || (name === 'P' && (!pointsOpen || parent !== 'Pnts')) || (name === 'F' && (!facesOpen || parent !== 'Faces'))) say(`A ${name} is not inside a surface's ${name === 'P' ? 'Pnts' : 'Faces'}.`);
        buf = { name, at, text: '' };
      }
      if (name === 'CgPoint') {
        if (parent !== 'CgPoints') say('A CgPoint is not inside CgPoints.');
        const nm = at.name === undefined ? '' : unescape(at.name);
        if (!nm) say('A point has no number.');
        else if (cogo.has(nm)) say(`Two points have the number ${nm}.`);
        cogo.add(nm || `(no number ${cogo.size})`);
        buf = { name, at, text: '' };
      }
      if (name === 'Alignment') {
        if (parent !== 'Alignments') say('An Alignment is not inside Alignments.');
        const nm = at.name === undefined ? '' : unescape(at.name);
        if (!nm) say('An alignment has no name.');
        else unique(alignments, nm, 'alignments');
        A = { name: nm || '(no name)', length: Number(at.length), start: Number(at.staStart), parts: [], profiles: 0 };
        if (!at.length || !at.staStart || !Number.isFinite(A.length) || !Number.isFinite(A.start)) say(`The alignment ${A.name} does not give its length and the station it starts at.`);
      }
      if (A && parent === 'CoordGeom') {
        if (name === 'Line' || name === 'Curve') A.parts.push(el = { type: name, rot: at.rot, radius: at.radius === undefined ? NaN : Number(at.radius) });
        else say(`The alignment ${A.name} has a ${name}, which First Pass does not write.`);
        if (name === 'Curve' && at.rot !== 'cw' && at.rot !== 'ccw') say(`A curve of ${A.name} does not say which way it turns.`);
      }
      if (el && (name === 'Start' || name === 'End' || name === 'Center')) buf = { name, at, text: '' };
      if (A && (name === 'ProfAlign' || name === 'ProfSurf')) { prof = { name: at.name === undefined ? '' : unescape(at.name), at: [] }; if (!prof.name) say(`A profile of ${A.name} has no name.`); }
      if (prof && (name === 'PVI' || name === 'ParaCurve' || name === 'PntList2D')) buf = { name, at, text: '' };
    },
    text(t) { if (buf) buf.text += t; },
    close(name) {
      path.pop();
      if (name === 'P' && buf && s) {
        const id = buf.at.id, nums = unescape(buf.text).trim().split(/\s+/);
        if (!ID.test(id || '')) say(`A point of ${s.name} has an id that is not a whole number from 1.`);
        else if (s.pts.has(Number(id))) say(`Two points of ${s.name} have the id ${id}.`);
        if (nums.length !== 3 || !nums.every((v) => DECIMAL.test(v) && Number.isFinite(Number(v)))) say(`Point ${id} of ${s.name} is not three finite numbers (northing, easting, elevation).`);
        else if (ID.test(id || '') && !s.pts.has(Number(id))) s.pts.set(Number(id), { text: nums });
        buf = null;
      } else if (name === 'F' && buf && s) {
        const ids = unescape(buf.text).trim().split(/\s+/);
        if (ids.length !== 3 || !ids.every((v) => ID.test(v))) say(`A face of ${s.name} is not three point ids.`);
        else if (new Set(ids).size !== 3) say(`A face of ${s.name} uses one point twice.`);
        else s.faces.push(ids.map(Number));
        buf = null;
      } else if (name === 'Pnts') pointsOpen = false;
      else if (name === 'Faces') facesOpen = false;
      else if (name === 'Surface' && s) { surfaceDone(s); s = null; }
      else if (name === 'CgPoint' && buf) {
        const v = numbers(buf.text);
        if (!v || v.length < 2 || v.length > 3) say(`Point ${unescape(buf.at.name || '')} is not a northing, an easting and an elevation.`);
        buf = null;
      } else if (el && buf && (name === 'Start' || name === 'End' || name === 'Center')) {
        const v = numbers(buf.text);
        if (!v || v.length < 2) say(`A place of ${A.name} is not a northing and an easting.`); else el[name] = v;
        buf = null;
      } else if (name === 'Line' || name === 'Curve') el = null;
      else if (prof && buf && (name === 'PVI' || name === 'ParaCurve' || name === 'PntList2D')) {
        const v = numbers(buf.text), length = name === 'ParaCurve' ? Number(buf.at.length) : 0;
        if (!v || v.length % 2 || (name !== 'PntList2D' && v.length !== 2) || !(length >= 0)) say(`The profile ${prof.name} has a point that is not a station and an elevation.`);
        else for (let i = 0; i < v.length; i += 2) prof.at.push({ s: v[i], z: v[i + 1], length });
        buf = null;
      } else if (prof && (name === 'ProfAlign' || name === 'ProfSurf')) { profileDone(prof); prof = null; }
      else if (name === 'Alignment' && A) { alignmentDone(A); A = null; }
    },
  });
  if (err) problems.unshift(`The file is not well formed XML: ${err.replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase())}.`);
  else {
    if (root === 'LandXML' && !units) say('The file does not give its units.');
    if (!surfaces.length && !cogo.size && !alignments.length) say('The file has no surface, point or alignment.');
  }
  const counts = { surfaces: surfaces.length, points: surfaces.reduce((a, x) => a + x.points, 0), faces: surfaces.reduce((a, x) => a + x.faces, 0), cogo: cogo.size, alignments: alignments.length };
  return { ok: !problems.length, problems: [...new Set(problems)].slice(0, 8), counts, surfaces, alignments };
}
