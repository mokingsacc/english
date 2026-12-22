// Point files (public/js/engine/import/points-file.js): the order of the columns and what stands between them are found
// from the values, in state plane and in local coordinates, with and without point numbers; headers, comments, quotes,
// missing elevations and lines that hold no point; and a format told instead of found.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readPoints, POINT_FORMATS, formatLabel } from '../../public/js/engine/import/points-file.js';
import { rng } from './helpers.mjs';

const near = { x: 6638900, y: 1987300 };
/** Survey shots about the roundabout, written in a format. */
function written(format, d, { n = 60, seed = 1, x0 = near.x, y0 = near.y, words = ['EP', 'TC', 'GB, top', 'CL'] } = {}) {
  const r = rng(seed), rows = [];
  for (let i = 0; i < n; i++) rows.push({ P: String(100 + i), N: (y0 + r() * 900 - 450).toFixed(3), E: (x0 + r() * 900 - 450).toFixed(3), Z: (310 + r() * 9).toFixed(2), D: words[i % words.length] });
  return { rows, text: rows.map((q) => [...format].map((c) => (c === 'D' && d === ' ' ? q[c].replace(/,/g, '') : q[c])).join(d)).join('\r\n') };
}

test('every format is found from its values, whatever stands between them', () => {
  for (const id of POINT_FORMATS) for (const d of [',', '\t', ' ']) {
    const w = written(id, d), got = readPoints(w.text, { near });
    assert.ok(got.ok, `${id}: ${got.error}`);
    assert.equal(got.format, id, `${JSON.stringify(d)} ${got.formats.slice(0, 3).map((f) => f.id)}`);
    assert.equal(got.delimiter, d);
    assert.equal(got.rows.length, 60);
    const [a, b] = [got.rows[7], w.rows[7]];
    assert.deepEqual([a.x, a.y], [Number(b.E), Number(b.N)]);
    assert.equal(a.z, id.includes('Z') ? Number(b.Z) : null);
    assert.equal(a.number, id.includes('P') ? b.P : null);
    if (id.includes('D')) assert.equal(got.rows[2].description, d === ' ' ? 'GB top' : 'GB, top');
    assert.deepEqual(got.skipped, []);
  }
});

test('a site elsewhere in the state is told by its size, and local coordinates are taken northing first', () => {
  assert.equal(readPoints(written('PENZD', ',', { x0: 6250000, y0: 2100000 }).text, { near }).format, 'PENZD');
  assert.equal(readPoints(written('PNEZD', ',', { x0: 6250000, y0: 2100000 }).text, { near }).format, 'PNEZD');
  assert.equal(readPoints(written('PNEZD', ',', { x0: 5000, y0: 10000 }).text, { near }).format, 'PNEZD');
  assert.equal(readPoints(written('NEZ', ' ', { x0: 5000, y0: 10000 }).text).format, 'NEZ');
});

test('column names, comments, quotes, blank lines and lines without a point', () => {
  const got = readPoints(`\ufeffPoint,Northing,Easting,Elevation,Description
# from the July survey

1,1987310.5,6638890.25,314.21,"EP, left"
2,1987320.5,6638891.25,,TC
CP-3,1987330.5,6638892.25,-99999,"5/8"" rebar"
nothing here
4,1987340.5,6638893.25,314.6
`, { near });
  assert.ok(got.ok, got.error);
  assert.equal(got.header, 'Point,Northing,Easting,Elevation,Description');
  assert.deepEqual(got.rows.map((r) => [r.number, r.z, r.description]), [['1', 314.21, 'EP, left'], ['2', null, 'TC'], ['CP-3', null, '5/8" rebar'], ['4', 314.6, '']]);
  assert.deepEqual(got.skipped.map((s) => [s.line, s.text]), [[7, 'nothing here']]);
});

test('a format told is used, and one that does not fit is refused in a plain sentence', () => {
  const w = written('PNEZD', ',');
  const got = readPoints(w.text, { near, format: 'PENZD' });
  assert.equal(got.rows[0].x, Number(w.rows[0].N), 'as she told it');
  assert.equal(formatLabel('PNEZD', ','), 'PNEZD (comma delimited)');
  assert.ok(got.formats.some((f) => f.label === 'PNEZD (comma delimited)'));
  for (const text of ['', '\n\n', '# only a comment']) assert.match(readPoints(text).error, /no points/);
  assert.match(readPoints('hello\nthere,you').error, /northing and an easting/);
});
