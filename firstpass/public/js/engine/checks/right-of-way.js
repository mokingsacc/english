// Right of way: the room between the outer curbs and the lines drawn as right of way, and how much of the design lies
// beyond them. Worked out in roundabout/right-of-way.js.

import { num, whole, theLeg, sentence } from '../format.js';

export default {
  id: 'right-of-way',
  title: 'Right of way',
  order: 75,
  unit: 'ft',
  run(ctx) {
    const R = ctx.rightOfWay;
    const clear = ctx.rule('row.clear'), want = ctx.rule('row.want');
    if (!R) {
      return {
        status: 'info', value: null, unit: 'ft', limit: clear, items: [],
        explain: 'No right of way line is drawn. Draw a polyline along the edge of the land the design has to stay inside, or around a lot it has to keep out of, and set its use to Right of way in Properties. Every change is then measured against it.',
        fix: null, where: {},
      };
    }
    if (R.gap === null) {
      return {
        status: 'pass', value: null, unit: 'ft', limit: clear, items: [],
        explain: 'Every right of way line is more than 200 ft from the outer curbs.', fix: null, where: {},
      };
    }
    const status = (gap) => (gap < clear - 0.005 ? 'fail' : gap < want - 0.005 ? 'warn' : 'pass');
    const says = (r) => (r.gap < 0 ? `${r.what} runs ${num(-r.gap)} ft beyond ${r.line.name}` : `${r.what} is ${num(r.gap)} ft inside ${r.line.name}`);
    const items = R.legs.map((r) => ({ leg: r.leg, status: status(r.gap), value: r.gap, text: sentence(`${says(r)}.`) }));
    if (R.circle) items.push({ leg: null, status: status(R.circle.gap), value: R.circle.gap, text: sentence(`${says(R.circle)}.`) });
    if (R.outside >= 0.5) items.push({ leg: null, status: 'fail', value: R.outside, text: `${whole(R.outside)} square feet of the design lies beyond the right of way.` });
    const st = status(R.gap);
    const near = [...R.legs, ...(R.circle ? [R.circle] : [])].filter((r) => status(r.gap) !== 'pass');
    return {
      status: st,
      value: R.gap,
      unit: 'ft',
      limit: clear,
      items,
      explain: `The least room between an outer curb and a right of way line${clear > 0 ? `, which has to be at least ${num(clear)} ft` : ''}. ${num(want)} ft leaves room for a sidewalk and its buffer. It is measured to the curb face, so allow for the back of the curb, grading and utilities as well.`,
      fix: st === 'pass' ? null
        : `Move the roundabout away from ${theLineOf(near)}, or make ${near[0].leg ? `${near[0].what} narrower or its radius smaller` : 'the circle smaller'}.`,
      where: {
        legs: [...new Set(near.map((r) => r.leg).filter(Boolean))],
        lines: near.map((r) => ({ a: r.at, b: r.on, leg: r.leg })),
        points: near.map((r) => ({ x: r.at.x, y: r.at.y, label: r.gap < 0 ? `${num(-r.gap)} ft beyond` : `${num(r.gap)} ft` })),
      },
    };
  },
};

const theLineOf = (near) => [...new Set(near.map((r) => r.line.name))].slice(0, 2).join(' and ');
