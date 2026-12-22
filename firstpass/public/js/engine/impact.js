// What a change does to a design: two designs side by side, what was changed to get from one to the other, and every
// figure (engine/measures.js) before and after, with whether it got better or worse.
//
//   impactOf(before, after) -> { ok, text, inputs, rows, checks, better, worse, waiting }
//     before, after: { round, rules, lines, result }     result: evaluate()'s answer; lines: the lines with a use, and
//       the ground
//     inputs: [{ text, label, where, before, after }]    what was changed, the same change of every leg on one line
//     rows: [{ id, of, leg, name, group, label, unit, places, check, before, after, verdict, status }]
//        verdict: 'better', 'worse', 'changed' (neither way is better), 'same' or 'waiting' (trucks still being steered,
//          or the surface still being set in the ground)
//        status: what its check says of it now      was: what it said before
//     checks: [{ id, title, before, after }]             the checks whose verdict changed
//     text: the change in one or two sentences
// A figure counts as changed only when it reads differently, so nothing is listed that she could not see.

import { MEASURES, designMeasures, measureKey, measureName, measureText, measureFromTo } from './measures.js';
import { PARAMS, legField, paramText as valueText } from './roundabout/params.js';
import { RULES, ruleValue } from './rules.js';
import { num, theLeg, listing, sentence } from './format.js';

const VERDICTS = { pass: 'passes', warn: 'warns', fail: 'fails', info: 'is not judged' };
const USES = { right_of_way: 'Right of way line', truck_path: 'Truck path' };
const whatIs = (o) => (o.kind === 'surface' ? 'Ground' : USES[o.use] || 'Line');

/** A parameter's value as it reads here: "55 ft", "22.5\u00b0", "by ground". */
const paramText = (p, v) => valueText(p, v, { symbols: true });

/** What was changed between two designs, in the order of the parameter table: [{ text, label, where, before, after }]. */
export function inputsChanged(before, after) {
  const out = [];
  const A = before.round, B = after.round;
  const say = (label, where, b, a) => {
    const unit = (/ \D+$/.exec(b) || [''])[0];
    out.push({ label, where, before: b, after: a, text: `${label}${where ? ` of ${where}` : ''}: ${unit && a.endsWith(unit) ? b.slice(0, -unit.length) : b} to ${a}` });
  };
  const old = new Map(A.legs.map((L) => [L.id, L])), now = new Map(B.legs.map((L) => [L.id, L]));
  for (const L of B.legs) if (!old.has(L.id)) out.push({ label: 'Leg added', where: '', before: '', after: L.name, text: `${sentence(theLeg(L.name))} was added` });
  for (const L of A.legs) if (!now.has(L.id)) out.push({ label: 'Leg removed', where: '', before: L.name, after: '', text: `${sentence(theLeg(L.name))} was removed` });
  const both = B.legs.filter((L) => old.has(L.id));
  if (A.center.x !== B.center.x || A.center.y !== B.center.y) {
    const d = Math.hypot(B.center.x - A.center.x, B.center.y - A.center.y);
    out.push({ label: 'Center', where: '', before: '', after: `${num(d, 2)} ft`, text: `The center moved ${num(d, 2)} ft` });
  }
  for (const p of PARAMS) {
    if (p.path.startsWith('center.')) continue;
    if (!p.path.startsWith('legs.*.')) { if ((A[p.path] ?? null) !== (B[p.path] ?? null)) say(p.label, '', paramText(p, A[p.path]), paramText(p, B[p.path])); continue; }
    const f = legField(p), groups = new Map();
    for (const L of both) {
      const a = old.get(L.id)[f] ?? null, b = L[f] ?? null;
      if (a === b) continue;
      const key = `${a}|${b}`;
      if (groups.has(key)) groups.get(key).legs.push(L); else groups.set(key, { a, b, legs: [L] });
    }
    for (const g of groups.values()) say(p.label, g.legs.length === both.length && both.length > 1 ? 'every leg' : listing(g.legs.map((L) => theLeg(L.name))), paramText(p, g.a), paramText(p, g.b));
  }
  const ra = before.rules || {}, rb = after.rules || {};
  for (const r of RULES) {
    const a = ra[r.id] ?? r.value, b = rb[r.id] ?? r.value;
    if (a !== b) say(r.label, '', ruleValue(r, a), ruleValue(r, b));
  }
  const la = new Map((before.lines || []).map((o) => [o.id, o])), lb = new Map((after.lines || []).map((o) => [o.id, o]));
  const shape = (o) => JSON.stringify([o.use, !!o.closed, o.points]);
  const line = (o, what) => out.push({ label: whatIs(o), where: '', before: '', after: o.name, text: `${whatIs(o)} ${o.name} was ${what}` });
  for (const o of lb.values()) if (!la.has(o.id)) line(o, 'added'); else if (o !== la.get(o.id) && shape(o) !== shape(la.get(o.id))) line(o, 'changed');
  for (const o of la.values()) if (!lb.has(o.id)) line(o, 'removed');
  return out;
}

