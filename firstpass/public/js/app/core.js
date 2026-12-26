// The drawing as the commands and the panels see it: what is on screen and selected, the layers, what a window picks, the
// changes, and the drawing aids. It touches no part of the page itself, so the tests of the commands run on this same
// code (tests/page/command-page.mjs); app/main.js adds the view, the panels and the command line to it.
//   const app = createCore({ store, sync: () => sync, shown: () => result })     shown: the result on screen, or null
//   The one it is added to gives echo(text, kind), request(why) and cancelDrag(quiet).
import { currentOption, selectedLegs } from './store.js';
import { newGroup } from './api.js';
import { op, applyOps, changeParts, describe, partWords, OpRefused } from './ops.js';
import { prefs } from './prefs.js';
import { pickable } from './model-index.js';
import { SNAPS_AT_FIRST, SNAP_MODES } from './snaps.js';
import { createShapeCache } from './shapes.js';
import { pickItems } from './object-scene.js';
import { selectedObjects, objKey, isObjKey } from './selection.js';
import { objectsOf } from '../engine/objects.js';
import { groundOf } from '../engine/ground.js';
import { layerNamed, sameName } from '../engine/layers.js';
import { windowObjects } from '../draw/object-hit.js';
import { windowSelect } from '../draw/hit.js';
import { layerView } from '../draw/layer-view.js';
import { boxRegion } from '../draw/region.js';
import { nameMatch } from '../commands/parser.js';

const POLAR_STEP = 15, POLAR_NEAR = 4;   // degrees: a leg's bearing, and how near it holds
// What the command line says when an aid goes on or off, as the CAD original does: "<Osnap on>".
const TOGGLE_WORDS = { grid: 'Grid', snap: 'Snap', ortho: 'Ortho', polar: 'Polar', osnap: 'Osnap', dyn: 'Dynamic Input' };

const PREVIEW_HOLDS = 'The drawing is showing a design it does not hold yet. Take it first (Use in this option, in Find a Design), or press Esc to go back to yours.';

