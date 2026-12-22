// The Modify commands that take a whole selection, with the CAD original's prompts:
//   ERASE (E)    MOVE (M)    COPY (CO, CP)    ROTATE (RO)    SCALE (SC)    MIRROR (MI)    STRETCH (S)
// Each begins with "Select objects:" (pick-set.js), or takes what was selected before it. MOVE and ROTATE take the
// roundabout too: its center moves, or turns about the base point with every leg's bearing; ROTATE of one leg alone asks
// for its new bearing. COPY, MIRROR, SCALE and STRETCH leave the roundabout out and say what does its work instead.
// What a command would leave follows the cursor while it asks. Elevations stay as they are unless a displacement is
// typed with one, so snapping to a point at another elevation never lifts what she moves.
import { moveBy, rotateAbout, scaleAbout, mirrorAcross, transformed } from '../engine/transform.js';
import { stretchObject } from '../engine/edit.js';
import { LEG_COUNT } from '../engine/roundabout/params.js';
import { quadrant } from '../engine/format.js';
import { DEG, r3, isPt, samePlace } from './drawing.js';

const fin = Number.isFinite;
const FIRST = 'use first point as displacement';
const ROUND_IS = {
  copy: 'the roundabout is copied with its option (OPTION)',
  mirror: 'the roundabout cannot be mirrored; turn it with ROTATE, or change its legs',
  scale: 'the roundabout is sized by its diameter (ICD) and widths',
  stretch: 'the roundabout is changed by its grips or in Properties',
};
const count = (n) => `${n} object${n === 1 ? '' : 's'}`;
const plain = (v) => String(Math.round(v * 1e4) / 1e4);
const wrap = (b) => { const w = Math.round((((b % 360) + 360) % 360) * 1e4) / 1e4; return w >= 360 ? 0 : w; };

// ---------------------------------------------------------------- the roundabout moved or turned

/** The ops that put the roundabout's center at a place, in one change. */
const centerAt = (ctx, p) => { const id = ctx.option().id; return [ctx.op.set(id, 'center.x', r3(p.x)), ctx.op.set(id, 'center.y', r3(p.y))]; };
/** The roundabout turned about a point: its center goes round it, and every leg points that much further round. */
function turnRound(ctx, base, deg) {
  const id = ctx.option().id, r = ctx.round();
  return [...centerAt(ctx, rotateAbout(base, deg).point(r.center)), ...r.legs.map((l) => ctx.op.set(id, `legs.${l.id}.bearing`, wrap(l.bearing - deg)))];
}

// ---------------------------------------------------------------- how far: a base point and a second, or a displacement

let lastStep = { x: 0, y: 0, z: 0 };
const stepWords = (d) => `${d.x.toFixed(4)}, ${d.y.toFixed(4)}, ${(d.z || 0).toFixed(4)}`;

/** The displacement she types, east, north and up, or null. */
async function displacement(ctx) {
  for (;;) {
    const d = await ctx.point({ text: 'Specify displacement', def: stepWords(lastStep), defValue: lastStep, vector: true });
    if (!isPt(d)) return null;
    // A click here would mean as far as that place is from 0,0: thousands of miles.
    if (d.picked) { ctx.echo('Type how far to move, east then north: 25,-10.', 'error'); continue; }
    lastStep = { x: d.x, y: d.y, z: fin(d.z) ? d.z : 0 };
    return { dx: d.x, dy: d.y, dz: fin(d.z) ? d.z : 0 };
  }
}

/** The step from a base point to the answer of "Specify second point": Enter makes the base point itself the step. */
function stepFrom(ctx, base, to) {
  if (to === FIRST) {
    if (base.picked || Math.hypot(base.x, base.y) >= 1e5) { ctx.echo('Give a second point: the first one as a displacement would move it a thousand miles.', 'error'); return null; }
    return { dx: base.x, dy: base.y, dz: fin(base.z) ? base.z : 0 };
  }
  return { dx: to.x - base.x, dy: to.y - base.y, dz: !to.picked && fin(to.z) ? to.z - (fin(base.z) ? base.z : 0) : 0 };
}
const moves = (base) => (p) => moveBy(p.x - base.x, p.y - base.y);

