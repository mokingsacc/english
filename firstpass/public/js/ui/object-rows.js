// The Properties palette's rows for selected objects, laid out as the CAD original lays them out. General comes first
// (Color, Layer, Linetype, then the Name and Id that the history and Claude use), then the kind's own property sheet
// (engine/objects.js propsOf): a line's ends and deltas, a polyline's Current Vertex, an arc's center and angles, a COGO
// point's number and elevation, a surface's statistics. With several objects of one kind a row shows the value they
// share, or *VARIES*; objects of different kinds share the General rows only. A change is one set_object (or put_object,
// for a figure such as a diameter) per object, handed to change() in one list, which one U takes back
// (app.changeAll). Pure: tests/page/objects-view.test.mjs.
//   objectRows(objects, { op, change, current, layers, shapeOf, vertex, epsg, rules }) -> { key, rows }
//     objects: the selected objects now; current(): them again at the moment a row is read or set; layers: the names she
//     can put them on; shapeOf(obj): the shape already made; vertex: the vertex the stepper is on, from 0; epsg: the zone,
//     for a point's latitude and longitude; rules: the project's design criteria, for what is said of an alignment
//   A row: { cat, key, label, get(), raw?(), set?(v), parse?(text), type?, options?, of?, at?, exact?, lines?, help? }
import { kindOf, propsOf, typeNameOf } from '../engine/objects.js';
import { LEVEL, ft } from '../engine/kinds/fields.js';
import { layerOf, defaultLayer, sameName } from '../engine/layers.js';
import { toLatLon } from '../engine/crs.js';
import { parseNumber } from '../commands/parser.js';
import { parseStation } from '../engine/alignment.js';
import { roadChecks, roadWords } from '../engine/road-checks.js';

export const VARIES = '*VARIES*';
export const NONE = '<none>';
const fin = Number.isFinite;

/** One value for several, or *VARIES* when they differ. */
export function same(vals) {
  if (!vals.length) return null;
  const k = (v) => JSON.stringify(v ?? null);
  return vals.every((v) => k(v) === k(vals[0])) ? vals[0] : VARIES;
}

/** A number as the palette shows it: four decimals, as the CAD original shows drawing units. */
export const fix4 = (v) => (fin(v) ? (Math.abs(v) < 0.00005 ? '0.0000' : v.toFixed(4)) : '-');

function show(p, v) {
  if (v === VARIES) return VARIES;
  if (p.type === 'elevation') return fin(v) ? fix4(v) : NONE;
  if (p.type === 'yesno') return v ? 'Yes' : 'No';
  if (p.type === 'choice') return (p.options.find((o) => (o.value ?? null) === (v ?? null)) || { label: '-' }).label;
  if (p.zero && v === 0) return p.zero;
  if (p.type === 'text') return v || '';
  if (p.type === 'lines') return String(v ?? '').replace(/\n/g, ' \u21b5 ');
  if (v === null || v === undefined) return p.empty ? 'None' : '-';
  if (typeof v !== 'number') return String(v);
  const s = p.count || p.type === 'vertex' ? v.toLocaleString('en-US') : fix4(v);
  return p.unit && !p.type ? `${s} ${p.unit}` : s;
}

/** What she types in a row: { ok, value } or { ok: false, error }. */
function parse(p, text) {
  const t = String(text).trim();
  if (p.type === 'text') return t || p.empty ? { ok: true, value: t || null } : { ok: false, error: `${p.label} cannot be empty.` };
  if (p.type === 'elevation' && (t === '' || /^(<?none>?|-)$/i.test(t))) return { ok: true, value: null };
  if (p.type === 'station') { const s = parseStation(t); return s === null ? { ok: false, error: `${p.label} must be a station such as 10+00, or its distance in ft.` } : { ok: true, value: Math.round(s * 1000) / 1000 }; }
  if (p.empty && (t === '' || /^(none|-)$/i.test(t))) return { ok: true, value: null };
  if (p.zero && (t === '' || t.toLowerCase() === p.zero.toLowerCase())) return { ok: true, value: 0 };
  const v = parseNumber(t);
  if (v === null) return { ok: false, error: `${p.label} must be a number${p.type === 'elevation' ? `, or ${NONE} for no elevation` : ''}.` };
  if (p.type === 'elevation' && (v < LEVEL.min || v > LEVEL.max)) return { ok: false, error: `${p.label} must be between ${LEVEL.min} and ${LEVEL.max} ft.` };
  if (p.min !== undefined && v <= p.min) return { ok: false, error: `${p.label} must be more than ${p.min}.` };
  return { ok: true, value: Math.round(v * 1000) / 1000 };
}

