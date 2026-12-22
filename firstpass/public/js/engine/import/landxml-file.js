// Reads a LandXML file made by another program (her CAD program's own export, a surveyor's) into plain numbers: surfaces
// as their points and triangles, alignments with their curves and profiles, points, and parcel and feature lines. Every
// version, either unit system; what First Pass has no use for is counted, so she is told what stayed behind. Pure, and
// written to go through a file of a million points in a few seconds (it runs in the page's import worker).
//   readLandXmlFile(text) -> { ok, error?, version, project, application, units: { name, metric, scale }, epsg, zone,
//     surfaces:   [{ name, desc, pts: Float64Array (x, y, z), tris: Uint32Array | null, hidden, from: 'faces' | 'points' }]
//     alignments: [{ name, desc, start, length, elements, profiles: [{ name, pvis: [{ s, z, length }], odd }], equations }]
//     points:     [{ number, x, y, z, description }]        lines: [{ name, what: 'parcel' | 'feature', elements }]
//     left:       { 'pipe networks': 2 }   what the file holds that is not read }
//   elements: [{ type: 'line', a, b } | { type: 'arc', a, b, c, ccw } | { type: 'curve', pts }]   places { x, y, z }
//   vertsOf(elements) -> a polyline's vertices, arcs as bulges       alignmentOf(al) -> { points, start, profile } | null
//     its points of intersection with their radii, or null when it has a spiral or a shape PIs cannot give
import { layoutOf } from '../alignment.js';
import { cleanProfile } from '../profile.js';
import { TAU } from '../geom.js';

export const FT_PER_M = 3937 / 1200;   // US survey feet
const ATTR = /([\w.-]+:)?([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => (s.includes('&') ? s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) || 63) : ENTITY[e] ?? m)) : s);
const attrsOf = (t) => { const o = {}; ATTR.lastIndex = 0; for (let m = ATTR.exec(t); m; m = ATTR.exec(t)) o[m[2]] = decode(m[3] ?? m[4]); return o; };
const fin = Number.isFinite;

/** The numbers of a list of values, spaces or commas between them. */
function numbers(t) {
  const out = [], re = /[-+.\deE]+/g;
  for (let m = re.exec(t); m; m = re.exec(t)) { const v = Number(m[0]); if (fin(v)) out.push(v); }
  return out;
}
/** A list of numbers that grows without keeping a million small arrays. */
function grower(Type = Float64Array) {
  let a = new Type(3072), n = 0;
  return { push(x, y, z) { if (n + 3 > a.length) { const b = new Type(a.length * 2); b.set(a); a = b; } a[n] = x; a[n + 1] = y; a[n + 2] = z; n += 3; }, get n() { return n / 3; }, done: () => a.slice(0, n) };
}

const ZONE_WORDS = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 };
/** The California zone a coordinate system names, 1 to 6, from its EPSG code or its words; null when it is none of them. */
export function zoneOf(a = {}) {
  const code = Number(a.epsgCode);
  if (code >= 2225 && code <= 2230) return code - 2224;
  if (code >= 26941 && code <= 26946) return code - 26940;
  const words = [a.horizontalCoordinateSystemName, a.name, a.desc, a.projectedCoordinateSystemName].filter(Boolean).join(' ');
  const m = /CA83-?(VI|IV|V|I{1,3})F?\b/i.exec(words) || /calif\w*[^\d]{0,40}?zone[\s_]*(VI|IV|V|I{1,3}|[1-6])\b/i.exec(words) || /\bCA(?:LIF)?[\s_-]*(?:zone[\s_-]*)?(VI|IV|V|I{1,3}|[1-6])\b/i.exec(words);
  return m ? ZONE_WORDS[m[1].toUpperCase()] : null;
}

const COUNTED = { PipeNetwork: 'pipe networks', Roadway: 'roadways', GradeModel: 'grade models', SurveyMonument: 'survey monuments', CrossSect: 'cross sections' };
const LISTS = new Set(['PntList3D', 'PntList2D', 'Start', 'End', 'Center', 'PI', 'PVI', 'ParaCurve', 'CircCurve', 'UnsymParaCurve', 'CgPoint', 'P', 'F']);