export function createCore({ store, sync, shown }) {
  const core = {
    store, op,
    /** The end of the last line or arc drawn, and the way it ran there: LINE and ARC go on from it (commands/drawing.js). */
    drawn: null,
    // Each object's shape, worked out once until it changes; shared by every view (app/shapes.js).
    shapes: createShapeCache(),

    // ---- what is on screen
    option: () => currentOption(store.get()),
    round: () => { const o = currentOption(store.get()); return o ? o.round : null; },
    project: () => store.get().project,
    selectedLegs: () => selectedLegs(store.get()),
    objects: () => objectsOf(store.get().project),
    selection: () => store.get().selection,
    /** The result on screen: the last shape that could be built. */
    shown,
    selectedObjects: () => selectedObjects(store.get()),
    /**
     * The id of the object she named: its id or its name (any case), or the one name starting so, never cut inside a
     * number ("Point 1" is not "Point 10"); null when none (commands/parser.js nameMatch).
     */
    findObject: (text) => nameMatch(core.objects(), text),
    findLeg(text) {
      const t = String(text || '').trim().toLowerCase();
      const r = core.round();
      if (!t || !r) return null;
      const bare = (s) => s.toLowerCase().replace(/\s+leg$/, '');
      const leg = r.legs.find((l) => l.id.toLowerCase() === t) || r.legs.find((l) => l.name.toLowerCase() === t)
        || r.legs.find((l) => bare(l.name) === bare(t)) || r.legs.find((l) => bare(l.name).startsWith(bare(t)));
      return leg ? leg.id : null;
    },

    // ---- layers (engine/layers.js): which show, on this browser for each project, and the one new objects go on
    layerView: () => layerView(store.get().project, store.get().layersOff),
    /** Turns layers on or off by name; what is selected on a layer that goes off is let go. */
    showLayers(names, on) {
      const off = store.get().layersOff.filter((n) => !names.some((m) => sameName(m, n)));
      core.setLayersOff(on ? off : [...off, ...names]);
    },
    setLayersOff(names) {
      const p = store.get().project;
      prefs.set(`layers.off.${p.id || 'sample'}`, names);
      store.set({ layersOff: names }, 'layers');
      const lv = core.layerView();
      const keep = store.get().selection.filter((k) => { const o = core.objects().find((x) => objKey(x.id) === k); return !o || lv.shows(o); });
      core.select(keep);
    },
    /** The layer new lines, arcs, circles and texts go on, or null for each kind's own. */
    currentLayer: () => { const l = store.get().layer; return l && layerNamed(store.get().project, l) ? l : null; },
    setCurrentLayer(name) {
      const p = store.get().project;
      prefs.set(`layer.now.${p.id || 'sample'}`, name || null);
      store.set({ layer: name || null }, 'layers');
    },

    /** Whether a click adds to the selection, or takes its place (the button on Properties). */
    pickAdd: () => prefs.get('pickadd', true) !== false,
    setPickAdd(on) { prefs.set('pickadd', on); },
    /** The cross on a polyline's current vertex (Properties), or null for none. */
    setMark(p) { const m = store.get().mark; if ((m && m.x) !== (p && p.x) || (m && m.y) !== (p && p.y)) store.set({ mark: p }, 'cursor'); },

    /** The place on the plan the Profile window is at ({ x, y, dir }), or null. */
    setTrack(p) { const m = store.get().road; if ((m && m.x) !== (p && p.x) || (m && m.y) !== (p && p.y)) store.set({ road: p }, 'cursor'); },

    // ---- picking: what a window takes, and the last selection a command used
    picks: {
      previous: [],
      /** The keys a window (or a crossing window) between two world corners takes, on the layers that show. */
      window(a, b, crossing) {
        const region = boxRegion({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });
        return core.picks.region(region, crossing);
      },
      region(region, crossing) {
        const lv = core.layerView(), items = pickItems(core.shapes, core.objects(), lv);
        const round = windowSelect(pickable(core.shown(), lv), region, crossing), found = windowObjects(items, region, crossing);
        // The ground the design stands on runs under everything, so a crossing window that only cuts its contours leaves it.
        const ground = crossing ? groundOf(core.objects()) : null, ids = ground ? found.filter((id) => id !== ground.id) : found;
        if (found.length > ids.length && !ids.length && !round.length) core.echo(`A crossing window leaves ${ground.name} alone. Click one of its lines to take it, or draw a window from left to right round all of it.`, 'note');
        return [...round, ...ids.map(objKey)];
      },
    },
    /** The object snaps that are on for every pick (their ids, app/snaps.js); OSNAP and the status bar change them. */
    snapModes: () => { const m = prefs.get('osnap.modes', null); return Array.isArray(m) ? m.filter((id) => SNAP_MODES.some((s) => s.id === id)) : SNAPS_AT_FIRST; },
    setSnapModes(ids) { prefs.set('osnap.modes', ids); core.request('toggle'); },

    // ---- changes
    /** step: the command and the step of it that makes the change (app/api.js), so one U takes back all of it. */
    change(ops, summary, opts) {
      // A design that is only being shown takes no changes: they would go into the one under it, out of sight.
      const st = store.get();
      if (st.preview && ops.some((o) => o.option === st.optionId && o.op !== 'rename_option')) return { ok: false, error: PREVIEW_HOLDS };
      return sync().change(ops, summary, opts);
    },
    /**
     * Many ops as few changes as the server takes (app/ops.js changeParts: at most so many ops, and small enough to keep
     * in one step), in order; an item that is a list of ops stays in one change. All of them are one step for U, and all of
     * them are made or none: the whole list is tried on a copy first. Answers { ok, summary, nothing? } or { ok: false, error }.
     */
    changeAll(items, summary, { step = `${newGroup()}-1` } = {}) {
      const project = store.get().project, parts = changeParts(project, items);
      if (parts.length === 1) return core.change(parts[0], summary, { step });
      const st = store.get();
      if (st.preview && parts.some((ops) => ops.some((o) => o.option === st.optionId && o.op !== 'rename_option'))) return { ok: false, error: PREVIEW_HOLDS };
      try { if (parts.length) applyOps(project, parts.flat()); } catch (e) { if (e instanceof OpRefused) return { ok: false, error: e.message }; throw e; }
      const words = summary || (parts.length ? describe(project, parts.flat()) : '');
      let nothing = true;
      for (const [i, ops] of parts.entries()) {
        const r = sync().change(ops, partWords(words, i, parts.length), { step });
        if (!r.ok) return r;
        if (!r.nothing) nothing = false;
      }
      return nothing ? { ok: true, nothing } : { ok: true, summary: words };
    },
    setDraft(round) { store.set({ draft: round }, 'draft'); },
    /** Shows a design in place of the option's own without changing the drawing; words: whose it is; quick: without its trucks. null: back to the drawing. */
    setPreview(round, words = '', quick = false) { if (round || store.get().preview) store.set({ preview: round ? { round, words, quick } : null }, 'preview'); },
    select(keys) {
      const cur = store.get().selection;
      if (keys.length === cur.length && keys.every((k, i) => k === cur[i])) return;
      store.set({ selection: keys }, 'selection');
    },
    selectAll() { const r = core.round(), lv = core.layerView(); if (r) core.select(['round', ...r.legs.map((l) => `leg:${l.id}`), ...core.objects().filter((o) => lv.shows(o)).map((o) => objKey(o.id))]); },
    /** An object of hers took another id (sync.js rebase), and a command or a drag in progress may hold the old one, now someone else's. */
    stopped() {
      core.cancelDrag();
      if (core.runner && core.runner.waiting() && core.runner.cancel({ all: true })) core.echo('The command was stopped, since something was added to the drawing at the same moment. Run it again.', 'note');
    },
    setOption(id) {
      const st = store.get();
      if (!st.project || !st.project.options.some((o) => o.id === id) || st.optionId === id) return;
      core.cancelDrag();
      if (core.runner && core.runner.waiting()) core.runner.cancel({ all: true });   // its question was about the other option
      // The objects belong to the project, not to one option: they stay selected.
      store.set({ optionId: id, selection: st.selection.filter(isObjKey), draft: null, preview: null, focusCheck: null }, 'option');
    },

    // ---- drawing aids
    toggle(key) {
      const t = { ...store.get().toggles, [key]: !store.get().toggles[key] };
      // Ortho and Polar hold the cursor to different ways, so one on turns the other off, as in the CAD original.
      const other = { ortho: 'polar', polar: 'ortho' }[key];
      const both = other && t[key] && t[other];
      if (both) t[other] = false;
      prefs.set('toggles', t);
      store.set({ toggles: t }, 'toggle');
      core.echo(`<${TOGGLE_WORDS[key] || key} ${t[key] ? 'on' : 'off'}>${both ? ` <${TOGGLE_WORDS[other]} off>` : ''}`, 'note');
      return t[key];
    },
    toggleDisplay(key) {
      const d = { ...store.get().display, [key]: !store.get().display[key] };
      prefs.set('display', d);
      store.set({ display: d }, 'display');
      if (key === 'photo' && d.photo && store.get().photo.state === 'off') core.echo(`${store.get().photo.text}: ${store.get().photo.why || 'the photo service did not answer'}.`, 'note');
      return d[key];
    },
    polarSnap(b) {
      if (!store.get().toggles.polar) return b;
      const n = Math.round(b / POLAR_STEP) * POLAR_STEP;
      return Math.abs(n - b) <= POLAR_NEAR ? ((n % 360) + 360) % 360 : b;
    },
    bearingTo(p) {
      const r = core.round();
      const c = r ? r.center : { x: 0, y: 0 };
      const b = ((Math.atan2(p.x - c.x, p.y - c.y) * 180) / Math.PI + 360) % 360;
      return core.polarSnap(Math.round(b * 100) / 100);
    },
  };
  return core;
}
