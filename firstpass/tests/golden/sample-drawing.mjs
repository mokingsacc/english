// The fixed sample drawing the golden files are made from (tests/engine/golden.test.mjs) and the read-back tests compare
// with (tests/engine/export-readback.test.mjs): the sample roundabout (public/js/app/sample.js) plus a point, an open 3D
// line, a closed flat shape and a small surface, with a fixed name, zone, option, date and time. Every number is written
// out here, never worked out, so the drawing cannot drift. Changing anything here changes the golden files: renew them on
// purpose (FP_GOLDEN_RENEW=1, see golden.test.mjs) and say why in CONTRACT.md.
import { sampleProject } from '../../public/js/app/sample.js';
import { validateObject } from '../../public/js/engine/objects.js';

/** The options every golden file is written with (the page passes the same fields). */
export const GOLDEN_OPTS = {
  name: 'Sample roundabout',
  epsg: 2226,
  option: { id: 'A', name: 'Option A' },
  date: '2026-12-02',
  time: '09:30:00',
  units: 'survey',
};

const RAW_OBJECTS = [
  { id: 'P1', kind: 'point', name: 'Spot level', at: { x: 6638960.125, y: 1987395.75, z: 101.25 } },
  {
    id: 'L1', kind: 'line', name: 'Ditch flow line', closed: false,
    points: [
      { x: 6638700.5, y: 1987150.25, z: 98.5 },
      { x: 6638745, y: 1987180.75, z: 99.125 },
      { x: 6638790.375, y: 1987205, z: 99.75 },
      { x: 6638830, y: 1987240.5, z: 100.375 },
    ],
  },
  {
    id: 'L2', kind: 'line', name: 'Building pad', closed: true,
    points: [
      { x: 6639010, y: 1987380, z: 102.5 },
      { x: 6639060, y: 1987380, z: 102.5 },
      { x: 6639060, y: 1987420.5, z: 102.5 },
      { x: 6639010, y: 1987420.5, z: 102.5 },
    ],
  },
  {
    id: 'S1', kind: 'surface', name: 'Existing ground', interval: 1,
    points: [
      { x: 6638950, y: 1987200, z: 100.5 },
      { x: 6639000.25, y: 1987198.5, z: 100 },
      { x: 6639050, y: 1987201, z: 99.4 },
      { x: 6638948.5, y: 1987240, z: 101.2 },
      { x: 6639001, y: 1987241.25, z: 102.75 },
      { x: 6639051.5, y: 1987239.5, z: 99.9 },
      { x: 6638951, y: 1987280, z: 101.8 },
      { x: 6638999.5, y: 1987281.5, z: 101.1 },
      { x: 6639049, y: 1987279, z: 100.6 },
      { x: 6639024.75, y: 1987260.125, z: 101.05 },
    ],
  },
];

// What the fuller drawing adds: every other thing the page can draw, on her own layers, in their colors and linetypes.
const MORE_OBJECTS = [
  { id: 'L3', kind: 'line', name: 'Curb with a return', layer: 'C-ROAD-CURB', closed: false,
    points: [{ x: 6638700, y: 1987400, z: 100, bulge: 0 }, { x: 6638750, y: 1987400, z: 100, bulge: 0.4142135624 }, { x: 6638760, y: 1987410, z: 100, bulge: 0 }, { x: 6638760, y: 1987460, z: 100 }] },
  { id: 'L4', kind: 'line', name: 'Right of way', use: 'right_of_way', closed: true,
    points: [{ x: 6638600, y: 1987000 }, { x: 6639200, y: 1987000 }, { x: 6639200, y: 1987600 }, { x: 6638600, y: 1987600 }] },
  { id: 'A1', kind: 'arc', name: 'Arc 1', layer: 'C-ROAD-CURB', center: { x: 6638720, y: 1987500, z: null }, radius: 25, start: 30, end: 200 },
  { id: 'C1', kind: 'circle', name: 'Manhole', layer: 'C-UTIL', center: { x: 6639100, y: 1987150, z: 99.5 }, radius: 2 },
  { id: 'T1', kind: 'text', name: 'Parcel note', at: { x: 6639080, y: 1987500, z: null }, text: 'PARCEL 12\nNO TAKE', height: 5, rotation: 15 },
];
export const MORE_LAYERS = [{ name: 'C-ROAD-CURB', color: 30, linetype: 'Continuous' }, { name: 'C-UTIL', color: 5, linetype: 'Dashed' }, { name: 'FP-PATH', color: 3, linetype: 'Hidden' }];
export const LAYERS_OFF = ['FP-SIGHT', 'FP-LANDTAKE', 'C-UTIL'];

/** The sample project with every kind of object: { project, option, objects }. */
export function fullDrawing() {
  const d = sampleDrawing();
  d.objects = d.project.objects = [...d.objects, ...MORE_OBJECTS.map(valid)];
  d.project.layers = MORE_LAYERS;
  return d;
}

function valid(raw) {
  const v = validateObject(structuredClone(raw));
  if (!v.ok) throw new Error(`The golden drawing's ${raw.id} is not valid: ${v.problems.join(' ')}`);
  return v.value;
}

/** The sample project with its objects, each one checked as the store checks it: { project, option, objects }. */
export function sampleDrawing() {
  const project = sampleProject();
  const objects = RAW_OBJECTS.map(valid);
  project.objects = objects;
  return { project, option: project.options[0], objects };
}
