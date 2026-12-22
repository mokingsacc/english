// Picking objects in the plan view (docs/design.md Phase 2): what is under the cursor and what a selection window takes,
// on each object's true geometry from its kind's shape (never pixels), whatever its kind. Points are picked near their
// place and lines near their line; a surface (any shape with a mesh) near its border or a contour line, and by a click
// anywhere inside its border, as a hatch is picked by its area (ui/viewport.js: a press inside that moves drags out a
// window instead, so a ground surface under the whole site never stops a window). Pure maths in world feet;
// tests/page/objects-view.test.mjs checks it.
//
//   pickData(shape) -> { box, pts, segs, loops }    made once per shape (app/shapes.js memo)
//   objectNear(items, x, y, tol) -> { id, d } | null   the nearest point or line within tol ft (a point wins a near tie)
//   areaUnder(items, x, y) -> id | null               the last drawn surface whose border holds the point
//   windowObjects(items, box, crossing) -> [id]       a window takes what lies wholly inside it; a crossing window
//                                                      takes what it touches or lies inside
// items: [{ id, pick }] where pick is pickData of that object's shape.
import { distToSegment } from './hit.js';

const fin = Number.isFinite;

/** What picking needs from a shape: its box, its points, its line pieces and, for a surface, its border loops. */
export function pickData(shape) {
  const pts = [], segs = [], loops = [];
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
    pts: Float64Array.from(pts), segs: Float64Array.from(segs), loops,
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
    const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
    for (let i = 0; i < P.segs.length; i += 4) {
      a.x = P.segs[i]; a.y = P.segs[i + 1]; b.x = P.segs[i + 2]; b.y = P.segs[i + 3];
      const d = distToSegment(x, y, a, b);
      if (d <= tol && (!best || d < best.score)) best = { id: it.id, d, score: d };
    }
  }
  return best ? { id: best.id, d: best.d } : null;
}

/** Whether (x, y) lies inside a set of loops (each x0, y0, x1, y1, ...), counting holes out (even and odd). */
export function insideLoops(loops, x, y) {
  let inside = false;
  for (const L of loops) {
    const n = L.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = L[2 * i], yi = L[2 * i + 1], xj = L[2 * j], yj = L[2 * j + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** The surface whose border holds (x, y); when several do, the one drawn last (on top). */
export function areaUnder(items, x, y) {
  for (let k = items.length - 1; k >= 0; k--) {
    const P = items[k].pick;
    if (P && P.loops.length && near(P.box, x, y, 0) && insideLoops(P.loops, x, y)) return items[k].id;
  }
  return null;
}

const inBox = (x, y, b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;

function segCrosses(ax, ay, bx, by, b) {
  if (inBox(ax, ay, b) || inBox(bx, by, b)) return true;
  if (Math.max(ax, bx) < b.x0 || Math.min(ax, bx) > b.x1 || Math.max(ay, by) < b.y0 || Math.min(ay, by) > b.y1) return false;
  const c = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
  const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  for (let i = 0; i < 4; i++) {
    const [cx, cy] = c[i], [dx, dy] = c[(i + 1) % 4];
    if (o(ax, ay, bx, by, cx, cy) !== o(ax, ay, bx, by, dx, dy) && o(cx, cy, dx, dy, ax, ay) !== o(cx, cy, dx, dy, bx, by)) return true;
  }
  return false;
}

/** The objects a selection window takes (see the head of this file). box: { x0, y0, x1, y1 } in world feet. */
export function windowObjects(items, box, crossing) {
  const out = [];
  for (const it of items) {
    const P = it.pick;
    if (!P || !P.box) continue;
    const b = P.box;
    if (b.x0 >= box.x0 && b.x1 <= box.x1 && b.y0 >= box.y0 && b.y1 <= box.y1) { out.push(it.id); continue; }
    if (!crossing || b.x1 < box.x0 || b.x0 > box.x1 || b.y1 < box.y0 || b.y0 > box.y1) continue;
    let hit = false;
    for (let i = 0; i < P.pts.length && !hit; i += 2) hit = inBox(P.pts[i], P.pts[i + 1], box);
    for (let i = 0; i < P.segs.length && !hit; i += 4) hit = segCrosses(P.segs[i], P.segs[i + 1], P.segs[i + 2], P.segs[i + 3], box);
    for (const L of P.loops) {
      if (hit) break;
      const n = L.length / 2;
      for (let i = 0; i < n && !hit; i++) { const j = (i + 1) % n; hit = segCrosses(L[2 * i], L[2 * i + 1], L[2 * j], L[2 * j + 1], box); }
      // A window wholly inside a surface touches it too.
      if (!hit) hit = insideLoops(P.loops, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2);
    }
    if (hit) out.push(it.id);
  }
  return out;
}
