// Prospector, the Toolspace's tree, in the CAD original's order: the project, then its Points, Surfaces and Alignments,
// its Roundabouts (each option with its Legs, Fastest paths and Checks) and its other Drawing Objects by kind, with
// counts and status icons. A click picks a branch, and what it holds is listed under the tree (ui/item-view.js); a
// double click opens or closes it, or zooms to an object; right click gives Create, Properties, Zoom to, Delete and the
// like. Drawn as a flat list of the rows on show, kept in step by key (ui/dom.js keyed), so a change writes only the
// rows it touches. A new branch: its rows in rowsOf() and its columns in COLUMNS.
import { h, ico, setText, setAttr, keyed, whole } from './dom.js';
import { openMenu } from './menu.js';
import { createItemView } from './item-view.js';
import { prefs } from '../app/prefs.js';
import { checkNotes } from './checks-view.js';
import { KINDS, objectsOf, typeNameOf, measuresOf } from '../engine/objects.js';
import { layerOf } from '../engine/layers.js';
import { mph1, quadrant, degrees } from '../engine/format.js';
import { roadChecks, roadWords } from '../engine/road-checks.js';
import { objKey } from '../app/selection.js';

const KIND_WORD = { through: 'through', left: 'left turn', right: 'right turn' };
/** The kinds with a branch of their own, and the command that makes one. The rest are Drawing Objects. */
const FOLDERS = [
  { kind: 'point', label: 'Points', make: ['POINT', 'Create Points...'], listed: true },
  { kind: 'surface', label: 'Surfaces', make: ['CREATESURFACE', 'Create Surface...'] },
  { kind: 'alignment', label: 'Alignments', make: ['CREATEALIGNMENT', 'Create Alignment...'] },
].filter((f) => KINDS.some((k) => k.kind === f.kind));
const OTHER = KINDS.filter((k) => !FOLDERS.some((f) => f.kind === k.kind));
const LIST_MIN = 70, LIST_FIRST = 190;

const f4 = (v) => (Number.isFinite(v) ? v.toFixed(4) : '');
const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '');
const col = (label, width, right = false) => ({ label, width, right });
const COLUMNS = {
  point: [col('Point Number', 82, true), col('Easting', 92, true), col('Northing', 92, true), col('Point Elevation', 94, true), col('Raw Description', 150)],
  surface: [col('Name', 130), col('Points', 58, true), col('Minimum Elevation', 116, true), col('Maximum Elevation', 118, true), col('Use', 110)],
  alignment: [col('Name', 130), col('Length', 80, true), col('Start Station', 88, true), col('End Station', 88, true), col('Curves', 56, true), col('Checks', 90)],
  objects: [col('Name', 130), col('Type', 110), col('Layer', 130)],
  options: [col('Name', 110), col('Inscribed Circle', 100, true), col('Legs', 44, true), col('Fastest Entry', 86, true), col('Checks', 130)],
  legs: [col('Name', 96), col('Bearing', 104, true), col('Fastest Entry', 86, true), col('Entry Angle', 80, true), col('Grade', 62, true)],
};

/** The status that speaks for several: the worst of them. */
function worst(list) {
  if (list.includes('fail')) return 'fail';
  if (list.includes('warn')) return 'warn';
  if (list.every((s) => s === 'pass' || s === 'info')) return list.includes('pass') ? 'pass' : 'info';
  return 'info';
}

/** What the object is listed with: the words of its cells and the values they sort by. */
export function itemOf(o, rules = {}) {
  if (o.kind === 'point') {
    const n = Number((/(\d+)$/.exec(o.id) || [])[1]);
    return { cells: [String(n), f4(o.at.x), f4(o.at.y), f4(o.at.z ?? NaN), o.description || ''], values: [n, o.at.x, o.at.y, o.at.z ?? null, o.description || ''] };
  }
  if (o.kind === 'surface') {
    let lo = Infinity, hi = -Infinity;
    for (const p of o.points) { if (p.z < lo) lo = p.z; if (p.z > hi) hi = p.z; }
    const use = o.use === 'ground' ? 'Existing ground' : o.use === 'other' ? 'Not the ground' : '';
    return { cells: [o.name, whole(o.points.length), f2(lo), f2(hi), use], values: [o.name, o.points.length, lo, hi, use] };
  }
  if (o.kind === 'alignment') {
    const m = Object.fromEntries(measuresOf(o).map((x) => [x.id || x.label, x]));
    const at = (id) => (m[id] ? m[id].text ?? f2(m[id].value) : ''), v = (id) => (m[id] ? m[id].value : null);
    const words = roadWords(roadChecks([o], rules)[0]);
    return { cells: [o.name, at('length'), at('start'), at('end'), at('curves'), words], values: [o.name, v('length'), v('start'), v('end'), v('curves'), words] };
  }
  const type = typeNameOf(o), layer = layerOf(o);
  return { cells: [o.name, type, layer], values: [o.name, type, layer] };
}

