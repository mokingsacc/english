// Picking objects in the plan view (docs/design.md Phase 2): what is under the cursor and what a selection window takes,
// on each object's true geometry from its kind's shape (never pixels), whatever its kind. Points are picked near their
// place, lines near their line and a text anywhere in its box (a line as near wins); a surface (any shape with a mesh) near its border or a contour line, and by a click
// anywhere inside its border, as a hatch is picked by its area (ui/viewport.js: a press inside that moves drags out a
// window instead, so a ground surface under the whole site never stops a window). Pure maths in world feet;
// tests/page/objects-view.test.mjs checks it.
//
//   pickData(shape) -> { box, pts, segs, loops, texts }    made once per shape (app/shapes.js memo)
//   objectNear(items, x, y, tol) -> { id, d } | null   the nearest point or line within tol ft (a point wins a near tie)
//   areaUnder(items, x, y) -> id | null               the last drawn surface whose border holds the point
//   windowObjects(items, region, crossing) -> [id]    a window (region.js) takes what lies wholly inside it; a crossing
//                                                      window takes what it touches or lies inside
// items: [{ id, pick }] where pick is pickData of that object's shape.
import { distToSegment } from './hit.js';
import { insideLoops, taken } from './region.js';

export { insideLoops };

const fin = Number.isFinite;

/** What picking needs from a shape: its box, its points, its line pieces, its texts' boxes and a surface's border loops. */
export function pickData(shape) {
  const pts = [], segs = [], loops = [], texts = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (p) => { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; };
  const ok = (p) => p && fin(p.x) && fin(p.y);
  for (const p of (shape && shape.points) || []) if (ok(p)) { pts.push(p.x, p.y); grow(p); }
  const area = !!(shape && shape.mesh);
  for (const path of (shape && shape.paths) || []) {
    const list = ((path && path.pts) || []).filter(ok);
    if (list.length < 2) continue;
    list.forEach(grow);
    if (area) loops.push(Float64Array.from(list.flatMap((p) => [p.x, p.y])));
    for (let i = 1; i < list.length; i++) segs.push(list[i - 1].x, list[i - 1].y, list[i].x, list[i].y);
    if (path.closed && list.length > 2) segs.push(list[list.length - 1].x, list[list.length - 1].y, list[0].x, list[0].y);
  }
  for (const t of (shape && shape.texts) || []) {
    t.box.forEach(grow);
    texts.push(Float64Array.from(t.box.flatMap((p) => [p.x, p.y])));
    t.box.forEach((p, i) => { const q = t.box[(i + 1) % t.box.length]; segs.push(p.x, p.y, q.x, q.y); });
  }
  // A surface's contour lines pick it too (they lie inside its border, so the box does not grow).
  if (area) {
    for (const c of shape.contours || []) {
      const list = ((c && c.pts) || []).filter(ok);
      for (let i = 1; i < list.length; i++) segs.push(list[i - 1].x, list[i - 1].y, list[i].x, list[i].y);
      if (c.closed && list.length > 2) segs.push(list[list.length - 1].x, list[list.length - 1].y, list[0].x, list[0].y);
    }
  }
  if (area && shape.mesh && Array.isArray(shape.mesh.pts)) for (const p of shape.mesh.pts) if (ok(p)) grow(p);
  return {
    box: x0 === Infinity ? null : { x0, y0, x1, y1 },
    pts: Float64Array.from(pts), segs: Float64Array.from(segs), loops, texts,
  };
}

const near = (b, x, y, tol) => b && x >= b.x0 - tol && x <= b.x1 + tol && y >= b.y0 - tol && y <= b.y1 + tol;

/** The nearest point or line piece of any object within tol of (x, y): { id, d }, or null. */
export function objectNear(items, x, y, tol) {
  let best = null;
  for (const it of items) {
    const P = it.pick;
    if (!P || !near(P.box, x, y, tol)) continue;
    for (let i = 0; i < P.pts.length; i += 2) {
      const d = Math.hypot(P.pts[i] - x, P.pts[i + 1] - y);
      // A point is a small target: it wins over a line just as near.
      const score = d - tol * 0.25;
      if (d <= tol && (!best || score < best.score)) best = { id: it.id, d, score };
    }
    // Inside a text's box counts as almost out of reach, so a line she points at nearby is taken before it.
    if (P.texts.some((t) => insideLoops([t], x, y))) { if (!best || tol * 0.9 < best.score) best = { id: it.id, d: tol * 0.9, score: tol * 0.9 }; }
    const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
    for (let i = 0; i < P.segs.length; i += 4) {
      a.x = P.segs[i]; a.y = P.segs[i + 1]; b.x = P.segs[i + 2]; b.y = P.segs[i + 3];
      const d = distToSegment(x, y, a, b);
      if (d <= tol && (!best || d < best.score)) best = { id: it.id, d, score: d };
    }
  }
  return best ? { id: best.id, d: best.d } : null;
}

/** The surface whose border holds (x, y); when several do, the one drawn last (on top). */
export function areaUnder(items, x, y) {
  for (let k = items.length - 1; k >= 0; k--) {
    const P = items[k].pick;
    if (P && P.loops.length && near(P.box, x, y, 0) && insideLoops(P.loops, x, y)) return items[k].id;
  }
  return null;
}

/** The objects a selection region takes (see the head of this file). */
export function windowObjects(items, region, crossing) {
  return items.filter((it) => it.pick && taken(region, crossing, it.pick)).map((it) => it.id);
}
