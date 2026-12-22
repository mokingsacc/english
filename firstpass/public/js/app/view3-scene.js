// The 3D view's scene for the page (docs/design.md Phase 2, "5. Page, 3D view"): what the drawing holds, handed to
// draw3d/scene3.js buildScene3 in the form it takes. Every object from the shape cache (app/shapes.js), with its kind's
// shape, the selection and its grips; the roundabout on screen as lines draped on the highest surface under them
// (engine/tin.js sampler), each line keyed 'round' or 'leg:<id>' (app/model-index.js) so a click on it selects as in the
// plan view; the line a command is drawing. Pure (no DOM): tests/page/view3-scene.test.mjs.
// Off every surface, the roundabout (and a point or line with no level) lies at the level of the nearest point on a
// surface's outer edge, so a leg runs on flat from where the ground ends; with no surface at all, at the lowest level in
// the drawing, or 0 when nothing has a level. (Level 0 off the ground, as first designed, drew curbs 1,480 ft tall at a
// real site and framed an empty column: the review of 2 Dec 2026.)
//
// Built again only when the drawing, the selection, the layers or the roundabout change. While she drags a grip
// (the store's objectDraft) the drawing is built once without the moving piece and only that piece is built each frame,
// as scene.extra (draw3d/gl.js draws both): for a surface the triangles round the moved point, their contour lines and
// the edge lines through it (the rest of the surface stays on the graphics card); for any other kind the whole object.
// What a running command draws at the cursor (its prompt's sketch and ghost, app/frame.js) is a scene.extra too.
//
// What sits on a layer that is off is left out; lines, arcs, circles, points and texts take their layer's color
// (draw/layer-view.js), as in the plan view.
//
//   const feeder = createScene3Feeder(shapes);
//   feeder.build({ project, selection, draft, result, display, layers, sketch, ghost }) -> scene (scene.extra as above)
//   feeder.stats  { builds, extras, lastBuildMs, lastExtraMs }
import { buildScene3 } from '../draw3d/scene3.js';
import { sampler, boundary } from '../engine/tin.js';
import { objectsOf, pathInfo, shapeOf, gripsOf } from '../engine/objects.js';
import { layerOf } from '../engine/layers.js';
import { layerView } from '../draw/layer-view.js';
import { LAYERS } from '../draw/colors.js';
import { indexOf } from './model-index.js';
import { selectedObjectIds } from './selection.js';
import { draftObject } from './object-drag.js';
import { starOf } from '../draw/object-paint.js';

const fin = Number.isFinite;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** A surface's outer edge as draw/colors.js LAYERS names it; every other path takes its object's own color. */
export const TAG3 = { boundary: 'surfBorder' };

/** The roundabout's parts draped on the ground in 3D (the land take, sight triangles and paths are plan things). */
export const DRAPE_PARTS = new Set(['curb', 'splitter', 'crossing', 'island', 'apron', 'edge', 'centerline', 'inscribed', 'entrance', 'exit']);

const ARC_FT = 2.5;   // ft along an arc between two of its points in 3D

/** A primitive of the engine ({ type: 'line' | 'arc', a, b, c?, r?, ccw? }) as points in plan, its start included. */
export function primPoints(p) {
  if (!p || !p.a || !p.b) return [];
  if (p.type !== 'arc' || !p.c || !(p.r > 0)) return [{ x: p.a.x, y: p.a.y }, { x: p.b.x, y: p.b.y }];
  const a0 = Math.atan2(p.a.y - p.c.y, p.a.x - p.c.x);
  let a1 = Math.atan2(p.b.y - p.c.y, p.b.x - p.c.x);
  const whole = Math.abs(p.a.x - p.b.x) < 1e-9 && Math.abs(p.a.y - p.b.y) < 1e-9;
  let sweep;
  if (whole) sweep = p.ccw ? 2 * Math.PI : -2 * Math.PI;
  else if (p.ccw) { while (a1 <= a0) a1 += 2 * Math.PI; sweep = a1 - a0; } else { while (a1 >= a0) a1 -= 2 * Math.PI; sweep = a1 - a0; }
  const n = Math.max(2, Math.min(360, Math.ceil((Math.abs(sweep) * p.r) / ARC_FT)));
  const out = [];
  for (let i = 0; i <= n; i++) {
    if (i === n && !whole) { out.push({ x: p.b.x, y: p.b.y }); break; }
    const t = a0 + (sweep * i) / n;
    out.push({ x: p.c.x + p.r * Math.cos(t), y: p.c.y + p.r * Math.sin(t) });
  }
  return out;
}

