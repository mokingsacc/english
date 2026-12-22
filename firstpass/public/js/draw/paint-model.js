// Paints the roundabout itself from an evaluate result: land take, what of it lies beyond a right of way line, sight
// triangles, islands with their hatch, crosswalks, edge and center lines, yield lines, curbs, truck turns, the fastest
// paths colored by speed with R and V labels at each fitted arc, the leg names, the speed legend, and the checks that fail
// (their `where` in red, with the lines an angle is measured between). Each part is on one of the drawing's layers
// (engine/layers.js DESIGN_LAYERS): it is drawn while that layer is on, in the style of colors.js LAYERS or in the color
// and linetype she gave the layer (layer-view.js). Text keeps one screen size at every zoom. A new part: a few lines
// here, a row in LAYERS and one in DESIGN_LAYERS.

import { LAYERS, BUCKET_COLORS, SPEED_BUCKETS, speedBucket, speedColor, SPEED_STOPS, STATUS_COLOR } from './colors.js';
import { traceChain, tracePolygon, closedRuns, hatchPattern, haloText, tracePrim } from './prims.js';
import { paintTrucks } from './paint-trucks.js';
import { paintGrading, paintGradingLabels } from './paint-grading.js';
import { beyondRings } from '../engine/index.js';

const FONT = '11px "Segoe UI", system-ui, sans-serif';
const BOLD = '600 12px "Segoe UI", system-ui, sans-serif';

function stroke(ctx, st, k = 1) {
  ctx.strokeStyle = st.color;
  ctx.lineWidth = (st.width || 1) * k;
  ctx.setLineDash(st.dash || []);
  ctx.stroke();
}

export function paintModel(ctx, cam, scene) {
  const res = scene.shown;
  if (!res || !res.ok) return;
  const G = res.geometry, V = scene.layers, L = G.layers;
  const on = V.partOn, part = (id) => V.part(id, LAYERS[id]);
  paintGrading(ctx, cam, scene);
  ctx.save();
  ctx.globalAlpha = scene.dim ? 0.32 : 1;
  ctx.lineJoin = 'round';

  if (on('landtake') && L.landtake.length) {
    const st = part('landtake');
    ctx.beginPath(); traceChain(ctx, cam, L.landtake); ctx.closePath();
    ctx.fillStyle = st.fill; ctx.fill();
    stroke(ctx, st);
  }
  if (scene.limits && scene.limits.length && res.rightOfWay && res.rightOfWay.outside > 0) paintBeyond(ctx, cam, G, scene.limits);
  if (on('sight')) {
    for (const t of G.sightTriangles) {
      const st = V.part('sight', t.stream === 'entering' ? LAYERS.sightEntering : LAYERS.sightCirculating);
      ctx.beginPath(); tracePolygon(ctx, cam, t.polygon);
      ctx.fillStyle = st.fill; ctx.fill(); stroke(ctx, st);
    }
  }
  paintIslands(ctx, cam, L, scene.dpr, V);
  if (on('crossing')) paintCrosswalks(ctx, cam, G, part('crossing'));
  for (const id of ['edge', 'centerline', 'inscribed', 'entrance', 'exit', 'curb']) {
    if (!on(id)) continue;
    ctx.beginPath();
    if (id === 'inscribed' || id === 'curb') traceChain(ctx, cam, L[id]); else for (const p of L[id]) tracePrim(ctx, cam, p, true);
    stroke(ctx, part(id));
  }
  ctx.setLineDash([]);
  paintTrucks(ctx, cam, scene.turns, V);
  paintFailures(ctx, cam, scene);
  if (on('path')) paintPaths(ctx, cam, res);
  const names = legNamePlaces(ctx, cam, G);
  // Speed labels keep clear of the leg names, the grips of what is selected and the legend.
  const taken = names.map((p) => p.box);
  for (const g of scene.grips || []) if (!g.obj) taken.push([cam.sx(g.x) - 7, cam.sy(g.y) - 7, 14, 14]);   // the roundabout's own grips
  if (on('path')) taken.push(legendBox(cam));
  paintGradingLabels(ctx, cam, scene, taken);
  if (on('pathText') && on('path')) paintSpeedLabels(ctx, cam, res, taken);
  paintLegNames(ctx, names);
  ctx.restore();
  scene.taken = taken;   // what the labels of the objects keep clear of (paint-objects.js)
}

