// GRADING: the elevations and grades of the roundabout on screen, which its finished surface is built with
// (engine/roundabout/graded.js). Each is by the ground until it is set here or in Properties:
//   Elevation  the edge of the circulatory roadway, half way between its high side and its low side
//   Raise      the whole of it up by a distance, or down by a negative one
//   Tilt       how much the circle leans, then the direction it leans down toward
//   Leg        the grade of a leg at the circle, then how far beyond its splitter island it meets the ground
//   Balance    raised or lowered to where the cut equals the fill (engine/roundabout/balance.js)
//   Ground     all of these back to what the ground gives
// Enter at a value keeps it as it is; the option Ground at a value leaves that one to the ground.
// EXISTINGGROUND: the selected surface is the ground the roundabout is set on, in place of the one that was.
import { paramFor, balanceElevation, groundOf, objectsOf } from '../engine/index.js';
import { whole, quadrant } from '../engine/format.js';
import { wholeAnswer } from './export.js';

const KEEP = Symbol('as it is');
const SET = ['elevation', 'tilt', 'tiltBearing'], OF_LEG = ['grade', 'tieIn'];
const r2 = (v) => Math.round(v * 100) / 100;

/** The finished surface of the option on screen, or null when its shape cannot be built (the reason is said). */
function surfaceNow(ctx) {
  const r = wholeAnswer(ctx.app, ctx.option());
  if (!r.ok) { ctx.echo(`The shape cannot be built, so it has no grades yet. ${r.problems[0] || ''}`.trim(), 'error'); return null; }
  return r.grading;
}

/** A number of hers for a parameter that may be left to the ground: undefined to keep what it is, null for the ground's. */
async function askValue(ctx, path, now, text) {
  const p = paramFor(path);
  const v = await ctx.number({ text: text || `Specify ${p.label.toLowerCase()}`, keywords: ['Ground'], def: p.bearing ? quadrant(now) : now, defValue: KEEP, min: p.min, max: p.max, unit: p.unit, decimals: 2, bearing: p.bearing });
  return v === KEEP ? undefined : v === 'Ground' ? null : v;
}

/** Sets what was answered, as one step, and says what it makes of the earthwork. */
function setAll(ctx, values, words = null) {
  const ops = values.filter(([, v]) => v !== undefined).map(([path, v]) => ctx.op.set(ctx.option().id, path, v));
  if (!ops.length) { ctx.echo('Nothing changed.'); return; }
  const r = ctx.change(ops, words || undefined);
  if (!r || !r.ok || r.nothing) return;
  const D = surfaceNow(ctx);
  if (D && D.cut !== null) ctx.echo(`Cut ${whole(D.cut)} cu yd, fill ${whole(D.fill)} cu yd: ${whole(Math.abs(D.net))} ${D.net >= 0 ? 'to bring in' : 'to take away'}.`);
}

const DO = {
  async Elevation(ctx, D) { setAll(ctx, [['elevation', await askValue(ctx, 'elevation', D.used.elevation)]]); },
  async Raise(ctx, D) {
    const by = await ctx.number({ text: 'Specify amount to add to its elevation (negative to lower it)', def: 0, unit: 'ft', min: -500, max: 500, decimals: 2 });
    if (!by) { ctx.echo('Nothing changed.'); return; }
    setAll(ctx, [['elevation', r2(D.used.elevation + by)]]);
  },
  async Tilt(ctx, D) {
    const tilt = await askValue(ctx, 'tilt', D.used.tilt, 'Specify tilt of the circle in percent');
    if (tilt === 0) { setAll(ctx, [['tilt', 0]]); return; }
    const toward = await askValue(ctx, 'tiltBearing', D.used.tiltBearing, 'Specify bearing it leans down toward');
    setAll(ctx, [['tilt', tilt], ['tiltBearing', toward]]);
  },
  async Leg(ctx) {
    const leg = await ctx.oneLeg('Select a leg');
    const D = leg && surfaceNow(ctx);
    if (!D) return;
    const used = D.used.legs[leg.id];
    const grade = await askValue(ctx, 'legs.*.grade', used.grade, `Specify grade of ${ctx.legWords(leg)} at the circle in percent, positive climbing away from it`);
    const tieIn = await askValue(ctx, 'legs.*.tieIn', used.tieIn, 'Specify tie-in distance beyond the splitter island');
    setAll(ctx, [[`legs.${leg.id}.grade`, grade], [`legs.${leg.id}.tieIn`, tieIn]]);
  },
  async Balance(ctx) {
    const b = balanceElevation(ctx.round(), ctx.project().rules, groundOf(objectsOf(ctx.project())));
    if (!b.ok) { ctx.echo(b.error, 'error'); return; }
    const by = r2(b.elevation - b.from);
    if (!by) { ctx.echo(`Cut and fill are as even as they get at this elevation: ${whole(b.cut)} and ${whole(b.fill)} cu yd.`); return; }
    setAll(ctx, [['elevation', b.elevation]], `${by > 0 ? 'Raised' : 'Lowered'} the roundabout ${Math.abs(by).toFixed(2)} ft to balance cut and fill`);
  },
  async Ground(ctx) {
    const round = ctx.round();
    const own = [...SET.filter((k) => (round[k] ?? null) !== null).map((k) => [k, null]), ...round.legs.flatMap((l) => OF_LEG.filter((k) => (l[k] ?? null) !== null).map((k) => [`legs.${l.id}.${k}`, null]))];
    if (!own.length) { ctx.echo('Every elevation and grade is by the ground already.'); return; }
    setAll(ctx, own, 'Left every elevation and grade of the roundabout to the ground');
  },
};

