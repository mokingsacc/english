// Grades and earthwork: how the roundabout lies in the ground (roundabout/graded.js). The slope across the circle, the
// grade of each leg beside it and further out, its vertical curves, how far the side slopes reach, and the cut and fill.

import { num, whole, theLeg, sentence, listing, compassName } from '../format.js';

const TINY = 0.005;
const up = (g) => (Math.abs(g) < 0.05 ? 'level' : `${num(Math.abs(g))}% ${g > 0 ? 'up' : 'down'}`);

export default {
  id: 'grades',
  title: 'Grades and earthwork',
  order: 85,
  unit: 'percent',
  run(ctx) {
    const D = ctx.grading, want = ctx.rule('grade.entry.want'), most = ctx.rule('grade.entry.max');
    if (!D) {
      return {
        status: 'info', value: null, unit: 'percent', limit: most, items: [],
        explain: ctx.gradingLater ? 'Setting the roundabout on the ground. Its grades, cut and fill show here in a moment.' : 'The surface, its grades and its cut and fill take longer to work out, so they are not part of this answer.',
        fix: null, where: {}, late: ctx.gradingLater,
      };
    }
    const items = [], fixes = [], lines = [], points = [], against = new Map();
    /** against: what the value is held to, [limit, unit], for the row's own two figures when this is the line that decides. */
    const add = (status, leg, value, text, held = []) => { const i = { leg, status, value, text: sentence(text) }; items.push(i); against.set(i, held); return status !== 'pass' && status !== 'info'; };
    const noGround = !D.ground, own = ctx.round.elevation !== null || ctx.round.tilt !== null || ctx.round.legs.some((L) => L.grade !== null);
    if (noGround && !own) {
      return {
        status: 'info', value: null, unit: 'percent', limit: most, items: [],
        explain: 'There is no ground in this drawing, so the roundabout lies flat at elevation 0. Draw or import a surface of the ground: the roundabout is then set on it by itself, its legs are run out to meet it, and the cut and fill are worked out.',
        fix: null, where: {},
      };
    }

    const top = ctx.rule('grade.circle.max'), { tilt, tiltBearing } = D.used, out = D.circle.outward;
    if (add(out > top + TINY ? 'fail' : 'pass', null, out, `${tilt < 0.05 ? 'the circle lies level' : `the circle leans ${num(tilt)}% down to the ${compassName(tiltBearing).name.toLowerCase()}`}, so its roadway slopes outward by ${num(out)}% at most.`, [top, 'percent'])) {
      fixes.push(`make the circle tilt at most ${num(Math.max(0, top - ctx.rule('grade.circ')))}%`);
    }
    const crest = ctx.rule('grade.leg.max');
    for (const L of D.legs) {
      const g = L.grades[0], leg = theLeg(L.name), steep = Math.abs(g);
      const st = steep > most + TINY ? 'fail' : steep > want + TINY ? 'warn' : 'pass';
      const far = L.grades.length > 1 && L.met ? `, then ${up(L.grades[1])} to the tie-in ${whole(L.length)} ft out` : '';
      if (add(st, L.leg, g, `${leg} leaves the circle ${up(g)}${far}.`, [most, 'percent'])) fixes.push(`flatten ${leg} beside the circle`);
      if (Math.abs(L.steepest) > crest + TINY && add('warn', L.leg, L.steepest, `${leg} is ${num(Math.abs(L.steepest))}% at its steepest, and ${num(crest)}% is the most advised.`, [crest, 'percent'])) fixes.push(`tie ${leg} in further out, or ${L.steepest > 0 ? 'raise' : 'lower'} the circle`);
      const short = L.pvis.filter((v) => v.need !== null && !(v.k >= v.need - 0.05));
      if (short.length) {
        const v = short.reduce((a, b) => ((b.k ?? 0) / b.need < (a.k ?? 0) / a.need ? b : a));
        if (add('warn', L.leg, v.k ?? 0, `the ${v.kind} curve of ${leg}, ${whole(v.length)} ft long, bends quicker than advised: ${num(v.k ?? 0)} ft for each percent, not ${num(v.need)}.`, [v.need, 'ft per %'])) fixes.push(`tie ${leg} in further out`);
      }
      if (D.ground && !L.met) add('info', L.leg, null, `${D.ground.name} does not reach the end of ${leg}, so it does not tie in.`);
    }
    if (D.ground && !D.ground.covers) add('warn', null, null, `${D.ground.name} does not lie under the whole circle, so the roundabout is not set on it.`);
    if (D.open) add('warn', null, D.open, `side slopes find no ground within ${whole(ctx.rule('grade.reach'))} ft at ${D.open === 1 ? '1 place' : `${whole(D.open)} places`} along the curb.`);

    const clear = ctx.rule('grade.catch.clear'), wide = ctx.rule('grade.catch.want'), names = new Map(D.legs.map((L) => [L.leg, theLeg(L.name)]));
    for (const r of D.rooms) {
      const st = r.gap < -TINY ? 'fail' : r.gap < clear - TINY ? 'warn' : 'pass';
      const what = `the foot of the ${r.cut ? 'cut' : 'fill'} slope beside ${r.leg === null ? 'the circle' : names.get(r.leg)}`;
      if (add(st, r.leg, r.gap, r.gap < 0 ? `${what} runs ${num(-r.gap)} ft beyond ${r.line.name}.` : `${what} is ${num(r.gap)} ft inside ${r.line.name}${st === 'pass' ? '' : `; ${num(clear)} ft is the least advised, ${num(wide)} ft where there is room`}.`, [clear, 'ft'])) {
        fixes.push(`make room for the slope beside ${r.leg === null ? 'the circle' : names.get(r.leg)}: steeper slopes, a wall, or the circle ${r.cut ? 'higher' : 'lower'}`);
        lines.push({ a: r.at, b: r.on, leg: r.leg });
        points.push({ x: r.at.x, y: r.at.y, label: r.gap < 0 ? `slope ${num(-r.gap)} ft beyond` : `slope ${num(r.gap)} ft` });
      }
    }
    if (D.cut !== null) {
      const net = D.net, even = Math.abs(net) < 0.5;
      add('info', null, net, `cut ${whole(D.cut)} cubic yards and fill ${whole(D.fill)}, ${even ? 'which balance' : `${whole(Math.abs(net))} ${net > 0 ? 'to bring in' : 'to take away'}`}, over ${whole(D.area)} square feet${D.deepest && D.highest ? `; the deepest cut is ${num(D.deepest.depth)} ft and the highest fill ${num(D.highest.depth)} ft` : ''}.`);
    }

    const rank = { fail: 0, warn: 1, info: 2, pass: 3 };
    const worst = items.reduce((a, i) => (i.status !== 'info' && rank[i.status] < rank[a] ? i.status : a), 'pass');
    const g = D.legs.reduce((a, L) => (Math.abs(L.grades[0]) > Math.abs(a) ? L.grades[0] : a), 0);
    items.sort((a, b) => (a.status === 'info' || a.status === 'pass' ? 1 : 0) - (b.status === 'info' || b.status === 'pass' ? 1 : 0) || (a.status === b.status ? 0 : rank[a.status] - rank[b.status]));
    // The row's value and limit are those of the line that decides; with nothing wrong, the steepest grade beside the circle.
    const first = worst === 'pass' ? null : items[0], [limit = null, unit = null] = first ? against.get(first) : [most, 'percent'];
    return {
      status: worst, value: !first ? Math.abs(g) : unit === 'percent' ? Math.abs(first.value) : unit ? first.value : null, unit, limit, items,
      explain: `${D.ground ? `The roundabout as a surface set on ${D.ground.name}` : 'The roundabout as a surface, with no ground to set it on'}. Beside the circle each leg may be ${num(most)}% at most and ${num(want)}% is better, over about two car lengths; the roadway around the circle may slope outward by ${num(top)}%. Cut and fill are counted between the finished surface and the ground, with no allowance for the pavement's thickness or for soil that swells or settles.`,
      fix: worst === 'pass' ? null : `${sentence(listing([...new Set(fixes)].slice(0, 3)))}.`,
      where: { legs: [...new Set(items.filter((i) => i.leg && (i.status === 'fail' || i.status === 'warn')).map((i) => i.leg))], lines, points },
    };
  },
};
