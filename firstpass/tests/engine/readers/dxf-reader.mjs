// An independent DXF reader for the tests, written apart from the writer and its checker (public/js/engine/export/dxf.js)
// and sharing no code with them: it walks the group code and value lines of an ASCII DXF and gives back the header
// variables, the table records, the blocks and the entities, with each POLYLINE's VERTEX entities and its SEQEND
// gathered under it. It knows the DXF reference's meaning of each group code it reads (10/20/30 a point, 11/21/31 the
// second, 38 a light polyline's elevation, 42 a bulge, 70 flags, 330 the owner, 100 a subclass marker) and nothing of how
// the writer works. It throws on anything malformed, so a test that reads a file also proves it can be read.
//
//   readDxf(text) -> { lineEnding, sectionNames, header: { $NAME: { code: value } }, tables: { NAME: [record] },
//                      tableCounts: { NAME: the count its TABLE gives }, blocks: [block], entities: [entity],
//                      objects: [object], seed: $HANDSEED as a number, pairs }
//   entity: { type, handle, owner, layer, markers: [100 values], raw: [[code, value]], ...what its type holds }
//     LINE { a: [x, y, z], b }  ARC { c, r, start, end }  TEXT { at, height, text }  POINT { at }
//     LWPOLYLINE { count, flags, closed, elevation (0 when not given), hasElevation, verts: [{ x, y, bulge }] }
//     POLYLINE { flags, closed, is3d, verts: [VERTEX entity with at and flags], seqend: SEQEND entity }
//     3DFACE { corners: [[x, y, z] x 4], edgeFlags }

const num = (v, what) => {
  const n = Number(v);
  if (typeof v !== 'string' || v.trim() === '' || !Number.isFinite(n)) throw new Error(`${what}: "${v}" is not a number`);
  return n;
};

/** The pairs of a DXF text: [[code, value]]. */
function pairsOf(text) {
  const crlf = text.includes('\r\n');
  const lines = text.split(crlf ? '\r\n' : '\n');
  if (lines[lines.length - 1] !== '') throw new Error('the last line is not ended');
  lines.pop();
  if (lines.length % 2 !== 0) throw new Error('an odd number of lines');
  const out = [];
  for (let k = 0; k < lines.length; k += 2) {
    if (!/^ *-?\d+$/.test(lines[k])) throw new Error(`line ${k + 1} is not a group code: "${lines[k]}"`);
    out.push([parseInt(lines[k], 10), lines[k + 1]]);
  }
  return { pairs: out, lineEnding: crlf ? 'CRLF' : 'LF' };
}

/** Splits a run of pairs into records, each starting at a code 0. */
function records(pairs) {
  const out = [];
  for (const [c, v] of pairs) {
    if (c === 0) out.push({ type: v, raw: [] });
    else if (!out.length) throw new Error(`a group code ${c} before any record`);
    else out[out.length - 1].raw.push([c, v]);
  }
  return out;
}

const first = (raw, code) => { for (const [c, v] of raw) if (c === code) return v; return undefined; };
const all = (raw, code) => raw.filter(([c]) => c === code).map(([, v]) => v);
const point = (raw, xCode, what) => [num(first(raw, xCode), `${what} x`), num(first(raw, xCode + 10), `${what} y`), num(first(raw, xCode + 20) ?? '0', `${what} z`)];

/** One entity record made readable. */
function entityOf(rec) {
  const e = { type: rec.type, handle: first(rec.raw, 5), owner: first(rec.raw, 330), layer: first(rec.raw, 8), markers: all(rec.raw, 100), raw: rec.raw };
  switch (rec.type) {
    case 'LINE': e.a = point(rec.raw, 10, 'line start'); e.b = point(rec.raw, 11, 'line end'); break;
    case 'ARC': e.c = point(rec.raw, 10, 'arc center'); e.r = num(first(rec.raw, 40), 'radius'); e.start = num(first(rec.raw, 50), 'start'); e.end = num(first(rec.raw, 51), 'end'); break;
    case 'CIRCLE': e.c = point(rec.raw, 10, 'circle center'); e.r = num(first(rec.raw, 40), 'radius'); break;
    case 'TEXT': e.rotation = num(first(rec.raw, 50) ?? '0', 'rotation'); e.at = point(rec.raw, 10, 'text'); e.height = num(first(rec.raw, 40), 'height'); e.text = first(rec.raw, 1); break;
    case 'POINT': e.at = point(rec.raw, 10, 'point'); break;
    case 'VERTEX': e.at = point(rec.raw, 10, 'vertex'); e.flags = num(first(rec.raw, 70) ?? '0', 'vertex flags'); break;
    case '3DFACE':
      e.corners = [0, 1, 2, 3].map((k) => point(rec.raw, 10 + k, `face corner ${k + 1}`));
      e.edgeFlags = num(first(rec.raw, 70) ?? '0', 'edge flags');
      break;
    case 'LWPOLYLINE': {
      e.count = num(first(rec.raw, 90), 'vertex count');
      e.flags = num(first(rec.raw, 70) ?? '0', 'flags');
      e.closed = (e.flags & 1) === 1;
      e.hasElevation = first(rec.raw, 38) !== undefined;
      e.elevation = e.hasElevation ? num(first(rec.raw, 38), 'elevation') : 0;
      e.verts = [];
      for (const [c, v] of rec.raw) {
        if (c === 10) e.verts.push({ x: num(v, 'vertex x'), y: NaN, bulge: 0 });
        else if (c === 20) e.verts[e.verts.length - 1].y = num(v, 'vertex y');
        else if (c === 42) e.verts[e.verts.length - 1].bulge = num(v, 'bulge');
      }
      if (e.verts.length !== e.count) throw new Error(`a light polyline says ${e.count} vertices and has ${e.verts.length}`);
      break;
    }
    case 'POLYLINE':
      e.flags = num(first(rec.raw, 70) ?? '0', 'polyline flags');
      e.closed = (e.flags & 1) === 1;
      e.is3d = (e.flags & 8) === 8;
      e.verts = [];
      break;
    default: break;
  }
  return e;
}