const MOST_ROWS = 40;   // of one kind in the tree itself; the list under it holds them all

export function createProspector(app, body) {
  const tree = h('div', { class: 'tree', role: 'tree', 'aria-label': 'Prospector' });
  const items = createItemView({ onPick: (r) => { if (r.row) choose(r.row, false); }, onOpen: (r) => { if (r.row) zoomTo(r.row); }, onMenu: (r, x, y) => { if (r.row) { choose(r.row, false); menu(r.row, x, y); } } });
  const listName = h('span'), listGrip = h('div', { class: 'iv-grip', title: 'Drag to make the list taller' }), list = h('div', { class: 'iv', hidden: true }, listGrip, h('div', { class: 'iv-title' }, listName), items.el);
  body.append(tree, list);
  const open = new Set(prefs.get('prospector.open', ['project', 'options', 'opt:A', 'legs:A', 'objects', ...KINDS.map((k) => `kind:${k.kind}`)]));
  const shut = new Set(prefs.get('prospector.shut', []));   // branches of notes are open unless she closed them
  let picked = null, rows = [], listed = [];
  const save = () => { prefs.set('prospector.open', [...open]); prefs.set('prospector.shut', [...shut]); };
  const isOpen = (r) => (r.notesBranch ? !shut.has(r.key) : open.has(r.key));

  function rowsOf(st, current) {
    const p = st.project, objects = objectsOf(p), out = [], add = (r) => out.push(r);
    add({ key: 'project', depth: 0, icon: 'project', label: p.name, branch: true });
    if (!open.has('project')) return out;
    for (const f of FOLDERS) {
      const mine = objects.filter((o) => o.kind === f.kind);
      add({ key: `kind:${f.kind}`, depth: 1, icon: f.kind, label: f.label, count: mine.length, branch: !f.listed && mine.length > 0, list: f.kind, folder: f });
      if (f.listed || !open.has(`kind:${f.kind}`)) continue;
      const verdict = f.kind === 'alignment' ? new Map(roadChecks(mine, p.rules).map((c) => [c.object, c.status])) : null;
      for (const o of mine.slice(0, MOST_ROWS)) add({ ...objectRow(o, 2), status: verdict ? verdict.get(o.id) : null });
      moreRow(add, mine.length, f.kind, 2);
    }
    add({ key: 'options', depth: 1, icon: 'roundabout', label: 'Roundabouts', count: p.options.length, branch: true, list: 'options' });
    for (const o of open.has('options') ? p.options : []) optionRows(o, current, add);
    const other = objects.filter((o) => OTHER.some((k) => k.kind === o.kind));
    add({ key: 'objects', depth: 1, icon: 'folder', label: 'Drawing Objects', count: other.length, branch: other.length > 0, list: 'objects' });
    if (!open.has('objects')) return out;
    for (const k of OTHER) {
      const mine = other.filter((o) => o.kind === k.kind);
      if (!mine.length) continue;
      add({ key: `kind:${k.kind}`, depth: 2, icon: k.kind, label: k.plural.replace(/^./, (c) => c.toUpperCase()), count: mine.length, branch: true, list: k.kind });
      if (open.has(`kind:${k.kind}`)) { for (const o of mine.slice(0, MOST_ROWS)) add(objectRow(o, 3)); moreRow(add, mine.length, k.kind, 3); }
    }
    return out;
  }

  /** What stands for the rest of a long branch: a click on it opens the list under the tree. */
  const moreRow = (add, n, kind, depth) => { if (n > MOST_ROWS) add({ key: `more:${kind}`, depth, icon: null, label: `${whole(n - MOST_ROWS)} more, in the list below`, more: `kind:${kind}` }); };
  const objectRow = (o, depth) => ({ key: `object:${o.id}`, depth, icon: o.kind, label: o.name, obj: objKey(o.id), object: o.id });
  const legRow = (option, l, status = null) => ({ key: `leg:${option}:${l.id}`, depth: 4, icon: 'leg', label: l.name, status, option, obj: `leg:${l.id}` });
  const optionRow = (o, status = null) => ({ key: `opt:${o.id}`, depth: 2, icon: 'roundabout', label: o.name, status, branch: true, option: o.id, obj: 'round' });
  const statusOf = (res) => (!res ? 'info' : !res.ok ? 'fail' : worst(res.checks.map((c) => c.status)));

  function optionRows(o, current, add) {
    const res = app.toldOf(o), built = res && res.ok;
    add({ ...optionRow(o, statusOf(res)), strong: o.id === current.id });
    if (!open.has(`opt:${o.id}`)) return;
    add({ key: `legs:${o.id}`, depth: 3, icon: 'folder', label: 'Legs', count: o.round.legs.length, branch: true, option: o.id, list: 'legs' });
    for (const l of open.has(`legs:${o.id}`) ? o.round.legs : []) {
      add(legRow(o.id, l, built ? worst(res.checks.flatMap((c) => c.items.filter((it) => it.leg === l.id).map((it) => it.status)).concat(['pass'])) : 'info'));
    }
    const moves = built ? res.movements : [];
    add({ key: `paths:${o.id}`, depth: 3, icon: 'paths', label: 'Fastest paths', count: moves.length, branch: true, option: o.id });
    if (open.has(`paths:${o.id}`)) {
      const name = (id) => (o.round.legs.find((l) => l.id === id) || {}).name || id;
      for (const m of moves) {
        const v = m.ok ? Math.max(...['V1', 'V2', 'V3', 'V4', 'V5'].map((k) => m.V[k] || 0)) : null;
        add({ key: `path:${o.id}:${m.id}`, depth: 4, icon: 'path', label: `${name(m.from)} to ${name(m.to)}, ${KIND_WORD[m.kind] || m.kind}${v ? `: top ${Math.round(v)} mph` : ''}`, status: m.ok ? null : 'fail', option: o.id, movement: m.id });
      }
    }
    const checks = res ? res.checks : [];
    add({ key: `checks:${o.id}`, depth: 3, icon: 'check', label: 'Checks', count: checks.length, branch: true, option: o.id, status: checks.length ? worst(checks.map((c) => c.status)) : null });
    for (const c of open.has(`checks:${o.id}`) ? checks : []) {
      // A check with notes (a corner built tighter, an island built longer) opens to show them, until she closes it.
      const notes = checkNotes(c), key = `check:${o.id}:${c.id}`;
      add({ key, depth: 4, icon: null, label: c.title, status: c.status, option: o.id, check: c.id, branch: notes.length > 0, notesBranch: notes.length > 0, count: notes.length || null });
      if (notes.length && isOpen({ key, notesBranch: true })) notes.forEach((n, i) => add({ key: `${key}:note:${i}`, depth: 5, icon: null, label: n.text, status: n.status, option: o.id, check: c.id, note: true }));
    }
  }

  /** The list for a branch: { columns, rows } with a row of the tree behind each, so a click on it does the same. */
  function listOf(r, st) {
    const p = st.project, objects = objectsOf(p);
    if (r.list === 'options') {
      return p.options.map((o) => {
        const res = app.toldOf(o), built = res && res.ok, bad = built ? res.checks.filter((c) => c.status === 'fail' || c.status === 'warn').length : 0;
        const v = built && res.headline.worstEntrySpeed ? res.headline.worstEntrySpeed.value : null, words = !built ? (res ? 'Cannot be built' : '') : bad ? `${bad} to look at` : 'All pass';
        return { cells: [o.name, `${f2(o.round.icd)} ft`, String(o.round.legs.length), v === null ? '' : mph1(v), words], values: [o.name, o.round.icd, o.round.legs.length, v, words], row: optionRow(o) };
      });
    }
    if (r.list === 'legs') {
      const o = p.options.find((x) => x.id === r.option), res = o && app.toldOf(o), built = res && res.ok ? res.legs : [], used = res && res.grading && res.grading.used ? res.grading.used.legs : {};
      return !o ? [] : o.round.legs.map((l) => {
        const g = built.find((x) => x.id === l.id), v = g ? Math.max(g.V.V1 ?? 0, g.V.V5 ?? 0) || null : null, phi = g && g.entryAngle && Number.isFinite(g.entryAngle.phi) ? g.entryAngle.phi : null, grade = used[l.id] ? used[l.id].grade : null;
        return { cells: [l.name, quadrant(l.bearing), v === null ? '' : mph1(v), phi === null ? '' : degrees(phi), grade === null ? '' : `${f2(grade)}%`], values: [l.name, l.bearing, v, phi, grade], row: legRow(o.id, l) };
      });
    }
    const kinds = r.list === 'objects' ? OTHER.map((k) => k.kind) : [r.list];
    return objects.filter((o) => kinds.includes(o.kind)).map((o) => ({ ...itemOf(o, p.rules), row: objectRow(o, 0) }));
  }

  function make() {
    const parts = { caret: h('span', { class: 'tw' }), iconSlot: h('span', { class: 'ti' }), label: h('span', { class: 'tl' }), count: h('span', { class: 'tc' }), status: h('span', { class: 'ts' }) };
    const row = h('div', { class: 'tr', role: 'treeitem', tabindex: '-1' }, Object.values(parts));
    row.__parts = parts;
    parts.caret.addEventListener('click', (e) => { e.stopPropagation(); toggle(row.__r); });
    row.addEventListener('click', () => choose(row.__r));
    row.addEventListener('dblclick', () => { if (row.__r.branch && !row.__r.check) toggle(row.__r); else zoomTo(row.__r); });
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); pick(row.__r); menu(row.__r, e.clientX, e.clientY); });
    return row;
  }

  function update(row, r) {
    row.__r = r;
    const { caret, iconSlot, label, count, status } = row.__parts;
    row.style.paddingLeft = `${4 + r.depth * 12}px`;
    const caretName = r.branch ? (isOpen(r) ? 'caretDown' : 'caretRight') : '';
    if (caret.__n !== caretName) { caret.__n = caretName; caret.innerHTML = ''; if (caretName) caret.append(ico(caretName, 16)); }
    if (iconSlot.__n !== r.icon) { iconSlot.__n = r.icon; iconSlot.innerHTML = ''; if (r.icon) iconSlot.append(ico(r.icon, 16)); }
    setText(label, r.label);
    setAttr(label, 'title', r.label);
    setText(count, r.count != null ? `(${r.count})` : '');
    const st = r.status || '';
    if (status.__n !== st) { status.__n = st; status.innerHTML = ''; if (st) status.append(ico(st, 16)); setAttr(status, 'title', st ? { pass: 'Pass', warn: 'Warning', fail: 'Fails', info: 'For information' }[st] : null); }
    setAttr(row, 'aria-expanded', r.branch ? String(isOpen(r)) : null);
    setAttr(row, 'aria-selected', String(picked === r.key));
    row.classList.toggle('current', picked === r.key);
    row.classList.toggle('strong', !!r.strong);
  }

  function toggle(r) {
    if (!r.branch) return;
    if (r.notesBranch) { if (shut.has(r.key)) shut.delete(r.key); else shut.add(r.key); }
    else if (open.has(r.key)) open.delete(r.key); else open.add(r.key);
    save();
    app.request('tree');
  }

  function pick(r) { picked = r.key; app.request('tree'); }

  /** Picks a row: the branch whose list is shown (from the tree only), its option on screen, its object selected, its check marked. */
  function choose(r, fromTree = true) {
    if (r.more) { picked = r.more; app.request('tree'); return; }
    if (fromTree) pick(r);
    if (r.option && r.option !== app.option().id && (r.obj || r.check || r.movement)) app.setOption(r.option);
    if (r.obj) app.select([r.obj]);
    if (r.check) app.focusCheck(r.check);
  }

  function zoomTo(r) {
    if (r.option && r.option !== app.option().id) app.setOption(r.option);
    if (r.more) choose(r);
    else if (r.obj) app.zoomToKeys([r.obj]);
    else if (r.check) app.focusCheck(r.check, true);
    else if (r.movement) app.zoomToWhere({ movements: [r.movement] });
    else app.zoomExtents();
  }

  function menu(r, x, y) {
    const run = (label, cmd, before = () => choose(r, false)) => ({ label, run: () => { before(); app.runCommand(cmd); } });
    const list = [], sep = { sep: true }, properties = { label: 'Properties...', run: () => { choose(r, false); app.ui.properties.open(); } }, zoom = { label: 'Zoom to', run: () => { choose(r, false); zoomTo(r); } };
    const nothing = () => app.select([]), all = () => app.select(listOf(r, app.store.get()).map((it) => it.row.obj));
    if (r.key.startsWith('opt:')) {
      list.push({ label: 'Make Current', disabled: r.option === app.option().id, run: () => app.setOption(r.option) }, run('Copy to a New Option', 'OPTION'), sep, properties, zoom, sep,
        run('Rename...', 'RENAME', () => { app.setOption(r.option); nothing(); }), run('Delete...', 'DELETEOPTION'));
    } else if (r.obj && r.obj.startsWith('leg:')) {
      list.push(properties, zoom, sep, run('Rename...', 'RENAME'), run('Delete', 'ERASE'));
    } else if (r.object) {
      list.push(properties, zoom, { label: 'Object Viewer...', run: () => { choose(r, false); app.runCommand('OBJECTVIEWER'); } });
      if (r.icon === 'surface') list.push(run('Edit Elevations...', 'EDITELEVATIONS'), run('Use as Existing Ground', 'EXISTINGGROUND'));
      if (r.icon === 'alignment') list.push({ label: 'Profile...', run: () => { choose(r, false); app.ui.panorama.show('profile'); } });
      list.push(sep, run('Rename...', 'RENAME'), run('Delete', 'ERASE'));
    } else if (r.check) {
      list.push({ label: 'Show in Checks', run: () => { choose(r); app.ui.panorama.show('checks'); } }, { label: 'Zoom to', run: () => zoomTo(r) });
    } else if (r.movement) {
      list.push({ label: 'Zoom to', run: () => zoomTo(r) });
    } else if (r.more) {
      list.push({ label: 'Show the List', run: () => choose(r) });
    } else {
      if (r.folder) list.push(run(r.folder.make[1], r.folder.make[0], nothing), sep);
      if (r.key === 'options') list.push(run('Create Roundabout...', 'OPTION', nothing), sep);
      if (r.count && (r.folder || r.key === 'objects' || r.key.startsWith('kind:'))) list.push({ label: 'Select', run: all }, { label: 'Zoom to', run: () => { all(); app.zoomToKeys(app.store.get().selection); } }, sep);
      if (r.branch) list.push({ label: isOpen(r) ? 'Collapse' : 'Expand', run: () => toggle(r) });
      list.push({ label: 'Zoom Extents', run: () => app.zoomExtents() });
    }
    openMenu(list, x, y);
  }

  // The arrow keys walk the tree once it has been clicked, as in the CAD original; F2 renames what is picked.
  tree.addEventListener('keydown', (e) => {
    const i = rows.findIndex((r) => r.key === picked), r = rows[i];
    if (!r || e.ctrlKey || e.metaKey || e.altKey) return;
    const go = (n) => { const next = rows[n]; if (next) { pick(next); const el = [...tree.children].find((x) => x.__r && x.__r.key === next.key); if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); } } };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'ArrowRight') { if (r.branch && !isOpen(r)) toggle(r); else go(i + 1); }
    else if (e.key === 'ArrowLeft') { if (r.branch && isOpen(r)) toggle(r); else { let n = i - 1; while (n > 0 && rows[n].depth >= r.depth) n--; go(n); } }
    else if (e.key === 'F2' && (r.object || (r.obj && r.obj.startsWith('leg:')) || r.key.startsWith('opt:'))) { choose(r); if (r.obj === 'round') app.select([]); app.runCommand('RENAME'); }
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  let height = prefs.get('prospector.list', LIST_FIRST);
  const fit = () => { list.style.height = `${Math.max(LIST_MIN, Math.min(height, Math.round((body.clientHeight || 600) * 0.7)))}px`; };
  listGrip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    listGrip.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = list.offsetHeight;
    const move = (ev) => { height = Math.max(LIST_MIN, h0 + y0 - ev.clientY); fit(); items.draw(); };
    const up = () => { listGrip.removeEventListener('pointermove', move); listGrip.removeEventListener('pointerup', up); prefs.set('prospector.list', Math.round(height)); };
    listGrip.addEventListener('pointermove', move);
    listGrip.addEventListener('pointerup', up);
  });

  /** The list under the tree, written again only when what it lists, or what is selected, has changed. */
  function showList(st, current) {
    const r = rows.find((x) => x.key === picked), has = !!(r && r.list);
    if (list.hidden === has) list.hidden = !has;
    if (!has) { listed = []; return; }
    const o = r.option ? st.project.options.find((x) => x.id === r.option) : null;
    const now = [r.key, st.project, st.selection, current.id, ...(r.list === 'options' ? st.project.options.map((x) => app.toldOf(x)) : [o && app.toldOf(o)])];
    if (now.length === listed.length && now.every((v, i) => v === listed[i])) return;
    listed = now;
    fit();
    const columns = COLUMNS[r.list] || COLUMNS.objects;
    setText(listName, r.option && r.list === 'legs' ? `${r.label}, ${o.name}` : r.label);
    items.show({ key: r.key, columns, rows: listOf(r, st).map((it) => ({ ...it, picked: it.row.obj !== 'round' ? st.selection.includes(it.row.obj) && (!it.row.option || it.row.option === current.id) : it.row.option === current.id })) });
  }

  return {
    update(st, current) {
      if (!st.project || !current) return;
      rows = rowsOf(st, current);
      keyed(tree, rows, (r) => r.key, make, update);
      showList(st, current);
    },
  };
}
