// A page for the tests of the commands: the page's own drawing (app/core.js), store, changes and undo (app/sync.js with
// no server), runner and command context, with nothing drawn. What a command echoes and asks is kept, and the tests
// answer by typing, or by picking places and objects as the viewport hands them over.
//   const p = await commandPage({ objects: [...] });  await p.type('LINE 0,0 10,0');  await p.at(10, 5);  p.objects()
import { createStore, initialState } from '../../public/js/app/store.js';
import { createCore } from '../../public/js/app/core.js';
import { createSync } from '../../public/js/app/sync.js';
import { createEvaluator } from '../../public/js/app/evaluator.js';
import { commandContext } from '../../public/js/app/context.js';
import { evaluate } from '../../public/js/engine/index.js';
import { createObjectDrag } from '../../public/js/app/object-drag.js';
import { prefs } from '../../public/js/app/prefs.js';
import { COMMANDS } from '../../public/js/commands/index.js';
import { createRunner } from '../../public/js/commands/runner.js';
import { createBases } from '../../public/js/app/bases.js';

/** Lets a command go on after an answer: every promise it was waiting for settles. */
export const tick = () => new Promise((r) => setTimeout(r, 0));
export const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;

const evaluator = createEvaluator(evaluate);

/** The browser's own store (app/keep.js) in memory; `works: false` for a browser that keeps nothing. */
export function memoryKeep({ works = true } = {}) {
  const rows = new Map();
  return { rows, all: async (project) => [...rows.values()].filter((r) => r.project === project), put: async (r) => { if (works) rows.set(r.id, r); return works; }, remove: async (id) => rows.delete(id) };
}

/**
 * objects: the drawing's; layers: its own layers; selection; toggles; dialogs: stand-ins for ui/dialogs.js; api: app/api.js
 * on a server (tests/page/page-server.test.mjs), else the page keeps everything itself; project: the one to open there;
 * keep: the store attached drawings are kept in.
 */
