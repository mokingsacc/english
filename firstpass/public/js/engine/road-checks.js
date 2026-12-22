// What the design speed of a road asks of its alignment and its profile, point by point: the radius of each curve, the
// steepest and flattest grades, and the length of each vertical curve for stopping sight distance (road-criteria.js).
//   roadCheck(obj, rules) -> one check in the form the roundabout's have (checks/index.js), so it is shown the same way; null for a
//     road with no design speed, which is not judged:
//     { id: 'road:AL1', object: 'AL1', title, status, value, unit, limit, items: [{ status, text, pi? | pvi? }], explain, fix, where }
//   roadChecks(objects, rules) -> one for each alignment of the drawing that has a design speed; each is kept until its road or the rules change
//   curveJudged(pvi, speed) -> { status, need, text }   one PVI of a profile, for its row in the Profile window
import { layoutOf, stationText } from './alignment.js';
import { profileOf } from './profile.js';
import { roadCriteria, curveNeed, TURNING } from './road-criteria.js';
import { resolveRules } from './rules.js';
import { whole, listing } from './format.js';
import { DEG } from './geom.js';

const n1 = (v) => (Math.abs(v - Math.round(v)) < 0.05 ? whole(v) : v.toFixed(1));
const n2 = (v) => String(Number(v.toFixed(2)));
const TINY = 0.005;

/** A vertical curve against what stopping at the design speed takes: too short for the sight distance fails, shorter than usual warns. */
export function curveJudged(p, speed) {
  if (p.kind === null) return { status: 'pass', need: 0, text: 'The grade does not change here.' };
  const need = curveNeed(p.change, speed), A = `${n2(Math.abs(p.change))} percent`;
  if (!need.length) return { status: 'pass', need: 0, text: `The grade changes by ${A}, too little to need a curve.` };
  const what = `${p.kind === 'crest' ? 'crest' : 'sag'} curve`;
  if (p.length >= need.length - 0.5) return { status: 'pass', need: need.length, text: `The ${what} is ${n1(p.length)} ft long; ${n1(need.length)} ft is needed at ${speed} mph.` };
  if (!p.length) return { status: 'fail', need: need.length, text: `The grade changes by ${A} with no curve; ${n1(need.length)} ft is needed at ${speed} mph.` };
  const sight = need.forSight > p.length + 0.5;
  return { status: sight ? 'fail' : 'warn', need: need.length,
    text: sight ? `The ${what} is ${n1(p.length)} ft long; seeing ${whole(need.sight)} ft ahead at ${speed} mph takes ${n1(need.forSight)} ft.` : `The ${what} is ${n1(p.length)} ft long; at least ${n1(need.length)} ft is usual at ${speed} mph.` };
}

