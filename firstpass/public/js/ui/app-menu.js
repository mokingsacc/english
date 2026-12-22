// The application menu under the FP button, laid out as the CAD original's: a search of every command along the top,
// the file commands down the left, and beside them what the one under the mouse offers (the export formats, the drawing
// utilities), or, to begin with, the documents opened last. A new entry: one row in ENTRIES.
//   { label, icon, cmd, args?, text? } runs a command; { label, icon, title, items() } offers several of those beside it.
import { h, ico } from './dom.js';
import { openPanel, closeMenu } from './menu.js';
import { EXPORTS } from '../engine/export/index.js';
import { sentence } from '../engine/format.js';

const RECENT_MAX = 12, FOUND_MAX = 12;

const ribbonOf = (c) => [c.ribbon].flat().find((r) => r && r.label) || null;
/** What a command is called on the ribbon, or its own name, and the icon it has there. */
const labelOf = (c) => (ribbonOf(c) ? ribbonOf(c).label : c.name);
const iconOf = (c) => (ribbonOf(c) && ribbonOf(c).icon) || 'cmd';
const entryOf = (c) => ({ label: labelOf(c), icon: iconOf(c), cmd: c.name, text: c.description });

const ENTRIES = [
  { label: 'New', icon: 'new', cmd: 'NEW' },
  { label: 'Open', icon: 'open', cmd: 'OPEN' },
  { label: 'Save', icon: 'save', cmd: 'QSAVE' },
  { label: 'Save As', icon: 'saveas', cmd: 'SAVEAS' },
  { label: 'Import', icon: 'import', title: 'Bring data into the drawing', items: (commands) => commands.filter((c) => [c.ribbon].flat().some((r) => r && r.tab === 'insert' && r.panel === 'Import')).map(entryOf) },
  { label: 'Export', icon: 'export', title: 'Save the design in a file for other software', items: () => EXPORTS.map((x) => ({ label: sentence(x.label), icon: 'export', cmd: 'EXPORT', args: [x.keyword || x.label], text: x.how })) },
  { label: 'Print', icon: 'plot', cmd: 'PLOT' },
  { label: 'Drawing Utilities', icon: 'settings', title: 'Look after the drawing', items: () => [
    { label: 'Check Myself', icon: 'selfcheck', cmd: 'CHECKMYSELF', text: 'Checks the server, the maths, the files and the 3D view, in plain words.' },
    { label: 'Regenerate', icon: 'regen', cmd: 'REGEN', text: 'Works out and draws everything again.' },
    { label: 'Drafting Settings', icon: 'osnap', cmd: 'DSETTINGS', text: 'Object snaps, polar tracking, the grid and the snap spacing.' },
    { label: 'Report a Problem', icon: 'report', report: true, text: 'Says what went wrong, for it to be fixed.' }] },
  { label: 'Help', icon: 'help', cmd: 'HELP' },
];

/** The commands a search finds: by name or alias first, then by what the ribbon calls them, then by what they do. */
export function searchCommands(commands, text, max = FOUND_MAX) {
  const t = text.trim().toLowerCase();
  if (!t) return [];
  const score = (c) => {
    const names = [c.name, ...(c.aliases || [])].map((n) => n.toLowerCase()), label = labelOf(c).toLowerCase();
    if (names.includes(t) || label === t) return 0;
    if (names.some((n) => n.startsWith(t)) || label.startsWith(t)) return 1;
    if (label.includes(t) || names.some((n) => n.includes(t))) return 2;
    return (c.description || '').toLowerCase().includes(t) ? 3 : 9;
  };
  return commands.filter((c) => !c.hidden).map((c, i) => [score(c), i, c]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, max).map(([, , c]) => c);
}

export function openAppMenu(app, x, y) {
  const search = h('input', { type: 'text', class: 'am-search', placeholder: 'Search Commands', 'aria-label': 'Search commands', spellcheck: 'false' });
  const left = h('div', { class: 'am-left' }), right = h('div', { class: 'am-right' }), main = h('div', { class: 'am-main' }, left, right), found = h('div', { class: 'am-found', hidden: true });
  const el = h('div', { class: 'menu am', role: 'menu', 'aria-label': 'First Pass menu' }, h('div', { class: 'am-top' }, search), main, found);
  let shown = null;   // what the right side offers now: an entry, or 'recent'

  const run = (it) => { closeMenu(); if (it.report) { if (window.fpReport) window.fpReport(); } else app.runCommand(it.cmd, it.args || []); };
  function row(it, click = () => run(it), big = false) {
    const b = h('button', { type: 'button', role: 'menuitem', class: `am-item${big ? ' big' : ''}` }, ico(it.icon, big ? 32 : 16), h('span', {}, h('b', { text: it.label }), it.text ? h('small', { text: it.text }) : null));
    b.addEventListener('click', click);
    return b;
  }
  const offer = (title, nodes) => { right.textContent = ''; right.append(h('div', { class: 'am-title', text: title }), ...nodes); };

  /** The documents changed last; a click opens one. */
  async function recent() {
    if (shown === 'recent') return;
    shown = 'recent';
    const note = h('p', { class: 'am-note', text: 'Looking...' });
    offer('Recent Documents', [note]);
    if (app.sync.mode() !== 'server') { note.textContent = 'Your projects are listed here once First Pass is opened from your link.'; return; }
    const r = await app.api.listProjects();
    if (shown !== 'recent') return;
    if (!r.ok || !r.data.projects.length) { note.textContent = r.ok ? 'You have no projects yet.' : r.error; return; }
    const now = app.store.get().project;
    offer('Recent Documents', r.data.projects.slice(0, RECENT_MAX).map((p) => row(
      { label: p.name, icon: 'project', text: `${now && p.id === now.id ? 'Open now. ' : ''}Changed ${new Date(p.updated_at).toLocaleString()}` },
      async () => { closeMenu(); const o = await app.openProject(p.id); app.echo(o.ok ? `Opened "${p.name}".` : o.error, o.ok ? 'done' : 'error'); })));
  }

  for (const e of ENTRIES) {
    const several = e.items ? () => { shown = e; offer(e.title, e.items(app.commands).map((it) => row(it))); } : null;
    if (e.items && !e.items(app.commands).length) continue;
    const b = row(e, several || undefined, true);
    b.classList.toggle('has-sub', !!several);
    b.addEventListener('pointerenter', () => { for (const o of left.children) o.classList.toggle('on', o === b); if (several) several(); else recent(); });
    left.append(b);
  }

  search.addEventListener('input', () => {
    const t = search.value.trim(), list = searchCommands(app.commands, t);
    found.hidden = !t;
    main.hidden = !!t;
    found.textContent = '';
    if (t) found.append(...(list.length ? list.map((c) => row({ ...entryOf(c), text: `${c.name}. ${c.description}` })) : [h('p', { class: 'am-note', text: `No command matches "${t}".` })]));
  });
  search.addEventListener('keydown', (e) => { const first = e.key === 'Enter' && found.querySelector('.am-item'); if (first) { e.preventDefault(); first.click(); } });
  el.addEventListener('keydown', (e) => e.stopPropagation());   // what is typed here is not for the command line

  openPanel(el, x, y, { items: '.am-item' });
  search.focus({ preventScroll: true });
  recent();
  return el;
}
