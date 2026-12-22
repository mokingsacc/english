// The Find a Design tab of the Panorama window: what has to be kept (every check, and her own limits), what may change and
// how far, and what to make best; Find looks for shapes in a worker (app/search-worker.js, engine/search.js) and the best
// so far shows on the drawing as it goes. The answers are listed with their main figures: a click shows one on the drawing,
// and it goes into the option on screen or becomes a new option, each one step for U.
import { h, setText, setClass, keyed } from './dom.js';
import { prefs } from '../app/prefs.js';
import { linesOf } from '../app/evaluator.js';
import { nextOptionId } from '../app/ops.js';
import { parseNumber } from '../commands/parser.js';
import { VARY, GOALS, varyLabel } from '../engine/search.js';
import { limitsOf, limitWords } from '../engine/limits.js';
import { designMeasures, measureText } from '../engine/measures.js';
import { inputsChanged } from '../engine/impact.js';
import { PARAMS, paramFor, legField } from '../engine/index.js';

const SECONDS = 20;
const HEADS = [['Fastest entry', 'speed.entry', Math.max], ['Entry angle', 'angle.entry', Math.min], ['Closest tire', 'truck.gap', Math.min], ['Room to right of way', 'row.gap', Math.min], ['Land take', 'size.land', Math.max]];

/** The changes that make one roundabout into another, for one step. */
export function opsBetween(op, optionId, from, to) {
  const out = [];
  for (const p of PARAMS) {
    if (p.path.startsWith('center.')) { const k = p.path.slice(7); if (from.center[k] !== to.center[k]) out.push(op.set(optionId, p.path, to.center[k])); continue; }
    if (!p.path.startsWith('legs.*.')) { if ((from[p.path] ?? null) !== (to[p.path] ?? null)) out.push(op.set(optionId, p.path, to[p.path])); continue; }
    const f = legField(p), legs = to.legs.filter((L, i) => (from.legs[i][f] ?? null) !== (L[f] ?? null));
    if (legs.length === to.legs.length && legs.every((L) => L[f] === legs[0][f])) out.push(op.set(optionId, p.path, legs[0][f]));
    else for (const L of legs) out.push(op.set(optionId, `legs.${L.id}.${f}`, L[f]));
  }
  return out;
}