/** Asks how far: { dx, dy, dz }, or null. ghost(base) gives what follows the cursor. */
async function howFar(ctx, ghost) {
  const base = await ctx.point({ text: 'Specify base point', keywords: ['Displacement'], def: 'Displacement' });
  if (base === null) return null;
  if (base === 'Displacement') return displacement(ctx);
  for (;;) {
    const to = await ctx.point({ text: 'Specify second point or', base, band: 'line', def: FIRST, ghost: ghost(base) });
    if (to === null) return null;
    const step = stepFrom(ctx, base, to);
    if (step) return step;
  }
}

// ---------------------------------------------------------------- the commands

const erase = {
  name: 'ERASE',
  aliases: ['E', 'DELETE'],
  description: 'Removes the selected objects and legs.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Erase', icon: 'erase' },
    { tab: 'modify', panel: 'Modify', label: 'Erase', icon: 'erase' },
    { tab: 'roundabout', panel: 'Legs', label: 'Remove Leg', icon: 'erase' },
    { tab: 'ctx-leg', panel: 'Modify', label: 'Remove Leg', icon: 'erase', size: 'large' },
    { tab: 'ctx-obj', panel: 'Modify', label: 'Erase', icon: 'erase', size: 'large' },
  ],
  menu: [{ when: 'leg', label: 'Erase' }, { when: 'object', label: 'Erase' }],
  async run(ctx) {
    const set = await ctx.pickSet({ legs: 'leg' });
    if (!set) return;
    let legs = set.legs;
    if (set.round) {
      ctx.echo('The roundabout itself is not erased. To remove a whole option, right-click its tab and choose Delete option.');
      legs = [];
    } else if (legs.length && ctx.round().legs.length - legs.length < LEG_COUNT.min) {
      ctx.echo(`A roundabout keeps at least ${LEG_COUNT.min} legs, so no leg was erased.`, 'error');
      legs = [];
    }
    const ops = [...legs.map((l) => ctx.op.removeLeg(ctx.option().id, l.id)), ...set.objects.map((o) => ctx.op.removeObject(o.id))];
    if (ops.length) ctx.changeAll(ops);
  },
};

const move = {
  name: 'MOVE',
  aliases: ['M'],
  description: 'Moves objects, or the roundabout, from a base point to a second point.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Move', icon: 'move' },
    { tab: 'modify', panel: 'Modify', label: 'Move', icon: 'move' },
    { tab: 'roundabout', panel: 'Circle', label: 'Move', icon: 'move' },
    { tab: 'ctx-round', panel: 'Modify', label: 'Move', icon: 'move', size: 'large' },
    { tab: 'ctx-obj', panel: 'Modify', label: 'Move', icon: 'move', size: 'large' },
  ],
  menu: [{ when: 'round', label: 'Move' }, { when: 'object', label: 'Move' }],
  async run(ctx) {
    const set = await ctx.pickSet({ legs: 'round' });
    if (!set) return;
    const step = await howFar(ctx, (base) => ctx.ghosts(set.objects, moves(base), { round: set.round }));
    if (!step || (!step.dx && !step.dy && !step.dz)) return;
    const { dx, dy, dz } = step, c = ctx.round().center;
    const items = set.objects.map((o) => ctx.op.moveObject(o.id, r3(dx), r3(dy), r3(dz)));
    // The center last and in one piece, so however many changes a large move takes, the roundabout is never half moved.
    if (set.round && (dx || dy)) items.push(centerAt(ctx, { x: c.x + dx, y: c.y + dy }));
    ctx.changeAll(items, set.objects.length ? undefined : 'Moved the roundabout');
  },
};

