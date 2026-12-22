// A road's center line as it is set out: straight tangents with circular curves between them, from a line of many short pieces
// (a map's road, or one traced off a photo). Pure.
//   fitCenterline(pts, { tol }) -> { points: [{ x, y, radius? }], worst }   points of intersection for an alignment, and how far
//     (ft) the line they make passes from the points given, at most. tol: how far it may, 3 ft unless said
// First the line is thinned to the corners that matter. Then, from its start, the longest run of corners that turn one way and
// that a single curve between the tangents before and after it follows closely enough becomes that curve; a corner on its own
// gets the longest curve that stays by it. A corner too sharp for a road's curve is left as it is.
import { layoutOf, nearestOn } from './alignment.js';

const SHARP = 30;       // ft: a curve tighter than this is a street corner, not a road's curve
const FLATTEST = 20000; // ft: flatter than this is straight
const TURN_MAX = 150 * Math.PI / 180;
const r2 = (v) => Math.round(v * 100) / 100;
const cross = (ax, ay, bx, by) => ax * by - ay * bx;

/** The points of an open line that matter: none of the others is farther than tol from the line through them. Their places in pts. */
export function thinned(pts, tol) {
  const n = pts.length, keep = new Uint8Array(n), stack = [[0, n - 1]];
  keep[0] = keep[n - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(), p = pts[a], q = pts[b], dx = q.x - p.x, dy = q.y - p.y, L = dx * dx + dy * dy;
    let worst = tol, w = -1;
    for (let i = a + 1; i < b; i++) { const c = pts[i], t = L ? Math.max(0, Math.min(1, ((c.x - p.x) * dx + (c.y - p.y) * dy) / L)) : 0, d = Math.hypot(c.x - p.x - dx * t, c.y - p.y - dy * t); if (d > worst) { worst = d; w = i; } }
    if (w > 0) { keep[w] = 1; stack.push([a, w], [w, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

const dirOf = (a, b) => { const d = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / d, y: (b.y - a.y) / d, d }; };

/** How far, at most, a curve of radius R between two tangents passes from these points. */
function offBy(near, { pi, u, v, half, side }, R) {
  const T = R * Math.tan(half), ax = pi.x - u.x * T, ay = pi.y - u.y * T, bx = pi.x + v.x * T, by = pi.y + v.y * T, cx = ax - u.y * R * side, cy = ay + u.x * R * side;
  let worst = 0;
  for (const p of near) {
    const s = (p.x - ax) * u.x + (p.y - ay) * u.y, e = (p.x - bx) * v.x + (p.y - by) * v.y;
    const d = s <= 0 ? Math.abs(cross(u.x, u.y, p.x - ax, p.y - ay)) : e >= 0 ? Math.abs(cross(v.x, v.y, p.x - bx, p.y - by)) : Math.abs(Math.hypot(p.x - cx, p.y - cy) - R);
    if (d > worst) worst = d;
  }
  return worst;
}

/** The one curve that stands best for the corners i to j of Q, or null when none does within tol. */
function curveFor(Q, near, i, j, tol) {
  const A = Q[i - 1], B = Q[i], C = Q[j], D = Q[j + 1], u = dirOf(A, B), v = dirOf(C, D), k = cross(u.x, u.y, v.x, v.y), turn = Math.atan2(k, u.x * v.x + u.y * v.y);
  if (Math.abs(turn) < 1e-4 || Math.abs(turn) > TURN_MAX) return null;
  const t = i === j ? u.d : cross(C.x - A.x, C.y - A.y, v.x, v.y) / k, pi = { x: A.x + u.x * t, y: A.y + u.y * t };
  // Each tangent is shared with the curve on its other side, which may use the half of it that is nearer.
  const before = t - (i === 1 ? 0 : u.d / 2), after = (D.x - pi.x) * v.x + (D.y - pi.y) * v.y - (j === Q.length - 2 ? 0 : v.d / 2), half = Math.abs(turn) / 2;
  const most = Math.min(FLATTEST, (Math.min(before, after) * 0.999) / Math.tan(half));
  if (!(most > SHARP)) return null;
  const g = { pi, u, v, half, side: Math.sign(turn) }, f = (x) => offBy(near, g, Math.exp(x));
  let lo = Math.log(SHARP), hi = Math.log(most);
  for (let n = 0; n < 40; n++) { const a = lo + (hi - lo) * 0.382, b = lo + (hi - lo) * 0.618; if (f(a) < f(b)) hi = b; else lo = a; }
  let R = Math.exp((lo + hi) / 2);
  if (offBy(near, g, most) <= Math.min(tol, offBy(near, g, R) * 1.05)) R = most;
  const off = offBy(near, g, R);
  return off <= tol ? { pi, R, off } : null;
}

export function fitCenterline(given, { tol = 3 } = {}) {
  const pts = given.filter((p, i) => !i || Math.hypot(p.x - given[i - 1].x, p.y - given[i - 1].y) > 0.01), plain = (list) => ({ points: list.map((p) => ({ x: r2(p.x), y: r2(p.y) })), worst: 0 });
  if (pts.length < 3) return plain(pts);
  const at = thinned(pts, tol / 2), Q = at.map((i) => pts[i]), out = [Q[0]];
  const turnAt = (i) => { const u = dirOf(Q[i - 1], Q[i]), v = dirOf(Q[i], Q[i + 1]); return cross(u.x, u.y, v.x, v.y); };
  for (let i = 1; i < Q.length - 1;) {
    let j = i, got = null;
    while (j + 1 < Q.length - 1 && Math.sign(turnAt(j + 1)) === Math.sign(turnAt(i))) j++;
    for (; j >= i; j--) { got = curveFor(Q, pts.slice(at[i - 1], at[j + 1] + 1), i, j, tol); if (got) break; }
    if (got) { out.push({ ...got.pi, radius: got.R }); i = j + 1; } else { out.push(Q[i]); i++; }
  }
  out.push(Q[Q.length - 1]);
  const points = out.map((p) => ({ x: r2(p.x), y: r2(p.y), ...(p.radius ? { radius: Math.floor(p.radius * 10) / 10 } : {}) })), L = layoutOf({ points, start: 0 });
  if (!L.ok) return plain(Q);
  return { points, worst: r2(Math.max(...pts.map((p) => nearestOn(L, p).away))) };
}
