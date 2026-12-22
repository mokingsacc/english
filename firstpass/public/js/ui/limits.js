// The Limits window (LIMITS): her own limits on any figure of the design, one line each: the figure, every leg or one, at
// most or at least, the value, and what the design on screen has now. OK sets them all in one step, so one U takes them
// back. The limits themselves are the engine's (engine/limits.js); each is one rule of the project.
import { h, setText, setClass } from './dom.js';
import { modal } from './modal.js';
import { parseNumber } from '../commands/parser.js';
import { resolveRules, VEHICLES } from '../engine/index.js';
import { measureById, measuresOfShape, measureText } from '../engine/measures.js';
import { limitChoices, limitId, limitsOf, judge } from '../engine/limits.js';

const FIRST = { better: { low: 'max', high: 'min', inside: 'min' } };

export function openLimits(app, { add = null } = {}) {
  const w = modal('Your Limits', 'limits');
  const project = app.project(), option = app.option(), result = app.evaluateOption(option), rr = resolveRules(project.rules);
  const figures = result && result.ok ? measuresOfShape(result, rr) : [], names = new Map(option.round.legs.map((L) => [L.id, L.name]));
  const trucks = VEHICLES.filter((v) => rr.get(`truck.${v.id}`) >= 0.5).map((v) => v.id);
  const list = h('div', { class: 'lim-list' });
  const none = h('p', { class: 'muted', text: 'No limits of your own yet. The standards\' limits are in Settings, and every check holds them.' });
  const why = h('p', { class: 'dlg-problem', role: 'alert' });
  const rows = new Set();

  function row({ measure = 'speed.entry', leg = null, dir = null, value = null } = {}) {
    const what = h('select', { class: 'lim-what', 'aria-label': 'Figure' }, limitChoices().map((g) => h('optgroup', { label: g.group }, g.items.map((m) => h('option', { value: m.id, text: m.label })))));
    what.value = measure;
    const where = h('select', { class: 'lim-where', 'aria-label': 'Where' });
    const way = h('select', { class: 'lim-way', 'aria-label': 'At most or at least' }, h('option', { value: 'max', text: 'at most' }), h('option', { value: 'min', text: 'at least' }));
    const num = h('input', { type: 'text', class: 'lim-value', 'aria-label': 'Value', inputmode: 'decimal' });
    const unit = h('span', { class: 'lim-unit' }), now = h('span', { class: 'lim-now' });
    const gone = h('button', { type: 'button', class: 'lim-x', 'aria-label': 'Remove this limit', text: '\u00d7' });
    const el = h('div', { class: 'lim-row' }, what, where, way, num, unit, now, gone);
    const r = { el, read: () => ({ dir: way.value, measure: what.value, leg: where.value || null, value: parseNumber(num.value) }), num };
    const places = () => {
      const m = measureById(what.value), of = m.leg ? 'leg' : m.truck ? 'truck' : 'all', keep = where.value;
      where.textContent = '';
      where.append(h('option', { value: '', text: of === 'all' ? 'The whole design' : of === 'truck' ? 'Every truck' : 'Every leg' }));
      if (of === 'leg') for (const [id, name] of names) where.append(h('option', { value: id, text: name }));
      if (of === 'truck') for (const id of trucks) where.append(h('option', { value: id, text: id }));
      where.disabled = of === 'all';
      if ([...where.options].some((x) => x.value === keep)) where.value = keep;
      setText(unit, m.unit);
    };
    const show = () => {
      const l = r.read(), j = judge({ ...l, value: l.value ?? 0 }, figures, names);
      setText(now, j.worst ? `now ${measureText(j.worst)}` : 'not judged yet');
      setClass(now, 'bad', l.value !== null && j.status === 'fail');
    };
    what.addEventListener('change', () => { places(); way.value = FIRST.better[measureById(what.value).better] || 'max'; show(); });
    for (const x of [where, way]) x.addEventListener('change', show);
    num.addEventListener('input', () => { why.textContent = ''; show(); });
    gone.addEventListener('click', () => { rows.delete(r); el.remove(); none.hidden = rows.size > 0; });
    places();
    if (leg) where.value = leg;
    way.value = dir || FIRST.better[measureById(measure).better] || 'max';
    if (value !== null) num.value = String(value);
    show();
    rows.add(r); list.append(el); none.hidden = true;
    return r;
  }

  for (const l of limitsOf(project.rules)) row(l);
  const more = h('button', { type: 'button', class: 'btn small', text: 'Add a limit' });
  more.addEventListener('click', () => { row().num.focus(); });
  w.body.append(h('p', { text: 'Hold any figure of the design at a value of your own. Each one shows in Checks, and Find a Design keeps them.' }), none, list, more, why);
  if (add) row(add).num.focus(); else if (!rows.size) row().num.focus();

  w.button('OK', () => {
    const want = new Map();
    for (const r of rows) {
      const l = r.read();
      if (!r.num.value.trim()) continue;
      if (l.value === null) { why.textContent = `"${r.num.value.trim()}" is not a number.`; r.num.focus(); r.num.select(); return; }
      const id = limitId(l.dir, l.measure, l.leg);
      if (want.has(id)) { why.textContent = 'Two lines hold the same figure the same way. Keep one of them.'; r.num.focus(); return; }
      want.set(id, l.value);
    }
    const old = new Map(limitsOf(project.rules).map((l) => [l.id, l.value])), ops = [];
    for (const [id] of old) if (!want.has(id)) ops.push(app.op.setRule(id, null));
    for (const [id, v] of want) if (old.get(id) !== v) ops.push(app.op.setRule(id, v));
    if (ops.length) {
      const res = app.change(ops, ops.length === 1 ? null : `Set ${want.size === 1 ? 'your limit' : `your ${want.size} limits`}`);
      if (res && !res.ok) { why.textContent = res.error; return; }
      if (res && res.summary) app.echo(res.summary, 'done');
    }
    w.close();
  }, { go: true });
  w.button('Cancel');
}
