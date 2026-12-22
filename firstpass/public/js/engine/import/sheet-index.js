// Finds what lies in a part of an attached drawing (sheet.js) without looking at all of it: a packed tree of the boxes round
// its paths, sixteen to a branch, built once. A title block miles away costs nothing, as it would in a grid. Pure.
//   const ix = createSheetIndex(sheet);
//   ix.within(x0, y0, x1, y1, tiny?) -> Uint32Array of the paths whose box meets this one, in the file's order; those smaller than
//     tiny both ways are left out       ix.box(i) -> [x0, y0, x1, y1]
//   ix.item(i) -> { box, snaps, segs }: a path's own ends, middles and pieces, as findSnap (app/snaps.js) takes them
//   ix.nearest(x, y, R, shown?) -> { i, d } | null: the path (whose layer shows) that passes nearest, within R
import { vertsAt, pathCount, CLOSED, NODE } from './sheet.js';
import { bulgeArc, segmentsOf, arcAt } from '../curves.js';
import { nearestOn } from '../edit.js';

const BRANCH = 16, KEEP = 400;

export function createSheetIndex(sheet) {
  const n = pathCount(sheet), box = new Float64Array(n * 4), { v, p } = sheet;
  for (let i = 0; i < n; i++) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const see = (x, y, by = 0) => { if (x - by < x0) x0 = x - by; if (x + by > x1) x1 = x + by; if (y - by < y0) y0 = y - by; if (y + by > y1) y1 = y + by; };
    const from = p[i * 5], to = from + p[i * 5 + 1], closed = (p[i * 5 + 3] & CLOSED) > 0;
    for (let k = from; k < to; k++) {
      const x = v[k * 4], y = v[k * 4 + 1], b = v[k * 4 + 3];
      see(x, y);
      if (!b || (k + 1 === to && !closed)) continue;
      // An arc reaches past its ends, by no more than its rise (or, over a half circle, its width).
      const q = k + 1 < to ? k + 1 : from, X = v[q * 4], Y = v[q * 4 + 1], a = Math.abs(b) > 1 ? bulgeArc({ x, y }, { x: X, y: Y }, b) : null, h = a ? 2 * a.r : Math.abs(b) * Math.hypot(X - x, Y - y) / 2;
      see(x, y, h); see(X, Y, h);
    }
    box.set([x0, y0, x1, y1], i * 4);
  }
  // Sorted into upright slices, each from south to north; then boxes round every sixteen, and round those.
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.sort((a, b) => box[a * 4] + box[a * 4 + 2] - box[b * 4] - box[b * 4 + 2]);
  const slices = Math.max(1, Math.ceil(Math.sqrt(n / BRANCH))), per = Math.ceil(Math.ceil(n / slices) / BRANCH) * BRANCH || BRANCH;
  for (let s = 0; s < n; s += per) order.subarray(s, s + per).sort((a, b) => box[a * 4 + 1] + box[a * 4 + 3] - box[b * 4 + 1] - box[b * 4 + 3]);
  const levels = [];
  for (let from = (i) => order[i] * 4, src = box, count = n; count > 1 || !levels.length;) {
    const m = Math.ceil(count / BRANCH), up = new Float64Array(m * 4);
    for (let j = 0; j < m; j++) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = j * BRANCH, end = Math.min(count, i + BRANCH); i < end; i++) { const o = from(i); if (src[o] < x0) x0 = src[o]; if (src[o + 1] < y0) y0 = src[o + 1]; if (src[o + 2] > x1) x1 = src[o + 2]; if (src[o + 3] > y1) y1 = src[o + 3]; }
      up.set([x0, y0, x1, y1], j * 4);
    }
    levels.push(up);
    if (!count) break;
    src = up; from = (i) => i * 4; count = m;
  }

  function within(x0, y0, x1, y1, tiny = 0) {
    const out = [];
    const meets = (a, o) => a[o] <= x1 && a[o + 2] >= x0 && a[o + 1] <= y1 && a[o + 3] >= y0;
    const walk = (lv, j) => {
      if (!meets(levels[lv], j * 4)) return;
      const count = lv ? levels[lv - 1].length / 4 : n;
      for (let i = j * BRANCH, end = Math.min(count, i + BRANCH); i < end; i++) {
        if (lv) { walk(lv - 1, i); continue; }
        const o = order[i] * 4;
        if (meets(box, o) && (!tiny || box[o + 2] - box[o] >= tiny || box[o + 3] - box[o + 1] >= tiny || p[order[i] * 5 + 3] & NODE)) out.push(order[i]);
      }
    };
    if (n) for (let j = 0; j < levels[levels.length - 1].length / 4; j++) walk(levels.length - 1, j);
    return Uint32Array.from(out).sort();
  }

  const kept = new Map();
  function item(i) {
    if (kept.has(i)) return kept.get(i);
    const flags = p[i * 5 + 3], closed = (flags & CLOSED) > 0, pts = vertsAt(sheet, i), snaps = [];
    const segs = flags & NODE ? [] : segmentsOf(pts, closed);
    if (flags & NODE) snaps.push({ ...pts[0], kind: 'node' });
    else {
      for (const q of pts) snaps.push({ x: q.x, y: q.y, z: q.z, kind: 'end' });
      for (const s of segs) {
        if (s.type === 'arc') snaps.push({ ...arcAt(s, 0.5), z: null, kind: 'mid' }, { x: s.c.x, y: s.c.y, z: null, kind: 'center' }); else snaps.push({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2, z: s.a.z != null && s.b.z != null ? (s.a.z + s.b.z) / 2 : null, kind: 'mid' });
      }
    }
    const it = { box: { minX: box[i * 4], minY: box[i * 4 + 1], maxX: box[i * 4 + 2], maxY: box[i * 4 + 3] }, snaps, segs };
    kept.set(i, it);
    if (kept.size > KEEP) kept.delete(kept.keys().next().value);
    return it;
  }

  return {
    n, within, item,
    box: (i) => Array.from(box.subarray(i * 4, i * 4 + 4)),
    nearest(x, y, R, shown = () => true) {
      let best = null;
      for (const i of within(x - R, y - R, x + R, y + R)) {
        if (!shown(p[i * 5 + 2])) continue;
        const it = item(i);
        let d = Infinity;
        for (const s of it.segs) d = Math.min(d, nearestOn(s, { x, y }).d);
        if (!it.segs.length && it.snaps.length) d = Math.hypot(it.snaps[0].x - x, it.snaps[0].y - y);
        if (d <= R && (!best || d < best.d)) best = { i, d };
      }
      return best;
    },
  };
}
