// "Select objects:", the question every Modify command begins with, as the CAD original asks it: what was selected before
// the command is taken at once ("3 found"); otherwise clicks add one at a time, a click on nothing starts a window or a
// crossing window, Shift takes away, and Enter ends. She can also type Window, Crossing, Last, Previous, All, Remove, Add,
// Undo, an object's name, or a corner of a window as x,y. What is picked shows as selected until the command ends, and Previous finds it again.
//
//   const set = await pickSet(ctx, { legs: 'leg' });   -> null when nothing was picked, else
//     { keys, objects: [object], legs: [leg], round: true | false, regionOf(key) -> the window that caught it, or null }
//   legs: what a click on the roundabout means: 'leg' a leg (or the roundabout itself, on its circle), 'round' the whole
//     roundabout wherever it is clicked, null it cannot be picked (what the command says about it is `without`)
//   allow(object) -> false for objects this command cannot take ("1 was not a line")
import { objKey, objIdOf } from '../app/selection.js';
import { boxRegion } from '../draw/region.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The keys a command can take, from any keys: a leg's becomes the roundabout's where the command moves the whole of it. */
function fit(ctx, keys, { legs = null, allow = () => true }) {
  const out = [], seen = new Set();
  let refused = 0;
  const byId = new Map(ctx.objects().map((o) => [o.id, o]));
  for (const k of keys) {
    const id = objIdOf(k);
    let key = k;
    if (id) { const o = byId.get(id); if (!o || !allow(o)) { refused++; continue; } }
    else if (legs === 'round') key = 'round';
    else if (!legs) { refused++; continue; }
    if (!seen.has(key)) { seen.add(key); out.push(key); }
  }
  return { keys: out, refused };
}

const boxOf = (a, b) => boxRegion({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });

function answerOf(ctx, keys, regions = new Map()) {
  const has = new Set(keys);
  return {
    keys, round: has.has('round'), regionOf: (key) => regions.get(key) || null,
    objects: ctx.objects().filter((o) => has.has(objKey(o.id))),
    legs: ctx.round() ? ctx.round().legs.filter((l) => has.has(`leg:${l.id}`)) : [],
  };
}

export async function pickSet(ctx, { text = 'Select objects', legs = null, allow, without = 'this command does not take that', window = null, fresh = false } = {}) {
  const opts = { legs, allow };
  const refusal = (n) => { if (n) ctx.echo(`${n} not used: ${without}.`, 'note'); };
  const regions = new Map();
  const done = (keys) => { ctx.keepPrevious(keys); ctx.onEnd(() => ctx.clearPicked()); return answerOf(ctx, keys, regions); };

  const before = fresh ? [] : ctx.selection();
  if (before.length) {
    const got = fit(ctx, before, opts);
    ctx.echo(`${text}: ${got.keys.length} found`, 'prompt');
    refusal(got.refused);
    if (got.keys.length) { ctx.select(got.keys); return done(got.keys); }
  }
  ctx.select([]);
  let keys = [], removing = false;
  const steps = [];
  ctx.onEnd(() => ctx.clearPicked());
  for (;;) {
    const v = await ctx.askSet({ text: removing ? 'Remove objects' : text, find: ctx.findPick, window });
    if (v === null) break;
    let add = null, take = false, region = null;
    if (v === 'Undo') {
      if (steps.length) { keys = steps.pop(); ctx.select(keys); ctx.echo(`${plural(keys.length, 'object')} selected`); } else ctx.echo('Nothing to undo.');
      continue;
    }
    if (v === 'Remove') { removing = true; continue; }
    if (v === 'Add') { removing = false; continue; }
    if (v === 'ALL') add = ctx.allPicks(legs);
    else if (v === 'Last') add = ctx.lastPick();
    else if (v === 'Previous') { add = ctx.previousPicks(); if (!add.length) { ctx.echo('*No previous selection set.*', 'error'); continue; } }
    else if (v === 'Window' || v === 'Crossing') {
      const a = await ctx.point({ text: 'Specify first corner' });
      if (!a) continue;
      const b = await ctx.point({ text: 'Specify opposite corner', base: a, band: v === 'Crossing' ? 'crossing' : 'window' });
      if (!b) continue;
      add = ctx.windowPicks(a, b, v === 'Crossing');
      region = boxOf(a, b);
    } else if (v.corner) {
      // A corner typed starts a window as a click on nothing does: to the right a window, to the left a crossing one.
      const b = await ctx.point({ text: 'Specify opposite corner', base: v.corner, band: 'corner' });
      if (!b) continue;
      add = ctx.windowPicks(v.corner, b, b.x < v.corner.x);
      region = boxOf(v.corner, b);
    } else { add = v.add || v.remove; take = !!v.remove; region = v.region || null; }
    take = take || removing;
    const got = fit(ctx, add, opts);
    const now = new Set(keys);
    const count = got.keys.length;
    steps.push(keys);
    let line;
    if (take) {
      const gone = got.keys.filter((k) => now.has(k));
      keys = keys.filter((k) => !gone.includes(k));
      line = `${count} found, ${gone.length} removed, ${keys.length} total`;
    } else {
      const news = got.keys.filter((k) => !now.has(k)), twice = count - news.length;
      keys = [...keys, ...news];
      // What it was last caught by, as the CAD original's STRETCH takes it: a window, or a click.
      for (const k of got.keys) if (region) regions.set(k, region); else regions.delete(k);
      line = `${count} found${twice ? ` (${twice} duplicate${twice === 1 ? '' : 's'})` : ''}${now.size ? `, ${keys.length} total` : ''}`;
    }
    ctx.echo(`${removing ? 'Remove objects' : text}: ${v.region ? 'Specify opposite corner: ' : ''}${line}`, 'prompt');
    refusal(got.refused);
    ctx.select(keys);
  }
  return keys.length ? done(keys) : null;
}