/**
 * The roundabout of an evaluate result as lines to drape: [{ pts, tag, id, selected, color }], one per run of joined
 * pieces of one layer and one owner ('round' or 'leg:<id>'), only the parts whose layer is on (layers: layerView).
 */
export function roundDrapes(result, layers = layerView(null), selection = []) {
  const ix = indexOf(result);
  if (!ix) return [];
  const sel = new Set(selection || []);
  const out = [];
  let cur = null;
  for (const it of ix.items) {
    if (!DRAPE_PARTS.has(it.layer) || !layers.partOn(it.layer)) { cur = null; continue; }
    const pts = primPoints(it.prim);
    if (pts.length < 2) continue;
    const last = cur && cur.pts[cur.pts.length - 1];
    if (cur && cur.id === it.key && cur.tag === it.layer && Math.abs(last.x - pts[0].x) < 1e-6 && Math.abs(last.y - pts[0].y) < 1e-6) {
      for (let i = 1; i < pts.length; i++) cur.pts.push(pts[i]);
    } else {
      cur = { pts, tag: it.layer, id: it.key, selected: sel.has(it.key), color: layers.part(it.layer, LAYERS[it.layer]).color };
      out.push(cur);
    }
  }
  return out;
}

/**
 * The ground of a list of shape entries: (x, y) => the highest surface there, and off every surface the level of the
 * nearest point on a surface's outer edge (edgeSampler); itself null when no entry has a surface. Each surface's sampler
 * and edge are made once per shape (shapes.memo), the first time they are asked.
 */
export function groundOf(entries, shapes) {
  const meshes = (entries || []).filter((e) => e && e.shape && e.shape.mesh && e.shape.mesh.tris && e.shape.mesh.tris.length);
  if (!meshes.length) return null;
  let fns = null, edge = null;
  return (x, y) => {
    fns ||= meshes.map((e) => shapes.memo(e, 'sampler', (q) => sampler(q.shape.mesh)));
    let best = null;
    for (const f of fns) { const z = f(x, y); if (fin(z) && (best === null || z > best)) best = z; }
    if (best !== null) return best;
    if (!edge) {
      const parts = meshes.map((e) => shapes.memo(e, 'edges3', (q) => meshEdges(q.shape.mesh)));
      const all = new Float64Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) { all.set(p, o); o += p.length; }
      edge = edgeSampler(all);
    }
    return edge(x, y);
  };
}

/** A mesh's outer edges (engine/tin.js boundary) as segments, six numbers each: ax, ay, az, bx, by, bz. */
export function meshEdges(mesh) {
  const out = [];
  let loops = [];
  try { loops = boundary(mesh); } catch { loops = []; }
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = mesh.pts[loop[i]], b = mesh.pts[loop[(i + 1) % loop.length]];
      if (a && b && fin(a.x) && fin(a.y) && fin(a.z) && fin(b.x) && fin(b.y) && fin(b.z)) out.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  return Float64Array.from(out);
}

/**
 * (x, y) => the level of the nearest point (in plan) on any of the segments (six numbers each, as meshEdges gives them),
 * found along the segment between its two levels; null when there are none. The segments sit in a grid of buckets about
 * the square root of their count a side, searched ring by ring outward from the point, so a look-up reads a few.
 */