export function createSearchView(app, body) {
  const saved = prefs.get('search', {});
  const S = { goal: GOALS.some((g) => g.id === saved.goal) ? saved.goal : 'closest', standard: saved.standard !== false, each: !!saved.each, vary: saved.vary || {} };
  const keepPrefs = () => prefs.set('search', { goal: S.goal, standard: S.standard, each: S.each, vary: S.vary });
  const of = (v) => ({ on: v.on, min: v.min ?? 0, max: v.max, ...(S.vary[v.path] || {}) });
  let worker = null, answers = [], chosen = -1, note = '', part = 0, forOption = null;

  // ---- what to keep, and what to make best
  const checks = h('input', { type: 'checkbox' });
  checks.checked = S.standard;
  checks.addEventListener('change', () => { S.standard = checks.checked; keepPrefs(); });
  const mine = h('ul', { class: 'se-limits' });
  const edit = h('button', { type: 'button', class: 'tk-btn', text: 'Your limits...', 'data-tip': 'Your limits', 'data-tip-text': 'Hold any figure at a value of your own (LIMITS).' });
  edit.addEventListener('click', () => app.runCommand('LIMITS'));
  const goal = h('select', { 'aria-label': 'Make best' }, GOALS.map((g) => h('option', { value: g.id, text: g.label })));
  goal.value = S.goal;
  goal.addEventListener('change', () => { S.goal = goal.value; keepPrefs(); });
  const find = h('button', { type: 'button', class: 'tk-btn se-go', text: 'Find' });
  const bar = h('div', { class: 'se-bar' }, h('i'));
  const said = h('p', { class: 'se-said' });
  const left = h('div', { class: 'se-col' }, h('div', { class: 'im-h', text: 'Keep' }), h('label', { class: 'tk-veh' }, checks, h('span', { text: 'Every check passes' })), mine, edit,
    h('div', { class: 'im-h se-top', text: 'And make best' }), goal, h('div', { class: 'se-run' }, find, bar), said);

  // ---- what may change
  const rows = VARY.map((v) => {
    const p = v.path === 'center' ? { unit: 'ft' } : paramFor(v.path), now = of(v);
    const on = h('input', { type: 'checkbox', 'aria-label': varyLabel(v.path) }); on.checked = now.on;
    const lo = h('input', { type: 'text', class: 'se-n', 'aria-label': `${varyLabel(v.path)}, from`, value: String(now.min) }), hi = h('input', { type: 'text', class: 'se-n', 'aria-label': `${varyLabel(v.path)}, to`, value: String(now.max) });
    const put = () => {
      const a = v.path === 'center' ? 0 : parseNumber(lo.value), b = parseNumber(hi.value), was = of(v);
      const ok = a !== null && b !== null && a <= b && (v.path === 'center' ? b >= 0 && b <= 200 : a >= p.min && b <= p.max);
      if (!ok) { app.echo(`${varyLabel(v.path)}: give a range ${v.path === 'center' ? 'from 0 to 200' : `between ${p.min} and ${p.max}`} ft, the smaller first.`, 'error'); lo.value = String(was.min); hi.value = String(was.max); return; }
      S.vary[v.path] = { on: on.checked, min: a, max: b };
      keepPrefs();
    };
    for (const x of [on, lo, hi]) { x.addEventListener('change', put); x.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') x.blur(); }); }
    return h('div', { class: 'se-vary' }, h('label', {}, on, h('span', { text: varyLabel(v.path) })), v.path === 'center' ? h('span') : lo, h('span', { text: v.path === 'center' ? '' : 'to' }), hi, h('span', { class: 'lim-unit', text: 'ft' }));
  });
  const each = h('input', { type: 'checkbox' });
  each.checked = S.each;
  each.addEventListener('change', () => { S.each = each.checked; keepPrefs(); });
  const middle = h('div', { class: 'se-col se-mid' }, h('div', { class: 'im-h', text: 'May change' }), rows, h('label', { class: 'tk-veh se-each' }, each, h('span', { text: 'Each leg on its own (slower)' })));

  // ---- what it found
  const head = h('div', { class: 'se-row se-head' }, ['', ...HEADS.map(([t]) => t), 'Checks'].map((t) => h('span', { text: t, title: t })));
  const what = h('p', { class: 'se-what' });
  const list = h('div', { class: 'se-list' });
  const use = h('button', { type: 'button', class: 'tk-btn', text: 'Use in this option' }), add = h('button', { type: 'button', class: 'tk-btn', text: 'Keep as a new option' }), back = h('button', { type: 'button', class: 'tk-btn', text: 'Stop showing' });
  const acts = h('div', { class: 'tk-bar' }, use, add, back);
  const right = h('div', { class: 'se-found' }, acts, h('div', { class: 'se-table' }, head, list), what);
  const how = h('p', { class: 'se-how', text: `Find tries shapes for about ${SECONDS} seconds and shows the best so far on the drawing. Your drawing stays as it is until you use one of the answers.` });
  body.append(h('div', { class: 'se-pane' }, left, middle, right, how));

  function show(i) { chosen = i; app.setPreview(i < 0 ? null : answers[i].round, `Showing design ${i + 1} from Find a Design`); app.request('panels'); }
  back.addEventListener('click', () => show(-1));
  use.addEventListener('click', () => {
    const o = app.option(), ops = answers[chosen] ? opsBetween(app.op, o.id, o.round, answers[chosen].round) : [];
    app.setPreview(null);
    if (!ops.length) return;
    const r = app.change(ops, 'Took the design Find a Design found');
    app.echo(r.ok ? `The design is now ${o.name}. U puts the old one back.` : r.error, r.ok ? 'done' : 'error');
    chosen = -1;
  });
  add.addEventListener('click', () => {
    if (!answers[chosen]) return;
    const id = nextOptionId(app.project()), round = answers[chosen].round;
    app.setPreview(null);
    const r = app.change([app.op.putOption({ id, name: `Option ${id}`, round })], `Added Option ${id}, found by Find a Design`);
    if (r.ok) { app.setOption(id); app.echo(`Option ${id} is the design it found. It is now on screen.`, 'done'); } else app.echo(r.error, 'error');
    chosen = -1;
  });

  const left0 = () => { if (worker) worker.terminate(); worker = null; answers = []; chosen = -1; note = ''; part = 0; forOption = null; app.setPreview(null); };
  function stop(words = '') { if (worker) worker.terminate(); worker = null; part = 0; if (words) note = words; app.request('panels'); }
  function start() {
    const st = app.store.get(), o = app.option();
    const vary = VARY.map((v) => ({ path: v.path, ...of(v) })).filter((v) => v.on && v.max > (v.path === 'center' ? 0 : v.min));
    if (!vary.length) { note = 'Tick at least one thing that may change.'; app.request('panels'); return; }
    answers = []; chosen = -1; note = 'Trying shapes...'; part = 0; forOption = o.id;
    app.setPreview(null);
    try { worker = new Worker(new URL('../app/search-worker.js', import.meta.url), { type: 'module' }); } catch { note = 'This browser does not allow the search to run. Try the newest Chrome or Edge.'; app.request('panels'); return; }
    worker.onerror = () => stop('The search stopped. Use Report a problem so it can be fixed.');
    worker.onmessage = (e) => {
      const m = e.data;
      if (app.option().id !== forOption) { left0(); return; }
      if (m.type === 'step') {
        part = m.part; note = `${m.tried} shapes tried. ${m.kept ? 'The best so far keeps every limit.' : 'None keeps every limit yet.'}`;
        app.setPreview(m.best, 'The best shape so far', true);
      } else if (m.type === 'error') stop(m.error);
      else {
        answers = m.answers;
        const good = answers.filter((a) => a.ok).length, same = answers.length && answers[0].ok && !opsBetween(app.op, o.id, o.round, answers[0].round).length;
        if (same && S.goal === 'closest') { answers = []; stop('Your design already keeps every limit, so nothing has to change. Choose something to make best, and Find looks for a better one.'); app.setPreview(null); app.echo(note, 'done'); return; }
        note = !answers.length ? 'No shape inside these ranges can be built. Widen what may change.'
          : good ? `${m.tried} shapes tried. ${good === 1 ? 'This one keeps' : `These ${good} keep`} every limit. Click one to see it.`
            : `${m.tried} shapes tried, and none keeps every limit. The nearest still breaks: ${answers[0].broken.join('; ')}. Widen what may change, or ease that limit.`;
        stop();
        app.echo(note, good ? 'done' : 'note');
        show(answers.length ? 0 : -1);
      }
      app.request('panels');
    };
    worker.postMessage({ ms: SECONDS * 1000, problem: { round: o.round, rules: st.project.rules || {}, lines: linesOf(st.project), vary, each: S.each, goal: S.goal, standard: S.standard, trucks: true, seed: 1 } });
    app.request('panels');
  }
  find.addEventListener('click', () => { if (worker) { worker.postMessage({ stop: true }); note = 'Finishing...'; app.request('panels'); } else start(); });

  return {
    start,
    update(st, option) {
      if (forOption && forOption !== option.id) left0();
      if (chosen >= 0 && !st.preview && !worker) chosen = -1;
      const names = new Map(option.round.legs.map((L) => [L.id, L.name]));
      keyed(mine, limitsOf(st.project.rules), (l) => l.id, () => h('li'), (el, l) => { const t = limitWords(l, names); setText(el, t.charAt(0).toUpperCase() + t.slice(1)); });
      setText(find, worker ? 'Stop' : 'Find');
      bar.firstChild.style.width = `${Math.round(part * 100)}%`;
      setClass(bar, 'on', !!worker);
      setText(said, note);
      right.hidden = !answers.length;
      how.hidden = !!answers.length;
      for (const b of [use, add, back]) b.disabled = chosen < 0 || !!worker;
      const lined = answers.some((a) => a.result.rightOfWay && a.result.rightOfWay.gap !== null);
      setClass(right, 'no-row', !lined);
      const moved = chosen >= 0 && answers[chosen] ? inputsChanged({ round: option.round, rules: st.project.rules }, { round: answers[chosen].round, rules: st.project.rules }) : [];
      setText(what, chosen < 0 ? '' : moved.length ? `Design ${chosen + 1} changes: ${moved.map((m) => m.text || m).join('; ')}. The Impact tab shows what that does.` : `Design ${chosen + 1} is your drawing as it is.`);
      keyed(list, answers.map((a, i) => ({ a, i })), ({ i }) => `${i}`, ({ i }) => { const el = h('div', { class: 'se-row', role: 'row', tabindex: '0' }, Array.from({ length: HEADS.length + 2 }, () => h('span'))); el.addEventListener('click', () => show(i)); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') show(i); }); return el; },
        (el, { a, i }) => {
          const list2 = designMeasures(a.result, st.project.rules), cells = [...el.children];
          setText(cells[0], String(i + 1));
          HEADS.forEach(([, id, pick], k) => { const m = list2.filter((x) => x.id === id && x.value !== null); setText(cells[k + 1], m.length ? measureText(m[0], pick(...m.map((x) => x.value))) : '-'); });
          setText(cells[HEADS.length + 1], a.ok ? (a.result.headline.warns ? `${a.result.headline.warns} warn` : 'All pass') : 'Breaks a limit');
          setClass(el, 'on', i === chosen); setClass(el, 'bad', !a.ok);
        });
    },
  };
}
