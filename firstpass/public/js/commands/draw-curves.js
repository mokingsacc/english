// The commands that draw one arc or one circle, with the CAD original's prompts:
//   ARC (A)       through three points, or by its start, center, end, included angle, chord length, radius or direction;
//                 Enter at the first prompt goes on from the end of the last line or arc, tangent to it
//   CIRCLE (C)    a center and a radius or diameter, two points (the ends of a diameter), three points on it, or a radius
//                 and two things it touches (Ttr)
// The ribbon's list gives each way its name, as the CAD original's does, and answers its options for her.
import { arcThrough } from '../engine/curves.js';
import { arcFields } from '../engine/kinds/arc.js';
import { segmentsOf } from '../engine/objects.js';
import { nearestPiece, segAt } from '../engine/edit.js';
import { tangentCircle } from '../engine/fillet.js';
import { DEG, r3, isPt, placed, samePlace, away, halfTurn, keepEnd } from './drawing.js';

const TURN = 2 * Math.PI;
const fin = Number.isFinite;
const ccw = (a) => { const s = a % TURN; return s <= 1e-12 ? s + TURN : s; };
const angleTo = (c, p) => Math.atan2(p.y - c.y, p.x - c.x);
const distTo = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** The arc from a to b that turns by sweep radians (over 0 to the left). */
function bySweep(a, b, sweep) {
  const half = distTo(a, b) / 2, r = half / Math.abs(Math.sin(sweep / 2));
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, w = angleTo(a, b);
  const up = Math.cos(sweep / 2) * r * Math.sign(sweep);
  const c = away(mid, w + Math.PI / 2, up);
  return { c: { x: c.x, y: c.y }, r, a0: angleTo(c, a), sweep };
}
const sketchOf = (arc) => (arc && fin(arc.r) && arc.r > 0 ? { pts: [{ ...away(arc.c, arc.a0, arc.r), bulge: Math.tan(arc.sweep / 4) }, away(arc.c, arc.a0 + arc.sweep, arc.r)] } : { pts: [] });