export function objectRows(objects, { op, change, current = () => objects, layers = [], shapeOf = () => null, vertex = 0, epsg = null, rules = {} }) {
  const ids = objects.map((o) => o.id);
  const now = () => { const list = current(); return ids.map((id) => list.find((o) => o.id === id)).filter(Boolean); };
  const one = objects.length === 1 ? objects[0] : null;
  const types = [...new Set(objects.map(typeNameOf))];
  const known = new WeakMap();   // each object's sheet, worked out once while the object stays as it is
  const sheet = (o) => { let s = known.get(o); if (!s) { s = propsOf(o, { vertex, shape: shapeOf(o) }); known.set(o, s); } return s; };

  const setAll = (path) => (v) => change(now().map((o) => op.setObject(o.id, path, v)));
  const rows = [
    { cat: 'General', key: 'o-color', label: 'Color', get: () => 'ByLayer', help: 'Objects take the color of their layer. LAYER changes a layer\'s color.' },
    {
      cat: 'General', key: 'o-layer', label: 'Layer', type: 'choice', help: 'The layer the object is on, here and in the files you download.',
      options: layers.map((n) => ({ value: n, label: n })),
      get: () => same(now().map(layerOf)), raw: () => same(now().map(layerOf)),
      set: (name) => change(now().map((o) => op.setObject(o.id, 'layer', sameName(name, defaultLayer(o.kind, o)) ? null : name))),
    },
    { cat: 'General', key: 'o-linetype', label: 'Linetype', get: () => 'ByLayer', help: 'Objects take the linetype of their layer.' },
    {
      cat: 'General', key: 'o-name', label: 'Name', type: 'text', help: 'What the history and Claude call it.',
      get: () => same(now().map((o) => o.name)), ...(one ? { set: setAll('name'), parse: (t) => parse({ type: 'text', label: 'Name' }, t) } : {}),
    },
    one ? { cat: 'General', key: 'o-id', label: 'Id', get: () => one.id } : { cat: 'General', key: 'o-count', label: 'Objects', get: () => String(objects.length) },
  ];
  if (types.length > 1) return { key: `mixed|${ids.join(',')}`, rows };

  // The rows every selected object has; a vertex is one object's, so those rows go when several are selected.
  const first = sheet(objects[0]);
  const vertexed = !one && first.some((p) => p.type === 'vertex');
  const shared = first.filter((p) => !(vertexed && (p.type === 'vertex' || /^Vertex /.test(p.label))) && objects.every((o) => sheet(o).some((q) => q.label === p.label && q.cat === p.cat)));
  const fields = kindOf(objects[0]).fields;
  for (const p of shared) {
    const at = (o) => sheet(o).find((q) => q.label === p.label && q.cat === p.cat) || {};
    const read = () => same(now().map((o) => { const v = at(o).value ?? null; return typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v; }));
    const field = fields.find((f) => p.path === f.path) || {};
    const row = { cat: p.cat, key: `o-${p.cat}-${p.label}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: p.label, ...(field.help ? { help: field.help } : {}), type: p.type,
      get: () => show(at(now()[0] || objects[0]), read()), raw: () => { const v = read(); return typeof v === 'number' ? ft(v) : v; }, exact: true };
    if (p.type === 'vertex') Object.assign(row, { of: p.of, at: p.at });
    else if (p.type === 'yesno') Object.assign(row, { type: 'choice', options: [{ value: true, label: 'Yes' }, { value: false, label: 'No' }], set: setAll(p.path) });
    else if (p.type === 'choice') Object.assign(row, { options: p.options, set: setAll(p.path) });
    else if (p.type && (p.path || p.to)) {
      if (p.type === 'lines') row.lines = true;
      row.parse = (t) => (p.type === 'lines' ? { ok: true, value: t } : parse(p, t));
      row.set = p.to ? (v) => change(now().map((o) => op.putObject(o.id, { ...o, ...at(o).to(v) }))) : setAll(p.path);
    }
    rows.push(row);
  }
  if (one && one.kind === 'alignment') {
    const at = rows.findIndex((r) => r.label === 'Design Speed'), told = () => { const o = now()[0]; return o ? roadWords(roadChecks([o], rules)[0]) : '-'; };
    rows.splice(at + 1, 0, { cat: 'Design', key: 'o-road-checks', label: 'Checks', get: told, help: 'Its curves, grades and vertical curves against what the design speed asks. The Checks window lists them.' });
  }
  if (one && one.kind === 'point' && epsg) {
    const geo = (k) => () => { const o = now()[0]; try { return o ? toLatLon(epsg, o.at.x, o.at.y)[k].toFixed(6) : '-'; } catch { return '-'; } };
    rows.push({ cat: 'Information', key: 'o-lat', label: 'Latitude', get: geo('lat') }, { cat: 'Information', key: 'o-lon', label: 'Longitude', get: geo('lon') });
  }
  return { key: `${types[0]}|${ids.join(',')}|${shared.map((p) => p.label).join(',')}|${vertex}|${layers.join(',')}|${one && first.find((p) => p.of) ? first.find((p) => p.of).of : ''}`, rows };
}
