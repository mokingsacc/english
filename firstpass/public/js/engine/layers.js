// The drawing's layers: the ones every drawing has (the roundabout's parts, and where each kind of object goes unless
// she says otherwise), her own layers (project.layers), the CAD color numbers, and the checks of a layer's name, color
// and linetype. Shared by the drawing on screen, the Layer Properties Manager, the changes and the DXF file, so a layer
// has the same name and color everywhere.
//
//   project.layers = [{ name: 'C-ROAD-CURB', color: 7, linetype: 'Continuous' }]   missing or [] when she has none; an
//     entry named as one of the drawing's own layers (FP-CURB) only gives that layer another color or linetype
//   layersOf(doc) -> [{ name, color, linetype, what, own }]   every layer, hers after the drawing's own (own: false)
//   layerNamed(doc, name) -> one of them or null (any case)      layerOf(obj) -> the layer name an object is on
//   colorHex(7) -> '#ffffff'   colorName(1) -> 'red'   parseColor('red' | '30') -> 30 or null
//   cleanLayer(raw) -> { ok, value, problem }

// optional: in the DXF file's layer table only when something is drawn on it.
export const DESIGN_LAYERS = [
  // id: the part of the roundabout; name: the layer; color: the CAD color number
  { id: 'landtake', name: 'FP-LANDTAKE', color: 6, what: 'Land take outline' },
  { id: 'sight', name: 'FP-SIGHT', color: 200, what: 'Intersection sight triangles' },
  { id: 'inscribed', name: 'FP-INSCRIBED', color: 9, what: 'Inscribed circle' },
  { id: 'apron', name: 'FP-APRON', color: 30, what: 'Truck apron, inner edge' },
  { id: 'island', name: 'FP-ISLAND', color: 4, what: 'Central island' },
  { id: 'splitter', name: 'FP-SPLITTER', color: 3, what: 'Splitter islands' },
  { id: 'crossing', name: 'FP-CROSSWALK', color: 7, what: 'Crosswalks and refuges', optional: true },
  { id: 'curb', name: 'FP-CURB', color: 7, what: 'Curbs' },
  { id: 'edge', name: 'FP-EDGE', color: 8, what: 'Edge lines' },
  { id: 'centerline', name: 'FP-CENTERLINE', color: 2, what: 'Center lines' },
  { id: 'entrance', name: 'FP-YIELD', color: 7, what: 'Yield lines' },
  { id: 'exit', name: 'FP-EXIT', color: 8, what: 'Exit lines' },
  { id: 'path', name: 'FP-PATH', color: 1, what: 'Fastest paths' },
  { id: 'pathText', name: 'FP-PATH-TEXT', color: 7, what: 'Fastest path radii and speeds' },
  { id: 'truck', name: 'FP-TRUCK', color: 40, what: 'Trucks and the paths of their tires', optional: true },
  { id: 'truckBody', name: 'FP-TRUCK-BODY', color: 42, what: 'Ground the truck bodies sweep over', optional: true },
  // The finished surface (roundabout/graded.js), when it lies at a real elevation.
  { id: 'fgContour', name: 'FP-FG-CONTOUR', color: 151, what: 'Contours of the finished surface', optional: true },
  { id: 'daylight', name: 'FP-DAYLIGHT', color: 52, what: 'Where the side slopes meet the ground', optional: true },
  { id: 'cutSlope', name: 'FP-SLOPE-CUT', color: 12, what: 'Side slopes in cut', optional: true },
  { id: 'fillSlope', name: 'FP-SLOPE-FILL', color: 92, what: 'Side slopes in fill', optional: true },
  { id: 'fgText', name: 'FP-FG-ELEV', color: 131, what: 'Finished elevations and grades', optional: true },
  { id: 'fgLine', name: 'FP-FG-LINE', color: 171, what: 'Lines of the finished surface in 3D: curbs, islands, tops of slopes', optional: true },
  { id: 'fgFace', name: 'FP-FG-SURFACE', color: 8, what: 'Triangles of the finished surface', optional: true },
  { id: 'note', name: 'FP-NOTE', color: 7, what: 'Note' },
];
/** The layers that are off in a new drawing, on screen and in the files: what would cover the design until it is asked for. */
export const START_OFF = ['FP-FG-LINE', 'FP-FG-SURFACE'];
/** Where each kind of object goes unless a layer is named. */
export const OBJECT_LAYERS = [
  { id: 'point', name: 'FP-POINT', color: 40, what: 'Points' },
  { id: 'pointText', name: 'FP-POINT-TEXT', color: 40, what: 'Point labels: number, elevation and description', optional: true },
  { id: 'line', name: 'FP-LINE', color: 140, what: 'Lines, polylines, arcs and circles' },
  { id: 'surface', name: 'FP-SURFACE', color: 82, what: 'Surfaces: triangles and outer edges' },
  { id: 'text', name: 'FP-TEXT', color: 7, what: 'Text', optional: true },
  { id: 'row', name: 'FP-RIGHT-OF-WAY', color: 210, what: 'Right of way', optional: true },
  { id: 'alignment', name: 'FP-ALIGNMENT', color: 2, what: 'Alignments and their stations', optional: true },
];
/** The layers of points and lines with no elevation (a drawing file has to put them at 0). */
export const NO_LEVEL_LAYERS = [
  { id: 'pointNoLevel', name: 'FP-POINT-NO-ELEV', color: 8, what: 'Points with no elevation, drawn at 0' },
  { id: 'lineNoLevel', name: 'FP-LINE-NO-ELEV', color: 8, what: 'Lines with no elevation, or one on only some points, drawn flat at 0' },
];

