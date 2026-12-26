// The page's start: makes the store, the server link, the drawing and every panel, joins them in one `app` object that
// each part is handed, and opens the project named in the link (or her newest one, or a sample when there is no key
// or no server). The key is taken from the link (#k=) and the address bar is left without it.
// app is the one object every part is handed: the drawing itself (app/core.js), and here the view, the panels and the
// command line. Each method is named for what a part asks of it.
import { evaluate } from '../engine/index.js';
import { createStore, initialState } from './store.js';
import { createCore } from './core.js';
import { createApi, linkFor, parseLink } from './api.js';
import { createSync } from './sync.js';
import { createEvaluator, linesOf, percentiles } from './evaluator.js';
import { keepVerdicts } from './last-verdict.js';
import { createFrameMeter } from './frame-meter.js';
import { createFrames } from './frame.js';
import { prefs } from './prefs.js';
import { indexOf, roughExtents, whereBox } from './model-index.js';
import { commandContext } from './context.js';
import { objectsOf } from '../engine/objects.js';
import { roadChecks } from '../engine/road-checks.js';
import { createObjectDrag } from './object-drag.js';
import { createDrive } from './drive.js';
import { boxWithObjects } from './object-scene.js';
import { objIdOf, objKey } from './selection.js';
import { createNewerWatch } from './newer.js';
import { createAsks } from './asks.js';
import { createOffer } from '../ui/offer.js';
import { createCamera, boxOf } from '../draw/camera.js';
import { createLayers } from '../draw/layers.js';
import { drawnLabels } from '../draw/paint-objects.js';
import { OFF_AT_FIRST } from '../draw/layer-view.js';
import { createUnderlay } from '../draw/underlay.js';
import { createBases } from './bases.js';
import { createKeep } from './keep.js';
import { defaultDisplay, DISPLAY } from '../draw/colors.js';
import { COMMANDS, ribbonEntries } from '../commands/index.js';
import { createRunner } from '../commands/runner.js';
import { exportLinkAnswers } from '../commands/export.js';
import { findCommand } from '../commands/parser.js';
import { createTitlebar } from '../ui/titlebar.js';
import { createRibbon } from '../ui/ribbon.js';
import { createPalette } from '../ui/palettes.js';
import { createProspector } from '../ui/prospector.js';
import { createSettings } from '../ui/settings.js';
import { createProperties } from '../ui/properties.js';
import { createDocTabs } from '../ui/doctabs.js';
import { createViewport } from '../ui/viewport.js';
import { createView3Panel } from '../ui/view3.js';
import { createViewportControls } from '../ui/viewport-controls.js';
import { createCompass } from '../ui/compass.js';
import { createLook } from './look.js';
import { createFindMe } from '../ui/findme.js';
import { createDynInput } from '../ui/dyninput.js';
import { createPanorama } from '../ui/panorama.js';
import { createCmdline } from '../ui/cmdline.js';
import { createStatusbar } from '../ui/statusbar.js';
import { createDialogs } from '../ui/dialogs.js';
import { createLayerManager } from '../ui/layer-manager.js';
import { createXrefManager } from '../ui/xref-manager.js';
import { createTooltips } from '../ui/tooltip.js';
import { installKeys } from '../ui/keys.js';
import { installClipboard } from '../ui/clipboard.js';
import { installFileDrop } from '../ui/file-drop.js';
import { closeMenu } from '../ui/menu.js';

const $ = (id) => document.getElementById(id);

