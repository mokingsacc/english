// The drawing's one face: createLayers(canvas, { onFrame }) -> { resize, request, draw(scene, camera), stats, destroy }.
// Phase 1 fills it with Canvas 2D; a WebGL drawer can replace this file behind the same face (docs/design.md).
// The canvas is sized for the screen's pixel ratio. request() asks for one animation frame (many requests in one frame
// are one frame); in it onFrame(now) runs, which works out the scene and calls draw(). There is no idle loop: nothing
// is drawn until something asks. The aerial photo is kept in a bitmap of its own, painted again only when the view, the
// size, or the photo itself changes (scene.underlay.key(): on or off, the zone, a tile arrived); the model (the photo's
// bitmap, grid, objects, roundabout, paths, labels) is kept in a second bitmap and only painted again when the scene's
// modelVersion, the camera or the photo changes, so a grip drag paints the drawing over the kept photo without drawing
// the tiles again. The drawings attached under the design (scene.bases, app/bases.js) have a bitmap of their own too, laid
// over the photo: a large one takes too long to paint at every step of a pan, so while the view moves its last picture
// moves with it, and it is painted properly every so often and when the view rests. The cursor, grips and windows go on top
// each frame. A new pass: paint it in paintModel (changes with the drawing) or paintOverlay (changes with the mouse).

import { MODEL_BG } from './colors.js';
import { paintModel, paintLegend } from './paint-model.js';
import { paintOverlay, paintGrid } from './paint-overlay.js';
import { paintObjectsUnder, paintObjectsOver } from './paint-objects.js';

const SLOW_MS = 12, REST_MS = 120;   // an attached drawing slower to paint than this waits for the view to rest this long

