// What a command is handed (ctx): the runner's questions (commands/runner.js) with the page's own helpers added: the
// drawing as it stands, what is selected, ways to pick, the lines everything is made of, and the changes. One place, so
// the page and the tests of the commands (tests/page/command-page.mjs) give a command the same thing.
//   commandContext(app, base) -> ctx      app: app/main.js's object, or the tests' stand-in with the same methods
import { boxOf } from '../draw/camera.js';
import { pickSet } from '../commands/pick-set.js';
import { segmentsOf } from '../engine/objects.js';
import { arcBulge } from '../engine/curves.js';
import { nearestOn, joinObjects } from '../engine/edit.js';
import { arcFields } from '../engine/kinds/arc.js';
import { layerOf } from '../engine/layers.js';
import { transformed } from '../engine/transform.js';
import { newGroup } from './api.js';
import { objKey, objIdOf } from './selection.js';
import { segmentsIn, partLayerAt } from './model-index.js';

const LAYERED = new Set(['line', 'arc', 'circle', 'text']);   // drawn on the current layer; points and surfaces have their own
export const legWords = (leg) => (leg ? (/\bleg\b/i.test(leg.name) ? `the ${leg.name}` : `the ${leg.name} leg`) : 'the leg');
const TURN = 2 * Math.PI;
/** A piece of the roundabout (model-index.js segmentsIn) as an object, so what works on her lines works on its lines. */
function asObject(s, id) {
  const layer = s.layer;
  if (s.type === 'line') return { id, kind: 'line', layer, points: [{ ...s.a, z: null }, { ...s.b, z: null }], closed: false };
  if (Math.abs(s.sweep) > TURN - 1e-6) return { id, kind: 'circle', layer, center: { ...s.c, z: null }, radius: s.r };
  return { id, kind: 'line', layer, points: [{ ...s.a, z: null, bulge: arcBulge(s) }, { ...s.b, z: null }], closed: false };
}

