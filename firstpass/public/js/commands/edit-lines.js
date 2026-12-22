// The Modify commands that work on lines, arcs and circles one pick at a time, with the CAD original's prompts:
//   OFFSET (O)     a copy a set distance to one side; the roundabout's own curbs and circles can be offset too
//   TRIM (TR)      cuts off the part clicked, back to whatever crosses it; EXTEND (EX) runs an end on to what it meets.
//                  Both start as the CAD original's Quick mode does: everything that shows is an edge, Shift does the
//                  other one's work, and a press and a drag across several lines takes them all
//   FILLET (F)     rounds two lines, arcs or sides of a polyline together, or brings them to a corner
//   BREAK (BR), BREAKATPOINT, EXPLODE (X), JOIN (J), PEDIT (PE), REVERSE
// The geometry is engine/edit.js and engine/fillet.js. Each pick is a change of its own while the command runs (its Undo
// takes back the last), and one U afterwards takes back the command.
import { segmentsOf } from '../engine/objects.js';
import { crossings, segAt, nearestPiece, trimObject, extendObject, offsetObject, explodeObject, joinObjects, breakObject, reverseObject, lineOf } from '../engine/edit.js';
import { filletObjects, filletSides, filletAll } from '../engine/fillet.js';
import { isPt } from './drawing.js';

const THIN = new Set(['line', 'arc', 'circle']);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const OWN = 'That line is part of the roundabout. Change it by its grips or in Properties.';

/** The op that adds a piece of an object: on its layer, with what it is used as. */
const piece = (ctx, obj, part) => ctx.op.addObject({ kind: part.kind, ...(obj.layer ? { layer: obj.layer } : {}), ...part.fields });
/** The ops that put pieces in an object's place; the first keeps its name when it is still the same kind of thing. */
function inPlaceOf(ctx, obj, parts) {
  const [first, ...rest] = parts;
  if (!first) return [ctx.op.removeObject(obj.id)];
  const own = first.kind === obj.kind;
  return [own ? ctx.puts(obj, first.fields) : ctx.op.removeObject(obj.id), ...(own ? rest : parts).map((p) => piece(ctx, obj, p))];
}

/**
 * One line, arc or circle she clicks or names: { o, at, shift }, an option's word, a { fence }, or null for Enter. Says why
 * something else will not do, and asks again.
 */
async function pickLine(ctx, spec, { allow = (o) => THIN.has(o.kind), not = 'Cannot use that object.' } = {}) {
  for (;;) {
    const v = await ctx.entity(spec);
    if (v === null || typeof v === 'string' || v.fence) return v;
    const o = ctx.objectAt(v);
    if (!o) { ctx.echo(OWN, 'error'); continue; }
    if (!allow(o)) { ctx.echo(not, 'error'); continue; }
    // A name typed is taken as a click on the middle of its first piece.
    return { o, at: v.at || segAt(segmentsOf(o)[0], 0.5), shift: !!v.shift };
  }
}

// ---------------------------------------------------------------- OFFSET

const offsets = { distance: null, erase: 'No', layer: 'Source' };