export function edgeSampler(segs) {
  const n = segs && segs.length ? Math.floor(segs.length / 6) : 0;
  if (!n) return () => null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < n * 6; k += 6) {
    x0 = Math.min(x0, segs[k], segs[k + 3]); x1 = Math.max(x1, segs[k], segs[k + 3]);
    y0 = Math.min(y0, segs[k + 1], segs[k + 4]); y1 = Math.max(y1, segs[k + 1], segs[k + 4]);
  }
  const side = Math.max(1, Math.min(64, Math.round(Math.sqrt(n))));
  const cw = Math.max(1e-6, (x1 - x0) / side), ch = Math.max(1e-6, (y1 - y0) / side), m = Math.min(cw, ch);
  const ci = (v) => Math.min(side - 1, Math.max(0, Math.floor((v - x0) / cw)));
  const cj = (v) => Math.min(side - 1, Math.max(0, Math.floor((v - y0) / ch)));
  const cells = Array.from({ length: side * side }, () => []);
  for (let s = 0; s < n; s++) {
    const k = s * 6;
    const i0 = ci(Math.min(segs[k], segs[k + 3])), i1 = ci(Math.max(segs[k], segs[k + 3]));
    const j0 = cj(Math.min(segs[k + 1], segs[k + 4])), j1 = cj(Math.max(segs[k + 1], segs[k + 4]));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cells[j * side + i].push(s);
  }
  return (x, y) => {
    if (!fin(x) || !fin(y)) return null;
    const qi = ci(x), qj = cj(y);
    const out = Math.hypot(Math.max(0, x0 - x, x - x1), Math.max(0, y0 - y, y - y1));
    let best = Infinity, z = null;
    const visit = (i, j) => {
      if (i < 0 || j < 0 || i >= side || j >= side) return;
      for (const s of cells[j * side + i]) {
        const k = s * 6, ax = segs[k], ay = segs[k + 1], dx = segs[k + 3] - ax, dy = segs[k + 4] - ay, l2 = dx * dx + dy * dy;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
        const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
        if (d < best) { best = d; z = segs[k + 2] + (segs[k + 5] - segs[k + 2]) * t; }
      }
    };
    for (let r = 0; r <= side; r++) {
      if (r === 0) visit(qi, qj);
      else {
        for (let i = qi - r; i <= qi + r; i++) { visit(i, qj - r); visit(i, qj + r); }
        for (let j = qj - r + 1; j <= qj + r - 1; j++) { visit(qi - r, j); visit(qi + r, j); }
      }
      // Every cell further out is at least this far away.
      if (best <= Math.max(out, r * m)) break;
    }
    return z;
  };
}

/** The level things with no level take where there is no ground at all: the lowest level in the drawing, else 0. */
export function baseLevel(entries) {
  let lo = Infinity;
  for (const e of entries || []) if (e && e.bounds && fin(e.bounds.minZ) && e.bounds.minZ < lo) lo = e.bounds.minZ;
  return fin(lo) ? lo : 0;
}

/** The kind's shape as the 3D scene takes it: a surface's edge by its own color, a point's label its number and
 * description (the elevation is added by the scene), and its contours left out when Contours is off. */
export function shape3(entry, contours = true) {
  const s = entry.shape;
  return {
    paths: (s.paths || []).map((p) => ({ ...p, tag: TAG3[p.tag] || p.tag })),
    points: (s.points || []).map((p) => ({ ...p, label: [p.number, p.description].filter(Boolean).join(' ') })),
    texts: s.texts || [],
    mesh: s.mesh || null,
    contours: contours ? s.contours || [] : [],
  };
}

const inTri = (x, y, a, b, c) => {
  const d1 = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
  const d2 = (c.x - b.x) * (y - b.y) - (c.y - b.y) * (x - b.x);
  const d3 = (a.x - c.x) * (y - c.y) - (a.y - c.y) * (x - c.x);
  return (d1 >= -1e-9 && d2 >= -1e-9 && d3 >= -1e-9) || (d1 <= 1e-9 && d2 <= 1e-9 && d3 <= 1e-9);
};

/**
 * A surface split for dragging point v: { rest, piece } where rest is the surface without the triangles round v (their
 * contour pieces and the edge lines through v left out) and piece(at) the triangles round v with v moved to at, their
 * contour lines at the surface's interval and the edge lines through it. Exported for tests.
 */