const arc = {
  name: 'ARC',
  aliases: ['A'],
  description: 'Draws an arc through three points, or from its center, end, angle, radius or direction.',
  ribbon: [{ tab: 'home', panel: 'Draw', label: 'Arc', icon: 'arc', size: 'large',
    flyout: [{ label: '3-Point' }, { label: 'Start, Center, End', how: 'SCE' }, { label: 'Start, Center, Angle', how: 'SCA' }, { label: 'Start, Center, Length', how: 'SCL' },
      { label: 'Start, End, Angle', how: 'SEA' }, { label: 'Start, End, Direction', how: 'SED' }, { label: 'Start, End, Radius', how: 'SER' },
      { label: 'Center, Start, End', how: 'CSE' }, { label: 'Center, Start, Angle', how: 'CSA' }, { label: 'Center, Start, Length', how: 'CSL' }, { label: 'Continue', how: 'CONTINUE' }]
      .map((f) => ({ label: f.label, icon: 'arc', args: [], ...(f.how ? { data: { how: f.how } } : {}) })) }],
  async run(ctx) {
    const how = (ctx.data && ctx.data.how) || null;
    /** The option the ribbon's way answers by itself at a prompt with these words, else what she answers. */
    const point = (spec, word = null) => (word ? Promise.resolve(word) : ctx.point(spec));
    const make = (a, z) => {
      if (!a || !(a.r > 0)) { ctx.echo('Invalid arc.', 'error'); return; }
      const fields = arcFields(a, fin(z) ? r3(z) : null);
      const r = ctx.change([ctx.draws('arc', fields)]);
      if (r.ok) keepEnd(ctx.app, { kind: 'line', points: [placed(away(a.c, a.a0, a.r)), placed(away(a.c, a.a0 + a.sweep, a.r))].map((p, i) => (i ? p : { ...p, bulge: Math.tan(a.sweep / 4) })) });
    };
    /** With the start and the center known: its end, its angle or its chord. */
    const aboutCenter = async (s, c) => {
      const R = distTo(s, c), a0 = angleTo(c, s);
      if (!R) { ctx.echo('Invalid arc.', 'error'); return; }
      const to = (q) => ({ c, r: R, a0, sweep: ccw(angleTo(c, q) - a0) });
      const third = how ? { E: null, A: 'Angle', L: 'chord Length' }[how[2]] : null;
      const v = await point({ text: 'Specify end point of arc', keywords: ['Angle', 'chord Length'], base: c, band: 'line', sketch: (q) => sketchOf(to(q)) }, third);
      if (v === null) return;
      if (v === 'Angle') { const deg = await ctx.angle({ text: 'Specify included angle', base: c, sketch: (q) => sketchOf({ c, r: R, a0, sweep: angleTo(c, q) }) }); if (typeof deg === 'number' && deg && Math.abs(deg) < 360) make({ c, r: R, a0, sweep: deg / DEG }, s.z); return; }
      if (v === 'chord Length') {
        const L = await ctx.distance({ text: 'Specify length of chord', base: s });
        if (typeof L !== 'number' || !L) return;
        if (Math.abs(L) > 2 * R) { ctx.echo('Invalid chord length: it is more than the diameter.', 'error'); return; }
        const small = 2 * Math.asin(Math.abs(L) / (2 * R));
        make({ c, r: R, a0, sweep: L > 0 ? small : TURN - small }, s.z);
        return;
      }
      make(to(v), s.z);
    };
    /** On from the last thing drawn, tangent to it. */
    const goOn = async () => {
      const end = ctx.app.drawn;
      if (!end) { ctx.echo('No line or arc to continue.'); return; }
      const s = end.p, by = (q) => { const t = halfTurn(angleTo(s, q) - end.way); return Math.abs(t) < 1e-9 ? null : bySweep(s, q, 2 * t); };
      const e = await ctx.point({ text: 'Specify end point of arc', base: s, sketch: (q) => sketchOf(by(q)) });
      if (isPt(e) && !samePlace(placed(e), s)) make(by(e), s.z);
    };

    if (how === 'CONTINUE') { await goOn(); return; }
    const s = await point({ text: 'Specify start point of arc', keywords: ['Center'] }, how && how[0] === 'C' ? 'Center' : null);
    if (s === null) { await goOn(); return; }
    if (s === 'Center') {
      const c = await ctx.point({ text: 'Specify center point of arc' });
      if (!isPt(c)) return;
      const from = await ctx.point({ text: 'Specify start point of arc', base: c, band: 'line' });
      if (isPt(from)) await aboutCenter({ ...from, z: from.z ?? c.z }, c);
      return;
    }
    const m = await point({ text: 'Specify second point of arc', keywords: ['Center', 'End'], base: s, band: 'line' }, how ? { C: 'Center', E: 'End' }[how[1]] : null);
    if (m === null) return;
    if (m === 'Center') { const c = await ctx.point({ text: 'Specify center point of arc', base: s, band: 'line' }); if (isPt(c)) await aboutCenter(s, c); return; }
    if (m !== 'End') {
      const e = await ctx.point({ text: 'Specify end point of arc', base: m, sketch: (q) => sketchOf(arcThrough(s, m, q)) });
      if (isPt(e)) make(arcThrough(s, m, e), s.z);
      return;
    }
    const e = await ctx.point({ text: 'Specify end point of arc', base: s, band: 'line' });
    if (!isPt(e) || samePlace(placed(e), placed(s))) return;
    /** The arc from s to e about the direction of a center: its center lies on the line half way between them. */
    const centered = (q) => { const mid = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 }, w = angleTo(s, e) + Math.PI / 2; const k = (q.x - mid.x) * Math.cos(w) + (q.y - mid.y) * Math.sin(w); const c = away(mid, w, k), a0 = angleTo(c, s); return { c: { x: c.x, y: c.y }, r: distTo(c, s), a0, sweep: ccw(angleTo(c, e) - a0) }; };
    const third = how ? { A: 'Angle', D: 'Direction', R: 'Radius' }[how[2]] : null;
    const v = await point({ text: 'Specify center point of arc', keywords: ['Angle', 'Direction', 'Radius'], base: e, band: 'line', sketch: (q) => sketchOf(centered(q)) }, third);
    if (v === null) return;
    if (v === 'Angle') { const deg = await ctx.angle({ text: 'Specify included angle', base: s, sketch: (q) => { const t = angleTo(s, q); return t ? sketchOf(bySweep(s, e, t)) : { pts: [] }; } }); if (typeof deg === 'number' && deg && Math.abs(deg) < 360) make(bySweep(s, e, deg / DEG), s.z); return; }
    if (v === 'Direction') {
      const by = (w) => { const t = halfTurn(angleTo(s, e) - w); return Math.abs(t) < 1e-9 ? null : bySweep(s, e, 2 * t); };
      const w = await ctx.angle({ text: 'Specify tangent direction for the start point of arc', base: s, sketch: (q) => sketchOf(by(angleTo(s, q))) });
      if (typeof w === 'number') make(by(w / DEG), s.z);
      return;
    }
    if (v === 'Radius') {
      const R = await ctx.distance({ text: 'Specify radius of arc', base: e });
      if (typeof R !== 'number' || !R) return;
      const half = distTo(s, e) / 2;
      if (Math.abs(R) < half - 1e-9) { ctx.echo(`Invalid radius: the ends are ${(2 * half).toFixed(2)} ft apart, so it must be at least ${half.toFixed(2)} ft.`, 'error'); return; }
      const small = 2 * Math.asin(Math.min(1, half / Math.abs(R)));
      make(bySweep(s, e, R > 0 ? small : TURN - small), s.z);
      return;
    }
    make(centered(v), s.z);
  },
};

