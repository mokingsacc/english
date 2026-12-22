// The External References palette (XREF, XR): the drawings attached under this design (app/bases.js), laid out as the CAD original's:
// a row a drawing with its status, how much is in it and when it was attached; Attach, Unload and Reload, Detach and Zoom on
// the bar and on a right click; and below, the layers of the one picked, each with its lamp.
//   const x = createXrefManager(app);   x.open()  x.close()  x.toggle()  x.update()
import { h, ico, setText } from './dom.js';
import { openMenu } from './menu.js';
import { floating } from './floating.js';
import { inkOf } from '../engine/import/sheet.js';
import { whole } from '../engine/format.js';
import { layerMatches } from './layer-manager.js';

export function createXrefManager(app) {
  let win = null, list = null, layers = null, foot = null, search = null, picked = null, shownKey = '';
  const B = () => app.bases, one = () => B().list().find((b) => b.id === picked) || null;

  const attach = () => app.runCommand('XATTACH');
  const load = (b) => { B().show(b.id, !b.on); app.echo(`${b.name} is ${b.on ? 'loaded' : 'unloaded: it stays attached and does not show'}.`, 'done'); };
  const detach = (b) => { B().detach(b.id); app.echo(`Detached ${b.name}. Your file is as it was.`, 'done'); };
  const zoom = (b) => { if (b.core) app.zoomBox(b.core, 28); };
  const needs = (run) => () => { const b = one(); if (b) run(b); else app.echo('Click a reference in the list first.', 'note'); };

  function menu(b, e) {
    e.preventDefault();
    picked = b.id;
    draw(true);
    openMenu([{ label: b.on ? 'Unload' : 'Reload', run: () => load(b) }, { label: 'Zoom to It', run: () => zoom(b) }, { sep: true }, { label: 'Detach', run: () => detach(b) }], e.clientX, e.clientY);
  }

  function row(b) {
    const r = h('div', { class: `xr-row${b.id === picked ? ' on' : ''}`, role: 'row', 'data-xref': b.name }, h('span', { class: 'ly-name' }, ico('xref', 16), h('span', { text: b.name })), h('span', { text: b.on ? 'Loaded' : 'Unloaded' }),
      h('span', { text: `${whole(b.index.n + b.sheet.texts.length)} objects` }), h('span', { text: new Date(b.added).toLocaleDateString() }));
    r.addEventListener('click', () => { picked = b.id; draw(true); });
    r.addEventListener('dblclick', () => zoom(b));
    r.addEventListener('contextmenu', (e) => menu(b, e));
    return r;
  }

  function layerRow(b, l) {
    const on = !b.off.has(l.name);
    const lamp = h('button', { type: 'button', class: 'ly-bulb', 'aria-pressed': String(on), 'aria-label': `${l.name} ${on ? 'on' : 'off'}`, 'data-layer': l.name }, ico(on ? 'bulbOn' : 'bulbOff', 16));
    lamp.addEventListener('click', () => B().showLayer(b.id, l.name, !on));
    return h('div', { class: `xr-layer${on ? '' : ' off'}`, role: 'row' }, lamp, h('span', { class: 'ly-swatch', style: { background: inkOf(l.color) } }), h('span', { class: 'ly-name', text: l.name }), h('span', { class: 'ly-what', text: whole(l.n) }));
  }

  function draw(force = false) {
    if (!win) return;
    const all = B().list();
    if (!all.some((b) => b.id === picked)) picked = all.length ? all[0].id : null;
    const key = `${B().version}|${picked}|${search.value}`;
    if (!force && key === shownKey) return;
    shownKey = key;
    const b = one(), top = layers.scrollTop;
    list.replaceChildren(...all.map(row));
    if (!all.length) list.append(h('p', { class: 'xr-none muted', text: 'No drawing is attached. Attach shows a DXF of yours under the design.' }));
    const shown = b ? b.sheet.layers.filter((l) => l.n && layerMatches(l.name, search.value)) : [];
    layers.replaceChildren(...shown.map((l) => layerRow(b, l)));
    layers.scrollTop = top;
    setText(foot, b ? `${whole(shown.filter((l) => !b.off.has(l.name)).length)} of ${whole(shown.length)} layers of ${b.name} show. It is kept on this computer only.` : 'What you attach is kept on this computer only.');
  }

  function open() {
    if (win) { draw(true); return; }
    const btn = (icon, tip, run) => { const b = h('button', { type: 'button', class: 'ly-tool', 'data-tip': tip, 'aria-label': tip }, ico(icon, 16)); b.addEventListener('click', run); return b; };
    win = floating(app, { title: 'External References', cls: 'xref-pal', keep: 'xref.at', at: { x: 90, y: 60 }, onClose: () => { win = null; shownKey = ''; } });
    search = h('input', { type: 'search', class: 'ly-search', placeholder: 'Search for layer', 'aria-label': 'Search for layer' });
    search.addEventListener('input', () => draw(true));
    list = h('div', { class: 'xr-list', role: 'grid', tabindex: '0', 'aria-label': 'References' });
    layers = h('div', { class: 'xr-layers', role: 'grid', 'aria-label': 'Layers' });
    foot = h('div', { class: 'ly-foot' });
    const all = (on) => needs((b) => B().showLayer(b.id, b.sheet.layers.filter((l) => layerMatches(l.name, search.value)).map((l) => l.name), on));
    win.el.append(h('div', { class: 'ly-bar' }, btn('attach', 'Attach', attach), btn('bulbOn', 'Unload or Reload', needs(load)), btn('zoomObject', 'Zoom to It', needs(zoom)), btn('layerDelete', 'Detach', needs(detach)), h('span', { class: 'ly-gap' })),
      h('div', { class: 'xr-row ly-headrow', role: 'row' }, ['Reference Name', 'Status', 'Size', 'Attached'].map((t) => h('span', { text: t }))), list,
      h('div', { class: 'ly-bar xr-bar' }, h('b', { text: 'Layers' }), h('span', { class: 'ly-gap' }), btn('layerOn', 'All Layers On', all(true)), btn('layerOff', 'All Layers Off', all(false)), search), layers, foot);
    win.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') win.close(); else if (e.key === 'Delete' && !e.target.matches('input')) needs(detach)(); e.stopPropagation(); });
    draw(true);
  }

  const close = () => { if (win) win.close(); };
  return { open, close, toggle: () => (win ? close() : open()), isOpen: () => !!win, update: () => draw() };
}