export function splitSurface(s3, v, interval) {
  const mesh = s3.mesh, P = mesh.pts, T = mesh.tris;
  const star = starOf(mesh, v);
  const inStar = new Uint8Array(Math.floor(T.length / 3));
  for (const t of star) inStar[t / 3] = 1;
  const tris = new Int32Array(T.length - star.length * 3);
  for (let t = 0, o = 0; t + 2 < T.length; t += 3) if (!inStar[t / 3]) { tris[o++] = T[t]; tris[o++] = T[t + 1]; tris[o++] = T[t + 2]; }
  const corners = Array.from(star, (t) => [P[T[t]], P[T[t + 1]], P[T[t + 2]]]);
  const covered = (p, q) => { const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2; return corners.some(([a, b, c]) => inTri(mx, my, a, b, c)); };
  // Contour lines: the pieces inside the triangles round v are left out, so a line may break into several.
  const contours = [];
  for (const c of s3.contours) {
    let run = [];
    const flush = () => { if (run.length > 1) contours.push({ z: c.z, pts: run, closed: false, major: c.major }); run = []; };
    const pts = c.closed && c.pts.length > 2 ? [...c.pts, c.pts[0]] : c.pts;
    for (let i = 0; i < pts.length; i++) {
      if (i && covered(pts[i - 1], pts[i])) { flush(); run = [pts[i]]; continue; }
      run.push(pts[i]);
    }
    flush();
  }
  // Edge lines (the border): cut at v, keeping its neighbours on the line for the piece.
  const vp = P[v];
  const paths = [], ends = [];
  for (const p of s3.paths) {
    const pts = p.pts || [];
    const j = pts.findIndex((q) => q && q.x === vp.x && q.y === vp.y);
    if (j < 0) { paths.push(p); continue; }
    const n = pts.length;
    if (p.closed && n > 2) {
      const prev = pts[(j - 1 + n) % n], next = pts[(j + 1) % n];
      const rest = [];
      for (let k = 1; k < n; k++) rest.push(pts[(j + k) % n]);
      if (rest.length > 1) paths.push({ ...p, pts: rest, closed: false });
      ends.push({ tag: p.tag, prev, next });
    } else {
      if (j > 0) paths.push({ ...p, pts: pts.slice(0, j), closed: false });
      if (j < n - 1) paths.push({ ...p, pts: pts.slice(j + 1), closed: false });
      ends.push({ tag: p.tag, prev: j > 0 ? pts[j - 1] : null, next: j < n - 1 ? pts[j + 1] : null });
    }
  }
  const rest = { ...s3, paths: paths.filter((p) => p.pts.length > 1), mesh: { pts: P, tris }, contours };
  // The piece: its own small list of points (v and its neighbours), so building it each frame costs next to nothing.
  const ids = [...new Set(Array.from(star, (t) => [T[t], T[t + 1], T[t + 2]]).flat())];
  const local = new Map(ids.map((id, i) => [id, i]));
  const ptris = Array.from(star, (t) => [local.get(T[t]), local.get(T[t + 1]), local.get(T[t + 2])]).flat();
  const major = interval > 0 ? interval * 5 : 0;
  function piece(at) {
    const z = fin(at.z) ? at.z : vp.z;
    const m = { x: at.x, y: at.y, z };
    const pts = ids.map((id) => (id === v ? m : P[id]));
    const cs = [];
    if (interval > 0) {
      for (let k = 0; k + 2 < ptris.length; k += 3) {
        const c = [pts[ptris[k]], pts[ptris[k + 1]], pts[ptris[k + 2]]];
        if (!c.every((q) => q && fin(q.z))) continue;
        const lo = Math.min(c[0].z, c[1].z, c[2].z), hi = Math.max(c[0].z, c[1].z, c[2].z);
        let step = interval;
        if ((hi - lo) / step > 400) step = interval * Math.ceil((hi - lo) / interval / 400);
        for (let L = Math.ceil(lo / step - 1e-9) * step; L <= hi + 1e-9; L += step) {
          const lv = Math.round(L * 1e9) / 1e9;
          if (!(lv > lo) || lv > hi) continue;
          const cross = [];
          for (let e = 0; e < 3; e++) {
            const p = c[e], q = c[(e + 1) % 3];
            if ((p.z < lv) !== (q.z < lv)) { const s = (lv - p.z) / (q.z - p.z); cross.push({ x: p.x + s * (q.x - p.x), y: p.y + s * (q.y - p.y), z: lv }); }
          }
          if (cross.length === 2) cs.push({ z: lv, pts: cross, closed: false, major: !!major && Math.abs(lv / major - Math.round(lv / major)) < 1e-9 });
        }
      }
    }
    const edgePaths = ends.map((e) => ({ tag: e.tag, closed: false, pts: [e.prev, m, e.next].filter(Boolean) })).filter((p) => p.pts.length > 1);
    return { paths: edgePaths, points: [], mesh: { pts, tris: ptris }, contours: cs };
  }
  return { rest, piece, star: star.length };
}

const EMPTY_SHAPE = () => ({ paths: [], points: [], texts: [], mesh: null, contours: [] });