export function readLandXmlFile(source) {
  const text = String(source ?? '');
  const out = { ok: true, version: null, project: null, application: null, units: null, epsg: null, zone: null, surfaces: [], alignments: [], points: [], lines: [], left: {} };
  const bad = (error) => ({ ...out, ok: false, error });
  const path = [];
  let root = null, i = 0, S = null, A = null, G = null, el = null, prof = null, buf = null, flat = null;
  const cg = new Map();
  const U = { k: 1 };
  const inside = (name) => path.includes(name);
  const place = (v) => (v.length >= 2 ? { x: v[1] * U.k, y: v[0] * U.k, z: v.length > 2 ? v[2] * U.k : null } : null);

  const open = (name, tag) => {
    if (path.length === 1) root = name;
    if (name === 'P' || name === 'F') { buf = { name, tag, from: 0 }; return; }   // the many: their attributes are read when they close
    const parent = path[path.length - 2], a = tag.includes('=') ? attrsOf(tag) : {};
    if (name === 'LandXML') out.version = a.version || null;
    else if (name === 'Imperial' || name === 'Metric') {
      const metric = name === 'Metric', unit = a.linearUnit || (metric ? 'meter' : 'foot');
      U.k = metric ? FT_PER_M * ({ millimeter: 1e-3, centimeter: 1e-2, kilometer: 1e3 }[unit] || 1) : { inch: 1 / 12, mile: 5280 }[unit] || 1;
      out.units = { name: unit, metric, scale: U.k };
    } else if (name === 'CoordinateSystem') { out.zone = zoneOf(a); out.epsg = out.zone ? 2224 + out.zone : null; }
    else if (name === 'Project' && parent === 'LandXML') out.project = a.name || null;
    else if (name === 'Application' && !out.application) out.application = [a.name, a.version].filter(Boolean).join(' ') || null;
    else if (name === 'Surface' && parent === 'Surfaces') S = { name: a.name || 'Surface', desc: a.desc || '', pts: grower(), ids: [], tris: grower(Uint32Array), hidden: 0, missing: 0, loose: grower(), type: 'TIN' };
    else if (name === 'Definition' && S) S.type = a.surfType || 'TIN';
    else if (name === 'Contour' && S) flat = Number(a.elev) * U.k;
    else if (name === 'Alignment' && parent === 'Alignments') A = { name: a.name || 'Alignment', desc: a.desc || '', start: Number(a.staStart || 0) * U.k, length: Number(a.length || 0) * U.k, elements: [], profiles: [], equations: 0, spirals: 0 };
    else if (name === 'StaEquation' && A) A.equations++;
    else if (name === 'Parcel') G = { name: a.name || 'Parcel', what: 'parcel', elements: [] };
    else if (name === 'PlanFeature') G = { name: a.name || 'Feature line', what: 'feature', elements: [] };
    else if (parent === 'CoordGeom' && (name === 'Line' || name === 'Curve' || name === 'Spiral' || name === 'IrregularLine')) el = { type: name, a, at: {}, pts: null };
    else if (parent === 'CoordGeom' && name === 'Chain') el = { type: name, a, at: {}, pts: null };
    else if (name === 'ProfAlign' && A) prof = { name: a.name || 'Finished grade', pvis: [], odd: 0 };
    else if (Object.hasOwn(COUNTED, name)) out.left[COUNTED[name]] = (out.left[COUNTED[name]] || 0) + 1;
    if (LISTS.has(name)) buf = { name, a, from: 0 };
  };

  const close = (name, content) => {
    if (name === 'P') {
      if (!S || !buf) return;
      const v = numbers(content), id = /\bid\s*=\s*["']\s*(\d+)/.exec(buf.tag);
      if (v.length >= 3) { S.ids[id ? Number(id[1]) : S.pts.n + 1] = S.pts.n; S.pts.push(v[1] * U.k, v[0] * U.k, v[2] * U.k); }
      buf = null;
      return;
    }
    if (name === 'F') {
      if (!S || !buf) return;
      if (/\bi\s*=\s*["']1["']/.test(buf.tag)) { S.hidden++; buf = null; return; }
      const v = numbers(content), at = v.map((q) => S.ids[q]);
      if (v.length >= 3 && at.every((q) => q !== undefined)) { S.tris.push(at[0], at[1], at[2]); if (v.length > 3) S.tris.push(at[0], at[2], at[3]); } else S.missing++;
      buf = null;
      return;
    }
    if (buf && buf.name === name) {
      const v = numbers(content), a = buf.a;
      buf = null;
      if (name === 'CgPoint') {
        const p = place(v) || (a.pntRef && cg.get(a.pntRef)) || null;
        if (p && a.name !== undefined) cg.set(a.name, p);
        if (p && a.name !== undefined && inside('CgPoints')) out.points.push({ number: a.name, x: p.x, y: p.y, z: p.z, description: (a.code || a.desc || '').trim() });
        return;
      }
      if (el && (name === 'Start' || name === 'End' || name === 'Center' || name === 'PI')) { const p = v.length >= 2 ? place(v) : (a.pntRef && { ref: a.pntRef }) || null; if (p) el.at[name] = p; return; }
      if (el && (name === 'PntList2D' || name === 'PntList3D')) { el.pts = listOf(v, name === 'PntList3D' ? 3 : 2, U.k); return; }
      if (prof && (name === 'PVI' || name === 'ParaCurve' || name === 'CircCurve' || name === 'UnsymParaCurve')) {
        if (v.length >= 2) {
          const both = name === 'UnsymParaCurve' ? [Number(a.lengthIn), Number(a.lengthOut)] : null, length = both ? 2 * Math.min(...both) : name === 'PVI' ? 0 : Number(a.length);
          if (name === 'CircCurve' || name === 'UnsymParaCurve') prof.odd++;
          prof.pvis.push({ s: v[0] * U.k, z: v[1] * U.k, length: fin(length) && length > 0 ? length * U.k : 0 });
        }
        return;
      }
      if (S && !inside('Definition') && (name === 'PntList3D' || name === 'PntList2D')) {
        // The data a surface was made from, for a file that leaves its triangles out.
        if (inside('Boundaries')) return;
        for (const p of listOf(v, name === 'PntList3D' ? 3 : 2, U.k)) { const z = p.z ?? flat; if (fin(z)) S.loose.push(p.x, p.y, z); }
      }
      return;
    }
    if (name === 'Surface' && S) {
      const faces = S.tris.n > 0, pts = (S.pts.n ? S.pts : S.loose).done();
      if (pts.length >= 9) out.surfaces.push({ name: S.name, desc: S.desc, pts, tris: faces ? S.tris.done() : null, hidden: S.hidden, missing: S.missing, from: faces ? 'faces' : 'points' });
      else out.left['empty surfaces'] = (out.left['empty surfaces'] || 0) + 1;
      S = null;
    } else if (name === 'Contour') flat = null;
    else if (el && el.type === name) { const e = made(el, U.k); if (e && (A || G)) { (A || G).elements.push(...e); if (name === 'Spiral' && A) A.spirals++; } el = null; }
    else if (name === 'ProfAlign' && prof) { if (prof.pvis.length > 1 && A) A.profiles.push(prof); prof = null; }
    else if (name === 'Alignment' && A) { if (A.elements.length) out.alignments.push(A); A = null; }
    else if ((name === 'Parcel' || name === 'PlanFeature') && G) { if (G.elements.length) out.lines.push(G); G = null; }
  };

  const nameAt = /[^\s/>]+/y;
  for (;;) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    const c = text.charCodeAt(lt + 1);
    if (c === 33) {
      const end = text.startsWith('<!--', lt) ? text.indexOf('-->', lt + 4) + 3 : text.startsWith('<![CDATA[', lt) ? text.indexOf(']]>', lt + 9) + 3 : text.indexOf('>', lt) + 1;
      if (end < 4) return bad('The file stops in the middle of a comment.');
      i = end;
      continue;
    }
    if (c === 63) { const e = text.indexOf('?>', lt); if (e < 0) return bad('The file stops in its first line.'); i = e + 2; continue; }
    let gt = text.indexOf('>', lt);
    if (gt < 0) return bad('The file stops in the middle: its last lines are missing.');
    nameAt.lastIndex = lt + (c === 47 ? 2 : 1);
    const m = nameAt.exec(text);
    if (!m) return bad('This is not an XML file First Pass can read.');
    const colon = m[0].indexOf(':'), name = colon < 0 ? m[0] : m[0].slice(colon + 1);
    if (c === 47) {
      if (path[path.length - 1] !== name) return bad(`The file is damaged: ${path[path.length - 1] || 'nothing'} is closed as ${name}.`);
      close(name, buf && buf.from ? text.slice(buf.from, lt) : '');
      path.pop();
      i = gt + 1;
      continue;
    }
    // An angle bracket inside a quoted value does not end the tag.
    let tag = text.slice(lt + 1 + m[0].length, gt);
    while ((tag.split('"').length % 2 === 0 || (!tag.includes('"') && tag.split("'").length % 2 === 0)) && gt >= 0) { gt = text.indexOf('>', gt + 1); if (gt < 0) return bad('The file stops in the middle: its last lines are missing.'); tag = text.slice(lt + 1 + m[0].length, gt); }
    const alone = tag.endsWith('/');
    path.push(name);
    if (path.length === 1 && name !== 'LandXML') return bad(`This is not a LandXML file: it is ${/^svg$/i.test(name) ? 'a picture' : `an XML file of another sort (${name.slice(0, 40)})`}.`);
    open(name, tag);
    if (buf && buf.from === 0) buf.from = gt + 1;
    if (alone) { close(name, ''); path.pop(); }
    i = gt + 1;
  }
  if (!root) return bad('This is not a LandXML file.');
  if (path.length) return bad('The file stops in the middle: its last lines are missing.');
  // Places given by a point's number are looked up once every point is known.
  for (const list of [out.alignments, out.lines]) for (const L of list) L.elements = L.elements.map((e) => resolved(e, cg)).filter(Boolean);
  if (out.units === null) out.units = { name: 'foot', metric: false, scale: 1 };
  return out;
}

function listOf(v, by, k) {
  const out = [];
  for (let i = 0; i + by <= v.length; i += by) out.push({ x: v[i + 1] * k, y: v[i] * k, z: by === 3 ? v[i + 2] * k : null });
  return out;
}

const refd = (p) => !!p && p.ref !== undefined;
function made(e, k) {
  const { Start: a, End: b, Center: c } = e.at;
  if (e.type === 'Chain' || !a || !b) return null;
  if (e.type === 'Line') return [{ type: 'line', a, b }];
  if (e.type === 'Curve') return c ? [{ type: 'arc', a, b, c, ccw: e.a.rot !== 'cw' }] : [{ type: 'line', a, b }];
  if (e.type === 'IrregularLine') return [{ type: 'curve', pts: e.pts && e.pts.length > 1 ? e.pts : [a, b] }];
  return [{ type: 'spiral', a, b, pi: e.at.PI || null, length: Number(e.a.length) * k, r0: radius(e.a.radiusStart) * k, r1: radius(e.a.radiusEnd) * k, ccw: e.a.rot !== 'cw' }];
}
const radius = (t) => { const v = Number(t); return fin(v) && v > 0 ? v : Infinity; };

function resolved(e, cg) {
  const q = (p) => (refd(p) ? cg.get(p.ref) || null : p), o = { ...e };
  for (const f of ['a', 'b', 'c', 'pi']) if (o[f]) { o[f] = q(o[f]); if (!o[f] && f !== 'pi') return null; }
  return o.type === 'spiral' ? { type: 'curve', spiral: true, pts: spiral(o) } : o;
}

/** A clothoid as points: its curvature runs evenly from one end's to the other's; what rounding leaves goes to its end. */
function spiral({ a, b, pi, length, r0, r1, ccw }) {
  const N = 24, L = length > 0 ? length : Math.hypot(b.x - a.x, b.y - a.y), h = L / (N * 8), k0 = 1 / r0, k1 = 1 / r1, s = ccw ? 1 : -1;
  let t = pi ? Math.atan2(pi.y - a.y, pi.x - a.x) : Math.atan2(b.y - a.y, b.x - a.x), x = a.x, y = a.y;
  const pts = [{ ...a }];
  for (let i = 1; i <= N * 8; i++) {
    const m = (i - 0.5) * h, dir = t + s * (k0 * m + ((k1 - k0) * m * m) / (2 * L));
    x += h * Math.cos(dir); y += h * Math.sin(dir);
    if (i % 8 === 0) pts.push({ x, y, z: null });
  }
  const ex = b.x - x, ey = b.y - y;
  if (Math.hypot(ex, ey) > 0.05 * L) return [a, b];
  return pts.map((p, i) => ({ x: p.x + (ex * i) / N, y: p.y + (ey * i) / N, z: null }));
}

/** The bulge of an arc from its ends and center. */
function bulgeOf({ a, b, c, ccw }) {
  const from = Math.atan2(a.y - c.y, a.x - c.x), to = Math.atan2(b.y - c.y, b.x - c.x);
  let sweep = ccw ? to - from : from - to;
  sweep = ((sweep % TAU) + TAU) % TAU || TAU;
  return { sweep, bulge: (ccw ? 1 : -1) * Math.tan(Math.min(sweep, TAU - 1e-6) / 4) };
}

export function vertsOf(elements) {
  const out = [], put = (p) => { const l = out[out.length - 1]; if (!l || Math.hypot(l.x - p.x, l.y - p.y) > 0.0015) out.push({ x: p.x, y: p.y, z: p.z ?? null }); };
  for (const e of elements) {
    if (e.type === 'curve') { e.pts.forEach(put); continue; }
    put(e.a);
    if (e.type === 'arc') { const { bulge } = bulgeOf(e); if (Math.abs(bulge) > 1e-9) out[out.length - 1].bulge = bulge; }
    put(e.b);
  }
  return out;
}

const r3 = (v) => Math.round(v * 1000) / 1000;
export function alignmentOf(al, { max = 500 } = {}) {
  const es = al.elements;
  if (!es.length || es.some((e) => e.type === 'curve')) return null;
  const pis = [{ x: es[0].a.x, y: es[0].a.y }];
  const heading = (e, end) => (e.type === 'line' ? Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x) : Math.atan2((end ? e.b : e.a).y - e.c.y, (end ? e.b : e.a).x - e.c.x) + (e.ccw ? Math.PI / 2 : -Math.PI / 2));
  const turn = (p, q) => Math.abs((((q - p) % TAU) + 1.5 * TAU) % TAU - Math.PI);
  for (let i = 0; i < es.length; i++) {
    const e = es[i], before = es[i - 1];
    if (before) {
      if (Math.hypot(before.b.x - e.a.x, before.b.y - e.a.y) > 0.02) return null;      // a gap
      if (turn(heading(before, true), heading(e, false)) > 1e-4) pis.push({ x: e.a.x, y: e.a.y });
    }
    if (e.type !== 'arc') continue;
    const { sweep } = bulgeOf(e), r = (Math.hypot(e.a.x - e.c.x, e.a.y - e.c.y) + Math.hypot(e.b.x - e.c.x, e.b.y - e.c.y)) / 2, t = r * Math.tan(sweep / 2), d = heading(e, false);
    if (!(sweep < 3) || !(t > 0)) return null;
    pis.push({ x: e.a.x + Math.cos(d) * t, y: e.a.y + Math.sin(d) * t, radius: r });
  }
  const last = es[es.length - 1];
  pis.push({ x: last.b.x, y: last.b.y });
  if (pis.length > max) return null;
  const points = pis.map((p) => ({ x: r3(p.x), y: r3(p.y), z: null, ...(p.radius ? { radius: r3(p.radius) } : {}) }));
  // It is the same line only if it runs through the same places, every element's end, and is as long as they are together
  // (the length the file states is not used: some programs write another).
  const L = layoutOf({ points, start: al.start }), own = es.reduce((s, e) => s + (e.type === 'arc' ? Math.hypot(e.a.x - e.c.x, e.a.y - e.c.y) * bulgeOf(e).sweep : Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y)), 0);
  if (!L.ok || Math.abs(L.length - own) > 0.05) return null;
  const same = (p) => L.verts.some((v) => Math.hypot(v.x - p.x, v.y - p.y) < 0.02) || onLine(L, p);
  if (!es.every((e) => same(e.a) && same(e.b))) return null;
  const chosen = al.profiles.find((p) => p.pvis.length > 1) || null;
  let profile = [];
  if (chosen) {
    const v = cleanProfile(chosen.pvis.map((p) => ({ s: r3(p.s), z: r3(p.z), ...(p.length > 0 ? { length: r3(p.length) } : {}) })));
    if (!v.problems.length) profile = v.value;
  }
  return { points, start: r3(al.start), profile, profileName: chosen && profile.length ? chosen.name : null };
}
const onLine = (L, p) => L.elements.some((e) => e.type === 'line' && Math.abs((p.x - e.a.x) * (e.b.y - e.a.y) - (p.y - e.a.y) * (e.b.x - e.a.x)) / (e.length || 1) < 0.02);
