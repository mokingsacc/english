// Entry angle (phi): how sharply entering traffic meets the traffic it has to give way to. Worked out in
// roundabout/angles.js the way the guides measure it on the drawing.

import { degrees, ft, theLeg, sentence, listing } from '../format.js';

export default {
  id: 'entry-angle',
  title: 'Entry angle',
  order: 42,
  unit: 'degrees',
  run(ctx) {
    const min = ctx.rule('angle.entry.min'), max = ctx.rule('angle.entry.max'), near = ctx.rule('angle.entry.near');
    const items = [], flagged = [], lines = [], points = [];
    let worst = null;
    const off = (a) => Math.max(min - a, a - max);
    for (const L of ctx.legs) {
      const E = L.entryAngle;
      if (!E) { items.push({ leg: L.id, status: 'info', value: null, text: sentence(`The entry lane of ${theLeg(L.name)} runs past the circulating traffic, so it has no entry angle.`) }); continue; }
      const st = E.phi < min - 0.05 || E.phi > max + 0.05 ? 'warn' : 'pass';
      if (st !== 'pass') flagged.push(L);
      if (worst === null || off(E.phi) > off(worst)) worst = E.phi;
      lines.push({ a: E.a, b: E.b, leg: L.id }, { a: E.c, b: E.d, leg: L.id });
      if (st !== 'pass') points.push({ x: E.a.x, y: E.a.y, label: `${degrees(E.phi)}, ${L.name}` });
      const how = E.method === 1
        ? `half the angle between its entry lane and the next exit lane, ${ft(E.apart)} on`
        : 'between its entry lane and the circulating traffic it meets';
      items.push({ leg: L.id, status: st, value: E.phi, text: sentence(`${theLeg(L.name)} has an entry angle of ${degrees(E.phi)}, ${how}.`) });
    }
    const low = flagged.filter((L) => L.entryAngle.phi < min), high = flagged.filter((L) => L.entryAngle.phi > max);
    const names = (list) => (list.length === ctx.legs.length ? 'every leg' : listing(list.map((L) => theLeg(L.name))));
    const fixes = [];
    if (low.length) fixes.push(`To open the angle on ${names(low)}, make the splitter island wider at the circle, the entry or the next exit wider, or the circle smaller.`);
    if (high.length) fixes.push(`To close the angle on ${names(high)}, make the splitter island narrower, the entry or the next exit narrower, or the circle bigger.`);
    return {
      status: worst === null ? 'info' : flagged.length ? 'warn' : 'pass',
      value: worst,
      unit: 'degrees',
      limit: worst !== null && worst > max ? max : min,
      items,
      explain: `The angle (phi) at which entering cars meet circulating ones should be ${degrees(min)} to ${degrees(max)}, and about 30 is best. A small angle makes drivers look back over their shoulder and enter fast; a large one makes them brake hard and hit the side of a circulating car. Where the next exit is less than ${ft(near)} on, it is measured against that exit.`,
      fix: fixes.length ? fixes.join(' ') : null,
      where: { legs: flagged.map((L) => L.id), lines, points },
    };
  },
};
