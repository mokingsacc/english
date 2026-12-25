// The drawing area's mouse, trackpad and touch, as in the CAD original.
//   View: a mouse wheel zooms about the cursor; a middle drag pans, and so does a left drag with Space held; a double
//   middle click zooms to extents.
//   Selecting: a click takes what is under it (Shift click takes it away). On empty ground two clicks give a window, left
//   to right a window (inside only), right to left a crossing window (anything it touches); a press and a drag draw a
//   lasso with the same rule, and Space changes which it is. "Select objects:" (pick-set.js) takes all of the same.
//   Where a command cuts one object at a click (TRIM, EXTEND), a press and a drag across several takes them all, and so do
//   two clicks on empty ground (a fence).
//   Picking a point: object snap first, then Ortho or Polar about the last point, then the snap spacing (app/snaps.js).
//   Grips: square grips on the selection. Pressed and dragged, one edits live with its values in a dynamic input box and
//   commits one change on release (app/round-drag.js, app/object-drag.js). Clicked, an object's grip starts STRETCH,
//   MOVE, ROTATE, SCALE and MIRROR (commands/grips.js); a roundabout's waits for a second click or a typed value.
//   Right click opens the shortcut menu (ui/context-menu.js). The cursor is the crosshair with its pick box, drawn by
//   the canvas (draw/paint-overlay.js).
// Objects are picked by their true lines (draw/object-hit.js): a click near a point or a line takes it, a click inside a
// surface takes the surface unless the press moves. What sits on a layer that is off is never picked or caught.
// A trackpad: a pinch (the wheel with Ctrl) zooms at a comfortable rate and two fingers pan. Which is a mouse wheel and
// which a trackpad is told from the events (wheelKind); Settings, Scrolling on the drawing (Auto, Zoom, Pan), decides
// when the guess is wrong. Touch: one finger taps, drags a grip or drags out a window; two fingers pinch-zoom and pan and
// never select; hit boxes are larger for a finger; a cancelled touch puts a grip back.
import { nearest } from '../draw/hit.js';
import { quadrant } from '../engine/format.js';
import { boxRegion, lassoRegion } from '../draw/region.js';
import { wheelFactor, pinchFactor, dragZoom } from '../draw/camera.js';
import { GRIP } from '../draw/colors.js';
import { indexOf, legIdOf, pickable, segmentsIn } from '../app/model-index.js';
import { prefs } from '../app/prefs.js';
import { snapsOf, segmentsOf } from '../engine/objects.js';
import { segmentsOf as piecesOf } from '../engine/curves.js';
import { objectNear, areaUnder, insideLoops } from '../draw/object-hit.js';
import { pickItems } from '../app/object-scene.js';
import { findSnap, aim, snapLabel } from '../app/snaps.js';
import { createRoundDrag } from '../app/round-drag.js';
import { objKey, objIdOf } from '../app/selection.js';
import { GRIPS_COMMAND } from '../commands/grips.js';
import { showDrawingMenu } from './context-menu.js';
import { closeMenu } from './menu.js';

const PICK_PX = 5, MOVE_PX = 4, DBL_MS = 420, SNAP_PX = 10, LASSO_PX = 3;
const TOUCH_PICK_PX = 14, TOUCH_GRIP_PX = 14, TOUCH_SLOP = 8;   // a finger is larger and less steady than a mouse
const GESTURE_MS = 250;                                       // wheel events closer than this are one gesture
export const POLAR_STEPS = [90, 45, 30, 22.5, 18, 15, 10, 5];
/** Feet between the places Snap (F9) holds the cursor to, as she set it on this browser (Drafting Settings). */
export const snapSpacing = () => { const v = prefs.get('snap.spacing', 10); return v > 0 && v <= 10000 ? v : 10; };
const CORNER = 'Specify opposite corner:';

/**
 * A mouse wheel or a trackpad, from one wheel event: 'zoom' for a wheel (steps in lines or pages, or steps of about 100 px
 * or more with no sideways part), 'pan' for a trackpad's two fingers (small pixel steps, often sideways). Events less than
 * GESTURE_MS apart keep the kind the gesture started with, so a trackpad's quick flick is not taken for a wheel half way.
 * memo is { kind, at } kept between events.
 */
