// Drawing files (public/js/engine/import/dxf-file.js, sheet.js, proxy.js). A drawing with one of every entity, made by an outside
// library, comes to the lengths, boxes and texts that library works out itself; the pictures Civil 3D objects keep of themselves
// are drawn; colors, layers that are off, paper space, hidden entities, blocks in blocks, references to other drawings, wrong
// units and files that are something else.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readDxfFile, unitScale, mtextLines, plainText } from '../../public/js/engine/import/dxf-file.js';
import { vertsAt, pathCount, shifted, textBox, CLOSED, FILLED, NODE, PEN } from '../../public/js/engine/import/sheet.js';
import { flatten } from '../../public/js/engine/curves.js';
import { toDxf } from '../../public/js/engine/export/dxf.js';
import { defaultRoundabout } from '../../public/js/engine/roundabout/model.js';
import { evaluate } from '../../public/js/engine/index.js';

const near = (a, b, tol, words = '') => assert.ok(Math.abs(a - b) <= tol, `${words} ${a} is not ${b}`);
const X = 6638900, Y = 1987300;
/** A small drawing: tables, blocks and entities given as lists of codes and values. */
const pairs = (list) => list.map((v, i) => (i % 2 ? String(v) : String(v).padStart(3))).join('\n');
const dxf = ({ header = [9, '$ACADVER', 1, 'AC1032', 9, '$INSUNITS', 70, 2], layers = [], blocks = [], entities = [] }) => `${pairs([0, 'SECTION', 2, 'HEADER', ...header, 0, 'ENDSEC',
  0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, layers.length, ...layers.flatMap(([name, c, f = 0, rgb]) => [0, 'LAYER', 100, 'AcDbLayerTableRecord', 2, name, 70, f, 62, c, ...(rgb === undefined ? [] : [420, rgb]), 6, 'Continuous']), 0, 'ENDTAB', 0, 'ENDSEC',
  0, 'SECTION', 2, 'BLOCKS', ...blocks.flatMap(([name, list, o = []]) => [0, 'BLOCK', 8, '0', 2, name, 70, 0, 10, 0, 20, 0, 30, 0, 3, name, ...o, ...list.flat(), 0, 'ENDBLK', 8, '0']), 0, 'ENDSEC',
  0, 'SECTION', 2, 'ENTITIES', ...entities.flat(), 0, 'ENDSEC', 0, 'SECTION', 2, 'OBJECTS', 0, 'DICTIONARY', 0, 'ENDSEC', 0, 'EOF'])}\n`;
const line = (layer, x0, y0, x1, y1, more = []) => [0, 'LINE', 8, layer, ...more, 10, X + x0, 20, Y + y0, 30, 0, 11, X + x1, 21, Y + y1, 31, 0];
const layerOfPath = (s, i) => s.layers[s.p[i * 5 + 2]].name, flagsOf = (s, i) => s.p[i * 5 + 3], colorOf = (s, i) => s.p[i * 5 + 4];

test('one of every entity: lengths, boxes and texts as an outside library works them out', () => {
  const r = readDxfFile(fs.readFileSync(new URL('./fixtures/one-of-each.dxf', import.meta.url), 'utf8')), S = r.sheet;
  const want = JSON.parse(fs.readFileSync(new URL('./fixtures/one-of-each.json', import.meta.url), 'utf8'));
  assert.ok(r.ok, r.error);
  assert.deepEqual([r.version, r.units.name, r.unread, r.civil.n], ['AC1032', 'feet', {}, 0]);
  // The library draws arrowheads on leaders and widens dimension ticks, which are not lines of the drawing; and a block turned
  // inside a block stretched one way it only comes near (worked out by hand below).
  const apart = { LEADER: 0.5, MLEADER: 6, DIMENSION: 0.6 };
  for (const [name, w] of Object.entries(want)) {
    if (name === 'INSERT-UNEVEN') continue;
    let length = 0;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pathCount(S); i++) {
      if (layerOfPath(S, i) !== name || flagsOf(S, i) & NODE) continue;
      const closed = (flagsOf(S, i) & CLOSED) > 0, v = flatten(vertsAt(S, i), closed).pts;
      for (let k = 0; k < (closed ? v.length : v.length - 1); k++) length += Math.hypot(v[(k + 1) % v.length].x - v[k].x, v[(k + 1) % v.length].y - v[k].y);
      for (const q of v) { box[0] = Math.min(box[0], q.x); box[1] = Math.min(box[1], q.y); box[2] = Math.max(box[2], q.x); box[3] = Math.max(box[3], q.y); }
    }
    if (w.length !== null) near(length, w.length, apart[name] || 0.0015 * w.length + 0.01, `${name} length`);
    if (w.box) w.box.forEach((v, k) => near(box[k], v, 0.02, `${name} box`));
    const texts = S.texts.filter((t) => S.layers[t.layer].name === name);
    assert.equal(texts.length, w.texts.length, name);
    // A mirrored block's words are kept readable, so they start where the library's end.
    if (name !== 'INSERT-MIRROR') texts.forEach((t, k) => [t.x, t.y, t.rot, t.h].forEach((v, q) => near(v, w.texts[k][q], 0.01, `${name} text`)));
  }
  // The block stretched one way, by hand: (0, 0) and (10, 0) less the base point (5, 5), doubled, turned 30 degrees, moved 20 ft, stretched 3 to 1, turned 20 degrees.
  const [a, b] = vertsAt(S, [...Array(pathCount(S)).keys()].find((i) => layerOfPath(S, i) === 'INSERT-UNEVEN'));
  [[a.x, X + 50.735], [a.y, Y + 3.929], [b.x, X + 96.143], [b.y, Y + 31.098]].forEach(([p, q]) => near(p, q, 0.001));
});