/** The ground of the design that lies beyond a right of way line, tinted red. limits: the lines whose layer is on. */
function paintBeyond(ctx, cam, G, limits) {
  const far = 3 * Math.max(...G.layers.landtake.map((p) => Math.hypot(p.a.x - G.center.x, p.a.y - G.center.y)));
  ctx.save();
  ctx.beginPath(); traceChain(ctx, cam, G.layers.landtake); ctx.closePath(); ctx.clip();
  ctx.fillStyle = LAYERS.beyond.fill;
  for (const line of limits) {
    ctx.beginPath();
    for (const ring of beyondRings(line, G.center, far)) tracePolygon(ctx, cam, ring);
    ctx.fill('evenodd');
  }
  ctx.restore();
}

function paintCrosswalks(ctx, cam, G, st) {
  ctx.fillStyle = st.bar && st.color === LAYERS.crossing.color ? st.bar : st.color;
  ctx.beginPath();
  for (const c of G.crosswalks) for (const bar of c.bars) tracePolygon(ctx, cam, bar);
  ctx.fill();
  ctx.beginPath();
  for (const p of G.layers.crossing) tracePrim(ctx, cam, p, true);
  stroke(ctx, st);
}

function paintIslands(ctx, cam, L, dpr, V) {
  const island = V.part('island', LAYERS.island), apron = V.part('apron', LAYERS.apron), splitter = V.part('splitter', LAYERS.splitter);
  const shade = (st, rule) => { ctx.fillStyle = st.fill; ctx.fill(rule); ctx.fillStyle = hatchPattern(ctx, st.color, st.hatch, dpr); ctx.fill(rule); };
  // The apron is the ring between the central island edge and the raised island; the raised island is inside it.
  if (V.partOn('apron') && L.apron.length && L.island.length) {
    ctx.beginPath(); traceChain(ctx, cam, L.island); ctx.closePath(); traceChain(ctx, cam, L.apron); ctx.closePath();
    shade(apron, 'evenodd');
  }
  if (V.partOn('island')) {
    const inner = L.apron.length ? L.apron : L.island;
    if (inner.length) { ctx.beginPath(); traceChain(ctx, cam, inner); ctx.closePath(); shade(island, 'nonzero'); }
    if (L.island.length) { ctx.beginPath(); traceChain(ctx, cam, L.island); stroke(ctx, island); }
  }
  if (V.partOn('apron') && L.apron.length) { ctx.beginPath(); traceChain(ctx, cam, L.apron); stroke(ctx, apron); }
  if (!V.partOn('splitter')) return;
  for (const run of closedRuns(L.splitter)) {
    ctx.beginPath(); traceChain(ctx, cam, run); ctx.closePath();
    shade(splitter, 'nonzero');
    stroke(ctx, splitter);
  }
}

