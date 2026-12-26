// Every figure of a design in one list: what a change moves (engine/impact.js), what her own limits hold
// (engine/limits.js), what a search makes best (engine/search.js) and what the printed sheet and the connector show. One
// row of MEASURES is one kind of figure; most have one value for each leg, or for each truck.
//
//   designMeasures(result, rules) -> [{ id, of, leg, name, group, label, unit, places, value, better, cost, status, check }]
//     id: 'speed.entry'     of: 'leg', 'truck' or 'all'     leg: the leg's id (name: its name), the truck's name, or null
//     value: a number, or null when the design has none (no right of way line, no crosswalk)
//     better: 'low', 'high', 'inside' (between two advised values) or null when neither way is better by itself
//     cost: the same said so that lower is always better, or null; two designs are compared by it
//     status: what its check says of it ('pass', 'warn', 'fail'), or null       check: the check to show it by
//   measureText(measure, value?) -> '24.6 mph'     measureKey(measure) -> 'speed.entry|N'
//   measureName(measure) -> 'Fastest entry, North leg'
//
// A new figure: one row in MEASURES, with a value for a leg (leg), a truck (truck) or the whole design (all).

import { closedChainArea, chainLength } from './geom.js';
import { speedDifference } from './roundabout/speeds.js';
import { resolveRules } from './rules.js';
import { whole } from './format.js';

export const MEASURE_GROUPS = ['Right of way', 'Speeds', 'Entry and view angles', 'Truck turns', 'Crosswalks', 'Sight distance', 'Grades and earthwork', 'Size and land'];

const inside = (min, max) => (v) => Math.max(min - v, v - max, 0);
const cross = (k) => (L) => (L.crosswalk ? L.crosswalk[k] : null);
const road = (of) => (L, r) => { const g = r.grading && r.grading.legs.find((x) => x.leg === L.id); return g ? of(g, r.grading) : null; };
/** The greater of the through path's entry speed and the right turn's, as the headline and the Entry speed check have it. */
const fastestEntry = ({ V }) => (V.V1 === null ? V.V5 : V.V5 === null ? V.V1 : Math.max(V.V1, V.V5));
const earth = (of) => (r) => (r.grading && r.grading.ground ? of(r.grading) : null);

