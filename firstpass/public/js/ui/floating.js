// A palette that floats over the page (the Layer Properties Manager, External References): its title bar drags it, and where it was
// left is remembered on this browser. The keys pressed in it stay in it.
//   const f = floating(app, { title, cls, keep: 'layers.at', onClose });   f.el.append(...)   f.close()
import { h, ico } from './dom.js';
import { prefs } from '../app/prefs.js';

export function floating(app, { title, cls = '', keep, onClose = () => {}, at = { x: 60, y: 40 } }) {
  const x = h('button', { type: 'button', class: 'dlg-x', 'aria-label': 'Close' }, ico('close', 16));
  const head = h('div', { class: 'fl-head' }, h('span', { text: title }), x);
  const el = h('div', { class: `floating ${cls}`, role: 'dialog', 'aria-label': title }, head);
  document.body.append(el);
  const close = () => { if (!el.isConnected) return; el.remove(); onClose(); };
  x.addEventListener('click', close);

  const vp = app.viewportRect(), kept = prefs.get(keep, null) || { x: vp.left + at.x, y: vp.top + at.y };
  const put = (p) => { p.x = Math.max(0, Math.min(window.innerWidth - 120, p.x)); p.y = Math.max(0, Math.min(window.innerHeight - 40, p.y)); el.style.left = `${Math.round(p.x)}px`; el.style.top = `${Math.round(p.y)}px`; return p; };
  let p = put({ x: kept.x, y: kept.y });
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    head.setPointerCapture(e.pointerId);
    const move = (m) => { p = put({ x: m.clientX - dx, y: m.clientY - dy }); };
    const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); prefs.set(keep, p); };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', up);
  });
  return { el, close };
}
