// Truck turns: each design vehicle the project checks, through every movement, on the best line a careful driver could
// steer, and along any line drawn as a truck path. Worked out in roundabout/truck-turns.js when evaluate() is asked for
// them, since they take longer than everything else together.

import { num, sentence, theLeg, listing } from '../format.js';

export default {
  id: 'truck-turns',
  title: 'Truck turns',
  order: 80,
  unit: 'ft',
  run(ctx) {
    const min = ctx.rule('truck.clear.min'), want = ctx.rule('truck.clear.want');
    const T = ctx.trucks;
    if (!T) {
      return {
        status: 'info', value: null, unit: 'ft', limit: min, items: [],
        explain: ctx.trucksLater ? 'Steering the trucks through every turn. Their clearances show here in a moment.' : 'Truck turns take longer to work out, so they are not part of this answer.',
        fix: null, where: {}, late: ctx.trucksLater,
      };
    }
    if (!T.vehicles.length) {
      return {
        status: 'info', value: null, unit: 'ft', limit: min, items: [],
        explain: 'No truck is chosen to be checked. Choose the design vehicles under Truck turns in Settings.', fix: null, where: {},
      };
    }
    const all = [...T.turns, ...T.lines].filter((t) => t.gap !== null);
    const worst = all.reduce((a, b) => (a === null || b.gap < a.gap ? b : a), null);
    const count = (s) => all.filter((t) => t.status === s).length;
    const status = count('fail') ? 'fail' : count('warn') ? 'warn' : 'pass';
    // The same turn from several legs, fitting alike, is one line. The tightest come first.
    const groups = new Map();
    for (const t of T.turns) {
      const key = t.short ? `${t.vehicle} ${t.kind} ${t.status} ${t.short}` : `${t.vehicle} ${t.id}`;
      if (groups.has(key)) groups.get(key).push(t); else groups.set(key, [t]);
    }
    const nameOf = new Map(ctx.legs.map((L) => [L.id, L.name]));
    const rank = { fail: 0, warn: 1, info: 2, pass: 3 };
    const items = [...groups.values()].map((list) => {
      const [t] = list;
      const from = [...new Set(list.map((x) => x.from))];
      const same = list.length > 1 && from.length === list.length;
      const legs = from.length === ctx.legs.length ? 'every leg' : listing(from.map((id) => theLeg(nameOf.get(id) || id)));
      return {
        leg: from.length === 1 ? from[0] : null, legs: from, status: t.status, value: t.gap, turns: list.map((x) => `${x.vehicle}:${x.id}`),
        text: same ? sentence(`a ${t.vehicle} ${t.kind === 'through' ? 'going straight through' : `turning ${t.kind}`} from ${legs}: ${t.short}.`) : t.says,
      };
    });
    for (const t of T.lines) items.push({ leg: null, legs: [], status: t.status, value: t.gap, turns: [`${t.vehicle}:${t.id}`], text: t.says });
    items.sort((a, b) => rank[a.status] - rank[b.status] || (a.value ?? Infinity) - (b.value ?? Infinity));
    const bad = all.filter((t) => t.status === 'fail' || t.status === 'warn');
    return {
      status,
      value: worst ? worst.gap : null,
      unit: 'ft',
      limit: min,
      items,
      explain: `Each truck is steered along the best line a careful driver could take, keeping ${num(want)} ft from every curb where it can. Its tires have to stay at least ${num(min)} ft clear, its cab has to stay off the truck apron, and its trailer may use the apron (NCHRP Research Report 1043). The value is the closest any tire comes to a curb.`,
      fix: status === 'pass' ? null : fixFor(ctx, bad),
      where: {
        legs: [...new Set(bad.map((t) => t.from).filter(Boolean))],
        points: bad.filter((t) => t.at).map((t) => ({ x: t.at.x, y: t.at.y, label: t.gap < 0 ? `${t.vehicle} ${num(-t.gap)} ft over` : `${t.vehicle} ${num(t.gap)} ft` })),
      },
    };
  },
};

/** What to change, from the curbs the trucks come too close to. */
function fixFor(ctx, bad) {
  const near = new Map();
  for (const t of bad) if (t.curb && t.gap < ctx.rule('truck.clear.want')) near.set(t.curb.what, Math.min(near.get(t.curb.what) ?? Infinity, t.gap));
  const [first] = [...near.entries()].sort((a, b) => a[1] - b[1]);
  const says = [];
  if (first) {
    const at = first[0];
    if (at.includes('entry curb')) says.push('widen the entry or give its curb a larger radius');
    else if (at.includes('exit curb')) says.push('widen the exit or give its curb a larger radius');
    else if (at.includes('splitter island')) says.push('narrow the splitter island there or widen the lane beside it');
    else if (at.includes('center island') || at.includes('central island')) says.push('widen the truck apron');
    else says.push('make the circle bigger or its roadway wider');
  }
  if (bad.some((t) => t.cab > 0.25)) says.push('widen the circulatory roadway, so the cab stays off the truck apron');
  if (bad.some((t) => t.hardOver)) says.push('ease the tightest turn, where the wheels are hard over, with a larger curb radius');
  if (!says.length) return null;
  return sentence(`${says.join('; ')}.${first ? ` The tightest place is ${first[0]}, ${first[1] < 0 ? `${num(-first[1])} ft over` : `with ${num(first[1])} ft`}.` : ''}`);
}
