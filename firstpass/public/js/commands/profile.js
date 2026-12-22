// The profile commands, on an alignment (engine/profile.js works the profiles out):
//   CREATEPROFILELAYOUT          the finished grade line of an alignment. Fit follows the existing ground as closely as the
//                                design speed lets it; Points sets it out station by station; Remove takes it away
//   CREATEPROFILEVIEW (PROFILE)  opens the Profile window at an alignment, or at a leg of the roundabout
import { layoutOf, stationText, parseStation } from '../engine/alignment.js';
import { profileOf, groundAlong, compareGround, fitProfile, levelAt } from '../engine/profile.js';
import { curveNeed, USUAL_SPEED } from '../engine/road-criteria.js';
import { roadCheck } from '../engine/road-checks.js';
import { resolveRules } from '../engine/rules.js';
import { groundOf, groundAt } from '../engine/ground.js';
import { LEVEL, r3 } from '../engine/kinds/fields.js';
import { oneRoad } from './alignment.js';

const STEP = 10;   // ft between the places the ground is read at

/** The existing ground along an alignment: [{ s, z }], z null where there is none; null without a ground surface. */
export function groundUnder(objects, road) {
  const g = groundOf(objects);
  return g ? groundAlong(layoutOf(road), groundAt(g), STEP) : null;
}

/** How a profile sits on the ground, in a sentence. */
export function groundWords(road, ground) {
  const P = profileOf(road.profile), d = P && ground ? compareGround(P, ground) : null;
  if (!P) return '';
  const head = `${P.pvis.length} PVIs, the steepest grade ${Math.abs(P.steepest).toFixed(2)} percent`;
  if (!d || d.mean === null) return `${head}.`;
  const side = (x, word) => (x ? `${Math.abs(x.by).toFixed(2)} ft of ${word} at ${stationText(x.s, 0)}` : `no ${word}`);
  return `${head}; at most ${side(d.fill, 'fill')} and ${side(d.cut, 'cut')} along the center line.`;
}

/** The profile fitted to the ground: { profile } or { error }. */
export function fitted(objects, road, rules) {
  const ground = groundUnder(objects, road);
  if (!ground) return { error: 'There is no existing ground to follow. Import or draw a surface first, or give the points of the profile yourself.' };
  const known = ground.filter((q) => q.z !== null);
  if (known.length < 3) return { error: `The ground does not reach ${road.name}.` };
  // Past a gap in the ground the profile cannot follow it: the longest stretch without one is used.
  let best = [], run = [];
  for (const q of [...ground, { z: null }]) { if (q.z !== null) run.push(q); else { if (run.length > best.length) best = run; run = []; } }
  const rr = resolveRules(rules), got = fitProfile(best, { gradeMax: rr.get('align.grade.max'), need: (a) => curveNeed(a, road.speed || USUAL_SPEED).length });
  return got ? { profile: got, part: best.length < ground.length ? [best[0].s, best[best.length - 1].s] : null } : { error: `${road.name} is too short for a fitted profile.` };
}

function say(ctx, id) {
  const o = ctx.objects().find((x) => x.id === id);
  if (!o || !o.profile.length) return;
  ctx.echo(`${o.name}: ${groundWords(o, groundUnder(ctx.objects(), o))}`);
  const c = roadCheck(o, ctx.project().rules);
  for (const i of (c ? c.items : []).filter((x) => x.status === 'fail' && x.pvi !== undefined).slice(0, 3)) ctx.echo(i.text, 'error');
}

/** A station typed as 10+50 or in feet, inside the alignment; null for Enter. */
async function askStation(ctx, L, text, def) {
  for (;;) {
    const t = await ctx.text({ text, def });
    if (t === null || t === '') return null;
    const s = parseStation(t);
    if (s === null) ctx.echo('Enter a station such as 10+50, or its distance in ft.', 'error');
    else if (s < L.start - 0.001 || s > L.end + 0.001) ctx.echo(`That is off the alignment, which runs from ${stationText(L.start)} to ${stationText(L.end)}.`, 'error');
    else return Math.min(L.end, Math.max(L.start, s));
  }
}

