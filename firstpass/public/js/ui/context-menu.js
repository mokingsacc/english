// The drawing's shortcut menu (right click), for the plan and the 3D view. While a command asks: Enter, Cancel, its
// options, Recent Input, and Snap Overrides at a point prompt. Otherwise: Repeat, Recent Input, what the selection can
// do (each command's `menu` entry: { when, label, args?, kinds?: only for these kinds of object, group?: under this
// submenu }), the general entries, and Deselect All. Title Case and no command names, as in the CAD original.
//   showDrawingMenu(app, event)
import { objIdOf } from '../app/selection.js';
import { SNAP_MODES } from '../app/snaps.js';
import { openMenu } from './menu.js';

/** A menu's rows with no separator first, last or twice in a row. */
export function tidy(items) {
  return items.filter((it, i) => !it.sep || (i > 0 && !items[i - 1].sep && items.slice(i + 1).some((x) => !x.sep)));
}

/** What a right click offers while PAN or ZOOM moves the view by hand. */
const viewItems = (app) => [
  { label: 'Exit', run: () => app.escape() }, { sep: true },
  { label: 'Pan', run: () => app.runCommand('PAN') }, { label: 'Zoom', run: () => app.runCommand('ZOOM', ['']) }, { sep: true },
  { label: 'Zoom Window', run: () => app.runCommand('ZOOM', ['W']) }, { label: 'Zoom Extents', run: () => app.runCommand('ZOOM', ['E']) }, { label: 'Zoom Previous', run: () => app.runCommand('ZOOM', ['P']) },
];

/** What a right click offers while a prompt waits. */
function askingItems(app, spec) {
  if (spec.view) return viewItems(app);
  const items = [...(spec.type === 'wait' ? [] : [{ label: 'Enter', run: () => app.runner.answer('') }]), { label: 'Cancel', run: () => app.escape() }];
  const recent = app.runner.recent();
  if (recent.length) items.push({ label: 'Recent Input', sub: recent.map((r) => ({ label: r, run: () => app.runner.submit(r) })) });
  const words = spec.type === 'set' ? ['Window', 'Crossing', 'Last', 'Previous', 'ALL', 'Remove', 'Add', 'Undo'] : spec.keywords || [];
  if (words.length) items.push({ sep: true }, ...words.map((k) => ({ label: k === 'ALL' ? 'All' : k.charAt(0).toUpperCase() + k.slice(1), run: () => app.runner.answer(k) })));
  if (spec.type === 'point' && !spec.allowNumber) items.push({ sep: true }, { label: 'Snap Overrides', sub: [...SNAP_MODES.map((m) => ({ label: m.label, run: () => app.runner.submit(m.word) })), { label: 'None', run: () => app.runner.submit('NON') }] });
  return items;
}

function idleItems(app) {
  const items = [];
  const last = app.runner.last();
  if (last) items.push({ label: `Repeat ${last}`, run: () => app.runCommand(last) });
  const recent = app.cmdline.recentCommands();
  if (recent.length) items.push({ label: 'Recent Input', sub: recent.map((r) => ({ label: r, run: () => app.runCommand(r) })) });
  const sel = app.store.get().selection;
  const when = new Set();
  if (sel.includes('round')) when.add('round');
  if (sel.some((k) => k.startsWith('leg:'))) when.add('leg');
  if (sel.some((k) => objIdOf(k))) when.add('object');
  const kinds = new Set(app.selectedObjects().map((o) => o.kind));
  // A command's menu entry, or its list of entries (one for each kind of selection); the same words are listed once.
  const entries = app.commands.flatMap((c) => (Array.isArray(c.menu) ? c.menu : c.menu ? [c.menu] : []).map((m) => ({ c, m })))
    .filter(({ m }) => (m.when === 'any' || when.has(m.when)) && (!m.kinds || m.kinds.some((k) => kinds.has(k))));
  const add = (list) => {
    const seen = new Set();
    for (const { c, m } of list) {
      if (seen.has(m.label)) continue;
      seen.add(m.label);
      items.push({ label: m.label, run: () => app.runCommand(c.name, m.args || []) });
    }
  };
  items.push({ sep: true });
  add(entries.filter(({ m }) => m.when !== 'any' && !m.group));
  items.push({ sep: true });
  for (const g of [...new Set(entries.map(({ m }) => m.group).filter(Boolean))]) {
    items.push({ label: g, sub: entries.filter(({ m }) => m.group === g).map(({ c, m }) => ({ label: m.label, run: () => app.runCommand(c.name, m.args || []) })) });
  }
  add(entries.filter(({ m }) => m.when === 'any' && !m.group));
  if (sel.length) items.push({ sep: true }, { label: 'Deselect All', run: () => app.select([]) });
  return items;
}

export function showDrawingMenu(app, e) {
  const spec = app.runner.waiting();
  const items = tidy(spec ? askingItems(app, spec) : idleItems(app));
  if (items.length) openMenu(items, e.clientX, e.clientY, { className: 'ctx' });
}
