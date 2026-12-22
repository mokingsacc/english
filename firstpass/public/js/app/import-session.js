// One file being opened: read once, told about in a few plain facts for the window that asks what to do with it, then the
// chosen parts turned into the drawing's objects. It holds the whole file, so the page never has to; it runs in the page's
// import worker (import-worker.js), and in the tests as it is. Pure.
//   const s = createImport();
//   s.read({ name, bytes, near, format?, delimiter? }) -> { ok: true, type, name, box, notes, ... } | { ok: false, error }
//     landxml: surfaces [{ name, points, triangles, box }], alignments [{ name, length, curves, spirals, profile }], points, lines, left, zone
//     points:  format, formats, rows (the first of them), count, levels, skipped, header
//     dxf:     layers [{ name, color, on, n }], counts, unread, civil, xrefs, unit, paths, texts
//   s.take({ what, ... }) -> { ok: true, objects, layers, notes, sheet? } | { ok: false, error }
//     landxml: { surfaces: [i], ground: i | null, alignments: [i], points, lines, near, reach }
//     points:  { points, surface, surfaceName, near, reach }      dxf: { how: 'insert' | 'attach', layers: [name] | null }
//   objects are what op.addObject takes ({ kind, name?, layer?, ...fields }), points with the number their file gives them (id).
import { openFile } from '../engine/import/open.js';
import { readPoints } from '../engine/import/points-file.js';
import { readLandXmlFile, vertsOf, alignmentOf } from '../engine/import/landxml-file.js';
import { readDxfFile, unitScale } from '../engine/import/dxf-file.js';
import { fitSurface } from '../engine/import/thin.js';
import { shifted, vertsAt, pathCount, textBox, CLOSED, NODE, FAINT } from '../engine/import/sheet.js';
import { kindOf } from '../engine/objects.js';
import { bulgeArc } from '../engine/curves.js';
import { arcFields } from '../engine/kinds/arc.js';
import { r3, LEVEL } from '../engine/kinds/fields.js';
import { layersOf, sameName, LAYER_LIMITS } from '../engine/layers.js';
import { whole, listing } from '../engine/format.js';
import { DEG } from '../engine/geom.js';

const field = (kind, path) => kindOf(kind).fields.find((f) => f.path === path);
const LINE_MAX = field('line', 'points').max, SURFACE_MAX = field('surface', 'points').max;
const KEEP = Math.round(SURFACE_MAX * 0.8);   // a surface from a file leaves room for her own points
const TEXT_MAX = field('text', 'text').max, HEIGHTS = field('text', 'height');
const fin = Number.isFinite;
const level = (z) => (fin(z) && z >= LEVEL.min && z <= LEVEL.max ? r3(z) : null);
/** A drawing file cannot say "no elevation": it writes 0, so what lies at 0 all along has none. */
const lifted = (v) => (v.some((p) => p.z) ? v : v.map((p) => ({ ...p, z: null })));
const plural = (n, one, many = `${one}s`) => `${whole(n)} ${n === 1 ? one : many}`;
const nameFrom = (s, fallback) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || fallback;
const boxOf = (each) => { const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; each((x, y) => { if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; }); return b.x1 >= b.x0 ? b : null; };
const joined = (boxes) => boxOf((see) => boxes.filter(Boolean).forEach((b) => { see(b.x0, b.y0); see(b.x1, b.y1); }));

/** A polyline's points as the drawing keeps them, in pieces of at most 2,000: every point rounded, none twice in a row. */
function pieces(verts, closed) {
  const v = [];
  for (const p of verts) { const q = { x: r3(p.x), y: r3(p.y), z: level(p.z), ...(p.bulge ? { bulge: p.bulge } : {}) }, l = v[v.length - 1]; if (l && l.x === q.x && l.y === q.y) { v[v.length - 1] = { ...q, z: q.z ?? l.z }; continue; } v.push(q); }
  if (closed && v.length > 2 && v[0].x === v[v.length - 1].x && v[0].y === v[v.length - 1].y) v.pop();
  if (v.length < 2) return [];
  if (v.length <= LINE_MAX) return [{ points: v, closed: closed && v.length > 2 }];
  const all = closed ? [...v, { ...v[0], bulge: undefined }] : v, out = [];
  for (let i = 0; i < all.length - 1; i += LINE_MAX - 1) out.push({ points: all.slice(i, i + LINE_MAX), closed: false });
  return out;
}

/** Points with the number their file gives them where that is a whole number no other has. */
function pointObjects(rows) {
  const used = new Set();
  return rows.map((p) => {
    const n = /^\d{1,7}$/.test(p.number || '') && Number(p.number) > 0 ? Number(p.number) : null, id = n && !used.has(n) ? `P${n}` : null;
    if (id) used.add(n);
    return { kind: 'point', at: { x: r3(p.x), y: r3(p.y), z: level(p.z) }, ...(p.description ? { description: p.description.slice(0, field('point', 'description').max) } : {}), ...(id ? { id } : p.number ? { name: nameFrom(p.number, 'Point') } : {}) };
  });
}

