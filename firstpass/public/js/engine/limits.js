// Limits of her own: any figure of the design (engine/measures.js) held at most, or at least, at a value she gives, on
// every leg or truck or on one. "The fastest entry of the North leg at most 22 mph", "every tire 2 ft from a curb". They
// are kept with the project's other limits (project.rules), under an id that says all but the value, so they are set,
// taken back, saved and sent the same way:
//   own.max.speed.entry          every leg's fastest entry, at most        own.min.row.leg@N      the North leg's room, at least
//   own.min.truck.gap@WB-50      the WB-50's closest tire, at least
//
//   limitId('max', 'speed.entry', 'N') -> 'own.max.speed.entry@N'      parseLimit(id) -> { dir, measure, leg } or null
//   limitRule(id) -> a row like one of rules.js (its unit, its bounds and what it is called), or null
//   limitsOf(rules) -> [{ id, dir, measure, leg, value }]
//   judge(limit, figures) -> { status, worst, short, says }       figures: measuresOfShape()
//   standardLimits(rr) -> the standards' own limits in the same form, for a search to hold (engine/search.js)

import { MEASURES, MEASURE_GROUPS, measureById, measureText, ofWhat } from './measures.js';
import { sentence, theLeg } from './format.js';

const ID = /^own\.(min|max)\.([a-z]+\.[a-z]+)(?:@([A-Za-z0-9-]{1,12}))?$/;
const BOUNDS = { ft: [-10000, 100000], mph: [0, 100], degrees: [-180, 180], 'sq ft': [0, 100000000], percent: [0, 100], 'cu yd': [-10000000, 10000000] };
const WORDS = { max: 'at most', min: 'at least' };

export const limitId = (dir, measure, leg = null) => `own.${dir}.${measure}${leg ? `@${leg}` : ''}`;

export function parseLimit(id) {
  const m = ID.exec(String(id ?? ''));
  const row = m && measureById(m[2]);
  if (!row || (m[3] && row.all)) return null;
  return { dir: m[1], measure: m[2], leg: m[3] || null, row };
}

/** What a limit holds, in words: "the fastest entry of leg N at most"; names: leg id -> name, when they are known. */
function whatOf({ dir, row, leg }, names = null) {
  const of = ofWhat(row), label = row.label.charAt(0).toLowerCase() + row.label.slice(1);
  const where = of === 'all' ? '' : of === 'truck' ? ` of ${leg ? `the ${leg}` : 'every truck'}` : ` of ${leg ? (names && names.get(leg) ? theLeg(names.get(leg)) : `leg ${leg}`) : 'every leg'}`;
  return `the ${label}${where} ${WORDS[dir]}`;
}

export function limitRule(id) {
  const p = parseLimit(id);
  if (!p) return null;
  const [min, max] = BOUNDS[p.row.unit] || [-1e9, 1e9];
  return { id, value: null, unit: p.row.unit, min, max, own: true, source: 'Your own limit', label: sentence(whatOf(p)) };
}

/** Her limits among a project's rules, in the order of the figures. */
export function limitsOf(rules) {
  const out = [];
  for (const id of Object.keys(rules || {})) {
    const p = parseLimit(id), value = rules[id];
    if (p && typeof value === 'number' && Number.isFinite(value)) out.push({ id, dir: p.dir, measure: p.measure, leg: p.leg, value });
  }
  const at = (l) => MEASURES.findIndex((m) => m.id === l.measure);
  return out.sort((a, b) => at(a) - at(b) || String(a.leg).localeCompare(String(b.leg)) || (a.dir < b.dir ? -1 : 1));
}

/** A limit as a sentence says it: "the fastest entry of the North leg at most 22 mph". */
export function limitWords(l, names = null) {
  const row = measureById(l.measure);
  return `${whatOf({ dir: l.dir, row, leg: l.leg }, names)} ${measureText({ ...row, places: String(l.value).split('.')[1]?.length || 0 }, l.value)}`;
}

const TINY = 1e-6;
/** Whether a limit is on grades or earthwork, which take the finished surface to judge. */
export const isEarth = (l) => /^(grade|earth)\./.test(l.measure);
/** How far past a limit a value is, in the figure's own unit: 0 or less when it is kept. */
export const past = (l, v) => (l.dir === 'max' ? v - l.value : l.value - v);

/**
 * Whether a design keeps a limit: { status: 'pass' | 'fail' | 'info', worst: the figure nearest to breaking it or
 * furthest past it, by: how far past it, says }. 'info' when the design has no such figure (yet).
 */
export function judge(l, figures, names = null) {
  const mine = figures.filter((m) => m.id === l.measure && (!l.leg || m.leg === l.leg) && m.value !== null);
  const words = limitWords(l, names);
  if (!mine.length) {
    const why = l.measure.startsWith('truck.') ? 'the truck turns are not worked out yet, or that truck is not checked'
      : isEarth(l) ? 'the surface is not worked out yet, or there is no ground in this drawing' : l.measure.startsWith('row.') ? 'no right of way line is drawn near it' : l.measure.startsWith('cross.') ? 'there is no crosswalk' : 'the design has no such figure';
    return { status: 'info', worst: null, by: null, says: sentence(`${words}: not judged, ${why}.`) };
  }
  // Of legs with the same figure the first is named, not whichever rounding happens to favor.
  const worst = mine.reduce((a, b) => (past(l, b.value) > past(l, a.value) + TINY ? b : a)), by = past(l, worst.value);
  const who = worst.of === 'leg' ? `${theLeg(worst.name)} has ` : worst.of === 'truck' ? `the ${worst.name} has ` : 'it is ';
  const reads = measureText(worst), limit = measureText(worst, l.value);
  const text = by > TINY && reads === limit ? measureText({ ...worst, places: worst.places + 2 }) : reads;
  return { status: by > TINY ? 'fail' : 'pass', worst, by, says: sentence(`${words}: ${who}${text}.`) };
}

/** The limits the standards' checks set, as limits of the same form; a rule that is another limit's partner is left to it. */
export function standardLimits(rr) {
  const to = (dir, measure, rule) => ({ id: rule, dir, measure, leg: null, value: rr.get(rule) });
  return [
    to('max', 'speed.entry', 'speed.entry.max'), to('max', 'speed.drop', 'speed.consistency.warn'), to('min', 'angle.entry', 'angle.entry.min'), to('max', 'angle.entry', 'angle.entry.max'),
    to('max', 'angle.view', 'angle.view.max'), to('min', 'truck.gap', 'truck.clear.min'), to('min', 'cross.refuge', 'cross.refuge.min'), to('min', 'row.gap', 'row.clear'),
    { id: 'truck.cab', dir: 'max', measure: 'truck.cab', leg: null, value: 0.25 },
  ];
}

/** The figures to choose from, by group, for a list: [{ group, items: [{ id, label, unit, of, better }] }]. */
export const limitChoices = () => MEASURE_GROUPS.map((group) => ({ group, items: MEASURES.filter((m) => m.group === group).map((m) => ({ id: m.id, label: m.label, unit: m.unit, of: ofWhat(m), better: m.better })) }));
