// Breaklines for a surface (engine/tin.js): the triangles turned so that their edges run along given lines, as a curb, a
// crown or the foot of a slope needs, and the triangles outside a boundary taken away.
//
//   withBreaklines(mesh, runs) -> { pts, tris, unused, missing }
//     runs     [[i, j, k, ...]], each a line through the mesh's own points, by index. A run may close on itself.
//     missing  the pairs that could not be kept, because they cross a line put in before them.
//   insideOf(mesh, loops) -> { pts, tris, unused }     only the triangles inside the loops ([{ x, y }] each); a loop
//     inside another is a hole (even and odd).
//
// The method is Sloan's (1993, "A fast algorithm for generating constrained Delaunay triangulations"): every edge a line
// crosses is flipped until none does; then the edges flipped on the way are turned back to the better of their two
// ways, but never a breakline. The plan coordinates are the mesh's, which triangulate() has put on a grid of 0.001 ft;
// counted in grid steps from the first point they are whole numbers, so every left or right is exact.

const GRID = 1000;                      // steps to a foot (tin.js)
const NEXT = [1, 2, 0], PREV = [2, 0, 1];
const next = (h) => h - (h % 3) + NEXT[h % 3];
const prev = (h) => h - (h % 3) + PREV[h % 3];

/** Each half edge's twin in the triangle beside it, or -1 on the outer edge. Half edge h runs from tris[h] to tris[next(h)]. */
function twinsOf(tris, n) {
  const at = new Map(), out = new Int32Array(tris.length).fill(-1);
  for (let h = 0; h < tris.length; h++) at.set(tris[h] * n + tris[next(h)], h);
  for (let h = 0; h < tris.length; h++) { const k = at.get(tris[next(h)] * n + tris[h]); if (k !== undefined) out[h] = k; }
  return out;
}

