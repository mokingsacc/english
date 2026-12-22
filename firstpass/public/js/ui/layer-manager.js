// The Layer Properties Manager (LAYER, LA): a floating palette with every layer of the drawing, laid out as the CAD
// original's: the current layer in the title row, New, Delete and Set Current, a search box, and a row a layer with its
// Status (a tick on the current one), Name, On, Color, Linetype and Description. A click selects a row (Ctrl and Shift
// take more), a double click makes it current, F2 or a second click on the name renames, a click on a color opens Select
// Color, on a linetype its list; what is done to one selected row is done to all of them. The drawing's own layers
// (FP-CURB ...) can change color and linetype but not name. With no layer current, each new object goes on the layer
// its kind has. On and off is kept on this browser for each project; the rest is in the drawing.
//   const lm = createLayerManager(app);   lm.open()  lm.close()  lm.toggle()  lm.update(state)
import { h, ico, setText } from './dom.js';
import { openMenu } from './menu.js';
import { pickColor } from './color-dialog.js';
import { layersOf, colorHex, colorName, isBuiltIn, sameName, LINETYPES } from '../engine/layers.js';
import { prefs } from '../app/prefs.js';

const COLUMNS = ['Status', 'Name', 'On', 'Color', 'Linetype', 'Description'];
/** Layer1, Layer2 ...: the next name not in use, as the CAD original numbers them. */
export function nextLayerName(layers) {
  for (let n = 1; ; n++) { const name = `Layer${n}`; if (!layers.some((l) => sameName(l.name, name))) return name; }
}
/** Whether a layer's name answers what is typed in the search box: part of it, or a pattern with * and ?. */
export function layerMatches(name, text) {
  const t = String(text || '').trim();
  if (!t) return true;
  const re = t.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(/[*?]/.test(t) ? `^${re}$` : re, 'i').test(name);
}

