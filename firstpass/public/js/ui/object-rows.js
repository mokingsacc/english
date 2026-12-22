// The Properties palette's rows for selected objects (docs/design.md Phase 2), from the kind's own tables: General (Name,
// Kind, Id), then the kind's fields (a number such as the contour interval, a yes or no such as Closed, a point as its
// Easting, Northing and Level, a list of points as its count and, for up to POINT_ROWS points, each point's three
// values), then Measures (read only, from the kind's measures of the object as saved). Every editable row changes the
// drawing with one set_object per object, handed to change() in one list: the page sends it as one change, so U takes
// it back, or as several when more than 60 objects are selected (app.changeAll). Pure: tests/page/objects-view.test.mjs
// checks the rows.
//   objectRows(objects, { op, change, current, measures }) -> { key, rows }
//     objects: the selected objects now; current(): them again at the moment a row is read or set (store order);
//     measures(obj) -> [{ id, label, value, unit }]. A row: { cat, key, label, get(), set?(v), parse?(text), exact?, help? }
import { kindOf } from '../engine/objects.js';
import { ft, LEVEL } from '../engine/kinds/fields.js';

export const POINT_ROWS = 30;      // a line with more points shows its count only; its grips and LEVEL change them
export const VARIES = '*VARIES*';
const fin = Number.isFinite;

/** One value for several, or *VARIES* when they differ. */
function same(vals) {
  if (!vals.length) return null;
  const k = (v) => JSON.stringify(v ?? null);
  return vals.every((v) => k(v) === k(vals[0])) ? vals[0] : VARIES;
}

const feet = (v) => (v === VARIES ? VARIES : fin(v) ? `${ft(v)} ft` : '-');
const level = (v) => (v === VARIES ? VARIES : fin(v) ? `${ft(v)} ft` : 'None');