const DO = {
  async Fit(ctx, o) {
    const got = fitted(ctx.objects(), o, ctx.project().rules);
    if (got.error) { ctx.echo(got.error, 'error'); return; }
    if (got.part) ctx.echo(`The ground covers ${o.name} from ${stationText(got.part[0])} to ${stationText(got.part[1])}, so its profile does too.`);
    if (ctx.change([ctx.op.setObject(o.id, 'profile', got.profile)], `Fitted the profile of ${o.name} to the ground`).ok) say(ctx, o.id);
  },
  async Points(ctx, o) {
    const L = layoutOf(o), ground = groundOf(ctx.objects()), at = ground ? groundUnder(ctx.objects(), o) : null, list = [];
    const near = (s) => { if (!at) return null; const q = at.reduce((a, b) => (Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a)); return q.z; };
    for (;;) {
      const first = !list.length, s = await askStation(ctx, L, `Specify station of ${first ? 'first' : 'next'} PVI`, first ? stationText(L.start) : list.length === 1 ? stationText(L.end) : undefined);
      if (s === null) break;
      if (list.some((p) => Math.abs(p.s - s) < 0.5)) { ctx.echo('There is a PVI at that station already.', 'error'); continue; }
      const g = near(s), z = await ctx.number({ text: `Specify elevation${g === null ? '' : ` (the ground there is ${g.toFixed(2)})`}`, def: g === null ? undefined : Math.round(g * 100) / 100, min: LEVEL.min, max: LEVEL.max, unit: 'ft', decimals: 2 });
      if (z === null) break;
      list.push({ s: r3(s), z: r3(z) });
    }
    if (list.length < 2) { if (list.length) ctx.echo('A profile needs at least 2 PVIs, so nothing was made.', 'error'); return; }
    list.sort((a, b) => a.s - b.s);
    // Each vertical curve as long as the speed asks, where it fits between its neighbors.
    const P = profileOf(list);
    const profile = list.map((p, i) => {
      if (i === 0 || i === list.length - 1) return p;
      const want = Math.ceil(curveNeed(P.pvis[i].change, o.speed).length / 10) * 10, room = 2 * Math.min(i === 1 ? p.s - list[0].s : (p.s - list[i - 1].s) / 2, i === list.length - 2 ? list[i + 1].s - p.s : (list[i + 1].s - p.s) / 2);
      const length = Math.floor(Math.min(want, room));
      return length > 0 ? { ...p, length } : p;
    });
    if (ctx.change([ctx.op.setObject(o.id, 'profile', profile)], `Drew the profile of ${o.name}`).ok) say(ctx, o.id);
  },
  async Remove(ctx, o) {
    if (!o.profile.length) { ctx.echo(`${o.name} has no profile.`); return; }
    ctx.change([ctx.op.setObject(o.id, 'profile', [])], `Took the profile of ${o.name} away`);
  },
};

export default [{
  name: 'CREATEPROFILELAYOUT',
  aliases: ['PROFILELAYOUT'],
  description: 'Makes the finished grade line of an alignment: fitted to the ground, or point by point.',
  ribbon: [
    { tab: 'home', panel: 'Create Design', label: 'Profile', icon: 'profile', size: 'large', flyout: [
      { label: 'Fit to the Ground', icon: 'profile', args: ['Fit'] }, { label: 'Profile Creation Tools', icon: 'profile', args: ['Points'] },
      { label: 'Open the Profile Window', icon: 'profile', command: 'CREATEPROFILEVIEW', args: [] }, { label: 'Remove a Profile', icon: 'profile', args: ['Remove'] }] },
    { tab: 'modify', panel: 'Alignment', label: 'Fit Profile', icon: 'profile', args: ['Fit'] },
    { tab: 'ctx-align', panel: 'Profile', label: 'Fit to Ground', icon: 'surface', size: 'large', args: ['Fit'] },
    { tab: 'ctx-align', panel: 'Profile', label: 'Draw Profile', icon: 'line', args: ['Points'] },
    { tab: 'ctx-align', panel: 'Profile', label: 'Remove Profile', icon: 'erase', args: ['Remove'] },
  ],
  menu: [
    { when: 'object', label: 'Fit Profile to the Ground', kinds: ['alignment'], args: ['Fit'], group: 'Alignment' },
    { when: 'object', label: 'Draw Profile...', kinds: ['alignment'], args: ['Points'], group: 'Alignment' },
  ],
  async run(ctx) {
    const o = await oneRoad(ctx);
    if (!o) return;
    const how = await ctx.keyword({ text: `Create the profile of ${o.name}`, join: ' ', keywords: Object.keys(DO), def: groundOf(ctx.objects()) ? 'Fit' : 'Points' });
    if (how === null) return;
    await DO[how](ctx, o);
    if (how !== 'Remove' && ctx.ui.panorama) { ctx.select([`obj:${o.id}`]); ctx.ui.panorama.show('profile'); }
  },
}, {
  name: 'CREATEPROFILEVIEW',
  aliases: ['PROFILE', 'PROFILEVIEW'],
  description: 'Opens the Profile window: the ground and the finished grades along an alignment or a leg, with their vertical curves.',
  ribbon: [{ tab: 'view', panel: 'Show', label: 'Profile', icon: 'profile' }, { tab: 'ctx-align', panel: 'Profile', label: 'Profile View', icon: 'profile', size: 'large' }],
  menu: [{ when: 'object', label: 'Profile...', kinds: ['alignment'] }, { when: 'leg', label: 'Profile...' }],
  run(ctx) { ctx.ui.panorama.show('profile'); },
}];
