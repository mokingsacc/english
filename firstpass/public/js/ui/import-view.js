// The Import window: what is in a file she picked or dropped, what of it to take, and where the roundabout goes if the file
// lies elsewhere. One window for the three kinds of file (LandXML, points, DXF), each with its own rows; the file itself is
// read and turned into objects behind it (app/import-file.js). It makes no change: commands/import.js does, from its answer.
//   importDialog(app, { type: 'landxml' | 'points' | 'dxf' | 'any', how?: 'insert' | 'attach', file? }) -> null when she cancels, or
//     { name, type, how, objects, layers, notes, sheet?, core?, move: null | { x, y, epsg }, roads: null | [{ name, pts }] for its legs }
import { h } from './dom.js';
import { modal, field } from './modal.js';
import { createFileMap } from './file-map.js';
import { pickFile, openForImport } from '../app/import-file.js';
import { FAR_FT, apart, zonesAt, likelyZone } from '../app/import-place.js';
import { OBJECT_LIMITS } from '../app/object-ops.js';
import { zoneWords } from '../app/ops.js';
import { armsAt, crossings } from '../engine/roundabout/from-roads.js';
import { roadNames } from '../app/road-legs.js';
import { groundOf } from '../engine/ground.js';
import { whole, ft } from '../engine/format.js';

const KINDS = {
  any: { title: 'Import', accept: '.xml,.landxml,.dxf,.txt,.csv,.pts,.pnt,.xyz,.asc,.nez,.prn' },
  landxml: { title: 'Import LandXML', accept: '.xml,.landxml' },
  points: { title: 'Import Points', accept: '.txt,.csv,.pts,.pnt,.xyz,.asc,.nez,.prn' },
  dxf: { title: 'Import DXF', attach: 'Attach External Reference', accept: '.dxf' },
};
const REACHES = [300, 600, 1000, 2000];
const KEPT = 4000;          // points of a surface that come in; a larger one is thinned (app/import-session.js)
const count = (n, one, many = `${one}s`) => `${whole(n)} ${n === 1 ? one : many}`;
const miles = (d) => (d >= 5280 ? `${(d / 5280).toFixed(d >= 52800 ? 0 : 1)} miles` : `${whole(Math.round(d))} ft`);
const tick = (label, checked, extra = null) => { const box = h('input', { type: 'checkbox', checked }); return { box, row: h('label', { class: 'dlg-check' }, box, h('span', { text: label }), extra) }; };
const select = (label, options, value) => { const s = h('select', { 'aria-label': label }, options.map((o) => h('option', { value: String(o.value), text: o.label }))); if (value !== undefined) s.value = String(value); return s; };

export async function importDialog(app, { type, how = 'insert', file = null }) {
  for (let f = file; ; f = null) {
    f = f || await pickFile(KINDS[type].accept);
    if (!f) return null;
    const answer = await ask(app, f, type, how);
    if (answer !== 'again') return answer;
  }
}

/** The window for one file: its answer when it is put away, null for Cancel, 'again' to choose another file. */
function ask(app, file, type, how) {
  return new Promise((resolve) => {
    const s = { answer: null, map: null, open: true, session: openForImport(file) };
    s.w = modal(type === 'dxf' && how === 'attach' ? KINDS.dxf.attach : KINDS[type].title, 'import', { onClose: () => { s.open = false; if (s.map) s.map.end(); s.session.end(); app.focusDrawing(); resolve(s.answer); } });
    fill(app, file, how, s).catch((e) => { s.w.body.replaceChildren(h('p', { class: 'imp-bad', role: 'alert', text: `The Import window broke (${e.message}). Nothing was changed. Use Report a problem.` })); });
  });
}