const offset = {
  name: 'OFFSET',
  aliases: ['O'],
  description: 'Copies a line, an arc, a circle or a curb to one side, a set distance away.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Offset', icon: 'offset' },
    { tab: 'modify', panel: 'Modify', label: 'Offset', icon: 'offset' },
  ],
  async run(ctx) {
    ctx.echo(`Current settings: Erase source=${offsets.erase}  Layer=${offsets.layer}  OFFSETGAPTYPE=0`);
    for (;;) {
      const v = await ctx.distance({ text: 'Specify offset distance', keywords: ['Through', 'Erase', 'Layer'], def: offsets.distance ?? 'Through' });
      if (v === null) return;
      if (v === 'Erase') { offsets.erase = (await ctx.keyword({ text: 'Erase source object after offsetting?', join: ' ', keywords: ['Yes', 'No'], def: offsets.erase })) || offsets.erase; continue; }
      if (v === 'Layer') { offsets.layer = (await ctx.keyword({ text: 'Enter layer option for offset objects', keywords: ['Current', 'Source'], def: offsets.layer })) || offsets.layer; continue; }
      if (v !== 'Through' && !(v > 0)) { ctx.echo('Value must be positive and nonzero.', 'error'); continue; }
      offsets.distance = v === 'Through' ? null : v;
      break;
    }
    const d = offsets.distance;
    /** How far a place is from the object, on past the ends of a line. */
    const reach = (o, p) => {
      if (o.kind !== 'line') return Math.abs(Math.hypot(p.x - o.center.x, p.y - o.center.y) - o.radius);
      const near = nearestPiece(o, p), s = near.seg;
      if (o.points.length > 2 || s.type === 'arc') return near.d;
      return Math.abs((s.b.x - s.a.x) * (p.y - s.a.y) - (s.b.y - s.a.y) * (p.x - s.a.x)) / Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    };
    const to = (o, p) => offsetObject(o, d ?? reach(o, p), p);
    let done = 0;
    const undo = async () => { if (done) { done--; await ctx.undoLast(); } else ctx.echo('Command has been completely undone.'); };
    for (;;) {
      const v = await ctx.entity({ text: 'Select object to offset', keywords: ['Exit', 'Undo'], def: 'Exit' });
      if (v === null || v === 'Exit') return;
      if (v === 'Undo') { await undo(); continue; }
      let src = lineOf(ctx.objectAt(v)) || ctx.tracePick(v);   // an alignment's offset is a polyline
      if (!src || !THIN.has(src.kind)) { ctx.echo('Cannot offset that object.', 'error'); continue; }
      let many = false;
      for (;;) {
        const from = src;
        const p = await ctx.point({ text: d === null ? 'Specify through point' : 'Specify point on side to offset', keywords: many ? ['Exit', 'Undo'] : ['Exit', 'Multiple', 'Undo'], def: many ? 'next object' : 'Exit',
          ghost: (c) => { const got = to(from, c); return got.fields ? [{ ...from, id: from.id || 'offset', ...got.fields }] : []; } });
        if (p === null || p === 'Exit') return;
        if (p === 'next object') break;
        if (p === 'Multiple') { many = true; continue; }
        if (p === 'Undo') { await undo(); if (!many) break; continue; }
        const got = to(src, p);
        if (got.error) { ctx.echo(got.error, 'error'); if (many) continue; break; }
        const layer = offsets.layer === 'Current' ? ctx.app.currentLayer() : src.layer;
        const { id, name, layer: was, ...rest } = src;
        void name; void was;
        const ops = [ctx.op.addObject({ ...rest, ...got.fields, ...(layer ? { layer } : {}) })];
        if (offsets.erase === 'Yes' && id) ops.push(ctx.op.removeObject(id));
        if (!ctx.change(ops).ok) return;
        done++;
        if (!many) break;
        src = { ...rest, ...got.fields, ...(layer ? { layer } : {}) };
      }
    }
  },
};

// ---------------------------------------------------------------- TRIM and EXTEND

/** Where a dragged line, or a crossing window's border, first meets an object, or null. */
function firstMeeting(o, path) {
  const segs = segmentsOf(o);
  for (let i = 1; i < path.length; i++) {
    const f = { type: 'line', a: path[i - 1], b: path[i] };
    if (f.a.x === f.b.x && f.a.y === f.b.y) continue;
    const hits = segs.flatMap((s) => crossings(f, s)).sort((a, b) => a.s - b.s);
    if (hits.length) return { x: hits[0].x, y: hits[0].y };
  }
  return null;
}

