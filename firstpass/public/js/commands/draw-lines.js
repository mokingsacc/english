// The commands that draw through points, with the CAD original's prompts:
//   LINE (L)          each piece its own two-point line; Close, eXit and Undo; Enter at the first prompt goes on from the
//                     end of the last line or arc drawn
//   PLINE (PL)        one polyline of straight pieces and arcs, flat at its first point's elevation
//   3DPOLY (3P)       one polyline that keeps an elevation at each vertex
//   FEATURELINE       a 3D polyline whose elevations are asked for as it goes: by elevation, grade, slope or difference
//   RECTANG (REC)     a closed polyline from two corners, or an area, dimensions or a rotation
//   POLYGON (POL)     a closed polyline of 3 to 1,024 equal sides
// What is drawn so far shows as a sketch the snaps can catch, and the whole command is one change, so one U takes it
// back. Esc (or another command started) keeps what was drawn, as the CAD original keeps the pieces before Esc.
import { kindOf } from '../engine/objects.js';
import { bulgeThrough, segmentsOf as piecesOf } from '../engine/curves.js';
import { LEVEL, BULGE_MAX } from '../engine/kinds/fields.js';
import { Cancel } from './runner.js';
import { DEG, r3, isPt, placed, samePlace, away, halfTurn, wayOf, keepEnd } from './drawing.js';

const fin = Number.isFinite;
const MAX = (kindOf('line').fields.find((f) => f.path === 'points') || { max: 2000 }).max;
const whole = (n) => n.toLocaleString('en-US');
/** The bulge of an arc that turns this many radians, never past what a polyline can hold. */
const bulgeOf = (sweep) => Math.max(-BULGE_MAX, Math.min(BULGE_MAX, Math.tan(sweep / 4)));

/**
 * Runs the questions of a drawing command and keeps what was drawn when Esc ends them early: ask() is the command's own
 * loop, keep() makes the change (a no-op when there is nothing yet).
 */
export async function drawing(ctx, ask, keep) {
  try { await ask(); } catch (e) {
    if (!(e instanceof Cancel)) throw e;
    keep();
    throw e;
  }
  keep();
}

const line = {
  name: 'LINE',
  aliases: ['L'],
  description: 'Draws straight lines from point to point, each its own object.',
  ribbon: [{ tab: 'home', panel: 'Draw', label: 'Line', icon: 'line2', size: 'large' }],
  async run(ctx) {
    const pts = [];
    let closed = false;
    await drawing(ctx, async () => {
      let first = await ctx.point({ text: 'Specify first point' });
      if (first === null) {
        const end = ctx.app.drawn;
        if (!end) { ctx.echo('No line or arc to continue.'); return; }
        first = end.p;
        if (end.arc) {
          // After an arc the line goes on along it, and only its length is asked.
          const len = await ctx.distance({ text: 'Length of line', base: first });
          if (typeof len !== 'number' || !(len > 0)) return;
          pts.push(first);
          first = away(first, end.way, len);
        }
      }
      pts.push(placed(first));
      while (!closed && pts.length < MAX) {
        const n = pts.length, last = pts[n - 1];
        const v = await ctx.point({ text: 'Specify next point', keywords: n >= 3 ? ['Close', 'eXit', 'Undo'] : n === 2 ? ['eXit', 'Undo'] : ['Undo'], base: last, band: 'line', sketch: { pts: pts.slice(), closed: false } });
        if (v === null || v === 'eXit') return;
        if (v === 'Close') { closed = true; return; }
        if (v === 'Undo') { if (n > 1) pts.pop(); else ctx.echo('All segments already undone.'); continue; }
        const p = placed(v);
        if (!samePlace(p, last)) pts.push(p);
      }
    }, () => {
      const list = [];
      for (let i = 1; i < pts.length + (closed ? 1 : 0); i++) list.push({ points: [pts[i - 1], pts[i % pts.length]], closed: false });
      if (!list.length) return;
      ctx.changeAll(list.map((f) => ctx.draws('line', f)), list.length > 1 ? `Drew ${list.length} lines` : undefined);
      keepEnd(ctx.app, { kind: 'line', ...list[list.length - 1] });
    });
  },
};

