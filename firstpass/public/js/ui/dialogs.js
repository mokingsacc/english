// The page's small windows (ui/modal.js): Check myself (one green or red line each, with what to do), Open (her projects
// to pick from), Drafting Settings (snap spacing, polar angle, the ten object snaps, dynamic input), Quick Select and the
// text editor of MTEXT and TEXTEDIT. A new window: one function here, called by its command. The Layer Properties Manager is ui/layer-manager.js.
import { h, ico } from './dom.js';
import { modal, field } from './modal.js';
import { runSelfCheck } from '../app/selfcheck.js';
import { SNAP_MODES } from '../app/snaps.js';
import { prefs } from '../app/prefs.js';
import { POLAR_STEPS, polarStep, snapSpacing } from './viewport.js';
import { parseNumber } from '../commands/parser.js';
import { typeNameOf } from '../engine/objects.js';
import { layerOf, sameName } from '../engine/layers.js';
import { TEXT_MAX } from '../engine/kinds/text.js';
import { objKey } from '../app/selection.js';

export function createDialogs(app) {
  async function checkMyself() {
    const w = modal('Check myself', 'selfcheck');
    const run = async () => {
      w.body.textContent = '';
      w.body.append(h('p', { class: 'muted', text: 'Checking...' }));
      let lines;
      try { lines = await runSelfCheck(app); } catch (e) { lines = [{ id: 'page', ok: false, title: 'This page', text: `Check myself itself broke (${e.message}). Use Report a problem.` }]; }
      w.body.textContent = '';
      const list = h('ul', { class: 'sc-list' });
      for (const l of lines) list.append(h('li', { class: `sc-line ${l.ok ? 'ok' : 'bad'}`, 'data-line': l.id }, h('span', { class: 'sc-dot', 'aria-label': l.ok ? 'Fine' : 'Needs attention' }), h('div', {}, h('b', { text: l.title }), h('div', { text: l.text }))));
      w.body.append(list);
      app.lastSelfCheck = lines;
    };
    w.button('Run again', run);
    w.button('Close', undefined, { go: true });
    await run();
  }

  function openProjects(projects) {
    const w = modal('Open', 'open');
    w.button('Cancel');
    if (!projects.length) w.body.append(h('p', { text: 'You have no projects yet. NEW makes one.' }));
    const list = h('div', { class: 'proj-list' });
    for (const p of projects) {
      const b = h('button', { type: 'button', class: 'proj' }, ico('project', 32), h('span', {}, h('b', { text: p.name }),
        h('small', { text: `${p.options.map((o) => o.name).join(', ')}. Changed ${new Date(p.updated_at).toLocaleString()}.` })));
      b.addEventListener('click', async () => { w.close(); const r = await app.openProject(p.id); if (!r.ok) app.echo(r.error, 'error'); else app.echo(`Opened "${p.name}".`, 'done'); });
      list.append(b);
    }
    w.body.append(list);
  }

  /** Drafting Settings (DSETTINGS, OSNAP): what holds the cursor when a point is picked. */
  function draftingSettings() {
    const w = modal('Drafting Settings', 'drafting');
    const t = app.store.get().toggles, on = new Set(app.snapModes());
    const tick = (label, checked) => { const box = h('input', { type: 'checkbox', checked }); return { box, row: h('label', { class: 'dlg-check' }, box, h('span', { text: label })) }; };
    const osnap = tick('Object Snap On (F3)', t.osnap), snap = tick('Snap On (F9)', t.snap), polar = tick('Polar Tracking On (F10)', t.polar), ortho = tick('Ortho On (F8)', t.ortho), dyn = tick('Dynamic Input On (F12)', t.dyn), grid = tick('Grid On (F7)', t.grid);
    const spacing = h('input', { type: 'text', value: String(snapSpacing()), 'aria-label': 'Snap spacing' });
    const step = h('select', { 'aria-label': 'Increment angle' }, POLAR_STEPS.map((s) => h('option', { value: String(s), text: String(s) })));
    step.value = String(polarStep());
    const modes = SNAP_MODES.map((m) => ({ id: m.id, ...tick(m.label, on.has(m.id)) }));
    const all = (v) => { for (const m of modes) m.box.checked = v; };
    const bAll = h('button', { type: 'button', class: 'btn', text: 'Select All' }), bNone = h('button', { type: 'button', class: 'btn', text: 'Clear All' });
    bAll.addEventListener('click', () => all(true));
    bNone.addEventListener('click', () => all(false));
    const problem = h('p', { class: 'dlg-problem', role: 'alert' });
    const group = (title, ...kids) => h('fieldset', { class: 'dlg-group' }, h('legend', { text: title }), kids);
    w.body.append(
      group('Object Snap', osnap.row, h('div', { class: 'dlg-cols' }, modes.map((m) => m.row)), h('div', { class: 'dlg-row' }, bAll, bNone)),
      group('Polar Tracking', polar.row, field('Increment angle', step), ortho.row),
      group('Snap and Grid', snap.row, field('Snap spacing (ft)', spacing), grid.row),
      group('Dynamic Input', dyn.row), problem,
    );
    w.button('OK', () => {
      const v = Number(spacing.value);
      if (!(v > 0 && v <= 10000)) { problem.textContent = 'The snap spacing must be a number of feet above 0.'; spacing.focus(); return; }
      prefs.set('snap.spacing', v);
      prefs.set('polar.step', Number(step.value));
      app.setSnapModes(modes.filter((m) => m.box.checked).map((m) => m.id));
      for (const [k, b] of Object.entries({ osnap, snap, polar, ortho, dyn, grid })) if (b.box.checked !== app.store.get().toggles[k]) app.toggle(k);
      w.close();
    }, { go: true });
    w.button('Cancel');
  }

  /** Quick Select (QSELECT): every object of one kind, on one layer, taken as the selection. */
  function quickSelect() {
    const lv = app.layerView(), list = app.objects().filter((o) => lv.shows(o));
    const w = modal('Quick Select', 'quick');
    if (!list.length) { w.body.append(h('p', { text: 'There are no objects in this drawing yet.' })); w.button('Close', undefined, { go: true }); return; }
    const names = (f) => [...new Set(list.map(f))].sort((a, b) => a.localeCompare(b));
    const pick = (label, first, vals) => h('select', { 'aria-label': label }, h('option', { value: '', text: first }), vals.map((v) => h('option', { value: v, text: v })));
    const type = pick('Object type', 'Multiple', names(typeNameOf)), layer = pick('Layer', 'Any layer', names(layerOf));
    const text = h('input', { type: 'text', 'aria-label': 'Name or description contains' });
    const count = h('p', { class: 'muted', role: 'status' });
    const found = () => list.filter((o) => (!type.value || typeNameOf(o) === type.value) && (!layer.value || sameName(layerOf(o), layer.value))
      && (!text.value.trim() || `${o.name} ${o.description || ''} ${o.text || ''}`.toLowerCase().includes(text.value.trim().toLowerCase())));
    const show = () => { const n = found().length; count.textContent = `${n} item${n === 1 ? '' : 's'}`; };
    for (const c of [type, layer, text]) c.addEventListener('input', show);
    show();
    w.body.append(field('Object type', type), field('Layer', layer), field('Name or words contain', text), count);
    w.button('OK', () => { const keys = found().map((o) => objKey(o.id)); w.close(); app.select(keys); app.echo(`${keys.length} item(s) selected.`, 'done'); }, { go: true });
    w.button('Cancel');
  }

  /** Words over any number of lines, and their height in feet (MTEXT, TEXTEDIT): { text, height }, or null when she cancels. */
  function textEditor({ title, text, height }) {
    return new Promise((resolve) => {
      let got = null;
      const w = modal(title, 'text', { onClose: () => { resolve(got); app.focusDrawing(); } });
      const words = h('textarea', { rows: '6', spellcheck: 'true', maxlength: String(TEXT_MAX), 'aria-label': 'Text' });
      words.value = text;
      const size = h('input', { type: 'text', value: String(height), 'aria-label': 'Text height' });
      const problem = h('p', { class: 'dlg-problem', role: 'alert' });
      const ok = () => {
        const v = parseNumber(size.value);
        if (!(v > 0)) { problem.textContent = 'The height must be a number of feet above 0.'; size.focus(); return; }
        got = { text: words.value.replace(/\r/g, '').replace(/\s+$/, ''), height: v };
        w.close();
      };
      // Enter goes on to a new line, as in the CAD original; Ctrl+Enter ends it.
      words.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ok(); } });
      w.body.append(words, field('Text height (ft)', size), problem);
      w.button('OK', ok, { go: true });
      w.button('Cancel');
      words.focus();
      words.setSelectionRange(words.value.length, words.value.length);
    });
  }

  /** The Import window (ui/import-view.js), fetched when it is first asked for: a file of hers and what of it to take. */
  const importFile = async (ask) => (await import('./import-view.js')).importDialog(app, ask);

  return { checkMyself, openProjects, draftingSettings, quickSelect, textEditor, importFile };
}
