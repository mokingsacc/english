// The clipboard commands (the keys Ctrl+C, X and V and what a copy holds are in ui/clipboard.js):
//   COPYCLIP    COPYBASE, held by a base point she gives    CUTCLIP
//   PASTECLIP   at an insertion point      PASTEORIG, at the coordinates they were copied from
// A copy goes from one of her projects to another; a layer of hers that the other project lacks is added with it.
import { clipOf } from '../ui/clipboard.js';
import { moveBy } from '../engine/transform.js';
import { layerNamed } from '../engine/layers.js';
import { objectsOf } from '../engine/objects.js';
import { isPt } from './drawing.js';

const WITHOUT = 'the roundabout is copied with its option (OPTION)';
const NONE = 'There is nothing to paste. Copy some objects first with Ctrl+C.';
const home = (label, icon, extra = {}) => ({ tab: 'home', panel: 'Clipboard', label, icon, ...extra });

const copyclip = {
  name: 'COPYCLIP',
  aliases: [],
  description: 'Copies objects to the clipboard (Ctrl+C), to paste here or in another project.',
  ribbon: [home('Copy Clip', 'copyclip')],
  menu: { when: 'object', label: 'Copy', group: 'Clipboard' },
  async run(ctx) {
    const set = await ctx.pickSet({ without: WITHOUT });
    if (set) await ctx.app.clip.write(clipOf(set.objects, ctx.project()));
  },
};
const copybase = {
  name: 'COPYBASE',
  aliases: [],
  description: 'Copies objects to the clipboard with a base point to paste them by.',
  menu: { when: 'object', label: 'Copy with Base Point', group: 'Clipboard' },
  async run(ctx) {
    const base = await ctx.point({ text: 'Specify base point' });
    if (!isPt(base)) return;
    const set = await ctx.pickSet({ without: WITHOUT });
    if (set) await ctx.app.clip.write(clipOf(set.objects, ctx.project(), base));
  },
};
const cutclip = {
  name: 'CUTCLIP',
  aliases: [],
  description: 'Moves objects to the clipboard (Ctrl+X).',
  ribbon: [home('Cut', 'cutclip')],
  menu: { when: 'object', label: 'Cut', group: 'Clipboard' },
  async run(ctx) {
    const set = await ctx.pickSet({ without: WITHOUT });
    if (!set) return;
    await ctx.app.clip.write(clipOf(set.objects, ctx.project()));
    ctx.changeAll(set.objects.map((o) => ctx.op.removeObject(o.id)));
  },
};

/** Adds what was copied, moved by a step; the layers of hers they need that this project lacks come first. */
function paste(ctx, clip, dx, dy) {
  const need = (clip.layers || []).filter((l) => l && !layerNamed(ctx.project(), l.name)).map((l) => ctx.op.putLayer(l));
  const known = new Set((clip.layers || []).map((l) => String(l && l.name).toLowerCase()));
  // A layer this project never had, from a copy that did not say what it is, would be refused: such an object goes on its kind's own.
  const add = clip.objects.map((o) => { const { layer, ...rest } = o; return layer && (known.has(layer.toLowerCase()) || layerNamed(ctx.project(), layer)) ? o : rest; })
    .map((o) => ctx.transforms([{ ...o, id: '' }], moveBy(dx, dy), { copy: true })[0]).filter(Boolean);
  const r = ctx.changeAll([...need, ...add], `Pasted ${add.length} object${add.length === 1 ? '' : 's'}`);
  if (r.ok) ctx.app.select(objectsOf(ctx.project()).slice(-add.length).map((o) => `obj:${o.id}`));
}
const pasteclip = {
  name: 'PASTECLIP',
  aliases: [],
  description: 'Pastes what was copied at an insertion point (Ctrl+V).',
  ribbon: [home('Paste', 'paste', { size: 'large', flyout: [{ label: 'Paste', icon: 'paste' }, { label: 'Paste to Original Coordinates', icon: 'paste', command: 'PASTEORIG' }] })],
  menu: { when: 'any', label: 'Paste', group: 'Clipboard' },
  async run(ctx) {
    const clip = ctx.app.clip.get();
    if (!clip) { ctx.echo(NONE, 'error'); return; }
    const list = clip.objects.map((o, i) => ({ ...o, id: `clip${i}` }));
    const p = await ctx.point({ text: 'Specify insertion point', ghost: ctx.ghosts(list, (q) => moveBy(q.x - clip.base.x, q.y - clip.base.y)) });
    if (isPt(p)) paste(ctx, clip, p.x - clip.base.x, p.y - clip.base.y);
  },
};
const pasteorig = {
  name: 'PASTEORIG',
  aliases: [],
  description: 'Pastes what was copied at the coordinates it came from.',
  menu: { when: 'any', label: 'Paste to Original Coordinates', group: 'Clipboard' },
  async run(ctx) {
    const clip = ctx.app.clip.get();
    if (!clip) { ctx.echo(NONE, 'error'); return; }
    if (clip.epsg && ctx.project().epsg && clip.epsg !== ctx.project().epsg) { ctx.echo('Those objects come from a project in another coordinate zone, so their coordinates mean another place here. Paste them at a point with PASTECLIP.', 'error'); return; }
    paste(ctx, clip, 0, 0);
  },
};

export default [pasteclip, cutclip, copyclip, copybase, pasteorig];