const pline = {
  name: 'PLINE',
  aliases: ['PL', 'POLYLINE'],
  description: 'Draws one polyline of straight pieces and arcs. It is flat; 3DPOLY keeps an elevation at each vertex.',
  ribbon: [{ tab: 'home', panel: 'Draw', label: 'Polyline', icon: 'line', size: 'large' }],
  async run(ctx) {
    const pts = [];        // each vertex, with the bulge of the piece that starts at it once that piece is drawn
    let closed = false;
    const lastPiece = () => { const s = piecesOf(pts.map((p) => ({ ...p }))); return s[s.length - 1] || null; };
    /** The way the next piece starts: on from the last one, or from the last thing drawn, or east. */
    const way = () => { const s = lastPiece(); return s ? wayOf(s) : ctx.app.drawn ? ctx.app.drawn.way : 0; };
    const z0 = () => pts[0].z;
    const add = (v, bulge = 0) => {
      const p = { ...placed(v), z: z0() };
      if (samePlace(p, pts[pts.length - 1])) return false;
      if (bulge) pts[pts.length - 1].bulge = bulge;
      pts.push(p);
      return true;
    };
    const undo = () => { if (pts.length > 1) { pts.pop(); delete pts[pts.length - 1].bulge; } else ctx.echo('All segments already undone.'); };
    /** The bulge of an arc from the last vertex to b that starts along a way. */
    const tangentBulge = (b, w = way()) => { const a = pts[pts.length - 1]; return bulgeOf(2 * halfTurn(Math.atan2(b.y - a.y, b.x - a.x) - w)); };
    /** What is drawn so far, with a piece on to the cursor. */
    const live = (bulgeTo) => (c) => { const list = pts.map((p) => ({ ...p })); const b = bulgeTo(c); if (b === null || samePlace(c, list[list.length - 1])) return { pts: list }; if (b) list[list.length - 1].bulge = b; return { pts: [...list, { x: c.x, y: c.y, z: null }] }; };
    const drawnSoFar = () => ({ pts: pts.map((p) => ({ ...p })), closed: false });

    /** One arc piece by the option she gave; true when it was drawn. */
    async function arcBy(kw) {
      const a = pts[pts.length - 1];
      if (kw === 'Second pt') {
        const m = await ctx.point({ text: 'Specify second point on arc', base: a, band: 'line', sketch: drawnSoFar() });
        if (!isPt(m)) return false;
        const e = await ctx.point({ text: 'Specify end point of arc', base: m, sketch: live((c) => bulgeThrough(a, m, c)) });
        return isPt(e) && add(e, bulgeThrough(a, m, e));
      }
      if (kw === 'Direction') {
        const w = await ctx.angle({ text: 'Specify the tangent direction for the start point of arc', base: a, sketch: drawnSoFar() });
        if (typeof w !== 'number') return false;
        const e = await ctx.point({ text: 'Specify endpoint of the arc', base: a, sketch: live((c) => tangentBulge(c, w / DEG)) });
        return isPt(e) && add(e, tangentBulge(e, w / DEG));
      }
      if (kw === 'Radius') {
        const r = await ctx.distance({ text: 'Specify radius of arc' });
        if (typeof r !== 'number' || !r) return false;
        // Of the two arcs of this radius the one that leaves nearest the way the polyline runs; a radius under 0 the long way.
        const by = (c) => {
          const half = Math.hypot(c.x - a.x, c.y - a.y) / 2, R = Math.abs(r);
          if (!half || half > R + 1e-9) return null;
          const turn = 2 * Math.asin(Math.min(1, half / R)), sweep = r > 0 ? turn : 2 * Math.PI - turn;
          const off = halfTurn(Math.atan2(c.y - a.y, c.x - a.x) - way());
          return bulgeOf(sweep) * (off >= 0 ? 1 : -1);
        };
        const e = await ctx.point({ text: 'Specify endpoint of arc', base: a, sketch: live(by) });
        if (!isPt(e)) return false;
        const b = by(e);
        if (b === null) { ctx.echo(`Radius is too small: the endpoint is ${(2 * Math.abs(r)).toFixed(2)} ft or more away.`, 'error'); return false; }
        return add(e, b);
      }
      if (kw === 'Angle') {
        const deg = await ctx.angle({ text: 'Specify included angle', base: a });
        if (typeof deg !== 'number' || !deg || Math.abs(deg) >= 360) return false;
        const e = await ctx.point({ text: 'Specify endpoint of arc', base: a, sketch: live(() => bulgeOf(deg / DEG)) });
        return isPt(e) && add(e, bulgeOf(deg / DEG));
      }
      // CEnter: the end lies on the circle about it, counterclockwise from the last vertex.
      const c = await ctx.point({ text: 'Specify center point of arc', base: a, band: 'line', sketch: drawnSoFar() });
      if (!isPt(c)) return false;
      const R = Math.hypot(a.x - c.x, a.y - c.y), a0 = Math.atan2(a.y - c.y, a.x - c.x);
      if (!R) return false;
      const onTo = (q) => { let s = Math.atan2(q.y - c.y, q.x - c.x) - a0; if (s <= 0) s += 2 * Math.PI; return s; };
      const e = await ctx.point({ text: 'Specify endpoint of arc', keywords: ['Angle', 'Length'], base: c, band: 'line', sketch: (q) => { const list = pts.map((p) => ({ ...p })); const s = onTo(q), to = away(c, a0 + s, R); list[list.length - 1].bulge = bulgeOf(s); return { pts: [...list, { ...to, z: null }] }; } });
      let sweep = null;
      if (e === 'Angle') { const deg = await ctx.angle({ text: 'Specify included angle', base: c }); sweep = typeof deg === 'number' ? deg / DEG : null; }
      else if (e === 'Length') { const L = await ctx.distance({ text: 'Specify length of chord', base: a }); if (typeof L === 'number' && L > 0 && L <= 2 * R) sweep = 2 * Math.asin(L / (2 * R)); else if (typeof L === 'number') ctx.echo('Value must be positive, and at most twice the radius.', 'error'); }
      else if (isPt(e)) sweep = onTo(e);
      return !!sweep && add(away(c, a0 + sweep, R), bulgeOf(sweep));
    }

    await drawing(ctx, async () => {
      const first = await ctx.point({ text: 'Specify start point' });
      if (!isPt(first)) return;
      pts.push(placed(first));
      let arcs = false;
      while (!closed && pts.length < MAX) {
        const n = pts.length, last = pts[n - 1];
        if (!arcs) {
          const v = await ctx.point({ text: 'Specify next point', keywords: n >= 2 ? ['Arc', 'Close', 'Length', 'Undo'] : ['Arc', 'Length', 'Undo'], base: last, band: 'line', sketch: drawnSoFar() });
          if (v === null) return;
          if (v === 'Arc') { arcs = true; continue; }
          if (v === 'Close') { if (n > 2 || last.bulge || pts[0].bulge) closed = true; else ctx.echo('Two points make no closed shape.', 'error'); if (closed) return; continue; }
          if (v === 'Undo') { undo(); continue; }
          if (v === 'Length') { const L = await ctx.distance({ text: 'Specify length of line', base: last }); if (typeof L === 'number' && L) add(away(last, way(), L)); continue; }
          add(v);
          continue;
        }
        const v = await ctx.point({ text: 'Specify endpoint of arc', keywords: n >= 2 ? ['Angle', 'CEnter', 'CLose', 'Direction', 'Line', 'Radius', 'Second pt', 'Undo'] : ['Angle', 'CEnter', 'Direction', 'Line', 'Radius', 'Second pt', 'Undo'], base: last, sketch: live(tangentBulge) });
        if (v === null) return;
        if (v === 'Line') { arcs = false; continue; }
        if (v === 'Undo') { undo(); continue; }
        if (v === 'CLose') { pts[n - 1].bulge = tangentBulge(pts[0]); closed = true; return; }
        if (typeof v === 'string') { await arcBy(v); continue; }
        add(v, tangentBulge(v));
      }
      if (pts.length >= MAX) ctx.echo(`A polyline has at most ${whole(MAX)} vertices, so it ends here.`);
    }, () => {
      if (pts.length < 2) return;
      const fields = { points: pts, closed };
      const r = ctx.change([ctx.draws('line', fields)]);
      if (r.ok) keepEnd(ctx.app, { kind: 'line', ...fields });
    });
  },
};