export function roadCheck(obj, rules) {
  if (!obj.speed) return null;
  const rr = resolveRules(rules || {}), c = roadCriteria(rr, obj.speed), L = layoutOf(obj), P = profileOf(obj.profile), items = [], points = [], fixes = [];
  const add = (status, text, at = {}, where = null) => { items.push({ leg: null, status, value: null, text, ...at }); if (status !== 'pass' && where) points.push(where); };
  let tight = null;
  for (const k of L.curves) {
    const ok = k.r >= c.radius - 0.5, who = `Curve at point ${k.i + 1}`;
    add(ok ? 'pass' : 'fail', `${who}: radius ${n1(k.r)} ft; ${whole(Math.ceil(c.radius))} ft is the least at ${obj.speed} mph with ${n1(rr.get('align.e'))} percent superelevation.`, { pi: k.i }, { x: k.mid.x, y: k.mid.y });
    if (!tight || k.r < tight) tight = k.r;
    const turn = Math.abs(k.delta) / DEG;
    if (turn < TURNING.few && k.length < TURNING.long - 0.5) add('info', `${who} is ${n1(k.length)} ft long. Where a road turns less than ${TURNING.few} degrees, ${TURNING.long} ft or more keeps it from looking like a kink.`, { pi: k.i });
  }
  if (items.some((i) => i.status === 'fail')) fixes.push(`make the tight curves ${whole(Math.ceil(c.radius / 10) * 10)} ft or more`);
  let corner = false;
  for (let i = 1; i + 1 < obj.points.length; i++) {
    if (L.curves.some((k) => k.i === i)) continue;
    const a = obj.points[i - 1], b = obj.points[i], d = obj.points[i + 1], turn = Math.abs(Math.atan2((b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x), (b.x - a.x) * (d.x - b.x) + (b.y - a.y) * (d.y - b.y))) / DEG;
    if (turn < 0.005) continue;
    if (turn <= TURNING.none) { add('pass', `Point ${i + 1} turns ${n2(turn)} degrees, too little to need a curve.`, { pi: i }); continue; }
    corner = true;
    add('fail', `Point ${i + 1} is a corner of ${n1(turn)} degrees with no curve.`, { pi: i }, { x: b.x, y: b.y });
  }
  if (corner) fixes.push('give each corner a radius');
  if (P) {
    const before = items.length;
    P.pvis.forEach((p, i) => {
      if (p.out !== null) {
        const next = P.pvis[i + 1], span = `from ${stationText(p.s)} to ${stationText(next.s)}`, g = Math.abs(p.out);
        if (g > c.gradeMax + TINY) add('fail', `The grade ${span} is ${n2(p.out)} percent; ${n1(c.gradeMax)} percent is the steepest allowed.`, { pvi: i });
        else if (g < c.gradeMin - TINY) add('warn', `The grade ${span} is ${n2(p.out)} percent; a road needs ${n2(c.gradeMin)} percent to drain along its curbs.`, { pvi: i });
      }
      if (p.kind) { const j = curveJudged(p, obj.speed); add(j.status, `PVI at ${stationText(p.s)}: ${j.text.charAt(0).toLowerCase()}${j.text.slice(1)}`, { pvi: i }); }
    });
    const mine = items.slice(before);
    if (mine.some((i) => i.status === 'fail' && /grade .* steepest/.test(i.text))) fixes.push('ease the steep grades');
    if (mine.some((i) => i.status !== 'pass' && /curve/.test(i.text))) fixes.push('lengthen the vertical curves marked');
    if (!mine.length) add('pass', `One grade of ${n2(P.steepest)} percent all the way.`);
    if (P.start > L.start + 1 || P.end < L.end - 1) add('info', `The profile runs from ${stationText(P.start)} to ${stationText(P.end)}; the alignment from ${stationText(L.start)} to ${stationText(L.end)}.`);
  } else add('info', 'It has no finished profile yet. PROFILE makes one.');
  const bad = items.filter((i) => i.status === 'fail' || i.status === 'warn'), status = items.some((i) => i.status === 'fail') ? 'fail' : bad.length ? 'warn' : 'pass';
  return {
    id: `road:${obj.id}`, object: obj.id, title: obj.name, order: 1000, status,
    value: bad.length, unit: 'to fix', limit: null, items: [...bad, ...items.filter((i) => !bad.includes(i))],
    explain: `${obj.name} as a road for ${obj.speed} mph: ${L.curves.length ? `${L.curves.length} curve${L.curves.length === 1 ? '' : 's'}, the tightest ${n1(tight)} ft` : 'no curves'}${P ? `, grades to ${n2(Math.abs(P.steepest))} percent` : ''}. It is held to a radius of ${whole(Math.ceil(c.radius))} ft, ${n1(c.gradeMax)} percent of grade and ${whole(c.sight)} ft of stopping sight distance.`,
    fix: fixes.length ? `${fixes[0].charAt(0).toUpperCase()}${fixes[0].slice(1)}${fixes.length > 1 ? `, ${listing(fixes.slice(1))}` : ''}${`, or lower its design speed.`}` : null,
    where: { legs: [], movements: [], points, polygons: [], lines: [] },
  };
}

const kept = new WeakMap();
export function roadChecks(objects, rules) {
  return (objects || []).filter((o) => o.kind === 'alignment' && o.speed).map((o) => {
    let k = kept.get(o);
    if (!k || k.rules !== rules) { k = { rules, check: roadCheck(o, rules) }; kept.set(o, k); }
    return k.check;
  });
}
/** What a road's check comes to, in a few words. */
export const roadWords = (c) => (!c ? 'No design speed' : c.value ? `${whole(c.value)} to fix` : 'All pass');