export function boot() {
  const api = createApi();
  const link = api.link;
  // The key stays in this browser (fp.key), never in the address bar, history or a screenshot.
  if (link.k) history.replaceState(null, '', location.pathname + location.search + linkFor({ p: link.p, o: link.o, act: link.do }));

  const start = initialState();
  start.display = { ...defaultDisplay(), ...pick(prefs.get('display', {}), DISPLAY.map((d) => d.key)) };
  start.toggles = { ...start.toggles, ...pick(prefs.get('toggles', {}), Object.keys(start.toggles)) };
  if (api.hasKey()) start.net = { state: 'saving', text: 'Opening the project...' };
  start.photo = { state: 'loading', text: '' };
  const store = createStore(start);

  const canvas = $('canvas');
  const camera = createCamera();
  const evaluator = createEvaluator(evaluate, { worker: makeWorker(), trucks: makeWorker(), onReady: () => app.request('eval') });
  // The meter says which view drew the frames, and in one plain line when the 3D view could draw lines only.
  const meter = createFrameMeter({ target: $('viewport'), about: () => ({ view: app.view(), line: app.view() === '3d' && app.view3.kind() === 'wire' ? app.view3.note() : '' }) });
  const views = [];
  let frames = null, layers = null, cmdline = null, runner = null, viewport = null, lastPrompt = null, photoV = 0, viewTimer = 0, shown3d = false;
  const in3d = () => !!(app.view3 && app.view3.active());

  const verdicts = keepVerdicts();
  const app = Object.assign(createCore({ store, sync: () => app.sync, shown: () => app.frameInfo().shown || null }), {
    api, camera, evaluator, meter, commands: COMMANDS, stats: { lastFrameMs: 0 }, ui: {}, lastSelfCheck: null,
    _lastShown: null,

    frameInfo: () => (frames ? frames.info() : {}),
    // The option on screen follows a grip drag (the draft's answer), so the tree, the tabs and Compare agree with the checks.
    evaluateOption: (o) => {
      if (!o) return null;
      const st = store.get();
      if ((st.draft || st.preview) && o.id === st.optionId && frames) { const f = frames.info(); if (f.result) return f.result; }
      return evaluator.full(o.round, (st.project || {}).rules, linesOf(st.project));
    },
    /** An option's answer as the panels show it, with the last verdicts of the checks still being worked out (app/last-verdict.js). */
    toldOf: (o) => (o ? verdicts.told(o.id, app.evaluateOption(o)) : null), verdicts,

    photoVersion: () => photoV,
    viewportRect: () => canvas.getBoundingClientRect(),

    // ---- the view
    /** The place a point prompt would take under the cursor, held by snap, Ortho or Polar; null when there is none. */
    aimed: () => (in3d() ? app.view3.aimed() : viewport ? viewport.aimed() : null),
    viewCenter: () => (in3d() ? app.view3.center() : camera.toWorld(camera.w / 2, camera.h / 2)),
    /** Shows a world box, and remembers the view before it for ZOOM Previous. */
    zoomBox(box, pad = 8) { if (in3d()) { app.view3.fitBox(box); return; } pushView(); fitBox(box, pad); },
    zoomBy(f) { if (in3d()) { app.view3.zoomBy(f); return; } pushView(); camera.zoomAt(camera.w / 2, camera.h / 2, f); app.request('view'); app.saveView(); },
    /** The view centered on a place, height feet from top to bottom (as it is when none is given). */
    zoomCenter(p, height = null) {
      const h = height > 0 ? height : app.viewHeight(), w = (h * camera.w) / camera.h;
      app.zoomBox({ x0: p.x - w / 2, y0: p.y - h / 2, x1: p.x + w / 2, y1: p.y + h / 2 }, 0);
    },
    /** Feet from the top of the view to its foot (in 3D, where she looks). */
    viewHeight: () => (in3d() ? app.view3.camera.h * app.view3.camera.worldPerPixel() : camera.h / camera.k),
    zoomPrevious() { if (in3d()) return app.view3.previous(); const v = views.pop(); if (!v) return false; camera.restore(v); app.request('view'); app.saveView(); return true; },
    /** What a left drag does while PAN or ZOOM runs: 'pan' or 'zoom'; null for neither. */
    panMode: (mode) => viewport.panMode(mode),
    zoomExtents() {
      if (in3d()) { app.view3.fit(); return; }
      pushView();
      const shown = app.frameInfo().shown;
      const ix = indexOf(shown);
      const all = withObjects(ix ? ix.extents : roughExtents(app.round()), app.objects()), under = app.bases.extents();
      fitBox(under ? { x0: Math.min(all.x0, under.x0), y0: Math.min(all.y0, under.y0), x1: Math.max(all.x1, under.x1), y1: Math.max(all.y1, under.y1) } : all, 28);
    },
    /** The first view: framed on the roundabout itself (model-index.js firstView) and the project's objects. */
    zoomFirst() {
      if (in3d()) { app.view3.fit(); return; }
      pushView();
      const ix = indexOf(app.frameInfo().shown);
      fitBox(withObjects(ix ? ix.firstView : roughExtents(app.round()), app.objects()), 28);
    },
    zoomToKeys(keys) {
      const ix = indexOf(app.frameInfo().shown);
      const pts = [];
      for (const k of keys) {
        const id = objIdOf(k);
        if (id) {
          const o = app.objects().find((x) => x.id === id);
          const b = o ? app.shapes.entry(o).bounds : null;
          if (b) pts.push({ x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY });
          continue;
        }
        const b = !ix ? null : k === 'round' ? ix.roundBox() : k.startsWith('leg:') ? ix.legBox(k.slice(4)) : null;
        if (b) pts.push({ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 });
      }
      // A single point has no size: a window 100 ft across round it.
      if (pts.length && pts.every((p) => p.x === pts[0].x && p.y === pts[0].y)) pts.push({ x: pts[0].x - 50, y: pts[0].y - 50 }, { x: pts[0].x + 50, y: pts[0].y + 50 });
      const box = boxOf(pts);
      if (box && in3d()) app.view3.fitBox(box);
      else if (box) { pushView(); fitBox(box, 40); }
    },
    zoomToWhere(where) {
      const box = whereBox(app.frameInfo().shown, where);
      if (box && in3d()) app.view3.fitBox(box);
      else if (box) { pushView(); fitBox(box, 60); }
    },
    saveView() {
      const p = store.get().project;
      if (p) prefs.set(`view.${p.id || 'sample'}`, camera.save());
    },
    saveViewSoon() { clearTimeout(viewTimer); viewTimer = setTimeout(app.saveView, 400); },
    layout() { if (layers) layers.resize(); },
    request(why = 'state') { if (frames && layers) frames.request(why); },
    regen() { evaluator.clear(); verdicts.forget(); if (frames) frames.forget(); photoV++; app.request('regen'); },
    focusCheck(id, zoom = false) {
      const st = store.get();
      store.set({ focusCheck: id ? { id, option: st.optionId } : null }, 'focus');
      if (!zoom || !id) return;
      const shown = app.frameInfo().shown, road = app.roadChecks().find((x) => x.id === id);
      // A road's check chooses the road, so its Properties and its profile show, and goes to what is wrong with it.
      if (road) { app.select([objKey(road.object)]); if (!road.where.points.length) { app.zoomToKeys([objKey(road.object)]); return; } }
      const c = road || (shown && shown.checks.find((x) => x.id === id));
      if (c && c.where) app.zoomToWhere(c.where);
    },
    /** What the design speed of each alignment asks of it (engine/road-checks.js). */
    roadChecks: () => roadChecks(app.objects(), app.project().rules),
    /** The plan view over the place a 3D camera that looks straight down shows, at its scale. */
    planFrom(cam3) { pushView(); camera.restore({ cx: cam3.target.x, cy: cam3.target.y, k: 1 / cam3.worldPerPixel() }); app.saveView(); },
    /** How near the cursor must be to a line to take it, in feet. */
    pickReach: () => (viewport ? viewport.reach() : 1),
    focusDrawing() { (in3d() ? $('canvas3') : canvas).focus({ preventScroll: true }); },

    // ---- plan or 3D (ui/view3.js): one drawing area, the choice remembered on this browser
    /** 'plan' or '3d'. */
    view: () => (in3d() ? '3d' : 'plan'),
    /**
     * Shows the plan or the 3D view. The selection, the running command and its prompt stay as they are; a grip drag
     * under way is put back first, with one line saying so. True when the view changed.
     */
    setView(kind, { quiet = false } = {}) {
      const want = kind === '3d' ? '3d' : 'plan';
      prefs.set('view', want);
      if (app.view() === want) return false;
      if (app.cancelDrag(true)) app.echo('The point went back where it was: changing the view ends a grip drag.', 'note');
      closeMenu();
      if (want === '3d') {
        app.view3.show({ quiet });
        if (!quiet && !shown3d) app.echo('3D view. Drag on empty space to turn it, the wheel zooms, a click selects. PLAN goes back.', 'note');
        shown3d = true;
      } else {
        app.view3.hide();
        layers.resize();
      }
      app.request('view');
      return true;
    },
    /** Whether a grip is being dragged, in either view. */
    dragging: () => !!((viewport && viewport.dragging()) || (app.view3 && app.view3.dragging())),

    // ---- commands and the command line
    runCommand(name, args = [], data = null) {
      // A transparent command (3D, PLAN) leaves a drag to the command itself (setView says what happened to it).
      const cmd = findCommand(COMMANDS, name);
      if (!(cmd && cmd.transparent)) app.cancelDrag(!app.dragging());   // a grip goes back with a word, a window just goes
      closeMenu();
      return runner.run(name, args, data);
    },
    echoCommand(name) { cmdline.echo(`Command: ${name}`, 'command'); },
    echo(text, kind = 'note') { if (cmdline && text) cmdline.echo(text, kind); },
    cmdPrompt(text) { cmdline.prompt(text ? { command: '', line: text } : lastPrompt); },
    /** Ends a drag in either view, putting a grip back (quiet: without the *Cancel* line). */
    cancelDrag(quiet = false) {
      const a = viewport ? viewport.cancelDrag(quiet) : false;
      const b = app.view3 ? app.view3.cancelDrag(quiet) : false;
      return a || b;
    },
    escape() {
      closeMenu();
      if (app.drive.stop()) return;
      if (app.cancelDrag()) return;
      if (store.get().preview && !runner.running()) { app.setPreview(null); cmdline.clearInput(); return; }
      if (viewport) viewport.panMode(null);
      const cancelled = runner.cancel();
      cmdline.clearInput();
      const st = store.get();
      if (st.selection.length || st.focusCheck) {
        store.set({ selection: [], focusCheck: null }, 'selection');
        if (!cancelled && !runner.running()) cmdline.echo('*Cancel*', 'cancel');
      }
    },
    async openProject(id) {
      // A command in progress belongs to the drawing it was started in: it ends there first, and LINE keeps its pieces there.
      if (runner.waiting() && runner.cancel({ all: true })) await new Promise((r) => setTimeout(r));
      const r = await sync.open(id);
      if (r.ok) writeHash();
      return r;
    },
  });

  /** The evaluate worker (app/eval-worker.js), or null where module workers cannot start: then all runs stay here. */
  function makeWorker() {
    try { return new Worker(new URL('./eval-worker.js', import.meta.url), { type: 'module' }); } catch { return null; }
  }
  function pick(obj, keys) {
    const out = {};
    if (obj && typeof obj === 'object') for (const k of keys) if (typeof obj[k] === 'boolean') out[k] = obj[k];
    return out;
  }
  function pushView() { views.push(camera.save()); if (views.length > 30) views.shift(); }
  /** A view box ({x0, y0, x1, y1}) grown to take in every object (their boxes from the shape cache). */
  const withObjects = (box, objects) => boxWithObjects(box, objects, app.shapes);
  function fitBox(box, pad) {
    if (!box) return;
    layers.size(camera);
    camera.fit(box, pad);
    app.request('view');
    app.saveView();
  }
  function writeHash() {
    const st = store.get();
    if (!st.project || !st.project.id) return;
    const want = linkFor({ p: st.project.id, o: st.optionId });
    if (location.hash !== want) history.replaceState(null, '', location.pathname + location.search + want);
  }

  // ---- the drawing
  app.objectDrag = createObjectDrag(app);
  app.drive = createDrive({ request: app.request });
  frames = createFrames(app);
  layers = createLayers(canvas, { onFrame: () => frames.frame() });
  app.layers = layers;
  app.frames = frames;
  const underlay = createUnderlay({
    tileUrl: api.tileUrl,
    epsgOf: () => (store.get().project ? store.get().project.epsg : 2226),
    onChange: () => { photoV++; app.request('view'); },
    onStatus: (s) => store.set({ photo: { state: s.state, text: s.text, why: s.why } }, 'photo'),
  });
  // The photo for the layers (draw/layers.js keeps it in its own bitmap): on when the Photo display layer is on, placed
  // in the project's zone at its site's latitude, both read again on every paint (her site can move to another zone).
  const siteLat = () => { const p = store.get().project; return p && p.site && Number.isFinite(p.site.lat) ? p.site.lat : 38.5; };
  app.underlayFace = {
    on: () => !!store.get().display.photo,
    key: () => `${photoV}|${store.get().project ? store.get().project.epsg : ''}|${siteLat()}`,
    paint: (c, cam, dpr) => underlay.paint(c, cam, dpr, { on: !!store.get().display.photo, lat: siteLat() }),
    busy: () => underlay.busy(),
  };

  // The drawings attached under the design, kept in this browser (app/bases.js).
  app.bases = createBases({ keep: createKeep(), request: app.request });

  // ---- the panels
  const ui = app.ui;
  ui.titlebar = createTitlebar(app, $('titlebar'));
  ui.ribbon = createRibbon(app, $('ribbon'), ribbonEntries(COMMANDS));
  // First widths follow the screen, so a 13 inch laptop keeps room for the drawing; her own widths are remembered.
  const firstWidth = (share, lo, hi) => Math.round(Math.max(lo, Math.min(hi, window.innerWidth * share)));
  ui.toolspace = createPalette(app, $('toolspace'), { id: 'toolspace', name: 'Toolspace', side: 'left', width: firstWidth(0.19, 220, 280), tabs: [{ id: 'prospector', label: 'Prospector' }, { id: 'settings', label: 'Settings' }] });
  ui.prospector = createProspector(app, ui.toolspace.bodies.prospector);
  ui.settings = createSettings(app, ui.toolspace.bodies.settings);
  ui.properties = createPalette(app, $('properties'), { id: 'properties', name: 'Properties', side: 'right', width: firstWidth(0.21, 240, 300), min: 220 });
  ui.propertiesView = createProperties(app, ui.properties.bodies.main);
  ui.doctabs = createDocTabs(app, $('doctabs'));
  ui.panorama = createPanorama(app, $('panorama'));
  cmdline = ui.cmdline = app.cmdline = createCmdline(app, $('cmdline'));
  ui.statusbar = createStatusbar(app, $('statusbar'));
  ui.dialogs = createDialogs(app);
  ui.layers = createLayerManager(app);
  ui.xrefs = createXrefManager(app);
  app.dyn = createDynInput(app, $('viewport'));
  ui.findMe = createFindMe(app, $('viewport'));
  viewport = app.viewport = createViewport(app, canvas);
  app.view3 = ui.view3 = createView3Panel(app, $('viewport'));
  app.look = createLook(app, $('app'));
  ui.controls = createViewportControls(app, $('viewport'));
  ui.compass = createCompass(app, $('viewport'));
  // The view she used last on this browser; a lines-only 3D view says why once the project is open.
  if (prefs.get('view', 'plan') === '3d') { app.view3.show({ quiet: true }); shown3d = true; }
  createTooltips(document.body);

  runner = app.runner = createRunner({
    commands: COMMANDS,
    io: {
      echo: (t, kind) => app.echo(t, kind),
      prompt: (s) => { lastPrompt = s; cmdline.prompt(s); if (viewport) viewport.prompted(s); app.request('prompt'); },
      cursor: () => app.aimed(),
      relative: () => store.get().toggles.dyn,
      snapOnce: (mode) => viewport.snapOnce(mode),
    },
    context: (base) => commandContext(app, base),
  });

  // ---- the server
  const sync = app.sync = createSync({
    api, store,
    echo: (t, kind) => app.echo(t, kind),
    onStop: (why) => app.stopped(why),
    onProject: (project, why) => {
      if (why === 'load') {
        const id = project.id || 'sample';
        store.set({ layersOff: prefs.get(`layers.off.${id}`, OFF_AT_FIRST), layer: prefs.get(`layer.now.${id}`, null) }, 'layers');
        app.picks.previous = [];
        app.bases.open(id);
        frames.forget(); verdicts.forget(); views.length = 0; app.view3.forget(); restoreView(project); writeHash(); evaluator.warm(project.options[0].round, project.rules);
      }
      objectsArrived(project, why);
    },
  });

  // Objects that came in from Claude (or another window), or changed or went while she was dragging one of their points:
  // the drag goes on over the object as it is now, or stops with one line saying why (app/object-drag.js holdOver).
  let knownObjects = null;
  function objectsArrived(project, why) {
    const list = objectsOf(project);
    const held = app.objectDrag.follow(project);
    if (held && held.stopped) app.cancelDrag(true);
    if (held) app.echo(held.text, 'note');
    const before = knownObjects;
    knownObjects = new Set(list.map((o) => o.id));
    if (why !== 'remote' || !before) return;
    const v = camera.visible();
    // In 3D the camera stays where she left it (fitted only on Fit): a new object out of its sight is named.
    const away = list.filter((o) => !before.has(o.id)).filter((o) => {
      const b = app.shapes.entry(o).bounds;
      if (b && in3d()) return !app.view3.onScreen(b);
      return b && (b.maxX < v.x0 || b.minX > v.x1 || b.maxY < v.y0 || b.minY > v.y1);
    });
    if (away.length) app.echo(`${away.length === 1 ? `${away[0].name} is` : `${away.length} new objects are`} off the screen. ZOOM Extents shows ${away.length === 1 ? 'it' : 'them'}.`, 'note');
  }

  // Her input keeps the poll at its quick pace; the window's focus asks the server at once (sync.js). Moves are counted
  // at most once a second, so a drag does no more work than before.
  for (const t of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(t, () => sync.active(), { capture: true, passive: true });
  let lastMove = 0;
  window.addEventListener('pointermove', (e) => { if (e.timeStamp - lastMove > 1000) { lastMove = e.timeStamp; sync.active(); } }, { capture: true, passive: true });
  window.addEventListener('focus', () => sync.wake());

  function restoreView(project) {
    layers.size(camera);
    const saved = prefs.get(`view.${project.id || 'sample'}`, null);
    if (!saved || !camera.restore(saved)) {
      const o = project.options[0];
      const res = evaluator.run(o.round, project.rules, linesOf(project));
      const ix = indexOf(res && res.ok ? res : null);
      // Framed on the roundabout and the objects; ZOOM Extents takes in the roads too.
      camera.fit(withObjects(ix ? ix.firstView : roughExtents(o.round), objectsOf(project)), 28);
    }
    app.request('view');
  }

  store.on((s, why) => { frames.request(why); if (why === 'option') writeHash(); });
  installKeys(app);
  installClipboard(app);
  installFileDrop(app, $('viewport'));
  window.addEventListener('resize', () => layers.resize());
  // Asked before the page goes: what is not saved yet, and what a command has drawn but not ended (LINE's pieces so far).
  window.addEventListener('beforeunload', (e) => { if (sync.waiting() || runner.running()) { e.preventDefault(); e.returnValue = ''; } });

  // What a problem report carries from this page (report.js merges the parts).
  const parts = (window.fpParts = window.fpParts || {});
  parts.page = () => {
    const st = store.get();
    return { project_id: st.project && st.project.id, option: st.optionId, selection: st.selection, view: app.view(), project: st.project, sync: { mode: sync.mode(), waiting: sync.waiting(), net: st.net.text }, photo: st.photo.text || st.photo.state, command_lines: cmdline.lastLines(12) };
  };
  parts.perf = () => ({ perf: { frames: meter.summary(), evaluate_ms: percentiles(evaluator.times.slice(-60)), evaluate_worker_ms: percentiles(evaluator.workerTimes.slice(-60)), draw_ms: percentiles(layers.stats.draws.slice(-120)), last_frame_ms: app.stats.lastFrameMs, view: app.view(), view3: app.view3.perf() } });
  // A small read-only face for the browser tests and for looking into the page from the console.
  window.fpPage = {
    state: () => store.get(), info: () => frames.info(), meter, layers: layers.stats, camera, evaluator, ready: null,
    shapes: app.shapes.stats, checkNewer: () => newer.check(), offer: () => offer.shown(), labels: drawnLabels, stats: app.stats,
    view3: app.view3, cursor: () => app.viewport.state().cursor, currentLayer: () => app.currentLayer(), layersOff: () => app.store.get().layersOff.slice(),
    profile: () => ui.panorama.view('profile').facts(), driving: () => !!app.drive.now(),
  };

  // What the chat has worked out on this computer (app/asks.js).
  app.asks = createAsks({ api, echo: app.echo });
  // A project that appears while the page is open, such as one Claude made with new_project: offered once (app/newer.js).
  const offer = ui.offer = createOffer(app, $('viewport'));
  const newer = createNewerWatch({ api, current: () => (store.get().project || {}).id || null, onNew: (p) => offer.show(p) });
  store.on((s, why) => { if (why === 'load' && s.project && s.project.id) { newer.seen(s.project.id); if (offer.shown() && offer.shown().id === s.project.id) offer.hide(); } });
  // A link to another project pasted into this tab's address bar changes only the part after #: open that project.
  window.addEventListener('hashchange', () => {
    const l = parseLink(location.hash);
    const cur = store.get().project;
    if (!l.p || !cur || sync.mode() !== 'server') return;
    // The option and the action a link names count here as they do in a link the page starts with.
    const act = () => { if (l.o) app.setOption(l.o); const answers = exportLinkAnswers(l.do); if (answers) { writeHash(); app.runCommand('EXPORT', answers); } };
    if (l.p === cur.id) { if (l.o || l.do) act(); return; }
    app.openProject(l.p).then((r) => { if (!r.ok) { app.echo(r.error, 'error'); writeHash(); } else { app.echo(`Opened "${r.project.name}".`, 'done'); act(); } });
  });

  app.echo('First Pass. Type a command, or click a button on the ribbon. F1 lists every command.', 'note');
  const ready = sync.start({ projectId: link.p || null, optionId: link.o || null }).then(() => {
    const st = store.get();
    app.echo(`${sync.mode() === 'server' ? 'Opened' : 'Showing'} "${st.project.name}". ${st.net.text}`, 'note');
    if (app.view() === '3d' && app.view3.note()) app.echo(app.view3.note(), 'note');
    app.request('load');
    if (sync.mode() === 'server') { newer.start(); app.asks.start(); }
    // do=export-<format>, such as export-dxf or export-landxml: EXPORT with the file type answered, so it saves at once.
    const exportAnswers = exportLinkAnswers(link.do);
    if (exportAnswers) {
      writeHash();
      app.runCommand('EXPORT', exportAnswers);
    }
    return true;
  }).catch((e) => { console.error(e); app.echo(`The page could not open the project: ${e.message}. Use Report a problem.`, 'error'); return false; });
  window.fpPage.ready = ready;
  return app;
}

boot();