const poly3d = {
  name: '3DPOLY',
  aliases: ['3P', '3DP'],
  description: 'Draws a polyline that keeps an elevation at each vertex: type x,y,z, or snap to points that have one.',
  ribbon: [{ tab: 'home', panel: 'Draw', label: '3D Polyline', icon: 'poly3d' }],
  async run(ctx) {
    const pts = [];
    let closed = false;
    await drawing(ctx, async () => {
      const first = await ctx.point({ text: 'Specify start point of polyline' });
      if (!isPt(first)) return;
      pts.push(placed(first));
      while (pts.length < MAX) {
        const n = pts.length, last = pts[n - 1];
        const v = await ctx.point({ text: 'Specify endpoint of line', keywords: n >= 3 ? ['Close', 'Undo'] : ['Undo'], base: last, band: 'line', sketch: { pts: pts.slice(), closed: false } });
        if (v === null) return;
        if (v === 'Close') { closed = true; return; }
        if (v === 'Undo') { if (n > 1) pts.pop(); else ctx.echo('All segments already undone.'); continue; }
        const p = placed(v);
        if (!samePlace(p, last)) pts.push(p);
      }
    }, () => {
      if (pts.length < 2) return;
      const r = ctx.change([ctx.draws('line', { points: pts, closed })]);
      if (r.ok) keepEnd(ctx.app, { kind: 'line', points: pts, closed });
      const none = pts.filter((p) => p.z === null).length;
      if (r.ok && none) ctx.echo(`${none === pts.length ? 'Its vertices have' : `${none} of its ${pts.length} vertices ${none === 1 ? 'has' : 'have'}`} no elevation yet. Set one in Properties, or draw it with FEATURELINE, which asks for each.`, 'note');
    });
  },
};

