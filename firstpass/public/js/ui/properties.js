// The Properties palette: a dropdown naming the selection ("Roundabout", "Leg (1)", "Line (3)", "All (5)" with each kind to
// choose from, "No selection"), three buttons beside it (whether a click adds to the selection, Select Objects, Quick
// Select), then category rows (General, Geometry, Approach, Entry, Exit, Splitter island, Results) with name and value
// columns. The rows come from
// the engine's parameters table (label, unit, min, max, step; help is the tooltip); values are edited in place and
// change the drawing through the change ops. Read-only rows: Results (R1 to R5, V1 to V5), and under each asked value
// an "As built" row with the value the engine built, shown only when the two differ. Rows rebuild only when the selection changes; otherwise only
// the values that changed are written. A new parameter appears here by itself; a new group maps in CATEGORY.
// Selected objects (lines, arcs, points, surfaces) show their own rows, from their kind's sheet (ui/object-rows.js): a
// choice such as Layer opens as a list, a text's Contents as a box of lines, and a polyline's Current Vertex steps from
// one to the next with a cross on it in the drawing. Several kinds at once share the General rows.
import { PARAMS, LEG_PARAMS, ROUND_PARAMS, legField } from '../engine/index.js';
import { h, ico, setText, setAttr, setClass, showValue, whole } from './dom.js';
import { zoneText } from '../app/sample.js';
import { prefs } from '../app/prefs.js';
import { selectedObjects } from '../app/selection.js';
import { typeNameOf } from '../engine/objects.js';
import { quadrant } from '../engine/format.js';
import { parseBearing } from '../commands/parser.js';
import { layersOf } from '../engine/layers.js';
import { objectRows } from './object-rows.js';

export const CATEGORY = { Location: 'Geometry', Circle: 'Geometry', 'Leg position': 'Geometry', 'Leg approach': 'Approach', 'Leg entry': 'Entry', 'Leg exit': 'Exit', 'Leg splitter island': 'Splitter island' };
const ORDER = ['General', 'Information', 'Text', 'Surface style', 'Statistics', 'Geometry', 'Elevation', 'Approach', 'Entry', 'Exit', 'Splitter island', 'Crosswalk', 'Profile', 'Misc', 'Design', 'Results'];
const categoryOf = (p) => CATEGORY[p.group] || p.group.replace(/^Leg /, '').replace(/^./, (c) => c.toUpperCase());
const VARIES = '*VARIES*';
/** A parameter's value as shown: with two decimals and its unit, or as a survey writes it when it is a bearing. */
const shown = (p, v) => (p.bearing && typeof v === 'number' ? quadrant(v) : showValue(v, p.unit, 2));
/** A bearing typed into a row: { ok, value } or { ok: false, error }. */
function bearingOf(p, text, tail = '') {
  const value = parseBearing(text);
  return value === null ? { ok: false, error: `${p.label} must be a bearing: degrees clockwise from north, or as N45d30'E${tail}.` } : { ok: true, value };
}
/** The value the surface is built with where a row is left to the ground, or null while it is not known. */
const usedOf = (result, field, legId = null) => { const u = result && result.grading && result.grading.ground ? result.grading.used : null, at = u && (legId === null ? u : u.legs[legId]); return at && typeof at[field] === 'number' ? at[field] : null; };

