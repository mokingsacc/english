// LEG: adds a leg at a typed bearing or toward a picked point (the default is the middle of the widest gap).
import { freeBearing } from '../app/ops.js';
import { quadrant } from '../engine/format.js';

export default {
  name: 'LEG',
  aliases: ['ADDLEG'],
  description: 'Adds a leg at a bearing you type or pick.',
  ribbon: [
    { tab: 'home', panel: 'Create Design', label: 'Add Leg', icon: 'leg', size: 'large' },
    { tab: 'roundabout', panel: 'Legs', label: 'Add Leg', icon: 'leg', size: 'large' },
    { tab: 'ctx-round', panel: 'Modify', label: 'Add Leg', icon: 'leg' },
  ],
  menu: { when: 'any', label: 'Add Leg' },
  async run(ctx) {
    const round = ctx.round();
    const free = freeBearing(round.legs);
    const v = await ctx.point({ text: 'Specify bearing of the new leg or pick a point', def: quadrant(free), defValue: free, allowNumber: true, base: round.center, band: 'bearing' });
    if (v === null) return;
    const b = typeof v === 'number' ? v : Math.round(ctx.bearingTo(v) * 2) / 2 % 360;   // a click goes to the nearest half degree
    const r = ctx.change([ctx.op.addLeg(ctx.option().id, b)], undefined, { quiet: true });
    if (r && r.ok && !r.nothing) {
      const legs = ctx.round().legs;
      const added = legs[legs.length - 1];
      ctx.echo(`Added ${ctx.legWords(added)} at a bearing of ${quadrant(b)}.`);
      ctx.select([`leg:${added.id}`]);
    }
  },
};
