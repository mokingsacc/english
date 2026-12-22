// The parts of the panels that need no page: bearings typed and shown the way a survey writes them, the application
// menu's search, the rows of Prospector's list and their order, and what the ribbon's layer list shows closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { quadrant } from '../../public/js/engine/format.js';
import { parseBearing } from '../../public/js/commands/parser.js';
import { COMMANDS } from '../../public/js/commands/index.js';
import { searchCommands } from '../../public/js/ui/app-menu.js';
import { sortRows } from '../../public/js/ui/item-view.js';
import { itemOf } from '../../public/js/ui/prospector.js';
import { comboShows, BY_TYPE } from '../../public/js/ui/layer-combo.js';
import { firstHeight } from '../../public/js/ui/panorama.js';
import { rng } from '../engine/helpers.mjs';

test('a bearing is written to the second and reads back the same, all the way round', () => {
  for (const [b, words] of [[0, 'N 0\u00b000\'00" E'], [89.4, 'N 89\u00b024\'00" E'], [90, 'N 90\u00b000\'00" E'], [135, 'S 45\u00b000\'00" E'], [180, 'S 0\u00b000\'00" E'], [225.504167, 'S 45\u00b030\'15" W'], [270, 'N 90\u00b000\'00" W'], [359.3, 'N 0\u00b042\'00" W']]) assert.equal(quadrant(b), words, String(b));
  const r = rng(11);
  for (let i = 0; i < 2000; i++) {
    const b = r() * 360, back = parseBearing(quadrant(b)), off = Math.abs(((back - b + 540) % 360) - 180);
    assert.ok(off <= 0.5 / 3600 + 2e-6, `${b} came back as ${back}`);
  }
});

test('a bearing is typed as degrees from north, as a quadrant, or by the compass', () => {
  for (const [t, b] of [['89.4', 89.4], ['N89d24\'E', 89.4], ['n 89\u00b024\'00" e', 89.4], ['S45E', 135], ['s 45 w', 225], ['NW', 315], ['e', 90], ['-10', 350], ['370', 10], ['12d30\'', 12.5], ['N45.5W', 314.5]]) assert.equal(parseBearing(t), b, t);
  for (const t of ['', 'north', 'N95E', 'N10d75\'E', '45<30', 'abc']) assert.equal(parseBearing(t), null, t);
});

test('the menu finds a command by its name, its alias, its button and what it does, the closest first', () => {
  const names = (t) => searchCommands(COMMANDS, t).map((c) => c.name);
  assert.equal(names('line')[0], 'LINE');
  assert.equal(names('L')[0], 'LINE', 'an alias is as good as a name');
  assert.ok(names('add leg').includes('LEG'), 'by the words on its button');
  assert.ok(names('aerial photo').includes('GEOMAP'), 'by what it does');
  assert.deepEqual(names('   '), []);
  assert.deepEqual(names('zzzz'), []);
  assert.ok(searchCommands(COMMANDS, 'e').length <= 12);
  assert.ok(!searchCommands(COMMANDS, 'grips', 99).some((c) => c.hidden));
});

test('rows of the list sort by number or by name, blanks last, either way', () => {
  const rows = [['Point 10', 5], ['Point 2', null], ['point 1', 7], ['Point 3', 5]].map((values, i) => ({ key: i, values }));
  const names = (sort) => sortRows(rows, sort).map((r) => r.values[0]);
  assert.deepEqual(names(null), ['Point 10', 'Point 2', 'point 1', 'Point 3']);
  assert.deepEqual(names({ column: 0, down: false }), ['point 1', 'Point 2', 'Point 3', 'Point 10']);
  assert.deepEqual(names({ column: 1, down: false }), ['Point 10', 'Point 3', 'point 1', 'Point 2']);
  assert.deepEqual(names({ column: 1, down: true }), ['point 1', 'Point 10', 'Point 3', 'Point 2'], 'equal rows keep their order and blanks stay last');
});

test('points and surfaces are listed as the CAD original lists them', () => {
  assert.deepEqual(itemOf({ kind: 'point', id: 'P12', name: 'Point 12', at: { x: 6000123.4567, y: 2000000, z: 101.5 }, description: 'EP' }).cells, ['12', '6000123.4567', '2000000.0000', '101.5000', 'EP']);
  assert.deepEqual(itemOf({ kind: 'point', id: 'P3', name: 'Point 3', at: { x: 1, y: 2, z: null } }).cells, ['3', '1.0000', '2.0000', '', ''], 'no elevation is left blank, never 0');
  assert.deepEqual(itemOf({ kind: 'surface', id: 'S1', name: 'EG', use: 'ground', points: [{ x: 0, y: 0, z: 3 }, { x: 9, y: 0, z: 1.25 }, { x: 0, y: 9, z: 2 }] }).cells, ['EG', '3', '1.25', '3.00', 'Existing ground']);
});

test('the closed layer list shows the layer of what is picked, or the current one', () => {
  const project = { layers: [{ name: 'EX-CURB', color: 2, linetype: 'Continuous' }], objects: [] }, line = (layer) => ({ kind: 'line', id: 'L1', name: 'a', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], ...(layer ? { layer } : {}) });
  assert.equal(comboShows(project, [], null).name, BY_TYPE);
  assert.deepEqual(comboShows(project, [], 'ex-curb'), { name: 'EX-CURB', color: 2 });
  assert.equal(comboShows(project, [line('EX-CURB'), line('EX-CURB')], null).name, 'EX-CURB');
  assert.equal(comboShows(project, [line('EX-CURB'), line(null)], null).name, '*VARIES*');
});

test('the Panorama starts with whole rows and leaves the drawing the larger part', () => {
  for (const [h, rows] of [[1440, 14], [1300, 14], [1080, 8], [969, 8], [900, 8], [768, 5], [620, 3]]) {
    const at = firstHeight(h, 14);
    assert.equal((at - 49) % 23, 0, `whole rows at ${h}`);
    assert.equal((at - 49) / 23, rows, `rows at ${h}`);
    assert.ok(at < h * 0.42, `${at} px of ${h}`);
  }
});
