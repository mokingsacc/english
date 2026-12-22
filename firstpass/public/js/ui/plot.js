// The Plot window (PLOT, Ctrl+P): the option on screen as printable sheets, laid out on white paper before she prints them
// or saves them as a PDF from the browser's own print window. The first sheet is the plan at a true engineering scale with
// a title block, a scale bar and a north arrow (engine/export/svg.js, from the same entities as the DXF); the ones after
// it hold what the change affects, every check, the design's figures and the limits with the page each comes from. Which of
// them, the paper, the scale and the colors are remembered on this browser. Loaded only when it is first asked for.
//   openPlot(app, { area }) -> a promise of { pick: 'window' } when she asks to pick the area on the drawing, else null
import { h, STATUS_WORD } from './dom.js';
import { modal, field } from './modal.js';
import { prefs } from '../app/prefs.js';
import { linesOf } from '../app/evaluator.js';
import { whichBefore } from '../app/moments.js';
import { indexOf } from '../app/model-index.js';
import { zoneNumber } from '../app/sample.js';
import { valueAndLimit } from './checks-view.js';
import { TRUCK_LAYERS } from '../draw/layer-view.js';
import { overviewArcs } from '../draw/paint-model.js';
import { planSvg, planBox } from '../engine/export/svg.js';
import { shownTurns, RULES, METHOD, ruleValue, objectsOf, LEG_PARAMS, ROUND_PARAMS, legField } from '../engine/index.js';
import { impactOf, mergedRows, changeText } from '../engine/impact.js';
import { designMeasures, measureText, MEASURES } from '../engine/measures.js';
import { roadChecks } from '../engine/road-checks.js';

/** Paper by its name, inches across and down when it lies on its long side. */
export const PAPERS = {
  letter: { label: 'Letter (11 x 8.5 in)', w: 11, h: 8.5 }, tabloid: { label: 'Tabloid (17 x 11 in)', w: 17, h: 11 },
  archc: { label: 'ARCH C (24 x 18 in)', w: 24, h: 18 }, ansid: { label: 'ANSI D (34 x 22 in)', w: 34, h: 22 }, archd: { label: 'ARCH D (36 x 24 in)', w: 36, h: 24 },
};
/** The engineering scales, feet to an inch. */
export const SCALES = [10, 20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 400, 500, 600, 800, 1000, 2000];
const EDGE = 0.4, BLOCK = 1.05;      // inches: the border's margin, and the title block under the plan
const FIRST = { paper: 'letter', upright: false, area: 'design', scale: 'fit', mono: false, under: true, impact: true, checks: true, figures: true, limits: true, note: '' };