/** The rows. cost(rr): how far a figure is from good, for one judged against two values (rr: the rules in force). */
export const MEASURES = [
  { id: 'row.gap', group: 'Right of way', label: 'Least room to the right of way line', unit: 'ft', places: 1, better: 'high', check: 'right-of-way', all: (r) => (r.rightOfWay ? r.rightOfWay.gap : null) },
  { id: 'row.outside', group: 'Right of way', label: 'Ground needed beyond it', unit: 'sq ft', places: 0, better: 'low', check: 'right-of-way', all: (r) => (r.rightOfWay ? r.rightOfWay.outside : null) },
  { id: 'row.leg', group: 'Right of way', label: 'Room to the right of way line', unit: 'ft', places: 1, better: 'high', check: 'right-of-way', leg: (L, r) => { const g = r.rightOfWay && r.rightOfWay.legs.find((x) => x && x.leg === L.id); return g ? g.gap : null; } },

  { id: 'speed.entry', group: 'Speeds', label: 'Fastest entry', unit: 'mph', places: 1, better: 'low', check: 'entry-speed', leg: fastestEntry },
  { id: 'speed.drop', group: 'Speeds', label: 'Largest speed difference', unit: 'mph', places: 1, better: 'low', check: 'speed-consistency', leg: (L) => { const d = speedDifference(L); return d ? d.value : null; } },
  { id: 'speed.exit', group: 'Speeds', label: 'Fastest exit', unit: 'mph', places: 1, better: 'low', check: 'exit-speed', leg: (L) => L.exitSpeed },

  { id: 'angle.entry', group: 'Entry and view angles', label: 'Entry angle', unit: 'degrees', places: 1, better: 'inside', check: 'entry-angle', leg: (L) => (L.entryAngle ? L.entryAngle.phi : null), cost: (rr) => inside(rr.get('angle.entry.min'), rr.get('angle.entry.max')) },
  { id: 'angle.view', group: 'Entry and view angles', label: 'View angle to the left', unit: 'degrees', places: 1, better: 'low', check: 'view-angle', leg: (L) => (L.viewAngle ? L.viewAngle.angle : null) },

  { id: 'truck.gap', group: 'Truck turns', label: 'Closest tire to a curb', unit: 'ft', places: 1, better: 'high', check: 'truck-turns', truck: (ts) => least(ts, (t) => t.gap) },
  { id: 'truck.apron', group: 'Truck turns', label: 'Trailer onto the apron', unit: 'ft', places: 1, better: 'low', check: 'truck-turns', truck: (ts) => most(ts, (t) => t.trailer) },
  { id: 'truck.cab', group: 'Truck turns', label: 'Cab onto the apron', unit: 'ft', places: 1, better: 'low', check: 'truck-turns', truck: (ts) => most(ts, (t) => t.cab) },

  { id: 'cross.entry', group: 'Crosswalks', label: 'Crossing length, entry lane', unit: 'ft', places: 1, better: 'low', check: 'crosswalks', leg: cross('entry') },
  { id: 'cross.exit', group: 'Crosswalks', label: 'Crossing length, exit lane', unit: 'ft', places: 1, better: 'low', check: 'crosswalks', leg: cross('exit') },
  { id: 'cross.refuge', group: 'Crosswalks', label: 'Refuge in the splitter island', unit: 'ft', places: 1, better: 'high', check: 'crosswalks', leg: cross('refuge') },
  { id: 'cross.in', group: 'Crosswalks', label: 'Entering cars at the crosswalk', unit: 'mph', places: 1, better: 'low', check: 'crosswalks', leg: cross('speedIn') },
  { id: 'cross.out', group: 'Crosswalks', label: 'Leaving cars at the crosswalk', unit: 'mph', places: 1, better: 'low', check: 'crosswalks', leg: cross('speedOut') },

  { id: 'sight.stop', group: 'Sight distance', label: 'Stopping sight distance, approach', unit: 'ft', places: 0, better: 'low', check: 'sight-stopping', leg: (L) => (L.ssd && L.ssd.approach ? L.ssd.approach.distance : null) },
  { id: 'sight.entering', group: 'Sight distance', label: 'Sight triangle, entering traffic', unit: 'ft', places: 0, better: 'low', check: 'sight-intersection', leg: (L) => (L.isd && L.isd.entering ? L.isd.entering.length : null) },
  { id: 'sight.circulating', group: 'Sight distance', label: 'Sight triangle, circulating traffic', unit: 'ft', places: 0, better: 'low', check: 'sight-intersection', leg: (L) => (L.isd && L.isd.circulating ? L.isd.circulating.length : null) },

  { id: 'grade.entry', group: 'Grades and earthwork', label: 'Grade beside the circle', unit: 'percent', places: 1, better: 'low', check: 'grades', leg: road((g) => Math.abs(g.grades[0])) },
  { id: 'grade.leg', group: 'Grades and earthwork', label: 'Steepest grade', unit: 'percent', places: 1, better: 'low', check: 'grades', leg: road((g) => Math.abs(g.steepest)) },
  { id: 'grade.tie', group: 'Grades and earthwork', label: 'Road rebuilt, from the circle to the tie-in', unit: 'ft', places: 0, better: 'low', check: 'grades', leg: road((g, D) => (D.ground && g.met ? g.length : null)) },
  { id: 'grade.circle', group: 'Grades and earthwork', label: 'Steepest slope across the circle\'s roadway', unit: 'percent', places: 1, better: 'low', check: 'grades', all: (r) => (r.grading ? r.grading.circle.outward : null) },
  { id: 'earth.row', group: 'Grades and earthwork', label: 'Room from the side slopes to the right of way line', unit: 'ft', places: 1, better: 'high', check: 'grades', all: earth((D) => (D.room ? D.room.gap : null)) },
  { id: 'earth.cut', group: 'Grades and earthwork', label: 'Cut', unit: 'cu yd', places: 0, better: 'low', check: 'grades', all: earth((D) => D.cut) },
  { id: 'earth.fill', group: 'Grades and earthwork', label: 'Fill', unit: 'cu yd', places: 0, better: 'low', check: 'grades', all: earth((D) => D.fill) },
  { id: 'earth.net', group: 'Grades and earthwork', label: 'Fill to bring in, less the cut', unit: 'cu yd', places: 0, better: 'inside', check: 'grades', all: earth((D) => D.net), cost: () => Math.abs },
  { id: 'earth.deepest', group: 'Grades and earthwork', label: 'Deepest cut', unit: 'ft', places: 1, better: 'low', check: 'grades', all: earth((D) => (D.deepest ? D.deepest.depth : null)) },
  { id: 'earth.highest', group: 'Grades and earthwork', label: 'Highest fill', unit: 'ft', places: 1, better: 'low', check: 'grades', all: earth((D) => (D.highest ? D.highest.depth : null)) },
  { id: 'earth.area', group: 'Grades and earthwork', label: 'Ground worked over, slopes included', unit: 'sq ft', places: 0, better: 'low', check: 'grades', all: earth((D) => (D.cut === null ? null : D.area)) },

  { id: 'size.icd', group: 'Size and land', label: 'Inscribed circle', unit: 'ft', places: 1, better: null, check: 'land-take', all: (r) => 2 * r.geometry.radii.inscribed },
  { id: 'size.land', group: 'Size and land', label: 'Land take', unit: 'sq ft', places: 0, better: 'low', check: 'land-take', all: (r) => r.geometry.landTake.sqft },
  { id: 'size.roadway', group: 'Size and land', label: 'Roadway', unit: 'sq ft', places: 0, better: 'low', check: 'land-take', all: (r) => areasOf(r).roadway },
  { id: 'size.apron', group: 'Size and land', label: 'Truck apron', unit: 'sq ft', places: 0, better: 'low', check: 'land-take', all: (r) => areasOf(r).apron },
  { id: 'size.splitters', group: 'Size and land', label: 'Splitter islands', unit: 'sq ft', places: 0, better: null, check: 'land-take', all: (r) => areasOf(r).splitters },
  { id: 'size.island', group: 'Size and land', label: 'Central island inside the apron', unit: 'sq ft', places: 0, better: null, check: 'land-take', all: (r) => areasOf(r).island },
  { id: 'size.curb', group: 'Size and land', label: 'Outer curb', unit: 'ft', places: 0, better: 'low', check: 'land-take', all: (r) => chainLength(r.geometry.layers.curb) },
];

