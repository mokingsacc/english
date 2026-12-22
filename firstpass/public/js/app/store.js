// The page's one store: the project, the current option, the selection, the draft roundabout while a grip is dragged,
// view settings and the sync state. Every part reads it with get() and hears changes through on(); nothing else keeps
// a copy. Changes to the drawing itself go through sync.js change(), never set() directly.
//   const store = createStore(initial); store.set({ selection: [...] }, 'selection'); store.on((state, why) => ...)
// A new piece of state: add it to initialState() with its default.
import { defaultDisplay } from '../draw/colors.js';
import { OFF_AT_FIRST } from '../draw/layer-view.js';
import { firstMoments } from './moments.js';

export function initialState() {
  return {
    project: null,          // { id, name, epsg, site, rules, options, seq }
    optionId: null,         // the option on screen
    selection: [],          // 'round', 'leg:<id>' and 'obj:<id>' keys (app/selection.js)
    hover: null,            // the object key under the cursor
    draft: null,            // the roundabout being dragged (not yet committed)
    preview: null,          // a design shown and not in the drawing: { round, words } (Find a Design)
    objectDraft: null,      // one object's point being dragged: { id, path, at, base } (app/object-drag.js)
    focusCheck: null,       // the check chosen in the Checks window ({ id, option })
    display: defaultDisplay(),
    layersOff: OFF_AT_FIRST,   // the names of the layers she turned off in this drawing (draw/layer-view.js)
    layer: null,               // the layer new lines, arcs, circles and texts go on; null: each kind's own
    mark: null,             // the place of a polyline's vertex that Properties is on
    road: null,             // the place along a road the Profile window is at: { x, y, dir }
    moments: firstMoments(),   // the design as it was at the moments a change is measured from (app/moments.js)
    turns: null,            // the truck turns on show, by key (engine/roundabout/turn-shapes.js turnKey); null: the tightest of each truck
    toggles: { grid: false, snap: false, ortho: false, polar: true, osnap: true, dyn: true },
    net: { state: 'local', text: 'Not saved: there is no key.' },
    photo: { state: 'off', text: '' },
  };
}

export function createStore(initial = initialState()) {
  let state = initial;
  const subs = new Set();
  return {
    get: () => state,
    set(patch, why = 'state') {
      state = { ...state, ...patch };
      for (const f of subs) {
        try { f(state, why); } catch (e) { console.error(e); }
      }
    },
    on(f) { subs.add(f); return () => subs.delete(f); },
  };
}

/** The option on screen, or the first one. */
export function currentOption(state) {
  const p = state.project;
  if (!p || !p.options.length) return null;
  return p.options.find((o) => o.id === state.optionId) || p.options[0];
}

/** The roundabout on screen: the draft while dragging, a design being shown, otherwise the option's own. */
export function shownRound(state) {
  const o = currentOption(state);
  return state.draft || (state.preview ? state.preview.round : null) || (o ? o.round : null);
}

export function selectedLegs(state) {
  const o = currentOption(state);
  if (!o) return [];
  return state.selection.filter((k) => k.startsWith('leg:')).map((k) => o.round.legs.find((l) => l.id === k.slice(4))).filter(Boolean);
}