// One stroke per speed bucket: a few dozen strokes for every path together, not one per segment.
const segs = Array.from({ length: SPEED_BUCKETS }, () => []);
function paintPaths(ctx, cam, res) {
  for (const s of segs) s.length = 0;
  for (const m of res.movements) {
    if (!m.ok || !m.path) continue;
    const p = m.path;
    let px = cam.sx(p.x[0]), py = cam.sy(p.y[0]);
    for (let k = 1; k < p.n; k++) {
      const x = cam.sx(p.x[k]), y = cam.sy(p.y[k]);
      const b = speedBucket(0.5 * (p.speed[k] + p.speed[k - 1]));
      segs[b].push(px, py, x, y);
      px = x; py = y;
    }
  }
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.setLineDash([]);
  for (let b = 0; b < SPEED_BUCKETS; b++) {
    const s = segs[b];
    if (!s.length) continue;
    ctx.beginPath();
    for (let i = 0; i < s.length; i += 4) { ctx.moveTo(s[i], s[i + 1]); ctx.lineTo(s[i + 2], s[i + 3]); }
    ctx.strokeStyle = BUCKET_COLORS[b];
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  for (const m of res.movements) {
    if (m.ok || !m.place) continue;
    ctx.beginPath(); ctx.arc(cam.sx(m.place.x), cam.sy(m.place.y), 9, 0, 2 * Math.PI);
    ctx.strokeStyle = LAYERS.fail.color; ctx.lineWidth = 2.5; ctx.stroke();
  }
}

const ORDER = { through: 0, left: 1, right: 2 };
const hits = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

// Each label tries four places round its arc's middle point and is left out when none is clear of the labels already
// placed and of the leg names, and when another label already stands for a point this close (the same curve on two paths).
// Zoomed out (the circle smaller than OVERVIEW_PX across) each of R1 to R5 is labeled once, from the movement the checks
// read it from (the legs' summaries in evaluate.js: R1 to R3 from a leg's through movement, R4 from its left turn, R5
// from its right turn), on the leg where its speed is highest: so R1 on the drawing is the speed the Entry speed check
// gives. Speeds have one decimal, as the Checks window shows them.
const OVERVIEW_PX = 240;
const NAMES = ['R1', 'R2', 'R3', 'R4', 'R5'];
const CHECKS_READ = { R1: ['main', 'V1'], R2: ['main', 'V2'], R3: ['main', 'V3'], R4: ['left', 'V4'], R5: ['right', 'V5'] };

/** The arcs the zoomed-out drawing labels: for each of R1 to R5, the one the checks use where its speed is highest. */
export function overviewArcs(res) {
  const out = [];
  for (const name of NAMES) {
    const [which, vk] = CHECKS_READ[name];
    let best = null, bestV = -Infinity;
    for (const L of res.legs || []) {
      const v = L.V ? L.V[vk] : null;
      if (v == null || !(v > bestV) || !L[which]) continue;
      const m = res.movements.find((q) => q.id === L[which]);
      const a = m && m.ok && m.arcs ? m.arcs[name] : null;
      if (!a || !a.mid) continue;
      best = a; bestV = v;
    }
    if (best) out.push({ name, a: best });
  }
  return out;
}

function paintSpeedLabels(ctx, cam, res, taken) {
  const anchors = [];
  let arcs;
  const across = 2 * res.geometry.radii.inscribed * Math.abs(cam.sx(1) - cam.sx(0));
  if (across < OVERVIEW_PX) arcs = overviewArcs(res);
  else {
    arcs = [];
    const moves = res.movements.filter((m) => m.ok).sort((a, b) => (ORDER[a.kind] ?? 3) - (ORDER[b.kind] ?? 3));
    for (const m of moves) for (const name of NAMES) if (m.arcs[name] && m.arcs[name].mid) arcs.push({ name, a: m.arcs[name] });
  }
  ctx.font = FONT;
  ctx.textBaseline = 'middle';
  for (const { name, a } of arcs) {
    const x = cam.sx(a.mid.x), y = cam.sy(a.mid.y);
    if (x < 0 || y < 0 || x > cam.w || y > cam.h) continue;
    if (anchors.some((q) => Math.abs(q[0] - x) < 40 && Math.abs(q[1] - y) < 20)) continue;
    const r = a.r === Infinity ? 'straight' : `${Math.round(a.r)} ft`;
    const v = a.speed == null ? '' : `, ${a.speed.toFixed(1)} mph`;
    const text = `${name} ${r}${v}`;
    const w = ctx.measureText(text).width + 4;
    const spots = [[x + 5, y - 8], [x - 5 - w, y - 8], [x + 5, y + 8], [x - 5 - w, y + 8]];
    let at = null;
    for (const [tx, ty] of spots) {
      const box = [tx - 2, ty - 7, w, 14];
      if (box[0] < 0 || box[0] + w > cam.w || !taken.every((t) => !hits(t, box))) continue;
      at = [tx, ty]; taken.push(box); break;
    }
    if (!at) continue;
    anchors.push([x, y]);
    ctx.beginPath(); ctx.arc(x, y, 2.5, 0, 2 * Math.PI); ctx.fillStyle = speedColor(a.speed || 0); ctx.fill();
    haloText(ctx, text, at[0], at[1], LAYERS.pathLabel.color, LAYERS.pathLabel.halo);
  }
}

const LEG_NAME_PAST_NOSE = 30;   // ft beyond the island's nose as built, inside the first view's margin
/** Where each leg's name goes (beyond its splitter island, along the leg) and the box it takes on screen. */
function legNamePlaces(ctx, cam, G) {
  ctx.font = BOLD;
  return G.legs.map((L) => {
    const dx = L.far.x - L.nose.x, dy = L.far.y - L.nose.y, n = Math.hypot(dx, dy) || 1;
    const x = cam.sx(L.nose.x + (dx / n) * LEG_NAME_PAST_NOSE), y = cam.sy(L.nose.y + (dy / n) * LEG_NAME_PAST_NOSE);
    const w = ctx.measureText(L.name).width + 6;
    return { text: L.name, x, y, box: [x - w / 2, y - 9, w, 18] };
  });
}

function paintLegNames(ctx, places) {
  ctx.font = BOLD;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const p of places) haloText(ctx, p.text, p.x, p.y, LAYERS.legName.color, LAYERS.legName.halo);
  ctx.textAlign = 'left';
}

