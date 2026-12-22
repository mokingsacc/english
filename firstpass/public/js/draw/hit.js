// Hit testing against the true lines and arcs of the drawing (never against pixels): the distance from a point to a
// line segment and to a circular arc, the nearest primitive within a tolerance, and which of them a selection window or
// a lasso takes (region.js). Pure maths in world feet; tests/page/hit.test.mjs checks it.
//
// A primitive is the engine's { type: 'line', a, b } or { type: 'arc', a, b, c, r, ccw }. To make a new kind of object
// pickable, give it primitives with an owner key and pass them to nearest() (app/model-index.js builds the list).

import { taken } from './region.js';

const TAU = Math.PI * 2;

export function distToSegment(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - a.x) * dx + (py - a.y) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = a.x + t * dx - px, qy = a.y + t * dy - py;
  return Math.sqrt(qx * qx + qy * qy);
}

/** Angle swept from a to b in the arc's own direction, in [0, 2 pi). */
export function arcSweep(p) {
  const a0 = Math.atan2(p.a.y - p.c.y, p.a.x - p.c.x);
  const a1 = Math.atan2(p.b.y - p.c.y, p.b.x - p.c.x);
  let s = p.ccw ? a1 - a0 : a0 - a1;
  s %= TAU;
  if (s < 0) s += TAU;
  // A whole circle drawn as one arc from a point back to itself.
  if (s < 1e-12 && Math.hypot(p.a.x - p.b.x, p.a.y - p.b.y) < 1e-9) s = TAU;
  return s;
}

/** True when the direction from the center to (px, py) lies within the arc's span. */
export function onArcSpan(p, px, py) {
  const a0 = Math.atan2(p.a.y - p.c.y, p.a.x - p.c.x);
  const ang = Math.atan2(py - p.c.y, px - p.c.x);
  let t = p.ccw ? ang - a0 : a0 - ang;
  t %= TAU;
  if (t < 0) t += TAU;
  return t <= arcSweep(p) + 1e-12;
}

export function distToArc(px, py, p) {
  if (onArcSpan(p, px, py)) return Math.abs(Math.hypot(px - p.c.x, py - p.c.y) - p.r);
  return Math.min(Math.hypot(px - p.a.x, py - p.a.y), Math.hypot(px - p.b.x, py - p.b.y));
}

export function distToPrim(px, py, p) {
  return p.type === 'arc' ? distToArc(px, py, p) : distToSegment(px, py, p.a, p.b);
}

/**
 * The nearest of `items` ([{ prim, key, rank? }]) within tol feet of (x, y), or null. A lower rank wins a near tie (a
 * leg's own line before the circle it touches), so picking at a joint takes the more specific object.
 */
export function nearest(items, x, y, tol) {
  let best = null, bd = Infinity;
  for (const it of items) {
    const d = distToPrim(x, y, it.prim);
    if (d > tol) continue;
    const score = d + (it.rank || 0) * tol * 0.25;
    if (score < bd) { bd = score; best = { ...it, d }; }
  }
  return best;
}

/** Points along a primitive (ends included), at most `step` feet apart along arcs. */
export function primPoints(p, step = 2) {
  if (p.type !== 'arc') return [p.a, p.b];
  const sw = arcSweep(p);
  const n = Math.max(2, Math.min(256, Math.ceil((p.r * sw) / step)));
  const a0 = Math.atan2(p.a.y - p.c.y, p.a.x - p.c.x);
  const dir = p.ccw ? 1 : -1;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const ang = a0 + dir * sw * (i / n);
    out.push({ x: p.c.x + p.r * Math.cos(ang), y: p.c.y + p.r * Math.sin(ang) });
  }
  return out;
}

/** The world box of a primitive (arcs exactly, through their compass extremes). */
export function primBox(p) {
  const xs = [p.a.x, p.b.x], ys = [p.a.y, p.b.y];
  if (p.type === 'arc') {
    for (let q = 0; q < 4; q++) {
      const ang = (q * Math.PI) / 2;
      const x = p.c.x + p.r * Math.cos(ang), y = p.c.y + p.r * Math.sin(ang);
      if (onArcSpan(p, x, y)) { xs.push(x); ys.push(y); }
    }
  }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** What a selection region needs of a primitive (region.js taken): its box and its straight pieces, an arc cut fine. */
export function primPick(p, step = 1) {
  const pts = primPoints(p, step), segs = [];
  for (let i = 1; i < pts.length; i++) segs.push(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
  return { box: primBox(p), segs };
}

/** A selection window from two corners: { box, crossing }. Dragged right to left it is a crossing window. */
export function selectionWindow(w0, w1, sx0, sx1) {
  return {
    box: { x0: Math.min(w0.x, w1.x), y0: Math.min(w0.y, w1.y), x1: Math.max(w0.x, w1.x), y1: Math.max(w0.y, w1.y) },
    crossing: sx1 < sx0,
  };
}

/**
 * The owner keys a region (region.js) takes from `items` ([{ prim, key }]): a window takes an owner whose primitives all
 * lie inside it; a crossing window takes an owner with any primitive inside or crossing it.
 */
export function windowSelect(items, region, crossing) {
  const all = new Map();
  const step = Math.max(0.5, (region.box.x1 - region.box.x0 + region.box.y1 - region.box.y0) / 200);
  for (const it of items) {
    if (!all.has(it.key)) all.set(it.key, []);
    all.get(it.key).push(it.prim);
  }
  const out = [];
  for (const [key, prims] of all) {
    const takes = (p) => taken(region, crossing, primPick(p, step));
    if (crossing ? prims.some(takes) : prims.every(takes)) out.push(key);
  }
  return out;
}