/** A number typed in a row: "104.5", "104.5 ft", "104.5'". */
function parseNumber(text, { label, min = -Infinity, max = Infinity, unit = 'ft', none = false } = {}) {
  const t = String(text).trim();
  if (none && /^(none|no level|-)$/i.test(t)) return { ok: true, value: null };
  const v = Number(t.replace(/\s*(ft|feet|')\s*$/i, ''));
  if (!fin(v)) return { ok: false, error: `${label} must be a number in ${unit}${none ? ', or None for no level' : ''}.` };
  if (v < min || v > max) return { ok: false, error: `${label} must be between ${min} and ${max} ${unit}.` };
  return { ok: true, value: Math.round(v * 1000) / 1000 };
}

function parseYesNo(text, label) {
  const t = String(text).trim().toLowerCase();
  if (['yes', 'y', 'true', 'closed', 'close', '1'].includes(t)) return { ok: true, value: true };
  if (['no', 'n', 'false', 'open', 'opened', '0'].includes(t)) return { ok: true, value: false };
  return { ok: false, error: `${label} is Yes or No.` };
}

function showMeasure(m) {
  if (m.value === null || m.value === undefined) return '-';
  if (typeof m.value !== 'number') return String(m.value);
  const v = Math.abs(m.value) >= 1000 && Number.isInteger(m.value) ? m.value.toLocaleString('en-US') : String(Math.round(m.value * 1000) / 1000);
  return m.unit ? `${v} ${m.unit}` : v;
}

export function objectRows(objects, { op, change, current = () => objects, measures = () => [] }) {
  const ids = objects.map((o) => o.id);
  const now = () => { const list = current(); return ids.map((id) => list.find((o) => o.id === id)).filter(Boolean); };
  const setAll = (path) => (v) => change(now().map((o) => op.setObject(o.id, path, v)));
  const kinds = [...new Set(objects.map((o) => o.kind))];
  const kind = kinds.length === 1 ? kindOf(kinds[0]) : null;
  const rows = [];
  const one = objects.length === 1 ? objects[0] : null;

  rows.push({
    cat: 'General', key: 'o-name', label: 'Name', text: true, help: 'The name in the history, on Claude\'s side and in the files you download.',
    get: () => same(now().map((o) => o.name)), ...(one ? { set: setAll('name') } : {}),
  });
  rows.push({ cat: 'General', key: 'o-kind', label: 'Kind', get: () => (kind ? kind.title : VARIES) });
  if (one) rows.push({ cat: 'General', key: 'o-id', label: 'Id', get: () => one.id });
  else rows.push({ cat: 'General', key: 'o-count', label: 'Objects', get: () => String(objects.length) });
  if (!kind) return { key: `mixed|${ids.join(',')}`, rows };

  const cat = kind.title;
  let pointCount = 0;
  for (const f of kind.fields) {
    const path = f.path;
    if (f.type === 'number') {
      rows.push({
        cat, key: `o-f-${path}`, label: f.label, help: f.help, exact: true,
        get: () => { const v = same(now().map((o) => o[path])); return v === VARIES ? VARIES : fin(v) ? `${ft(v)} ${f.unit || ''}`.trim() : '-'; },
        raw: () => same(now().map((o) => o[path])),
        parse: (t) => parseNumber(t, { label: f.label, min: f.min, max: f.max, unit: f.unit || '' }),
        set: setAll(path),
      });
    } else if (f.type === 'bool') {
      rows.push({
        cat, key: `o-f-${path}`, label: f.label, help: f.help, text: true,
        get: () => { const v = same(now().map((o) => !!o[path])); return v === VARIES ? VARIES : v ? 'Yes' : 'No'; },
        parse: (t) => parseYesNo(t, f.label),
        set: setAll(path),
      });
    } else if (f.type === 'point') {
      const coord = (c, label, none) => ({
        cat, key: `o-f-${path}-${c}`, label, help: f.help, exact: true,
        get: () => { const v = same(now().map((o) => (o[path] ? o[path][c] : null))); return c === 'z' ? level(v) : feet(v); },
        raw: () => same(now().map((o) => (o[path] ? o[path][c] : null))),
        parse: (t) => parseNumber(t, { label, ...(c === 'z' ? LEVEL : {}), none }),
        set: setAll(`${path}.${c}`),
      });
      rows.push(coord('x', 'Easting', false), coord('y', 'Northing', false), coord('z', 'Level', true));
    } else if (f.type === 'points') {
      rows.push({ cat, key: `o-f-${path}-n`, label: f.label, get: () => { const v = same(now().map((o) => (Array.isArray(o[path]) ? o[path].length : 0))); return v === VARIES ? VARIES : String(v); } });
      if (one && Array.isArray(one[path]) && one[path].length <= POINT_ROWS) {
        pointCount = one[path].length;
        const needZ = kind.kind === 'surface';
        for (let i = 0; i < pointCount; i++) {
          const at = (o) => (o && Array.isArray(o[path]) ? o[path][i] : null);
          const coord = (c, label) => ({
            cat: 'Points', key: `o-p-${i}-${c}`, label: `Point ${i + 1} ${label}`, sub: c !== 'x', exact: true,
            get: () => { const p = at(now()[0]); const v = p ? p[c] : null; return c === 'z' ? level(v) : feet(v); },
            raw: () => { const p = at(now()[0]); return p ? p[c] : null; },
            parse: (t) => parseNumber(t, { label: `Point ${i + 1} ${label.toLowerCase()}`, ...(c === 'z' ? LEVEL : {}), none: c === 'z' && !needZ }),
            set: setAll(`${path}.${i}.${c}`),
          });
          rows.push(coord('x', 'easting'), coord('y', 'northing'), coord('z', 'level'));
        }
      }
    }
  }
  const ms = one ? measures(one) : [];
  if (one) {
    for (const m of ms) rows.push({ cat: 'Measures', key: `o-m-${m.id}`, label: m.label, measure: true, get: () => { const o = now()[0]; const list = o ? measures(o) : []; const x = list.find((y) => y.id === m.id); return x ? showMeasure(x) : '-'; } });
  }
  return { key: `${kind.kind}|${ids.join(',')}|${pointCount}|${ms.map((m) => m.id).join(',')}`, rows };
}
