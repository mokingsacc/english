// A small window over the page: a title bar with a close button, a body and a foot for its buttons. Enter in a field and
// the button marked go both answer it; Esc and the close button put it away. The keys typed in it stay in it.
//   const w = modal('Create Surface');  w.body.append(...);  const go = w.button('OK', () => {...}, { go: true });
//   field(label, control, help?) -> one labeled row for the body
import { h, ico } from './dom.js';

export function modal(title, cls = '', { onClose = () => {} } = {}) {
  const dlg = h('dialog', { class: `dlg ${cls}`, 'aria-label': title });
  const close = h('button', { type: 'button', class: 'dlg-x', 'aria-label': 'Close' }, ico('close', 16));
  const body = h('div', { class: 'dlg-body' });
  const foot = h('div', { class: 'dlg-foot' });
  dlg.append(h('div', { class: 'dlg-head' }, h('h2', { text: title }), close), body, foot);
  close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => { dlg.remove(); onClose(); });
  dlg.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Enter' || e.defaultPrevented || !e.target.matches('input, select')) return;
    const go = foot.querySelector('.btn.go');
    if (go && !go.disabled) { e.preventDefault(); go.click(); }
  });
  document.body.append(dlg);
  dlg.showModal();
  return {
    dlg, body, foot,
    close: () => dlg.close(),
    button(label, run = () => dlg.close(), { go = false } = {}) {
      const b = h('button', { type: 'button', class: `btn${go ? ' go' : ''}`, text: label });
      b.addEventListener('click', run);
      foot.append(b);
      return b;
    },
  };
}

/** One labeled row: the label, the control, and a line of help under it when there is one. */
export function field(label, control, help = '') {
  return h('label', { class: 'dlg-field' }, h('span', { class: 'dlg-label', text: label }), control, help ? h('span', { class: 'dlg-help', text: help }) : null);
}