export function createLayers(canvas, { onFrame = null, maxDpr = 3 } = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const model = document.createElement('canvas');
  const mctx = model.getContext('2d', { alpha: false });
  const photo = document.createElement('canvas');
  const pctx = photo.getContext('2d', { alpha: false });
  const base = document.createElement('canvas');
  const bctx = base.getContext('2d');
  let w = 1, h = 1, dpr = 1, needSize = true, raf = 0, alive = true;
  let last = { scene: null, camera: null }, modelKey = '', photoKey = '';
  const B = { key: '', view: '', cx: 0, cy: 0, k: 1, ms: 0, at: 0, seq: 0, timer: 0 };   // the attached drawings' picture: what it shows, from where, and what it cost
  const stats = { frames: 0, modelPaints: 0, photoPaints: 0, basePaints: 0, lastBaseMs: 0, lastDrawMs: 0, lastModelMs: 0, draws: [] };

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { needSize = true; api.request(); }) : null;
  if (ro) ro.observe(canvas);

  function size(camera) {
    needSize = false;
    const r = canvas.getBoundingClientRect();
    const nw = Math.max(1, Math.round(r.width)), nh = Math.max(1, Math.round(r.height));
    const nd = Math.min(maxDpr, Math.max(1, globalThis.devicePixelRatio || 1));
    if (nw !== w || nh !== h || nd !== dpr || canvas.width !== Math.round(nw * nd)) {
      w = nw; h = nh; dpr = nd;
      canvas.width = model.width = photo.width = base.width = Math.round(w * dpr);
      canvas.height = model.height = photo.height = base.height = Math.round(h * dpr);
      modelKey = ''; photoKey = ''; B.key = '';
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

  /** Paints the attached drawings, or leaves their last picture to be moved with the view while painting them again would hold it up. */
  function attached(face, camera, view) {
    const key = String(face.key()), now = performance.now();
    if (key === B.key && view === B.view) return;
    if (key === B.key && B.ms > SLOW_MS && now - B.at < Math.max(REST_MS, 4 * B.ms)) {
      clearTimeout(B.timer);
      B.timer = setTimeout(api.request, REST_MS);
      return;
    }
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.clearRect(0, 0, base.width, base.height);
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    face.paint(bctx, camera);
    B.ms = stats.lastBaseMs = performance.now() - now;
    Object.assign(B, { key, view, cx: camera.cx, cy: camera.cy, k: camera.k, at: performance.now(), seq: B.seq + 1 });
    stats.basePaints++;
  }

  const api = {
    /** Read the canvas size again at the next frame (the window or a palette changed size). */
    resize() { needSize = true; api.request(); },
    request() { if (alive && !raf) raf = requestAnimationFrame(frame); },
    /** The size in CSS px, read again now if it may have changed. */
    size(camera) { if (needSize || (globalThis.devicePixelRatio || 1) !== dpr) size(camera); return { w, h, dpr }; },
    draw(scene, camera) {
      const t0 = performance.now();
      if (needSize || Math.min(maxDpr, globalThis.devicePixelRatio || 1) !== dpr) size(camera);
      else camera.resize(w, h);
      last = { scene, camera };
      scene.dpr = dpr;
      const view = `${camera.version}|${w}x${h}@${dpr}`;
      // The photo's own bitmap: painted again only when the view or the photo changed.
      const withPhoto = !!(scene.underlay && scene.underlay.on());
      if (withPhoto) {
        const pk = `${scene.underlay.key()}|${view}`;
        if (pk !== photoKey) {
          pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          pctx.fillStyle = MODEL_BG;
          pctx.fillRect(0, 0, w, h);
          scene.underlay.paint(pctx, camera, dpr);
          photoKey = pk;
          modelKey = '';
          stats.photoPaints++;
        }
      } else if (photoKey) { photoKey = ''; modelKey = ''; }
      const withBase = !!(scene.bases && scene.bases.on());
      if (withBase) attached(scene.bases, camera, view); else B.key = '';
      const key = `${scene.modelVersion}|${view}|${withPhoto}|${withBase ? B.seq : ''}`;
      if (key !== modelKey) {
        const m0 = performance.now();
        if (withPhoto) {
          mctx.setTransform(1, 0, 0, 1, 0, 0);
          mctx.drawImage(photo, 0, 0);
          mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        } else {
          mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          mctx.fillStyle = MODEL_BG;
          mctx.fillRect(0, 0, w, h);
        }
        if (withBase) {
          // Where the picture was painted from another view: at its own scale, moved to where it now belongs.
          const s = camera.k / B.k;
          mctx.drawImage(base, 0, 0, base.width, base.height, camera.sx(B.cx) - (w / 2) * s, camera.sy(B.cy) - (h / 2) * s, w * s, h * s);
        }
        paintGrid(mctx, camera, scene);
        paintObjectsUnder(mctx, camera, scene);   // surfaces under the roundabout
        paintModel(mctx, camera, scene);
        paintObjectsOver(mctx, camera, scene);    // lines, points and the level labels over it
        paintLegend(mctx, camera, scene);
        modelKey = key;
        stats.modelPaints++;
        stats.lastModelMs = performance.now() - m0;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(model, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintOverlay(ctx, camera, scene);
      stats.lastDrawMs = performance.now() - t0;
      stats.draws.push(stats.lastDrawMs);
      if (stats.draws.length > 300) stats.draws.splice(0, stats.draws.length - 300);
      // Photo tiles still fading in ask for another frame until they are fully drawn.
      if (withPhoto && scene.underlay.busy()) { photoKey = ''; api.request(); }
    },
    stats,
    /** Paints the last scene again from scratch n times (after a few to warm up) and gives each time in ms, for Check myself. */
    bench(n = 15) {
      if (!last.scene) return [];
      const out = [];
      for (let i = 0; i < n + 3; i++) { modelKey = ''; photoKey = ''; api.draw(last.scene, last.camera); if (i >= 3) out.push(stats.lastDrawMs); }
      return out;
    },
    destroy() {
      alive = false;
      clearTimeout(B.timer);
      if (raf) cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
    },
  };
  return api;
}