const FT = { min: LEVEL.min, max: LEVEL.max };
const featureline = {
  name: 'FEATURELINE',
  aliases: ['DRAWFEATURELINE', 'FL'],
  description: 'Draws a 3D polyline and asks for each elevation: typed, or by grade, slope or difference from the last.',
  ribbon: [{ tab: 'home', panel: 'Create Design', label: 'Feature Line', icon: 'featureLine' }],
  async run(ctx) {
    const pts = [];
    let closed = false, grade = 0;
    /** The elevation of the next vertex, d feet on from the last one; null when she took the point back. */
    async function nextZ(d) {
      const last = pts[pts.length - 1].z;
      let ask = 'Grade';
      for (;;) {
        if (ask === 'Grade') {
          const v = await ctx.number({ text: 'Specify grade', keywords: ['SLope', 'Elevation', 'Difference'], def: grade });
          if (v === null) return null;
          if (typeof v === 'string') { ask = v; continue; }
          grade = v;
          return last + (d * v) / 100;
        }
        if (ask === 'SLope') {
          const v = await ctx.number({ text: 'Specify slope as feet across for each foot up', keywords: ['Grade', 'Elevation', 'Difference'] });
          if (v === null) return null;
          if (typeof v === 'string') { ask = v; continue; }
          if (!v) { ctx.echo('Value must not be zero.', 'error'); continue; }
          return last + d / v;
        }
        const diff = ask === 'Difference';
        const v = await ctx.number({ text: diff ? 'Specify elevation difference' : 'Specify elevation', keywords: diff ? ['Grade', 'SLope', 'Elevation'] : ['Grade', 'SLope', 'Difference'], def: diff ? 0 : last, ...(diff ? {} : FT) });
        if (v === null) return null;
        if (typeof v === 'string') { ask = v; continue; }
        return diff ? last + v : v;
      }
    }
    await drawing(ctx, async () => {
      const first = await ctx.point({ text: 'Specify start point' });
      if (!isPt(first)) return;
      const z = fin(first.z) ? first.z : await ctx.number({ text: 'Specify elevation', def: 0, ...FT });
      if (z === null) return;
      pts.push({ ...placed(first), z: r3(z) });
      while (pts.length < MAX) {
        const n = pts.length, last = pts[n - 1];
        const v = await ctx.point({ text: 'Specify the next point', keywords: n >= 3 ? ['Close', 'Undo'] : n === 2 ? ['Undo'] : [], base: last, band: 'line', sketch: { pts: pts.slice(), closed: false } });
        if (v === null) return;
        if (v === 'Close') { closed = true; return; }
        if (v === 'Undo') { pts.pop(); continue; }
        const p = placed(v);
        if (samePlace(p, last)) continue;
        const d = Math.hypot(p.x - last.x, p.y - last.y);
        const pz = fin(v.z) && v.z !== last.z ? v.z : await nextZ(d);
        if (pz === null) return;
        if (pz < LEVEL.min || pz > LEVEL.max) { ctx.echo(`That puts the point at ${pz.toFixed(2)} ft. An elevation is from ${LEVEL.min} to ${LEVEL.max} ft.`, 'error'); continue; }
        pts.push({ ...p, z: r3(pz) });
        ctx.echo(`Distance ${d.toFixed(3)}', grade ${(((pz - last.z) / d) * 100).toFixed(2)}%, elevation ${pz.toFixed(3)}'`, 'note');
      }
    }, () => {
      if (pts.length < 2) return;
      const r = ctx.change([ctx.draws('line', { points: pts, closed })]);
      if (r.ok) keepEnd(ctx.app, { kind: 'line', points: pts, closed });
    });
  },
};

