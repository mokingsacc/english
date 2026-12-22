// Crosswalks and splitter islands: how far back each crosswalk is, the length walked across each lane, the room to wait
// in the splitter island, the speed cars reach it at, and the length of the island (NCHRP Research Report 1043,
// sections 10.4.7 and 10.6.2).

import { ft, num, mph1, mph, theLeg, sentence, listing } from '../format.js';

export default {
  id: 'crosswalks',
  title: 'Crosswalks and splitter islands',
  order: 67,
  unit: 'ft',
  run(ctx) {
    const minBack = ctx.rule('cross.setback.min'), minRefuge = ctx.rule('cross.refuge.min'), shared = ctx.rule('cross.width.shared');
    const minIsland = ctx.rule('splitter.length.min'), longIsland = ctx.rule('splitter.length.fast'), fast = ctx.rule('splitter.fast.speed');
    const items = [], points = [], fixes = new Set();
    let worst = null, status = 'pass';
    const worse = (s) => { if (s === 'fail' || (s === 'warn' && status === 'pass')) status = s; };
    const flagged = new Set();
    const add = (L, st, value, text) => { items.push({ leg: L.id, status: st, value, text: sentence(text) }); worse(st); if (st === 'fail' || st === 'warn') flagged.add(L.id); };
    for (const L of ctx.legs) {
      const C = L.crosswalk;
      if (!C) {
        add(L, 'info', null, `${theLeg(L.name)} has no crosswalk.`);
      } else {
        const cars = [C.speedIn === null ? null : `${mph1(C.speedIn)} on the way in`, C.speedOut === null ? null : `${mph1(C.speedOut)} on the way out`].filter(Boolean);
        const what = `The crosswalk on ${theLeg(L.name)} is ${ft(C.setback)} back from the circle and ${num(C.width)} ft wide${C.width >= shared - 1e-9 ? '' : ', room for people walking but not for sharing with bikes'}. People walk ${num(C.entry)} ft across the entry and ${num(C.exit)} ft across the exit`;
        const wait = C.refuge >= minRefuge - 0.005;
        const back = C.setback >= minBack - 0.005;
        if (worst === null || C.refuge < worst) worst = C.refuge;
        if (!wait) {
          points.push({ x: C.at.entry.x, y: C.at.entry.y, label: `Crosswalk, ${L.name}` });
          fixes.add(C.short ? 'Make the splitter island longer, or move the crosswalk nearer the circle.' : `Make the splitter island at least ${ft(minRefuge)} wide where the crosswalk passes through it: raise its width, or move the crosswalk nearer the circle.`);
        }
        if (!back) fixes.add(`Set the crosswalk back at least ${ft(minBack)}, so a car waiting to enter does not stop on it.`);
        add(L, wait ? (back ? 'pass' : 'warn') : 'fail', C.refuge,
          `${what}, with ${C.refuge > 0.05 ? `${num(C.refuge)} ft` : 'no splitter island'} to wait in between${wait ? '' : `, less than the ${ft(minRefuge)} needed`}.${back ? '' : ` It should be at least ${ft(minBack)} back.`}${cars.length ? ` The fastest cars cross it at ${listing(cars)}.` : ''}`);
      }
      const long = L.splitterLengthBuilt;
      if (long < minIsland - 0.05) {
        fixes.add(`Make each splitter island at least ${ft(minIsland)} long.`);
        add(L, 'warn', long, `The splitter island of ${theLeg(L.name)} is ${ft(long)} long, less than the ${ft(minIsland)} advised.`);
      } else if (L.approachSpeed >= fast - 1e-9 && long < longIsland - 0.05) {
        add(L, 'info', long, `The splitter island of ${theLeg(L.name)} is ${ft(long)} long. With traffic arriving at ${mph(L.approachSpeed)}, ${ft(longIsland)} or more helps drivers see the roundabout and slow down.`);
      }
    }
    return {
      status: ctx.legs.some((L) => L.crosswalk) || status !== 'pass' ? status : 'info',
      value: worst,
      unit: 'ft',
      limit: minRefuge,
      items,
      explain: `Each crosswalk should be at least ${ft(minBack)} back from the circle, one car length, with at least ${ft(minRefuge)} of splitter island to wait in, and each splitter island at least ${ft(minIsland)} long (NCHRP Research Report 1043). The value shown is the narrowest place to wait.`,
      fix: fixes.size ? [...fixes].join(' ') : null,
      where: { legs: [...flagged], points },
    };
  },
};
