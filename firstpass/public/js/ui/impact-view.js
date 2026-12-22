// The Impact tab of the Panorama window: what a change does. On the left what was changed and the outcome in a sentence;
// on the right every figure it moves, before and now, and whether that is better or worse. It is measured from before the
// last change, from the drawing as it was opened, from a moment she marked, from any earlier change, or from another
// option, and it follows a grip drag live. The figures and the words are the engine's (engine/impact.js).
import { h, ico, setText, setAttr, setClass, keyed, STATUS_WORD } from './dom.js';
import { prefs } from '../app/prefs.js';
import { copyText } from '../shared/copy-text.js';
import { baseList, whichBefore, designOf } from '../app/moments.js';
import { shownRound } from '../app/store.js';
import { impactOf, impactLines, changeText, mergedRows } from '../engine/impact.js';
import { measureText } from '../engine/measures.js';

const WORDS = { better: 'better', worse: 'worse', changed: '', same: 'the same', waiting: 'being worked out' };

/** Which leg or truck a row is of, short enough for its column: "North leg", "North, South", "Every leg". */
const placeOf = (r) => (r.of === 'all' ? '' : r.legs && r.legs.length > 1 && r.name !== 'every leg' ? r.name.replace(/ legs$/, '').replace(/ and /, ', ') : r.name.charAt(0).toUpperCase() + r.name.slice(1));