async function fill(app, file, how, s) {
  const { w, session } = s, near = () => { const r = app.round(); return { x: r.center.x, y: r.center.y }; };
  const problem = h('p', { class: 'dlg-problem', role: 'alert' });
  const wait = h('p', { class: 'muted', role: 'status', text: `Reading ${file.name}...` });
  w.body.append(wait);
  const cancel = w.button('Cancel');
  const got = await session.read({ near: near() });
  if (!s.open) return;
  if (!got.ok) {
    wait.remove();
    w.body.append(h('p', { class: 'imp-bad', role: 'alert', text: got.error }));
    cancel.textContent = 'Close';
    w.button('Choose Another File', () => { s.answer = 'again'; w.close(); }, { go: true }).focus();
    return;
  }
  wait.remove();

  // ---------------------------------------------------------------- the window: rows on the left, the picture on the right
  const rows = h('div', { class: 'imp-rows' }), side = h('div', { class: 'imp-side' });
  w.dlg.classList.add('wide');
  w.dlg.querySelector('h2').textContent = got.type === 'dxf' && how === 'attach' ? KINDS.dxf.attach : KINDS[got.type].title;
  w.body.append(h('div', { class: 'imp-main' }, rows, side), problem);
  rows.append(h('p', { class: 'imp-file' }, h('b', { text: file.name }), h('span', { class: 'muted', text: aboutFile(got) })));
  const part = { landxml: landXmlRows, points: pointRows, dxf: dxfRows }[got.type](app, got, { rows, how, session, near, changed: () => changed() });
  const place = placeRows(app, got, near());
  const reach = reachRow(), legs = legsRow();
  const map = s.map = createFileMap({ look: got.look, round: { ...near(), radius: app.round().icd / 2 }, spots: crossings(got.look.roads || []), onPlace: (p) => { place.set(p); changed(); } });
  place.el.addEventListener('placed', () => changed());
  side.append(map.el, place.el, legs.el, reach.el);
  if (got.notes.length) side.append(h('ul', { class: 'imp-notes' }, got.notes.map((t) => h('li', { text: t }))));

  const ok = w.button('OK', async () => {
    problem.textContent = '';
    const c = part.choice();
    if (c.error) { problem.textContent = c.error; return; }
    const to = place.to();
    ok.disabled = true;
    ok.textContent = 'Working...';
    const r = await session.take({ ...c, near: to || near(), reach: reach.ft() });
    if (!s.open) return;
    ok.disabled = false;
    ok.textContent = 'OK';
    if (!r.ok) { problem.textContent = r.error; return; }
    const left = OBJECT_LIMITS.objects - app.objects().length;
    if (r.objects.length > left) { problem.textContent = `That is ${whole(r.objects.length)} objects, and this project has room for ${whole(left)}. ${part.tooMany}`; return; }
    s.answer = { name: file.name, type: got.type, how: part.how ? part.how() : 'insert', objects: r.objects, layers: r.layers, notes: r.notes, sheet: r.sheet || null, core: got.look ? got.look.core : null, move: to, roads: legs.roads() };
    w.close();
  }, { go: true });
  w.foot.append(cancel);   // OK stands before Cancel, as in the CAD original

  function reachRow() {
    const s = select('Ground to keep', [...REACHES.map((r) => ({ value: r, label: `Within ${whole(r)} ft of the roundabout` })), { value: 0, label: 'All of it' }], 0);
    const el = field('Ground to keep', s, `A surface here keeps at most ${whole(KEPT)} of the file's points. A smaller area keeps more of its detail.`);
    let mine = false;
    s.addEventListener('input', () => { mine = true; changed(); });
    return {
      el,
      /** Offers 600 ft when the surface is a large one, until she chooses. */
      offer(points) { if (!mine) s.value = points > KEPT ? '600' : '0'; },
      ft: () => (el.hidden || !Number(s.value) ? null : Number(s.value)),
    };
  }

  /** The row that points the legs along the roads of the file that meet where the roundabout is; hidden where none do. */
  function legsRow() {
    const t = tick('Point its legs along the roads', false);
    let mine = false, now = null;
    t.box.addEventListener('input', () => { mine = true; changed(); });
    return {
      el: t.row,
      at(p, shown, moving) {
        const roads = (got.look.roads || []).filter((r) => !shown || shown.has(r.part)), arms = roads.length ? armsAt(p, app.round().icd, roads) : [];
        now = arms.length > 1 ? roads : null;
        t.row.hidden = !now;
        if (!mine) t.box.checked = moving;
        if (now) t.row.querySelector('span').textContent = `Point its ${arms.length} legs along ${roadNames(arms)}`;
        return now && t.box.checked ? arms : null;
      },
      roads: () => (now && t.box.checked ? now : null),
    };
  }

  function changed() {
    problem.textContent = '';
    const big = part.surfacePoints(), to = place.to(), at = to || near();
    // Only ground that lies round the roundabout can be cut to it.
    const under = big > 0 && apart(at, got.look.core) < REACHES[REACHES.length - 1];
    reach.el.hidden = !under;
    if (under) reach.offer(big);
    const shown = part.shown();
    map.show(shown);
    map.place(at, place.moving());
    map.legs(legs.at(at, shown, place.moving()));
    map.reach(under ? reach.ft() : null);
    ok.disabled = !part.any();
  }
  changed();
  ok.focus();
}

