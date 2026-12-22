// Settings, the Toolspace's second tab: at the top, two choices kept on this computer (what scrolling on the drawing
// does, and the units the DXF is marked in); then every design limit from the engine's rules table (label, value, unit,
// where it comes from), grouped, editable in place for this project through the set_rule op. A value changed for this
// project shows in bold with a button to put the standard one back. The pane at the bottom shows the chosen row's
// source. A switch (which trucks are checked) is a check box. New rules appear by themselves; a new group is one row in
// GROUPS; a new choice on this computer is one row in CHOICES. A click on a group's name folds it.
import { RULES, METHOD, ruleValue } from '../engine/index.js';
import { h, ico, setText, setClass, keyed } from './dom.js';
import { prefs } from '../app/prefs.js';

export const CHOICES = [
  { key: 'scroll', label: 'Scrolling on the drawing', def: 'auto',
    tip: 'Auto zooms with a mouse wheel and pans with two fingers on a trackpad. Choose Zoom or Pan if it guesses wrong. A pinch, or Ctrl with the wheel, always zooms.',
    options: [['auto', 'Auto'], ['zoom', 'Zoom'], ['pan', 'Pan']] },
  { key: 'dxf.units', label: 'DXF units', def: 'survey',
    tip: 'The units the exported drawing is marked in. Pick the units your CAD drawing is set to, so it inserts at scale 1. The coordinates are the same either way.',
    options: [['survey', 'US survey feet'], ['international', 'International feet']] },
];

const GROUPS = [['speed.', 'Speeds'], ['angle.', 'Entry and view angles'], ['truck.', 'Truck turns'], ['cross.', 'Crosswalks'],
  ['splitter.', 'Splitter islands'], ['row.', 'Right of way'], ['grade.', 'Grading'], ['fp.', 'Fastest paths'], ['sight.ssd.', 'Stopping sight distance'],
  ['sight.isd.', 'Intersection sight distance'], ['units.', 'Units']];
const OTHER = 'Other', HOW = 'How First Pass works things out';
const groupOf = (r) => (r.source === METHOD ? HOW : (GROUPS.find(([p]) => r.id.startsWith(p)) || [null, OTHER])[1]);
const isSwitch = (r) => r.unit === 'switch';
const spoken = (r, v) => { const t = ruleValue(r, v); return isSwitch(r) ? t : t.trim(); };

