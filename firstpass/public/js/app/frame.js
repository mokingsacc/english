// One animation frame of the page: work out the roundabout on screen (the draft while a grip is dragged), keep the last
// shape that could be built for each option (shown dimmed while the current one cannot be), build the scene, draw it
// through the layers face (or, while the 3D view is on, through ui/view3.js), and let each panel write only what
// changed. Asked for by request(); never runs on its own. The truck turns are worked out once a drag is over, by a worker
// of their own (app/evaluator.js full): the drawing shows at once, and again when they are ready.
//   const frames = createFrames(app);  frames.request('why');  frames.info()  (the last frame's facts, for picking)
import { currentOption, selectedLegs, shownRound } from './store.js';
import { gripPoints } from './grips/index.js';
import { indexOf } from './model-index.js';
import { createObjectScene } from './object-scene.js';
import { shapeOf } from '../engine/objects.js';
import { flatten } from '../engine/curves.js';
import { linesOf } from './evaluator.js';
import { shownTurns, turnKey } from '../engine/index.js';
import { roadChecks } from '../engine/road-checks.js';

// These redraw the canvas but leave the panels alone ('objdraft': an object's point under her hand, app/object-drag.js).
const QUIET = new Set(['cursor', 'view', 'objdraft']);

export function createFrames(app) {
  const lastGood = new Map(), lastGrading = new Map();
  let F = null, modelVersion = 0, modelKey = '', panelsDirty = true, lastEvalTotal = 0, lastDrawn = null;
  const objectScene = createObjectScene(app.shapes);

  function compute() {
    const st = app.store.get();
    const option = currentOption(st);
    if (!option) return null;
    const round = shownRound(st);
    const rules = st.project.rules, lines = linesOf(st.project);
    let result = null, fresh = true;
    if (st.draft && app.evaluator.async()) {
      // While dragging, the worker works the shape out; until it answers, the last answer for this option stands.
      result = app.evaluator.peek(round, rules, lines);
      if (!result) {
        app.evaluator.ask(round, rules, lines);
        fresh = false;
        result = F && F.option.id === option.id && F.result ? F.result : app.evaluator.run(option.round, rules, lines);
      }
    } else result = st.draft || (st.preview && st.preview.quick) ? app.evaluator.run(round, rules, lines) : app.evaluator.full(round, rules, lines);
    if (result.ok) lastGood.set(option.id, result);
    const shown = result.ok ? result : lastGood.get(option.id) || null;
    // The surface takes longer than the rest: until the new one is there, the last one stands, marked as out of date.
    if (shown && shown.grading) lastGrading.set(option.id, shown);
    const of = lastGrading.get(option.id) || null, grading = of ? { D: of.grading, stale: of !== shown, of } : null;
    // Grips show while nothing else is going on: a running command takes the clicks, as in the CAD original.
    const withGrips = !(app.runner && app.runner.running()) && !st.preview;
    const layers = app.layerView();
    const objects = objectScene.build(st, app.camera, app.viewport ? app.viewport.state().hover : null, layers, withGrips);
    const grips = (withGrips || st.draft ? gripPoints(round, result.ok ? result : shown, st.selection) : []).concat(objects.grips);
    return { st, option, round, result, fresh, shown, grading, dim: !result.ok, grips, objects, layers, index: indexOf(shown), problem: result.ok ? null : result.problems[0] };
  }

  function focusOf(st, shown, roads) {
    if (!st.focusCheck || !shown || st.focusCheck.option !== st.optionId) return null;
    const c = shown.checks.concat(roads).find((x) => x.id === st.focusCheck.id);
    return c ? { where: c.where, status: c.status } : null;
  }

  function frame() {
    const t0 = performance.now();
    // Evaluate time since the last frame: some runs happen as the mouse moves (grips and snaps ask), the rest in here.
    const evalBefore = app.evaluator.total - lastEvalTotal;
    const evalStart = app.evaluator.total;
    F = compute();
    if (!F) return;
    const st = F.st;
    const vs = app.viewport.state();
    // The roads' own checks are marked on the plan as the roundabout's are, while their layer is on.
    const roads = roadChecks((st.project.objects || []).filter((o) => F.layers.shows(o)), st.project.rules);
    const focus = focusOf(st, F.shown, roads);
    // The photo is not in this key: the layers keep it in its own bitmap and paint it again when it changes.
    // Truck turns show while their layer is on, and while their check is the one chosen.
    const turns = F.turns = F.layers.partOn('truck') || F.layers.partOn('truckBody') || (focus && st.focusCheck.id === 'truck-turns') ? shownTurns(F.shown, st.turns) : [];
    const limits = linesOf(st.project).filter((o) => o.use === 'right_of_way' && F.layers.shows(o));
    const key = [turns.map(turnKey).join(','), st.display.photo, F.layers.key, st.toggles.grid, st.focusCheck && st.focusCheck.id, F.dim,
      st.selection.join(','),   // the selection's grips are kept clear of the speed labels
      // The objects: a changed one, and the one being dragged (drawn over the model each frame instead).
      st.display.contours, st.display.mesh, app.shapes.version, F.objects.dragId || '', !!(F.grading && F.grading.stale)].join('|');
    if (key !== modelKey || F.shown !== app._lastShown || lastDrawn !== (F.grading && F.grading.D)) { modelVersion++; modelKey = key; app._lastShown = F.shown; lastDrawn = F.grading && F.grading.D; }
    const cursor = vs.cursor ? { ...vs.cursor, mode: app.viewport.cursorMode() } : null;
    const scene = {
      modelVersion, shown: F.shown, grading: F.grading, dim: F.dim, display: st.display, layers: F.layers, toggles: st.toggles, index: F.index,
      turns, limits, roads,
      selection: st.selection, hover: vs.hover, grips: F.grips, hotGrip: vs.hotGrip, hoverGrip: vs.hoverGrip,
      band: vs.band, cursor, problem: F.dim && cursor && cursor.visible ? F.problem : null, focus,
      underlay: app.underlayFace, bases: app.bases && app.bases.face, objects: F.objects, gripsHidden: F.objects.gripsHidden, sketch: sketchOf(), ghost: ghostOf(), mark: st.mark, road: st.road,
      driving: app.drive.now(),
    };
    if (app.ui.findMe) app.ui.findMe.say(st.preview);
    if (app.view3 && app.view3.active()) {
      // The 3D view draws in place of the plan view (ui/view3.js); the panels below are the same in both.
      app.view3.frame(F, scene);
      const c3 = app.view3.cursor();
      app.ui.statusbar.update(st, c3);
      app.dyn.prompt(st.toggles.dyn && !app.view3.dragging() && app.runner ? app.runner.waiting() : null, c3);
    } else {
      app.layers.draw(scene, app.camera);
      if (app.ui.findMe) app.ui.findMe.update(app.camera, F.index);
      app.ui.statusbar.update(st, vs.cursor && vs.cursor.visible ? vs.cursor : null);
      if (app.viewport.dragging() && vs.cursor) app.dyn.place(vs.cursor.sx, vs.cursor.sy, dragShown());
      app.dyn.prompt(st.toggles.dyn && !app.viewport.dragging() && app.runner ? app.runner.waiting() : null, vs.cursor && vs.cursor.visible ? vs.cursor : null);
    }
    if (app.ui.controls) { app.ui.controls.update(); app.ui.compass.update(); }   // after the drawing: a view asked for is set as it draws
    if (panelsDirty) {
      panelsDirty = false;
      const legs = selectedLegs(st);
      app.ui.titlebar.update(st.project);
      app.ui.ribbon.update(st, F.option, legs);
      app.ui.doctabs.update(st, F.option);
      if (app.ui.toolspace.shown()) {
        if (app.ui.toolspace.tab() === 'prospector') app.ui.prospector.update(st, F.option);
        else app.ui.settings.update(st);
      }
      // The palette keeps the last elevations and volumes until the new ones are there, so they do not blink on every change.
      const told = app.verdicts.told(F.option.id, F.result), figures = told.grading || !F.grading ? told : { ...told, grading: F.grading.D };
      if (app.ui.properties.shown()) app.ui.propertiesView.update(st, st.preview ? { ...F.option, round: F.round } : F.option, legs, figures);
      app.ui.panorama.update(st, F.option, F.result, figures);
      app.ui.layers.update(); app.ui.xrefs.update();
    }
    // The frame's work as the meter counts it: evaluate, then everything else (drawing and the panels).
    app.stats.lastFrameMs = performance.now() - t0;
    const evalInside = app.evaluator.total - evalStart;
    lastEvalTotal = app.evaluator.total;
    app.meter.work(evalBefore + evalInside, app.stats.lastFrameMs - evalInside);
  }

  /**
   * What the dynamic input box shows while a grip is dragged: each value, a radius as it is built, and when the radius
   * asked for and the one built differ, both ("asked 250.00 ft, built 132.00 ft"). Null while the worker has not yet
   * answered for the shape under the hand, so the box keeps what it showed rather than mixing two shapes.
   */
  function dragShown() {
    if (app.objectDrag.active()) return app.objectDrag.shown();
    const d = app.viewport.dragInfo();
    if (!d) return null;
    const res = F.result && F.result.ok ? F.result : null;
    if (d.built.some(Boolean) && (!F.fresh || !res)) return null;
    let note = '';
    const values = d.values.map((v, i) => {
      const b = d.built[i];
      const L = b ? res.geometry.legs.find((l) => l.id === b.leg) : null;
      const built = L ? L[b.field] : null;
      if (!Number.isFinite(built)) return v.toFixed(2);
      if (Math.abs(built - v) > 0.005) note = `asked ${v.toFixed(2)} ft, built ${built.toFixed(2)} ft`;
      return built.toFixed(2);
    });
    return { values, note };
  }

  /** What the running command has drawn so far, as a line (its prompt's sketch: { pts, closed }, or a function of the cursor). */
  function sketchOf() {
    const spec = app.runner && app.runner.waiting();
    let s = spec && spec.sketch;
    if (typeof s === 'function') { const c = app.aimed(); s = c ? s(c) : null; }
    if (!s || !Array.isArray(s.pts) || !s.pts.length) return null;
    return s.pts.some((p) => p.bulge) ? { ...s, pts: flatten(s.pts, s.closed).pts } : s;
  }

  /** What the running command would leave at the cursor (its prompt's ghost(p) -> [object]), as shapes to draw. */
  function ghostOf() {
    const spec = app.runner && app.runner.waiting();
    const c = spec && (spec.ghost || spec.bases) ? app.aimed() : null;
    if (!c) return null;
    // Where a line of an attached drawing answers, the one a click would take lights up (an object under the cursor goes first).
    const list = spec.ghost ? spec.ghost(c) : app.bases && !(app.viewport && app.viewport.state().hover) ? app.bases.objects(app.bases.pick(c.x, c.y, app.pickReach(), spec.first)) : null;
    return list && list.length ? list.map((obj) => ({ obj, shape: shapeOf(obj) })) : null;
  }

  return {
    frame,
    request(why = 'state') {
      if (!QUIET.has(why)) panelsDirty = true;
      app.layers.request();
    },
    /** The facts of the drawing as the store now stands (worked out again when it changed since the last frame). */
    info() { if (!F || F.st !== app.store.get()) F = compute() || F; return F || {}; },
    forget(optionId) { for (const kept of [lastGood, lastGrading]) if (optionId) kept.delete(optionId); else kept.clear(); },
  };
}
