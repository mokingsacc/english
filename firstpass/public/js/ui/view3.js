// The 3D view in the drawing area (docs/design.md Phase 2, "5. Page, 3D view"): the same drawing as the plan view, in
// three dimensions, switched with 3D and PLAN or the Plan and 3D buttons at the top right of the drawing (the choice is
// remembered on this browser). It shares everything else with the plan view: the store's selection, the object drag
// (app/object-drag.js: one change on release, Claude's change mid drag held as in the plan view), the command line and
// its prompts, the dynamic input box, Properties, Prospector, undo, the frame meter and Check myself.
//
// Mouse and keys, as the design says: the wheel zooms about the cursor (about the surface under it); a middle drag pans
// and Shift with a middle drag orbits; a left drag on empty space orbits (Space held, it pans); a click selects (Shift
// click takes away), as in the plan view; Esc clears; a double middle click shows everything; a double click opens
// Properties; right click is the plan view's menu. Dragging a selected object's grip moves the point level with the
// ground (draw3d/pick3.js levelPoint); holding Alt while dragging changes its elevation instead (levelChange); the box by
// the cursor takes exact numbers. View buttons Top, Front, Side, Corner and Fit, and a vertical scale of 1, 2, 5 or 10
// (a preference for this browser, the same for every project: heights are drawn taller, the numbers shown stay true). A
// running command's prompt takes a click here too: a point on the surface under the cursor (with its elevation), a grip
// or, with object snap on, an object's point (with its own elevation, none when it has none), anywhere else the plan
// place only (draw3d/pick3.js promptPoint); or an object, a leg or the roundabout, one at a time or for "Select
// objects:". Windows and lassos are drawn in the plan view.
//
// The camera is fitted only the first time a project is shown in 3D, or on Fit; after that it is kept, per project on
// this browser, so Claude's changes arriving by the poll redraw the view without moving it. The scene is built by
// app/view3-scene.js (only when the drawing changes; a grip drag builds only the moving piece) and drawn by
// draw3d/index.js createView3: WebGL2, or the lines-only drawer with one plain line saying why.
//   const v3 = createView3Panel(app, viewportEl);  v3.show()  v3.hide()  v3.frame(F, { sketch, ghost })  v3.active()
import { createView3, createCamera3, pick3, pointUnder, levelPoint, levelChange, gripSetsShown, promptPoint, levelsIn, VIEWS, VSCALES, NOTES } from '../draw3d/index.js';
import { createScene3Feeder } from '../app/view3-scene.js';
import { wheelFactor, pinchFactor, dragZoom } from '../draw/camera.js';
import { prefs } from '../app/prefs.js';
import { percentiles } from '../app/evaluator.js';
import { objKey, objIdOf } from '../app/selection.js';
import { legIdOf, indexOf } from '../app/model-index.js';
import { boxWithObjects } from '../app/object-scene.js';
import { h, setText } from './dom.js';

const MOVE_PX = 4, DBL_MS = 420;
export const VIEW_ORDER = ['top', 'front', 'side', 'corner'];
export const SCALE_WORDS = { 1: 'True', 2: '2 times', 5: '5 times', 10: '10 times' };
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** The selection key of what pick3 found: an object's 'obj:<id>', or a draped line's own 'round' or 'leg:<id>'. */
export const keyOfHit = (hit) => (!hit || hit.id === null || hit.id === undefined ? null
  : hit.id === 'round' || String(hit.id).startsWith('leg:') ? String(hit.id) : objKey(hit.id));