const OBJECT_NAME = Object.fromEntries(OBJECT_LAYERS.map((l) => [l.id, l.name]));
export const LINETYPES = ['Continuous', 'Dashed', 'Hidden', 'Center', 'Phantom'];
/** Each linetype's pattern in drawing file units: pieces drawn (over 0) and gaps (under 0). */
export const LINETYPE_PATTERN = { Continuous: [], Dashed: [0.5, -0.25], Hidden: [0.25, -0.125], Center: [1.25, -0.25, 0.25, -0.25], Phantom: [1.25, -0.25, 0.25, -0.25, 0.25, -0.25] };
export const LAYER_LIMITS = { layers: 100, nameMax: 60 };

const NAMES = { red: 1, yellow: 2, green: 3, cyan: 4, blue: 5, magenta: 6, white: 7, gray: 8, grey: 8 };
const BASIC = ['#000000', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffffff', '#808080', '#c0c0c0'];
const GRAYS = ['#333333', '#5b5b5b', '#848484', '#adadad', '#d6d6d6', '#ffffff'];
const SHADES = [1, 0.65, 0.5, 0.3, 0.15];
const hex2 = (v) => Math.floor(v).toString(16).padStart(2, '0');

/** A CAD color number, 1 to 255, as a screen color: 24 hues in five shades, each full and half strength. */
export function colorHex(n) {
  if (n >= 1 && n <= 9) return BASIC[n];
  if (n >= 250 && n <= 255) return GRAYS[n - 250];
  if (!(n >= 10 && n <= 249)) return BASIC[7];
  const hue = (Math.floor(n / 10) - 1) / 4, shade = n % 10;
  const at = (offset) => { const h = (hue + offset) % 6; return h < 1 ? h : h < 3 ? 1 : h < 4 ? 4 - h : 0; };
  const v = 255 * SHADES[shade >> 1];
  return `#${[at(2), at(0), at(4)].map((c) => hex2(v * (shade % 2 ? 0.5 + 0.5 * c : c))).join('')}`;
}
/** "red", "white", or the number. */
export function colorName(n) {
  const name = Object.keys(NAMES).find((k) => NAMES[k] === n);
  return n <= 7 && name ? name : String(n);
}
/** A color as she types it: a name, or a number from 1 to 255. Null when it is neither. */
export function parseColor(text) {
  const t = String(text ?? '').trim().toLowerCase();
  if (NAMES[t]) return NAMES[t];
  return /^\d{1,3}$/.test(t) && Number(t) >= 1 && Number(t) <= 255 ? Number(t) : null;
}

export const sameName = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();

const BUILT_IN = [...DESIGN_LAYERS, ...OBJECT_LAYERS].map((l) => ({ name: l.name, color: l.color, linetype: 'Continuous', what: l.what, own: false, id: l.id }));
/** The CAD original's first layer, which every drawing file has. */
const ZERO = { name: '0', color: 7, linetype: 'Continuous', what: 'The first layer of every drawing', own: false, id: '0' };

export function layersOf(doc) {
  const mine = Array.isArray(doc && doc.layers) ? doc.layers : [];
  const over = (l) => { const m = mine.find((x) => sameName(x.name, l.name)); return m ? { ...l, color: m.color, linetype: m.linetype || 'Continuous' } : l; };
  const base = [ZERO, ...BUILT_IN].map(over);
  return [...base, ...mine.filter((m) => !base.some((b) => sameName(b.name, m.name)))
    .map((m) => ({ name: m.name, color: m.color, linetype: m.linetype || 'Continuous', what: '', own: true, id: null }))];
}
export const layerNamed = (doc, name) => layersOf(doc).find((l) => sameName(l.name, name)) || null;
export const isBuiltIn = (name) => sameName(name, '0') || BUILT_IN.some((l) => sameName(l.name, name));

/** The layer an object goes on when none is named: its kind's own, or the right of way's for a line used as one. */
export function defaultLayer(kind, obj = null) {
  if (kind === 'line') return obj && obj.use === 'right_of_way' ? OBJECT_NAME.row : OBJECT_NAME.line;
  if (kind === 'circle' || kind === 'arc') return OBJECT_NAME.line;
  return OBJECT_NAME[kind] || OBJECT_NAME.line;
}
export const layerOf = (obj) => (obj && obj.layer) || defaultLayer(obj && obj.kind, obj);

const BAD = /[<>/\\":;?*|=`,]/;
export function cleanLayerName(raw) {
  if (typeof raw !== 'string') return { value: null, problem: 'A layer name must be text.' };
  const s = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return { value: null, problem: 'A layer name cannot be empty.' };
  if (s.length > LAYER_LIMITS.nameMax) return { value: null, problem: `A layer name can be at most ${LAYER_LIMITS.nameMax} characters.` };
  if (BAD.test(s)) return { value: null, problem: 'A layer name cannot have any of these: < > / \\ " : ; ? * | = ` ,' };
  return { value: s, problem: null };
}

/** A layer checked whole: { ok, value: { name, color, linetype }, problem }. */
export function cleanLayer(raw) {
  const bad = (problem) => ({ ok: false, value: null, problem });
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return bad('Give the layer as its name and color.');
  const name = cleanLayerName(raw.name);
  if (name.problem) return bad(name.problem);
  const color = raw.color === undefined || raw.color === null ? 7 : typeof raw.color === 'number' ? raw.color : parseColor(raw.color);
  if (!Number.isInteger(color) || color < 1 || color > 255) return bad(`The color of layer ${name.value} must be a CAD color number from 1 to 255, or a name such as red, yellow, green, cyan, blue, magenta or white.`);
  const lt = raw.linetype === undefined || raw.linetype === null ? 'Continuous' : LINETYPES.find((t) => sameName(t, raw.linetype));
  if (!lt) return bad(`The linetype of layer ${name.value} must be one of ${LINETYPES.slice(0, -1).join(', ')} or ${LINETYPES[LINETYPES.length - 1]}.`);
  return { ok: true, value: { name: name.value, color, linetype: lt }, problem: null };
}
