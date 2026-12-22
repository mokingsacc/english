// The drawing's colors in one table, after the CAD color index habit on a dark model space: white curbs, gray edge
// lines, yellow dashed center lines, green splitter islands, cyan central island, and so on. These are how the
// roundabout's parts look on screen; a layer she gave another color or linetype uses hers instead (layer-view.js), and
// an object takes its layer's. DISPLAY has what is shown or not and is no layer: the photo, contours and triangles.

export const MODEL_BG = '#212830';

// width in screen px; dash in screen px; fill: a tint under the outline; hatch: a diagonal hatch spacing in px.
export const LAYERS = {
  curb:       { label: 'Curbs', color: '#ffffff', width: 1.6 },
  edge:       { label: 'Edge lines', color: '#a7b0ba', width: 1, dash: [10, 4] },
  centerline: { label: 'Center lines', color: '#ffff00', width: 1, dash: [18, 4, 3, 4] },
  splitter:   { label: 'Splitter islands', color: '#00ff00', width: 1.4, fill: 'rgba(0,255,0,0.10)', hatch: 7 },
  island:     { label: 'Central island', color: '#00ffff', width: 1.4, fill: 'rgba(0,255,255,0.08)', hatch: 9 },
  apron:      { label: 'Truck apron', color: '#ff9f40', width: 1.2, fill: 'rgba(255,159,64,0.10)', hatch: 4 },
  inscribed:  { label: 'Inscribed circle', color: '#8a96a3', width: 1, dash: [6, 5] },
  entrance:   { label: 'Yield lines', color: '#ffffff', width: 1.4, dash: [5, 3] },
  exit:       { label: 'Exit lines', color: '#8a96a3', width: 1, dash: [2, 4] },
  crossing:   { label: 'Crosswalks', color: '#f2f5f8', width: 1, bar: 'rgba(242,245,248,0.82)' },
  truck:      { label: 'Trucks and their tires', color: '#ffbf00', width: 1 },
  truckBody:  { label: 'Ground the trucks sweep', color: '#ffbf00', width: 1.2, tint: 0.13 },
  beyond:     { label: 'Beyond the right of way', fill: 'rgba(255,59,48,0.30)' },
  // The finished surface (paint-grading.js), over the ground's own contours.
  fgContour:  { label: 'Finished contours', color: '#7fbfff', width: 1 },
  daylight:   { label: 'Where the side slopes meet the ground', color: '#d8c04a', width: 1.2, dash: [7, 4] },
  cutSlope:   { label: 'Side slopes in cut', color: '#e0685a', width: 1 },
  fillSlope:  { label: 'Side slopes in fill', color: '#58b870', width: 1 },
  fgText:     { label: 'Finished elevations and grades', color: '#a8f0ff', halo: 'rgba(16,20,26,0.85)' },
  fgLine:     { label: 'Lines of the finished surface', color: '#9f9fff', width: 1 },
  fgFace:     { label: 'Triangles of the finished surface', color: 'rgba(160,170,184,0.45)', width: 1 },
  ridge:      { label: 'Tops of curbs', color: '#e6e9ec', width: 1 },
  landtake:   { label: 'Land take', color: '#ff00ff', width: 1, dash: [12, 6], fill: 'rgba(255,0,255,0.05)' },
  sightEntering:    { label: 'Sight triangle, entering', color: '#b08cff', width: 1, fill: 'rgba(176,140,255,0.13)' },
  sightCirculating: { label: 'Sight triangle, circulating', color: '#ffb35c', width: 1, fill: 'rgba(255,179,92,0.13)' },
  pathLabel:  { label: 'Speed labels', color: '#e8edf2', halo: 'rgba(16,20,26,0.85)' },
  legName:    { label: 'Leg names', color: '#7fd4ff', halo: 'rgba(16,20,26,0.85)' },
  fail:       { label: 'Failed check', color: '#ff3b30', width: 3 },
  warn:       { label: 'Warning', color: '#ffcc00', width: 2.5 },
  focus:      { label: 'Chosen check', color: '#4fc3ff', width: 2.5 },
  // What is selected keeps its own color with a glow this wide behind it; the one under the cursor a fainter one.
  selection:  { label: 'Selected', color: '#2f8bff', width: 7, alpha: 0.55 },
  hover:      { label: 'Under the cursor', color: '#7fb8ff', width: 6, alpha: 0.38 },
  grid:       { label: 'Grid', color: 'rgba(120,136,154,0.16)', major: 'rgba(120,136,154,0.30)' },
  // Objects (docs/design.md Phase 2): lines, arcs, circles, points and texts take their layer's color, surfaces these.
  objLine:    { label: 'Lines', color: '#00bfff', width: 1.3 },
  objPoint:   { label: 'Points', color: '#ffbf00', width: 1.4 },
  pointLabel: { label: 'Point labels', halo: 'rgba(16,20,26,0.85)' },
  surfEdge:   { label: 'Surface triangles', color: 'rgba(150,172,194,0.24)', width: 1 },
  surfBorder: { label: 'Surface border', color: '#86b4d8', width: 1.3 },
  contour:    { label: 'Minor contours', color: 'rgba(196,146,98,0.62)', width: 1 },
  contourMajor: { label: 'Major contours', color: '#e9a95f', width: 1.9 },
  contourLabel: { label: 'Contour elevations', color: '#f3c891', halo: 'rgba(16,20,26,0.88)' },
  sketch:     { label: 'What a command is drawing', color: '#ffffff', width: 1.2 },
  ghost:      { label: 'What a command is moving', width: 1.2, alpha: 0.75 },
};

