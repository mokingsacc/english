// The 3D view drawn as lines on Canvas 2D, for when WebGL2 is missing or the graphics card was lost: the same face as
// gl.js, createView3(canvas, opts) -> { resize, request, draw(scene, camera), stats, destroy, kind: 'wire' }. It draws
// the grid, triangle edges, contours, paths, points, grips and labels (no shaded faces, no hidden lines), and one plain
// line in the corner saying why (opts.note). Each frame projects the scene's local points with the camera's projector
// in doubles; a segment that crosses the plane at the eye is cut there. paintLabels is shared with gl.js's overlay.
// scene.extra, when there is one, is drawn over the scene in the same frame (gl.js says why).
//   opts: { onFrame(now), maxDpr, note, edges (default true) }

import { COLORS3, WIRE_COLORS, LINE_GROUPS, gripSetsShown } from './scene3.js';

export function createView3(canvas, { onFrame = null, maxDpr = 3, note = '', edges = true } = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  let w = 1, h = 1, dpr = 1, needSize = true, raf = 0, alive = true, last = { scene: null, camera: null };
  const stats = { kind: 'wire', frames: 0, lastDrawMs: 0, draws: [] };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { needSize = true; api.request(); }) : null;
  if (ro) ro.observe(canvas);

  function size(camera) {
    needSize = false;
    const r = canvas.getBoundingClientRect();
    const nw = Math.max(1, Math.round(r.width)), nh = Math.max(1, Math.round(r.height));
    const nd = Math.min(maxDpr, Math.max(1, globalThis.devicePixelRatio || 1));
    if (nw !== w || nh !== h || nd !== dpr || canvas.width !== Math.round(nw * nd)) {
      w = nw; h = nh; dpr = nd;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    if (camera) camera.resize(w, h);
  }
  function frame(now) {
    raf = 0;
    if (!alive) return;
    stats.frames++;
    if (onFrame) onFrame(now);
    else if (last.scene) api.draw(last.scene, last.camera);
  }

  const api = {
    kind: 'wire',
    note,
    resize() { needSize = true; api.request(); },
    request() { if (alive && !raf) raf = requestAnimationFrame(frame); },
    size(camera) { if (needSize || (globalThis.devicePixelRatio || 1) !== dpr) size(camera); return { w, h, dpr }; },
    draw(scene, camera) {
      last = { scene, camera };
      if (!alive || !scene || !camera) return;
      const t0 = performance.now();
      if (needSize || Math.min(maxDpr, globalThis.devicePixelRatio || 1) !== dpr) size(camera);
      else camera.resize(w, h);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = COLORS3.bg;
      ctx.fillRect(0, 0, w, h);
      paintWire(ctx, scene, camera, { edges });
      if (scene.extra && scene.extra.lines) paintWire(ctx, scene.extra, camera, { edges });
      paintLabels(ctx, scene, camera);
      if (scene.extra && scene.extra.labels) paintLabels(ctx, scene.extra, camera);
      if (api.note) paintNote(ctx, api.note, h);
      stats.lastDrawMs = performance.now() - t0;
      stats.draws.push(stats.lastDrawMs);
      if (stats.draws.length > 300) stats.draws.splice(0, stats.draws.length - 300);
    },
    finish() {},
    capture() {
      if (!last.scene) return null;
      api.draw(last.scene, last.camera);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return { width: img.width, height: img.height, data: img.data };
    },
    bench(n = 15) {
      if (!last.scene) return [];
      const out = [];
      for (let i = 0; i < n + 3; i++) { api.draw(last.scene, last.camera); if (i >= 3) out.push(stats.lastDrawMs); }
      return out;
    },
    stats,
    destroy() {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
    },
  };
  return api;
}