/** The `where` of every failing check (and of the check chosen in the Checks window) drawn in its status color. */
function paintFailures(ctx, cam, scene) {
  const res = scene.shown;
  const marks = [];
  for (const c of res.checks.concat(scene.roads || [])) {
    if (c.status === 'fail') marks.push({ where: c.where, color: LAYERS.fail.color, width: 3.5 });
  }
  if (scene.focus) marks.push({ where: scene.focus.where, color: STATUS_COLOR[scene.focus.status] || LAYERS.focus.color, width: 4.5, chosen: true });
  if (!marks.length) return;
  ctx.save();
  ctx.globalAlpha = scene.dim ? 0.3 : 0.75;
  ctx.setLineDash([]);
  for (const mk of marks) {
    const w = mk.where || {};
    ctx.strokeStyle = mk.color;
    ctx.fillStyle = mk.color;
    ctx.lineWidth = mk.width;
    if (w.legs && w.legs.length && scene.index) {
      ctx.beginPath();
      for (const it of scene.index.items) {
        if (it.layer !== 'curb' && it.layer !== 'splitter' && it.layer !== 'entrance') continue;
        if (w.legs.includes(it.key.slice(4))) tracePrim(ctx, cam, it.prim, true);
      }
      ctx.stroke();
    }
    for (const id of w.movements || []) {
      const m = res.movements.find((q) => q.id === id);
      if (!m || !m.path) continue;
      ctx.beginPath();
      for (let k = 0; k < m.path.n; k++) {
        const x = cam.sx(m.path.x[k]), y = cam.sy(m.path.y[k]);
        if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.lineWidth = mk.width + 2; ctx.globalAlpha *= 0.6; ctx.stroke(); ctx.globalAlpha /= 0.6; ctx.lineWidth = mk.width;
    }
    for (const poly of w.polygons || []) { ctx.beginPath(); tracePolygon(ctx, cam, poly); ctx.lineWidth = 1.5; ctx.stroke(); ctx.lineWidth = mk.width; }
    // The lines an angle or a distance is measured between.
    if (w.lines && w.lines.length) {
      ctx.beginPath();
      for (const l of w.lines) { ctx.moveTo(cam.sx(l.a.x), cam.sy(l.a.y)); ctx.lineTo(cam.sx(l.b.x), cam.sy(l.b.y)); }
      ctx.lineWidth = 1.5; ctx.stroke(); ctx.lineWidth = mk.width;
    }
    for (const p of w.points || []) { ctx.beginPath(); ctx.arc(cam.sx(p.x), cam.sy(p.y), 8, 0, 2 * Math.PI); ctx.stroke(); }
    // What each place is, beside it: on the chosen check always, on a failing one while there are only a few.
    if (mk.chosen || (w.points || []).length <= 4) {
      ctx.globalAlpha = scene.dim ? 0.3 : 1;
      ctx.font = FONT; ctx.textBaseline = 'middle';
      for (const p of w.points || []) if (p.label) haloText(ctx, p.label, cam.sx(p.x) + 12, cam.sy(p.y), mk.color);
      ctx.globalAlpha = scene.dim ? 0.3 : 0.75;
    }
  }
  ctx.restore();
}

/** The speed legend, bottom right of the drawing: what the colors of the fastest paths mean. */
const LEGEND_W = 190, LEGEND_H = 34;
/** Where the legend's bar starts: at the right edge, or left of the navigation bar in a drawing too low for both. */
const legendAt = (cam) => ({ x0: cam.w - LEGEND_W - (cam.h < 330 ? 78 : 12), y0: cam.h - LEGEND_H - 30 });
/** The screen box the legend takes: [x, y, w, h]. */
function legendBox(cam) {
  const { x0, y0 } = legendAt(cam);
  return [x0 - 8, y0 - 16, LEGEND_W + 16, LEGEND_H + 18];
}

export function paintLegend(ctx, cam, scene) {
  if (!scene.layers.partOn('path') || !scene.shown) return;
  const W = LEGEND_W, H = LEGEND_H, { x0, y0 } = legendAt(cam);
  ctx.save();
  ctx.fillStyle = 'rgba(22,27,34,0.82)';
  ctx.fillRect(x0 - 8, y0 - 16, W + 16, H + 18);
  ctx.font = FONT;
  ctx.fillStyle = '#c9d1da';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('Fastest path speed, mph', x0, y0 - 3);
  const lo = SPEED_STOPS[0][0], hi = SPEED_STOPS[SPEED_STOPS.length - 1][0];
  for (let i = 0; i < W; i += 2) { ctx.fillStyle = speedColor(lo + ((hi - lo) * i) / W); ctx.fillRect(x0 + i, y0 + 2, 2, 9); }
  ctx.fillStyle = '#c9d1da';
  ctx.textAlign = 'center';
  for (let v = 10; v <= 30; v += 5) ctx.fillText(String(v), x0 + ((v - lo) / (hi - lo)) * W, y0 + 25);
  ctx.restore();
}