const BY_ID = new Map(MEASURES.map((m) => [m.id, m]));
export const measureById = (id) => BY_ID.get(id) || null;
export const measureKey = (m) => `${m.id}|${m.leg ?? ''}`;

const numbers = (ts, of) => ts.map(of).filter((v) => typeof v === 'number' && Number.isFinite(v));
const least = (ts, of) => { const v = numbers(ts, of); return v.length ? Math.min(...v) : null; };
const most = (ts, of) => { const v = numbers(ts, of); return v.length ? Math.max(...v) : null; };

const areas = new WeakMap();
/** The areas inside the outer curbs, sq ft: { roadway, apron, splitters, island }, kept with the shape they are of. */
function areasOf(r) {
  let a = areas.get(r.geometry);
  if (a) return a;
  const { layers, center, landTake } = r.geometry;
  const near = (p) => ({ x: p.x - center.x, y: p.y - center.y });
  const area = (chain) => {
    let sum = 0, run = [];
    // A layer can hold several outlines one after another (the splitter islands): each closes on itself.
    for (const p of chain) {
      run.push({ ...p, a: near(p.a), b: near(p.b), ...(p.c ? { c: near(p.c) } : {}) });
      const s = run[0].a, e = run[run.length - 1].b;
      if (Math.hypot(s.x - e.x, s.y - e.y) < 1e-6) { sum += Math.abs(closedChainArea(run)); run = []; }
    }
    return sum;
  };
  const whole1 = area(layers.island), inner = area(layers.apron), splitters = area(layers.splitter);
  a = { roadway: landTake.sqft - whole1 - splitters, apron: inner > 0 ? whole1 - inner : 0, splitters, island: inner > 0 ? inner : whole1 };
  areas.set(r.geometry, a);
  return a;
}