async function cutLines(ctx, extending) {
  ctx.echo('Current settings: Projection=UCS, Edge=None, Mode=Quick');
  let only = null, done = 0;     // only: the edges she chose, as keys; null: everything that shows
  const visible = () => { const lv = ctx.app.layerView(); return ctx.objects().filter((o) => THIN.has(o.kind) && lv.shows(o)); };
  const edgesFor = (o) => ctx.edges([`obj:${o.id}`]).filter((s) => !only || only.has(s.key));

  /** The ops for one object clicked at a place, or null with the reason said. */
  function opsFor(o, at, extend) {
    const got = extend ? extendObject(o, edgesFor(o), at) : trimObject(o, edgesFor(o), at);
    if (!got.error) return extend ? [ctx.puts(o, got.fields)] : inPlaceOf(ctx, o, got.parts);
    // Quick mode takes away what crosses nothing.
    if (!extend && !only && got.error.startsWith('Object does not')) { ctx.echo(`${o.name} meets nothing there, so it was erased.`); return [ctx.op.removeObject(o.id)]; }
    ctx.echo(got.error, 'error');
    return null;
  }
  /** Everything a path goes over, each at the place it is met. */
  function across(path, extend) {
    const items = visible().map((o) => ({ o, at: firstMeeting(o, path) })).filter((x) => x.at);
    if (!items.length) { ctx.echo('Nothing was crossed.'); return; }
    const ops = items.map((x) => opsFor(x.o, x.at, extend)).filter(Boolean);
    if (ops.length && ctx.changeAll(ops, `${extend ? 'Extended' : 'Trimmed'} ${count(ops.length, 'object')}`).ok) done++;
  }

  for (;;) {
    const spec = extending
      ? { text: 'Select object to extend or shift-select to trim', keywords: ['Boundary edges', 'Crossing', ...(done ? ['Undo'] : [])] }
      : { text: 'Select object to trim or shift-select to extend', keywords: ['cuTting edges', 'Crossing', 'eRase', ...(done ? ['Undo'] : [])] };
    const v = await pickLine(ctx, { ...spec, fence: true }, { not: `Cannot ${extending ? 'EXTEND' : 'TRIM'} this object.` });
    if (v === null) return;
    if (v === 'Undo') { done--; await ctx.undoLast(); continue; }
    if (v === 'cuTting edges' || v === 'Boundary edges') {
      ctx.echo(extending ? 'Select boundary edges...' : 'Select cutting edges...');
      const set = await ctx.pickSet({ text: 'Select objects or <select all>', legs: 'leg', fresh: true });
      only = set ? new Set(set.keys) : null;
      ctx.clearPicked();
      continue;
    }
    if (v === 'eRase') {
      const set = await ctx.pickSet({ text: 'Select objects to erase', fresh: true });
      if (set && ctx.changeAll(set.objects.map((o) => ctx.op.removeObject(o.id))).ok) done++;
      ctx.clearPicked();
      continue;
    }
    if (v === 'Crossing') {
      const a = await ctx.point({ text: 'Specify first corner' });
      const b = isPt(a) ? await ctx.point({ text: 'Specify opposite corner', base: a, band: 'crossing' }) : null;
      if (isPt(b)) across([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a], extending);
      continue;
    }
    const extend = extending !== !!v.shift;
    if (v.fence) { across(v.fence, extend); continue; }
    const ops = opsFor(v.o, v.at, extend);
    if (ops && ctx.change(ops, `${extend ? 'Extended' : 'Trimmed'} ${v.o.name}`).ok) done++;
  }
}

const trim = {
  name: 'TRIM',
  aliases: ['TR'],
  description: 'Cuts off the part of a line, an arc or a circle you click, back to what crosses it.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Trim', icon: 'trim' },
    { tab: 'modify', panel: 'Modify', label: 'Trim', icon: 'trim' },
  ],
  run: (ctx) => cutLines(ctx, false),
};
const extend = {
  name: 'EXTEND',
  aliases: ['EX'],
  description: 'Runs the end of a line or an arc on to the next thing it meets.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Extend', icon: 'extend' },
    { tab: 'modify', panel: 'Modify', label: 'Extend', icon: 'extend' },
  ],
  run: (ctx) => cutLines(ctx, true),
};

// ---------------------------------------------------------------- FILLET

const rounding = { radius: 0, trim: true };