function aboutFile(f) {
  if (f.type === 'landxml') return ` LandXML${f.program ? ` from ${f.program}` : ''}${f.project ? `, project ${f.project}` : ''}`;
  if (f.type === 'points') return ` ${count(f.count, 'point')}${f.levels < f.count ? `, ${whole(f.levels)} with an elevation` : ''}${f.skipped ? `; ${count(f.skipped, 'line')} could not be read, the first of them line ${f.skippedFirst.line}` : ''}`;
  return ` DXF, ${count(f.paths, 'line')} and ${count(f.texts, 'text')} on ${count(f.layers.filter((l) => l.n).length, 'layer')}, in ${f.unit.name || 'feet'}`;
}

// ---------------------------------------------------------------- where the roundabout goes

/** The row that moves the roundabout to the file, with the zone its numbers are in. */
function placeRows(app, f, here) {
  const d = apart(here, f.look.core), project = app.project(), other = !!f.zone && f.zone !== project.epsg, far = d > FAR_FT || other;
  let at = { x: f.look.spot.x, y: f.look.spot.y };
  const move = tick(far ? 'Move the roundabout to this place' : 'Move the roundabout', far);
  const zones = zonesAt(at), zone = zones.length ? select('Zone', zones.map((z) => ({ value: z.epsg, label: zoneWords(z.epsg) })), likelyZone(at, [f.zone, project.site ? project.epsg : null].filter(Boolean)).epsg) : null;
  const where = h('p', { class: 'muted imp-where' });
  const el = h('div', { class: 'imp-place' },
    far ? h('p', { text: other && d <= FAR_FT ? `The file is in ${zoneWords(f.zone)}, and this drawing is in ${zoneWords(project.epsg)}.` : `The file lies ${miles(d)} from the roundabout.` }) : null,
    move.row, zone ? field('Zone', zone) : null, where);
  const show = () => {
    if (zone) zone.closest('.dlg-field').hidden = !move.box.checked;
    const z = zone ? zonesAt(at).find((x) => x.epsg === Number(zone.value)) : null;
    where.hidden = !move.box.checked;
    where.textContent = z ? `Latitude ${z.lat.toFixed(5)}, longitude ${z.lon.toFixed(5)}: check it on a map.` : 'These coordinates are not on California\'s state plane grid, so the aerial photo will not line up with them.';
  };
  for (const c of [move.box, zone].filter(Boolean)) c.addEventListener('input', () => { show(); el.dispatchEvent(new CustomEvent('placed')); });
  show();
  const api = {
    el,
    moving: () => move.box.checked,
    set(p) { at = p; show(); },
    to: () => (move.box.checked ? { x: at.x, y: at.y, epsg: zone && zonesAt(at).some((x) => x.epsg === Number(zone.value)) ? Number(zone.value) : null } : null),
  };
  return api;
}

// ---------------------------------------------------------------- the rows of each kind of file