/** The scene's lines, points and grips on a 2D context already scaled to CSS px. */
export function paintWire(ctx, scene, camera, { edges = true } = {}) {
  const pr = camera.projector(scene.origin);
  const va = {}, vb = {};
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const g of LINE_GROUPS) {
    const L = scene.lines[g];
    if (!L || !L.n || (g === 'edges' && !edges)) continue;
    const fixed = WIRE_COLORS[g] || null;
    let key = '', open = false;
    const flush = () => { if (open) ctx.stroke(); open = false; };
    for (let s = 0; s < L.n; s++) {
      const i = s * 6;
      const ina = pr.view(L.seg[i], L.seg[i + 1], L.seg[i + 2], va), inb = pr.view(L.seg[i + 3], L.seg[i + 4], L.seg[i + 5], vb);
      if (!ina && !inb) continue;
      if (!ina) cut(va, vb, pr.near * 1.001); else if (!inb) cut(vb, va, pr.near * 1.001);
      const k = fixed ? 'f' : `${L.col[s * 4]},${L.col[s * 4 + 1]},${L.col[s * 4 + 2]},${L.col[s * 4 + 3]},${L.wid[s]}`;
      if (k !== key) {
        flush();
        key = k;
        ctx.strokeStyle = fixed || `rgba(${L.col[s * 4]},${L.col[s * 4 + 1]},${L.col[s * 4 + 2]},${(L.col[s * 4 + 3] / 255).toFixed(3)})`;
        ctx.lineWidth = L.wid[s];
        ctx.beginPath();
        open = true;
      }
      ctx.moveTo(pr.cx + (va.xc * pr.fp) / va.depth, pr.cy - (va.yc * pr.fp) / va.depth);
      ctx.lineTo(pr.cx + (vb.xc * pr.fp) / vb.depth, pr.cy - (vb.yc * pr.fp) / vb.depth);
    }
    flush();
  }
  const out = {}, shown = gripSetsShown(scene, camera);
  const runs = [['points', 0, scene.points ? scene.points.n : 0]];
  ((scene.grips && scene.grips.sets) || []).forEach((set, k) => { if (shown[k]) runs.push(['grips', set.first, set.first + set.count]); });
  for (const [key, from, to] of runs) {
    const M = scene[key];
    if (!M || !M.n) continue;
    // One fill per run of one colour, and every edge in one stroke: thousands of grips stay a few calls.
    const rims = new Path2D();
    let fill = '';
    for (let i = from; i < to; i++) {
      if (!pr.project(M.pos[i * 3], M.pos[i * 3 + 1], M.pos[i * 3 + 2], out)) continue;
      const c = `rgb(${M.col[i * 4]},${M.col[i * 4 + 1]},${M.col[i * 4 + 2]})`;
      if (c !== fill) { if (fill) ctx.fill(); fill = c; ctx.fillStyle = c; ctx.beginPath(); }
      const s = M.size[i], hs = s / 2;
      ctx.rect(out.x - hs, out.y - hs, s, s);
      rims.rect(out.x - hs + 0.5, out.y - hs + 0.5, s - 1, s - 1);
    }
    if (fill) ctx.fill();
    ctx.strokeStyle = COLORS3.gripEdge;
    ctx.lineWidth = 1;
    ctx.stroke(rims);
  }
  const mk = scene.marks || {}, G = scene.grips;
  if (G && G.n) {
    for (const [i, c] of [[mk.hover, COLORS3.gripHover], [mk.hot, COLORS3.gripHot]]) {
      if (!(i >= 0 && i < G.n)) continue;
      if (pr.project(G.pos[i * 3], G.pos[i * 3 + 1], G.pos[i * 3 + 2], out)) square(ctx, out.x, out.y, G.size[i] + 2, c);
    }
  }
}

/** Point labels beside their points, with a dark halo, nearest first, skipping any that would overlap. */
export function paintLabels(ctx, scene, camera) {
  if (!scene.labels || !scene.labels.length) return;
  const pr = camera.projector(scene.origin), out = {};
  const shown = [];
  for (const l of scene.labels) {
    if (!pr.project(l.x, l.y, l.z, out)) continue;
    if (out.x < -50 || out.y < -20 || out.x > pr.cx * 2 + 50 || out.y > pr.cy * 2 + 20) continue;
    shown.push({ x: out.x + 7, y: out.y - 7, depth: out.depth, text: l.text, color: l.color || COLORS3.label });
  }
  shown.sort((a, b) => a.depth - b.depth);
  ctx.font = '11px system-ui, sans-serif';
  ctx.textBaseline = 'bottom';
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS3.halo;
  const boxes = [];
  for (const s of shown) {
    const tw = ctx.measureText(s.text).width;
    const b = { x0: s.x - 1, y0: s.y - 13, x1: s.x + tw + 1, y1: s.y + 1 };
    if (boxes.some((o) => o.x0 < b.x1 && b.x0 < o.x1 && o.y0 < b.y1 && b.y0 < o.y1)) continue;
    boxes.push(b);
    ctx.strokeText(s.text, s.x, s.y);
    ctx.fillStyle = s.color;
    ctx.fillText(s.text, s.x, s.y);
  }
}

function paintNote(ctx, text, h) {
  ctx.font = '12px system-ui, sans-serif';
  ctx.textBaseline = 'bottom';
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(16,20,26,0.8)';
  ctx.fillRect(8, h - 30, tw + 16, 22);
  ctx.fillStyle = '#ffcc00';
  ctx.fillText(text, 16, h - 13);
}

function square(ctx, x, y, s, fill) {
  const hs = s / 2;
  ctx.fillStyle = fill;
  ctx.fillRect(x - hs, y - hs, s, s);
  ctx.strokeStyle = COLORS3.gripEdge;
  ctx.lineWidth = 1;
  ctx.strokeRect(x - hs + 0.5, y - hs + 0.5, s - 1, s - 1);
}

/** Moves the view-space point p (behind the near plane) along the segment to q until its depth is `near`. */
function cut(p, q, near) {
  const t = (near - p.depth) / (q.depth - p.depth);
  p.xc += (q.xc - p.xc) * t; p.yc += (q.yc - p.yc) * t; p.depth = near;
}