/** Inches of paper the plan has inside its border. */
export const planSize = (o) => { const p = PAPERS[o.paper] || PAPERS.letter, w = o.upright ? p.h : p.w, hh = o.upright ? p.w : p.h; return { page: { w, h: hh }, w: w - 2 * EDGE, h: hh - 2 * EDGE - BLOCK }; };
/** The scale a box is drawn at: the one asked for, or the largest engineering scale the whole box fits the paper at. */
export function scaleFor(box, size, asked = 'fit') {
  if (asked !== 'fit') return Number(asked);
  const need = Math.max((box.x1 - box.x0) / (size.w - 0.3), (box.y1 - box.y0) / (size.h - 0.3), 1);
  return SCALES.find((s) => s >= need) || Math.ceil(need / 1000) * 1000;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const today = (d = new Date()) => `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
const SVG = (text) => { const d = h('div', { class: 'pl-svg' }); d.innerHTML = text; return d; };

function scaleBar(scale) {
  // Two lengths, as long as fit an inch and a half of paper.
  const n = 2, step = [1000, 500, 200, 100, 50, 25, 20, 10, 5].find((s) => (n * s) / scale <= 1.55) || 5, w = (step / scale) * 100;
  let s = '';
  for (let i = 0; i < n; i++) s += `<rect x="${5 + i * w}" y="12" width="${w}" height="6" fill="${i % 2 ? '#fff' : '#000'}" stroke="#000" stroke-width="0.8"/>`;
  for (let i = 0; i <= n; i++) s += `<text x="${5 + i * w}" y="9" font-size="8.5" text-anchor="middle">${i * step}</text>`;
  const all = 5 + n * w + 22;
  return SVG(`<svg xmlns="http://www.w3.org/2000/svg" width="${all / 100}in" height="0.2in" viewBox="0 0 ${all} 20" font-family="Arial, sans-serif"><g>${s}<text x="${5 + n * w + 9}" y="18" font-size="8.5">ft</text></g></svg>`);
}
const NORTH = '<svg xmlns="http://www.w3.org/2000/svg" width="0.42in" height="0.62in" viewBox="0 0 42 62"><path d="M21 16L31 56 21 47 11 56z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/><path d="M21 16L21 47 11 56z" fill="#000"/><text x="21" y="12" font-size="13" font-family="Arial, sans-serif" font-weight="700" text-anchor="middle">N</text></svg>';

/** What is printed: the design on screen with its truck turns, and the drawing it is measured from. */
function gather(app, o) {
  const st = app.store.get(), project = st.project, option = app.option();
  const result = app.evaluateOption(option);
  const lv = app.layerView();
  const trucks = result && result.trucks && TRUCK_LAYERS.some((n) => lv.on(n)) ? shownTurns(result, st.turns) : null;
  const objects = objectsOf(project).filter((x) => lv.shows(x));
  let impact = null, against = '';
  if (o.impact) {
    const base = prefs.get('impact.base', 'last');
    let from = whichBefore(st.moments, base, project, option.id);
    if (from.none) from = whichBefore(st.moments, 'opened', project, option.id);
    if (!from.none) {
      impact = impactOf({ ...from, result: app.evaluator.full(from.round, from.rules, from.lines) }, { round: option.round, rules: project.rules, lines: linesOf(project), result });
      against = from.title;
    }
  }
  return { st, project, option, result, trucks, objects, impact, against, attached: o.under && app.bases ? app.bases.sheets() : [] };
}

function areaBox(app, o, d, picked) {
  if (o.area === 'window' && picked) return picked;
  if (o.area === 'display') { const c = app.viewCenter(), hh = app.viewHeight(), w = (hh * app.camera.w) / app.camera.h; return { x0: c.x - w / 2, x1: c.x + w / 2, y0: c.y - hh / 2, y1: c.y + hh / 2 }; }
  if (o.area !== 'extents') return indexOf(d.result).firstView;
  const all = planBox(d.result, d.objects, d.trucks), under = d.attached.length ? app.bases.extents() : null;
  return under ? { x0: Math.min(all.x0, under.x0), y0: Math.min(all.y0, under.y0), x1: Math.max(all.x1, under.x1), y1: Math.max(all.y1, under.y1) } : all;
}

const cell = (label, ...kids) => h('div', { class: 'pl-cell' }, h('small', { text: label }), kids);

function planSheet(app, o, d, picked) {
  const size = planSize(o), box = areaBox(app, o, d, picked), scale = scaleFor(box, size, o.scale);
  const labels = overviewArcs(d.result).map(({ name, a }) => ({ movement: (d.result.movements.find((m) => m.arcs && m.arcs[name] === a) || {}).id, arc: name }));
  const svg = planSvg(d.result, { width: size.w, height: size.h, center: { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }, scale, objects: d.objects, layers: d.project.layers, trucks: d.trucks, off: d.st.layersOff, mono: o.mono, labels, contours: d.st.display.contours !== false, attached: d.attached });
  const zone = zoneNumber(d.project.epsg);
  const block = h('div', { class: 'pl-block' },
    cell('Project', h('b', { text: d.project.name }), h('span', { text: d.option.name })),
    cell('Sheet', h('b', { text: 'Roundabout concept plan' }), h('span', { text: o.note || ' ' })),
    cell('Scale', h('b', { text: `1 in = ${scale} ft` }), scaleBar(scale)),
    cell('Coordinates', h('b', { text: zone ? `CCS83 zone ${zone}` : `EPSG ${d.project.epsg}` }), h('span', { text: 'US survey feet, grid north up' })),
    cell('Date', h('b', { text: today() }), h('span', { text: 'Concept. Not for construction.' })));
  return { scale, el: h('section', { class: 'pl-sheet pl-plan', style: { width: `${size.page.w}in`, height: `${size.page.h}in`, padding: `${EDGE}in` } },
    h('div', { class: 'pl-frame' }, h('div', { class: 'pl-draw', style: { height: `${size.h}in` } }, SVG(svg), h('div', { class: 'pl-north' }, SVG(NORTH))), block)) };
}

const table = (heads, rows, cls = '') => h('table', { class: `pl-table ${cls}` }, h('thead', {}, h('tr', {}, heads.map((t) => h('th', { text: t })))), h('tbody', {}, rows.map((r) => h('tr', { class: r.cls || '' }, r.map((c, i) => h(i ? 'td' : 'th', { text: c }))))));
const part = (title, ...kids) => h('div', { class: 'pl-part' }, h('h2', { text: title }), kids);

function textSheet(o, d) {
  const size = planSize(o), { result, project, option } = d, kids = [];
  if (o.impact && d.impact) {
    const I = d.impact;
    kids.push(part('What the change affects', h('p', { text: `${option.name} as it is now, against the drawing ${d.against}.` }),
      I.inputs.length ? h('ul', {}, I.inputs.map((i) => h('li', { text: i.text }))) : null, h('p', {}, h('b', { text: I.text })),
      I.better + I.worse ? table(['Figure', 'Where', 'Before', 'Now', 'Change', 'Check'], mergedRows(I.rows).filter((r) => r.verdict !== 'same' && r.verdict !== 'waiting').map((r) => Object.assign(
        [r.label, r.of === 'all' ? '' : r.name, measureText(r, r.before), measureText(r, r.after), [changeText(r), r.verdict === 'changed' ? '' : r.verdict].filter(Boolean).join(', '), r.status ? STATUS_WORD[r.status] : ''], { cls: `v-${r.verdict}` })), 'nums impact') : null));
  }
  if (o.checks) {
    kids.push(part('Checks', table(['Check', 'Result', 'Value', 'Limit', 'What it means'], [...result.checks, ...roadChecks(project.objects, project.rules)].map((c) => { const [v, l] = valueAndLimit(c); return Object.assign([c.title, STATUS_WORD[c.status], v, l, `${c.explain}${c.fix ? ` ${c.fix}` : ''}`], { cls: `s-${c.status}` }); }), 'checks')));
  }
  if (o.figures) {
    const legs = option.round.legs, list = designMeasures(result, project.rules);
    const n = (v) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : '');
    // A number left to the ground is printed with what the ground gave.
    const used = result.grading && result.grading.ground ? result.grading.used : null;
    const dim = (p, v, u) => (p.auto && (v === null || v === undefined) ? (typeof u === 'number' ? `${n(u)} (${p.auto.toLowerCase()})` : p.auto.toLowerCase()) : n(v));
    kids.push(part('Dimensions', table(['', ...legs.map((L) => L.name)], LEG_PARAMS.map((p) => [`${p.label}, ${p.unit}`, ...legs.map((L) => dim(p, L[legField(p)], used && used.legs[L.id][legField(p)]))]), 'nums'),
      table(['Circle', ''], ROUND_PARAMS.map((p) => [`${p.label}, ${p.unit}`, p.path.startsWith('center.') ? n(option.round.center[p.path.slice(7)]) : dim(p, option.round[p.path], used && used[p.path])]), 'nums narrow')));
    const at = (id, leg) => { const m = list.find((x) => x.id === id && x.leg === leg); return m ? measureText(m) : ''; };
    kids.push(part('Results', table(['', ...legs.map((L) => L.name)], MEASURES.filter((m) => m.leg && list.some((x) => x.id === m.id && x.value !== null)).map((m) => [m.label, ...legs.map((L) => at(m.id, L.id))]), 'nums'),
      table(['The whole design', ''], list.filter((m) => m.of !== 'leg' && m.value !== null).map((m) => [m.of === 'truck' ? `${m.name}, ${m.label.charAt(0).toLowerCase()}${m.label.slice(1)}` : m.label, measureText(m)]), 'nums narrow')));
  }
  if (o.limits) {
    const mine = project.rules || {};
    kids.push(part('Limits used, and where each comes from', table(['Limit', 'Value', 'Source'], RULES.filter((r) => r.source !== METHOD && r.min !== r.max).map((r) => {
      const own = mine[r.id] !== undefined && mine[r.id] !== r.value;
      return [r.label, `${ruleValue(r, own ? mine[r.id] : r.value)}${own ? ` (set for this project; the standard is ${ruleValue(r, r.value)})` : ''}`, r.source];
    }), 'sources')));
  }
  if (!kids.length) return null;
  return h('section', { class: 'pl-sheet pl-text', style: { width: `${size.page.w}in`, 'min-height': `${size.page.h}in` } },
    h('header', { class: 'pl-head' }, h('b', { text: `${project.name}, ${option.name}` }), h('span', { text: today() })), kids);
}

/** Lays the sheets out for the print window, prints, and takes them away again. */
function print(sheets, size) {
  const css = h('style', { text: `@page{size:${size.page.w}in ${size.page.h}in;margin:0}@page words{size:${size.page.w}in ${size.page.h}in;margin:0.5in}` });
  const holder = h('div', { class: 'pl-print' }, sheets.map((s) => s.cloneNode(true)));
  document.head.append(css);
  document.body.append(holder);
  document.body.classList.add('plotting');
  const done = () => { document.body.classList.remove('plotting'); holder.remove(); css.remove(); };
  window.addEventListener('afterprint', done, { once: true });
  window.print();
}

export function openPlot(app, { picked = null } = {}) {
  const o = { ...FIRST, ...prefs.get('plot', {}) };
  if (picked) o.area = 'window'; else if (o.area === 'window') o.area = 'design';
  return new Promise((resolve) => {
    let answer = null, sheets = [], timer = 0;
    const w = modal('Plot', 'plot', { onClose: () => { clearInterval(timer); window.removeEventListener('resize', fit); resolve(answer); } });
    const pane = h('div', { class: 'pl-pane' });
    const save = () => prefs.set('plot', { ...o, area: o.area === 'window' ? 'design' : o.area });
    const choose = (key, list, turn = (v) => v) => { const s = h('select', { name: key }, list.map(([v, t]) => h('option', { value: v, text: t }))); s.value = String(o[key]); s.addEventListener('change', () => { o[key] = turn(s.value); save(); draw(); }); return s; };
    const tick = (key, label) => { const b = h('input', { type: 'checkbox', name: key }); b.checked = !!o[key]; b.addEventListener('change', () => { o[key] = b.checked; save(); draw(); }); return h('label', { class: 'dlg-check' }, b, h('span', { text: label })); };
    const scaleBox = choose('scale', [['fit', 'Fit to paper'], ...SCALES.slice(0, 13).map((s) => [String(s), `1 in = ${s} ft`])]);
    const note = h('input', { type: 'text', name: 'note', maxlength: '60', placeholder: 'A line for the title block' });
    note.value = o.note;
    note.addEventListener('change', () => { o.note = note.value.trim(); save(); draw(); });
    const pick = h('button', { type: 'button', class: 'btn small', text: 'Window <', title: 'Pick the area on the drawing' });
    pick.addEventListener('click', () => { answer = { pick: 'window' }; w.close(); });
    const why = h('p', { class: 'dlg-problem', role: 'alert' });
    const options = h('div', { class: 'pl-options' },
      field('Paper size', choose('paper', Object.entries(PAPERS).map(([k, p]) => [k, p.label]))),
      field('Orientation', choose('upright', [['false', 'Landscape'], ['true', 'Portrait']], (v) => v === 'true')),
      field('What to plot', h('div', { class: 'dlg-row' }, choose('area', [['design', 'The roundabout'], ['extents', 'Extents'], ['display', 'Display'], ...(picked ? [['window', 'Window']] : [])]), pick)),
      field('Plot scale', scaleBox),
      field('Plot style', choose('mono', [['false', 'Color'], ['true', 'Monochrome']], (v) => v === 'true')),
      app.bases && app.bases.sheets().length ? tick('under', 'Attached drawings, in gray') : null,
      field('Sheet note', note),
      h('fieldset', { class: 'dlg-group' }, h('legend', { text: 'Pages after the plan' }), tick('impact', 'What the change affects'), tick('checks', 'Checks'), tick('figures', 'Dimensions and results'), tick('limits', 'Limits and their sources')), why);
    w.body.append(h('div', { class: 'pl-window' }, options, pane));
    const go = w.button('Print or save as PDF', () => print(sheets, planSize(o)), { go: true });
    w.button('Close');

    /** Each sheet as wide as the pane. */
    function fit() { for (const s of pane.children) s.firstChild.style.zoom = String(Math.min(1, (pane.clientWidth - 26) / (planSize(o).page.w * 96))); }
    let last = null;
    function draw() {
      const d = gather(app, o);
      if (!d.result || !d.result.ok) { why.textContent = 'The shape cannot be built, so there is nothing to plot.'; go.disabled = true; return; }
      last = d.result;
      const plan = planSheet(app, o, d, picked), words = textSheet(o, d);
      scaleBox.firstChild.textContent = o.scale === 'fit' ? `Fit to paper (1 in = ${plan.scale} ft)` : 'Fit to paper';
      sheets = [plan.el, words].filter(Boolean);
      pane.textContent = '';
      for (const s of sheets) pane.append(h('div', { class: 'pl-hold' }, s));
      fit();
      why.textContent = !d.result.trucks && app.evaluator.steering() ? 'The truck turns are still being worked out. They join the pages in a moment.' : '';
    }
    draw();
    window.addEventListener('resize', fit);
    // The truck turns may come after the window opened: the pages are drawn again with them.
    timer = setInterval(() => { const r = app.evaluateOption(app.option()); if (r !== last) draw(); }, 400);
  });
}