/** The data tree of a LandXML file: each surface and alignment, the points, the parcels and feature lines. */
function landXmlRows(app, f, { rows, changed }) {
  const tree = h('div', { class: 'imp-tree', role: 'group', 'aria-label': 'What to import' });
  const branch = (title, items) => {
    if (!items.length) return;
    const all = tick(title, true);
    all.row.classList.add('imp-head');
    const sync = () => { const n = items.filter((i) => i.box.checked).length; all.box.checked = n > 0; all.box.indeterminate = n > 0 && n < items.length; };
    all.box.addEventListener('input', () => { for (const i of items) i.box.checked = all.box.checked; sync(); changed(); });
    for (const i of items) i.box.addEventListener('input', () => { sync(); changed(); });
    tree.append(all.row, h('div', { class: 'imp-kids' }, items.map((i) => i.row)));
  };
  const about = (text) => h('small', { class: 'muted', text });
  const surfaces = f.surfaces.map((s) => tick(s.name, true, about(`${count(s.points, 'point')}`)));
  const alignments = f.alignments.map((a) => tick(a.name, true, about(`${ft(a.length)}${a.curves ? `, ${count(a.curves, 'curve')}` : ''}${a.spirals ? `, ${count(a.spirals, 'spiral')}` : ''}${a.profile ? ', with a profile' : ''}`)));
  const points = tick(count(f.points, 'point'), true), lines = tick(count(f.lines, 'parcel or feature line', 'parcels and feature lines'), true);
  branch(`Surfaces (${f.surfaces.length})`, surfaces);
  branch(`Alignments (${f.alignments.length})`, alignments);
  if (f.points) { tree.append(points.row); points.row.classList.add('imp-head'); points.box.addEventListener('input', changed); }
  if (f.lines) { tree.append(lines.row); lines.row.classList.add('imp-head'); lines.box.addEventListener('input', changed); }
  rows.append(tree);
  const on = (list) => list.map((t, i) => (t.box.checked ? i : -1)).filter((i) => i >= 0);
  // The ground the design is set on: the one named so, else what the drawing has already, else the first.
  const named = f.surfaces.findIndex((s) => /\b(eg|existing|exist|ex|topo|og|survey|ground)\b/i.test(s.name.replace(/[_-]/g, ' ')));
  const now = groundOf(app.objects());
  const ground = f.surfaces.length ? select('Existing ground', [...f.surfaces.map((s, i) => ({ value: i, label: s.name })), { value: -1, label: now ? `${now.name}, as now` : 'None of them' }], named >= 0 ? named : now ? -1 : 0) : null;
  if (ground) rows.append(field('Existing ground', ground, 'The surface the roundabout is tied into, and its cut and fill measured from.'));
  if (ground) ground.addEventListener('input', changed);
  return {
    tooMany: 'Leave out the points or the parcels and feature lines.',
    any: () => on(surfaces).length + on(alignments).length > 0 || (f.points > 0 && points.box.checked) || (f.lines > 0 && lines.box.checked),
    surfacePoints: () => Math.max(0, ...on(surfaces).map((i) => f.surfaces[i].points)),
    shown: () => new Set([...on(surfaces).map((i) => `surface:${i}`), ...on(alignments).map((i) => `alignment:${i}`), ...(points.box.checked ? ['points'] : []), ...(lines.box.checked ? ['lines'] : [])]),
    choice: () => ({ surfaces: on(surfaces), ground: ground && on(surfaces).includes(Number(ground.value)) ? Number(ground.value) : null, alignments: on(alignments), points: f.points > 0 && points.box.checked, lines: f.lines > 0 && lines.box.checked }),
  };
}

/** A point file: its format with the first of its lines as that format reads them, and what to make of the points. */
function pointRows(app, f, { rows, session, near, changed }) {
  let now = f;
  const room = () => OBJECT_LIMITS.objects - app.objects().length;
  const format = select('Point file format', f.formats.map((x) => ({ value: x.id, label: x.label })), f.format);
  const table = h('div', { class: 'imp-table' });
  const asPoints = tick('Add the points to the drawing', f.count <= room());
  // With ground in the drawing already, a few shots are most likely not a new one: she says so if they are.
  const has = groundOf(app.objects());
  const asSurface = tick('Create a surface from them', f.levels >= 3 && !has);
  const name = h('input', { type: 'text', value: has ? 'Surface' : 'Existing Ground', maxlength: '60', 'aria-label': 'Surface name' });
  const ground = tick(has ? `Use it as the existing ground, in place of ${has.name}` : 'Use it as the existing ground', !has);
  const words = h('p', { class: 'muted' });
  function show() {
    const cell = (v, d) => h('td', { text: v === null || v === undefined ? '' : d === undefined ? String(v) : Number(v).toFixed(d) });
    table.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ['Number', 'Northing', 'Easting', 'Elevation', 'Description'].map((t) => h('th', { text: t })))),
      h('tbody', {}, now.rows.map((r) => h('tr', {}, cell(r.number), cell(r.y, 2), cell(r.x, 2), cell(r.z, 2), cell(r.description))))));
    const over = now.count > room();
    asPoints.box.disabled = over;
    if (over) asPoints.box.checked = false;
    asSurface.box.disabled = now.levels < 3;
    if (now.levels < 3) asSurface.box.checked = false;
    words.textContent = over ? `The file has ${whole(now.count)} points and this project has room for ${whole(room())} objects, so they come in as a surface.` : '';
    words.hidden = !over;
    for (const c of [name, ground.box]) c.disabled = !asSurface.box.checked;
  }
  format.addEventListener('input', async () => {
    const r = await session.read({ near: near(), format: format.value });
    if (r.ok) { now = r; show(); changed(); }
  });
  for (const c of [asPoints.box, asSurface.box, ground.box]) c.addEventListener('input', () => { show(); changed(); });
  rows.append(field('Point file format', format, 'P number, N northing, E easting, Z elevation, D description.'), table, asPoints.row, words, asSurface.row, h('div', { class: 'imp-kids' }, field('Surface name', name), ground.row));
  show();
  return {
    tooMany: 'Make a surface from them instead.',
    any: () => asPoints.box.checked || asSurface.box.checked,
    surfacePoints: () => (asSurface.box.checked ? now.levels : 0),
    shown: () => null,
    choice: () => (asSurface.box.checked && !name.value.trim() ? { error: 'Give the surface a name.' } : { points: asPoints.box.checked, surface: asSurface.box.checked, surfaceName: name.value.trim(), ground: ground.box.checked }),
  };
}

