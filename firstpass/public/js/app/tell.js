// A design worked out, in the compact form the connector's tools hand on: numbers to one place, no drawing geometry. The
// server tells the quick answers this way and her page the whole ones (app/asks/), so both read alike. Pure.
//   headlineView(headline)  checksView(checks, { detail })  legsView(legs, round)  figuresView(result, rules)
//   designView(result, round, rules) -> { ok, problems, headline, checks, legs, figures }     told(view) -> what does not pass, in words
import { designMeasures } from '../engine/measures.js';

export const r1 = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);

/** The headline numbers: worst entry speed, worst speed difference, land take, fails and warns, and its sentence. */
export function headlineView(h) {
  if (!h) return null;
  return { text: h.text, worst_entry_mph: r1(h.worstEntrySpeed && h.worstEntrySpeed.value), worst_entry_leg: (h.worstEntrySpeed && h.worstEntrySpeed.leg) || null,
    worst_speed_difference_mph: r1(h.worstSpeedDrop && h.worstSpeedDrop.value), worst_speed_difference_leg: (h.worstSpeedDrop && h.worstSpeedDrop.leg) || null,
    land_sqft: h.landTake ? Math.round(h.landTake.sqft) : null, land_acres: h.landTake ? Math.round(h.landTake.acres * 100) / 100 : null,
    fails: h.fails, warns: h.warns };
}

/** The checks. detail: explain on each, the fix and each leg's words where it warns or fails. */
export function checksView(checks, { detail = false } = {}) {
  return (checks || []).map((c) => {
    const out = { id: c.id, status: c.status, value: r1(c.value), unit: c.unit ?? null, limit: c.limit ?? null };
    if (!detail) return out;
    out.title = c.title;
    out.explain = c.explain || null;
    if (c.fix && c.status !== 'pass') out.fix = c.fix;
    if ((c.items || []).length) out.legs = c.items.map((i) => ({ leg: i.leg, status: i.status, value: r1(i.value), ...(i.status === 'warn' || i.status === 'fail' ? { text: i.text } : {}) }));
    return out;
  });
}

// What the engine built against the parameter she asked for: [engine's built value, parameter, key]. The engine may
// build a leg a little differently from what was asked (a curb radius that has to meet the circle, a splitter island made
// longer so its lanes can widen), and Claude should talk about the shape as built. The splitter island's width where it
// meets the circle is another place than the body width she asks for (the island widens toward the circle), so it is
// given as its own number under its own key, not as a built body width.
export const BUILT = [
  ['entryRadiusBuilt', 'entryRadius'], ['exitRadiusBuilt', 'exitRadius'],
  ['entryWidthBuilt', 'entryWidth'], ['exitWidthBuilt', 'exitWidth'],
  ['splitterLengthBuilt', 'splitterLength'],
  ['splitterWidthAtCircle', 'splitterWidth', 'splitterWidthAtCircle'],
];

/**
 * Each leg's fastest path radii (ft) and speeds (mph); null means the path does not curve there or is not drawn.
 * With the asked parameters (round), a leg built other than asked also has as_built (feet): {entryRadius: {asked,
 * built}, ..., splitterWidthAtCircle: n}, only for the values the engine reports that differ by more than 0.05 ft.
 */
export function legsView(legs, round = null) {
  const one = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, r1(v)]));
  const asked = new Map(((round && round.legs) || []).map((l) => [l.id, l]));
  return (legs || []).map((l) => {
    const out = { id: l.id, name: l.name, bearing: l.bearing, R: one(l.R), V: one(l.V) };
    const a = asked.get(l.id);
    if (!a) return out;
    const diff = {};
    for (const [built, param, key] of BUILT) {
      const b = l[built], q = a[param];
      if (!(typeof b === 'number' && Number.isFinite(b) && typeof q === 'number' && Math.abs(b - q) > 0.05)) continue;
      if (key) diff[key] = r1(b); else diff[param] = { asked: q, built: r1(b) };
    }
    if (Object.keys(diff).length) out.as_built = diff;
    return out;
  });
}

/**
 * Every figure of the design (engine/measures.js), one row for each kind: { id, label, unit, value } for the whole design,
 * or legs: { N: 24.6, ... } or trucks: { 'WB-50': 1.3, ... }. A figure there is none of is left out.
 */
export function figuresView(result, rules) {
  const rows = new Map();
  for (const m of designMeasures(result, rules)) {
    if (m.value === null) continue;
    const f = 10 ** m.places, v = Math.round(m.value * f) / f;
    if (!rows.has(m.id)) rows.set(m.id, { id: m.id, label: m.label, unit: m.unit });
    const row = rows.get(m.id);
    if (m.of === 'all') row.value = v;
    else { const of = m.of === 'leg' ? 'legs' : 'trucks'; (row[of] = row[of] || {})[m.leg] = v; }
  }
  return [...rows.values()];
}

/** One design worked out whole: its headline, every check with its words, each leg and every figure. */
export function designView(result, round, rules) {
  return { ok: result.ok, problems: result.problems, headline: headlineView(result.headline), checks: checksView(result.checks, { detail: true }), legs: legsView(result.legs, round), figures: figuresView(result, rules) };
}

/** What the checks that warn or fail say, a sentence or two each; '' when every one passes. */
export function told(view) {
  return (view.checks || []).filter((c) => c.status === 'fail' || c.status === 'warn').map((c) => {
    const mine = (c.legs || []).filter((i) => i.text).slice(0, 2).map((i) => i.text);
    return `${c.title} ${c.status === 'fail' ? 'fails' : 'warns'}${mine.length ? `: ${mine.join(' ')}` : '.'}`;
  }).join(' ');
}