let copyMode = 'Multiple';
const copy = {
  name: 'COPY',
  aliases: ['CO', 'CP'],
  description: 'Copies objects to one or more places.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Copy', icon: 'copy' },
    { tab: 'modify', panel: 'Modify', label: 'Copy', icon: 'copy' },
    { tab: 'ctx-obj', panel: 'Modify', label: 'Copy', icon: 'copy', size: 'large' },
  ],
  menu: { when: 'object', label: 'Copy Selection' },
  async run(ctx) {
    const set = await ctx.pickSet({ without: ROUND_IS.copy });
    if (!set) return;
    const list = set.objects;
    ctx.echo(`Current settings:  Copy mode = ${copyMode}`);
    const put = (steps) => ctx.changeAll(steps.flatMap(({ dx, dy, dz }) => ctx.transforms(list, moveBy(dx, dy, dz), { copy: true })), `Copied ${count(list.length)}${steps.length > 1 ? ` ${steps.length} times` : ''}`).ok;
    let base;
    for (;;) {
      base = await ctx.point({ text: 'Specify base point', keywords: ['Displacement', 'mOde'], def: 'Displacement' });
      if (base !== 'mOde') break;
      const m = await ctx.keyword({ text: 'Enter a copy mode option', keywords: ['Single', 'Multiple'], def: copyMode });
      if (m) copyMode = m;
    }
    if (base === null) return;
    if (base === 'Displacement') { const d = await displacement(ctx); if (d && (d.dx || d.dy || d.dz)) put([d]); return; }
    let made = 0;
    for (;;) {
      const to = await ctx.point({ text: 'Specify second point', keywords: made ? ['Array', 'Exit', 'Undo'] : ['Array'], def: made ? 'Exit' : FIRST, base, band: 'line', ghost: ctx.ghosts(list, moves(base)) });
      if (to === null || to === 'Exit') return;
      if (to === 'Undo') { await ctx.undoLast(); made--; continue; }
      let steps;
      if (to === 'Array') {
        const n = await ctx.number({ text: 'Enter number of items to array', min: 2, max: 2000, whole: true });
        if (n === null) continue;
        let fit = false, second;
        const each = (p) => Array.from({ length: n - 1 }, (_, i) => (i + 1) / (fit ? n - 1 : 1)).map((k) => ({ dx: (p.x - base.x) * k, dy: (p.y - base.y) * k, dz: 0 }));
        const show = (p) => each(p).slice(0, 50).flatMap((s) => ctx.ghosts(list, () => moveBy(s.dx, s.dy))(p));
        for (;;) {
          second = await ctx.point({ text: 'Specify second point', keywords: fit ? [] : ['Fit'], base, band: 'line', ghost: show });
          if (second !== 'Fit') break;
          fit = true;
        }
        if (!isPt(second)) continue;
        steps = each(second);
      } else { const s = stepFrom(ctx, base, to); if (!s) continue; steps = [s]; }
      if (!put(steps)) return;
      made++;
      if (copyMode === 'Single' || to === FIRST) return;
    }
  },
};

const rotate = {
  name: 'ROTATE',
  aliases: ['RO'],
  description: 'Turns objects or the roundabout about a base point, or a leg to a new bearing.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Rotate', icon: 'rotate' },
    { tab: 'modify', panel: 'Modify', label: 'Rotate', icon: 'rotate' },
    { tab: 'roundabout', panel: 'Legs', label: 'Turn Leg', icon: 'rotate' },
    { tab: 'ctx-leg', panel: 'Modify', label: 'Turn Leg', icon: 'rotate', size: 'large' },
    { tab: 'ctx-round', panel: 'Modify', label: 'Rotate', icon: 'rotate', size: 'large' },
    { tab: 'ctx-obj', panel: 'Modify', label: 'Rotate', icon: 'rotate', size: 'large' },
  ],
  menu: [{ when: 'leg', label: 'Turn Leg' }, { when: 'round', label: 'Rotate' }, { when: 'object', label: 'Rotate' }],
  async run(ctx) {
    ctx.echo('Current positive angle in UCS:  ANGDIR=counterclockwise  ANGBASE=0');
    const set = await ctx.pickSet({ legs: 'leg' });
    if (!set) return;
    if (set.legs.length && !set.round) {
      if (!set.objects.length) { await turnLegs(ctx, set.legs); return; }
      ctx.echo('The legs stay: pick a leg by itself to turn it.');
    }
    const base = await ctx.point({ text: 'Specify base point' });
    if (!isPt(base)) return;
    let copied = false, from = 0;
    const ghost = ctx.ghosts(set.objects, (p) => (p.x === base.x && p.y === base.y ? null : rotateAbout(base, Math.atan2(p.y - base.y, p.x - base.x) * DEG - from)), { round: set.round });
    for (;;) {
      const v = await ctx.angle({ text: 'Specify rotation angle', keywords: copied || !set.objects.length ? ['Reference'] : ['Copy', 'Reference'], base, def: 0, ghost });
      if (v === null) return;
      if (v === 'Copy') { copied = true; ctx.echo('Rotating a copy of the selected objects.'); continue; }
      let deg = v;
      if (v === 'Reference') {
        const ref = await angleOf(ctx, 'Specify the reference angle');
        if (ref === null) return;
        from = ref;
        const to = await ctx.angle({ text: 'Specify the new angle', keywords: ['Points'], base, def: 0, ghost });
        const next = to === 'Points' ? await twoPoints(ctx) : to;
        if (typeof next !== 'number') return;
        deg = next - ref;
      }
      if (!(deg % 360)) return;
      const items = ctx.transforms(set.objects, rotateAbout(base, deg), { copy: copied });
      if (set.round && !copied) items.push(turnRound(ctx, base, deg));
      ctx.changeAll(items, `Rotated ${what(set)} ${plain(deg)} degrees`);
      return;
    }
  },
};
const what = (set) => [set.round ? 'the roundabout' : '', set.objects.length ? count(set.objects.length) : ''].filter(Boolean).join(' and ');

