// The compass at the top right of the drawing, and the navigation bar under it. The compass is our own: a ring with the
// four sides that turns as the view turns, and a disk in it that shows how steeply the drawing is looked at (a full
// circle from straight above, a line when level). Drag it to turn the view, click a letter to look from that side, click
// the disk to go between the view from the top and the slanted one. The bar holds Zoom Extents with its list, Pan, Orbit
// and the one button that switches between the plan and 3D. Each can be put away: the [-] list of the drawing's corner.
//   const c = createCompass(app, viewportEl);  c.update()  (each frame; writes only what changed)
import { h, ico, setClass, setText } from './dom.js';
import { openMenu } from './menu.js';
import { ZOOM_FLYOUT } from '../commands/zoom.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...kids);
  return el;
};
// Letter: the side it stands on (the bearing from the middle), and the way she faces when she looks from there.
const SIDES = [['N', 0, 180, 'north'], ['E', 90, 270, 'east'], ['S', 180, 0, 'south'], ['W', 270, 90, 'west']];
const R = 34, MID = 44, DRAG_PX = 3;

export function createCompass(app, host) {
  // ---- the compass
  const at = (deg, r) => [MID + r * Math.sin((deg * Math.PI) / 180), MID - r * Math.cos((deg * Math.PI) / 180)];
  const ring = s('g', { class: 'cp-turn' });
  ring.append(s('circle', { class: 'cp-ring', cx: MID, cy: MID, r: R }));
  for (let d = 15; d < 360; d += 15) {
    if (d % 90 === 0) continue;
    const [x0, y0] = at(d, R - (d % 45 === 0 ? 5 : 3)), [x1, y1] = at(d, R);
    ring.append(s('line', { class: 'cp-tick', x1: x0, y1: y0, x2: x1, y2: y1 }));
  }
  const letters = SIDES.map(([letter, side, yaw, word]) => {
    const [x, y] = at(side, R);
    const g = s('g', { class: `cp-side${letter === 'N' ? ' north' : ''}`, 'data-side': letter, role: 'button', 'aria-label': `Look from the ${word}` },
      s('circle', { cx: x, cy: y, r: 9 }), s('text', { x, y: y + 4, 'text-anchor': 'middle' }));
    g.lastChild.textContent = letter;
    ring.append(g);
    return { g, x, y, yaw };
  });
  const disk = s('ellipse', { class: 'cp-disk', cx: MID, cy: MID, rx: 15, ry: 15 });
  const post = s('line', { class: 'cp-post', x1: MID, y1: MID, x2: MID, y2: MID });
  const middle = s('g', { class: 'cp-mid', role: 'button', 'aria-label': 'Go between the view from the top and the slanted view' }, s('circle', { class: 'cp-hit', cx: MID, cy: MID, r: 18 }), disk, post);
  const svg = s('svg', { viewBox: `0 0 ${MID * 2} ${MID * 2}`, width: MID * 2, height: MID * 2, 'aria-hidden': 'false' }, ring, middle);
  const dial = h('div', { class: 'cp', role: 'group', 'aria-label': 'Compass', 'data-tip': 'Compass', 'data-tip-text': 'Drag to turn the view. Click a letter to look from that side. Click the middle for the view from the top, or the slanted one.' }, svg);

  let drag = null;
  const drop = () => { drag = null; dial.classList.remove('turning'); };
  dial.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    drag = { x: e.clientX, y: e.clientY, moved: false, on: e.target.closest('[data-side], .cp-mid') };
    try { dial.setPointerCapture(e.pointerId); } catch { /* the pointer is already up */ }
  });
  dial.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) <= DRAG_PX) return;
    if (!drag.moved) { drag.moved = true; dial.classList.add('turning'); }
    drag.x = e.clientX; drag.y = e.clientY;
    app.look.turn(dx, dy);
  });
  dial.addEventListener('pointerup', () => {
    const was = drag;
    drop();
    if (!was || was.moved || !was.on) return;
    const side = was.on.dataset.side && SIDES.find((x) => x[0] === was.on.dataset.side);
    if (side) app.look.face(side[2]);
    else if (app.look.now().view === 'top') app.look.view('sw');
    else app.look.style('2d');
    app.focusDrawing();
  });
  dial.addEventListener('pointercancel', drop);
  dial.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---- the navigation bar
  const btn = (id, icon, tip, text, run) => {
    const b = h('button', { type: 'button', class: 'nb-btn', 'data-nav': id, 'aria-label': tip, 'data-tip': tip, 'data-tip-text': text }, icon ? ico(icon, 16) : null);
    b.addEventListener('click', () => { run(b); if (!b.hasAttribute('aria-haspopup')) app.focusDrawing(); });
    return b;
  };
  const list = btn('zoom-list', 'caretDown', 'Zoom list', 'Window, Previous, Object and the other zooms.', (b) => {
    const r = b.getBoundingClientRect();
    openMenu(ZOOM_FLYOUT.map((z) => ({ label: `Zoom ${z.label}`, run: () => app.runCommand('ZOOM', z.args) })), r.left - 170, r.bottom + 2);
  });
  list.setAttribute('aria-haspopup', 'menu');
  list.classList.add('nb-list');
  const swap = btn('swap', null, 'Plan or 3D', 'Goes between the drawing from above and the drawing in three dimensions.', () => app.runCommand(app.view() === '3d' ? 'PLAN' : '3D'));
  const bar = h('div', { class: 'nb', role: 'toolbar', 'aria-label': 'Navigation bar' },
    btn('extents', 'zoomExtents', 'Zoom Extents', 'Shows the whole drawing (ZOOM, E). A double click of the wheel does the same.', () => app.runCommand('ZOOM', ['E'])), list,
    btn('pan', 'pan', 'Pan', 'Moves the view with the hand (PAN). Holding the wheel down does the same.', () => app.runCommand('PAN')),
    btn('orbit', 'orbit', 'Orbit', 'Turns the drawing in 3D as you drag (3DORBIT).', () => app.runCommand('3DORBIT')), swap);
  const side = h('div', { class: 'vp-side' }, dial, bar);
  host.append(side);

  let last = '';
  return {
    update() {
      const now = app.look.now(), dialOn = app.look.shows('compass'), barOn = app.look.shows('navbar');
      const key = `${now.mode}|${now.yaw.toFixed(2)}|${now.pitch.toFixed(2)}|${dialOn}|${barOn}`;
      if (key === last) return;
      last = key;
      dial.hidden = !dialOn; bar.hidden = !barOn;
      setText(swap, now.mode === '3d' ? '2D' : '3D');
      setClass(dial, 'flat', now.pitch > 89.5);
      ring.setAttribute('transform', `rotate(${(-now.yaw).toFixed(2)} ${MID} ${MID})`);
      for (const l of letters) l.g.setAttribute('transform', `rotate(${now.yaw.toFixed(2)} ${l.x} ${l.y})`);
      // The disk lies on the ground: its height on the screen is what is left of it at this slant, and the post stands on it.
      const slant = (now.pitch * Math.PI) / 180;
      disk.setAttribute('ry', Math.max(0.8, 15 * Math.sin(slant)).toFixed(2));
      post.setAttribute('y2', (MID - 13 * Math.cos(slant)).toFixed(2));
    },
  };
}