export function createSettings(app, body) {
  const list = h('div', { class: 'rules', role: 'grid', 'aria-label': 'Design limits' });
  const detail = h('div', { class: 'rule-detail' });
  const mine = h('div', { class: 'pref-list' }, h('div', { class: 'rule-group', text: 'On this computer' }));
  for (const c of CHOICES) {
    const sel = h('select', { class: 'pref-sel', 'aria-label': c.label, 'data-pref': c.key });
    for (const [v, t] of c.options) sel.append(h('option', { value: v, text: t }));
    sel.value = c.options.some(([v]) => v === prefs.get(c.key, c.def)) ? prefs.get(c.key, c.def) : c.def;
    sel.addEventListener('change', () => { prefs.set(c.key, sel.value); app.echo(`${c.label}: ${sel.selectedOptions[0].textContent}.`, 'note'); });
    sel.addEventListener('keydown', (e) => e.stopPropagation());
    mine.append(h('label', { class: 'pref', 'data-tip': c.label, 'data-tip-text': c.tip }, h('span', { class: 'rule-label', text: c.label }), sel));
  }
  body.append(mine, h('div', { class: 'rules-head' }, h('span', { text: 'Design limits for this project' })), list, detail);
  let chosen = null;
  const folded = new Set(prefs.get('settings.folded', [HOW]));

  const groups = [...GROUPS.map(([, name]) => name), OTHER, HOW].map((name) => ({ name, rules: RULES.filter((r) => groupOf(r) === name) })).filter((g) => g.rules.length);
  const itemsNow = () => groups.flatMap((g) => [{ key: `g:${g.name}`, group: g.name }, ...(folded.has(g.name) ? [] : g.rules.map((r) => ({ key: r.id, rule: r })))]);

  const change = (r, v) => {
    const res = app.change([app.op.setRule(r.id, v === null || v === r.value ? null : v)]);
    if (res && !res.ok) app.echo(res.error, 'error');
  };

  function make(it) {
    if (it.group) {
      const caret = h('span', { class: 'rule-caret' });
      const row = h('button', { type: 'button', class: 'rule-group', 'aria-expanded': 'true' }, caret, h('span', { text: it.group }));
      row.__caret = caret;
      row.addEventListener('click', () => { if (!folded.delete(it.group)) folded.add(it.group); prefs.set('settings.folded', [...folded]); fill(); });
      return row;
    }
    const r = it.rule;
    const row = h('div', { class: 'rule', role: 'row', 'data-rule': r.id, 'data-tip': r.label, 'data-tip-text': `Standard value ${spoken(r, r.value)}.`, 'data-tip-more': `Source: ${r.source}` },
      h('span', { class: 'rule-label', text: r.label }));
    row.addEventListener('click', () => { chosen = r.id; showDetail(); });
    if (isSwitch(r)) {
      const box = h('input', { type: 'checkbox', class: 'rule-box', 'aria-label': r.label });
      box.addEventListener('change', () => change(r, box.checked ? 1 : 0));
      row.__box = box;
      row.append(box);
      return row;
    }
    const val = h('button', { type: 'button', class: 'rule-val', 'aria-label': `${r.label}, value` });
    row.append(val, h('span', { class: 'rule-unit', text: r.unit }));
    row.__val = val;
    val.addEventListener('click', (e) => { e.stopPropagation(); chosen = r.id; showDetail(); edit(r, val); });
    return row;
  }

  function edit(r, val) {
    if (val.querySelector('input')) return;
    const cur = valueOf(r);
    const input = h('input', { type: 'text', class: 'rule-input', value: String(cur), 'aria-label': r.label });
    val.textContent = ''; val.__t = undefined;
    val.append(input);
    input.focus(); input.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const t = input.value.trim();
      input.remove(); val.__t = undefined;
      if (save && t !== '' && Number(t) !== cur) {
        if (!Number.isFinite(Number(t))) app.echo(`${r.label} must be a number in ${r.unit}.`, 'error');
        else change(r, Number(t));
      }
      app.request('tree');
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }

  const rulesNow = () => (app.store.get().project || {}).rules || {};
  const valueOf = (r) => { const v = rulesNow()[r.id]; return v !== undefined ? v : r.value; };
  const changed = (r) => valueOf(r) !== r.value;

  function showDetail() {
    const r = RULES.find((x) => x.id === chosen);
    detail.textContent = '';
    if (!r) { detail.append(h('div', { class: 'muted', text: 'Click a row to see where its value comes from. Click a value to change it for this project.' })); return; }
    detail.append(h('div', { class: 'rd-label', text: r.label }), h('div', { text: `Standard value: ${spoken(r, r.value)}.${changed(r) ? ` This project uses ${spoken(r, valueOf(r))}.` : ''}` }),
      h('div', { class: 'muted', text: `Source: ${r.source}.` }));
    if (changed(r)) {
      const back = h('button', { type: 'button', class: 'btn', text: 'Put back the standard value' });
      back.addEventListener('click', () => { change(r, null); showDetail(); });
      detail.append(back);
    }
  }
  showDetail();

  function fill() {
    keyed(list, itemsNow(), (it) => it.key, make, (row, it) => {
      if (it.group) {
        const shut = folded.has(it.group);
        if (row.__caret.__s !== shut) { row.__caret.__s = shut; row.__caret.innerHTML = ''; row.__caret.append(ico(shut ? 'caretRight' : 'caretDown', 16)); row.setAttribute('aria-expanded', String(!shut)); }
        return;
      }
      const v = valueOf(it.rule);
      if (row.__box) row.__box.checked = v >= 0.5;
      else if (!row.__val.querySelector('input')) setText(row.__val, String(v));
      setClass(row, 'changed', changed(it.rule));
    });
  }

  let lastRules = null;
  return {
    update(st) {
      const rules = (st.project && st.project.rules) || {};
      if (rules === lastRules && list.childElementCount) return;
      lastRules = rules;
      fill();
      if (chosen) showDetail();
    },
  };
}
