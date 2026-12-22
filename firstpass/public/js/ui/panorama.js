// The Panorama window docked under the drawing: its name down a strip at the left with close and collapse, its tabs
// (Checks, Truck Turns, Impact, Profile, Compare) along its bottom edge as in the CAD original, and a grip on its top edge to resize it.
// Height and state are remembered on this browser; CHECK, TRUCKTURNS, IMPACT, COMPARE and PANORAMA (and the ribbon) open it again.
// A new tab is one row in TABS: its name, and the view that fills it (createView(app, body) -> { update(st, option, result) });
// told: the tab shows verdicts, so it gets the answer with the last ones while new ones are worked out (app/last-verdict.js).
// tall: a tab that needs more room than rows do (a drawing) opens at least this high while the window has it.
import { h, ico, setClass } from './dom.js';
import { prefs } from '../app/prefs.js';
import { CHECKS } from '../engine/index.js';
import { createChecksView } from './checks-view.js';
import { createTrucksView } from './trucks-view.js';
import { createCompareView } from './compare-view.js';
import { createImpactView } from './impact-view.js';
import { createSearchView } from './search-view.js';
import { createProfileView } from './profile-view.js';

export const PANO_TABS = [
  { id: 'checks', label: 'Checks', make: createChecksView, told: true },
  { id: 'trucks', label: 'Truck Turns', make: createTrucksView },
  { id: 'impact', label: 'Impact', make: createImpactView },
  { id: 'profile', label: 'Profile', make: createProfileView, told: true, tall: 300 },
  { id: 'search', label: 'Find a Design', make: createSearchView },
  { id: 'compare', label: 'Compare', make: createCompareView, told: true },
];
// Column heads (22 px), three rows (23 px each) and the tab strip (25 px).
export const FIRST_HEIGHT = 22 + 3 * 23 + 25;
/** The first height for a window this tall: whole rows only, so none is cut off at the bottom (Mo, 11 Nov 2026: "the
 * bottom bit just cuts off"), and never so many that the drawing is the smaller part; every check on a very tall one. */
export function firstHeight(windowH, rows = CHECKS.length) {
  const n = windowH >= 1250 ? rows : windowH >= 860 ? Math.min(rows, 8) : windowH >= 700 ? Math.min(rows, 5) : 3;
  return 22 + n * 23 + 25 + 2;
}

export function createPanorama(app, root) {
  const strip = h('div', { class: 'pano-strip' });
  const close = h('button', { type: 'button', class: 'pal-x', 'aria-label': 'Close Panorama', 'data-tip': 'Close Panorama', 'data-tip-text': 'Type PANORAMA, CHECK or COMPARE to open it again.' }, ico('close', 16));
  const fold = h('button', { type: 'button', class: 'pal-fold', 'aria-label': 'Collapse Panorama', 'data-tip': 'Collapse Panorama', 'data-tip-text': 'Shows only the tabs. Click a tab to open it again.' }, ico('caretDown', 16));
  strip.append(close, fold, h('span', { class: 'pal-title', text: 'PANORAMA' }));
  const grip = h('div', { class: 'pano-grip', 'aria-hidden': 'true' });
  const views = h('div', { class: 'pano-views' });
  const tabs = h('div', { class: 'pano-tabs', role: 'tablist' });
  const bodies = {}, tabBtns = {};
  for (const t of PANO_TABS) {
    bodies[t.id] = h('div', { class: 'pano-body', 'data-tab': t.id, hidden: true });
    views.append(bodies[t.id]);
    tabBtns[t.id] = h('button', { type: 'button', class: 'pano-tab', role: 'tab', 'data-tab': t.id, text: t.label });
    tabBtns[t.id].addEventListener('click', () => show(t.id));
    tabs.append(tabBtns[t.id]);
  }
  root.append(grip, strip, h('div', { class: 'pano-main' }, views, tabs));
  const made = Object.fromEntries(PANO_TABS.map((t) => [t.id, t.make(app, bodies[t.id])]));

  let tab = prefs.get('panorama.tab', 'checks');
  // First height: the column heads, every check row that fits the window (firstHeight) and the tabs.
  // Dragging the top edge sets her own height, remembered on this browser.
  let height = prefs.get('panorama.height', firstHeight(window.innerHeight));
  const setH = () => { const t = PANO_TABS.find((x) => x.id === tab); root.style.setProperty('--pano-h', `${t && t.tall ? Math.max(height, Math.min(t.tall, Math.round(window.innerHeight * 0.42))) : height}px`); };
  setH();
  const setState = (s) => {
    root.hidden = s === 'closed';
    setClass(root, 'collapsed', s === 'collapsed');
    prefs.set('panorama.state', s);
    app.layout();
    app.request('panels');
  };
  const state = () => (root.hidden ? 'closed' : root.classList.contains('collapsed') ? 'collapsed' : 'open');
  setState(prefs.get('panorama.state', 'open'));

  function show(id) {
    tab = bodies[id] ? id : 'checks';
    for (const t of PANO_TABS) { bodies[t.id].hidden = t.id !== tab; setClass(tabBtns[t.id], 'active', t.id === tab); }
    prefs.set('panorama.tab', tab);
    setH();
    if (state() !== 'open') setState('open'); else app.layout();
    app.request('panels');
  }
  show(tab);
  if (prefs.get('panorama.state', 'open') !== 'open') setState(prefs.get('panorama.state', 'open'));

  close.addEventListener('click', () => setState('closed'));
  fold.addEventListener('click', () => setState(state() === 'collapsed' ? 'open' : 'collapsed'));
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = root.getBoundingClientRect().height;
    const move = (ev) => { height = Math.max(70, Math.min(window.innerHeight * 0.6, Math.round(h0 - (ev.clientY - y0)))); setH(); app.layout(); };
    const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); prefs.set('panorama.height', height); };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
  });

  return {
    show,
    toggle: () => setState(state() === 'open' ? 'closed' : 'open'),
    view: (id) => made[id],
    state,
    update(st, current, result, told = result) {
      if (state() !== 'open') return;
      made[tab].update(st, current, PANO_TABS.find((t) => t.id === tab).told ? told : result);
    },
  };
}