const RANK = { pass: 0, info: 1, warn: 2, fail: 3 };
/** What the check says of one leg's or one truck's figure: the worst of its lines about it, else null. */
function statusOf(check, { of, leg: key }) {
  if (!check || check.status === 'info') return null;
  if (of === 'all') return check.status;
  const mine = check.items.filter((it) => (of === 'leg' ? it.leg === key || (it.legs || []).includes(key) : (it.turns || []).some((t) => t.startsWith(`${key}:`))) && RANK[it.status] !== undefined && it.status !== 'info');
  return mine.length ? mine.reduce((a, b) => (RANK[b.status] > RANK[a.status] ? b : a)).status : null;
}

/**
 * The figures alone, from what evaluate() worked out ({ legs, geometry, rightOfWay, trucks, grading }), before any check has
 * judged them: the check of her own limits and a search read them this way. rr: the rules in force (resolveRules).
 */
export function measuresOfShape(result, rr) {
  const list = [];
  const add = (m, leg, name, value) => {
    const v = typeof value === 'number' && Number.isFinite(value) ? value : null;
    const by = m.cost ? m.cost(rr) : m.better === 'low' ? (x) => x : m.better === 'high' ? (x) => -x : null;
    list.push({ id: m.id, of: ofWhat(m), leg, name, group: m.group, label: m.label, unit: m.unit, places: m.places, value: v, better: m.better, cost: v === null || !by ? null : by(v), status: null, check: m.check });
  };
  for (const m of MEASURES) {
    if (m.all) add(m, null, null, m.all(result));
    else if (m.leg) for (const L of result.legs) add(m, L.id, L.name, m.leg(L, result));
    else if (result.trucks) for (const v of result.trucks.vehicles) add(m, v, v, m.truck(result.trucks.turns.filter((t) => t.vehicle === v)));
  }
  return list;
}
/** Whether a kind of figure has one value for each leg, for each truck, or one for the whole design. */
export const ofWhat = (m) => (m.all ? 'all' : m.leg ? 'leg' : 'truck');

const lists = new WeakMap();
/** Every figure of one evaluate() result, in the order of MEASURES; [] for a shape that cannot be built. rules: the project's. */
export function designMeasures(result, rules) {
  if (!result || !result.ok) return [];
  let list = lists.get(result);
  if (list) return list;
  const checks = new Map(result.checks.map((c) => [c.id, c]));
  list = measuresOfShape(result, resolveRules(rules));
  for (const m of list) if (m.value !== null) m.status = statusOf(checks.get(m.check), m);
  lists.set(result, list);
  return list;
}

/** A figure's name with its leg or truck: "Fastest entry, North leg", "WB-50, closest tire to a curb". */
export function measureName(m) {
  return m.of === 'leg' ? `${m.label}, ${m.name}` : m.of === 'truck' ? `${m.name}, ${m.label.charAt(0).toLowerCase()}${m.label.slice(1)}` : m.label;
}

/** "24.6 to 23.8 mph", "16.6\u00b0 to 20.1\u00b0", "none to 4.0 ft": a figure that went from one value to another. */
export function measureFromTo(m, a, b) {
  const x = measureText(m, a), y = measureText(m, b), unit = ` ${m.unit}`;
  return `${m.unit !== 'degrees' && x.endsWith(unit) && y.endsWith(unit) ? x.slice(0, -unit.length) : x} to ${y}`;
}

/** A figure as she reads it: "24.6 mph", "20.5\u00b0", "1.3 ft", "39,857 sq ft"; "none" when there is none. */
export function measureText(m, value = m.value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'none';
  const n = m.places ? value.toFixed(m.places) : whole(value);
  const s = Number(n.replace(/,/g, '')) === 0 ? n.replace('-', '') : n;
  return m.unit === 'degrees' ? `${s}\u00b0` : m.unit === 'percent' ? `${s}%` : `${s} ${m.unit}`;
}