export function createLayerManager(app) {
  let el = null, rows = null, title = null, foot = null, search = null, picked = [], anchor = null, shownKey = '', renaming = null;

  const list = () => layersOf(app.project());
  const shownList = () => list().filter((l) => layerMatches(l.name, search ? search.value : ''));
  const tell = (r) => { if (r && !r.ok) app.echo(r.error, 'error'); else if (r && r.summary) app.echo(r.summary, 'done'); return r; };
  const chosen = () => list().filter((l) => picked.some((n) => sameName(n, l.name)));
  /** The layers a click on one row's cell acts on: every selected one when that row is among them. */
  const actsOn = (l) => (picked.some((n) => sameName(n, l.name)) ? chosen() : [l]);

  function select(l, e) {
    const all = shownList();
    if (e && e.shiftKey && anchor) {
      const a = all.findIndex((x) => sameName(x.name, anchor)), b = all.findIndex((x) => sameName(x.name, l.name));
      picked = all.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.name);
    } else if (e && (e.ctrlKey || e.metaKey)) picked = picked.some((n) => sameName(n, l.name)) ? picked.filter((n) => !sameName(n, l.name)) : [...picked, l.name];
    else picked = [l.name];
    if (!e || !e.shiftKey) anchor = l.name;
    draw(true);
  }

  function setCurrent(name) {
    app.setCurrentLayer(name);
    app.echo(name ? `${name} is now the current layer.` : 'New objects now go on the layer of their own kind.', 'done');
  }

  function add() {
    // A new layer starts with the selected one's color and linetype, as in the CAD original.
    const from = chosen()[0];
    const name = nextLayerName(list());
    const r = tell(app.change([app.op.putLayer({ name, color: from ? from.color : 7, linetype: from ? from.linetype : 'Continuous' })]));
    if (!r.ok) return;
    if (search) search.value = '';
    picked = [name];
    renaming = name;
    draw(true);
  }

  function remove() {
    const mine = chosen();
    if (!mine.length) { app.echo('Click a layer in the list first.', 'note'); return; }
    for (const l of mine) {
      const cur = app.currentLayer();
      if (cur && sameName(cur, l.name)) { app.echo(`${l.name} was not deleted: it is the current layer.`, 'error'); continue; }
      tell(app.change([app.op.removeLayer(l.name)]));
    }
    draw(true);
  }

  function onOff(l) {
    const on = !app.layerView().on(l.name);
    app.showLayers(actsOn(l).map((x) => x.name), on);
    const cur = app.currentLayer();
    if (!on && cur && actsOn(l).some((x) => sameName(x.name, cur))) app.echo(`The current layer, ${cur}, is turned off.`, 'note');
  }

  async function color(l) {
    const targets = actsOn(l);
    const n = await pickColor(targets.length > 1 ? `${l.name} and ${targets.length - 1} more` : l.name, l.color);
    if (n) tell(app.change(targets.map((x) => app.op.putLayer({ name: x.name, color: n, linetype: x.linetype }))));
  }

  function linetype(l, at) {
    const r = at.getBoundingClientRect();
    openMenu(LINETYPES.map((t) => ({ label: t, checked: t === l.linetype, run: () => tell(app.change(actsOn(l).map((x) => app.op.putLayer({ name: x.name, color: x.color, linetype: t })))) })), r.left, r.bottom);
  }

  function rename(l, cell) {
    renaming = null;
    if (isBuiltIn(l.name)) { app.echo(`${l.name} is one of the drawing's own layers, so its name stays. Its color and linetype can change.`, 'note'); return; }
    const input = h('input', { type: 'text', value: l.name, 'aria-label': 'Layer name', maxlength: 60 });
    cell.textContent = '';
    cell.append(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      if (save && name && name !== l.name) {
        const cur = app.currentLayer(), off = !app.layerView().on(l.name);
        const r = tell(app.change([app.op.renameLayer(l.name, name)]));
        if (r.ok) {
          picked = [name];
          if (cur && sameName(cur, l.name)) app.setCurrentLayer(name);
          if (off) { app.showLayers([l.name], true); app.showLayers([name], false); }
        }
      }
      draw(true);
    };
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
    input.addEventListener('blur', () => finish(true));
  }

  function menu(l, e) {
    e.preventDefault();
    if (!picked.some((n) => sameName(n, l.name))) select(l, null);
    openMenu([
      { label: 'Set Current', run: () => setCurrent(l.name) },
      { label: 'New Layer', run: add },
      { label: 'Rename Layer', hint: 'F2', disabled: isBuiltIn(l.name), run: () => { renaming = l.name; draw(true); } },
      { label: 'Delete Layer', run: remove },
      { sep: true },
      { label: 'New Objects by Object Type', checked: !app.currentLayer(), run: () => setCurrent(null) },
      { sep: true },
      { label: 'Select All', run: () => { picked = shownList().map((x) => x.name); draw(true); } },
      { label: 'Clear All', run: () => { picked = []; draw(true); } },
    ], e.clientX, e.clientY);
  }

  function row(l, lv, cur) {
    const on = lv.on(l.name);
    const isCur = !!cur && sameName(cur, l.name);
    const name = h('span', { class: 'ly-name', text: l.name });
    const cells = [
      h('span', { class: 'ly-status' }, isCur ? ico('tick', 16) : null),
      name,
      h('button', { type: 'button', class: 'ly-bulb', 'aria-pressed': String(on), 'aria-label': `${l.name} ${on ? 'on' : 'off'}`, 'data-layer': l.name }, ico(on ? 'bulbOn' : 'bulbOff', 16)),
      h('button', { type: 'button', class: 'ly-color', 'aria-label': `Color of ${l.name}` }, h('span', { class: 'ly-swatch', style: { background: colorHex(l.color) } }), h('span', { text: colorName(l.color) })),
      h('button', { type: 'button', class: 'ly-type', 'aria-label': `Linetype of ${l.name}`, text: l.linetype }),
      h('span', { class: 'ly-what', text: l.what || '' }),
    ];
    const r = h('div', { class: `ly-row${on ? '' : ' off'}${picked.some((n) => sameName(n, l.name)) ? ' on' : ''}${isCur ? ' current' : ''}`, role: 'row', 'data-name': l.name }, cells);
    r.addEventListener('click', (e) => { if (!e.target.closest('button, input')) select(l, e); });
    r.addEventListener('dblclick', (e) => { if (!e.target.closest('button, input')) setCurrent(l.name); });
    r.addEventListener('contextmenu', (e) => menu(l, e));
    cells[2].addEventListener('click', () => onOff(l));
    cells[3].addEventListener('click', () => color(l));
    cells[4].addEventListener('click', () => linetype(l, cells[4]));
    if (renaming && sameName(renaming, l.name)) queueMicrotask(() => rename(l, name));
    return r;
  }

  function draw(force = false) {
    if (!el || (rows.querySelector('input') && !force)) return;
    const st = app.store.get(), lv = app.layerView(), cur = app.currentLayer();
    const key = `${lv.key}|${cur}|${search.value}|${picked.join(',')}`;
    if (!force && key === shownKey) return;
    shownKey = key;
    setText(title, `Current layer: ${cur || 'by object type'}`);
    const all = layersOf(st.project), show = shownList();
    rows.textContent = '';
    for (const l of show) rows.append(row(l, lv, cur));
    setText(foot, `All: ${show.length} layers displayed of ${all.length} total layers`);
  }

  function open() {
    if (el) { draw(true); return; }
    const btn = (icon, tip, key, run) => { const b = h('button', { type: 'button', class: 'ly-tool', 'data-tip': `${tip} (${key})`, 'aria-label': tip }, ico(icon, 16)); b.addEventListener('click', run); return b; };
    const x = h('button', { type: 'button', class: 'dlg-x', 'aria-label': 'Close' }, ico('close', 16));
    x.addEventListener('click', close);
    title = h('span', { class: 'ly-current' });
    search = h('input', { type: 'search', class: 'ly-search', placeholder: 'Search for layer', 'aria-label': 'Search for layer' });
    search.addEventListener('input', () => draw(true));
    rows = h('div', { class: 'ly-rows', role: 'grid', tabindex: '0' });
    foot = h('div', { class: 'ly-foot' });
    const head = h('div', { class: 'fl-head' }, h('span', { text: 'Layer Properties Manager' }), x);
    el = h('div', { class: 'floating layers-pal', role: 'dialog', 'aria-label': 'Layer Properties Manager' }, head,
      h('div', { class: 'ly-bar' }, title, h('span', { class: 'ly-gap' }),
        btn('layerNew', 'New Layer', 'Alt+N', add), btn('layerDelete', 'Delete Layer', 'Alt+D', remove),
        btn('tick', 'Set Current', 'Alt+C', () => { const l = chosen()[0]; if (l) setCurrent(l.name); else app.echo('Click a layer in the list first.', 'note'); }), search),
      h('div', { class: 'ly-row ly-headrow', role: 'row' }, COLUMNS.map((c) => h('span', { text: c }))), rows, foot);
    document.body.append(el);
    place(head);
    el.addEventListener('keydown', keys);
    draw(true);
    rows.focus({ preventScroll: true });
  }

  /** Where it was left on this browser, kept on the screen; its title bar drags it. */
  function place(head) {
    const vp = app.viewportRect(), at = prefs.get('layers.at', null) || { x: vp.left + 60, y: vp.top + 40 };
    const put = (p) => { p.x = Math.max(0, Math.min(window.innerWidth - 120, p.x)); p.y = Math.max(0, Math.min(window.innerHeight - 40, p.y)); el.style.left = `${Math.round(p.x)}px`; el.style.top = `${Math.round(p.y)}px`; return p; };
    let p = put({ x: at.x, y: at.y });
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      head.setPointerCapture(e.pointerId);
      const move = (m) => { p = put({ x: m.clientX - dx, y: m.clientY - dy }); };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); prefs.set('layers.at', p); };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
    });
  }

  function keys(e) {
    if (e.target.tagName === 'INPUT') { if (e.key !== 'Escape') { e.stopPropagation(); return; } }
    const k = e.key.toLowerCase();
    const act = e.altKey && k === 'n' ? add : e.altKey && k === 'd' ? remove : e.key === 'Delete' ? remove
      : e.altKey && k === 'c' ? () => { const l = chosen()[0]; if (l) setCurrent(l.name); }
        : e.key === 'F2' ? () => { const l = chosen()[0]; if (l) { renaming = l.name; draw(true); } }
          : e.key === 'Escape' ? close : (e.ctrlKey || e.metaKey) && k === 'a' ? () => { picked = shownList().map((x) => x.name); draw(true); }
            : e.key === 'ArrowDown' || e.key === 'ArrowUp' ? () => step(e.key === 'ArrowDown' ? 1 : -1) : null;
    if (act) { e.preventDefault(); act(); }
    e.stopPropagation();
  }
  function step(d) {
    const all = shownList();
    const i = all.findIndex((l) => picked.length && sameName(l.name, picked[picked.length - 1]));
    const l = all[Math.max(0, Math.min(all.length - 1, i + d))];
    if (l) { select(l, null); const r = rows.querySelector('.ly-row.on'); if (r) r.scrollIntoView({ block: 'nearest' }); }
  }

  function close() { if (el) { el.remove(); el = null; shownKey = ''; renaming = null; } }

  return { open, close, toggle: () => (el ? close() : open()), isOpen: () => !!el, update: () => draw() };
}
