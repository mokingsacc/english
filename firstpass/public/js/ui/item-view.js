// The item view: the list under the Prospector tree, as in the CAD original, of what the branch picked there holds (the
// points with their number, easting, northing and elevation; the surfaces with their heights; an option's legs), one row
// each. A click selects that thing, a double click zooms to it, a right click gives its menu, and a click on a heading
// sorts by it. Only the rows in sight are in the page, so thousands of points stay quick.
//   const view = createItemView({ onPick(row), onOpen(row), onMenu(row, x, y) });
//   view.show({ key, columns: [{ label, width, right? }], rows: [{ key, cells: [words], values: [to sort by], picked? }] })
import { h, setText, setClass } from './dom.js';

const ROW = 21, SPARE = 3;

/** The rows in the order of one column: numbers by size, words by the alphabet with the numbers in them by size, blanks last. */
export function sortRows(rows, sort) {
  if (!sort) return rows;
  const { column, down } = sort, blank = (v) => v === null || v === undefined || v === '';
  const by = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' }));
  return rows.map((r, i) => [r.values[column], i, r]).sort(([a, i], [b, j]) => {
    if (blank(a) || blank(b)) return blank(a) && blank(b) ? i - j : blank(a) ? 1 : -1;
    return (down ? by(b, a) : by(a, b)) || i - j;
  }).map(([, , r]) => r);
}

export function createItemView({ onPick, onOpen, onMenu }) {
  const head = h('div', { class: 'iv-head', role: 'row' });
  const space = h('div', { class: 'iv-space' });
  const box = h('div', { class: 'iv-box', role: 'grid', 'aria-label': 'Items' }, head, space);
  const pool = [], sorts = new Map();
  let spec = null, rows = [];

  function build() {
    head.textContent = '';
    spec.columns.forEach((c, i) => {
      const sort = sorts.get(spec.key), mine = sort && sort.column === i;
      const b = h('button', { type: 'button', class: `iv-th${c.right ? ' right' : ''}`, role: 'columnheader', 'aria-sort': mine ? (sort.down ? 'descending' : 'ascending') : 'none' }, h('span', { text: c.label }));
      if (mine) b.append(h('i', { class: `iv-sort${sort.down ? ' down' : ''}` }));
      b.addEventListener('click', () => {
        const now = sorts.get(spec.key);
        sorts.set(spec.key, { column: i, down: !!(now && now.column === i && !now.down) });
        build(); fill();
      });
      head.append(b);
    });
    box.style.setProperty('--iv-cols', spec.columns.map((c) => `${c.width}px`).join(' '));
    box.style.setProperty('--iv-w', `${spec.columns.reduce((n, c) => n + c.width, 0)}px`);
    for (const r of pool.splice(0)) r.remove();
  }

  function rowEl() {
    const el = h('div', { class: 'iv-row', role: 'row' }, spec.columns.map((c) => h('span', { class: c.right ? 'right' : null, role: 'gridcell' })));
    el.addEventListener('click', () => el.__r && onPick(el.__r));
    el.addEventListener('dblclick', () => el.__r && onOpen(el.__r));
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (el.__r) onMenu(el.__r, e.clientX, e.clientY); });
    pool.push(el);
    space.append(el);
    return el;
  }

  /** Writes the rows in sight. */
  function draw() {
    if (!spec) return;
    const first = Math.max(0, Math.floor((box.scrollTop - 22) / ROW) - SPARE), many = Math.min(rows.length - first, Math.ceil(box.clientHeight / ROW) + 2 * SPARE);
    for (let i = 0; i < Math.max(many, pool.length); i++) {
      const r = i < many ? rows[first + i] : null, el = pool[i] || (r ? rowEl() : null);
      if (!el) continue;
      el.hidden = !r;
      el.__r = r;
      if (!r) continue;
      el.style.transform = `translateY(${(first + i) * ROW}px)`;
      setClass(el, 'picked', !!r.picked);
      r.cells.forEach((t, k) => setText(el.children[k], t));
    }
  }

  function fill() {
    rows = sortRows(spec.rows, sorts.get(spec.key));
    space.style.height = `${rows.length * ROW}px`;
    draw();
  }

  box.addEventListener('scroll', draw, { passive: true });

  return {
    el: box,
    draw,
    show(next) {
      const fresh = next && (!spec || spec.key !== next.key || spec.columns !== next.columns);
      spec = next;
      if (!spec) return;
      if (fresh) { build(); box.scrollTop = 0; box.scrollLeft = 0; }
      fill();
    },
  };
}