// What the finished surface is made of, as the 3D view colors it (app/round3.js): asphalt, concrete, colored concrete for
// the truck apron, grass on the islands and behind the curb, and the side slopes, bare in a cut and green in a fill.
export const MATERIALS = {
  road: '#5a6068', curb: '#c9ccd0', apron: '#a8705a', island: '#6f9a58', splitter: '#a4a8ad', berm: '#86a06a', cut: '#b08d62', fill: '#7d9b60',
};

// Each design vehicle's own color, so two trucks drawn through the same turn can be told apart.
export const TRUCKS = {
  'SU-30': '#8fd6ff', 'SU-40': '#5fb4ff', 'BUS-40': '#7cf0c0', 'WB-40': '#ffbf00', 'WB-50': '#ff7ad1', 'WB-62': '#ff9a4d', 'WB-67': '#c79bff',
};

// Grips as the CAD original colors them: unselected (blue), under the cursor (pink), selected (dark red).
// room: the screen px an object's grip needs round it to show; closer grips wait until she zooms in (object-paint.js).
export const GRIP = { cool: '#007fff', hover: '#ff7f7f', hot: '#cc0000', edge: '#0b0f14', size: 10, room: 22 };

export const CURSOR = { color: '#ffffff', pick: 10, arm: 46 };
// Object snap's marker and its tooltip, and the line of polar tracking.
export const SNAP = { color: '#00ff00', track: '#7fff7f', tip: '#2b323a', tipEdge: '#5b6672', tipText: '#e8edf2' };
export const WINDOW = { stroke: '#4fa8ff', fill: 'rgba(60,140,255,0.16)' };
export const CROSSING = { stroke: '#4cd964', fill: 'rgba(60,200,90,0.16)' };

// What she shows or hides that is no layer: the aerial photo, and what a surface shows. key: the scene's flag.
export const DISPLAY = [
  { key: 'photo', label: 'Aerial photo', kw: 'Photo' },
  { key: 'contours', label: 'Contours', kw: 'Contours' },
  { key: 'mesh', label: 'Surface triangles', kw: 'Triangles' },
];

export function defaultDisplay() {
  return { photo: true, contours: true, mesh: true };
}

// Speed along the fastest paths: blue slow, green about right, yellow near the limit, red fast (mph).
export const SPEED_STOPS = [[10, [40, 110, 255]], [17, [40, 200, 230]], [22, [90, 220, 70]], [26, [255, 215, 0]], [32, [255, 60, 40]]];

export function speedRGB(v) {
  const s = SPEED_STOPS;
  if (!(v > s[0][0])) return s[0][1];
  for (let i = 1; i < s.length; i++) {
    if (v <= s[i][0]) {
      const [va, ca] = s[i - 1], [vb, cb] = s[i];
      const t = (v - va) / (vb - va);
      return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
    }
  }
  return s[s.length - 1][1];
}

export function speedColor(v) {
  const c = speedRGB(v);
  return `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
}

/** The speed bucket a value falls in (paths are stroked one bucket at a time: a few strokes, not one per segment). */
export const SPEED_BUCKETS = 28;
export const SPEED_MIN = 8, SPEED_MAX = 34;
export function speedBucket(v) {
  const t = (v - SPEED_MIN) / (SPEED_MAX - SPEED_MIN);
  return Math.max(0, Math.min(SPEED_BUCKETS - 1, Math.floor(t * SPEED_BUCKETS)));
}
export const BUCKET_COLORS = Array.from({ length: SPEED_BUCKETS }, (_, i) => speedColor(SPEED_MIN + ((i + 0.5) / SPEED_BUCKETS) * (SPEED_MAX - SPEED_MIN)));

export const STATUS_COLOR = { pass: '#3ccf6e', warn: '#ffcc00', fail: '#ff4a3d', info: '#6fb6ff' };