export function commandContext(app, base) {
  const { op, ui } = app;
  const say = (r, quiet = false) => {
    if (!r.ok) base.echo(r.error, 'error');
    else if (r.nothing) { if (!quiet) base.echo('Nothing changed: the drawing already has that value.'); }
    else if (!quiet) base.echo(r.summary, 'done');
  };
  const round = () => app.round();
  const visible = () => { const lv = app.layerView(); return app.objects().filter((o) => lv.shows(o)); };
  // Every change this command makes is one step of one group (app/api.js), so one U afterwards takes back all of them.
  const run = newGroup(), steps = [];
  let step = 0;
  const made = (r, at) => { if (r.ok && !r.nothing) steps.push(at); return r; };

  const ctx = {
    ...base,
    app, ui, op, legWords,
    option: app.option,
    round,
    project: app.project,
    selection: () => app.selection(),
    select: app.select,
    selectedLegs: app.selectedLegs,
    objects: app.objects,
    selectedObjects: app.selectedObjects,
    findObject: app.findObject,
    findLeg: app.findLeg,
    bearingTo: app.bearingTo,
    toggleDisplay: app.toggleDisplay,
    object: (spec) => base.object({ findObject: app.findObject, ...spec }),
    leg: (spec) => base.leg({ findLeg: app.findLeg, ...spec }),
    /** A point prompt; 'PN finds the drawing's points by number. */
    point: (spec) => base.point({ points: app.objects, ...spec }),
    /** The point in the middle of the view: where a new object goes when she gives no place. */
    viewCenter: app.viewCenter,

    // ---- picking
    /** "Select objects:" (commands/pick-set.js). */
    pickSet: (spec) => pickSet(ctx, spec),
    /** The selection key of what she named: an object, a leg, or the roundabout. */
    findPick(text) {
      const id = app.findObject(text);
      if (id) return objKey(id);
      const leg = app.findLeg(text);
      return leg ? `leg:${leg}` : /^round(about)?$/i.test(String(text).trim()) ? 'round' : null;
    },
    entity: (spec) => base.entity({ find: ctx.findPick, ...spec }),
    /** The object of a pick ({ key }), or null for a leg or the roundabout. */
    objectAt: (pick) => (pick && pick.key ? app.objects().find((o) => objKey(o.id) === pick.key) || null : null),
    /** The layer of what a pick is on: an object's own, or the one the roundabout's line under the pick is drawn on. */
    layerOfPick(pick) { const o = ctx.objectAt(pick); return o ? layerOf(o) : pick && pick.at ? partLayerAt(app.shown(), app.layerView(), pick.at) : null; },
    windowPicks: (a, b, crossing) => app.picks.window(a, b, crossing),
    allPicks: (legs) => [...(legs && round() ? ['round', ...round().legs.map((l) => `leg:${l.id}`)] : []), ...visible().map((o) => objKey(o.id))],
    lastPick: () => visible().slice(-1).map((o) => objKey(o.id)),
    previousPicks: () => app.picks.previous.filter((k) => !objIdOf(k) || app.objects().some((o) => objKey(o.id) === k)),
    keepPrevious(keys) { app.picks.previous = keys.slice(); },
    /** What a command picked is not left selected when it ends, as in the CAD original. */
    clearPicked() { app.select([]); },
    /** The one selected leg, or the leg she picks or names. */
    async oneLeg(text) {
      const legs = app.selectedLegs();
      if (legs.length === 1) return legs[0];
      const id = await ctx.leg({ text });
      return id ? round().legs.find((l) => l.id === id) || null : null;
    },

    // ---- the lines of the drawing
    /**
     * Every line and arc that shows, as pieces (engine/curves.js) with the key of what each belongs to: the cutting edges
     * and boundaries of TRIM and EXTEND, and what crossings are looked for on. not: keys left out.
     */
    edges(not = []) {
      const out = [], skip = new Set(not);
      for (const o of visible()) if (!skip.has(objKey(o.id))) for (const s of segmentsOf(o)) out.push({ ...s, key: objKey(o.id) });
      for (const s of segmentsIn(app.shown(), app.layerView())) if (!skip.has(s.key)) out.push(s);
      return out;
    },
    /**
     * The roundabout's own line under a pick, as an object on its layer: the whole run of curb (or island, or road edge)
     * the picked piece belongs to, so it can be offset or measured in one go. Null when the pick has no place.
     */
    tracePick(pick) {
      if (!pick || !pick.at || objIdOf(pick.key)) return null;
      let near = null, nd = Infinity;
      const all = segmentsIn(app.shown(), app.layerView());
      for (const s of all) { const d = nearestOn(s, pick.at).d; if (d < nd) { nd = d; near = s; } }
      if (!near) return null;
      const one = asObject(near, 'trace');
      if (one.kind === 'circle') return one;
      const rest = all.filter((s) => s !== near && s.layer === near.layer).map((s, i) => asObject(s, `t${i}`)).filter((o) => o.kind === 'line');
      const got = joinObjects([one, ...rest]);
      if (!got.error) return { ...one, ...got.fields };
      return near.type === 'arc' ? { id: 'trace', kind: 'arc', layer: near.layer, ...arcFields(near) } : one;
    },

    // ---- changes
    /** Changes the drawing and says so on the command line (or why not). */
    change(ops, summary, { quiet = false } = {}) {
      const at = `${run}-${++step}`, r = made(app.change(ops, summary, { step: at }), at);
      say(r, quiet);
      return r;
    },
    set: (path, value) => ctx.change([op.set(app.option().id, path, value)]),
    /**
     * Many ops as few changes as the server takes (app.changeAll), said and taken back as one; an item that is a list of
     * ops (a center's easting and northing) stays in one change.
     */
    changeAll(items, summary) {
      const at = `${run}-${++step}`, r = made(app.changeAll(items, summary, { step: at }), at);
      say(r);
      return r;
    },
    /** The op that adds a new object, on the current layer for what the Draw commands draw. */
    draws(kind, fields, layer = undefined) {
      const l = layer !== undefined ? layer : LAYERED.has(kind) ? app.currentLayer() : null;
      return op.addObject({ kind, ...(l ? { layer: l } : {}), ...fields });
    },
    /** The op that adds a copy of an object with other fields, on its layer; what it is used as goes with it. */
    copies: (obj, fields = {}) => { const { id, name, ...rest } = { ...obj, ...fields }; void id; void name; return op.addObject(rest); },
    /** The op that gives an object other fields. */
    puts: (obj, fields) => op.putObject(obj.id, { ...obj, ...fields }),
    /** Objects moved, turned, scaled or mirrored by a transform (engine/transform.js); copy: new ones, the old stay. */
    transforms(objects, T, { copy = false } = {}) {
      return objects.map((o) => { const n = transformed(o, T); return n ? (copy ? ctx.copies(o, n) : op.putObject(o.id, n)) : null; }).filter(Boolean);
    },
    /**
     * What a point prompt shows under the cursor: the objects as make(p) (a transform) would leave them, a surface as its
     * border; round: the roundabout's own lines with them.
     */
    ghosts(objects, make, { round: whole = false } = {}) {
      const list = objects.slice(0, GHOST_MOST).flatMap((o) => (o.kind === 'surface' ? borderOf(app.shapes.entry(o)) : [o]));
      if (whole) list.push(...segmentsIn(app.shown(), app.layerView()).map((s, i) => asObject(s, `r${i}`)));
      return (p) => { const T = make(p); return T ? list.map((o) => transformed(o, T)).filter(Boolean) : []; };
    },
    /** Takes back this command's last step (its Undo option), saying which. */
    async undoLast() {
      const at = steps.pop();
      if (!at) { base.echo('Command has been completely undone.'); return false; }
      const r = await app.sync.undo({ step: at });
      if (!r.ok) steps.push(at);
      base.echo(r.ok ? r.summary : r.error, r.ok ? 'done' : 'error');
      return r.ok;
    },
    layerOf,

    view: {
      extents: () => app.zoomExtents(),
      object: (keys) => app.zoomToKeys(keys),
      window: (a, b) => app.zoomBox(boxOf([a, b]), 8),
      scale: (f) => app.zoomBy(f),
      center: (p, height) => app.zoomCenter(p, height),
      previous: () => app.zoomPrevious(),
      /** Feet from the top of the view to its foot. */
      height: () => app.viewHeight(),
      panMode: (on) => app.panMode(on ? 'pan' : null),
      zoomMode: (on) => app.panMode(on ? 'zoom' : null),
      orbitMode: (on) => app.panMode(on ? 'orbit' : null),
    },
  };
  return ctx;
}

/** At most this many objects follow the cursor; a move of more still moves them all. */
export const GHOST_MOST = 200;
/** A surface's border as closed lines to draw: moving its thousands of triangles with the cursor would only slow it. */
const borderOf = (e) => ((e && e.shape.paths) || []).map((p, i) => ({ id: `${e.id}b${i}`, kind: 'line', layer: layerOf(e.obj), points: p.pts, closed: true }));
