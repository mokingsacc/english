// POINT (PO): places points, each with an optional level, such as spot levels or survey shots (docs/design.md Phase 2).
// She clicks or types each place ("x,y", or "x,y,z" with the level); the level prompt follows, its default the last
// level given (or the level of an object's point she snapped to), so a run of points at one level is a click and Enter
// each. Each point is its own change, so U takes back the last one. Enter at the place prompt ends.
import { LEVEL } from '../engine/kinds/fields.js';

const fin = Number.isFinite;
const r3 = (v) => Math.round(v * 1000) / 1000;

export default {
  name: 'POINT',
  aliases: ['PO'],
  description: 'Places points, each with a level if you give one.',
  ribbon: [
    { tab: 'home', panel: 'Draw', label: 'Point', icon: 'point', size: 'large' },
  ],
  async run(ctx) {
    let lastLevel = null, made = 0;
    for (;;) {
      const p = await ctx.point({ text: made ? 'Specify next point, or Enter to end' : 'Specify a point' });
      if (p === null || typeof p !== 'object') break;
      let z = fin(p.z) ? p.z : null;
      if (!fin(p.z)) {
        const v = await ctx.number({
          text: 'Specify its level (ft)', keywords: ['None'], def: lastLevel === null ? 'None' : lastLevel,
          defValue: lastLevel === null ? 'None' : lastLevel, min: LEVEL.min, max: LEVEL.max, unit: 'ft',
        });
        z = v === 'None' || v === null ? null : v;
      }
      lastLevel = z;
      const r = ctx.change([ctx.op.addObject({ kind: 'point', at: { x: r3(p.x), y: r3(p.y), z: z === null ? null : r3(z) } })]);
      if (!r || !r.ok) break;
      made++;
    }
  },
};
