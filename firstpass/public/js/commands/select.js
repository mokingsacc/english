// Commands that choose what the next ones work on, and what holds the cursor when a point is picked:
//   SELECT    QSELECT, by kind, layer or words    SELECTSIMILAR, everything of the same kind on the same layer
//   OSNAP (OS), DSETTINGS (DS, SE)    Drafting Settings
import { objKey } from '../app/selection.js';
import { typeNameOf } from '../engine/objects.js';
import { layerOf, sameName } from '../engine/layers.js';

const select = {
  name: 'SELECT',
  aliases: [],
  description: 'Selects objects; they stay selected for the next command.',
  noRepeat: true,
  async run(ctx) {
    const set = await ctx.pickSet({ legs: 'leg', fresh: true });
    // The set is let go when a command ends; SELECT's is what it is for.
    if (set) ctx.onEnd(() => ctx.select(set.keys));
  },
};
const qselect = {
  name: 'QSELECT',
  aliases: [],
  description: 'Selects every object of a kind, on a layer, or with certain words.',
  ribbon: [{ tab: 'home', panel: 'Utilities', label: 'Quick Select', icon: 'quickSelect' }],
  menu: { when: 'any', label: 'Quick Select...' },
  transparent: 'word',
  async run(ctx) { ctx.ui.dialogs.quickSelect(); },
};
const similar = {
  name: 'SELECTSIMILAR',
  aliases: [],
  description: 'Selects every object of the same kind on the same layer as the ones picked.',
  ribbon: [{ tab: 'home', panel: 'Utilities', label: 'Select Similar', icon: 'quickSelect' }],
  menu: { when: 'object', label: 'Select Similar' },
  async run(ctx) {
    const set = await ctx.pickSet({ without: 'the roundabout has no like in the drawing' });
    if (!set) return;
    const lv = ctx.app.layerView();
    const like = ctx.objects().filter((o) => lv.shows(o) && set.objects.some((s) => typeNameOf(s) === typeNameOf(o) && sameName(layerOf(s), layerOf(o))));
    ctx.onEnd(() => { ctx.select(like.map((o) => objKey(o.id))); });
    ctx.echo(`${like.length} selected.`, 'done');
  },
};
const settings = (name, aliases, description) => ({ name, aliases, description, transparent: 'word', async run(ctx) { ctx.ui.dialogs.draftingSettings(); } });

export default [select, qselect, similar,
  settings('OSNAP', ['OS'], 'Sets which places the cursor snaps to.'),
  settings('DSETTINGS', ['DS', 'SE'], 'Drafting Settings: snaps, polar tracking and dynamic input.')];
