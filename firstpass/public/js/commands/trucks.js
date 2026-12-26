// The truck commands:
//   TRUCKTURNS (TT)   opens the Truck Turns window and shows the tightest turn of each truck on the drawing
//   DRIVE (VTDRIVE)   runs one truck through one turn: which truck, the leg it comes from and the leg it leaves by
// Which trucks are checked is a design limit of the project (Settings, or the boxes at the top of the window).
import { VEHICLES, shownTurns, turnKey } from '../engine/index.js';
import { TRUCK_LAYERS } from '../draw/layer-view.js';

/** The truck turns of the shape on screen, or null after saying why there are none yet. */
function turnsNow(ctx) {
  const shown = ctx.app.shown();
  const T = shown && shown.trucks;
  if (T && T.turns.length + T.lines.length) return T;
  ctx.echo(!shown ? 'The shape cannot be built, so there are no turns to steer.'
    : !T ? 'The truck turns are still being worked out. Try again in a second.'
      : 'No truck is ticked. Tick one in the Truck Turns window.', 'error');
  return null;
}

const truckturns = {
  name: 'TRUCKTURNS',
  aliases: ['TT', 'TURNS'],
  description: 'Opens the Truck Turns window: every truck through every turn, and how close it comes to a curb.',
  ribbon: [
    { tab: 'analyze', panel: 'Design Checks', label: 'Truck Turns', icon: 'truck', size: 'large' },
    { tab: 'ctx-round', panel: 'Analyze', label: 'Truck Turns', icon: 'truck', size: 'large' },
  ],
  async run(ctx) {
    ctx.app.showLayers(TRUCK_LAYERS, true);
    ctx.ui.panorama.show('trucks');
  },
};

const drive = {
  name: 'DRIVE',
  aliases: ['VTDRIVE'],
  description: 'Runs a truck through a turn on the drawing.',
  ribbon: [{ tab: 'analyze', panel: 'Design Checks', label: 'Drive', icon: 'drive', size: 'large' }],
  async run(ctx) {
    const T = turnsNow(ctx);
    if (!T) return;
    const all = [...T.turns, ...T.lines];
    const tightest = shownTurns(ctx.app.shown()).reduce((a, b) => (!a || b.gap < a.gap ? b : a), null);
    const from = await ctx.leg({ text: 'Specify the leg the truck comes from', keywords: ['Tightest'], def: 'Tightest' });
    let turn = tightest;
    if (from && from !== 'Tightest') {
      const to = await ctx.leg({ text: 'Specify the leg it leaves by' });
      if (!to) return;
      const some = all.filter((t) => t.from === from && t.to === to);
      if (!some.length) { ctx.echo('No truck is steered between those legs.', 'error'); return; }
      const names = VEHICLES.map((v) => v.id).filter((id) => some.some((t) => t.vehicle === id));
      const id = names.length === 1 ? names[0] : await ctx.keyword({ text: 'Enter truck', keywords: names, def: names[names.length - 1] });
      turn = some.find((t) => t.vehicle === (id || names[names.length - 1]));
    }
    if (!turn || !turn.places) { ctx.echo('That turn cannot be steered, so there is nothing to drive.', 'error'); return; }
    ctx.app.showLayers(TRUCK_LAYERS, true);
    ctx.app.store.set({ turns: [turnKey(turn)] }, 'turns');
    ctx.echo(turn.says);
    ctx.app.drive.start(turn);
  },
};

export default [truckturns, drive];