const FLYOUT = [['Circle Elevation', 'Elevation'], ['Raise or Lower', 'Raise'], ['Tilt the Circle', 'Tilt'], ['Leg Grade and Tie-in', 'Leg'], ['Balance Cut and Fill', 'Balance'], ['Back to the Ground', 'Ground']]
  .map(([label, word]) => ({ label, icon: 'grading', args: [word] }));

export default [{
  name: 'GRADING',
  aliases: ['GRADE'],
  description: 'Sets the elevation, tilt and leg grades of the roundabout, or balances its cut and fill.',
  ribbon: [
    { tab: 'roundabout', panel: 'Grading', label: 'Grading', icon: 'grading', size: 'large', flyout: FLYOUT },
    { tab: 'ctx-round', panel: 'Modify', label: 'Grading', icon: 'grading', flyout: FLYOUT },
    { tab: 'ctx-leg', panel: 'Modify', label: 'Leg Grade', icon: 'grading', args: ['Leg'] },
  ],
  menu: [
    { when: 'round', label: 'Raise or Lower...', args: ['Raise'], group: 'Grading' }, { when: 'round', label: 'Circle Elevation...', args: ['Elevation'], group: 'Grading' },
    { when: 'round', label: 'Tilt the Circle...', args: ['Tilt'], group: 'Grading' }, { when: 'round', label: 'Balance Cut and Fill', args: ['Balance'], group: 'Grading' },
    { when: 'round', label: 'Back to the Ground', args: ['Ground'], group: 'Grading' }, { when: 'leg', label: 'Leg Grade...', args: ['Leg'] },
  ],
  async run(ctx) {
    const what = await ctx.keyword({ text: 'Enter an option', join: ' ', keywords: Object.keys(DO), def: ctx.selectedLegs().length === 1 ? 'Leg' : 'Elevation' });
    const D = surfaceNow(ctx);
    if (D) await DO[what](ctx, D);
  },
}, {
  name: 'EXISTINGGROUND',
  aliases: ['EG'],
  description: 'Makes a surface the existing ground the roundabout is set on.',
  ribbon: { tab: 'modify', panel: 'Ground Data', label: 'Existing Ground', icon: 'surface' },
  menu: { when: 'object', label: 'Use as Existing Ground', kinds: ['surface'] },
  async run(ctx) {
    const surfaces = objectsOf(ctx.project()).filter((o) => o.kind === 'surface');
    if (!surfaces.length) { ctx.echo('There is no surface to use as the ground. Draw or import one first.', 'error'); return; }
    const picked = ctx.selectedObjects().filter((o) => o.kind === 'surface');
    const id = picked.length === 1 ? picked[0].id : await ctx.object({ text: 'Select the surface of the existing ground' });
    if (id === null) return;
    const s = surfaces.find((o) => o.id === id);
    if (!s) { ctx.echo('That is not a surface.', 'error'); return; }
    if (s.use === 'ground') { ctx.echo(`${s.name} is the existing ground already.`); return; }
    ctx.change([ctx.op.setObject(s.id, 'use', 'ground')]);
  },
}];