test('colors by layer, by block and their own; layers that are off or frozen; hidden entities and paper space stay out', () => {
  const r = readDxfFile(dxf({
    layers: [['0', 7], ['CURB', 1], ['OFF', -3], ['FROZEN', 4, 1], ['TRUE', 7, 0, 0x336699]],
    blocks: [['B', [line('0', 0, 0, 1, 0), line('CURB', 0, 0, 2, 0), line('0', 0, 0, 3, 0, [62, 0])]]],
    entities: [line('CURB', 0, 0, 10, 0), line('CURB', 0, 0, 20, 0, [62, 3]), line('TRUE', 0, 0, 30, 0), line('OFF', 0, 0, 40, 0), line('FROZEN', 0, 0, 50, 0), line('CURB', 0, 0, 60, 0, [420, 0x010203]),
      line('CURB', 0, 0, 70, 0, [60, 1]), line('CURB', 0, 0, 80, 0, [67, 1]), [0, 'INSERT', 8, 'TRUE', 62, 5, 2, 'B', 10, 0, 20, 0, 30, 0]],
  })), S = r.sheet;
  const got = [...Array(pathCount(S)).keys()].map((i) => { const [a, b] = vertsAt(S, i); return [Math.round(b.x - a.x), layerOfPath(S, i), colorOf(S, i)]; });
  assert.deepEqual(got, [[10, 'CURB', 0xff0000], [20, 'CURB', 0x00ff00], [30, 'TRUE', 0x336699], [40, 'OFF', 0x00ff00], [50, 'FROZEN', 0x00ffff], [60, 'CURB', 0x010203],
    [1, 'TRUE', 0x336699], [2, 'CURB', 0xff0000], [3, 'TRUE', 0x0000ff]]);
  assert.deepEqual(S.layers.map((l) => [l.name, l.on, l.n, l.color]), [['0', true, 0, PEN], ['CURB', true, 4, 0xff0000], ['OFF', false, 1, 0x00ff00], ['FROZEN', false, 1, 0x00ffff], ['TRUE', true, 3, 0x336699]]);
});

/** The records of a Civil 3D object's own picture, as bytes in lines of hexadecimal. */
function picture(records) {
  const b = [], u32 = (v) => { const d = new DataView(new ArrayBuffer(4)); d.setUint32(0, v >>> 0, true); return [...new Uint8Array(d.buffer)]; }, f64 = (...v) => v.flatMap((x) => { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, x, true); return [...new Uint8Array(d.buffer)]; });
  const str = (s, wide) => { const o = [...s, '\0'].flatMap((c) => (wide ? [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8] : [c.charCodeAt(0)])); while (o.length % 4) o.push(0); return o; };
  for (const [type, ...v] of records) { const body = v.flatMap((x) => (typeof x === 'string' ? str(x, type === 36 || type === 38) : Array.isArray(x) ? f64(...x) : u32(x))); b.push(...u32(body.length + 8), ...u32(type), ...body); }
  const all = [...u32(b.length + 8), ...u32(records.length), ...b], out = [160, all.length];
  for (let i = 0; i < all.length; i += 127) out.push(310, all.slice(i, i + 127).map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join(''));
  return out;
}

