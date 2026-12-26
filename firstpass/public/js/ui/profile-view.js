// The Profile tab of the Panorama window: a road seen from the side. The existing ground along it is dashed, the finished
// grades are white with their vertical curves in yellow, and what lies between is green where it is filled and red where
// it is cut. The points where grades meet (PVIs) are dragged, the round grips at a curve's ends set its length, a double
// click on the line adds one and Delete takes one out; the table beside it has every station, elevation, grade and curve
// to type over, with what the design speed asks. The place under the cursor is marked on the plan. A leg of the
// roundabout shows the same way; its grades are set by GRADING or in Properties.
// The profile is engine/profile.js, what is asked of it engine/road-checks.js, the drawing draw/profile-chart.js.
import { h, ico, setText, setAttr, setClass, keyed, STATUS_WORD } from './dom.js';
import { layoutOf, pointAt, stationText, parseStation } from '../engine/alignment.js';
import { profileOf, levelAt, gradeAt, cleanProfile } from '../engine/profile.js';
import { curveJudged } from '../engine/road-checks.js';
import { USUAL_SPEED } from '../engine/road-criteria.js';
import { curveNeed } from '../engine/road-criteria.js';
import { r3 } from '../engine/kinds/fields.js';
import { parseNumber } from '../commands/parser.js';
import { groundUnder, fitted } from '../commands/profile.js';
import { frameOf, scaleOf, zoomBox, panBox, hitProfile, paintProfile } from '../draw/profile-chart.js';

const STEP = 5;          // ft: the stations a dragged PVI goes to, unless Alt is held
const KEY = 'profile';
const f2 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '' : v.toFixed(2));

/** A leg's profile, as worked out for the finished surface, in the form of an alignment's: stations from the circle out. */
export function legProfile(leg) {
  if (!leg || !leg.start || !leg.tie) return null;
  const { start, tie, length, profile } = leg, inner = leg.pvis.filter((p) => p.d > 0.01 && p.d < length - 0.01);
  const P = profileOf([{ s: 0, z: start.z }, ...inner.map((p) => ({ s: p.d, z: p.z, length: p.length || 0 })), { s: length, z: tie.z }]);
  return {
    P, need: [0, ...inner.map((p) => p.need || 0), 0], ground: profile.d.map((d, i) => ({ s: d, z: profile.ground[i] ?? null })),
    placeAt: (s) => ({ x: start.x + ((tie.x - start.x) * s) / length, y: start.y + ((tie.y - start.y) * s) / length, dir: Math.atan2(tie.y - start.y, tie.x - start.x) }),
  };
}

/** The list with PVI i moved to a place, held between its neighbors so that every curve still fits. */
export function movedPvi(list, i, s, z, { lo = -Infinity, hi = Infinity } = {}) {
  const half = (p) => (p && p.length ? p.length / 2 : 0), p = list[i], a = list[i - 1], b = list[i + 1];
  const least = a ? a.s + Math.max(1, half(a) + half(p)) : lo, most = b ? b.s - Math.max(1, half(b) + half(p)) : hi;
  const at = Math.max(Math.max(lo, least), Math.min(Math.min(hi, most), s));
  return list.map((q, k) => (k === i ? { ...q, s: r3(at), z: r3(z) } : q));
}
/** The longest curve PVI i can have beside its neighbors' curves. */
export function curveRoom(list, i) {
  const half = (p) => (p && p.length ? p.length / 2 : 0);
  return Math.max(0, 2 * Math.min(list[i].s - list[i - 1].s - half(list[i - 1]), list[i + 1].s - list[i].s - half(list[i + 1])));
}

