// The layer list on the Home tab's Layers panel, as the CAD original's: closed, it shows the layer of what is selected,
// or the current layer when nothing is; open, every layer with its light bulb (a click turns it on or off and the list
// stays open), its color and its name. A click on a name moves the selected objects to that layer, or makes it current
// when nothing is selected. "By object type" is the start: each new object goes on the layer its kind has.
//   const lc = createLayerCombo(app);  panel.append(lc.el);  lc.update(state)
import { h, ico, setText } from './dom.js';
import { layersOf, layerOf, layerNamed, colorHex, sameName } from '../engine/layers.js';
import { selectedObjects } from '../app/selection.js';

export const BY_TYPE = 'By object type';

/** What the closed list shows: { name, color, varies } for the selection, or the current layer. Pure. */
export function comboShows(project, objects, current) {
  if (!objects.length) { const l = current && layerNamed(project, current); return l ? { name: l.name, color: l.color } : { name: BY_TYPE, color: null }; }
  const names = [...new Set(objects.map((o) => layerOf(o)))];
  if (names.length > 1) return { name: '*VARIES*', color: null, varies: true };
  const l = layerNamed(project, names[0]);
  return { name: names[0], color: l ? l.color : null };
}

export function createLayerCombo(app) {
  const bulb = h('span', { class: 'lc-bulb' }), swatch = h('span', { class: 'ly-swatch' }), name = h('span', { class: 'lc-name' });
  const face = h('button', { type: 'button', class: 'lc-face', 'aria-haspopup': 'listbox', 'data-tip': 'Layer', 'data-tip-text': 'The layer of what is selected, or the current layer. Pick another to move the selection to it, or to make it current.' },
    bulb, swatch, name, ico('caretDown', 16));
  const el = h('div', { class: 'lc' }, face);
  let list = null, last = '';

  const close = () => {
    if (!list) return;
    list.remove();
    list = null;
    document.removeEventListener('pointerdown', away, true);
    document.removeEventListener('keydown', keys, true);
  };
  const away = (e) => { if (!list.contains(e.target) && !el.contains(e.target)) close(); };
  const keys = (e) => {
    if (e.key === 'Escape') { close(); e.stopPropagation(); e.preventDefault(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...list.querySelectorAll('.lc-pick')], i = all.indexOf(document.activeElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
    e.preventDefault();
  };

  function choose(layer) {
    const mine = selectedObjects(app.store.get());
    close();
    if (mine.length && layer) {
      const moved = mine.filter((o) => !sameName(layerOf(o), layer));
      if (moved.length) {
        const r = app.changeAll(moved.map((o) => app.op.setObject(o.id, 'layer', layer)), `Moved ${moved.length === 1 ? moved[0].name : `${moved.length} objects`} to layer ${layer}`);
        if (r && !r.ok) app.echo(r.error, 'error'); else if (r && r.summary) app.echo(r.summary, 'done');
      }
    } else if (!mine.length) {
      app.setCurrentLayer(layer);
      app.echo(layer ? `${layer} is now the current layer.` : 'New objects now go on the layer of their own kind.', 'done');
    }
    app.focusDrawing();
  }

  function draw() {
    const lv = app.layerView(), mine = selectedObjects(app.store.get());
    const row = (l) => {
      const on = lv.on(l.name);
      const light = h('button', { type: 'button', class: 'lc-light', 'aria-label': `${l.name} ${on ? 'on' : 'off'}`, 'aria-pressed': String(on) }, ico(on ? 'bulbOn' : 'bulbOff', 16));
      light.addEventListener('click', () => { app.showLayers([l.name], !on); draw(); });
      const pick = h('button', { type: 'button', class: 'lc-pick', role: 'option' }, h('span', { class: 'ly-swatch', style: { background: colorHex(l.color) } }), h('span', { text: l.name }));
      pick.addEventListener('click', () => choose(l.name));
      return h('div', { class: 'lc-row' }, light, pick);
    };
    const type = h('button', { type: 'button', class: 'lc-pick', role: 'option' }, h('span', { text: BY_TYPE }));
    type.addEventListener('click', () => choose(null));
    const top = list.scrollTop;
    list.replaceChildren(...(mine.length ? [] : [h('div', { class: 'lc-row' }, h('span', { class: 'lc-light' }), type)]), ...layersOf(app.project()).map(row));
    list.scrollTop = top;
  }

  face.addEventListener('click', () => {
    if (list) { close(); return; }
    list = h('div', { class: 'lc-list', role: 'listbox', 'aria-label': 'Layers' });
    document.body.append(list);
    draw();
    const r = face.getBoundingClientRect();
    list.style.left = `${r.left}px`;
    list.style.top = `${r.bottom + 1}px`;
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', keys, true);
  });

  return {
    el,
    update(st) {
      const shows = comboShows(st.project, selectedObjects(st), app.currentLayer());
      const on = shows.varies || !shows.color ? null : app.layerView().on(shows.name);
      const key = `${shows.name}|${shows.color}|${on}`;
      if (key === last) return;
      last = key;
      setText(name, shows.name);
      face.title = '';
      swatch.style.background = shows.color ? colorHex(shows.color) : 'transparent';
      swatch.hidden = !shows.color;
      bulb.replaceChildren(...(on === null ? [] : [ico(on ? 'bulbOn' : 'bulbOff', 16)]));
    },
  };
}