export function impactOf(before, after) {
  const inputs = inputsChanged(before, after);
  const a = before.result, b = after.result;
  if (!a || !b || !a.ok || !b.ok) {
    const text = b && !b.ok ? `The shape cannot be built now, so its figures cannot be set against the ones before. ${(b.problems || [])[0] || ''}`.trim()
      : a && !a.ok ? 'The shape before could not be built, so there is nothing to set these figures against.' : 'Still being worked out.';
    return { ok: false, text, inputs, rows: [], checks: [], better: 0, worse: 0, waiting: false };
  }
  const old = new Map(designMeasures(a, before.rules).map((m) => [measureKey(m), m]));
  const now = new Map(designMeasures(b, after.rules).map((m) => [measureKey(m), m]));
  // In the order of the table, each kind of figure with the legs it has now and then those it had only before.
  const keys = [];
  for (const { id } of MEASURES) {
    for (const [k, m] of now) if (m.id === id) keys.push(k);
    for (const [k, m] of old) if (m.id === id && !now.has(k)) keys.push(k);
  }
  const trucksLate = !a.trucks !== !b.trucks || (!a.trucks && !b.trucks && truckRules(after.rules)), surfaceLate = !a.grading || !b.grading;
  const isLate = (id) => (id.startsWith('truck') ? trucksLate : /^(grade|earth)/.test(id) && surfaceLate);
  const rows = [];
  for (const k of keys) {
    const x = old.get(k) || null, y = now.get(k) || null, m = y || x;
    const waiting = isLate(m.id);
    const row = { id: m.id, of: m.of, leg: m.leg, name: m.name, group: m.group, label: m.label, unit: m.unit, places: m.places, check: m.check,
      before: x ? x.value : null, after: y ? y.value : null, was: x ? x.status : null, status: y ? y.status : null, verdict: 'same' };
    if (row.before === null && row.after === null && !waiting) continue;
    if (waiting) row.verdict = 'waiting';
    else if (measureText(m, row.before) !== measureText(m, row.after)) {
      const ca = x ? x.cost : null, cb = y ? y.cost : null;
      // Between two advised values both can be good: a move inside them is neither better nor worse.
      row.verdict = ca === null || cb === null || Math.abs(ca - cb) < 1e-9 ? 'changed' : cb < ca ? 'better' : 'worse';
    }
    rows.push(row);
  }
  const was = new Map(a.checks.map((c) => [c.id, c]));
  const checks = b.checks.filter((c) => was.has(c.id) && was.get(c.id).status !== c.status && !isLate(c.id))
    .map((c) => ({ id: c.id, title: c.title, before: was.get(c.id).status, after: c.status }));
  const better = rows.filter((r) => r.verdict === 'better').length, worse = rows.filter((r) => r.verdict === 'worse').length;
  return { ok: true, text: say(rows, checks, inputs), inputs, rows, checks, better, worse, waiting: rows.some((r) => r.verdict === 'waiting') };
}

/** Whether any truck is to be checked: with none, an answer without truck turns is whole. */
function truckRules(rules) {
  return RULES.some((r) => r.unit === 'switch' && r.id.startsWith('truck.') && ((rules || {})[r.id] ?? r.value) >= 0.5);
}