export function createProfileView(app, body) {
  let want = null, shown = null, sel = null, drag = null, hover = null, at = null, box = null, boxOf = '', size = { w: 0, h: 0 }, lastPick = '', listKey = '', groundKey = null, ground = [];
  const btn = (text, tip, run) => { const b = h('button', { type: 'button', class: 'tk-btn', 'data-tip': text, 'data-tip-text': tip, text }); b.addEventListener('click', run); return b; };
  const pick = h('select', { class: 'im-base', 'aria-label': 'Road shown', 'data-tip': 'Road shown', 'data-tip-text': 'An alignment, or a leg of the roundabout on screen.' });
  pick.addEventListener('change', () => { want = pick.value; sel = null; app.request('panels'); });
  const fit = btn('Fit to Ground', 'Grades that follow the ground as closely as the design speed allows, with every curve long enough.', () => {
    const o = road();
    if (!o) return;
    const got = fitted(app.objects(), o, app.project().rules);
    if (got.error) app.echo(got.error, 'error'); else { sel = null; commit(o, got.profile, `Fitted the profile of ${o.name} to the ground`); }
  });
  const curves = btn('Set Curves', 'Makes every vertical curve as long as the design speed asks, where there is room.', () => {
    const o = road();
    if (!o || !o.profile.length) return;
    let list = o.profile.map((p) => ({ ...p }));
    const P = profileOf(o.profile), speed = o.speed || USUAL_SPEED;
    for (let i = 1; i < list.length - 1; i++) { const n = Math.ceil(curveNeed(P.pvis[i].change, speed).length / 10) * 10; list = list.map((p, k) => { if (k !== i) return p; const { length, ...q } = p; void length; return n ? { ...q, length: Math.floor(Math.min(n, curveRoom(list.map((x, j) => (j > i ? { ...x, length: 0 } : x)), i))) } : q; }); }
    commit(o, list, `Set the vertical curves of ${o.name} for ${speed} mph`);
  });
  const add = btn('Add PVI', 'Adds a point where two grades meet, in the middle of the longest grade. A double click on the line adds one there.', () => { const o = road(); if (o && o.profile.length > 1) { const P = profileOf(o.profile); let i = 0; P.pvis.forEach((p, k) => { if (k < P.pvis.length - 1 && P.pvis[k + 1].bvc - p.evc > P.pvis[i + 1].bvc - P.pvis[i].evc) i = k; }); addAt(o, (P.pvis[i].evc + P.pvis[i + 1].bvc) / 2); } });
  const del = btn('Delete PVI', 'Takes out the chosen PVI. The Delete key does too.', () => remove());
  const extents = btn('Zoom Extents', 'Shows the whole profile. The wheel zooms, and dragging with the wheel held pans.', () => { box = null; app.request('panels'); });
  const grade = btn('Leg Grade...', 'Sets the grade of this leg and where it meets the ground (GRADING).', () => { const id = legId(); if (id) { app.select([`leg:${id}`]); app.runCommand('GRADING', ['Leg']); } });
  const read = h('span', { class: 'pf-read', 'aria-live': 'off' });
  const bar = h('div', { class: 'tk-bar' }, h('span', { class: 'tk-lab', text: 'Profile of' }), pick, fit, curves, add, del, grade, extents, read);
  const canvas = h('canvas', { class: 'pf-canvas', tabindex: '0', role: 'img', 'aria-label': 'The road from the side: existing ground and finished grades' });
  const chart = h('div', { class: 'pf-chart' }, canvas);
  const cols = ['', 'No.', 'PVI Station', 'PVI Elevation', 'Grade In', 'Grade Out', 'A', 'Curve Length', 'K', 'Needed'];
  const head = h('div', { class: 'pf-row pf-head', role: 'row' }, cols.map((c) => h('span', { text: c })));
  const list = h('div', { class: 'pf-list', role: 'rowgroup' });
  const table = h('div', { class: 'pf-table', role: 'grid', 'aria-label': 'Points of vertical intersection' }, head, list);
  const none = h('div', { class: 'tk-empty', hidden: true });
  const start = btn('Draw an Alignment', 'Draws a road center line point by point (CREATEALIGNMENTLAYOUT).', () => app.runCommand('CREATEALIGNMENTLAYOUT'));
  const blank = h('div', { class: 'tk-empty', hidden: true }, h('span', { text: 'There is no alignment in the drawing yet. ' }), start);
  body.append(h('div', { class: 'tk-pane' }, bar, blank, none, h('div', { class: 'pf-body' }, chart, table)));

  const legId = () => (shown && shown.startsWith('leg:') ? shown.slice(4) : null);
  const road = () => (shown && !legId() ? app.objects().find((o) => o.id === shown) || null : null);
  const paint = () => app.request('panels');

  function commit(o, profile, words) {
    const v = cleanProfile(profile);
    if (v.problems.length) { app.echo(v.problems[0], 'error'); paint(); return false; }
    const r = app.change([app.op.setObject(o.id, KEY, v.value)], words);
    if (!r.ok) app.echo(r.error, 'error'); else if (!r.nothing) app.echo(r.summary, 'done');
    paint();
    return r.ok;
  }
  function addAt(o, s) {
    const P = profileOf(o.profile), st = Math.round(s / STEP) * STEP, z = P ? levelAt(P, st) : null;
    if (z === null) return;
    if (P.pvis.some((p) => Math.abs(p.s - st) < 1 || (p.length && st > p.bvc && st < p.evc))) { app.echo('There is a PVI or a curve there already. Click on a straight grade.', 'error'); return; }
    const next = [...o.profile, { s: st, z: r3(Math.round(z * 100) / 100) }].sort((a, b) => a.s - b.s);
    sel = next.findIndex((p) => p.s === st);
    commit(o, next, `Added a PVI to ${o.name} at ${stationText(st)}`);
  }
  function remove() {
    const o = road();
    if (!o || sel === null || !o.profile[sel]) { if (o && o.profile.length) app.echo('Click a PVI first, then delete it.'); return; }
    if (o.profile.length <= 2) { app.echo('A profile needs at least 2 PVIs. CREATEPROFILELAYOUT with Remove takes the whole profile away.', 'error'); return; }
    const p = o.profile[sel], next = o.profile.filter((_, i) => i !== sel);
    sel = null;
    commit(o, next, `Took the PVI at ${stationText(p.s)} out of ${o.name}`);
  }

  // ---- the chart under the pointer
  let scale = null, now = null;     // now: { P, L, ground, road, editable }
  const place = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const track = () => {
    const L = now && now.L;
    if (hover === null || !now) { app.setTrack(null); return; }
    if (L) { const d = hover - L.start; app.setTrack(d >= 0 && d <= L.length ? pointAt(L, d) : null); } else app.setTrack(now.placeAt ? now.placeAt(hover) : null);
  };
  canvas.addEventListener('pointermove', (e) => {
    if (!scale || !now) return;
    const q = place(e);
    if (drag && drag.pan) { box = panBox(drag.box, scale, q.x - drag.x, q.y - drag.y); paint(); return; }
    if (drag) {
      const o = road();
      if (!o) { drag = null; return; }
      if (!drag.moved && Math.hypot(q.x - drag.x, q.y - drag.y) < 3) return;
      drag.moved = true;
      const list0 = drag.list, i = drag.i, p = list0[i];
      if (drag.what === 'pvi') {
        // The first and last PVI keep their stations, and so does any with Shift held; Alt takes the rounding off.
        const keep = e.shiftKey || ((i === 0 || i === list0.length - 1) && !e.altKey), s = scale.s(q.x + drag.dx), z = scale.z(q.y + drag.dy);
        drag.draft = movedPvi(list0, i, keep ? p.s : e.altKey ? s : Math.round(s / STEP) * STEP, e.altKey ? z : Math.round(z * 100) / 100, { lo: now.L.start, hi: now.L.end });
      } else {
        const half = Math.abs(scale.s(q.x) - p.s), most = curveRoom(list0, i), length = Math.min(most, e.altKey ? 2 * half : Math.round((2 * half) / 10) * 10);
        drag.draft = list0.map((x, k) => { if (k !== i) return x; const { length: was, ...r } = x; void was; return length >= 1 ? { ...r, length: r3(length) } : r; });
      }
      hover = drag.what === 'pvi' ? drag.draft[i].s : scale.s(q.x);
      track(); paint();
      return;
    }
    const s = scale.s(q.x), P = now.P, lo = P ? Math.min(P.start, now.start) : now.start, hi = P ? Math.max(P.end, now.end) : now.end;
    hover = s >= lo && s <= hi ? s : null;
    at = now.editable ? hitProfile(P, scale, q.x, q.y) : null;
    canvas.style.cursor = at && at.what !== 'line' ? (at.what === 'pvi' ? 'move' : 'ew-resize') : 'crosshair';
    track(); paint();
  });
  canvas.addEventListener('pointerleave', () => { if (!drag) { hover = null; at = null; app.setTrack(null); paint(); } });
  canvas.addEventListener('pointerdown', (e) => {
    if (!scale || !now) return;
    canvas.focus({ preventScroll: true });
    const q = place(e);
    if (e.button === 1 || (e.button === 0 && !(now.editable && hitProfile(now.P, scale, q.x, q.y)))) {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      drag = { pan: true, x: q.x, y: q.y, box: { ...now.box } };
      if (e.button === 0 && sel !== null) { sel = null; paint(); }
      return;
    }
    if (e.button !== 0) return;
    const hit = hitProfile(now.P, scale, q.x, q.y), o = road();
    if (!hit || !o || hit.what === 'line') return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    sel = hit.i; at = hit;
    const p = o.profile[hit.i];
    drag = { ...hit, x: q.x, y: q.y, dx: scale.x(p.s) - q.x, dy: scale.y(p.z) - q.y, list: o.profile, draft: null, moved: false };
    paint();
  });
  const drop = (save) => {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.pan) { paint(); return; }
    const o = road();
    if (save && d.draft && o) {
      if (o.profile !== d.list) app.echo(`${o.name} was changed by another change while you held it, so your move was not made.`, 'error');
      else commit(o, d.draft, d.what === 'pvi' ? undefined : `Set the vertical curve of ${o.name} at ${stationText(d.list[d.i].s)}`);
    }
    paint();
  };
  canvas.addEventListener('pointerup', () => drop(true));
  canvas.addEventListener('pointercancel', () => drop(false));
  canvas.addEventListener('dblclick', (e) => {
    const q = place(e), o = road();
    if (!o || !now) return;
    const hit = hitProfile(now.P, scale, q.x, q.y);
    if (hit && hit.what === 'line') addAt(o, scale.s(q.x)); else if (!hit) { box = null; paint(); }
  });
  canvas.addEventListener('wheel', (e) => {
    if (!scale || !now) return;
    e.preventDefault();
    const q = place(e);
    box = zoomBox(now.box, scale, q.x, q.y, Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) / 400));
    paint();
  }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); remove(); return; }
    if (e.key === 'Escape') { if (drag) { e.stopPropagation(); drop(false); } else if (sel !== null) { e.stopPropagation(); sel = null; paint(); } return; }
    const o = road(), step = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (!step || !o || sel === null || !o.profile[sel]) return;
    e.preventDefault(); e.stopPropagation();
    const p = o.profile[sel], k = e.shiftKey ? 10 : 1;
    commit(o, movedPvi(o.profile, sel, p.s + step[0] * STEP * k, p.z + step[1] * 0.1 * k, { lo: now.L.start, hi: now.L.end }));
  });

  // ---- the table
  const EDIT = {
    2: { label: 'PVI Station', show: (p) => stationText(p.s), read: (t) => parseStation(t), bad: 'Enter a station such as 12+50.', fits: onRoad, set: (l, i, v) => movedTo(l, i, { s: v }) },
    3: { label: 'PVI Elevation', show: (p) => f2(p.z), read: parseNumber, bad: 'Enter an elevation in ft.', set: (l, i, v) => movedTo(l, i, { z: v }) },
    4: { label: 'Grade In', show: (p) => f2(p.in), read: percent, bad: 'Enter a grade in percent, such as 2.5.', only: (p) => p.in !== null, set: (l, i, v) => movedTo(l, i, { z: l[i - 1].z + (v / 100) * (l[i].s - l[i - 1].s) }) },
    5: { label: 'Grade Out', show: (p) => f2(p.out), read: percent, bad: 'Enter a grade in percent, such as 2.5.', only: (p) => p.out !== null, set: (l, i, v) => movedTo(l, i + 1, { z: l[i].z + (v / 100) * (l[i + 1].s - l[i].s) }) },
    7: { label: 'Curve Length', show: (p) => (p.length ? f2(p.length) : ''), read: notBelow0, bad: 'Enter a length in ft, or 0 for no curve.', only: (p) => p.in !== null && p.out !== null, set: (l, i, v) => movedTo(l, i, { length: v }) },
    8: { label: 'K', show: (p) => (p.k ? p.k.toFixed(1) : ''), read: notBelow0, bad: 'Enter a K value, or 0 for no curve.', only: (p) => p.in !== null && p.out !== null && Math.abs(p.change) > 0.001, set: (l, i, v, P) => movedTo(l, i, { length: v * Math.abs(P.pvis[i].change) }) },
  };
  function notBelow0(t) { const v = parseNumber(t); return v === null || v < 0 ? null : v; }
  /** What is wrong with a station typed for a PVI: one past an end of the road has no road under it. */
  function onRoad(s) { const { start, end } = now.L; return s < start - 0.005 || s > end + 0.005 ? `${stationText(s)} is not on the road, which runs from ${stationText(start)} to ${stationText(end)}.` : null; }
  function percent(t) { return parseNumber(String(t).replace(/%/g, '')); }
  function movedTo(l, i, over) { return l.map((p, k) => { if (k !== i) return p; const q = { ...p, ...over }; if (!(q.length > 0)) delete q.length; return { ...q, s: r3(q.s), z: r3(q.z), ...(q.length ? { length: r3(q.length) } : {}) }; }); }

  function make() {
    const el = h('div', { class: 'pf-row', role: 'row' }, h('span', { class: 'ck-icon' }), cols.slice(1).map((_, k) => h('span', { role: 'gridcell', tabindex: EDIT[k + 1] ? '0' : null, 'data-col': String(k + 1) })));
    el.addEventListener('click', (e) => {
      sel = el.__i;
      const cell = e.target.closest('span[data-col]');
      if (cell && now && now.editable && EDIT[cell.dataset.col]) typeIn(el, cell, EDIT[cell.dataset.col]);
      paint();
    });
    el.addEventListener('pointerenter', () => { if (now && now.P && !drag) { hover = now.P.pvis[el.__i] ? now.P.pvis[el.__i].s : null; track(); paint(); } });
    el.addEventListener('pointerleave', () => { if (!drag) { hover = null; app.setTrack(null); paint(); } });
    el.addEventListener('keydown', (e) => {
      const cell = e.target.closest('span[data-col]');
      if (e.key === 'Enter' && cell && now && now.editable && EDIT[cell.dataset.col]) { e.preventDefault(); sel = el.__i; typeIn(el, cell, EDIT[cell.dataset.col]); }
      if (e.key === 'Delete' && !el.querySelector('input')) { sel = el.__i; remove(); }
    });
    return el;
  }
  function typeIn(el, cell, spec) {
    const o = road(), p = now && now.P ? now.P.pvis[el.__i] : null, i = el.__i;
    if (!o || !p || cell.querySelector('input') || (spec.only && !spec.only(p))) return;
    const first = spec.show(p), input = h('input', { class: 'pr-input', type: 'text', value: first, 'aria-label': `${spec.label} of PVI ${i + 1}` }), base = o.profile;
    cell.textContent = ''; cell.__t = undefined; cell.append(input); input.focus(); input.select();
    let over = false;
    const done = (save) => {
      if (over) return;
      over = true;
      const t = input.value.trim();
      input.remove(); cell.__t = undefined;
      if (save && t !== first && t !== '') {
        const v = spec.read(t), wrong = v === null || !Number.isFinite(v) ? spec.bad : spec.fits && now && now.L ? spec.fits(v) : null;
        if (wrong) app.echo(wrong, 'error');
        else if (o !== road() || base !== road().profile) app.echo('The profile was changed meanwhile, so yours was not made. Try again.', 'error');
        else commit(o, spec.set(base, i, v, profileOf(base)));
      }
      paint();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); done(true); canvas.focus({ preventScroll: true }); } else if (e.key === 'Escape') { e.preventDefault(); done(false); }
      else if (e.key === 'Tab') {
        e.preventDefault(); done(true);
        // On to the next cell that can be typed in, as a table does.
        const cells = [...el.querySelectorAll('span[data-col]')].filter((c) => EDIT[c.dataset.col] && (!EDIT[c.dataset.col].only || EDIT[c.dataset.col].only(p))), next = cells[cells.indexOf(cell) + (e.shiftKey ? -1 : 1)];
        if (next) requestAnimationFrame(() => typeIn(el, next, EDIT[next.dataset.col]));
      }
    });
    input.addEventListener('blur', () => done(true));
  }
  function updateRow(el, { p, i, judge }) {
    el.__i = i;
    setClass(el, 'on', i === sel);
    const [icon, ...cells] = el.children, status = judge ? judge.status : '';
    if (icon.__n !== status) { icon.__n = status; icon.innerHTML = ''; if (status) { icon.append(ico(status, 16)); icon.title = STATUS_WORD[status]; } }
    setAttr(el, 'title', judge ? judge.text : null);
    const words = [String(i + 1), now.L ? stationText(p.s) : f2(p.s), f2(p.z), p.in === null ? '' : `${f2(p.in)}%`, p.out === null ? '' : `${f2(p.out)}%`, p.in === null || p.out === null ? '' : `${f2(Math.abs(p.change))}%`,
      p.length ? `${f2(p.length)}'` : '', p.k ? p.k.toFixed(1) : '', judge && judge.need ? `${Math.ceil(judge.need)}'` : ''];
    cells.forEach((c, k) => { if (!c.querySelector('input')) setText(c, words[k]); setClass(c, 'edit', now.editable && !!EDIT[k + 1] && (!EDIT[k + 1].only || EDIT[k + 1].only(p))); });
    setClass(el, `st-${status}`, !!status);
    for (const s of ['pass', 'warn', 'fail']) if (s !== status) setClass(el, `st-${s}`, false);
  }

  /** The roads there are to show, and which one: the one she picked here, or what she last selected in the drawing. */
  function choose(st, option, result) {
    const roads = (st.project.objects || []).filter((o) => o.kind === 'alignment'), legs = result && result.grading && result.grading.legs ? result.grading.legs : [];
    const items = [...roads.map((o) => ({ id: o.id, label: o.name })), ...legs.map((L) => ({ id: `leg:${L.leg}`, label: `${/leg$/i.test(L.name) ? L.name : `${L.name} leg`}, ${option.name}` }))];
    const key = JSON.stringify(items);
    if (key !== listKey) { listKey = key; pick.textContent = ''; for (const it of items) pick.append(h('option', { value: it.id, text: it.label })); }
    const picked = st.selection.join('|');
    if (picked !== lastPick) {
      lastPick = picked;
      const hit = st.selection.map((k) => (k.startsWith('obj:') ? k.slice(4) : k)).find((k) => items.some((it) => it.id === k));
      if (hit) { want = hit; }
    }
    const id = items.some((it) => it.id === want) ? want : items.length ? items[0].id : null;
    if (id !== shown) { shown = id; sel = null; box = null; drag = null; }
    if (pick.value !== (shown || '')) pick.value = shown || '';
    return { roads, legs };
  }

  function draw() {
    const r = chart.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, w = Math.round(r.width), hh = Math.round(r.height);
    if (w < 40 || hh < 40) return;
    if (size.w !== w || size.h !== hh || size.dpr !== dpr) {
      size = { w, h: hh, dpr };
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr);
      canvas.style.width = `${w}px`; canvas.style.height = `${hh}px`;
      if (!drag) box = box && boxOf === shown ? box : null;
    }
    const zs = now.ground.filter((q) => q.z !== null).map((q) => q.z).concat(now.P ? now.P.pvis.map((p) => p.z) : []);
    const full = { start: now.start, end: now.end, low: zs.length ? Math.min(...zs) : 0, high: zs.length ? Math.max(...zs) : 10 };
    const view = box && boxOf === shown ? box : frameOf(full, w, hh);
    boxOf = shown;
    if (drag && !drag.pan && !box) box = view;     // the chart holds still while a PVI is dragged past its edge
    now.box = view;
    scale = scaleOf(view, w, hh);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintProfile(ctx, { P: now.P, ground: now.ground, scale, box: view, selected: sel, hover, hot: drag && !drag.pan ? drag.i : null, at, judged: now.judged, editable: now.editable });
  }

  return {
    update(st, option, result) {
      const { roads, legs } = choose(st, option, result);
      const leg = legId() ? legs.find((L) => L.leg === legId()) : null, o = road();
      blank.hidden = !!shown || !!roads.length;
      setClass(body, 'pf-empty', !shown);
      if (!shown) { none.hidden = true; now = null; setText(read, ''); return; }
      if (o) {
        const g = st.project.objects;
        if (groundKey === null || groundKey.o !== o.points || groundKey.start !== o.start || groundKey.g !== surfacesOf(g)) { groundKey = { o: o.points, start: o.start, g: surfacesOf(g) }; ground = groundUnder(g, o) || []; }
        const L = layoutOf(o), profile = drag && drag.draft ? drag.draft : o.profile, P = profileOf(profile);
        if (sel !== null && !(profile[sel])) sel = null;
        now = { L, P, ground, start: L.start, end: L.end, editable: true, judged: P ? P.pvis.map((p) => (p.kind && o.speed ? curveJudged(p, o.speed) : null)) : [] };
      } else {
        const got = legProfile(leg);
        now = { L: null, P: got ? got.P : null, ground: got ? got.ground : [], start: 0, end: got ? Math.max(got.P.end, got.ground.length ? got.ground[got.ground.length - 1].s : 0) : 1, editable: false, placeAt: got ? got.placeAt : null,
          judged: got ? got.P.pvis.map((p, i) => (p.kind ? { status: p.length >= got.need[i] - 0.5 ? 'pass' : 'warn', need: got.need[i], text: `The curve is ${f2(p.length)} ft long${got.need[i] ? `; ${f2(got.need[i])} ft is wanted` : ''}.` } : null)) : [] };
      }
      for (const b of [fit, curves, add, del]) b.hidden = !o;
      grade.hidden = !!o;
      const P = now.P;
      curves.disabled = add.disabled = !P; del.disabled = !P || sel === null;
      none.hidden = !!P || !o;
      if (!P && o) setText(none, now.ground.some((q) => q.z !== null) ? `${o.name} has no finished profile yet. Fit to Ground makes one that follows the ground, or draw it with CREATEPROFILELAYOUT.` : `${o.name} has no finished profile yet, and there is no existing ground under it. Import or draw a surface, or set the profile out with CREATEPROFILELAYOUT.`);
      keyed(list, P ? P.pvis.map((p, i) => ({ p, i, judge: now.judged[i] || (i === 0 || i === P.pvis.length - 1 ? null : { status: 'pass', need: 0, text: '' }) })) : [], (r) => r.i, make, updateRow);
      const z = P && hover !== null ? levelAt(P, hover) : null, gz = hover !== null ? groundLevel(now.ground, hover) : null;
      const d = z !== null && gz !== null ? z - gz : null;
      setText(read, hover === null ? '' : [now.L ? stationText(hover) : `${f2(hover)} ft from the circle`, z === null ? null : `finished ${f2(z)}`, gz === null ? null : `ground ${f2(gz)}`, d === null ? null : `${d >= 0 ? 'fill' : 'cut'} ${f2(Math.abs(d))}`, z === null ? null : `grade ${f2(gradeAt(P, hover))}%`].filter(Boolean).join('   '));
      draw();
    },
    /** What is shown and where each station and elevation is on the chart (the browser tests aim by it). */
    facts: () => ({ shown, sel, scale, now, box: canvas.getBoundingClientRect() }),
  };
}

/** The surfaces of a drawing as one thing to compare: it changes only when one of them does. */
let surf = [], surfList = null;
function surfacesOf(objects) {
  const s = (objects || []).filter((o) => o.kind === 'surface');
  if (!surfList || s.length !== surf.length || s.some((o, i) => o !== surf[i])) { surf = s; surfList = {}; }
  return surfList;
}
/** The ground at a station, straight between the places it was read at. */
function groundLevel(ground, s) {
  let lo = 0, hi = ground.length - 1;
  if (hi < 1 || s < ground[0].s || s > ground[hi].s) return null;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ground[m].s <= s) lo = m; else hi = m; }
  const a = ground[lo], b = ground[hi];
  return a.z === null || b.z === null ? null : a.z + ((b.z - a.z) * (s - a.s)) / (b.s - a.s || 1);
}