const fillet = {
  name: 'FILLET',
  aliases: ['F'],
  description: 'Rounds two lines, arcs or sides of a polyline together with an arc, or brings them to a corner.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Fillet', icon: 'fillet' },
    { tab: 'modify', panel: 'Modify', label: 'Fillet', icon: 'fillet' },
  ],
  async run(ctx) {
    ctx.echo(`Current settings: Mode = ${rounding.trim ? 'TRIM' : 'NOTRIM'}, Radius = ${rounding.radius.toFixed(4)}`);
    const askRadius = async () => {
      const r = await ctx.distance({ text: 'Specify fillet radius', def: rounding.radius });
      if (typeof r === 'number') { if (r >= 0) rounding.radius = r; else ctx.echo('Value must be positive or zero.', 'error'); }
    };
    let done = 0, many = false;
    for (;;) {
      const a = await pickLine(ctx, { text: 'Select first object', keywords: ['Undo', 'Polyline', 'Radius', 'Trim', 'Multiple'] }, { not: 'FILLET takes lines, arcs, circles and polylines.' });
      if (a === null) return;
      if (a === 'Undo') { if (done) { done--; await ctx.undoLast(); } else ctx.echo('Command has been completely undone.'); continue; }
      if (a === 'Radius') { await askRadius(); continue; }
      if (a === 'Multiple') { many = true; continue; }
      if (a === 'Trim') { const m = await ctx.keyword({ text: 'Enter Trim mode option', keywords: ['Trim', 'No trim'], def: rounding.trim ? 'Trim' : 'No trim' }); if (m) rounding.trim = m === 'Trim'; continue; }
      if (a === 'Polyline') {
        const p = await pickLine(ctx, { text: 'Select 2D polyline', keywords: ['Radius'] }, { allow: (o) => o.kind === 'line' && o.points.length > 2, not: 'That is not a polyline with corners.' });
        if (p === 'Radius') { await askRadius(); continue; }
        if (p === null) continue;
        if (!(rounding.radius > 0)) { ctx.echo('Set a radius first: type R.', 'error'); continue; }
        const all = filletAll(p.o, rounding.radius);
        if (all.done && !ctx.change([ctx.puts(p.o, all.fields)], `Filleted ${p.o.name}`).ok) return;
        ctx.echo(`${count(all.done, 'corner was', 'corners were')} filleted${all.left ? `; ${all.left} ${all.left === 1 ? 'was' : 'were'} too short` : ''}.`);
        return;
      }
      ctx.select([`obj:${a.o.id}`]);
      ctx.onEnd(() => ctx.clearPicked());
      let b;
      for (;;) {
        b = await pickLine(ctx, { text: 'Select second object or shift-select to apply corner', keywords: ['Radius'], join: ' or ' }, { not: 'FILLET takes lines, arcs, circles and polylines.' });
        if (b !== 'Radius') break;
        await askRadius();
      }
      ctx.clearPicked();
      if (b === null) return;
      const r = b.shift ? 0 : rounding.radius;
      let ops, got;
      if (a.o.id === b.o.id) {
        got = a.o.kind === 'line' ? filletSides(a.o, nearestPiece(a.o, a.at).seg.i, nearestPiece(a.o, b.at).seg.i, r) : { error: 'Pick two different objects.' };
        if (!got.error) ops = [ctx.puts(a.o, got.fields)];
      } else {
        got = filletObjects(a.o, a.at, b.o, b.at, r, { trim: rounding.trim });
        if (!got.error) {
          ops = got.joined
            ? (a.o.kind === 'line' ? [ctx.puts(a.o, got.joined), ctx.op.removeObject(b.o.id)] : [ctx.puts(b.o, got.joined), ctx.op.removeObject(a.o.id)])
            : [...(got.a ? [ctx.puts(a.o, got.a)] : []), ...(got.b ? [ctx.puts(b.o, got.b)] : []), ...(got.arc ? [piece(ctx, a.o, got.arc)] : [])];
        }
      }
      if (got.error) { ctx.echo(got.error, 'error'); continue; }
      if (ops.length && !ctx.change(ops, `Filleted ${a.o.name}${a.o.id === b.o.id ? '' : ` and ${b.o.name}`}${r > 0 ? ` with a radius of ${Math.round(r * 1000) / 1000} ft` : ' to a corner'}`).ok) return;
      done++;
      if (!many) return;
    }
  },
};