// The figures the sentence speaks of, each by its worst leg or truck, in this order.
const HEADLINES = [
  { id: 'speed.entry', pick: Math.max, words: 'the fastest entry' }, { id: 'truck.gap', pick: Math.min, words: 'the closest tire to a curb' },
  { id: 'row.gap', pick: Math.min, words: 'the room to the right of way line' }, { id: 'speed.drop', pick: Math.max, words: 'the largest speed difference' },
  { id: 'size.land', pick: Math.max, words: 'land take' }, { id: 'earth.cut', pick: Math.max, words: 'the cut' }, { id: 'earth.fill', pick: Math.max, words: 'the fill' },
];

function say(rows, checks, inputs) {
  const parts = [];
  for (const h of HEADLINES) {
    const mine = rows.filter((r) => r.id === h.id && r.verdict !== 'waiting');
    const at = (k) => { const v = mine.map((r) => r[k]).filter((x) => x !== null); return v.length ? h.pick(...v) : null; };
    const x = at('before'), y = at('after');
    if (!mine.length || x === null || y === null) continue;
    const [m] = mine, tx = measureText(m, x), ty = measureText(m, y);
    if (tx !== ty) parts.push(`${h.words}${parts.length ? '' : ' goes'} from ${measureFromTo(m, x, y)}`);
  }
  const verdicts = checks.map((c) => `${c.title} now ${VERDICTS[c.after]}`);
  const moved = rows.some((r) => r.verdict !== 'same' && r.verdict !== 'waiting');
  const out = [];
  if (parts.length) out.push(`${sentence(listing(parts.slice(0, 5)))}.`);
  else if (!moved && !verdicts.length) out.push(inputs.length ? 'No figure changes by enough to read differently.' : 'Nothing has changed.');
  else if (!parts.length) out.push('The headline figures stay the same.');
  if (verdicts.length) out.push(`${listing(verdicts)}.`);
  return out.join(' ');
}

/**
 * The rows for a table or a list: legs whose figure went the same way, from and to the same reading, share one row, with
 * every one of them named (`legs` has their ids; "every leg" when it is all of them).
 */
export function mergedRows(rows) {
  const count = new Map(), groups = new Map();
  for (const r of rows) if (r.of === 'leg') count.set(r.id, (count.get(r.id) || 0) + 1);
  for (const r of rows) {
    const key = r.of === 'leg' ? [r.id, r.verdict, measureText(r, r.before), measureText(r, r.after), r.was, r.status].join('|') : `${r.id}|${r.leg}`;
    if (groups.has(key)) groups.get(key).push(r); else groups.set(key, [r]);
  }
  return [...groups.values()].map((g) => (g[0].of !== 'leg' ? g[0] : { ...g[0], legs: g.map((r) => r.leg),
    name: g.length > 1 && g.length === count.get(g[0].id) ? 'every leg' : listing(g.map((r) => r.name)).replace(/ leg(?=,| and )/g, '') + (g.length > 1 ? 's' : '') }));
}

/** The whole report as plain text, for the clipboard, an email or the connector. title: its first line. */
export function impactLines(impact, title = '', { all = false } = {}) {
  const out = [];
  if (title) out.push(title);
  if (impact.inputs.length) out.push('What was changed:', ...impact.inputs.map((i) => `  ${i.text}`));
  out.push(impact.text);
  let group = null;
  for (const r of mergedRows(impact.rows)) {
    if (!all && (r.verdict === 'same' || r.verdict === 'waiting')) continue;
    if (r.group !== group) { group = r.group; out.push(`${group}:`); }
    out.push(`  ${measureName(r)}: ${measureFromTo(r, r.before, r.after)}${r.verdict === 'same' ? ' (the same)' : r.verdict === 'changed' ? '' : ` (${r.verdict})`}`);
  }
  return out;
}

/** What a figure moved by, with its sign: "+1.9 mph"; "" when it was or is not there. */
export function changeText(r) {
  if (r.before === null || r.after === null) return '';
  // Between the two figures as they read, so the table adds up: 1.7 to 1.8 is +0.1.
  const f = 10 ** r.places, d = (Math.round(r.after * f) - Math.round(r.before * f)) / f;
  return d === 0 ? '' : `${d < 0 ? '-' : '+'}${measureText(r, Math.abs(d))}`;
}
