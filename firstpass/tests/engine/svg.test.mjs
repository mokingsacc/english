// The printed plan (engine/export/svg.js): a true scale on paper, true arcs, the same parts as the DXF, layers off left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, defaultRoundabout, shownTurns } from '../../public/js/engine/index.js';
import { planSvg, planBox, paperColor } from '../../public/js/engine/export/svg.js';
import { dxfEntities } from '../../public/js/engine/export/dxf.js';

const round = defaultRoundabout();
const result = evaluate(round, {}, { trucks: true });
const at = { width: 10, height: 6, center: round.center, scale: 50 };
const group = (svg, layer) => (new RegExp(`<g data-layer="${layer}"[^>]*>(.*?)</g>`).exec(svg) || [])[1] || '';

test('a line on the ground is as long on paper as the scale says', () => {
  const lines = [{ id: 'o_1', kind: 'line', name: 'L', use: null, closed: false, layer: 'C-TEST', points: [{ x: round.center.x - 100, y: round.center.y, z: null }, { x: round.center.x + 100, y: round.center.y + 50, z: null }] }];
  const svg = planSvg(result, { ...at, objects: lines, layers: [{ name: 'C-TEST', color: 1, linetype: 'Continuous' }] });
  assert.match(svg, /^<svg [^>]*width="10in" height="6in" viewBox="0 0 1000 600"/);
  // 100 ft west at 1 in = 50 ft is 2 in left of the middle; 50 ft north is 1 in up. North is up, so y goes down the page.
  assert.match(group(svg, 'C-TEST'), /d="M300 300L700 200"/);
});

test('curbs are arcs at their radius, turning the way they turn on the ground', () => {
  const svg = planSvg(result, at);
  const island = dxfEntities(result, { note: false }).find((e) => e.from === 'island');
  assert.ok(island);
  const r = result.geometry.radii.island;
  assert.match(group(svg, 'FP-ISLAND'), new RegExp(`A${(r / 50) * 100} ${(r / 50) * 100} 0 [01] 0 `), 'counterclockwise on the ground is sweep 0 on the page');
  const [, x0, y0, x1, y1] = /M([\d.]+) ([\d.]+)A[\d.]+ [\d.]+ 0 [01] [01] ([\d.]+) ([\d.]+)/.exec(group(svg, 'FP-CURB')).map(Number);
  assert.ok([x0, y0, x1, y1].every(Number.isFinite));
});

test('what is off is left out, and the trucks on show are drawn', () => {
  const svg = planSvg(result, { ...at, off: ['FP-SIGHT', 'fp-path'], trucks: shownTurns(result, null) });
  assert.equal(group(svg, 'FP-SIGHT'), '');
  assert.equal(group(svg, 'FP-PATH'), '');
  assert.notEqual(group(svg, 'FP-TRUCK'), '');
  assert.match(svg, /WB-50/);
  assert.ok(!svg.includes('NaN'));
});

test('names are written safely, and colors read on white paper', () => {
  const named = defaultRoundabout();
  named.legs[0].name = 'A & B <St>';
  const svg = planSvg(evaluate(named, {}), at);
  assert.ok(svg.includes('A &amp; B &lt;St&gt;'));
  assert.ok(!svg.includes('<St>'));
  assert.equal(paperColor('#ffffff'), '#000000');
  assert.equal(paperColor('#a7b0ba'), '#555555');
  assert.equal(paperColor('#ffff00', true), '#000000');
  const [r, g, b] = paperColor('#ffff00').slice(1).match(/../g).map((x) => parseInt(x, 16));
  assert.ok(0.2126 * r + 0.7152 * g + 0.0722 * b < 90, 'yellow is dark enough to read');
});

test('the extents take in every object', () => {
  const far = [{ id: 'o_1', kind: 'point', name: 'P', at: { x: round.center.x + 2000, y: round.center.y, z: 1 }, description: '' }];
  assert.ok(planBox(result, far).x1 >= round.center.x + 2000);
  assert.ok(planBox(result, []).x1 < round.center.x + 1000);
});