export function createProperties(app, body) {
  const pick = h('select', { class: 'pr-pick', 'aria-label': 'Selection' });
  const tool = (icon, tip, text, run) => { const b = h('button', { type: 'button', class: 'pr-tool', 'data-tip': tip, 'data-tip-text': text, 'aria-label': tip }, ico(icon, 16)); b.addEventListener('click', run); return b; };
  const addBtn = tool('pickAdd', 'Toggle value of PICKADD', 'On, each click adds to what is selected. Off, a click selects that object alone and Shift adds.', () => { app.setPickAdd(!app.pickAdd()); showPickAdd(); });
  const showPickAdd = () => addBtn.setAttribute('aria-pressed', String(app.pickAdd()));
  showPickAdd();
  const tools = h('div', { class: 'pr-tools' }, addBtn,
    tool('select', 'Select Objects', 'Pick objects in the drawing, then press Enter.', () => app.runCommand('SELECT')),
    tool('quickSelect', 'Quick Select', 'Selects every object of one kind, on one layer.', () => app.runCommand('QSELECT')));
  const table = h('div', { class: 'pr-table', role: 'grid' });
  const help = h('div', { class: 'pr-help' });
  body.append(h('div', { class: 'pr-head' }, pick, tools), table, help);
  let structureKey = '', filter = 'all', vertex = 0, vertexOf = '', stepped = false;
  const collapsed = new Set(prefs.get('properties.collapsed', []));
  let rows = [];

  pick.addEventListener('change', () => { filter = pick.value; structureKey = ''; app.request(); });

  function rowsFor(st, option, legs) {
    const out = [];
    const hasRound = st.selection.includes('round');
    const all = selectedObjects(st);
    const objects = filter.startsWith('t:') ? all.filter((o) => typeNameOf(o) === filter.slice(2)) : all;
    const groups = (hasRound ? 1 : 0) + (legs.length ? 1 : 0) + (all.length ? 1 : 0);
    const kind = filter === 'round' || filter === 'leg' ? filter : objects.length && (filter !== 'all' || groups === 1) ? 'obj'
      : groups > 1 ? (legs.length && !all.length ? 'leg' : 'mixed') : hasRound ? 'round' : legs.length ? 'leg' : 'none';
    if (kind === 'mixed') {
      out.push({ cat: 'General', key: 'x-n', label: 'Selected', get: () => String((hasRound ? 1 : 0) + legs.length + all.length) });
      return { kind, rows: out };
    }
    if (kind === 'obj') {
      const spec = objectRows(objects, {
        op: app.op,
        // One set_object per selected object, in as few changes as the server takes (more than 60 objects take several).
        change: (ops) => app.changeAll(ops),
        current: () => app.objects(),
        layers: layersOf(st.project).map((l) => l.name),
        shapeOf: (o) => app.shapes.entry(o).shape,
        vertex, epsg: st.project.epsg, rules: st.project.rules,
      });
      return { kind, rows: spec.rows, key: spec.key };
    }
    if (kind === 'none') {
      out.push({ cat: 'General', key: 'p-name', label: 'Project', get: (s) => s.project.name });
      out.push({ cat: 'General', key: 'p-opt', label: 'Option on screen', get: () => app.option().name });
      out.push({ cat: 'General', key: 'p-n', label: 'Options', get: (s) => String(s.project.options.length) });
      out.push({ cat: 'General', key: 'p-zone', label: 'Coordinates', get: (s) => zoneText(s.project.epsg) });
      out.push({ cat: 'General', key: 'p-site', label: 'Site', get: (s) => (s.project.site ? `${s.project.site.lat.toFixed(5)}, ${s.project.site.lon.toFixed(5)}` : '-') });
      out.push({ cat: 'Results', key: 'r-head', label: 'Checks', res: (r) => countWords(r) });
      return { kind, rows: out };
    }
    if (kind === 'round') {
      out.push({ cat: 'General', key: 'g-name', label: 'Option name', text: true, get: () => app.option().name, set: (v) => app.change([app.op.renameOption(app.option().id, v)]) });
      out.push({ cat: 'General', key: 'g-kind', label: 'Object', get: () => 'Roundabout, single lane' });
      out.push({ cat: 'General', key: 'g-legs', label: 'Legs', get: () => String(app.round().legs.length) });
      for (const p of ROUND_PARAMS) out.push(paramRow(p, () => [p.path]));
      out.push({ cat: 'Results', key: 'r-entry', label: 'Fastest entry', res: (r) => headlineValue(r, 'entry') });
      out.push({ cat: 'Results', key: 'r-drop', label: 'Largest speed difference', res: (r) => headlineValue(r, 'drop') });
      out.push({ cat: 'Results', key: 'r-land', label: 'Land take', res: (r) => (r.ok ? `${whole(r.headline.landTake.sqft)} sq ft (${r.headline.landTake.acres.toFixed(2)} acres)` : '-') });
      const earth = (read) => (r) => (r.grading && r.grading.ground && r.grading.cut !== null ? read(r.grading) : '-');
      out.push({ cat: 'Results', key: 'r-cut', label: 'Cut', res: earth((g) => `${whole(g.cut)} cu yd`) });
      out.push({ cat: 'Results', key: 'r-fill', label: 'Fill', res: earth((g) => `${whole(g.fill)} cu yd`) });
      out.push({ cat: 'Results', key: 'r-net', label: 'Net', res: earth((g) => `${whole(Math.abs(g.net))} cu yd ${g.net >= 0 ? 'to bring in' : 'to take away'}`) });
      out.push({ cat: 'Results', key: 'r-checks', label: 'Checks', res: (r) => countWords(r) });
      return { kind, rows: out };
    }
    const ids = legs.map((l) => l.id);
    out.push({ cat: 'General', key: 'g-legname', label: 'Name', text: true, get: () => same(app.selectedLegs().map((l) => l.name)),
      set: (v) => app.change(ids.map((id) => app.op.set(option.id, `legs.${id}.name`, v))) });
    out.push({ cat: 'General', key: 'g-legid', label: 'Leg id', get: () => same(app.selectedLegs().map((l) => l.id)) });
    for (const p of LEG_PARAMS) {
      const f = legField(p);
      out.push(paramRow(p, () => ids.map((id) => `legs.${id}.${f}`), f));
      // Right under the asked value, the value as built, shown only when the engine built something else.
      out.push({ cat: categoryOf(p), key: `r-built-${f}`, label: 'As built', sub: true, full: `${p.label} as built`, built: f, res: (r) => builtValue(r, ids, f, p.unit, app.selectedLegs()) });
      if (f === 'splitterWidth') {
        // Shown when the engine reports it: how wide the island is where it meets the circle.
        out.push({ cat: categoryOf(p), key: 'r-splitter-circle', label: 'Where it meets the circle', sub: true, full: 'Splitter island width where it meets the circle', built: 'splitterWidthAtCircle',
          res: (r) => (r && r.ok && r.legs.some((L) => typeof L.splitterWidthAtCircle === 'number') ? legResult(r, ids, (L) => L.splitterWidthAtCircle, 'ft') : null) });
      }
    }
    for (const k of ['R1', 'R2', 'R3', 'R4', 'R5']) out.push({ cat: 'Results', key: `r-${k}`, label: `${k}, ${RADIUS_WORDS[k]}`, res: (r) => legResult(r, ids, (L) => L.R[k], 'ft') });
    for (const k of ['V1', 'V2', 'V3', 'V4', 'V5']) out.push({ cat: 'Results', key: `r-${k}`, label: `${k}, ${SPEED_WORDS[k]}`, res: (r) => legResult(r, ids, (L) => L.V[k], 'mph') });
    const road = (read, unit) => (r) => { const g = r.grading; if (!g || !g.placed) return '-'; return legResult({ ok: true, legs: g.legs.map((L) => ({ id: L.leg, L })) }, ids, (x) => read(x.L), unit, 2); };
    out.push({ cat: 'Profile', key: 'r-z-circle', label: 'Elevation at the circle', res: road((L) => L.start.z, 'ft') });
    out.push({ cat: 'Profile', key: 'r-z-tie', label: 'Elevation at the tie-in', res: road((L) => (L.met ? L.tie.z : null), 'ft') });
    out.push({ cat: 'Profile', key: 'r-steepest', label: 'Steepest grade', res: road((L) => L.steepest, 'percent') });
    return { kind, rows: out };
  }

  function paramRow(p, paths, field) {
    if (p.auto) return groundRow(p, paths, field);
    return {
      cat: categoryOf(p), key: `p-${p.path}`, label: p.label, param: p, help: p.help,
      get: () => {
        const round = app.round();
        const vals = field ? app.selectedLegs().map((l) => l[field]) : [p.path.startsWith('center.') ? round.center[p.path.slice(7)] : round[p.path]];
        const v = same(vals);
        return v === VARIES ? VARIES : shown(p, v);
      },
      raw: () => {
        const round = app.round();
        const vals = field ? app.selectedLegs().map((l) => l[field]) : [p.path.startsWith('center.') ? round.center[p.path.slice(7)] : round[p.path]];
        const v = same(vals);
        return p.bearing && typeof v === 'number' ? quadrant(v) : v;
      },
      ...(p.bearing ? { text: true, parse: (text) => bearingOf(p, text) } : {}),
      set: (v) => app.change(paths().map((path) => app.op.set(app.option().id, path, v))),
    };
  }

  /** A row that may be left to the ground: it then shows the value the ground gives, and clearing it goes back to that. */
  function groundRow(p, paths, field) {
    const vals = () => (field ? app.selectedLegs().map((l) => l[field] ?? null) : [app.round()[p.path] ?? null]), low = p.auto.toLowerCase();
    return {
      cat: categoryOf(p), key: `p-${p.path}`, label: p.label, param: p, help: p.help, more: `Clear it for ${low}.`,
      get: (st, result) => {
        const v = same(vals());
        if (v === VARIES) return VARIES;
        if (v !== null) return shown(p, v);
        const used = same(field ? app.selectedLegs().map((l) => usedOf(result, field, l.id)) : [usedOf(result, p.path)]);
        return used === null ? p.auto : used === VARIES ? VARIES : `${shown(p, used)}, ${low}`;
      },
      raw: () => { const v = same(vals()); return p.bearing && typeof v === 'number' ? quadrant(v) : v; },
      text: !!p.bearing,
      parse: (text) => {
        if (text === '' || new RegExp(`^(${low}|ground|auto)$`, 'i').test(text)) return { ok: true, value: null };
        if (p.bearing) return bearingOf(p, text, `, or empty for ${low}`);
        const v = Number(text.replace(/\s*(ft|percent|%|degrees?|deg|\u00b0|')\s*$/i, ''));
        return Number.isFinite(v) ? { ok: true, value: v } : { ok: false, error: `${p.label} must be a number in ${p.unit}, or empty for ${low}.` };
      },
      set: (v) => app.change(paths().map((path) => app.op.set(app.option().id, path, v))),
    };
  }

  function build(spec, st) {
    table.textContent = '';
    rows = [];
    const cats = ORDER.filter((c) => spec.rows.some((r) => r.cat === c)).concat([...new Set(spec.rows.map((r) => r.cat))].filter((c) => !ORDER.includes(c)));
    for (const cat of cats) {
      const head = h('button', { type: 'button', class: 'pr-cat', 'aria-expanded': collapsed.has(cat) ? 'false' : 'true' }, ico(collapsed.has(cat) ? 'caretRight' : 'caretDown', 16), h('span', { text: cat }));
      const group = h('div', { class: 'pr-group', hidden: collapsed.has(cat) });
      head.addEventListener('click', () => {
        if (collapsed.has(cat)) collapsed.delete(cat); else collapsed.add(cat);
        prefs.set('properties.collapsed', [...collapsed]);
        structureKey = '';
        app.request();
      });
      table.append(head, group);
      for (const r of spec.rows.filter((x) => x.cat === cat)) {
        const name = h('div', { class: `pr-name${r.sub ? ' sub' : ''}`, text: r.label, title: r.help || r.full || r.label });
        const val = h('div', { class: `pr-val${r.set ? ' edit' : ''}${r.res ? ' ro' : ''}`, tabindex: r.set ? '0' : null, 'data-key': r.key });
        const el = h('div', { class: 'pr-row', role: 'row', 'data-key': r.key }, name, val);
        if (r.type === 'vertex') {
          const go = (d) => { vertex = (vertex + d + r.of) % r.of; stepped = true; app.request(); };
          val.classList.add('step');
          val.append(h('span', { class: 'pr-step-n' }), h('button', { type: 'button', class: 'pr-step', 'aria-label': 'Previous vertex', onclick: () => go(-1) }, ico('caretLeft', 16)), h('button', { type: 'button', class: 'pr-step', 'aria-label': 'Next vertex', onclick: () => go(1) }, ico('caretRight', 16)));
        }
        if (r.help) { el.dataset.tip = r.label; el.dataset.tipText = r.help; if (r.param) el.dataset.tipMore = `From ${r.param.min} to ${r.param.max} ${r.param.unit}.${r.more ? ` ${r.more}` : ''}`; }
        if (r.set) {
          const start = () => edit(r, val);
          val.addEventListener('click', start);
          val.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); start(); } });
          el.addEventListener('click', () => { setText(help, r.help || ''); });
        }
        group.append(el);
        rows.push({ r, val, el });
      }
    }
    void st;
  }

  /** A value chosen from a list: Layer, Closed, Use as. */
  function choose(r, val) {
    const cur = r.raw();
    const sel = h('select', { class: 'pr-input', 'aria-label': r.label });
    if (cur === VARIES) sel.append(h('option', { value: '', text: VARIES }));
    r.options.forEach((o, i) => sel.append(h('option', { value: String(i), text: o.label })));
    const at = r.options.findIndex((o) => (o.value ?? null) === (cur ?? null));
    if (at >= 0) sel.value = String(at);
    val.textContent = '';
    val.__t = undefined;
    val.append(sel);
    sel.focus();
    if (sel.showPicker) { try { sel.showPicker(); } catch { /* the list opens on the next click */ } }
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const o = sel.value === '' ? null : r.options[Number(sel.value)];
      sel.remove();
      val.__t = undefined;
      if (save && o && Number(sel.value) !== at) { const res = r.set(o.value); if (res && !res.ok) app.echo(res.error, 'error'); }
      app.request();
    };
    sel.addEventListener('change', () => finish(true));
    sel.addEventListener('blur', () => finish(false));
    sel.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
  }

  const editing = (val) => !!val.querySelector('input, select, textarea');

  function edit(r, val) {
    if (editing(val)) return;
    if (r.options) { choose(r, val); return; }
    const cur = r.raw ? r.raw() : r.get(app.store.get());
    // An object's coordinates and levels are shown in full (to the thousandth of a foot), so Enter on them changes nothing.
    const first = cur === VARIES || cur == null ? '' : r.text || r.exact ? String(cur) : String(Math.round(cur * 100) / 100);
    const input = r.lines ? h('textarea', { class: 'pr-input pr-lines', rows: '3', 'aria-label': r.label }, first) : h('input', { class: 'pr-input', type: 'text', value: first, 'aria-label': r.label });
    val.textContent = '';
    val.__t = undefined;
    val.append(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const text = input.value.trim();
      input.remove();
      val.__t = undefined;
      if (save && text !== first && (text !== '' || (r.parse && r.parse('').ok))) {
        let v = text;
        if (r.parse) {
          const got = r.parse(text);
          if (!got.ok) { app.echo(got.error, 'error'); app.request(); return; }
          v = got.value;
        } else if (!r.text) {
          v = Number(text.replace(/\s*(ft|mph|degrees?|deg|')\s*$/i, ''));
          if (!Number.isFinite(v)) { app.echo(`${r.label} must be a number${r.param ? ` in ${r.param.unit}` : ''}.`, 'error'); app.request(); return; }
        }
        const res = r.set(v);
        if (res && !res.ok) app.echo(res.error, 'error');
      }
      app.request();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !(r.lines && e.shiftKey)) { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if (e.key === 'Tab') { finish(true); }
    });
    input.addEventListener('blur', () => finish(true));
  }

  return {
    update(st, option, legs, result) {
      if (!option) return;
      const hasRound = st.selection.includes('round');
      const objects = selectedObjects(st);
      const types = [];
      if (hasRound) types.push(['round', 'Roundabout (1)']);
      if (legs.length) types.push(['leg', `Leg (${legs.length})`]);
      const counts = new Map();
      for (const o of objects) { const t = typeNameOf(o); counts.set(t, (counts.get(t) || 0) + 1); }
      for (const [t, n] of counts) types.push([`t:${t}`, `${t} (${n})`]);
      // The stepper starts at the first vertex of whatever is selected next.
      const only = objects.length === 1 ? objects[0] : null;
      if (vertexOf !== (only ? only.id : '')) { vertexOf = only ? only.id : ''; vertex = 0; stepped = false; }
      if (only && Array.isArray(only.points) && vertex >= only.points.length) vertex = 0;
      const total = (hasRound ? 1 : 0) + legs.length + objects.length;
      const opts = !types.length ? [['none', 'No selection']] : types.length > 1 ? [['all', `All (${total})`], ...types] : [['all', types[0][1]]];
      const optKey = opts.map((o) => o.join(':')).join('|');
      if (pick.__k !== optKey) {
        pick.__k = optKey;
        pick.textContent = '';
        for (const [v, t] of opts) pick.append(h('option', { value: v, text: t }));
        filter = 'all';
        pick.value = 'all';
        if (!types.length) pick.value = 'none';
      }
      const spec = rowsFor(st, option, legs);
      const key = `${spec.kind}|${st.selection.join(',')}|${option.id}|${filter}|${[...collapsed].join(',')}|${spec.key || ''}`;
      if (key !== structureKey) { structureKey = key; build(spec, st); }
      let mark = null;
      for (const { r, val, el } of rows) {
        if (editing(val)) continue;
        let text;
        if (r.res) text = result ? r.res(result) : '-';
        else text = r.get(st, result);
        if (r.type === 'vertex') { setText(val.firstChild, text); if (stepped) mark = r.at; } else setText(val, text);
        setClass(el, 'varies', text === VARIES);
        if (r.built) setAttr(el, 'hidden', text === null || text === '' ? true : null);
      }
      app.setMark(mark);
    },
  };
}

const RADIUS_WORDS = { R1: 'entry path radius', R2: 'circulating path radius', R3: 'exit path radius', R4: 'left turn radius', R5: 'right turn radius' };
const SPEED_WORDS = { R1: '', V1: 'entry speed', V2: 'circulating speed', V3: 'exit speed', V4: 'left turn speed', V5: 'right turn speed' };

/** One value for several, or *VARIES* when they differ. */
function same(vals) {
  if (!vals.length) return null;
  return vals.every((v) => v === vals[0]) ? vals[0] : VARIES;
}

function legResult(r, ids, read, unit, places = 1) {
  if (!r || !r.ok) return '-';
  const vals = ids.map((id) => r.legs.find((L) => L.id === id)).filter(Boolean).map(read);
  if (!vals.length) return '-';
  const rounded = vals.map((v) => (v === null || v === undefined ? '-' : v === Infinity ? 'straight' : showValue(v, unit, places)));
  return rounded.every((v) => v === rounded[0]) ? rounded[0] : VARIES;
}

/** The value as built beside the asked value, when the engine reports one (<field>Built) and it differs; null hides the row. */
function builtValue(r, ids, field, unit, legs) {
  if (!r || !r.ok) return null;
  const key = `${field}Built`;
  const vals = [];
  let differs = false;
  for (const id of ids) {
    const L = r.legs.find((x) => x.id === id) || {};
    const G = (r.geometry && r.geometry.legs.find((x) => x.id === id)) || {};
    const built = typeof L[key] === 'number' ? L[key] : typeof G[key] === 'number' ? G[key] : null;
    if (built === null) return null;
    const asked = (legs.find((l) => l.id === id) || {})[field];
    const off = Math.abs(built - asked) > 0.005;
    differs = differs || off;
    vals.push(showValue(built, unit));   // the asked value is on the row above
  }
  if (!differs) return null;
  return vals.every((v) => v === vals[0]) ? vals[0] : VARIES;
}

function headlineValue(r, which) {
  if (!r || !r.ok) return '-';
  const hl = r.headline;
  const v = which === 'entry' ? hl.worstEntrySpeed : hl.worstSpeedDrop;
  if (!v) return '-';
  const leg = r.legs.find((L) => L.id === v.leg);
  return `${v.value.toFixed(1)} mph, ${leg ? leg.name : v.leg}`;
}

function countWords(r) {
  if (!r) return '-';
  if (!r.ok) return 'The shape cannot be built';
  const { fails, warns } = r.headline;
  if (!fails && !warns) return 'All pass';
  return `${fails} fail, ${warns} warn`;
}

export { PARAMS };