export function withBreaklines(mesh, runs) {
  const pts = mesh.pts, n = pts.length, tris = Int32Array.from(mesh.tris), missing = [];
  if (!tris.length) return { pts, tris: [], unused: mesh.unused, missing: runs.flatMap((r) => r.slice(1).map((b, i) => [r[i], b])) };
  const o = pts[tris[0]], X = new Float64Array(n), Y = new Float64Array(n);
  for (let i = 0; i < n; i++) if (pts[i].x !== null) { X[i] = Math.round((pts[i].x - o.x) * GRID); Y[i] = Math.round((pts[i].y - o.y) * GRID); }
  const left = (a, b, c) => (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]);
  const twin = twinsOf(tris, n), from = new Int32Array(n).fill(-1);
  for (let h = 0; h < tris.length; h++) from[tris[h]] = h;
  const held = new Set(), key = (a, b) => (a < b ? a * n + b : b * n + a);

  /** The half edges that leave a point, all the way round it. */
  const around = (a) => {
    const out = [];
    if (from[a] < 0) return out;
    let h = from[a];
    do { out.push(h); h = twin[prev(h)]; } while (h >= 0 && h !== from[a]);
    if (h < 0) for (h = twin[from[a]]; h >= 0; h = twin[h]) { h = next(h); out.push(h); }
    return out;
  };
  const edge = (a, b) => { for (const h of around(a)) { if (tris[next(h)] === b) return h; if (tris[prev(h)] === b) return prev(h); } return -1; };

  /** Turns the edge h between its two triangles to join their far corners; the half edge it becomes. */
  const flip = (h) => {
    const k = twin[h], h1 = next(h), h2 = prev(h), k1 = next(k), k2 = prev(k);
    const u = tris[h], v = tris[h1], w1 = tris[h2], w2 = tris[k2];
    const a = twin[h2], b = twin[k1], c = twin[k2], d = twin[h1], s = h - (h % 3), t = k - (k % 3);
    tris[s] = w1; tris[s + 1] = u; tris[s + 2] = w2;
    tris[t] = w2; tris[t + 1] = v; tris[t + 2] = w1;
    const join = (x, y) => { twin[x] = y; if (y >= 0) twin[y] = x; };
    join(s, a); join(s + 1, b); join(t, c); join(t + 1, d); join(s + 2, t + 2);
    from[w1] = s; from[u] = s + 1; from[w2] = t; from[v] = t + 1;
    return s + 2;
  };
  /** Whether the two triangles beside h make a shape whose other diagonal lies inside it. */
  const convex = (h) => {
    const k = twin[h], u = tris[h], v = tris[next(h)], w1 = tris[prev(h)], w2 = tris[prev(k)];
    return left(w1, w2, v) * left(w1, w2, u) < 0 && left(u, v, w1) !== 0 && left(u, v, w2) !== 0;
  };

  /** Makes a to b an edge. Points that lie on the way split it. False when it crosses a line already held. */
  function put(a, b) {
    if (a === b) return true;
    if (from[a] < 0 || from[b] < 0) return false;
    if (edge(a, b) >= 0) { held.add(key(a, b)); return true; }
    // The edges it crosses, walked from a.
    let h = -1;
    for (const e of around(a)) {
      const p = tris[next(e)], q = tris[prev(e)], sp = left(a, b, p), sq = left(a, b, q);
      const ahead = (c) => (X[c] - X[a]) * (X[b] - X[a]) + (Y[c] - Y[a]) * (Y[b] - Y[a]) > 0;
      if (sp === 0 && ahead(p)) return put(a, p) && put(p, b);
      if (sq === 0 && ahead(q)) return put(a, q) && put(q, b);
      if (sp < 0 && sq > 0) { h = next(e); break; }
    }
    if (h < 0) return false;
    const crossed = [];
    // Never more than every edge there is, whatever the points.
    for (let guard = tris.length; ; guard--) {
      if (guard < 0 || held.has(key(tris[h], tris[next(h)]))) return false;
      crossed.push([tris[h], tris[next(h)]]);
      const k = twin[h];
      if (k < 0) return false;
      const c = tris[prev(k)];
      if (c === b) break;
      const s = left(a, b, c);
      if (s === 0) return put(a, c) && put(c, b);
      h = s > 0 ? next(k) : prev(k);
    }
    const made = [];
    for (let guard = 50 * crossed.length + 100; crossed.length && guard > 0; guard--) {
      const [u, v] = crossed.shift(), e = edge(u, v);
      if (e < 0) continue;
      if (!convex(e)) { crossed.push([u, v]); continue; }
      const d = flip(e), p = tris[d], q = tris[next(d)];
      if (p !== a && p !== b && q !== a && q !== b && left(a, b, p) * left(a, b, q) < 0) crossed.push([p, q]); else made.push([p, q]);
    }
    if (edge(a, b) < 0) return false;
    held.add(key(a, b));
    better(made);
    return true;
  }
  /** Turns edges back to the way with the larger smallest angle, never a held one. */
  function better(list) {
    for (let guard = 20 * list.length + 50; list.length && guard > 0; guard--) {
      const [u, v] = list.pop(), h = edge(u, v);
      if (h < 0 || twin[h] < 0 || held.has(key(u, v))) continue;
      const a = tris[h], b = tris[next(h)], c = tris[prev(h)], d = tris[prev(twin[h])];
      if (!inCircle(a, b, c, d) || !convex(h)) continue;
      flip(h);
      list.push([a, c], [c, b], [a, d], [d, b]);
    }
  }
  const inCircle = (a, b, c, d) => {
    const ax = (X[a] - X[d]) / GRID, ay = (Y[a] - Y[d]) / GRID, bx = (X[b] - X[d]) / GRID, by = (Y[b] - Y[d]) / GRID, cx = (X[c] - X[d]) / GRID, cy = (Y[c] - Y[d]) / GRID;
    const al = ax * ax + ay * ay, bl = bx * bx + by * by, cl = cx * cx + cy * cy;
    const t1 = al * (bx * cy - cx * by), t2 = bl * (cx * ay - ax * cy), t3 = cl * (ax * by - bx * ay);
    return t1 + t2 + t3 > 1e-9 * (Math.abs(t1) + Math.abs(t2) + Math.abs(t3)) + 1e-9;
  };

  for (const r of runs) for (let i = 1; i < r.length; i++) if (!put(r[i - 1], r[i])) missing.push([r[i - 1], r[i]]);
  return { pts, tris: Array.from(tris), unused: mesh.unused, missing };
}

/** Only the triangles whose middle is inside the loops, even and odd. */
export function insideOf(mesh, loops) {
  const { pts, tris } = mesh, out = [];
  const boxes = loops.map((l) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of l) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; } return { x0, y0, x1, y1 }; });
  for (let t = 0; t < tris.length; t += 3) {
    const a = pts[tris[t]], b = pts[tris[t + 1]], c = pts[tris[t + 2]], x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3;
    let odd = false;
    loops.forEach((l, i) => { const q = boxes[i]; if (x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1 && isInside(l, x, y)) odd = !odd; });
    if (odd) out.push(tris[t], tris[t + 1], tris[t + 2]);
  }
  return { pts, tris: out, unused: mesh.unused };
}

/** Whether a place is inside a closed loop of points. */
export function isInside(loop, x, y) {
  let odd = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}
