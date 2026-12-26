// A page with nothing shown: the drawing (app/core.js), its changes and undo (app/sync.js), the command runner and what each
// command is handed, all as on the page she sees, with no window, no canvas and no server. Commands typed from a chat run on
// one (app/asks/commands.js), and so do the tests of the commands (tests/page/command-page.mjs).
//   const p = createUnseen({ project, optionId, echo });  await p.start();  p.runner.submit('LINE 0,0 10,0');  await p.settled()
//   p.app    the object the page's parts are handed          p.store   its state
//   p.settled(ms) -> true once nothing runs or a prompt waits for an answer; false when that takes longer
import { createStore, initialState } from './store.js';
import { createCore } from './core.js';
import { createSync } from './sync.js';
import { createEvaluator } from './evaluator.js';
import { createObjectDrag } from './object-drag.js';
import { createBases } from './bases.js';
import { commandContext } from './context.js';
import { evaluate } from '../engine/index.js';
import { COMMANDS } from '../commands/index.js';
import { createRunner } from '../commands/runner.js';

/** A browser store that keeps nothing (app/keep.js): no drawing is attached on such a page. */
export const NO_KEEP = { all: async () => [], put: async () => false, remove: async () => false };
const NO_SERVER = { hasKey: () => false };
const VIEW = ['zoomExtents', 'zoomFirst', 'zoomToKeys', 'zoomBox', 'zoomBy', 'zoomCenter', 'zoomToWhere', 'panMode', 'setView', 'regen', 'focusCheck', 'focusDrawing', 'saveView'];

/** Every window: opening one says that it cannot be done here. */
const WINDOWS = (() => {
  const shut = () => { throw new Error('That opens a window on her screen, so it cannot be done from here.'); };
  const one = new Proxy({}, { get: () => shut });
  return new Proxy({}, { get: () => one });
})();

/**
 * echo(text, kind): what a command says     prompt(spec | null): what it asks     ui: stand-ins for the windows     view: for the view's own methods
 * cursor() -> the place the cursor is at, or null     relative() -> whether a plain x,y is a step from the last point (never, unless given)
 */
export function createUnseen({ project = null, optionId = null, api = NO_SERVER, keep = NO_KEEP, evaluator = createEvaluator(evaluate), ui = WINDOWS, view = {}, echo = () => {}, prompt = () => {}, cursor = () => null, relative = () => false, snapOnce = () => {} } = {}) {
  const store = createStore(initialState());
  const app = Object.assign(createCore({ store, sync: () => app.sync, shown: () => { const r = evaluator.run(app.round(), app.project().rules); return r.ok ? r : null; } }),
    Object.fromEntries(VIEW.map((n) => [n, () => {}])), {
      api, commands: COMMANDS, evaluator, ui, echo,
      bases: createBases({ keep }), pickReach: () => 4,
      request: () => {},
      cancelDrag: () => false,
      viewCenter: () => ({ x: app.round().center.x, y: app.round().center.y }),
      viewHeight: () => 200,
      zoomPrevious: () => true,
      evaluateOption: (o) => evaluator.run(o.round, app.project().rules),
      view: () => 'plan',
    }, view);
  app.sync = createSync({ api, store, echo, doc: null, onStop: (why) => app.stopped(why) });
  app.objectDrag = createObjectDrag(app);
  const runner = app.runner = createRunner({ commands: COMMANDS, io: { echo, prompt, cursor, relative: () => relative(app), snapOnce }, context: (base) => commandContext(app, base) });
  app.runCommand = (name, args, data) => runner.run(name, args, data);

  return {
    app, store, runner,
    /** Opens the project given, or the one of that id on the server. */
    async start(id = null) {
      if (project) app.sync.show(project); else await app.sync.start({ projectId: id });
      if (optionId) app.setOption(optionId);
      await app.bases.open(app.project().id || 'sample');
    },
    async settled(ms = 30000) {
      const end = Date.now() + ms;
      for (;;) {
        await new Promise((r) => setTimeout(r, 0));
        const w = runner.waiting();
        if (!runner.running() || (w && w.type !== 'wait')) return true;
        if (Date.now() > end) return false;
      }
    },
  };
}