/** A rectangle's four corners: from a, w along a direction (radians) and h square to the left of it. */
export function rectangle(a, w, h, angle = 0) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const at = (u, v) => ({ x: r3(a.x + u * c - v * s), y: r3(a.y + u * s + v * c), z: a.z ?? null });
  return [at(0, 0), at(w, 0), at(w, h), at(0, h)];
}
let rectLength = 10, rectWidth = 10, rectAngle = 0;

const rectang = {
  name: 'RECTANG',
  aliases: ['REC', 'RECTANGLE'],
  description: 'Draws a rectangle from two corners, or from its area, dimensions or rotation.',
  ribbon: [{ tab: 'home', panel: 'Draw', label: 'Rectangle', icon: 'rect' }],
  async run(ctx) {
    let z = null, a;
    for (;;) {
      a = await ctx.point({ text: 'Specify first corner point', keywords: ['Elevation'] });
      if (a !== 'Elevation') break;
      const v = await ctx.number({ text: 'Specify the elevation for rectangles', def: z ?? 0, ...FT });
      if (v !== null) z = r3(v);
    }
    if (!isPt(a)) return;
    const p = placed(a);
    if (z !== null) p.z = z;
    let angle = rectAngle, size = null;
    const local = (q) => { const dx = q.x - p.x, dy = q.y - p.y; return { w: dx * Math.cos(angle) + dy * Math.sin(angle), h: -dx * Math.sin(angle) + dy * Math.cos(angle) }; };
    // Once its size is given, the cursor only says which way it lies from the corner.
    const sized = (q) => { const l = local(q); return size ? { w: size.w * (l.w < 0 ? -1 : 1), h: size.h * (l.h < 0 ? -1 : 1) } : l; };
    for (;;) {
      const v = await ctx.point({ text: 'Specify other corner point', keywords: ['Area', 'Dimensions', 'Rotation'], base: p, sketch: (q) => { const l = sized(q); return { pts: rectangle(p, l.w, l.h, angle), closed: true }; } });
      if (v === null) return;
      if (v === 'Rotation') { const t = await ctx.angle({ text: 'Specify rotation angle', def: r3(rectAngle * DEG), base: p }); if (typeof t === 'number') { angle = rectAngle = t / DEG; } continue; }
      if (v === 'Dimensions') {
        const L = await ctx.distance({ text: 'Specify length for rectangles', def: rectLength, defValue: rectLength });
        const W = typeof L === 'number' ? await ctx.distance({ text: 'Specify width for rectangles', def: rectWidth, defValue: rectWidth }) : null;
        if (typeof L === 'number' && typeof W === 'number' && L > 0 && W > 0) { rectLength = L; rectWidth = W; size = { w: L, h: W }; } else if (L !== null && W !== null) ctx.echo('Value must be positive and nonzero.', 'error');
        continue;
      }
      if (v === 'Area') {
        const area = await ctx.number({ text: 'Enter area of rectangle in square feet', def: 100, min: 0.01, max: 1e10 });
        if (area === null) continue;
        const by = await ctx.keyword({ text: 'Calculate rectangle dimensions based on', join: ' ', keywords: ['Length', 'Width'], def: 'Length' });
        if (by === null) continue;
        const d = await ctx.distance({ text: `Enter rectangle ${by.toLowerCase()}`, def: by === 'Length' ? rectLength : rectWidth, defValue: by === 'Length' ? rectLength : rectWidth });
        if (typeof d === 'number' && d > 0) size = by === 'Length' ? { w: d, h: area / d } : { w: area / d, h: d };
        continue;
      }
      const l = sized(v);
      if (Math.abs(l.w) < 1e-3 || Math.abs(l.h) < 1e-3) { ctx.echo('Point must differ from the first corner both ways.', 'error'); continue; }
      ctx.change([ctx.draws('line', { points: rectangle(p, l.w, l.h, angle), closed: true })]);
      return;
    }
  },
};

