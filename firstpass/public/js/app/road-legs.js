// The changes that point a roundabout's legs along roads (engine/roundabout/from-roads.js works them out), and the roads
// themselves from what is in the drawing. Pure; shared by FITLEGS, the imports and the server's own tool.
//   roadOf(obj)                     { name, speed?, pts } from an alignment, a line or an arc of the drawing; null for anything else
//   legOps(option, plan)            the ops of a plan, the legs taken away last (three have to be there all the time)
//   roadNames(arms)                 "Lake Wohlford Rd and Oak Hill Dr", or "the roads"
//   planWords(plan)                 "4 legs along Lake Wohlford Rd and Oak Hill Dr"
//   circleWords(round, plan)        what it did to the circle, or null
import { layoutOf } from '../engine/alignment.js';
import { flatten } from '../engine/curves.js';
import { shapeOf } from '../engine/objects.js';
import { LEG_COUNT } from '../engine/roundabout/params.js';
import { ft, listing } from '../engine/format.js';

export function roadOf(obj) {
  if (!obj) return null;
  if (obj.kind === 'alignment') { const L = layoutOf(obj); return L.ok ? { name: obj.name, speed: obj.speed, pts: flatten(L.verts).pts } : null; }
  if (obj.kind !== 'line' && obj.kind !== 'arc') return null;
  const p = shapeOf(obj).paths[0];
  return p && p.pts.length > 1 ? { name: obj.name, pts: p.pts } : null;
}

export function legOps(option, plan) {
  const id = option.id, ops = plan.icd ? [{ op: 'set', option: id, path: 'icd', value: plan.icd }] : [];
  for (const { id: leg, was, values } of plan.set) for (const [k, v] of Object.entries(values)) if (was[k] !== v) ops.push({ op: 'set', option: id, path: `legs.${leg}.${k}`, value: v });
  const add = plan.add.map(({ values }) => ({ op: 'add_leg', option: id, leg: values })), drop = plan.remove.map((leg) => ({ op: 'remove_leg', option: id, leg }));
  // Never more than the most legs, nor fewer than the least, on the way.
  let n = option.round.legs.length;
  while (add.length || drop.length) {
    if (drop.length && (n > LEG_COUNT.min && (!add.length || n >= LEG_COUNT.max))) { ops.push(drop.shift()); n--; } else { ops.push(add.shift()); n++; }
  }
  return ops;
}

export function roadNames(arms) {
  const names = [...new Set(arms.map((a) => a.name).filter(Boolean))];
  return names.length ? listing(names) : arms.length === 1 ? 'the road' : 'the roads';
}
export const planWords = (plan) => `${plan.arms.length} leg${plan.arms.length === 1 ? '' : 's'} along ${roadNames(plan.arms)}`;
export function circleWords(round, plan) {
  if (plan.icd) return `The circle is now ${plan.icd} ft across: legs this close together do not fit on ${ft(round.icd)}.`;
  return plan.tight ? 'Two of these roads meet at too sharp an angle for a circle to hold both legs. Turn one of the legs, or bend the road before it gets here.' : null;
}