export function createImpactView(app, body) {
  let base = prefs.get('impact.base', 'last'), all = prefs.get('impact.all', false), latest = null, title = '', listed = '';
  const pick = h('select', { class: 'im-base', 'aria-label': 'Compare with', 'data-tip': 'Compare with', 'data-tip-text': 'The drawing the figures are measured from.' });
  pick.addEventListener('change', () => { base = pick.value; if (!base.startsWith('step:')) prefs.set('impact.base', base); app.request('panels'); });
  const btn = (text, tip, run) => { const b = h('button', { type: 'button', class: 'tk-btn', 'data-tip': text, 'data-tip-text': tip, text }); b.addEventListener('click', run); return b; };
  const mark = btn('Mark this moment', 'Keeps the drawing as it is now, so later changes can be measured from it.', () => {
    const st = app.store.get();
    base = 'marked'; prefs.set('impact.base', base);
    app.store.set({ moments: { ...st.moments, marked: designOf(st.project) } }, 'moments');
  });
  const every = h('input', { type: 'checkbox' });
  every.checked = all;
  every.addEventListener('change', () => { all = every.checked; prefs.set('impact.all', all); app.request('panels'); });
  const copy = btn('Copy', 'Copies the report as text, for an email or a comment.', async () => {
    if (!latest) return;
    const ok = await copyText(impactLines(latest, title, { all }).join('\n'));
    app.echo(ok ? 'The impact report was copied. Paste it into an email or a comment.' : 'The browser did not allow copying. Click on the page first and try again.', ok ? 'note' : 'error');
  });
  const print = btn('Print...', 'A printable sheet with the plan, this report and every check (PLOT).', () => app.runCommand('PLOT'));
  const count = h('span', { class: 'im-count' });
  const bar = h('div', { class: 'tk-bar' }, h('span', { class: 'tk-lab', text: 'Compare with' }), pick, mark, h('label', { class: 'tk-veh' }, every, h('span', { text: 'Show figures that stay the same' })), h('span', { class: 'tk-gap' }), copy, print, count);

  const said = h('p', { class: 'im-said' });
  const inputs = h('ul', { class: 'im-inputs' });
  const left = h('div', { class: 'im-left' }, said, h('div', { class: 'im-h', text: 'What was changed' }), inputs);
  const cols = ['Figure', 'Where', 'Before', 'Now', 'Change', 'Check'];
  const head = h('div', { class: 'im-row im-head', role: 'row' }, cols.map((c) => h('span', { text: c })));
  const list = h('div', { class: 'im-list', role: 'rowgroup' });
  const table = h('div', { class: 'im-table', role: 'grid', 'aria-label': 'What the change affects' }, head, list);
  body.append(h('div', { class: 'tk-pane' }, bar, h('div', { class: 'im-body' }, left, table)));

  function make(it) {
    if (it.head) return h('div', { class: 'im-group', role: 'row' }, h('span'));
    const el = h('div', { class: 'im-row', role: 'row', tabindex: '0' }, h('span'), h('span'), h('span'), h('span'), h('span'), h('span', { class: 'im-check' }, h('span', { class: 'ck-icon' }), h('span')));
    const go = () => {
      const r = el.__row;
      if (r.of === 'leg') app.select(r.legs.map((id) => `leg:${id}`));
      app.focusCheck(r.check, true);
    };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    return el;
  }
  function update(el, it) {
    if (it.head) { setText(el.firstChild, it.head); return; }
    const r = it.r;
    el.__row = r;
    const [what, where, was, now, change, check] = el.children;
    setText(what, r.label); setText(where, placeOf(r));
    setText(was, measureText(r, r.before)); setText(now, r.verdict === 'waiting' ? '...' : measureText(r, r.after));
    setText(change, r.verdict === 'waiting' ? WORDS.waiting : [changeText(r), WORDS[r.verdict]].filter(Boolean).join(', ') || (r.after === null ? 'gone' : r.before === null ? 'new' : ''));
    for (const v of Object.keys(WORDS)) setClass(el, `v-${v}`, v === r.verdict);
    const [icon, text] = check.children, s = r.status || '';
    if (icon.__n !== s) { icon.__n = s; icon.innerHTML = ''; if (s) icon.append(ico(s, 16)); }
    setText(text, !s ? '' : r.was && r.was !== s ? `${STATUS_WORD[s]}, was ${STATUS_WORD[r.was].toLowerCase()}` : STATUS_WORD[s]);
    setAttr(el, 'title', `${what.textContent}${where.textContent ? `, ${where.textContent}` : ''}: ${was.textContent} before, ${now.textContent} now`);
  }

  /** The choices, rebuilt only when they differ, so an open list is not closed under her hand. */
  function fillBases(st, option) {
    const items = baseList(st.moments, st.project, option.id), key = JSON.stringify(items);
    if (key !== listed) { listed = key; pick.textContent = ''; for (const b of items) pick.append(h('option', { value: b.id, text: b.label.length > 70 ? `${b.label.slice(0, 68)}...` : b.label })); }
    if (!items.some((b) => b.id === base)) base = 'last';
    if (pick.value !== base) pick.value = base;
  }

  return {
    update(st, option, result) {
      fillBases(st, option);
      const lines = designOf(st.project).lines, from = whichBefore(st.moments, base, st.project, option.id, !!(st.draft || st.preview));
      const now = { round: shownRound(st), rules: st.project.rules, lines, result };
      latest = from.none ? null : impactOf({ ...from, result: app.evaluator.full(from.round, from.rules, from.lines) }, now);
      title = from.none ? '' : `${st.project.name}, ${option.name}: now against ${from.title}`;
      setText(said, from.none || latest.text);
      setText(count, latest && latest.ok && latest.better + latest.worse ? `${latest.better} better, ${latest.worse} worse` : '');
      copy.disabled = !latest;
      const changed = latest ? latest.inputs : [];
      left.children[1].hidden = !changed.length;
      keyed(inputs, changed.map((c, i) => ({ ...c, k: `${i}` })), (c) => c.k, () => h('li'), (el, c) => setText(el, c.text));
      const rows = [];
      let group = null;
      for (const r of latest ? mergedRows(latest.rows) : []) {
        if (!all && r.verdict === 'same') continue;
        if (!all && r.verdict === 'waiting' && !changed.length) continue;
        if (r.group !== group) { group = r.group; rows.push({ key: `g:${group}`, head: group }); }
        rows.push({ key: `${r.id}|${r.legs ? r.legs.join(',') : r.leg ?? ''}`, r });
      }
      table.hidden = !rows.length;
      keyed(list, rows, (it) => it.key, make, update);
    },
  };
}