export async function commandPage({ objects = [], layers = null, selection = [], toggles = {}, dialogs = {}, api = { hasKey: () => false }, project = null, keep = memoryKeep() } = {}) {
  for (const k of ['osnap.modes', 'pickadd', 'toggles', 'layer.now.sample', 'layers.off.sample']) prefs.set(k, undefined);
  const lines = [], prompts = [], calls = [];
  const store = createStore(initialState());
  let cursor = null;
  const record = (name) => (...args) => { calls.push([name, ...args]); };
  const view = Object.fromEntries(['zoomExtents', 'zoomFirst', 'zoomToKeys', 'zoomBox', 'zoomBy', 'zoomCenter', 'zoomToWhere', 'panMode', 'setView', 'regen', 'focusCheck', 'focusDrawing', 'saveView'].map((n) => [n, record(n)]));
  const app = Object.assign(createCore({ store, sync: () => app.sync, shown: () => { const r = evaluator.run(app.round(), app.project().rules); return r.ok ? r : null; } }), view, {
    commands: COMMANDS, evaluator,
    ui: { dialogs: { textEditor: async () => null, ...dialogs }, properties: { open: record('properties') }, layers: { open: record('layers'), toggle: record('layers') }, xrefs: { toggle: record('xrefs') } },
    bases: createBases({ keep }), pickReach: () => 4,
    echo: (text, kind = 'note') => lines.push([kind, text]),
    request: () => {},
    cancelDrag: () => false,
    viewCenter: () => ({ x: app.round().center.x + 500, y: app.round().center.y + 500 }),
    viewHeight: () => 200,
    zoomPrevious: () => { calls.push(['zoomPrevious']); return true; },
    evaluateOption: (o) => evaluator.run(o.round, app.project().rules),
    view: () => 'plan',
  });
  app.sync = createSync({ api, store, echo: app.echo, doc: null });
  await app.sync.start({ projectId: project });
  await app.bases.open(app.project().id || 'sample');
  if (objects.length || layers) store.set({ project: { ...store.get().project, ...(objects.length ? { objects } : {}), ...(layers ? { layers } : {}) } }, 'load');
  store.set({ toggles: { ...store.get().toggles, ...toggles }, selection }, 'load');
  app.objectDrag = createObjectDrag(app);
  const runner = app.runner = createRunner({
    commands: COMMANDS,
    io: { echo: app.echo, prompt: (s) => { if (s) prompts.push(s); }, cursor: () => cursor, relative: () => store.get().toggles.dyn, snapOnce: (m) => calls.push(['snapOnce', m]) },
    context: (base) => commandContext(app, base),
  });
  app.runCommand = (name, args, data) => runner.run(name, args, data);

  const page = {
    app, store, runner, lines, prompts, calls,
    objects: () => app.objects(),
    object: (id) => app.objects().find((o) => o.id === id),
    selection: () => store.get().selection,
    /** The prompt now waiting, as the command line shows it; null when nothing asks. */
    asks: () => (runner.waiting() ? prompts[prompts.length - 1].line : null),
    /** The last line said of a kind ('done', 'error', 'note'), or of any kind but prompts. */
    said: (kind = null) => { const l = lines.filter(([k]) => (kind ? k === kind : k !== 'prompt' && k !== 'command')); return l.length ? l[l.length - 1][1] : null; },
    /** Every line she types, one after another. */
    async type(...typed) { for (const t of typed) { runner.submit(t); await tick(); } },
    async enter() { await page.type(''); },
    /** A click at a place, for a point prompt; z when it was snapped to something with an elevation. */
    async at(x, y, z) { runner.pick({ x, y, ...(z === undefined ? {} : { z }) }); await tick(); },
    /** The cursor held at a place, which a distance alone is measured toward. */
    point(x, y) { cursor = { x, y }; },
    /** A click on something, where a command needs the place too ('obj:L1'), or at "Select objects:". */
    async on(key, x, y, { shift = false } = {}) {
      if (runner.waiting() && runner.waiting().type === 'set') runner.pickSet([key], { remove: shift }); else runner.pickEntity(key, { x, y }, shift);
      await tick();
    },
    /** A window at "Select objects:"; crossing when it is drawn right to left. */
    async window(x0, y0, x1, y1) {
      const crossing = x1 < x0;
      const { boxRegion } = await import('../../public/js/draw/region.js');
      const region = boxRegion({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
      runner.pickSet(app.picks.region(region, crossing), { region });
      await tick();
    },
    async fence(...pts) { runner.pickFence(pts.map(([x, y]) => ({ x, y }))); await tick(); },
    async esc() { runner.cancel(); await tick(); },
    async undo() { const r = await app.sync.undo(); await tick(); return r; },
    async redo() { const r = await app.sync.redo(); await tick(); return r; },
  };
  return page;
}

/** Objects for the tests, short to write. */
export const make = {
  line: (id, pts, more = {}) => ({ id, kind: 'line', name: `Line ${id.slice(1)}`, points: pts.map(([x, y, z = null, bulge]) => ({ x, y, z, ...(bulge ? { bulge } : {}) })), closed: false, use: null, ...more }),
  arc: (id, x, y, radius, start, end, more = {}) => ({ id, kind: 'arc', name: `Arc ${id.slice(1)}`, center: { x, y, z: null }, radius, start, end, ...more }),
  circle: (id, x, y, radius, more = {}) => ({ id, kind: 'circle', name: `Circle ${id.slice(1)}`, center: { x, y, z: null }, radius, ...more }),
  point: (id, x, y, z = null, more = {}) => ({ id, kind: 'point', name: `Point ${id.slice(1)}`, at: { x, y, z }, ...more }),
  text: (id, x, y, text, more = {}) => ({ id, kind: 'text', name: `Text ${id.slice(1)}`, at: { x, y, z: null }, text, height: 4, rotation: 0, ...more }),
};