export function createScene3Feeder(shapes) {
  const ids = new WeakMap();
  let nextId = 1;
  const idOf = (o) => { if (!o || typeof o !== 'object') return 0; let k = ids.get(o); if (!k) { k = nextId++; ids.set(o, k); } return k; };
  const stats = { builds: 0, extras: 0, lastBuildMs: 0, lastExtraMs: 0 };
  let mainKey = '', main = null, split = null, extraKey = '', extra = null;

  function build({ project, selection = [], draft = null, result = null, display = {}, layers = layerView(project), sketch = null, ghost = null } = {}) {
    const all = shapes.entries(objectsOf(project)), entries = all.filter((e) => layers.shows(e.obj));
    const colorOf = (obj) => layers.style(layerOf(obj)).color;
    const selIds = new Set(selectedObjectIds(selection));
    const byId = new Map(entries.map((e) => [e.id, e]));
    const d = draft && byId.has(draft.id) ? draft : null;
    const contoursOn = display.contours !== false;
    const key = [shapes.version, selection.join(','), idOf(result), contoursOn, layers.key, d ? `${d.id}|${d.path}|${idOf(d.base)}` : ''].join('|');
    if (key !== mainKey || !main) {
      const t0 = now();
      mainKey = key;
      split = null;
      // The ground is every surface's, its layer on or off: turning a layer off moves nothing.
      const ground = groundOf(all, shapes);
      const base = baseLevel(all);
      const items = [];
      for (const e of entries) {
        const selected = selIds.has(e.id);
        const s3 = shapes.memo(e, contoursOn ? 'shape3' : 'shape3:flat', (x) => shape3(x, contoursOn));
        if (d && d.id === e.id) {
          // The object being dragged: a surface without the triangles round the point; any other kind not at all.
          const base = shapes.entry(d.base) || e;
          const b3 = shapes.memo(base, contoursOn ? 'shape3' : 'shape3:flat', (x) => shape3(x, contoursOn));
          const info = pathInfo(d.base, d.path);
          const v = info.ok && Number.isInteger(info.index) ? info.index : -1;
          if (b3.mesh && v >= 0 && v < b3.mesh.pts.length) {
            split = { id: e.id, kind: e.kind, selected, ...splitSurface(b3, v, contoursOn ? base.shape.interval || 0 : 0), path: d.path };
            items.push({ id: e.id, kind: e.kind, shape: split.rest, selected, color: colorOf(e.obj), grips: selected ? base.grips.filter((g) => g.path !== d.path) : null });
          } else split = { id: e.id, kind: e.kind, selected, whole: true, path: d.path };
          continue;
        }
        items.push({ id: e.id, kind: e.kind, shape: s3, selected, color: colorOf(e.obj), grips: selected ? e.grips : null });
      }
      main = buildScene3(items, { drapes: roundDrapes(result, layers, selection), ground, base });
      main.groundAt = ground;
      extraKey = ''; extra = null;
      stats.builds++;
      stats.lastBuildMs = now() - t0;
    }
    main.extra = null;
    if (d && split) {
      const k = `${idOf(d)}`;
      if (k !== extraKey || !extra) {
        const t0 = now();
        extraKey = k;
        let item;
        if (split.whole) {
          const obj = draftObject(d.base, d.path, d.at);
          const s = shapeOf(obj);
          const entryLike = { obj, shape: s };
          item = { id: split.id, kind: split.kind, shape: shape3(entryLike, contoursOn), selected: true, color: colorOf(obj), grips: gripsOf(obj) };
        } else {
          item = { id: split.id, kind: split.kind, shape: split.piece(d.at), selected: split.selected, outline: false,
            grips: [{ path: d.path, x: d.at.x, y: d.at.y, z: fin(d.at.z) ? d.at.z : null }] };
          // The moved point's grip shows even when the surface is not selected (a grip is only taken from a selection).
          if (!split.selected) item = { ...item, selected: true, outline: false };
        }
        extra = buildScene3([item], { span: main.span, ground: main.groundAt, base: main.base, drapeStep: main.drapeStep, grid: false });
        const hot = extra.grips.list.findIndex((g) => g.path === d.path);
        extra.marks = { hover: -1, hot };
        stats.extras++;
        stats.lastExtraMs = now() - t0;
      }
      main.extra = extra;
      main.marks.hot = -1;
    } else if ((sketch && Array.isArray(sketch.pts) && sketch.pts.length) || (ghost && ghost.length)) {
      const items = (ghost || []).map((g) => ({ id: null, kind: g.obj.kind, shape: shape3(g, false), selected: false, color: colorOf(g.obj) }));
      if (sketch) items.push({ id: null, kind: 'sketch', shape: { ...EMPTY_SHAPE(), paths: [{ pts: sketch.pts, closed: !!sketch.closed, tag: 'sketch' }] }, selected: false });
      main.extra = buildScene3(items, { span: main.span, ground: main.groundAt, base: main.base, drapeStep: main.drapeStep, grid: false });
    }
    return main;
  }

  return { build, stats, forget() { mainKey = ''; main = null; extra = null; extraKey = ''; } };
}