export function createView3Panel(app, host) {
  const canvas = h('canvas', { id: 'canvas3', class: 'v3 v3-canvas', tabindex: '0', 'aria-label': '3D view of the drawing. Drag to turn it, use the wheel to zoom, click to select, drag a grip to move a point.' });
  const labels = h('canvas', { class: 'v3 v3-labels', 'aria-hidden': 'true' });
  const note = h('div', { class: 'v3 v3-note', role: 'status', hidden: true });
  // The one button that switches the drawing area, shown in both views.
  const planBtn = h('button', { type: 'button', class: 'vw-btn', 'aria-pressed': 'true', 'data-view-mode': 'plan', 'data-tip': 'Plan view (PLAN)', 'data-tip-text': 'The drawing from above, north up.', text: 'Plan' });
  const btn3 = h('button', { type: 'button', class: 'vw-btn', 'aria-pressed': 'false', 'data-view-mode': '3d', 'data-tip': '3D view (3D)', 'data-tip-text': 'The drawing in three dimensions. Drag to turn it.', text: '3D' });
  const viewBtns = VIEW_ORDER.map((v) => h('button', { type: 'button', class: 'vw-btn v3-only', 'data-view': v, 'data-tip': `${VIEWS[v].label} view`, 'data-tip-text': viewTip(v), text: VIEWS[v].label }));
  const fitBtn = h('button', { type: 'button', class: 'vw-btn v3-only', 'data-view': 'fit', 'data-tip': 'Fit', 'data-tip-text': 'Shows the whole drawing, keeping the angle you look from.', text: 'Fit' });
  const scaleSel = h('select', { class: 'vw-scale', 'aria-label': 'Vertical scale' }, VSCALES.map((s) => h('option', { value: String(s), text: SCALE_WORDS[s] })));
  const scaleBox = h('label', { class: 'vw-scale-box v3-only', 'data-tip': 'Vertical scale', 'data-tip-text': 'Draws heights taller so gentle ground shows. The elevations and numbers you read stay true.' }, h('span', { text: 'Vertical scale' }), scaleSel);
  const bar = h('div', { class: 'vw-bar', role: 'toolbar', 'aria-label': 'View' }, ...viewBtns, fitBtn, scaleBox, h('span', { class: 'vw-switch', role: 'group' }, planBtn, btn3));
  host.append(canvas, labels, note, bar);

  /** The vertical scale chosen on this browser: one for every project, and another tab may have chosen it since. */
  const savedScale = () => { const s = prefs.get('view3.vscale', 1); return VSCALES.includes(s) ? s : 1; };
  const camera = createCamera3({ vscale: savedScale() });
  scaleSel.value = String(camera.vscale);
  const feeder = createScene3Feeder(app.shapes);
  let view = null, on = false, scene = null, fittedFor = null, saveTimer = 0, lastMiddle = 0;
  let wanted = null, homeOf = null;              // a view asked for before the first frame built the scene: 'fit', 'top', ...
  let drag = null;                // { mode: 'orbit' | 'pan' | 'left' | 'grip', ... }; a middle drag while a grip follows the
                                  // cursor holds that grip as drag.resume and gives it back on release
  let cursor = null;              // { sx, sy, x, y, z } the point under the cursor
  const touches = new Map();
  let pinch = null;
  const views = [];               // ZOOM Previous in 3D
  const stats = { frames: 0, draws: [], kind: null };

  function viewTip(v) {
    return { top: 'Looks straight down, north up.', front: 'Looks north, level with the ground.', side: 'Looks west, level with the ground.', corner: 'Looks north-east from above, from the south-west corner.' }[v];
  }

  // ---------------------------------------------------------------- showing and drawing

  function ensureView() {
    if (view) return view;
    view = createView3(canvas, {
      overlay: labels,
      onFrame: () => app.request('view'),
      onSwitch: (kind, why) => { stats.kind = kind; if (kind === 'wire') app.echo(why, 'note'); else app.echo('Shaded 3D is back: the graphics card is drawing again.', 'note'); app.request('view'); },
    });
    stats.kind = view.kind;
    return view;
  }

  function show({ quiet = false } = {}) {
    ensureView();
    on = true;
    host.classList.add('is3d');
    planBtn.setAttribute('aria-pressed', 'false');
    btn3.setAttribute('aria-pressed', 'true');
    view.resize();
    app.request('view');
    if (!quiet && view.note) app.echo(view.note, 'note');
    return view;
  }

  function hide() {
    if (!on) return;
    cancelDrag(true);
    on = false;
    host.classList.remove('is3d');
    planBtn.setAttribute('aria-pressed', 'true');
    btn3.setAttribute('aria-pressed', 'false');
    note.hidden = true;
    saveCamera();
  }

  const projectId = () => { const p = app.store.get().project; return p ? p.id || 'sample' : null; };

  /**
   * The camera for this project: the one she left it at on this browser, else a corner view framed as the plan view's
   * first view is (the roundabout itself and the objects, model-index.js firstView), with every level in it.
   */
  function placeCamera(s, F) {
    const pid = projectId();
    if (fittedFor === pid) return;
    fittedFor = pid;
    const saved = prefs.get(`view3.cam.${pid}`, null);
    if (saved && restoreCam(saved)) { homeFrom(s); return; }
    const ix = indexOf(F.shown);
    const b = ix ? boxWithObjects(ix.firstView, app.objects(), app.shapes) : null;
    camera.view('corner', b ? { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, z0: s.bounds.z0, z1: s.bounds.z1 } : s.bounds);
    homeFrom(s);
  }
  /** Keeps the camera's sense of the drawing's size (its far plane, how far she can wander) without moving it. */
  function homeFrom(s) {
    homeOf = s;
    const keep = camera.save();
    camera.fit(s.bounds);
    camera.restore(keep);
  }

  /** A saved camera put back, keeping the vertical scale chosen on this browser (the list shows it; one for every project). */
  function restoreCam(v) { return !!v && camera.restore({ ...v, vscale: camera.vscale }); }

  function saveCamera() { const pid = projectId(); if (pid && fittedFor === pid) prefs.set(`view3.cam.${pid}`, camera.save()); }
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveCamera, 400); }

  /** One frame (app/frame.js calls it in place of the plan view's drawing while the 3D view is on). */
  function frame(F, { sketch = null, ghost = null, driving = null } = {}) {
    if (!on || !view || !F) return;
    const st = F.st;
    const t0 = performance.now();
    scene = feeder.build({ project: st.project, selection: st.selection, draft: st.objectDraft, result: F.shown, grading: F.grading, turns: F.turns || [], drive: driving, display: st.display, layers: F.layers, sketch, ghost });
    view.size(camera);
    placeCamera(scene, F);
    if (scaleSel.value !== String(camera.vscale)) scaleSel.value = String(camera.vscale);
    if (homeOf !== scene && !gripOf()) homeFrom(scene);   // the drawing grew or shrank: the camera stays
    if (wanted) { const w = wanted; wanted = null; if (w === 'fit') camera.fit(scene.bounds); else camera.view(w, scene.bounds); saveSoon(); }
    const mode = app.viewport.spaceHeld() ? 'pan' : app.viewport.state().panMode;
    canvas.classList.toggle('hand', mode === 'pan');
    canvas.classList.toggle('glass', mode === 'zoom');
    if (gripOf()) scene.marks.hover = -1;
    view.draw(scene, camera);
    stats.frames++;
    stats.draws.push(performance.now() - t0);
    if (stats.draws.length > 300) stats.draws.splice(0, stats.draws.length - 300);
    if (gripOf() && cursor) app.dyn.place(cursor.sx, cursor.sy, app.objectDrag.shown());
    noteLine(st);
  }

  /** One quiet line at the top left: grips too crowded to show. (Why the view is lines only, the lines-only drawer
   * writes on the drawing itself, draw3d/wire.js.) */
  function noteLine(st) {
    let text = '';
    if (scene && scene.grips && scene.grips.sets && scene.grips.sets.length) {
      const shown = gripSetsShown(scene, camera);
      const hidden = scene.grips.sets.filter((s, k) => !shown[k]);
      if (hidden.length) {
        const names = hidden.map((s) => { const o = app.objects().find((x) => x.id === s.id); return o ? o.name : s.id; });
        text = `Zoom in to see the grips of ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`} (${plural(hidden.reduce((n, s) => n + s.count, 0), 'point')}).`;
      }
    }
    setText(note, text);
    if (note.hidden !== !text) note.hidden = !text;
    void st;
  }

  // ---------------------------------------------------------------- picking

  const local = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const objName = (id) => { const o = app.objects().find((x) => x.id === id); return o ? o.name : id; };
  const legName = (id) => { const r = app.round(); const l = r && r.legs.find((x) => x.id === id); return l ? l.name : id; };

  /** The true world point under the cursor: on a surface, else where the ray meets the ground grid's level. */
  function worldAt(sx, sy) {
    if (!scene) return null;
    const p = pointUnder(scene, camera, sx, sy);
    if (p) return { ...p, on: true };
    const q = levelPoint(camera, sx, sy, scene.grid ? scene.grid.level : 0, camera.target);
    return q ? { ...q, on: false } : null;
  }

  /** An object's own points (its kind's grips, each with its level or none), for object snap at a point prompt. */
  function objectNodes(id) {
    const o = app.objects().find((x) => x.id === id);
    const e = o ? app.shapes.entry(o) : null;
    return e ? e.grips : null;
  }

  function pickKey(key, shift) {
    const cur = app.store.get().selection;
    app.select(shift ? cur.filter((k) => k !== key) : [...new Set([...cur, key])]);
  }

  /** What a point prompt would take at a screen place: { x, y, z? }, or null where the ray meets nothing. */
  function pointAt(p) {
    if (!scene) return null;
    // An elevation only from a surface or a point that has one; a line, a curb or empty ground give the plan place only.
    const got = promptPoint(scene, camera, p.x, p.y, { snap: !!app.store.get().toggles.osnap, nodesOf: objectNodes });
    if (got) return got.point;
    const w = worldAt(p.x, p.y);
    return w ? { x: w.x, y: w.y } : null;
  }

  /** A running command's prompt answered by a click here. True when the click was taken by it. */
  function answerPrompt(p, shift = false) {
    const spec = app.runner.waiting();
    if (!spec || !scene) return false;
    if (spec.type === 'point') {
      const at = pointAt(p);
      if (at) app.runner.pick(at);
      return true;
    }
    const hit = pick3(scene, camera, p.x, p.y, { grips: false });
    const key = keyOfHit(hit), id = objIdOf(key), leg = legIdOf(key);
    if (spec.type === 'set') {
      // Empty space turns the view, so a set is picked one at a time here; its windows are drawn in the plan view.
      if (!key) return false;
      app.runner.pickSet([key], { remove: shift });
      return true;
    }
    if (spec.type === 'entity') {
      if (key) app.runner.pickEntity(key, { x: hit.point.x, y: hit.point.y }, shift);
      else app.echo('There is no object there. Click on a line, an arc or a circle.', 'error');
      return true;
    }
    if (spec.type === 'object' || spec.type === 'leg') {
      if (spec.type === 'object' && id) app.runner.pickObject(id, objName(id));
      else if (spec.type === 'object' && leg && spec.legs) app.runner.pickObject(`leg:${leg}`, legName(leg));
      else if (spec.type === 'leg' && leg) app.runner.pickLeg(leg, legName(leg));
      else if (spec.type === 'leg') app.echo('That is not a leg. Click on a leg\'s curb, splitter island or center line.', 'error');
      else app.echo(`That is not ${spec.legs ? 'an object or a leg' : 'an object'}. Click a point, a line or a surface${spec.legs ? ', or a leg' : ''}.`, 'error');
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- grips

  /** The grip drag under way: the drag itself, or the one a middle drag (pan or orbit) holds while it runs. */
  const gripOf = () => (!drag ? null : drag.mode === 'grip' ? drag : drag.resume || null);

  function startGrip(g, p, e) {
    const s = app.objectDrag.start({ id: g.id, path: g.path });
    if (!s) return;
    const from = { x: g.point.x, y: g.point.y, z: g.point.z };
    const caught = levelPoint(camera, p.x, p.y, from.z, from);
    drag = { mode: 'grip', id: g.id, path: g.path, keepNull: g.level === null, from, now: { ...from }, start: p, alt: !!e.altKey,
      grab: { x: caught.x - from.x, y: caught.y - from.y }, held: true, moved: false, sx: p.x, sy: p.y };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* the pointer is already up */ }
    if (app.store.get().toggles.dyn) {
      app.dyn.open({
        fields: app.objectDrag.fields(),
        onEnter: (vals) => { if (!drag || drag.mode !== 'grip') return; app.objectDrag.enter(vals); commitGrip(); },
      });
    }
    app.cmdPrompt(`** STRETCH ** Specify the new place of ${s.words}, or type ${app.objectDrag.fields().map((f) => f.label.toLowerCase()).join(', ')}. Hold Alt to change its elevation`);
    app.request('drag');
  }

  /** The grip follows the cursor on its own elevation; with Alt it goes up and down instead (changing Alt starts afresh there). */
  function moveGrip(p, alt) {
    if (Math.abs(p.x - drag.sx) > 2 || Math.abs(p.y - drag.sy) > 2) drag.moved = true;
    if (!drag.moved) return;
    if (alt !== drag.alt) {
      const caught = levelPoint(camera, p.x, p.y, drag.now.z, drag.now);
      Object.assign(drag, { alt, from: { ...drag.now }, start: p, grab: { x: caught.x - drag.now.x, y: caught.y - drag.now.y } });
    }
    let next;
    if (alt) next = { x: drag.from.x, y: drag.from.y, z: drag.from.z + levelChange(camera, drag.from, drag.start, p) };
    else {
      const u = levelPoint(camera, p.x, p.y, drag.from.z, drag.from);
      next = { x: u.x - drag.grab.x, y: u.y - drag.grab.y, z: drag.from.z };
    }
    drag.now = next;
    if (alt) drag.keepNull = false;
    app.objectDrag.move(drag.keepNull ? { x: next.x, y: next.y, z: null } : next);
  }

  function commitGrip() {
    drag = null;
    app.dyn.close();
    app.cmdPrompt(null);
    const res = app.objectDrag.commit();
    if (res && !res.ok) app.echo(res.error, 'error');
    else if (res && !res.nothing && res.summary) app.echo(`** STRETCH ** ${res.summary}`, 'done');
    app.request('drag');
  }

  /**
   * Puts a grip back (Esc, right click, PLAN, another command): the point where it was, the box and the STRETCH prompt
   * closed, nothing sent. A point moved here that the 3D view lost hold of is put back the same way, so the page never
   * keeps showing a point that is not saved.
   */
  function cancelDrag(quiet = false) {
    const g = gripOf();
    const stray = !g && on && app.objectDrag.active() && !app.viewport.dragging();
    if (!g && !stray) { drag = null; return false; }
    drag = null;
    app.dyn.close();
    app.cmdPrompt(null);
    app.objectDrag.cancel();
    if (!quiet) app.echo('*Cancel*', 'cancel');
    app.request('drag');
    return true;
  }

  // ---------------------------------------------------------------- the mouse

  function down(e) {
    if (e.pointerType === 'touch') { touchDown(e); return; }
    canvas.focus({ preventScroll: true });
    const p = local(e);
    if (e.button === 1) {
      e.preventDefault();
      const t = performance.now();
      if (t - lastMiddle < DBL_MS) { lastMiddle = 0; fit(); return; }
      lastMiddle = t;
      // A grip that follows the cursor (taken by a click) waits while she pans or turns the view, then follows again.
      drag = { mode: e.shiftKey ? 'orbit' : 'pan', last: p, resume: gripOf() };
      try { canvas.setPointerCapture(e.pointerId); } catch { /* up already */ }
      return;
    }
    if (e.button !== 0) return;
    if (drag && drag.mode === 'grip' && !drag.held) { commitGrip(); return; }
    if (app.viewport.spaceHeld() || app.viewport.state().panMode) {
      if (app.viewport.spaceHeld()) app.viewport.spaceUsed();
      drag = { mode: !app.viewport.spaceHeld() && app.viewport.state().panMode === 'zoom' ? 'zoom' : 'pan', last: p };
      try { canvas.setPointerCapture(e.pointerId); } catch { /* up */ }
      return;
    }
    if (answerPrompt(p, e.shiftKey)) return;
    const g = scene && !app.runner.running() ? pick3(scene, camera, p.x, p.y, { objects: false }) : null;
    if (g) { startGrip(g, p, e); return; }
    drag = { mode: 'left', start: p, last: p, shift: e.shiftKey };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* up */ }
  }

  function move(e) {
    if (e.pointerType === 'touch') { touchMove(e); return; }
    const p = local(e);
    cursorAt(p);
    if (!drag) { hover(p); return; }
    if (drag.mode === 'left' && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > MOVE_PX) drag.mode = 'orbit';
    if (drag.mode === 'orbit') { camera.orbit(p.x - drag.last.x, p.y - drag.last.y); saveSoon(); }
    else if (drag.mode === 'pan') { camera.pan(p.x - drag.last.x, p.y - drag.last.y); saveSoon(); }
    else if (drag.mode === 'zoom') { camera.zoomAt(camera.w / 2, camera.h / 2, dragZoom(drag.last.y - p.y, camera.h)); saveSoon(); }
    else if (drag.mode === 'grip') moveGrip(p, e.altKey);
    if (drag) drag.last = p;
    app.request('view');
  }

  function up(e) {
    if (e.pointerType === 'touch') { touchUp(e); return; }
    if (!drag) return;
    const p = local(e);
    if (drag.mode === 'left') {
      const shift = drag.shift || e.shiftKey;
      drag = null;
      const hit = scene ? pick3(scene, camera, p.x, p.y) : null;
      const key = keyOfHit(hit);
      if (key && !app.runner.waiting()) pickKey(key, shift);
      return;
    }
    if (drag.mode === 'grip') {
      // Only the left button places a grip: a middle click (a double one fits the view) leaves it in her hand.
      if (e.button !== 0) return;
      if (drag.moved) commitGrip();
      else { drag.held = false; app.echo('** STRETCH ** Move the cursor and click to place, or type a value. Esc puts it back.', 'prompt'); }
      return;
    }
    drag = drag.resume || null;
    app.request('view');
  }

  function cursorAt(p) {
    const w = worldAt(p.x, p.y);
    cursor = w ? { sx: p.x, sy: p.y, x: w.x, y: w.y, z: w.on ? w.z : null, visible: true } : { sx: p.x, sy: p.y, visible: false };
  }

  function hover(p) {
    if (!scene) return;
    const g = scene.grips && scene.grips.n ? pick3(scene, camera, p.x, p.y, { objects: false }) : null;
    const i = g ? g.grip : -1;
    if (i !== scene.marks.hover) scene.marks.hover = i;
    app.request('cursor');
  }

  function wheel(e) {
    e.preventDefault();
    const p = local(e);
    const choice = prefs.get('scroll', 'auto');
    const trackpadPan = !e.ctrlKey && (choice === 'pan' || (choice === 'auto' && e.deltaMode === 0 && (e.deltaX !== 0 || Math.abs(e.deltaY) < 60) && !(typeof e.wheelDeltaY === 'number' && e.wheelDeltaY !== 0 && Math.abs(e.wheelDeltaY + 3 * e.deltaY) > 1.5)));
    if (trackpadPan) camera.pan(-e.deltaX, -e.deltaY);
    else {
      const notch = e.deltaMode !== 0 || Math.abs(e.deltaY) >= 60;
      camera.zoomAt(p.x, p.y, notch ? wheelFactor(e.deltaY, e.deltaMode) : pinchFactor(e.deltaY), scene ? pointUnder(scene, camera, p.x, p.y) : null);
    }
    saveSoon();
    app.request('view');
  }

  // ---------------------------------------------------------------- touch: one finger as the left button, two to zoom and pan

  function touchDown(e) {
    e.preventDefault();
    touches.set(e.pointerId, local(e));
    if (touches.size === 1) { down({ ...pick(e), button: 0, pointerType: 'mouse' }); return; }
    if (touches.size === 2) {
      if (gripOf()) cancelDrag(true); else drag = null;
      const [a, b] = [...touches.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    }
  }
  function touchMove(e) {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, local(e));
    if (pinch && touches.size >= 2) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      camera.pan(mx - pinch.mx, my - pinch.my);
      camera.zoomAt(mx, my, d / pinch.d, scene ? pointUnder(scene, camera, mx, my) : null);
      pinch = { d, mx, my };
      saveSoon();
      app.request('view');
      return;
    }
    if (!pinch) move({ ...pick(e), pointerType: 'mouse' });
  }
  function touchUp(e) {
    touches.delete(e.pointerId);
    if (pinch) { if (!touches.size) pinch = null; return; }
    up({ ...pick(e), button: 0, pointerType: 'mouse' });
  }
  const pick = (e) => ({ clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, shiftKey: e.shiftKey, altKey: e.altKey, preventDefault() {} });

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', (e) => {
    touches.delete(e.pointerId); pinch = null;
    if (drag && drag.resume) drag = drag.resume; else if (gripOf()) cancelDrag(); else drag = null;
  });
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' && cursor) { cursor.visible = false; app.request('cursor'); } });
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('contextmenu', (e) => { if (gripOf()) { e.preventDefault(); cancelDrag(); return; } app.viewport.menu(e); });
  canvas.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
  // Alt changes the level while a grip is dragged: the browser must not take it for its own menu.
  for (const t of ['keydown', 'keyup']) window.addEventListener(t, (e) => { if (e.key === 'Alt' && gripOf()) e.preventDefault(); });
  canvas.addEventListener('dblclick', (e) => {
    const p = local(e);
    const key = scene ? keyOfHit(pick3(scene, camera, p.x, p.y)) : null;
    if (key && !app.runner.waiting()) { app.select([key]); app.ui.properties.open(); }
  });

  // ---------------------------------------------------------------- the buttons

  planBtn.addEventListener('click', () => app.runCommand('PLAN'));
  btn3.addEventListener('click', () => app.runCommand('3D'));
  for (const b of viewBtns) b.addEventListener('click', () => { named(b.dataset.view); canvas.focus({ preventScroll: true }); });
  fitBtn.addEventListener('click', () => { fit(); canvas.focus({ preventScroll: true }); });
  scaleSel.addEventListener('change', () => { setScale(Number(scaleSel.value)); canvas.focus({ preventScroll: true }); });

  function push() { views.push(camera.save()); if (views.length > 30) views.shift(); }
  /** Everything in view, from the angle she looks from. */
  function fit() { if (!scene) { wanted = 'fit'; app.request('view'); return; } push(); camera.fit(scene.bounds); saveSoon(); app.request('view'); }
  /** A named view (top, front, side, corner) of everything. */
  function named(name) {
    if (!VIEWS[name]) return false;
    if (!scene) { wanted = name; app.request('view'); return true; }
    push(); camera.view(name, scene.bounds); saveSoon(); app.request('view');
    return true;
  }
  function setScale(s) {
    if (!VSCALES.includes(s)) return false;
    camera.setVScale(s);
    prefs.set('view3.vscale', s);
    scaleSel.value = String(s);
    saveSoon();
    app.request('view');
    return true;
  }

  return {
    show, hide, frame,
    active: () => on,
    kind: () => (view ? view.kind : null),
    note: () => (view ? view.note : ''),
    camera, feeder, stats,
    scene: () => scene,
    cursor: () => (cursor && cursor.visible && Number.isFinite(cursor.x) ? cursor : null),
    dragging: () => !!gripOf(),
    cancelDrag,
    fit, named, setScale,
    /** A plan box ({x0, y0, x1, y1}) in view, with the levels drawn inside it (scene3.js levelsIn): ZOOM Window,
     * Object, Prospector's Zoom to and the checks. */
    fitBox(box) {
      if (!box || !scene) return false;
      push();
      const lv = levelsIn(scene, box) || { z0: scene.bounds.z0, z1: scene.bounds.z1 };
      camera.fit({ ...box, z0: lv.z0, z1: lv.z1 });
      saveSoon();
      app.request('view');
      return true;
    },
    zoomBy(f) { push(); camera.zoomAt(camera.w / 2, camera.h / 2, f); saveSoon(); app.request('view'); },
    previous() { const v = views.pop(); if (!v) return false; restoreCam(v); saveSoon(); app.request('view'); return true; },
    /** Whether a plan box ({minX, minY, maxX, maxY}, with minZ and maxZ when it has levels) is at least partly on the screen. */
    onScreen(b) {
      if (!b) return false;
      const lv = Number.isFinite(b.minZ) && Number.isFinite(b.maxZ) ? { z0: b.minZ, z1: b.maxZ }
        : scene ? levelsIn(scene, { x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY }) : null;
      const zs = lv ? [lv.z0, lv.z1] : scene ? [scene.bounds.z0, scene.bounds.z1] : [0, 0];
      for (const x of [b.minX, b.maxX]) for (const y of [b.minY, b.maxY]) for (const z of zs) {
        const s = camera.project({ x, y, z });
        if (s.ok && s.x >= 0 && s.y >= 0 && s.x <= camera.w && s.y <= camera.h) return true;
      }
      return false;
    },
    /** Where she is looking: new objects with no place given go there. */
    center: () => ({ x: camera.target.x, y: camera.target.y }),
    /** What a point prompt would take under the cursor, for a typed distance and what a command draws; null off the view. */
    aimed: () => (cursor && Number.isFinite(cursor.sx) ? pointAt({ x: cursor.sx, y: cursor.sy }) : null),
    /**
     * For Check myself: how this browser draws the 3D view, { kind: 'gl' | 'wire', note }. Before the view was first
     * shown, a throwaway canvas is asked whether it can draw shaded 3D (and let go at once).
     */
    probe() {
      if (view) return { kind: view.kind, note: view.note };
      let ok = false;
      try {
        const c = document.createElement('canvas');
        const g = c.getContext('webgl2');
        ok = !!g;
        const lose = g && g.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      } catch { ok = false; }
      return ok ? { kind: 'gl', note: '' } : { kind: 'wire', note: NOTES.missing };
    },
    /** For Check myself: the 3D picture drawn from scratch n times, each time in ms. */
    bench(n = 15) { return view && on ? view.bench(n) : []; },
    perf() {
      return { kind: view ? view.kind : null, note: view ? view.note : '', draw_ms: percentiles(stats.draws.slice(-120)), scene_build_ms: feeder.stats.lastBuildMs,
        scene_builds: feeder.stats.builds, drag_piece_ms: feeder.stats.lastExtraMs, vertical_scale: camera.vscale };
    },
    /** Another project was opened: its own camera is placed at its first frame, at the browser's vertical scale. */
    forget() {
      fittedFor = null; feeder.forget(); views.length = 0;
      camera.setVScale(savedScale());
      scaleSel.value = String(camera.vscale);
    },
  };
}
