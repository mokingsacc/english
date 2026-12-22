// FITLEGS: points the roundabout's legs along the center lines of the roads that meet there, so the design starts on the real
// roads. The roads are alignments, lines or arcs of the drawing, or lines of a drawing attached under it; Enter takes every
// alignment. Each road going out from the circle gets a leg with its bearing and its offset; each leg keeps its own sizes, and
// one that no road goes to is removed once three or more come in (engine/roundabout/from-roads.js). When the roads meet
// somewhere else, the roundabout moves there, and a circle too small to hold them grows.
import { crossings, legsFrom } from '../engine/roundabout/from-roads.js';
import { circleWords, legOps, planWords, roadOf } from '../app/road-legs.js';
import { centerLayer } from '../app/import-look.js';
import { flatten } from '../engine/curves.js';
import { vertsAt } from '../engine/import/sheet.js';
import { listing, quadrant, whole } from '../engine/format.js';

const r2 = (v) => Math.round(v * 100) / 100;

export default {
  name: 'FITLEGS',
  aliases: ['LEGSFROMROADS'],
  description: 'Points the legs along the center lines of the roads that meet here.',
  ribbon: [
    { tab: 'roundabout', panel: 'Legs', label: 'Legs from Roads', icon: 'fitLegs', size: 'large' },
    { tab: 'ctx-round', panel: 'Modify', label: 'Legs from Roads', icon: 'fitLegs' },
    { tab: 'ctx-align', panel: 'Modify', label: 'Roundabout Legs from It', icon: 'fitLegs' },
  ],
  menu: [{ when: 'round', label: 'Legs from Roads' }, { when: 'object', kinds: ['alignment'], label: 'Point Roundabout Legs Along It' }],
  async run(ctx) {
    const aligned = ctx.objects().filter((o) => o.kind === 'alignment').map(roadOf).filter(Boolean), B = ctx.app.bases;
    const roads = ctx.selectedObjects().map(roadOf).filter(Boolean), keys = new Set();
    if (!roads.length) {
      for (;;) {
        const every = !roads.length && aligned.length > 0;
        const pick = await ctx.entity({ text: `Select the center line of ${roads.length ? 'the next road' : 'a road'}`, bases: 'too', first: centerLayer, drawn: true, ...(every ? { join: ' or ', keywords: ['Alignments'], def: 'Alignments', defValue: 'Alignments' } : {}) });
        if (!pick) break;
        if (pick === 'Alignments') { roads.push(...aligned); break; }
        const at = B && B.at(pick.key), obj = at ? null : ctx.objectAt(pick), road = at ? { name: '', pts: flatten(vertsAt(at.base.sheet, at.i)).pts } : roadOf(obj);
        if (!road) { ctx.echo('That is not a center line. Pick an alignment, a line or an arc.', 'error'); continue; }
        if (keys.has(pick.key)) { ctx.echo('That one is picked already.'); continue; }
        keys.add(pick.key);
        roads.push(road);
        if (at) ctx.echo(`Line on layer ${at.layer} of ${at.base.name}.`);
      }
    }
    if (!roads.length) return;
    const option = ctx.option(), round = option.round, ops = [];
    const rules = ctx.project().rules;
    let plan = legsFrom(round, roads, { rules });
    if (!plan.ok) {
      const meet = crossings(roads, round.center)[0];
      if (!meet) { ctx.echo(`${plan.why} Move the roundabout onto one of them first.`, 'error'); return; }
      const to = { x: r2(meet.x), y: r2(meet.y) }, far = Math.hypot(to.x - round.center.x, to.y - round.center.y);
      ops.push(ctx.op.set(option.id, 'center.x', to.x), ctx.op.set(option.id, 'center.y', to.y));
      plan = legsFrom(round, roads, { center: to, rules });
      if (!plan.ok) { ctx.echo('These roads are too short where they meet to lay legs along.', 'error'); return; }
      ctx.echo(`The roads meet ${whole(Math.round(far))} ft from the circle, so the roundabout moves there.`);
    }
    ops.push(...legOps(option, plan));
    if (!ops.length) { ctx.echo('The legs already lie along these roads.'); return; }
    const gone = round.legs.filter((l) => plan.remove.includes(l.id)).map((l) => l.name);
    const r = ctx.change(ops, `Pointed ${planWords(plan)}`);
    if (!r.ok) return;
    ctx.echo(`${listing(plan.arms.map((a) => `${quadrant(a.bearing)}${Math.abs(a.offsetLeft) >= 0.5 ? `, ${r2(Math.abs(a.offsetLeft))} ft to the ${a.offsetLeft > 0 ? 'left' : 'right'}` : ''}`))}.${gone.length ? ` Removed ${listing(gone)}: no road goes there.` : ''}`);
    const circle = circleWords(round, plan);
    if (circle) ctx.echo(circle, plan.tight ? 'error' : 'note');
  },
};