/** What was kept of a surface, and how far the kept one is from the file's, in one sentence. */
function surfaceWords(name, r) {
  const close = r.worst > 0 ? `${r.worst.toFixed(2)} ft at most, ${r.mean.toFixed(2)} ft on average` : '';
  return `${name}: ${r.kept >= r.from ? `all ${whole(r.from)} points` : `${whole(r.kept)} of its ${whole(r.from)} points there`}${r.kept > r.from ? `, and ${plural(r.kept - r.from, 'more')} along its breaklines` : ''}.${close ? ` It differs from the file's surface by ${close}.` : ''}${r.parts ? ` ${plural(r.parts, 'smaller separate piece')} ${r.parts === 1 ? 'was' : 'were'} left out.` : ''}${r.holes ? ` ${plural(r.holes, 'hole')} in it ${r.holes === 1 ? 'is' : 'are'} filled in.` : ''}`;
}

export function createImport() {
  let file = null;

  function read({ name = 'file', bytes, near = null, format = null, delimiter = null }) {
    // The same file asked again in another format: its text is still here.
    const got = bytes ? openFile(bytes) : file && file.got;
    if (!got) return { ok: false, error: 'There is no file to read.' };
    if (!got.ok) return got;
    const base = { ok: true, type: got.type, name };
    if (got.type === 'points') {
      const r = readPoints(got.text, { near, format, delimiter });
      file = { got, name, data: r };
      if (!r.ok) return { ok: false, error: r.error, type: 'points', formats: r.formats };
      return { ...base, format: r.format, delimiter: r.delimiter, formats: r.formats, count: r.rows.length, levels: r.rows.filter((p) => p.z !== null).length, rows: r.rows.slice(0, 40), skipped: r.skipped.length, skippedFirst: r.skipped[0] || null, header: r.header, box: boxOf((see) => r.rows.forEach((p) => see(p.x, p.y))), notes: [] };
    }
    if (got.type === 'landxml') {
      const r = readLandXmlFile(got.text), notes = [];
      if (!r.ok) return { ok: false, error: r.error };
      got.text = '';
      file = { got, name, data: r };
      const surfaces = r.surfaces.map((s) => ({ name: nameFrom(s.name, 'Surface'), points: s.pts.length / 3, triangles: s.tris ? s.tris.length / 3 : null, box: boxOf((see) => { for (let i = 0; i < s.pts.length; i += 3) see(s.pts[i], s.pts[i + 1]); }) }));
      const alignments = r.alignments.map((a) => { const v = vertsOf(a.elements); return { name: nameFrom(a.name, 'Alignment'), length: a.length, curves: a.elements.filter((e) => e.type === 'arc').length, spirals: a.spirals, profile: a.profiles.length > 0, box: boxOf((see) => v.forEach((p) => see(p.x, p.y))) }; });
      const lines = r.lines.map((l) => vertsOf(l.elements));
      if (r.units.metric) notes.push('The file is in meters; everything is turned into US survey feet.');
      else if (r.units.name === 'foot') notes.push('The file gives its unit as the international foot. The numbers are taken as they are, as Civil 3D takes them.');
      const box = joined([...surfaces.map((s) => s.box), ...alignments.map((a) => a.box), boxOf((see) => { r.points.forEach((p) => see(p.x, p.y)); lines.forEach((l) => l.forEach((p) => see(p.x, p.y))); })]);
      if (!box) return { ok: false, error: `The file is LandXML, but it has no surfaces, alignments, points or lines in it.${Object.keys(r.left).length ? ` It has ${listing(Object.entries(r.left).map(([k, n]) => `${n} ${k}`))}, which First Pass does not read.` : ''}` };
      return { ...base, program: r.application, project: r.project, zone: r.epsg, surfaces, alignments, points: r.points.length, lines: lines.length, left: r.left, box, notes };
    }
    const r = readDxfFile(got.text), notes = [];
    if (!r.ok) return { ok: false, error: r.error };
    got.text = '';
    const unit = unitScale(r.units, r.sheet.bounds, near), sheet = unit.k === 1 ? r.sheet : shifted(r.sheet, { k: unit.k });
    file = { got, name, data: r, sheet };
    if (unit.note) notes.push(unit.note);
    const lost = r.civil.n - r.civil.shown;
    if (lost > 0) notes.push(`${plural(lost, 'Civil 3D object')} (surfaces, alignments, labels) ${lost === 1 ? 'has' : 'have'} no picture in this file, so ${lost === 1 ? 'it is' : 'they are'} missing here. In Civil 3D, use the application menu, Export, DXF: that turns them into lines.`);
    if (r.xrefs.length) notes.push(`It refers to ${r.xrefs.length === 1 ? 'another drawing' : `${r.xrefs.length} other drawings`} (${listing(r.xrefs.slice(0, 4))}${r.xrefs.length > 4 ? ', and more' : ''}), whose lines are not in the file. Bind ${r.xrefs.length === 1 ? 'it' : 'them'} first to see ${r.xrefs.length === 1 ? 'it' : 'them'}.`);
    const unread = Object.entries(r.unread);
    if (unread.length) notes.push(`Not shown: ${listing(unread.map(([k, n]) => `${whole(n)} ${k}`))}.`);
    return { ...base, layers: sheet.layers.map((l) => ({ name: l.name, color: l.color, on: l.on, n: l.n })), counts: r.counts, civil: r.civil, xrefs: r.xrefs, unread: r.unread, unit, paths: pathCount(sheet), texts: sheet.texts.length, box: sheet.bounds, notes };
  }

  function take(c) {
    if (!file) return { ok: false, error: 'There is no file to take from.' };
    try { return { landxml: takeLandXml, points: takePoints, dxf: takeDxf }[file.got.type](c || {}); } catch (e) { return { ok: false, error: `First Pass could not turn the file into objects (${e.message}).` }; }
  }

  function takeLandXml({ surfaces = [], ground = null, alignments = [], points = false, lines = false, near = null, reach = null }) {
    const R = file.data, objects = [], notes = [];
    for (const i of surfaces) {
      const s = R.surfaces[i], name = nameFrom(s.name, 'Surface'), r = fitSurface(s, { near, reach: reach || Infinity, most: KEEP });
      if (!r.ok) { notes.push(`${name} was left out: ${r.error}`); continue; }
      objects.push({ kind: 'surface', name, points: r.points, ...(r.boundary ? { boundary: r.boundary } : {}), use: i === ground ? 'ground' : 'other' });
      notes.push(surfaceWords(name, r));
    }
    for (const i of alignments) {
      const a = R.alignments[i], name = nameFrom(a.name, 'Alignment'), got = alignmentOf(a);
      if (got) {
        objects.push({ kind: 'alignment', name, points: got.points, start: got.start, ...(got.profile.length ? { profile: got.profile } : {}) });
        if (a.profiles.length > 1) notes.push(`${name} has ${a.profiles.length} profiles in the file; ${got.profileName ? `"${got.profileName}" came in` : 'none could be read'}.`);
        if (a.equations) notes.push(`${name} has a station equation in the file, which First Pass does not have: its stations run on from ${whole(a.start)}.`);
        continue;
      }
      const parts = pieces(vertsOf(a.elements), false);
      parts.forEach((p, k) => objects.push({ kind: 'line', name: parts.length > 1 ? `${name} ${k + 1}` : name, layer: 'FP-ALIGNMENT', ...p }));
      notes.push(`${name} ${a.spirals ? 'has spirals' : 'has a shape'} First Pass alignments cannot have, so it came in as a polyline on its true line.`);
    }
    if (points) objects.push(...pointObjects(R.points));
    if (lines) for (const l of R.lines) { const v = vertsOf(l.elements), shut = v.length > 3 && Math.hypot(v[0].x - v[v.length - 1].x, v[0].y - v[v.length - 1].y) < 0.01, parts = pieces(v, shut), name = nameFrom(l.name, l.what === 'parcel' ? 'Parcel' : 'Feature line'); parts.forEach((p, k) => objects.push({ kind: 'line', name: parts.length > 1 ? `${name} ${k + 1}` : name, ...p })); }
    const left = Object.entries(R.left);
    if (left.length) notes.push(`Not read: ${listing(left.map(([k, n]) => `${whole(n)} ${k}`))}.`);
    return objects.length ? { ok: true, objects, layers: [], notes } : { ok: false, error: notes.length ? notes.join(' ') : 'Nothing in the file was chosen.' };
  }

  function takePoints({ points = true, surface = false, surfaceName = '', ground = true, near = null, reach = null }) {
    const rows = file.data.rows, objects = [], notes = [];
    if (surface) {
      const shots = rows.filter((p) => level(p.z) !== null), name = nameFrom(surfaceName, 'Surface'), pts = new Float64Array(shots.length * 3);
      if (shots.length < 3) return { ok: false, error: `A surface needs at least 3 points with an elevation; the file has ${shots.length}.` };
      shots.forEach((p, i) => { pts[i * 3] = p.x; pts[i * 3 + 1] = p.y; pts[i * 3 + 2] = p.z; });
      const r = fitSurface({ pts, tris: null }, { near, reach: reach || Infinity, most: KEEP });
      if (!r.ok) return { ok: false, error: r.error };
      // Without triangles in the file the surface runs over everything between its points.
      objects.push({ kind: 'surface', name, points: r.points, ...(reach && r.boundary ? { boundary: r.boundary } : {}), use: ground ? 'ground' : 'other' });
      notes.push(surfaceWords(name, r));
    }
    if (points) objects.push(...pointObjects(rows));
    return objects.length ? { ok: true, objects, layers: [], notes } : { ok: false, error: 'Choose points, a surface or both.' };
  }

  function takeDxf({ how = 'insert', layers = null }) {
    const S = file.sheet, want = layers ? new Set(layers.map((l) => l.toUpperCase())) : null, inn = (i) => !want || want.has(S.layers[i].name.toUpperCase());
    if (how === 'attach') return { ok: true, objects: [], layers: [], notes: [], sheet: { ...S, layers: S.layers.map((l, i) => ({ ...l, on: inn(i) && (want ? true : l.on) })) } };
    const objects = [], notes = [], used = new Map(), known = layersOf(null);
    let long = 0, faint = 0;
    const on = (i) => { if (!used.has(i)) { const name = S.layers[i].name.replace(/[<>/\\":;?*|=`,]/g, '-').replace(/\s+/g, ' ').trim().slice(0, LAYER_LIMITS.nameMax) || 'Layer'; used.set(i, name); } return used.get(i); };
    for (let i = 0; i < pathCount(S); i++) {
      const layer = S.p[i * 5 + 2], flags = S.p[i * 5 + 3];
      if (!inn(layer)) continue;
      const v = lifted(vertsAt(S, i)), at = on(layer);
      if (flags & NODE) { objects.push({ kind: 'point', layer: at, at: { x: r3(v[0].x), y: r3(v[0].y), z: level(v[0].z) } }); continue; }
      if (flags & FAINT) faint++;
      const round = roundOf(v, (flags & CLOSED) > 0);
      if (round) { objects.push({ ...round, layer: at }); continue; }
      const parts = pieces(v, (flags & CLOSED) > 0);
      if (parts.length > 1) long++;
      for (const p of parts) objects.push({ kind: 'line', layer: at, ...p });
    }
    for (const t of S.texts) {
      if (!inn(t.layer)) continue;
      const h = Math.max(HEIGHTS.min, Math.min(HEIGHTS.max, t.h)), top = textBox(t)[3], a = t.rot * DEG, words = t.lines.join('\n').slice(0, TEXT_MAX);
      objects.push({ kind: 'text', layer: on(t.layer), at: { x: r3(top.x + h * Math.sin(a)), y: r3(top.y - h * Math.cos(a)), z: t.z ? level(t.z) : null }, text: words, height: r3(h), rotation: Math.round((((t.rot % 360) + 360) % 360) * 1000) / 1000 });
    }
    if (long) notes.push(`${plural(long, 'long polyline')} came in as pieces of ${whole(LINE_MAX)} points.`);
    if (faint) notes.push(`${plural(faint, 'hatch', 'hatches')} came in as ${faint === 1 ? 'its outline' : 'their outlines'}.`);
    const mine = [...used].map(([i, name]) => ({ name, color: Math.min(255, S.layers[i].aci || 7) })).filter((l, k, all) => !known.some((x) => sameName(x.name, l.name)) && all.findIndex((x) => sameName(x.name, l.name)) === k);
    return objects.length ? { ok: true, objects, layers: mine, notes } : { ok: false, error: 'There is nothing on the layers chosen.' };
  }

  return { read, take, end() { file = null; } };
}

/** An arc or a whole circle kept as a polyline's bulges, as the drawing's own arc or circle; null for anything else. */
function roundOf(v, closed) {
  if (v.length > 3 || !v[0].bulge) return null;
  if (closed) {
    if (v.length !== 2 || Math.abs(Math.abs(v[0].bulge) - 1) > 1e-6 || Math.abs(v[1].bulge - v[0].bulge) > 1e-6) return null;
    return { kind: 'circle', center: { x: r3((v[0].x + v[1].x) / 2), y: r3((v[0].y + v[1].y) / 2), z: level(v[0].z) }, radius: r3(Math.hypot(v[1].x - v[0].x, v[1].y - v[0].y) / 2) };
  }
  const arcs = v.slice(0, -1).map((p, i) => bulgeArc(p, v[i + 1], p.bulge));
  if (arcs.some((a) => !a) || (arcs.length === 2 && (Math.hypot(arcs[0].c.x - arcs[1].c.x, arcs[0].c.y - arcs[1].c.y) > 0.01 || Math.abs(arcs[0].r - arcs[1].r) > 0.01))) return null;
  return { kind: 'arc', ...arcFields({ ...arcs[0], sweep: arcs.reduce((s, a) => s + a.sweep, 0) }) };
}
