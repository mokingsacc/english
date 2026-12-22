// The 3D view's one door: createView3(canvas, opts) picks the WebGL2 drawer (gl.js) or, when WebGL2 is missing or
// turned off, the lines-only drawer (wire.js), and says which (view.kind 'gl' or 'wire', view.note a plain line, and
// opts.onSwitch(kind, note) whenever it changes). If the graphics card is lost while drawing, the lines-only drawer
// takes over on a canvas laid over this one (it lets the mouse through, so the page's listeners keep working) until
// the browser gives the card back. Everything else of draw3d is re-exported here.
//   const view = createView3(canvas, { onFrame, overlay, force: 'wire', onSwitch });  view.request();  view.draw(scene, cam)

import { createView3 as createGL } from './gl.js';
import { createView3 as createWire } from './wire.js';

export { createCamera3, box3, VIEWS, VSCALES, ORBIT_RATE, MIN_PITCH, MAX_PITCH, MIN_DIST, MAX_DIST } from './camera3.js';
export { buildScene3, gripSetsShown, groundSampler, levelsIn, levelRGB, niceStep, rgba, COLORS3, WIRE_COLORS, LINE_GROUPS, LEVEL_STOPS, GRIP_ROOM } from './scene3.js';
export { pick3, hitSurface, pointUnder, levelPoint, levelChange, levelOnUpright, promptPoint, PICK_PX, GRIP_PX, SNAP_PX } from './pick3.js';
export { paintWire, paintLabels } from './wire.js';
export { STYLES, FIRST_STYLE } from './styles.js';

export const NOTES = {
  forced: 'Lines only, as chosen.',
  missing: 'Lines only. This browser cannot draw shaded 3D here.',
  lost: 'Lines only. The graphics card stopped drawing for this page. Shaded 3D comes back when it recovers.',
};

/** opts: { force: 'wire' | 'gl', onFrame(now), onSwitch(kind, note), overlay (2D canvas for labels over gl), style, maxDpr }. */
export function createView3(canvas, opts = {}) {
  const { force = null, onSwitch = null } = opts;
  let gl = null, wire = null, cover = null, current, note = '';
  if (force !== 'wire') {
    try { gl = createGL(canvas, { ...opts, onLost, onRestored }); } catch { gl = null; }
  }
  if (gl) current = gl;
  else {
    note = force === 'wire' ? NOTES.forced : NOTES.missing;
    // A canvas that WebGL2 took before failing cannot draw 2D: the lines then go on a canvas laid over it.
    wire = createWire(canvas, { ...opts, note }) || createWire(cover = coverFor(canvas), { ...opts, note });
    current = wire;
  }

  function onLost() {
    if (opts.overlay) clearCanvas(opts.overlay);
    cover = coverFor(canvas);
    wire = createWire(cover, { ...opts, note: NOTES.lost });
    current = wire;
    note = NOTES.lost;
    if (onSwitch) onSwitch('wire', note);
    wire.request();
  }
  function onRestored() {
    if (wire) wire.destroy();
    if (cover) cover.remove();
    wire = null; cover = null;
    current = gl;
    note = '';
    if (onSwitch) onSwitch('gl', note);
    gl.request();
  }

  return {
    get kind() { return current.kind; },
    get note() { return note; },
    get stats() { return current.stats; },
    get lost() { return !!(gl && gl.lost); },
    resize() { if (cover) place(cover, canvas); current.resize(); },
    /** A visual style (styles.js). The lines-only drawer draws every edge whatever the style: it has no faces to shade. */
    setStyle(name) { if (gl) gl.setStyle(name); },
    request() { current.request(); },
    size(camera) { return current.size(camera); },
    draw(scene, camera) { if (cover) place(cover, canvas); current.draw(scene, camera); },
    finish() { current.finish(); },
    capture() { return current.capture(); },
    bench(n) { return current.bench(n); },
    simulateLoss() { return gl ? gl.simulateLoss() : false; },
    simulateRestore() { return gl ? gl.simulateRestore() : false; },
    destroy() { if (wire) wire.destroy(); if (gl) gl.destroy(); if (cover) cover.remove(); },
  };
}

/** A 2D canvas laid exactly over `canvas`, letting the mouse through to it. */
function coverFor(canvas) {
  const c = canvas.ownerDocument.createElement('canvas');
  c.setAttribute('aria-hidden', 'true');
  c.style.position = 'absolute';
  c.style.pointerEvents = 'none';
  place(c, canvas);
  canvas.insertAdjacentElement('afterend', c);
  return c;
}
function place(c, canvas) {
  const s = c.style;
  const left = `${canvas.offsetLeft}px`, top = `${canvas.offsetTop}px`, width = `${canvas.offsetWidth}px`, height = `${canvas.offsetHeight}px`;
  if (s.left !== left) s.left = left;
  if (s.top !== top) s.top = top;
  if (s.width !== width) s.width = width;
  if (s.height !== height) s.height = height;
}
function clearCanvas(c) { const x = c.getContext('2d'); if (x) { x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); } }
