// The status bar along the very bottom, laid out as the CAD original's: the Model tab at the left; then, at the right, the
// cursor's coordinates (easting, northing, elevation, four decimals, in a width that never changes, so nothing jumps),
// MODEL, the drawing aids with their lists (grid F7, snap F9, dynamic input F12, ortho F8, polar F10, object snap F3), what
// is shown that is no layer (the photo, contours, surface triangles), the coordinate zone, one quiet line about the
// aerial photo, whether her work is saved, and Check myself. A new toggle: one row in TOGGLES and its flag in store.js.
import { h, ico, setText, setClass, setAttr } from './dom.js';
import { openMenu } from './menu.js';
import { DISPLAY } from '../draw/colors.js';
import { zoneCode, zoneText } from '../app/sample.js';
import { SNAP_MODES } from '../app/snaps.js';
import { POLAR_STEPS, polarStep, snapSpacing } from './viewport.js';
import { prefs } from '../app/prefs.js';

export const TOGGLES = [
  { key: 'grid', icon: 'grid', label: 'Display drawing grid', key2: 'F7', text: 'Shows a grid of lines in feet behind the drawing.' },
  { key: 'snap', icon: 'snap', label: 'Snap mode', key2: 'F9', text: 'Holds picked points to even steps of feet.', list: 'snap' },
  { key: 'dyn', icon: 'dyn', label: 'Dynamic input', key2: 'F12', text: 'Shows the prompt and its values by the cursor, where you can type them.' },
  { key: 'ortho', icon: 'ortho', label: 'Restrict cursor orthogonally', key2: 'F8', text: 'Holds the next point straight across or straight up from the last one.' },
  { key: 'polar', icon: 'polar', label: 'Restrict cursor to specified angles', key2: 'F10', text: 'Shows a line when the next point is near one of the angles chosen here.', list: 'polar' },
  { key: 'osnap', icon: 'osnap', label: 'Snap cursor to 2D reference points', key2: 'F3', text: 'Catches the ends, middles, centers and crossings of what is drawn.', list: 'osnap' },
];

const fmt = (v) => (Number.isFinite(v) ? v : 0).toFixed(4);
/** Every multiple of a polar step below a full turn, as its list shows them: "90, 180, 270, 360...". */
const polarLabel = (s) => `${[1, 2, 3, 4].map((n) => String(Math.round(n * s * 10) / 10)).join(', ')}...`;

export function createStatusbar(app, root) {
  const tab = h('button', { type: 'button', class: 'sb-tab active', text: 'Model', 'data-tip': 'Model', 'data-tip-text': 'The drawing, in real feet.' });
  tab.addEventListener('click', () => app.focusDrawing());
  const coords = h('div', { class: 'sb-coords', 'data-tip': 'Coordinates', 'data-tip-text': 'Easting, northing and elevation of the cursor, in state plane feet.' });
  const model = h('button', { type: 'button', class: 'sb-model', text: 'MODEL', 'data-tip': 'Model space', 'data-tip-text': 'You are drawing in model space, in real feet.' });
  const toggles = h('div', { class: 'sb-toggles' });

  const LISTS = {
    snap: () => [{ label: `Snap to ${snapSpacing()} ft`, checked: app.store.get().toggles.snap, run: () => app.toggle('snap') }, { sep: true }, { label: 'Snap Settings...', run: () => app.runCommand('DSETTINGS') }],
    polar: () => [...POLAR_STEPS.map((s) => ({ label: polarLabel(s), checked: s === polarStep(), run: () => { prefs.set('polar.step', s); app.echo(`Polar tracking at every ${s} degrees.`, 'note'); if (!app.store.get().toggles.polar) app.toggle('polar'); } })), { sep: true }, { label: 'Tracking Settings...', run: () => app.runCommand('DSETTINGS') }],
    osnap: () => { const on = app.snapModes(); return [...SNAP_MODES.map((m) => ({ label: m.label, checked: on.includes(m.id), run: () => app.setSnapModes(on.includes(m.id) ? on.filter((x) => x !== m.id) : [...on, m.id]) })), { sep: true }, { label: 'Object Snap Settings...', run: () => app.runCommand('OSNAP') }]; },
    display: () => DISPLAY.map((d) => ({ label: d.label, checked: !!app.store.get().display[d.key], run: () => app.toggleDisplay(d.key) })),
  };
  const openList = (id, at) => { const r = at.getBoundingClientRect(); const items = LISTS[id](); openMenu(items, r.left, r.top - 8 - items.length * 24); };
  const caret = (id, what) => { const c = h('button', { type: 'button', class: 'sb-caret', 'aria-label': `${what} list`, 'aria-haspopup': 'menu' }, ico('caretUp', 16)); c.addEventListener('click', () => openList(id, c)); return c; };

  const btns = {};
  for (const t of TOGGLES) {
    const b = h('button', { type: 'button', class: 'sb-tog', 'aria-pressed': 'false', 'aria-label': t.label, 'data-tip': `${t.label} (${t.key2})`, 'data-tip-text': t.text }, ico(t.icon, 16));
    b.addEventListener('click', () => app.toggle(t.key));
    if (t.list) b.addEventListener('contextmenu', (e) => { e.preventDefault(); openList(t.list, b); });
    btns[t.key] = b;
    toggles.append(b);
    if (t.list) toggles.append(caret(t.list, t.label));
  }
  const show = h('button', { type: 'button', class: 'sb-tog', 'aria-label': 'Show or hide', 'aria-haspopup': 'menu', 'data-tip': 'Show or hide', 'data-tip-text': 'The aerial photo, the contours and the triangles of surfaces. LAYER turns layers on and off.' }, ico('photo', 16));
  show.addEventListener('click', () => openList('display', show));
  toggles.append(show);

  const zone = h('div', { class: 'sb-zone', 'data-tip': 'Coordinate system' });
  const photo = h('div', { class: 'sb-photo' });
  const net = h('div', { class: 'sb-net', role: 'status' }, h('span', { class: 'dot' }), h('span', { class: 'sb-net-text' }));
  const self = h('button', { type: 'button', class: 'sb-self', 'data-tip': 'Check myself', 'data-tip-text': 'Checks the server, the connector, the maths, the export, the photos, the 3D view and the speed of this machine.' }, ico('selfcheck', 16), h('span', { text: 'Check myself' }));
  self.addEventListener('click', () => app.runCommand('CHECKMYSELF'));
  root.append(tab, photo, h('div', { class: 'sb-fill' }), coords, model, toggles, h('div', { class: 'sb-sep' }), zone, net, self);
  const netText = net.querySelector('.sb-net-text');
  let last = '0.0000, 0.0000, 0.0000';

  return {
    update(st, cursor) {
      // Off the drawing the last place stays, as in the CAD original. Over a surface in 3D, or on a snapped point, the
      // third number is its elevation.
      if (cursor) last = `${fmt(cursor.x)}, ${fmt(cursor.y)}, ${fmt(cursor.z ?? (cursor.snap ? cursor.snap.z : 0))}`;
      setText(coords, last);
      for (const t of TOGGLES) {
        setClass(btns[t.key], 'on', !!st.toggles[t.key]);
        setAttr(btns[t.key], 'aria-pressed', st.toggles[t.key] ? 'true' : 'false');
      }
      if (st.project) { setText(zone, zoneCode(st.project.epsg)); setAttr(zone, 'data-tip-text', zoneText(st.project.epsg)); }
      setText(photo, st.photo.text || '');
      setText(netText, st.net.text);
      if (net.dataset.state !== st.net.state) net.dataset.state = st.net.state;
    },
  };
}
