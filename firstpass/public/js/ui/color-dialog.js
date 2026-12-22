// Select Color: the CAD index colors as a table to pick from (the 24 hues in ten shades each, the nine standard colors,
// the grays) and a field that takes a name or a number, as the CAD original's index tab gives them.
//   const n = await pickColor('C-ROAD', 7);   -> 1 to 255, or null when it was put away
import { h } from './dom.js';
import { modal, field } from './modal.js';
import { colorHex, colorName, parseColor } from '../engine/layers.js';

const HUES = Array.from({ length: 24 }, (_, i) => 10 * (i + 1));
const SHADE_ROWS = [8, 6, 4, 2, 0, 1, 3, 5, 7, 9];

export function pickColor(what, current) {
  return new Promise((resolve) => {
    let chosen = null;
    const w = modal('Select Color', 'colors', { onClose: () => resolve(chosen) });
    const input = h('input', { type: 'text', value: colorName(current), 'aria-label': 'Color' });
    const swatch = h('span', { class: 'ly-swatch big', style: { background: colorHex(current) } });
    const cell = (n) => {
      const b = h('button', { type: 'button', class: `cl-cell${n === current ? ' on' : ''}`, style: { background: colorHex(n) }, title: `Index color ${n}`, 'aria-label': `Index color ${n}`, 'data-color': n });
      b.addEventListener('click', () => { input.value = colorName(n); show(); });
      b.addEventListener('dblclick', () => { input.value = colorName(n); done(); });
      return b;
    };
    const show = () => { const n = parseColor(input.value); swatch.style.background = n ? colorHex(n) : 'transparent'; };
    const done = () => {
      const n = parseColor(input.value);
      if (!n) { problem.textContent = 'Type a color number from 1 to 255, or red, yellow, green, cyan, blue, magenta or white.'; return; }
      chosen = n;
      w.close();
    };
    const problem = h('p', { class: 'dlg-problem', role: 'alert' });
    input.addEventListener('input', show);
    w.body.append(
      h('p', { class: 'muted', text: `Layer ${what}` }),
      h('div', { class: 'cl-grid' }, SHADE_ROWS.flatMap((s) => HUES.map((q) => cell(q + s)))),
      h('div', { class: 'cl-grid nine' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map(cell)),
      h('div', { class: 'cl-grid nine' }, [250, 251, 252, 253, 254, 255].map(cell)),
      field('Color', h('span', { class: 'cl-pick' }, input, swatch)), problem,
    );
    w.button('OK', done, { go: true });
    w.button('Cancel');
    input.focus();
    input.select();
  });
}
