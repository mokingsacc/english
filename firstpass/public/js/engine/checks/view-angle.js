// View angle: how far to the left a driver at the yield line has to turn to see the cars coming from the next leg upstream
// (NCHRP Research Report 1043, section 9.5.4). Worked out in roundabout/angles.js.

import { degrees, theLeg, sentence } from '../format.js';

export default {
  id: 'view-angle',
  title: 'View angle to the left',
  order: 65,
  unit: 'degrees',
  run(ctx) {
    const max = ctx.rule('angle.view.max');
    const items = [], flagged = [], lines = [];
    let worst = null;
    for (const L of ctx.legs) {
      const v = L.viewAngle;
      if (!v) { items.push({ leg: L.id, status: 'info', value: null, text: sentence(`No car enters from the leg to the left of ${theLeg(L.name)}, so its view to the left is not measured.`) }); continue; }
      const st = v.angle > max + 0.05 ? 'warn' : 'pass';
      if (st !== 'pass') { flagged.push(L); lines.push({ a: v.at, b: v.to, leg: L.id }, { a: v.at, b: v.ahead, leg: L.id }); }
      if (worst === null || v.angle > worst) worst = v.angle;
      items.push({ leg: L.id, status: st, value: v.angle, text: sentence(`At the yield line of ${theLeg(L.name)} a driver looks ${degrees(Math.abs(v.angle), 0)} to the ${v.angle < 0 ? 'right' : 'left'} to see a car entering from ${theLeg(L.upstreamName)}.`) });
    }
    return {
      status: worst === null ? 'info' : flagged.length ? 'warn' : 'pass',
      value: worst,
      unit: 'degrees',
      limit: max,
      items,
      explain: `A driver at the yield line should not have to look more than ${degrees(max, 0)} to the left to see a car as far back as the intersection sight distance (NCHRP Research Report 1043). Older drivers find a wider turn of the head hard.`,
      fix: flagged.length ? 'Turn the entry more toward the circle: a wider splitter island, a wider entry, a shift of the approach to the left, or more room between this leg and the one to its left.' : null,
      where: { legs: flagged.map((L) => L.id), lines },
    };
  },
};