/** A drawing: attached under the design or made into objects, and which of its layers. */
function dxfRows(app, f, { rows, how, changed }) {
  const radio = (value, label, help) => { const box = h('input', { type: 'radio', name: 'imp-how', value, checked: how === value }); return { box, row: h('label', { class: 'dlg-check imp-how' }, box, h('span', {}, h('b', { text: label }), h('small', { class: 'muted', text: help }))) }; };
  const attach = radio('attach', 'Attach as a reference', 'It shows under the design, faded, and can be snapped to and traced. It stays on this computer; Claude does not see it.');
  const insert = radio('insert', 'Insert as objects', 'Its lines, arcs, texts and points become part of this drawing, on their own layers.');
  const layers = f.layers.map((l, i) => ({ ...l, i })).filter((l) => l.n > 0), pick = layers.map((l) => ({ l, ...tick(l.name, l.on, h('small', { class: 'muted', text: whole(l.n) })) }));
  for (const p of pick) p.row.insertBefore(h('i', { class: 'imp-color', style: { background: p.l.color } }), p.row.children[1]);
  const total = h('p', { class: 'muted', role: 'status' });
  const all = (v) => () => { for (const p of pick) if (!p.row.hidden) p.box.checked = v; changed(); };
  const bAll = h('button', { type: 'button', class: 'btn', text: 'Select All' }), bNone = h('button', { type: 'button', class: 'btn', text: 'Clear All' });
  bAll.addEventListener('click', all(true));
  bNone.addEventListener('click', all(false));
  const find = h('input', { type: 'text', placeholder: 'Search for layer', 'aria-label': 'Search for layer' });
  find.addEventListener('input', () => { const t = find.value.trim().toLowerCase(); for (const p of pick) p.row.hidden = !!t && !p.l.name.toLowerCase().includes(t); });
  for (const p of pick) p.box.addEventListener('input', changed);
  for (const r of [attach, insert]) r.box.addEventListener('input', changed);
  rows.append(attach.row, insert.row, h('div', { class: 'dlg-row imp-bar' }, find, bAll, bNone), h('div', { class: 'imp-tree', role: 'group', 'aria-label': 'Layers' }, pick.map((p) => p.row)), total);
  const picked = () => pick.filter((p) => p.box.checked), n = () => picked().reduce((s, p) => s + p.l.n, 0);
  return {
    tooMany: 'Choose fewer layers, or attach the drawing as a reference.',
    how: () => (attach.box.checked ? 'attach' : 'insert'),
    any: () => {
      const room = OBJECT_LIMITS.objects - app.objects().length, over = insert.box.checked && n() > room;
      total.textContent = `${count(n(), 'object')} on ${count(picked().length, 'layer')} chosen.${over ? ` This project has room for ${whole(room)}: choose fewer layers, or attach the drawing as a reference.` : ''}`;
      total.classList.toggle('bad', over);
      return picked().length > 0 && !over;
    },
    surfacePoints: () => 0,
    shown: () => new Set(picked().map((p) => String(p.l.i))),
    choice: () => ({ how: attach.box.checked ? 'attach' : 'insert', layers: picked().map((p) => p.l.name) }),
  };
}