test('the picture a Civil 3D object keeps of itself is drawn, with its colors, layers, arcs, words and moves', () => {
  const pic = picture([[16, 1], [22, 0xc3000001], [6, 3, [X, Y, 0], [X + 50, Y, 0], [X + 50, Y + 20, 0]], [22, 0xc2102030],
    [4, [X, Y, 0], [30], [0, 0, 1], [1, 0, 0], [Math.PI / 2], 0], [16, 2], [14, 256], [2, [X + 5, Y + 5, 0], [7], [0, 0, 1]],
    [36, [X + 1, Y + 2, 0], [0, 0, 1], [0, 1, 0], [2.5, 1, 0], '10+00 °'], [38, [X + 3, Y + 4, 0], [0, 0, 1], [1, 0, 0], 'CL', -1, 1, [3, 1, 0, 1], 0, 0, 0, 0, 0, 0, 0, 0, 0, 'Arial', '', ''],
    [29, [0, -1, 0, X, 1, 0, 0, Y, 0, 0, 1, 5, 0, 0, 0, 1]], [32, 2, [10, 0, 0], [20, 0, 0], [0, 0, 1]], [31], [9, 4, [X, Y, 1], [X + 9, Y, 2], [X + 9, Y + 9, 3], [X, Y + 9, 4], 8, 3, 0, 1, 2, 3, 0, 2, 3, 0, 0], [77, 5]]);
  const r = readDxfFile(dxf({ layers: [['0', 7], ['C-ROAD', 2], ['C-TEXT', 4]], entities: [[0, 'AECC_ALIGNMENT', 5, '1A', 100, 'AcDbEntity', 8, 'C-ROAD', ...pic, 100, 'AeccDbAlignment', 90, 3], [0, 'AECC_TIN_SURFACE', 5, '1B', 8, 'C-ROAD', 100, 'AeccDbSurface']] })), S = r.sheet;
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.civil, { n: 2, shown: 1, names: { AECC_ALIGNMENT: 1, AECC_TIN_SURFACE: 1 } });
  const got = [...Array(pathCount(S)).keys()].map((i) => [layerOfPath(S, i), colorOf(S, i), flagsOf(S, i), vertsAt(S, i).map((v) => [Math.round((v.x - X) * 1000) / 1000, Math.round((v.y - Y) * 1000) / 1000, v.z, ...(v.bulge ? [Math.round(v.bulge * 1e6) / 1e6] : [])])]);
  assert.deepEqual(got, [
    ['C-ROAD', 0xff0000, 0, [[0, 0, 0], [50, 0, 0], [50, 20, 0]]],
    ['C-ROAD', 0x102030, 0, [[30, 0, 0, 0.414214], [0, 30, 0]]],
    ['C-TEXT', 0x00ffff, CLOSED, [[12, 5, 0, 1], [-2, 5, 0, 1]]],
    ['C-TEXT', 0x00ffff, 0, [[0, 10, 5], [0, 20, 5]]],
    ['C-TEXT', 0x00ffff, CLOSED, [[0, 0, 1], [9, 0, 2], [9, 9, 3]]], ['C-TEXT', 0x00ffff, CLOSED, [[0, 0, 1], [9, 9, 3], [0, 9, 4]]]]);
  assert.deepEqual(S.texts.map((t) => [t.lines, t.x - X, t.y - Y, Math.round(t.rot), t.h]), [[['10+00 °'], 1, 2, 90, 2.5], [['CL'], 3, 4, 0, 3]]);
});

test('a drawing of Civil 3D objects with no pictures, references to other drawings, and files of another sort', () => {
  const bare = readDxfFile(dxf({ entities: [[0, 'AECC_ALIGNMENT', 8, '0', 100, 'AeccDbAlignment']] }));
  assert.match(bare.error, /application menu, Export, DXF/);
  const text = dxf({ blocks: [['C-BASE', [], [1, 'P:\\Job\\C-BASE.dwg']]], entities: [line('0', 0, 0, 5, 5)] }).replace(/C-BASE\n 70\n0/, 'C-BASE\n 70\n4');
  assert.deepEqual(readDxfFile(text).xrefs, ['C-BASE.dwg']);
  assert.match(readDxfFile('AC1032\u0000\u0000binary').error, /not a DXF/);
  assert.match(readDxfFile('AutoCAD Binary DXF\r\n\u001a\u0000').error, /binary DXF/);
  assert.match(readDxfFile(dxf({})).error, /nothing in model space/);
  assert.ok(readDxfFile(`999\nmade by a program\n${dxf({ entities: [line('0', 0, 0, 5, 5)] })}`).ok);
  assert.ok(readDxfFile(dxf({ entities: [line('0', 0, 0, 5, 5)] }).replaceAll('\n', '\r\n')).ok);
});

