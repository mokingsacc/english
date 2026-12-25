// Your limits: every limit of her own (engine/limits.js), each on its own line with the figure nearest to breaking it.

import { limitsOf, judge } from '../limits.js';
import { measuresOfShape } from '../measures.js';

export default {
  id: 'limits',
  title: 'Your limits',
  order: 15,
  unit: 'broken',
  run(ctx) {
    const mine = limitsOf(ctx.rules.own);
    if (!mine.length) {
      return {
        status: 'info', value: null, unit: 'broken', limit: null, items: [],
        explain: 'You have set no limits of your own. LIMITS holds any figure of the design at a value you choose, on every leg or on one: an entry speed, an entry angle, the room to a line, a truck\'s clearance.',
        fix: null, where: {},
      };
    }
    const figures = measuresOfShape(ctx, ctx.rules), names = new Map(ctx.legs.map((L) => [L.id, L.name]));
    const items = mine.map((l) => { const j = judge(l, figures, names); return { leg: j.worst && j.worst.of === 'leg' ? j.worst.leg : null, status: j.status, value: j.worst ? j.worst.value : null, text: j.says, limit: l.id }; });
    const broken = items.filter((i) => i.status === 'fail'), judged = items.filter((i) => i.status !== 'info');
    const more = broken.length - 2;
    return {
      status: broken.length ? 'fail' : judged.length ? 'pass' : 'info',
      value: judged.length ? broken.length : null,
      unit: 'broken',
      limit: null,
      items: [...items].sort((a, b) => (a.status === 'fail' ? 0 : 1) - (b.status === 'fail' ? 0 : 1)),
      explain: broken.length ? `${broken.slice(0, 2).map((i) => i.text).join(' ')}${more > 0 ? ` ${more} more ${more === 1 ? 'is' : 'are'} broken: open this line to see ${more === 1 ? 'it' : 'them'}.` : ''}` : `${mine.length === 1 ? 'The limit' : `The ${mine.length} limits`} you set for this project with LIMITS. Each line has the leg or truck nearest to breaking it.`,
      fix: broken.length ? `Change the design until ${broken.length === 1 ? 'it is' : 'they are'} back inside your limits, or let Find a Design look for a shape that keeps them all.` : null,
      where: { legs: [...new Set(broken.map((i) => i.leg).filter(Boolean))] },
    };
  },
};