let lastRadius = null;
const TTR = 'Ttr (tan tan radius)', TOUCHED = new Set(['line', 'arc', 'circle']);
const circle = {
  name: 'CIRCLE',
  aliases: ['C'],
  description: 'Draws a circle from its center and radius, or through two or three points.',
  ribbon: [{ tab: 'home', panel: 'Draw', label: 'Circle', icon: 'circle', size: 'large',
    flyout: [{ label: 'Center, Radius', icon: 'circle', args: [] }, { label: 'Center, Diameter', icon: 'circle', data: { how: 'Diameter' } }, { label: '2-Point', icon: 'circle', args: ['2P'] }, { label: '3-Point', icon: 'circle', args: ['3P'] }, { label: 'Tan, Tan, Radius', icon: 'circle', args: ['T'] }] }],
  async run(ctx) {
    const round = (c, r) => ({ pts: [{ x: c.x + r, y: c.y, bulge: 1 }, { x: c.x - r, y: c.y, bulge: 1 }], closed: true });
    const make = (c, r, z) => {
      if (!(r > 0)) { ctx.echo('Value must be positive and nonzero.', 'error'); return; }
      const res = ctx.change([ctx.draws('circle', { center: { ...placed(c), z: fin(z) ? r3(z) : null }, radius: r3(r) })]);
      if (res.ok) lastRadius = r;
    };
    const c = await ctx.point({ text: 'Specify center point for circle', keywords: ['3P', '2P', TTR] });
    if (c === null) return;
    if (c === TTR) {
      const touched = async (which) => {
        for (;;) {
          const v = await ctx.entity({ text: `Specify point on object for ${which} tangent of circle` });
          if (v === null) return null;
          const o = ctx.objectAt(v) || ctx.tracePick(v);
          if (!o || !TOUCHED.has(o.kind)) { ctx.echo('Pick a line, an arc or a circle.', 'error'); continue; }
          const at = v.at || segAt(segmentsOf(o)[0], 0.5);
          return { at, seg: nearestPiece(o, at).seg };
        }
      };
      const a = await touched('first'), b = a && await touched('second');
      if (!b) return;
      const r = await ctx.distance({ text: 'Specify radius of circle', ...(lastRadius ? { def: lastRadius } : {}) });
      if (r === null) return;
      const g = tangentCircle(a.seg, a.at, b.seg, b.at, r);
      if (g) make(g.c, r, null); else ctx.echo('Circle does not exist.', 'error');
      return;
    }
    if (c === '3P') {
      const a = await ctx.point({ text: 'Specify first point on circle' });
      if (!isPt(a)) return;
      const b = await ctx.point({ text: 'Specify second point on circle', base: a, band: 'line' });
      if (!isPt(b)) return;
      const d = await ctx.point({ text: 'Specify third point on circle', base: b, sketch: (q) => { const o = arcThrough(a, b, q); return o ? round(o.c, o.r) : { pts: [] }; } });
      if (!isPt(d)) return;
      const o = arcThrough(a, b, d);
      if (o) make(o.c, o.r, a.z); else ctx.echo('The three points are in one line, so no circle goes through them.', 'error');
      return;
    }
    if (c === '2P') {
      const a = await ctx.point({ text: "Specify first end point of circle's diameter" });
      if (!isPt(a)) return;
      const mid = (q) => ({ x: (a.x + q.x) / 2, y: (a.y + q.y) / 2 });
      const b = await ctx.point({ text: "Specify second end point of circle's diameter", base: a, band: 'line', sketch: (q) => round(mid(q), distTo(a, q) / 2) });
      if (isPt(b)) make(mid(b), distTo(a, b) / 2, a.z);
      return;
    }
    const byDiameter = !!(ctx.data && ctx.data.how === 'Diameter');
    const radius = (k) => ({ base: c, band: 'line', allowNumber: true, sketch: (q) => round(c, distTo(c, q) * k) });
    const v = byDiameter ? 'Diameter' : await ctx.point({ text: 'Specify radius of circle', keywords: ['Diameter'], ...(lastRadius ? { def: lastRadius } : {}), ...radius(1) });
    if (v === null) return;
    if (v === 'Diameter') {
      const d = await ctx.point({ text: 'Specify diameter of circle', ...(lastRadius ? { def: 2 * lastRadius } : {}), ...radius(0.5) });
      if (d !== null) make(c, (typeof d === 'number' ? d : distTo(c, d)) / 2, c.z);
      return;
    }
    make(c, typeof v === 'number' ? v : distTo(c, v), c.z);
  },
};

export default [arc, circle];