// ---------------------------------------------------------------- BREAK, EXPLODE, JOIN, PEDIT, REVERSE

async function breaking(ctx, atOnePlace) {
  const v = await pickLine(ctx, { text: 'Select object' }, { not: 'Cannot BREAK this object.' });
  if (v === null) return;
  ctx.select([`obj:${v.o.id}`]);
  ctx.onEnd(() => ctx.clearPicked());
  let first = nearestPiece(v.o, v.at), second;
  if (atOnePlace) {
    first = await ctx.point({ text: 'Specify break point' });
    if (!isPt(first)) return;
    second = first;
  } else {
    second = await ctx.point({ text: 'Specify second break point', keywords: ['First point'], base: { x: first.x, y: first.y } });
    if (second === 'First point') {
      first = await ctx.point({ text: 'Specify first break point' });
      if (!isPt(first)) return;
      second = await ctx.point({ text: 'Specify second break point', base: first });
    }
    if (!isPt(second)) return;
  }
  const got = breakObject(v.o, first, second);
  if (got.error) { ctx.echo(got.error, 'error'); return; }
  ctx.change(inPlaceOf(ctx, v.o, got.parts), `Broke ${v.o.name}`);
}
const breakIt = {
  name: 'BREAK',
  aliases: ['BR'],
  description: 'Takes out the part of an object between two points; @ for the second point just cuts it there.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Break', icon: 'break' },
    { tab: 'modify', panel: 'Modify', label: 'Break', icon: 'break' },
  ],
  run: (ctx) => breaking(ctx, false),
};
const breakAt = {
  name: 'BREAKATPOINT',
  aliases: [],
  description: 'Cuts an object in two at one point.',
  ribbon: [{ tab: 'modify', panel: 'Modify', label: 'Break at Point', icon: 'break' }],
  run: (ctx) => breaking(ctx, true),
};

const explode = {
  name: 'EXPLODE',
  aliases: ['X'],
  description: 'Takes a polyline apart into its lines and arcs, and makes an alignment a plain polyline.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Explode', icon: 'explode' },
    { tab: 'modify', panel: 'Modify', label: 'Explode', icon: 'explode' },
  ],
  async run(ctx) {
    const set = await ctx.pickSet({ allow: (o) => explodeObject(o).length > 0, without: 'only polylines with more than one piece, and alignments, can be exploded' });
    if (!set) return;
    const items = set.objects.map((o) => [ctx.op.removeObject(o.id), ...explodeObject(o).map((p) => piece(ctx, o, p))]);
    // A long polyline's pieces go over several changes: what is taken away and what is put back are in order.
    ctx.changeAll(items.some((l) => l.length > 50) ? items.flat() : items, `Exploded ${count(set.objects.length, 'object')}`);
  },
};

const joinable = (o) => o.kind === 'arc' || (o.kind === 'line' && !o.closed);
function joinOps(ctx, objects) {
  const got = joinObjects(objects);
  if (got.error) return got;
  const first = objects.find((o) => o.id === got.used[0]), rest = got.used.slice(1);
  const own = first.kind === 'line';
  return { left: got.left, used: got.used, ops: [own ? ctx.puts(first, got.fields) : ctx.op.removeObject(first.id), ...rest.map((id) => ctx.op.removeObject(id)), ...(own ? [] : [piece(ctx, first, { kind: 'line', fields: got.fields })])] };
}
const join = {
  name: 'JOIN',
  aliases: ['J'],
  description: 'Makes lines, arcs and polylines that touch end to end into one polyline.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Join', icon: 'join' },
    { tab: 'modify', panel: 'Modify', label: 'Join', icon: 'join' },
  ],
  async run(ctx) {
    const set = await ctx.pickSet({ text: 'Select objects to join', allow: joinable, without: 'only lines, arcs and open polylines can be joined' });
    if (!set) return;
    if (set.objects.length < 2) { ctx.echo('Pick two or more objects that touch end to end.', 'error'); return; }
    const order = set.keys.map((k) => set.objects.find((o) => `obj:${o.id}` === k)).filter(Boolean);
    const got = joinOps(ctx, order);
    if (got.error) { ctx.echo(got.error, 'error'); return; }
    if (!ctx.changeAll([got.ops], `Joined ${count(got.used.length, 'object')} into one`).ok) return;
    if (got.left.length) ctx.echo(`${count(got.left.length, 'object')} ${got.left.length === 1 ? 'does' : 'do'} not touch the rest and ${got.left.length === 1 ? 'was' : 'were'} left.`);
  },
};

