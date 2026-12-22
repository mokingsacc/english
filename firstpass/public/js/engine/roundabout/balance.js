// The elevation at which a roundabout's cut and fill come out even: the whole of it raised or lowered, everything else
// as it is, with what is set by the ground still set by the ground.
//
//   balanceElevation(round, rules, surface) -> { ok: true, elevation, cut, fill, net, from } or { ok: false, error }
//     surface    the ground (engine/ground.js groundOf); elevation: ft, to 0.01; cut, fill, net (fill less cut): cubic yards
//     from       the elevation it has now
// A foot higher moves about its own area by a foot, so the first try is close, and a few more by the secant end it. A
// surface takes 30 to 80 ms to work out, so this is for the page, never for the server.

import { derive } from './derive.js';
import { validate } from './model.js';
import { designSurface } from './design-surface.js';
import { resolveRules } from '../rules.js';
import { groundAt } from '../ground.js';

const YARD = 27, EVEN = 5, MOST = 9;      // cubic feet; cubic yards near enough to even; tries

export function balanceElevation(round, rules, surface) {
  if (!surface) return { ok: false, error: 'There is no ground to balance the cut and fill against. Draw or import a surface first.' };
  const v = validate(round), R = v.value, rr = resolveRules(rules || {}), G = v.problems.length ? { ok: false, problems: v.problems } : derive(R, rr);
  if (!G.ok) return { ok: false, error: `The shape cannot be built. ${G.problems[0]}` };
  const near = groundAt(surface), ground = { at: (x, y) => near(x + R.center.x, y + R.center.y) };
  const at = (elevation) => { const D = designSurface(G, { ...R, elevation }, rr, ground); return { D, elevation: D.used.elevation, net: (D.fill - D.cut) / YARD }; };
  const first = at(R.elevation);
  if (!first.D.known) return { ok: false, error: `${surface.name || 'The ground'} does not reach under the whole circle, so there is nothing to balance the cut and fill against.` };
  let a = first, b = null, best = first;
  for (let k = 0; k < MOST && Math.abs(best.net) > EVEN; k++) {
    const slope = b && Math.abs(b.elevation - a.elevation) > 0.004 ? (b.net - a.net) / (b.elevation - a.elevation) : a.D.area / YARD, from = b || a;
    const step = Math.max(-15, Math.min(15, -from.net / (slope > 1 ? slope : a.D.area / YARD))), next = Math.round((from.elevation + step) * 100) / 100;
    if (Math.abs(next - from.elevation) < 0.005) break;
    [a, b] = [from, at(next)];
    if (Math.abs(b.net) < Math.abs(best.net)) best = b;
  }
  return { ok: true, elevation: best.elevation, cut: best.D.cut / YARD, fill: best.D.fill / YARD, net: best.net, from: first.elevation };
}
