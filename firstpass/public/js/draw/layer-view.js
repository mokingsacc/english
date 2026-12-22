// How the drawing's layers look on screen, for the plan view and the 3D view: which are on, and the color and linetype of
// what sits on each. One face per project and list of layers off, kept while neither changes.
//   const lv = layerView(project, off);   off: the names of the layers she turned off (store.js layersOff)
//   lv.on('FP-CURB')     lv.partOn('curb')       whether a layer, or the layer of a part of the roundabout, is drawn
//   lv.style('C-ROAD')   -> { color: '#ffffff', dash: [12, 6] | null }       for an object on that layer
//   lv.part('curb', st)  -> st (a row of colors.js LAYERS), with her color and linetype when she gave that layer others
//   lv.shows(obj)        whether an object is drawn: its layer is on
//   lv.key               changes when anything here does
import { layersOf, layerOf, colorHex, DESIGN_LAYERS, START_OFF } from '../engine/layers.js';

/** Each linetype as dashes on screen, in px: pieces drawn and gaps in turn. */
export const LINETYPE_PX = { Continuous: null, Dashed: [12, 6], Hidden: [6, 4], Center: [24, 5, 5, 5], Phantom: [24, 5, 5, 5, 5, 5] };
/** The layers that start turned off in a drawing: what would cover the design until she asks for it. */
export const OFF_AT_FIRST = ['FP-SIGHT', 'FP-LANDTAKE', 'FP-TRUCK', 'FP-TRUCK-BODY', ...START_OFF];
/** What a truck turn is drawn on: the truck with its tire tracks, and the ground its body sweeps. */
export const TRUCK_LAYERS = ['FP-TRUCK', 'FP-TRUCK-BODY'];

const PART_LAYER = Object.fromEntries(DESIGN_LAYERS.map((l) => [l.id, l.name]));
const low = (s) => String(s ?? '').toLowerCase();
let last = null;

export function layerView(project, off = OFF_AT_FIRST) {
  const mine = (project && project.layers) || null;
  if (last && last.mine === mine && last.offList === off) return last.view;
  const byName = new Map(layersOf(project).map((l) => [low(l.name), l]));
  const gone = new Set((off || []).map(low));
  const changed = new Set((mine || []).map((l) => low(l.name)));   // the ones she gave a color or linetype herself
  const styles = new Map();
  const view = {
    on: (name) => !gone.has(low(name)),
    partOn: (id) => !gone.has(low(PART_LAYER[id])),
    style(name) {
      const k = low(name);
      let s = styles.get(k);
      if (!s) {
        const l = byName.get(k);
        s = { color: colorHex(l ? l.color : 7), dash: LINETYPE_PX[l ? l.linetype : 'Continuous'] || null };
        styles.set(k, s);
      }
      return s;
    },
    part(id, st) {
      const name = PART_LAYER[id];
      if (!name || !changed.has(low(name))) return st;
      const s = view.style(name);
      return { ...st, color: s.color, dash: s.dash || undefined, ...(st.fill ? { fill: tint(s.color, st.fill) } : {}) };
    },
    shows: (obj) => view.on(layerOf(obj)),
    key: JSON.stringify([mine, off]),
  };
  last = { mine, offList: off, view };
  return view;
}

/** color with the strength (alpha) of an rgba() fill, for the tint under a recolored outline. */
function tint(color, fill) {
  const a = /,\s*([\d.]+)\s*\)$/.exec(fill);
  const n = parseInt(color.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a ? a[1] : 0.1})`;
}
