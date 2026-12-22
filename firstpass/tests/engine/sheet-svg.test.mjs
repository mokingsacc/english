// An attached drawing on the printed sheet (public/js/engine/export/sheet-svg.js): each line where it lies at the sheet's scale, in
// gray under the design, arcs as arcs, what is off the paper or off left out, and no more of it than a page can hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetSvg } from '../../public/js/engine/export/sheet-svg.js';
import { planSvg } from '../../public/js/engine/export/svg.js';
import { createSheetIndex } from '../../public/js/engine/import/sheet-index.js';
import { readDxfFile } from '../../public/js/engine/import/dxf-file.js';
import { evaluate } from '../../public/js/engine/index.js';
import { sampleProject } from '../../public/js/app/sample.js';
import { dxfText, entity } from '../site-files.mjs';

const round = sampleProject().options[0].round, C = round.center, near = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const attach = (entities, layers = [['A', 1], ['B', 3]]) => { const sheet = readDxfFile(dxfText({ layers, entities })).sheet; return { sheet, index: createSheetIndex(sheet), shown: (i) => sheet.layers[i].on }; };
// 100 ft to an inch, the paper's middle at the circle's center: one SVG unit to a foot.
const view = { box: { x0: C.x - 500, x1: C.x + 500, y0: C.y - 300, y1: C.y + 300 }, X: (x) => x - C.x + 500, Y: (y) => 300 - (y - C.y), k: 1 };
const paths = (svg) => [...svg.matchAll(/<path d="([^"]*)"/g)].flatMap((m) => m[1].split(/(?=M)/)).filter(Boolean);

test('lines, arcs and words land where they lie, and what is outside the paper or on a layer that is off does not', () => {
  const a = attach([entity('LINE', 'A', 10, C.x + 10, 20, C.y + 20, 11, C.x + 110, 21, C.y + 20), entity('ARC', 'A', 10, C.x, 20, C.y, 40, 50, 50, 0, 51, 90),
    entity('LINE', 'A', 10, C.x + 5000, 20, C.y, 11, C.x + 5100, 21, C.y), entity('LINE', 'B', 10, C.x, 20, C.y, 11, C.x + 50, 21, C.y), entity('TEXT', 'A', 10, C.x - 40, 20, C.y + 60, 40, 8, 1, 'R/W < 40')], [['A', 1], ['B', -3]]);
  const { svg, left } = sheetSvg(a, view), d = paths(svg);
  assert.deepEqual([d.length, left], [2, 0]);
  assert.equal(d[0], 'M510 280L610 280');
  const arc = d[1].match(/^M(\S+) (\S+)A50 50 0 0 0 (\S+) (\S+)$/).slice(1).map(Number);
  [550, 300, 500, 250].forEach((v, i) => near(arc[i], v, 0.01));
  assert.match(svg, /<text x="460" y="240" font-size="11.12">R\/W &lt; 40<\/text>/);
  assert.ok(!/stroke="#(?!9a9a9a)/.test(svg), 'nothing but gray');
});

test('more than a page can hold is cut down to its longest lines, and says how many are gone', () => {
  const rows = Array.from({ length: 9000 }, (_, i) => entity('LWPOLYLINE', 'A', 90, 8, 70, 0, ...Array.from({ length: 8 }, (_, k) => [10, C.x - 400 + k * (i % 10 ? 2 : 80), 20, C.y - 290 + (i % 580)]).flat()));
  const a = attach(rows), t0 = performance.now(), { svg, left } = sheetSvg(a, view), ms = performance.now() - t0;
  assert.equal(left, 9000 - 7500);
  assert.equal(paths(svg).filter((d) => d.split('L').length > 1 && Number(/L(\S+) \S+$/.exec(d)[1]) > 600).length, 900, 'every long one is there');
  assert.ok(ms < 1500, `${ms} ms`);
});

test('the plan puts it under everything of the design', () => {
  const r = evaluate(round, {}, { grading: true }), a = attach([entity('LINE', 'A', 10, C.x - 300, 20, C.y, 11, C.x + 300, 21, C.y)]);
  const plan = (attached) => planSvg(r, { width: 10, height: 6, center: C, scale: 100, attached }), svg = plan([a]);
  assert.ok(svg.indexOf('M200 300L800 300') > 0 && svg.indexOf('M200 300L800 300') < svg.indexOf('data-layer'));
  assert.equal(plan([]).length, svg.length - sheetSvg(a, view).svg.length, 'and changes nothing else');
});