/** The way from one picked point to another, in degrees. */
async function twoPoints(ctx) {
  const a = await ctx.point({ text: 'Specify first point' });
  const b = isPt(a) ? await ctx.point({ text: 'Specify second point', base: a, band: 'line' }) : null;
  return isPt(b) && !samePlace(a, b) ? Math.atan2(b.y - a.y, b.x - a.x) * DEG : null;
}
/** An angle typed, or the way between two points she picks. */
async function angleOf(ctx, text) {
  const v = await ctx.point({ text, def: 0, angle: true });
  if (!isPt(v)) return typeof v === 'number' ? v : null;
  const b = await ctx.point({ text: 'Specify second point', base: v, band: 'line' });
  return isPt(b) && !samePlace(v, b) ? Math.atan2(b.y - v.y, b.x - v.x) * DEG : null;
}

/** ROTATE of legs alone: one leg to a bearing (typed or picked from the center), or legs by an angle. */
async function turnLegs(ctx, legs) {
  const id = ctx.option().id, one = legs.length === 1 ? legs[0] : null;
  const turned = (l, b) => ctx.op.set(id, `legs.${l.id}.bearing`, Math.round(((b % 360) + 360) % 360 * 1e6) / 1e6 % 360);
  const v = one ? await ctx.point({ text: `Specify bearing of ${ctx.legWords(one)}`, keywords: ['Angle'], def: quadrant(one.bearing), defValue: one.bearing, allowNumber: true, base: ctx.round().center, band: 'bearing' }) : 'Angle';
  if (v === null) return;
  if (v !== 'Angle') { ctx.change([turned(one, typeof v === 'number' ? v : Math.round(ctx.bearingTo(v) * 100) / 100)]); return; }
  const a = await ctx.number({ text: 'Specify rotation angle, clockwise in degrees', def: 0, decimals: 'trim' });
  if (a) ctx.change(legs.map((l) => turned(l, l.bearing + a)));
}