/** Reads a DXF text. See the head of this file. */
export function readDxf(text) {
  const { pairs, lineEnding } = pairsOf(String(text));
  const sections = {};
  let name = null, body = null;
  for (let k = 0; k < pairs.length; k++) {
    const [c, v] = pairs[k];
    if (name === null) {
      if (c === 0 && v === 'EOF') { if (k !== pairs.length - 1) throw new Error('something after EOF'); break; }
      if (c !== 0 || v !== 'SECTION') throw new Error(`expected a SECTION, found ${c} ${v}`);
      const [c2, v2] = pairs[++k];
      if (c2 !== 2) throw new Error('a section with no name');
      if (sections[v2]) throw new Error(`the section ${v2} twice`);
      name = v2; body = [];
      continue;
    }
    if (c === 0 && v === 'ENDSEC') { sections[name] = body; name = null; continue; }
    body.push([c, v]);
  }
  if (name !== null) throw new Error(`the section ${name} is not ended`);
  if (!pairs.length || pairs[pairs.length - 1][1] !== 'EOF') throw new Error('no EOF');

  // HEADER: $NAME then its codes.
  const header = {};
  let cur = null;
  for (const [c, v] of sections.HEADER || []) {
    if (c === 9) { cur = {}; header[v] = cur; } else if (cur) cur[c] = v;
  }

  // TABLES: TABLE <name> ... records ... ENDTAB.
  const tables = {};
  const tableHandles = [], tableCounts = {};
  let table = null;
  for (const rec of records(sections.TABLES || [])) {
    if (rec.type === 'TABLE') {
      table = first(rec.raw, 2);
      tables[table] = [];
      tableHandles.push(first(rec.raw, 5));
      tableCounts[table] = Number(first(rec.raw, 70));
      continue;
    }
    if (rec.type === 'ENDTAB') { table = null; continue; }
    if (!table) throw new Error(`a ${rec.type} record outside a table`);
    tables[table].push({ type: rec.type, handle: first(rec.raw, 5) ?? first(rec.raw, 105), owner: first(rec.raw, 330), name: first(rec.raw, 2), color: first(rec.raw, 62), linetype: first(rec.raw, 6), raw: rec.raw });
  }

  const blocks = records(sections.BLOCKS || []).map((r) => ({ type: r.type, handle: first(r.raw, 5), owner: first(r.raw, 330), name: first(r.raw, 2), raw: r.raw }));

  // ENTITIES: a POLYLINE takes the VERTEX entities after it and ends at its SEQEND.
  const entities = [];
  let poly = null;
  for (const rec of records(sections.ENTITIES || [])) {
    const e = entityOf(rec);
    if (e.type === 'VERTEX') {
      if (!poly) throw new Error('a VERTEX outside a POLYLINE');
      poly.verts.push(e);
      continue;
    }
    if (e.type === 'SEQEND') {
      if (!poly) throw new Error('a SEQEND outside a POLYLINE');
      poly.seqend = e;
      poly = null;
      continue;
    }
    if (poly) throw new Error('a POLYLINE without its SEQEND');
    entities.push(e);
    if (e.type === 'POLYLINE') poly = e;
  }
  if (poly) throw new Error('the last POLYLINE has no SEQEND');

  const objects = records(sections.OBJECTS || []).map((r) => ({ type: r.type, handle: first(r.raw, 5), owner: first(r.raw, 330), raw: r.raw }));
  const seed = header.$HANDSEED ? parseInt(header.$HANDSEED[5], 16) : null;
  return { lineEnding, sectionNames: Object.keys(sections), header, tables, tableHandles, tableCounts, blocks, entities, objects, seed, pairs };
}

/** Every handle in a read file (tables, records, blocks, entities with their vertices and SEQENDs, objects), in order. */
export function handlesOf(d) {
  const out = d.tableHandles.filter(Boolean);
  for (const recs of Object.values(d.tables)) for (const r of recs) if (r.handle) out.push(r.handle);
  for (const b of d.blocks) if (b.handle) out.push(b.handle);
  for (const e of d.entities) {
    out.push(e.handle);
    if (e.type === 'POLYLINE') { for (const v of e.verts) out.push(v.handle); out.push(e.seqend.handle); }
  }
  for (const o of d.objects) if (o.handle) out.push(o.handle);
  return out;
}
