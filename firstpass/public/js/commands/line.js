// LINE (L): draws a line through the points she clicks or types, as the CAD original does: each point after the first
// asks for the next, the line so far drawn as she goes. Close (C) joins the last point to the first and ends, making a
// closed shape (3 points at least); Undo (U) takes back the last point; Enter ends. Esc (or another command started)
// ends it too and keeps what she drew, as the CAD original keeps the segments drawn before Esc: two points or more make
// the line. The whole line is one change, so one U takes it back. A point snapped to another object's point keeps that
// point's level; a typed "x,y,z" gives its own.
import { kindOf } from '../engine/objects.js';
import { Cancel } from './runner.js';

const fin = Number.isFinite;
const r3 = (v) => Math.round(v * 1000) / 1000;
const MAX = (kindOf('line').fields.find((f) => f.path === 'points') || { max: 2000 }).max;

export default {
  name: 'LINE',
  aliases: ['L', 'PLINE', 'PL'],
  description: 'Draws a line or a closed shape through points you click or type.',
  ribbon: [
    { tab: 'home', panel: 'Draw', label: 'Line', icon: 'line', size: 'large' },
  ],
  async run(ctx) {
    const pts = [];
    let closed = false, cancelled = false;
    for (;;) {
      const n = pts.length;
      const keywords = n >= 3 ? ['Close', 'Undo'] : n >= 1 ? ['Undo'] : [];
      const last = pts[n - 1];
      let v;
      try {
        v = await ctx.point({
          text: n ? 'Specify next point' : 'Specify first point', keywords,
          ...(n ? { base: last, band: 'line', sketch: { pts: pts.slice(), closed: false } } : {}),
        });
      } catch (e) {
        // Esc: with fewer than 2 points there is nothing to keep, and the runner says *Cancel* as for any command.
        if (!(e instanceof Cancel) || pts.length < 2) throw e;
        cancelled = true;
        break;
      }
      if (v === null) break;
      if (v === 'Undo') {
        if (n) { pts.pop(); ctx.echo(n === 1 ? 'Took back the first point.' : `Took back point ${n}.`); }
        continue;
      }
      if (v === 'Close') { closed = true; break; }
      if (typeof v !== 'object') continue;
      const p = { x: r3(v.x), y: r3(v.y), z: fin(v.z) ? r3(v.z) : null };
      if (last && p.x === last.x && p.y === last.y) { ctx.echo('That is the same place as the last point, so it was left out.'); continue; }
      pts.push(p);
      if (pts.length >= MAX) { ctx.echo(`A line has at most ${MAX.toLocaleString('en-US')} points, so it ends here.`); break; }
    }
    if (pts.length < 2) {
      if (pts.length) ctx.echo('A line needs at least 2 points, so none was drawn.');
      return;
    }
    if (cancelled) ctx.echo('*Cancel*', 'cancel');
    const r = ctx.change([ctx.op.addObject({ kind: 'line', points: pts, closed })]);
    if (cancelled && r && r.ok && !r.nothing) ctx.echo(`Esc kept the line through the ${pts.length} points you clicked. U takes it back.`, 'note');
  },
};