const scale = {
  name: 'SCALE',
  aliases: ['SC'],
  description: 'Makes objects larger or smaller about a base point.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Scale', icon: 'scale' },
    { tab: 'modify', panel: 'Modify', label: 'Scale', icon: 'scale' },
  ],
  menu: { when: 'object', label: 'Scale' },
  async run(ctx) {
    const set = await ctx.pickSet({ without: ROUND_IS.scale });
    if (!set) return;
    const base = await ctx.point({ text: 'Specify base point' });
    if (!isPt(base)) return;
    let copied = false, ref = 1;
    const about = { x: base.x, y: base.y };   // elevations stay: a plan scale lifts nothing
    const ghost = ctx.ghosts(set.objects, (p) => { const d = Math.hypot(p.x - base.x, p.y - base.y); return d > 0 ? scaleAbout(about, d / ref) : null; });
    for (;;) {
      const v = await ctx.distance({ text: 'Specify scale factor', keywords: copied ? ['Reference'] : ['Copy', 'Reference'], base, ghost });
      if (v === null) return;
      if (v === 'Copy') { copied = true; ctx.echo('Scaling a copy of the selected objects.'); continue; }
      let f = v;
      if (v === 'Reference') {
        const from = await ctx.distance({ text: 'Specify reference length', def: 1 });
        if (from === null) return;
        if (!(from > 0)) { ctx.echo('Value must be positive and nonzero.', 'error'); continue; }
        ref = from;
        const to = await ctx.distance({ text: 'Specify new length', keywords: ['Points'], base, def: 1, ghost });
        const len = to === 'Points' ? await ctx.distance({ text: 'Specify first point' }) : to;
        if (typeof len !== 'number') return;
        f = len / from;
      }
      if (!(f > 0)) { ctx.echo('Value must be positive and nonzero.', 'error'); continue; }
      if (f === 1 && !copied) return;
      ctx.changeAll(ctx.transforms(set.objects, scaleAbout(about, f), { copy: copied }), `Scaled ${what(set)} by ${plain(f)}`);
      return;
    }
  },
};

const mirror = {
  name: 'MIRROR',
  aliases: ['MI'],
  description: 'Makes a mirror copy of objects across a line.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Mirror', icon: 'mirror' },
    { tab: 'modify', panel: 'Modify', label: 'Mirror', icon: 'mirror' },
  ],
  async run(ctx) {
    const set = await ctx.pickSet({ without: ROUND_IS.mirror });
    if (!set) return;
    const a = await ctx.point({ text: 'Specify first point of mirror line' });
    if (!isPt(a)) return;
    const b = await ctx.point({ text: 'Specify second point of mirror line', base: a, band: 'line', ghost: ctx.ghosts(set.objects, (p) => (p.x === a.x && p.y === a.y ? null : mirrorAcross(a, p))) });
    if (!isPt(b)) return;
    if (samePlace(a, b)) { ctx.echo('The two points of the mirror line must differ.', 'error'); return; }
    const gone = await ctx.keyword({ text: 'Erase source objects?', join: ' ', keywords: ['Yes', 'No'], def: 'No' });
    if (gone === null) return;
    ctx.changeAll(ctx.transforms(set.objects, mirrorAcross(a, b), { copy: gone === 'No' }), `Mirrored ${what(set)}`);
  },
};

const stretch = {
  name: 'STRETCH',
  aliases: ['S'],
  description: 'Moves the points inside a crossing window; what is wholly inside, or was clicked, moves whole.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Stretch', icon: 'stretch' },
    { tab: 'modify', panel: 'Modify', label: 'Stretch', icon: 'stretch' },
  ],
  async run(ctx) {
    ctx.echo('Select objects to stretch by crossing-window or crossing-polygon...');
    const set = await ctx.pickSet({ without: ROUND_IS.stretch, fresh: true });
    if (!set) return;
    /** An object's new fields for a step: only its points in the window it was caught by, or all of it. */
    const next = (o, dx, dy) => {
      const area = set.regionOf(`obj:${o.id}`);
      return area ? stretchObject(o, area, dx, dy) : transformed(o, moveBy(dx, dy));
    };
    const ghost = (base) => (p) => set.objects.slice(0, 200).map((o) => { const f = next(o, p.x - base.x, p.y - base.y); return f ? { ...o, ...f } : null; }).filter(Boolean);
    const step = await howFar(ctx, ghost);
    if (!step || (!step.dx && !step.dy)) return;
    const ops = set.objects.map((o) => { const f = next(o, step.dx, step.dy); return f ? ctx.puts(o, f) : null; }).filter(Boolean);
    if (!ops.length) { ctx.echo('No point of those objects was inside the window, so nothing was stretched.'); return; }
    ctx.changeAll(ops, `Stretched ${count(ops.length)}`);
  },
};

export default [erase, move, copy, rotate, scale, mirror, stretch];