let sides = 4;
const polygon = {
  name: 'POLYGON',
  aliases: ['POL'],
  description: 'Draws a closed shape of equal sides about a center, or from one of its edges.',
  ribbon: [{ tab: 'home', panel: 'Draw', label: 'Polygon', icon: 'polygon' }],
  async run(ctx) {
    const n = await ctx.number({ text: 'Enter number of sides', def: sides, min: 3, max: 1024 });
    if (n === null) return;
    if (!Number.isInteger(n)) { ctx.echo('Requires an integer between 3 and 1024.', 'error'); return; }
    sides = n;
    const turn = (2 * Math.PI) / n;
    const c = await ctx.point({ text: 'Specify center of polygon', keywords: ['Edge'] });
    if (c === null) return;
    const make = (points) => ctx.change([ctx.draws('line', { points: points.map(placed), closed: true })]);
    if (c === 'Edge') {
      const a = await ctx.point({ text: 'Specify first endpoint of edge' });
      if (!isPt(a)) return;
      const from = (b) => { const d = Math.hypot(b.x - a.x, b.y - a.y); let p = { x: a.x, y: a.y, z: a.z }, w = Math.atan2(b.y - a.y, b.x - a.x); const out = []; for (let i = 0; i < n; i++) { out.push(p); p = { ...away(p, w, d), z: a.z }; w += turn; } return out; };
      const b = await ctx.point({ text: 'Specify second endpoint of edge', base: a, sketch: (q) => ({ pts: from(q), closed: true }) });
      if (isPt(b) && !samePlace(placed(a), placed(b))) make(from(b));
      return;
    }
    const how = await ctx.keyword({ text: 'Enter an option', join: ' ', keywords: ['Inscribed in circle', 'Circumscribed about circle'], def: 'I', defValue: 'Inscribed in circle' });
    if (how === null) return;
    const out = how.startsWith('C') ? 1 / Math.cos(turn / 2) : 1, shift = how.startsWith('C') ? turn / 2 : 0;
    // A picked radius also turns the polygon: a corner (or the middle of a side) lies on it; a typed one keeps its foot level.
    const about = (r, w) => Array.from({ length: n }, (_, i) => ({ ...away(c, w + shift + i * turn, r * out), z: c.z }));
    const v = await ctx.point({ text: 'Specify radius of circle', base: c, band: 'line', allowNumber: true, sketch: (q) => ({ pts: about(Math.hypot(q.x - c.x, q.y - c.y), Math.atan2(q.y - c.y, q.x - c.x)), closed: true }) });
    if (v === null) return;
    const r = typeof v === 'number' ? v : Math.hypot(v.x - c.x, v.y - c.y);
    if (!(r > 0)) { ctx.echo('Value must be positive and nonzero.', 'error'); return; }
    make(about(r, typeof v === 'number' ? -Math.PI / 2 + turn / 2 - shift : Math.atan2(v.y - c.y, v.x - c.x)));
  },
};

export default [line, pline, poly3d, featureline, rectang, polygon];
