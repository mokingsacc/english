// The Truck Turns tab of the Panorama window: which design vehicles are checked, then one row for each turn with how
// close its tires come to a curb, which curb, how far it runs onto the truck apron and how far its wheels are turned.
// Clicking a row shows that turn on the drawing (Ctrl adds more), and Drive runs the truck along it. The words, numbers
// and passes are the engine's (engine/roundabout/truck-turns.js); this only lays them out.
import { h, ico, setText, setAttr, setClass, keyed, STATUS_WORD } from './dom.js';
import { VEHICLES, resolveRules, turnKey, shownTurns } from '../engine/index.js';
import { TRUCKS } from '../draw/colors.js';
import { TRUCK_LAYERS } from '../draw/layer-view.js';

const RANK = { fail: 0, warn: 1, info: 2, pass: 3 };
const ft = (v, places = 1) => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(places)} ft` : '-');

export function createTrucksView(app, body) {
  const boxes = VEHICLES.map((v) => {
    const box = h('input', { type: 'checkbox', 'data-vehicle': v.id });
    box.addEventListener('change', () => {
      const rule = `truck.${v.id}`, was = resolveRules({}).get(rule) >= 0.5;
      app.change([app.op.setRule(rule, box.checked === was ? null : box.checked ? 1 : 0)]);
    });
    return { v, box, el: h('label', { class: 'tk-veh', 'data-tip': v.id, 'data-tip-text': `${v.what} It is checked through every turn when this is ticked.` }, box, h('span', { class: 'tk-dot', style: { background: TRUCKS[v.id] } }), h('span', { text: v.id })) };
  });
  const note = h('span', { class: 'tk-note' });
  const btn = (text, tip, run) => { const b = h('button', { type: 'button', class: 'tk-btn', 'data-tip': text, 'data-tip-text': tip, text }); b.addEventListener('click', run); return b; };
  const drive = btn('Drive', 'Runs the truck along the chosen turn, or the tightest one.', () => {
    const [t] = shownTurns(latest, app.store.get().turns);
    if (t) app.drive.start(t);
  });
  const tight = btn('Show tightest', 'Shows the tightest turn of each truck on the drawing.', () => show(null));
  const all = btn('Show all', 'Shows every turn on the drawing.', () => show(turnsOf(latest).map(turnKey)));
  const hide = btn('Hide', 'Takes the truck turns off the drawing (the layers FP-TRUCK and FP-TRUCK-BODY).', () => app.showLayers(TRUCK_LAYERS, false));
  const bar = h('div', { class: 'tk-bar' }, h('span', { class: 'tk-lab', text: 'Trucks checked' }), boxes.map((b) => b.el), h('span', { class: 'tk-gap' }), drive, tight, all, hide, note);
  const cols = ['', 'Truck', 'From', 'To', 'Turn', 'Closest tire', 'Nearest curb', 'Trailer on apron', 'Cab on apron', 'Wheels turned'];
  const head = h('div', { class: 'tk-row tk-head', role: 'row' }, cols.map((c) => h('span', { text: c })));
  const list = h('div', { class: 'tk-list', role: 'rowgroup' });
  const empty = h('div', { class: 'tk-empty', hidden: true });
  body.append(h('div', { class: 'tk-pane' }, bar, empty, h('div', { class: 'tk-table', role: 'grid', 'aria-label': 'Truck turns' }, head, list)));
  let latest = null, last = null;   // the answer whose turns are listed; the last one with turns: { id: the option's, result }

  const turnsOf = (result) => (result && result.trucks ? [...result.trucks.turns, ...result.trucks.lines] : []);
  function show(keys) {
    app.showLayers(TRUCK_LAYERS, true);
    app.store.set({ turns: keys }, 'turns');
  }
  function make(row) {
    const el = h('div', { class: 'tk-row', role: 'row', tabindex: '0' }, h('span', { class: 'ck-icon' }), cols.slice(1).map(() => h('span')));
    const pick = (add) => {
      const now = app.store.get().turns || [];
      const key = el.__key;
      show(add ? (now.includes(key) ? now.filter((k) => k !== key) : [...now, key]) : [key]);
    };
    el.addEventListener('click', (e) => pick(e.ctrlKey || e.metaKey || e.shiftKey));
    el.addEventListener('dblclick', () => { const t = turnsOf(latest).find((q) => turnKey(q) === el.__key); if (t) app.drive.start(t); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(false); });
    void row;
    return el;
  }
  function update(el, { t, nameOf }) {
    el.__key = turnKey(t);
    const [icon, ...cells] = el.children;
    if (icon.__n !== t.status) { icon.__n = t.status; icon.innerHTML = ''; icon.append(ico(t.status, 16)); icon.title = STATUS_WORD[t.status]; }
    const text = [t.vehicle, t.from ? nameOf(t.from) : 'Along its path', t.to ? nameOf(t.to) : '', t.object ? 'Drawn path' : { right: 'Right', through: 'Through', left: 'Left', uturn: 'U-turn' }[t.kind] || t.kind,
      t.gap === null ? '-' : t.gap < 0 ? `${(-t.gap).toFixed(1)} ft over` : ft(t.gap), t.curb ? t.curb.what.replace(/^the /, '') : '-', t.trailer > 0.05 ? ft(t.trailer) : 'None', t.cab > 0.05 ? ft(t.cab) : 'None',
      t.steer ? `${Math.round(t.steer)} degrees` : '-'];
    cells.forEach((c, i) => setText(c, text[i] ?? ''));
    cells[0].style.color = TRUCKS[t.vehicle] || '';
    setAttr(el, 'title', t.says);
    for (const s of Object.keys(RANK)) setClass(el, `st-${s}`, s === t.status);
  }

  return {
    update(st, option, now) {
      // The turns take a moment after each change: the last ones stay listed, dimmed, until the new ones are there.
      const busy = !!now && now.ok && !now.trucks, result = busy && last && last.id === option.id ? last.result : now;
      if (now && now.trucks) last = { id: option.id, result: now };
      latest = result;
      setClass(list, 'busy', busy);
      const rr = resolveRules(st.project.rules);
      for (const { v, box } of boxes) box.checked = rr.get(`truck.${v.id}`) >= 0.5;
      const T = result && result.trucks;
      const turns = turnsOf(result).slice().sort((a, b) => RANK[a.status] - RANK[b.status] || (a.gap ?? Infinity) - (b.gap ?? Infinity));
      const names = new Map((result && result.legs ? result.legs : []).map((L) => [L.id, L.name]));
      const words = !result || !result.ok ? 'The shape cannot be built, so there are no turns to steer.'
        : !T ? 'Steering the trucks through every turn...' : !T.vehicles.length ? 'No truck is ticked. Tick one to check it through every turn.' : '';
      empty.hidden = !words;
      setText(empty, words);
      const off = st.layersOff.includes('FP-TRUCK');
      const on = off ? new Set() : new Set(shownTurns(result, st.turns).map(turnKey));
      setText(note, !T || !turns.length ? '' : busy ? 'Steering the trucks through every turn...' : off ? 'Click a row to see it on the drawing.' : `${on.size} on the drawing. Ctrl+click adds another.`);
      for (const b of [drive, tight, all]) b.disabled = !turns.length || busy;
      hide.disabled = off;
      keyed(list, turns.map((t) => ({ t, nameOf: (id) => names.get(id) || id })), ({ t }) => turnKey(t), make, update);
      for (const el of list.children) setClass(el, 'on', on.has(el.__key));
    },
  };
}