const pedit = {
  name: 'PEDIT',
  aliases: ['PE'],
  description: 'Closes, opens, joins or reverses a polyline.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Edit Polyline', icon: 'pedit' },
    { tab: 'modify', panel: 'Modify', label: 'Edit Polyline', icon: 'pedit' },
  ],
  menu: { when: 'object', label: 'Edit Polyline', kinds: ['line'] },
  async run(ctx) {
    let id = null;
    const sel = ctx.selectedObjects().filter((o) => o.kind === 'line');
    if (sel.length === 1) id = sel[0].id;
    else {
      const v = await pickLine(ctx, { text: 'Select polyline' }, { allow: (o) => o.kind === 'line', not: 'Object selected is not a polyline.' });
      if (v === null) return;
      id = v.o.id;
    }
    ctx.onEnd(() => ctx.clearPicked());
    let done = 0;
    for (;;) {
      const o = ctx.objects().find((x) => x.id === id);
      if (!o) return;
      ctx.select([`obj:${id}`]);
      const v = await ctx.keyword({ text: 'Enter an option', join: ' ', keywords: [o.closed ? 'Open' : 'Close', 'Join', 'Reverse', 'Undo'] });
      if (v === null) return;
      if (v === 'Undo') { if (done) { done--; await ctx.undoLast(); } else ctx.echo('Command has been completely undone.'); continue; }
      let r = null;
      if (v === 'Close' || v === 'Open') {
        if (v === 'Close' && o.points.length < 3 && !o.points[0].bulge) { ctx.echo('Two points make no closed shape.', 'error'); continue; }
        r = ctx.change([ctx.op.setObject(id, 'closed', v === 'Close')], `${v === 'Close' ? 'Closed' : 'Opened'} ${o.name}`);
      } else if (v === 'Reverse') r = ctx.change([ctx.puts(o, reverseObject(o).fields)], `Reversed ${o.name}`);
      else {
        if (o.closed) { ctx.echo('A closed polyline has no ends to join. Open it first.', 'error'); continue; }
        const set = await ctx.pickSet({ fresh: true, allow: (x) => joinable(x) && x.id !== id, without: 'only other lines, arcs and open polylines can be joined to it' });
        if (!set) continue;
        const got = joinOps(ctx, [o, ...set.objects]);
        if (got.error) { ctx.echo(got.error, 'error'); continue; }
        r = ctx.changeAll([got.ops], `Joined ${count(got.used.length - 1, 'object')} to ${o.name}`);
      }
      if (r && r.ok) done++;
    }
  },
};

const reverse = {
  name: 'REVERSE',
  aliases: [],
  description: 'Makes lines and polylines run the other way, which changes the side an offset or a label takes.',
  ribbon: [{ tab: 'modify', panel: 'Modify', label: 'Reverse', icon: 'reverse' }],
  async run(ctx) {
    ctx.echo('Select a line or polyline to reverse direction:');
    const set = await ctx.pickSet({ allow: (o) => !!reverseObject(o), without: 'only lines, polylines and alignments have a direction' });
    if (!set) return;
    if (ctx.changeAll(set.objects.map((o) => ctx.puts(o, reverseObject(o).fields)), `Reversed ${count(set.objects.length, 'object')}`).ok) ctx.echo("Object's direction has been reversed.");
  },
};

export default [offset, trim, extend, fillet, breakIt, breakAt, explode, join, pedit, reverse];
