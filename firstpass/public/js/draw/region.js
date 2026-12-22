// What a selection window or a lasso takes. Both are a region: a window is a box, a lasso the loop the cursor drew.
//   boxRegion({ x0, y0, x1, y1 })   lassoRegion([{ x, y }])   -> { box, holds(x, y), cuts(ax, ay, bx, by) }
//     holds: the point is inside; cuts: the straight piece lies in it or crosses its edge
//   taken(region, crossing, pick) -> whether a window (everything inside) or a crossing window (anything it touches)
//     takes what pick describes: { box, pts: [x, y, ...], segs: [ax, ay, bx, by, ...], loops: [[x, y, ...]] }
// Pure maths in world feet; tests/page/hit.test.mjs.

const orient = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
const meet = (ax, ay, bx, by, cx, cy, dx, dy) => orient(ax, ay, bx, by, cx, cy) !== orient(ax, ay, bx, by, dx, dy) && orient(cx, cy, dx, dy, ax, ay) !== orient(cx, cy, dx, dy, bx, by);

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

function regionOf(loop, holds, box) {
  const n = loop.length / 2;
  return {
    box, holds,
    cuts(ax, ay, bx, by) {
      if (holds(ax, ay) || holds(bx, by)) return true;
      if (Math.max(ax, bx) < box.x0 || Math.min(ax, bx) > box.x1 || Math.max(ay, by) < box.y0 || Math.min(ay, by) > box.y1) return false;
      for (let i = 0, j = n - 1; i < n; j = i++) if (meet(ax, ay, bx, by, loop[2 * j], loop[2 * j + 1], loop[2 * i], loop[2 * i + 1])) return true;
      return false;
    },
    /** A piece wholly inside: both ends in, and it never leaves on the way (a lasso may bend in between them). */
    keeps(ax, ay, bx, by) {
      if (!holds(ax, ay) || !holds(bx, by)) return false;
      if (n === 4) return true;
      for (let i = 0, j = n - 1; i < n; j = i++) if (meet(ax, ay, bx, by, loop[2 * j], loop[2 * j + 1], loop[2 * i], loop[2 * i + 1])) return false;
      return true;
    },
  };
}

export function boxRegion(b) {
  return regionOf([b.x0, b.y0, b.x1, b.y0, b.x1, b.y1, b.x0, b.y1], (x, y) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1, b);
}

export function lassoRegion(pts) {
  const loop = pts.flatMap((p) => [p.x, p.y]);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return regionOf(loop, (x, y) => insideLoops([loop], x, y), { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
}

export function taken(R, crossing, pick) {
  const b = pick.box, B = R.box;
  if (!b || b.x1 < B.x0 || b.x0 > B.x1 || b.y1 < B.y0 || b.y0 > B.y1) return false;
  const { pts = [], segs = [], loops = [] } = pick;
  const ring = (L, f) => { const n = L.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) if (f(L[2 * j], L[2 * j + 1], L[2 * i], L[2 * i + 1])) return true; return false; };
  if (crossing) {
    for (let i = 0; i < pts.length; i += 2) if (R.holds(pts[i], pts[i + 1])) return true;
    for (let i = 0; i < segs.length; i += 4) if (R.cuts(segs[i], segs[i + 1], segs[i + 2], segs[i + 3])) return true;
    for (const L of loops) if (ring(L, R.cuts)) return true;
    // A window wholly inside a surface touches it too.
    return loops.length > 0 && insideLoops(loops, (B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2);
  }
  if (b.x0 < B.x0 || b.x1 > B.x1 || b.y0 < B.y0 || b.y1 > B.y1) return false;
  for (let i = 0; i < pts.length; i += 2) if (!R.holds(pts[i], pts[i + 1])) return false;
  for (let i = 0; i < segs.length; i += 4) if (!R.keeps(segs[i], segs[i + 1], segs[i + 2], segs[i + 3])) return false;
  for (const L of loops) if (ring(L, (...s) => !R.keeps(...s))) return false;
  return true;
}