test('what is not read is counted by its name', () => {
  const r = readDxfFile(dxf({ entities: [line('0', 0, 0, 5, 5), [0, 'IMAGE', 8, '0'], [0, 'OLE2FRAME', 8, '0'], [0, '3DSOLID', 8, '0'], [0, 'VIEWPORT', 8, '0'], [0, 'HELIXOID', 8, '0']] }));
  assert.deepEqual(r.unread, { pictures: 2, '3D solids': 1, 'HELIXOID objects': 1 });
});

test('the unit: where the drawing lies counts before what the file says', () => {
  const box = (x, y) => ({ x0: x - 100, x1: x + 100, y0: y - 100, y1: y + 100 }), feet = { name: 'feet', k: 1 }, inches = { name: 'inches', k: 1 / 12 }, meters = { name: 'meters', k: 3937 / 1200 };
  assert.equal(unitScale(inches, box(X, Y)).k, 1);
  assert.match(unitScale(inches, box(X, Y)).note, /taken as feet/);
  near(unitScale(feet, box(X * 1200 / 3937, Y * 1200 / 3937)).k, 3937 / 1200, 1e-12);
  assert.deepEqual(unitScale(feet, box(500, 500)), { k: 1, note: null });
  near(unitScale(meters, box(500, 500)).k, 3937 / 1200, 1e-12);
  assert.equal(unitScale(meters, box(5000, 5000), { x: 5100, y: 5050 }).k, 1);
});

test('words lose the codes of the file and keep what they say', () => {
  assert.deepEqual(mtextLines('{\\fArial|b0|i0;Main \\H2.5x;St}\\PR=\\S1/2; \\L12\\l%%d \\{a\\\\b\\}\\~c^Id'), ['Main St', 'R=1/2 12° {a\\b} c d']);
  assert.equal(plainText('%%c12 90%%d %%uA%%u \\U+00B1 5%%%'), 'Ø12 90° A ± 5%');
});

test('a drawing moves, turns and scales as one, its texts with it', () => {
  const r = readDxfFile(dxf({ entities: [line('0', 0, 0, 10, 0), [0, 'TEXT', 8, '0', 10, X, 20, Y, 30, 0, 40, 2, 1, 'Hi']] })), S = shifted(shifted(r.sheet, { dx: -X, dy: -Y }), { k: 2, turn: 90, dx: 100, dz: 3 });
  const [a, b] = vertsAt(S, 0);
  [[a.x, 100], [a.y, 0], [b.x, 100], [b.y, 20], [b.z, 3]].forEach(([p, q]) => near(p, q, 1e-6));
  assert.deepEqual([S.texts[0].h, S.texts[0].rot], [4, 90]);
  const box = textBox({ x: 0, y: 0, h: 2, rot: 0, lines: ['abcd'], ax: 1, ay: 0, w: 1 });
  assert.deepEqual(box.map((p) => [p.x, p.y]), [[-6, 0], [0, 0], [0, 2], [-6, 2]]);
});

test('First Pass reads its own drawing back: every layer of the roundabout, its arcs as arcs', () => {
  const round = defaultRoundabout(), result = evaluate(round, {}, { trucks: false });
  const r = readDxfFile(toDxf(result, { name: 'Read back', epsg: 2226, date: '2026-12-22', option: { id: 'A', name: 'Option A' }, objects: [] })), S = r.sheet;
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.unread, {});
  const circle = [...Array(pathCount(S)).keys()].find((i) => layerOfPath(S, i) === 'FP-INSCRIBED'), v = vertsAt(S, circle);
  near(Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y), round.icd ?? round.diameter ?? 130, 0.01);
  assert.ok(S.layers.filter((l) => l.n).length > 8);
  assert.ok(!(flagsOf(S, circle) & FILLED));
});