export function wheelKind(e, memo, now) {
  if (memo.kind && now - memo.at < GESTURE_MS) { memo.at = now; return memo.kind; }
  // Chrome and Safari also give the old wheelDeltaY: a trackpad's is exactly -3 times deltaY, a mouse wheel's is not
  // (120 a notch). That tells a Mac trackpad's fast flick (deltaY 100 or more, nothing sideways) from a wheel; flicks
  // were taken for a wheel and zoomed the drawing away (11 Nov 2026). Without it, the size of the step decides.
  const old = typeof e.wheelDeltaY === 'number' && e.wheelDeltaY !== 0 && e.deltaY !== 0 ? e.wheelDeltaY : null;
  const wheel = e.deltaMode !== 0 || (e.deltaX === 0 && (old !== null ? Math.abs(old + 3 * e.deltaY) > 1.5 : Math.abs(e.deltaY) >= 60));
  memo.kind = wheel ? 'zoom' : 'pan';
  memo.at = now;
  return memo.kind;
}

/** The step of polar tracking she chose on this browser, in degrees. */
export const polarStep = () => { const s = prefs.get('polar.step', 90); return POLAR_STEPS.includes(s) ? s : 90; };

export function createViewport(app, canvas) {
  const cam = app.camera;
  const roundDrag = createRoundDrag(app);
  const st = { cursor: null, hover: null, hoverGrip: null, hotGrip: null, band: null, panMode: null };
  let drag = null;        // { kind: 'pan' | 'window' | 'lasso' | 'fence' | 'grip' | 'objgrip', ... }
  let once = null;        // an object snap typed for the next pick only (END, MID, NON ...)
  let lastMiddle = 0;
  let touchy = false;     // the last pointer put down was a finger
  const touches = new Map();          // fingers on the drawing: pointerId to { sx, sy }
  let pending = null;                 // one finger down, not yet a tap or a drag: { ev, sx, sy }
  let pinch = null;                   // two fingers: { d, mx, my } at the last move
  let afterPinch = false;             // the fingers of a pinch: nothing else until all are up
  const wheelMemo = { kind: null, at: 0 };
  const space = { held: false, used: false };

  const local = (e) => { const r = canvas.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; };
  const tol = () => (touchy ? TOUCH_PICK_PX : PICK_PX) / cam.k;
  const capture = (id) => { try { canvas.setPointerCapture(id); } catch { /* the pointer is already up */ } };
  const gripDrag = () => !!drag && (drag.kind === 'grip' || drag.kind === 'objgrip');
  const windowing = () => !!drag && (drag.kind === 'window' || drag.kind === 'lasso' || drag.kind === 'fence');
  const waiting = () => (app.runner ? app.runner.waiting() : null);
  const legNamed = (id) => (app.round().legs.find((l) => l.id === id) || {}).name;

  // ---------------------------------------------------------------- what is under the cursor

  const objItems = () => pickItems(app.shapes, app.objects(), app.layerView());
  const roundItems = () => pickable(app.frameInfo().shown, app.layerView());
  const objName = (id) => { const o = app.objects().find((x) => x.id === id); return o ? o.name : id; };

  /** What object snap can catch: the roundabout's named points and lines, and every object that shows but skip. */
  function snapItems(skip = null, w = null, R = 0) {
    const shown = app.frameInfo().shown, ix = indexOf(shown), lv = app.layerView();
    const out = ix ? [{ key: 'round', snaps: ix.snaps, segs: segmentsIn(shown, lv), round: true }] : [];
    for (const it of objItems()) {
      if (it.id === skip) continue;
      out.push({ key: objKey(it.id), box: it.entry.bounds, snaps: app.shapes.memo(it.entry, 'snaps', (e) => snapsOf(e.obj)), segs: app.shapes.memo(it.entry, 'segs', (e) => segmentsOf(e.obj)) });
    }
    if (w && app.bases) out.push(...app.bases.near(w.x, w.y, R));   // the lines of an attached drawing near the cursor
    // What the command has drawn so far can be caught too, as if each piece were already in the drawing.
    const spec = waiting(), sketch = spec && spec.sketch && typeof spec.sketch === 'object' ? spec.sketch.pts : null;
    if (sketch && sketch.length > 1) out.push({ key: 'sketch', snaps: sketch.map((p) => ({ x: p.x, y: p.y, z: p.z ?? null, kind: 'end' })), segs: piecesOf(sketch) });
    return out;
  }

  /**
   * Where a pick at this place lands: { p, snap, track, exact } (exact: held to a place, not the bare cursor). Object snap, Ortho, Polar and Snap work for a point prompt, a
   * grip that moves the roundabout or an object's point; a grip that changes one size follows the hand freely, or the
   * size would stick at whatever named point lies near.
   */
  function held(sx, sy) {
    const w = cam.toWorld(sx, sy);
    const spec = waiting();
    const asks = !!spec && spec.type === 'point';
    const moving = gripDrag() && (drag.kind === 'objgrip' || drag.place);
    if (!asks && !moving) return { p: w, snap: null, track: null, exact: false };
    const t = app.store.get().toggles;
    const base = asks ? spec.base || null : drag.g0;
    const free = asks && (spec.free || spec.band === 'window' || spec.band === 'crossing');   // a window's far corner is held to no line
    const modes = once ? (once === 'none' ? [] : [once]) : t.osnap ? app.snapModes() : [];
    const snap = modes.length ? findSnap({ x: w.x, y: w.y, R: SNAP_PX / cam.k, modes, base, items: snapItems(drag && drag.kind === 'objgrip' ? drag.obj : null, w, SNAP_PX / cam.k), view: onScreen() }) : null;
    const got = aim({ w, k: cam.k, base: free ? null : base, toggles: t, polarStep: polarStep(), spacing: snapSpacing(), snap });
    return { p: got.p, snap, track: got.track, exact: !!snap || !!got.track || t.snap };
  }

  /** What the drawing shows now, in feet. */
  const onScreen = () => { const a = cam.toWorld(0, 0), b = cam.toWorld(cam.w, cam.h); return { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) }; };

  function gripAt(sx, sy) {
    const grips = app.frameInfo().grips || [];
    const reach = GRIP.size / 2 + (touchy ? TOUCH_GRIP_PX : 3);
    let best = null, bd = Infinity;
    for (const g of grips) {
      const dx = Math.abs(cam.sx(g.x) - sx), dy = Math.abs(cam.sy(g.y) - sy);
      if (dx <= reach && dy <= reach && dx + dy < bd) { bd = dx + dy; best = g; }
    }
    return best;
  }

  /** The key under the cursor: an object's point or line, or the roundabout's, whichever is nearer (an object wins a tie). drawn: objects alone. */
  function objectAt(w, drawn = false) {
    const t = tol();
    const items = objItems();
    let o = items.length ? objectNear(items, w.x, w.y, t) : null;
    if (drawn) return o ? objKey(o.id) : null;
    if (o && app.objects().some((q) => q.id === o.id && q.kind === 'surface') && onDesign(w)) o = null;
    const hit = nearest(roundItems(), w.x, w.y, t);
    if (o && (!hit || o.d <= hit.d)) return objKey(o.id);
    if (hit) return hit.key;
    // Inside the central island counts as the roundabout, as a hatch is picked by its area.
    const res = app.frameInfo().shown;
    if (res && res.ok && app.layerView().partOn('island') && Math.hypot(w.x - res.geometry.center.x, w.y - res.geometry.center.y) < res.geometry.radii.island) return 'round';
    return null;
  }

  /** Whether what she points at to choose it is the finished surface: it lies over the ground there, so the roundabout is taken. */
  function onDesign(w) {
    const spec = waiting(), res = app.frameInfo().shown, D = res && res.ok ? res.grading : null;
    if ((spec && spec.type !== 'set') || !D || !D.ground) return false;
    if (edge.of !== D) edge = { of: D, loops: [Float64Array.from(D.outline.flatMap((p) => [p.x, p.y]))] };
    return insideLoops(edge.loops, w.x, w.y);
  }
  let edge = { of: null, loops: [] };

  /** The surface whose border holds the point (the one drawn last), as a key; null when none does. */
  function areaAt(w) {
    if (onDesign(w)) return 'round';
    const items = objItems();
    const id = items.length ? areaUnder(items, w.x, w.y) : null;
    return id ? objKey(id) : null;
  }

  // ---------------------------------------------------------------- the mouse

  function move(e) {
    const { sx, sy } = local(e);
    if (drag && drag.kind === 'pan') {
      point(sx, sy);
      if (drag.zoom) cam.zoomAt(cam.w / 2, cam.h / 2, dragZoom(drag.sy - sy, cam.h)); else cam.panBy(sx - drag.sx, sy - drag.sy);
      drag.sx = sx; drag.sy = sy;
      app.request('view');
      return;
    }
    const w = cam.toWorld(sx, sy);
    const { p, snap, track, exact } = held(sx, sy);
    st.cursor = { sx, sy, x: p.x, y: p.y, visible: true, snap, track, name: snap ? snapLabel(snap.kind) : '' };
    if (gripDrag()) {
      if (Math.abs(sx - drag.sx) > 2 || Math.abs(sy - drag.sy) > 2) drag.moved = true;
      // A grip moves by the hand's motion from where it was taken; a place caught or held to is used as it is.
      const P = exact ? p : { x: drag.g0.x + p.x - drag.w0.x, y: drag.g0.y + p.y - drag.w0.y };
      if (drag.moved) { if (drag.kind === 'grip') roundDrag.move(P); else app.objectDrag.move({ x: P.x, y: P.y }); }
      app.request('cursor');
      return;
    }
    if (drag && drag.kind === 'lasso') {
      const last = drag.path[drag.path.length - 1];
      if (Math.hypot(sx - last.sx, sy - last.sy) >= LASSO_PX) drag.path.push({ sx, sy, x: w.x, y: w.y });
      st.band = { kind: 'lasso', pts: drag.path, crossing: drag.crossing };
    } else if (drag && drag.kind === 'fence') {
      const last = drag.path[drag.path.length - 1];
      if (drag.held && (drag.moved || Math.hypot(sx - drag.sx, sy - drag.sy) > MOVE_PX) && Math.hypot(sx - last.sx, sy - last.sy) >= LASSO_PX) { drag.moved = true; drag.path.push({ sx, sy, x: w.x, y: w.y }); }
      st.band = { kind: 'fence', pts: drag.held ? drag.path : [drag.w0, w] };
    } else if (drag && drag.kind === 'window') {
      if (drag.held && (Math.abs(sx - drag.sx) > MOVE_PX || Math.abs(sy - drag.sy) > MOVE_PX)) {
        drag.moved = true;
        // A press that moves draws a lasso, whose first way decides what it takes; a finger drags out a box.
        if (!touchy) { drag = { kind: 'lasso', w0: drag.w0, shift: drag.shift, crossing: sx < drag.sx, path: [{ sx: drag.sx, sy: drag.sy, ...drag.w0 }, { sx, sy, x: w.x, y: w.y }] }; lassoWords(); move(e); return; }
      }
      st.band = { kind: 'window', x0: cam.sx(drag.w0.x), y0: cam.sy(drag.w0.y), x1: sx, y1: sy, crossing: sx < cam.sx(drag.w0.x) };
    } else bandForPrompt(p);
    const spec = waiting();
    if (spec && spec.follow) spec.follow(p);
    const g = !drag && !spec ? gripAt(sx, sy) : null;
    st.hoverGrip = g ? g.key : null;
    // Nothing lights up while a point, a number or a word is asked for: a click there takes no object.
    st.hover = g || drag || (spec && (!PICKS.has(spec.type) || spec.bases === true)) ? null : objectAt(w, !!(spec && spec.drawn));
    app.request('cursor');
  }

  const lassoWords = () => app.cmdPrompt(`${drag.crossing ? 'Crossing' : 'Window'} Lasso  Press Spacebar to cycle options`);

  /** The hand of a pan, or the glass of a real-time zoom, over the drawing. */
  function hands() {
    canvas.classList.toggle('hand', st.panMode === 'pan' || space.held);
    canvas.classList.toggle('glass', st.panMode === 'zoom' && !space.held);
  }

  /** The cursor put where it is on screen, holding to nothing. */
  function point(sx, sy) { st.cursor = { ...cam.toWorld(sx, sy), sx, sy, visible: true, snap: null, track: null, name: '' }; }

  /** The rubber band of a point prompt: a window, a crossing window, or a line from its base point. */
  function bandForPrompt(p) {
    const spec = waiting();
    if (!spec || spec.type !== 'point' || !spec.base || !spec.band) { st.band = null; return; }
    const x0 = cam.sx(spec.base.x), y0 = cam.sy(spec.base.y), x1 = cam.sx(p.x), y1 = cam.sy(p.y);
    if (spec.band === 'window' || spec.band === 'crossing') st.band = { kind: 'window', x0, y0, x1, y1, crossing: spec.band === 'crossing' };
    else st.band = { kind: 'line', x0, y0, x1, y1, label: spec.band === 'bearing' ? quadrant(app.bearingTo(p)) : '' };
  }
  const PICKS = new Set(['set', 'entity', 'object', 'leg']);

  function down(e, { tap = false } = {}) {
    closeMenu();
    canvas.focus({ preventScroll: true });
    if (document.activeElement && document.activeElement !== canvas && document.activeElement.blur && !app.dyn.isOpen()) document.activeElement.blur();
    const { sx, sy } = local(e);
    const w = cam.toWorld(sx, sy);
    if (e.button === 1) {
      e.preventDefault();
      const now = performance.now();
      if (now - lastMiddle < DBL_MS) { lastMiddle = 0; app.zoomExtents(); return; }
      lastMiddle = now;
      drag = { kind: 'pan', sx, sy, resume: drag };   // a window or a grip in her hand waits while she pans
      capture(e.pointerId);
      app.request('view');
      return;
    }
    if (e.button !== 0) return;
    if (space.held && !windowing()) { space.used = true; drag = { kind: 'pan', sx, sy, resume: drag }; capture(e.pointerId); return; }
    if (st.panMode) { drag = { kind: 'pan', zoom: st.panMode === 'zoom', sx, sy, resume: drag }; capture(e.pointerId); return; }
    if (gripDrag() && !drag.held) { commitDrag(); return; }
    if (drag && drag.kind === 'window') { finish(boxOf(drag.w0, w), sx < cam.sx(drag.w0.x), e.shiftKey); return; }
    if (drag && drag.kind === 'fence') { fenced([drag.w0, w], drag.shift || e.shiftKey); return; }
    const spec = waiting();
    if (spec && spec.type === 'point') {
      const { p, snap } = held(sx, sy);
      st.band = null;
      once = null;
      app.runner.pick({ ...p, ...(snap && Number.isFinite(snap.z) ? { z: snap.z } : {}) });
      return;
    }
    const key = objectAt(w, !!(spec && spec.drawn));
    if (spec && spec.type === 'object') {
      const at = key || areaAt(w), id = objIdOf(at), leg = spec.legs ? legIdOf(at) : null;
      if (id) app.runner.pickObject(id, objName(id));
      else if (leg) app.runner.pickObject(`leg:${leg}`, legNamed(leg));
      else app.echo(`That is not ${spec.legs ? 'an object or a leg' : 'an object'}. Click a point, a line or inside a surface${spec.legs ? ', or a leg' : ''}.`, 'error');
      return;
    }
    if (spec && spec.type === 'leg') {
      const id = legIdOf(key);
      if (id) app.runner.pickLeg(id, legNamed(id));
      else app.echo('That is not a leg. Click on a leg\'s curb, splitter island or center line.', 'error');
      return;
    }
    if (spec && spec.type === 'entity') {
      const line = spec.bases && app.bases ? app.bases.pick(w.x, w.y, tol(), spec.first) : null;
      const at = spec.bases === true ? line : key || line || (spec.areas ? areaAt(w) : null);
      // Where a line across several may answer, whether this is a click or its start shows only when the hand moves.
      if (spec.fence && !tap) { drag = { kind: 'fence', sx, sy, w0: w, held: true, moved: false, shift: e.shiftKey, key: at, path: [{ sx, sy, x: w.x, y: w.y }] }; capture(e.pointerId); return; }
      if (at) app.runner.pickEntity(at, { x: w.x, y: w.y }, e.shiftKey);
      else app.echo(spec.bases === true ? 'There is no line of an attached drawing there.' : 'There is no object there. Click on a line, an arc or a circle.', 'error');
      return;
    }
    if (spec && spec.type !== 'set') return;   // a number or a word is asked for: a click answers nothing
    if (!spec) {
      const g = gripAt(sx, sy);
      if (g) { startGrip(g, e); return; }
    }
    if (key) { pickKeys([key], e.shiftKey); return; }
    // Inside a surface: a click takes it, a press that moves draws a lasso as on empty ground.
    const area = areaAt(w);
    if (area && tap) { pickKeys([area], e.shiftKey); return; }
    if (tap) return;   // a finger's tap on nothing starts no window (a finger drags one out instead)
    drag = { kind: 'window', sx, sy, w0: w, held: true, moved: false, shift: e.shiftKey, area };
    capture(e.pointerId);
  }

  /** What was clicked or caught goes to "Select objects:", or into the selection (Shift takes it out). */
  function pickKeys(keys, shift, region = null) {
    if (app.runner.pickSet(keys, { remove: shift, region })) return;
    const cur = app.store.get().selection;
    // With PICKADD off (the button on Properties) a pick takes the selection's place and Shift adds or takes away.
    if (!app.pickAdd()) { const has = shift && keys.every((k) => cur.includes(k)); app.select(!shift ? [...new Set(keys)] : has ? cur.filter((k) => !keys.includes(k)) : [...new Set([...cur, ...keys])]); return; }
    app.select(shift ? cur.filter((k) => !keys.includes(k)) : [...new Set([...cur, ...keys])]);
  }

  const boxOf = (a, b) => boxRegion({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });

  function up(e) {
    if (!drag) return;
    const { sx, sy } = local(e);
    if (drag.kind === 'pan') { drag = drag.resume || null; app.request('view'); app.saveView(); return; }
    if (drag.kind === 'lasso') {
      const d = drag;
      if (d.path.length < 3) { drag = null; st.band = null; app.cmdPrompt(null); app.request('cursor'); return; }
      finish(lassoRegion(d.path), d.crossing, d.shift || e.shiftKey);
      return;
    }
    if (drag.kind === 'fence' && drag.held) {
      const d = drag, shift = d.shift || e.shiftKey;
      if (d.moved) { fenced(d.path, shift); return; }
      if (d.key) { drag = null; st.band = null; app.runner.pickEntity(d.key, { x: d.w0.x, y: d.w0.y }, shift); return; }
      drag.held = false;   // clicked on nothing: a straight fence follows the cursor to a second click
      app.cmdPrompt('Specify next fence point:');
      return;
    }
    if (drag.kind === 'window' && drag.held) {
      if (drag.moved) { finish(boxOf(drag.w0, cam.toWorld(sx, sy)), sx < drag.sx, drag.shift || e.shiftKey); return; }
      if (drag.area) { const a = drag.area, shift = drag.shift || e.shiftKey; drag = null; st.band = null; pickKeys([a], shift); return; }
      drag.held = false;   // clicked: the window follows the cursor to a second click
      app.cmdPrompt(CORNER);
      return;
    }
    if (gripDrag() && drag.held) {
      if (drag.moved) { commitDrag(); return; }
      const d = drag;
      if (d.kind === 'objgrip') {
        // A click on an object's grip: STRETCH, MOVE, ROTATE, SCALE and MIRROR, as commands ask (commands/grips.js).
        endDrag();
        app.objectDrag.cancel();
        app.runner.run(GRIPS_COMMAND, [], { id: d.obj, path: d.path, at: { ...d.g0, ...(Number.isFinite(d.z) ? { z: d.z } : {}) } });
        return;
      }
      drag.held = false;
      app.echo(`** ${d.word} ** Move the cursor and click to place, or type a value. Esc puts it back.`, 'prompt');
    }
  }

  /** A window or a lasso closed: what it takes is picked. */
  function finish(region, crossing, shift) {
    drag = null;
    st.band = null;
    if (!waiting()) app.cmdPrompt(null);
    pickKeys(app.picks.region(region, crossing), shift, region);
    app.request('cursor');
  }

  /** A line drawn across objects answers the command that asked for one (TRIM, EXTEND). */
  function fenced(path, shift) {
    drag = null;
    st.band = null;
    app.runner.pickFence(path.map((p) => ({ x: p.x, y: p.y })), shift);
    app.request('cursor');
  }

  // ---------------------------------------------------------------- grips

  function startGrip(g, e) {
    const { sx, sy } = local(e);
    const common = { key: g.key, held: true, moved: false, sx, sy, g0: { x: g.x, y: g.y }, w0: cam.toWorld(sx, sy) };
    if (g.obj) {
      const s = app.objectDrag.start({ id: g.obj, path: g.path });
      if (!s) return;
      drag = { ...common, kind: 'objgrip', obj: g.obj, path: g.path, z: g.z, word: 'STRETCH', part: app.objectDrag };
      app.cmdPrompt(`** STRETCH ** Specify the new place of ${s.words}, or type ${app.objectDrag.fields().map((f) => f.label.toLowerCase()).join(', ')}`);
    } else {
      const s = roundDrag.start(g, { k: cam.k });
      drag = { ...common, kind: 'grip', word: s.word, place: g.grip.id === 'center', part: roundDrag };
      app.cmdPrompt(`** ${s.word} ** Specify ${s.params.map((p) => p.label.toLowerCase()).join(' and ')}, or type it`);
    }
    st.hotGrip = g.key;
    capture(e.pointerId);
    if (app.store.get().toggles.dyn) app.dyn.open({ fields: drag.part.fields(), onEnter: (vals) => { if (gripDrag()) { drag.part.enter(vals); commitDrag(); } } });
    app.request('drag');
  }

  /** The hand is off the grip: the box and the prompt go. */
  function endDrag() { drag = null; st.hotGrip = null; st.band = null; app.dyn.close(); app.cmdPrompt(null); }

  function commitDrag() {
    const d = drag;
    endDrag();
    const res = d.part.commit();
    if (res && !res.ok) app.echo(res.error, 'error');
    else if (res && !res.nothing && res.summary) app.echo(`** ${d.word} ** ${res.summary}`, 'done');
    for (const line of (res && res.notes) || []) app.echo(line, 'note');
    app.request('drag');
  }

  function cancelDrag(quiet = false) {
    if (!drag) return false;
    if (drag.kind === 'pan' && drag.resume) drag = drag.resume;
    const d = drag;
    if (gripDrag()) { endDrag(); d.part.cancel(); if (!quiet) app.echo('*Cancel*', 'cancel'); app.request('drag'); return true; }
    const was = windowing();
    drag = null;
    st.band = null;
    if (was) app.cmdPrompt(null);
    app.request('drag');
    // With a command waiting, Esc goes on to end it; without one, the window is all it takes away.
    return was && !waiting();
  }

  function contextMenu(e) {
    e.preventDefault();
    if (gripDrag()) { cancelDrag(); return; }
    if (windowing()) cancelDrag(true);
    showDrawingMenu(app, e);
  }

  // ---------------------------------------------------------------- touch: one finger acts, two fingers move the view

  const asMouse = (e) => ({ button: 0, shiftKey: false, pointerId: e.pointerId, pointerType: e.pointerType, clientX: e.clientX, clientY: e.clientY, preventDefault() {} });

  function onDown(e) {
    touchy = e.pointerType === 'touch';
    if (!touchy) { down(e); return; }
    e.preventDefault();
    touches.set(e.pointerId, local(e));
    if (touches.size === 1 && !afterPinch) { const p = local(e); pending = { ev: asMouse(e), sx: p.sx, sy: p.sy }; return; }
    if (touches.size === 2) startPinch();
  }

  function startPinch() {
    pending = null;
    // Whatever the first finger began stops: a window goes, a grip goes back as it was.
    if (drag) cancelDrag(true);
    const [a, b] = [...touches.values()];
    pinch = { d: Math.hypot(a.sx - b.sx, a.sy - b.sy) || 1, mx: (a.sx + b.sx) / 2, my: (a.sy + b.sy) / 2 };
    afterPinch = true;
    if (st.cursor) st.cursor.visible = false;
    app.request('cursor');
  }

  function onMove(e) {
    if (e.pointerType !== 'touch') { move(e); return; }
    if (!touches.has(e.pointerId)) return;
    const p = local(e);
    touches.set(e.pointerId, p);
    if (pinch) {
      if (touches.size < 2) return;
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a.sx - b.sx, a.sy - b.sy) || 1, mx = (a.sx + b.sx) / 2, my = (a.sy + b.sy) / 2;
      cam.panBy(mx - pinch.mx, my - pinch.my);
      cam.zoomAt(mx, my, d / pinch.d);
      pinch = { d, mx, my };
      app.request('view');
      app.saveViewSoon();
      return;
    }
    if (afterPinch) return;
    if (pending) {
      if (Math.hypot(p.sx - pending.sx, p.sy - pending.sy) < TOUCH_SLOP) return;
      const ev = pending.ev;
      pending = null;
      move(ev);
      down(ev);   // the finger's first place: a grip, a leg, or the start of a window
    }
    move(e);
  }

  function onUp(e) {
    if (e.pointerType !== 'touch') { up(e); return; }
    touches.delete(e.pointerId);
    if (afterPinch) {
      if (touches.size < 2 && pinch) { pinch = null; app.saveView(); }
      if (!touches.size) afterPinch = false;
      return;
    }
    if (pending) {   // a tap: as a click where the finger was
      const ev = pending.ev;
      pending = null;
      move(ev);
      down(ev, { tap: true });
    }
    up(e);
    if (st.cursor) st.cursor.visible = false;
    app.request('cursor');
  }

  /** The browser took the pointer away (a system gesture, a call): a grip goes back, a window or pan just ends. */
  function onCancel(e) {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    if (!touches.size) afterPinch = false;
    pending = null;
    if (drag) cancelDrag(!gripDrag());
  }

  // ---------------------------------------------------------------- wheel, trackpad and Space

  function onWheel(e) {
    e.preventDefault();
    const { sx, sy } = local(e);
    const choice = prefs.get('scroll', 'auto');
    const kind = e.ctrlKey ? 'zoom' : choice === 'zoom' ? 'zoom' : choice === 'pan' ? 'pan' : wheelKind(e, wheelMemo, e.timeStamp);
    if (kind === 'pan') {
      const f = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? cam.h : 1;
      cam.panBy(-e.deltaX * f, -e.deltaY * f);
    } else {
      // A pinch (Ctrl with small pixel steps) zooms by its own, gentler rate; a wheel's notch by about 1.25.
      const notch = e.deltaMode !== 0 || Math.abs(e.deltaY) >= 60;
      cam.zoomAt(sx, sy, notch ? wheelFactor(e.deltaY, e.deltaMode) : pinchFactor(e.deltaY));
    }
    if (st.cursor) refresh();
    app.request('view');
    app.saveViewSoon();
  }

  /** The cursor held afresh where it is: the view moved under it, or another prompt asks. */
  function refresh() {
    const c = st.cursor;
    if (!c) return;
    const { p, snap, track } = held(c.sx, c.sy);
    st.cursor = { ...c, x: p.x, y: p.y, snap, track, name: snap ? snapLabel(snap.kind) : '' };
    if (!drag) { bandForPrompt(p); const spec = waiting(); if (spec && spec.follow) spec.follow(p); }
    else if (drag.kind === 'window') Object.assign(st.band || {}, { x0: cam.sx(drag.w0.x), y0: cam.sy(drag.w0.y) });
  }

  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'touch') return; if (st.cursor) st.cursor.visible = false; st.hover = null; app.request('cursor'); });
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', contextMenu);
  canvas.addEventListener('dblclick', (e) => {
    // The first click chose it, and the second may have fallen on one of the grips that brought: that grip is let go again.
    if (gripDrag() && !drag.moved) cancelDrag(true);
    else if (app.runner.running() === GRIPS_COMMAND.name) app.runner.cancel();
    if (waiting()) return;
    const w = cam.toWorld(local(e).sx, local(e).sy);
    const key = objectAt(w) || areaAt(w);
    if (!key) return;
    const obj = app.objects().find((o) => objKey(o.id) === key);
    app.select([key]);
    if (obj && obj.kind === 'text') app.runCommand('TEXTEDIT');
    else app.ui.properties.open();
  });
  canvas.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });

  return {
    state: () => st,
    dragging: gripDrag,
    /** How near a line the cursor must be to take it, in feet. */
    reach: tol,
    /** The roundabout grip drag under way (app/round-drag.js), for the box's values as built (app/frame.js). */
    dragInfo: () => (drag && drag.kind === 'grip' ? roundDrag.state() : null),
    cancelDrag,
    /** The place a point prompt would take now, held by snap, Ortho or Polar; null before the cursor was in the drawing. */
    aimed: () => (st.cursor ? { x: st.cursor.x, y: st.cursor.y, ...(st.cursor.snap && Number.isFinite(st.cursor.snap.z) ? { z: st.cursor.snap.z } : {}) } : null),
    /** An object snap for the next pick only. */
    snapOnce(mode) { once = mode; refresh(); app.request('cursor'); },
    /** The runner asks something else, or nothing: a window for another prompt goes, and the cursor holds afresh. */
    prompted(spec) {
      once = null;
      if (windowing() && !(spec && (drag.kind === 'fence' ? spec.fence : spec.type === 'set')) && (spec || drag.kind === 'fence')) { drag = null; st.band = null; }
      if (!drag) refresh();
    },
    /** A left drag pans ('pan', PAN) or zooms ('zoom', ZOOM's real time) until it is called with null. */
    panMode(mode) { st.panMode = mode; hands(); app.request('cursor'); },
    /** How the cursor is drawn: a hand, the crosshair alone (a point is asked for), the pick box alone, or both. */
    cursorMode() {
      const spec = waiting();
      if (st.panMode || (space.held && !windowing()) || (drag && drag.kind === 'pan')) return 'hand';
      return !spec ? 'both' : PICKS.has(spec.type) && !(windowing() && drag.kind !== 'fence') ? 'pick' : 'point';
    },
    /** Space held: a left drag pans (keys.js); during a lasso it changes what the lasso takes. spaceUp answers whether it
     * was used, so a plain Space still repeats. */
    spaceDown() {
      space.held = true;
      space.used = false;
      if (drag && drag.kind === 'lasso') { drag.crossing = !drag.crossing; space.used = true; lassoWords(); if (st.band) st.band = { ...st.band, crossing: drag.crossing }; } else hands();
      app.request('cursor');
    },
    spaceUp() {
      const used = space.used;
      space.held = false; space.used = false;
      hands();
      app.request('cursor');
      return used;
    },
    spaceHeld: () => space.held,
    /** The 3D view panned with Space held: letting Space go then does not repeat the last command. */
    spaceUsed() { space.used = true; },
    /** The right-click menu, for the 3D view's canvas too (ui/view3.js). */
    menu: contextMenu,
  };
}
