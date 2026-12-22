// Design limits and constants. Every number the engine uses to judge or build a design lives here,
// and nowhere else. A project can override any value by id (project.rules = { [id]: value }).
//
// Row shape: { id, value, unit, label, source, min, max }
//   source: where the value is printed, with its page (all were read in the two reports themselves on 22 December 2026;
//   a new row is read there too, never carried over from another source). METHOD marks a setting of the way First Pass
//   works things out, which is no design standard. min and max bound what a project override may set. unit 'switch': 1 is
//   on and 0 is off.

import { limitRule, limitWords, parseLimit } from './limits.js';

const AASHTO = 'AASHTO A Policy on Geometric Design of Highways and Streets, stopping sight distance (Equation 3-2)';
const GUIDE = 'NCHRP Research Report 1043';
const REPORT = 'NCHRP Report 672';
const HDM = 'Caltrans Highway Design Manual';
const GREEN = 'AASHTO, for 30 mph, as printed in the Texas DOT Roadway Design Manual, Table 4-12';
export const METHOD = 'First Pass method setting, not a design standard';

export const RULES = [
  // Fastest path clearances
  { id: 'fp.offset.curb', value: 5, unit: 'ft', min: 0, max: 15, source: `${GUIDE}, section 9.4.1 (page 9-7)`,
    label: 'Clearance from the center of the car to a curb face on the fastest path' },
  { id: 'fp.offset.centerline', value: 5, unit: 'ft', min: 0, max: 15, source: `${GUIDE}, section 9.4.1 (page 9-7)`,
    label: 'Clearance from the center of the car to a painted center line on the fastest path' },
  { id: 'fp.offset.paint', value: 3, unit: 'ft', min: 0, max: 15, source: `${GUIDE}, section 9.4.1 (page 9-7)`,
    label: 'Clearance from the center of the car to a painted edge line on the fastest path' },
  { id: 'fp.window', value: 65, unit: 'ft', min: 20, max: 200, source: `${GUIDE}, section A.1.2 (page A-6): 65 to 80 ft`,
    label: 'Length of path over which each fastest path radius is measured' },
  { id: 'fp.window.min', value: 20, unit: 'ft', min: 4, max: 100, source: METHOD,
    label: 'Shortest length of path a radius is ever fitted over' },
  { id: 'fp.station', value: 4, unit: 'ft', min: 1, max: 10, source: METHOD,
    label: 'Closest spacing of the points along each fastest path through the roundabout' },
  { id: 'fp.station.sag', value: 0.038, unit: 'ft', min: 0.005, max: 0.5, source: METHOD,
    label: 'Largest sag of a fastest path between two of its points on a curve just clear of the central island, which spaces the points out on larger circles' },
  { id: 'fp.station.fine', value: 60, unit: 'ft', min: 0, max: 1000, source: METHOD,
    label: 'Distance past each splitter island nose that keeps the close point spacing' },
  { id: 'fp.station.far', value: 20, unit: 'ft', min: 1, max: 50, source: METHOD,
    label: 'Widest spacing of the points on the straight approach and departure, at the far ends' },
  { id: 'fp.passes', value: 3, unit: 'passes', min: 1, max: 6, source: METHOD,
    label: 'Number of times each fastest path is solved, each time about the previous answer' },
  { id: 'geom.leadLength', value: 250, unit: 'ft', min: 100, max: 1000, source: METHOD,
    label: 'Length of approach and departure road drawn and modeled beyond each splitter island nose' },
  { id: 'geom.noseMargin', value: 10, unit: 'ft', min: 1, max: 100, source: METHOD,
    label: 'Least distance a splitter island runs on past where the farther of its entry and exit curb curves begins' },
  { id: 'geom.noseTaper', value: 6, unit: 'ft per ft', min: 0, max: 20, source: METHOD,
    label: 'Least length of splitter island taper, beyond where the farther of its curb curves begins, for each foot an outer curb or the island\'s edge shifts sideways along it' },

  // Fastest path speeds
  { id: 'speed.eq.pos.k', value: 3.4415, unit: 'mph', min: 0.1, max: 20, source: `${GUIDE}, Equation 9.3 (page 9-11), for radii up to 400 ft`,
    label: 'Speed equation factor for a curve with a 2 percent cross slope toward the inside' },
  { id: 'speed.eq.pos.p', value: 0.3861, unit: 'power', min: 0.1, max: 1, source: `${GUIDE}, Equation 9.3 (page 9-11), for radii up to 400 ft`,
    label: 'Speed equation power for a curve with a 2 percent cross slope toward the inside' },
  { id: 'speed.eq.neg.k', value: 3.4614, unit: 'mph', min: 0.1, max: 20, source: `${GUIDE}, Equation 9.4 (page 9-11), for radii up to 400 ft`,
    label: 'Speed equation factor for a curve with a 2 percent cross slope toward the outside' },
  { id: 'speed.eq.neg.p', value: 0.3673, unit: 'power', min: 0.1, max: 1, source: `${GUIDE}, Equation 9.4 (page 9-11), for radii up to 400 ft`,
    label: 'Speed equation power for a curve with a 2 percent cross slope toward the outside' },
  { id: 'speed.decel', value: 4.2, unit: 'ft/s2', min: 0.5, max: 20, source: `${REPORT}, Equation 6-3 (page 6-58)`,
    label: 'Deceleration on the way to each curve, for the speeds drawn along a path. It never lowers the entry speed that is checked' },
  { id: 'speed.accel', value: 6.9, unit: 'ft/s2', min: 0.5, max: 20, source: `${GUIDE}, Equation 9.7 (page 9-12)`,
    label: 'Acceleration assumed between the circulating curve and the exit curve' },
  { id: 'speed.fpsPerMph', value: 1.47, unit: 'ft/s per mph', min: 1.4, max: 1.5, source: `${REPORT}, Equations 6-3 and 6-4 (page 6-58)`,
    label: 'Feet per second in one mile per hour, as written in the speed equations' },
  { id: 'speed.entry.max', value: 25, unit: 'mph', min: 10, max: 50, source: `${REPORT}, Exhibit 6-47 (page 6-54)`,
    label: 'Highest entry speed recommended for a single-lane roundabout' },
  { id: 'speed.consistency.warn', value: 10, unit: 'mph', min: 0, max: 40, source: `${REPORT}, section 6.7.1.3 (page 6-59): 10 to 15 mph`,
    label: 'Speed difference between linked curves above which the design gets a warning' },
  { id: 'speed.consistency.fail', value: 15, unit: 'mph', min: 0, max: 40, source: `${REPORT}, section 6.7.1.3 (page 6-59): 10 to 15 mph`,
    label: 'Speed difference between linked curves above which the design fails' },

  // Stopping sight distance
  { id: 'sight.ssd.reactionTime', value: 2.5, unit: 's', min: 0.5, max: 5, source: AASHTO,
    label: 'Brake reaction time used for stopping sight distance' },
  { id: 'sight.ssd.decel', value: 11.2, unit: 'ft/s2', min: 3, max: 30, source: AASHTO,
    label: 'Deceleration used for stopping sight distance' },
  { id: 'sight.ssd.reactionFactor', value: 1.468, unit: 'ft/s per mph', min: 1.4, max: 1.5, source: AASHTO,
    label: 'Feet per second in one mile per hour, used for the reaction distance' },
  // The design text gave 1.087 here, as Report 672 does. AASHTO Equation 3-2 uses 1.075 (half the square of 1.4667), and
  // only 1.075 gives the design values Report 1043 prints from it (Exhibit 9.11): 360 ft at 45 mph and 425 ft at 50 mph.
  { id: 'sight.ssd.brakeFactor', value: 1.075, unit: 'ft per (mph squared per ft/s2)', min: 1, max: 1.2, source: AASHTO,
    label: 'Factor turning speed squared over deceleration into braking distance' },
  { id: 'sight.ssd.roundTo', value: 5, unit: 'ft', min: 0, max: 50, source: AASHTO,
    label: 'Stopping sight distances are rounded up to a multiple of this length' },

  // Intersection sight distance
  { id: 'sight.isd.criticalHeadway', value: 5.0, unit: 's', min: 2, max: 10, source: `${GUIDE}, Equations 9.11 and 9.12 (page 9-17)`,
    label: 'Critical headway used for intersection sight distance at an entry' },
  { id: 'sight.isd.factor', value: 1.468, unit: 'ft/s per mph', min: 1.4, max: 1.5, source: `${REPORT}, Equations 6-6 and 6-7 (page 6-64), as in Exhibit 9.18 of ${GUIDE}`,
    label: 'Feet per second in one mile per hour, used for intersection sight distance' },
  { id: 'sight.isd.eyeBack', value: 50, unit: 'ft', min: 0, max: 200, source: `${GUIDE}, section 9.5.2 (page 9-17)`,
    label: 'Distance of the entering driver\'s eye back from the entrance line' },

  // Angles at the entry
  { id: 'angle.entry.min', value: 20, unit: 'degrees', min: 0, max: 60, source: `${REPORT}, section 6.4.5 (page 6-27)`,
    label: 'Smallest entry angle (phi) advised' },
  { id: 'angle.entry.max', value: 40, unit: 'degrees', min: 10, max: 90, source: `${REPORT}, section 6.4.5 (page 6-27)`,
    label: 'Largest entry angle (phi) advised' },
  { id: 'angle.entry.near', value: 100, unit: 'ft', min: 0, max: 400, source: 'Michigan DOT, Roundabout Design Aid, after the Wisconsin DOT Facilities Development Manual, section 11-26',
    label: 'Distance from a splitter island to the next exit below which the entry angle is measured against that exit' },
  { id: 'angle.view.max', value: 105, unit: 'degrees', min: 60, max: 150, source: `${GUIDE}, section 9.5.4 (page 9-19)`,
    label: 'Farthest to the left a driver at the yield line should have to look' },

  // Crosswalks and splitter islands
  { id: 'cross.setback.min', value: 20, unit: 'ft', min: 0, max: 100, source: `${GUIDE}, section 10.4.7 (page 10-27)`,
    label: 'Smallest setback of a crosswalk from the circle' },
  { id: 'cross.refuge.min', value: 6, unit: 'ft', min: 0, max: 20, source: `${GUIDE}, section 10.4.7 (page 10-28)`,
    label: 'Smallest width of splitter island where people wait in it' },
  { id: 'cross.width.shared', value: 10, unit: 'ft', min: 4, max: 30, source: `${GUIDE}, section 10.4.7 (page 10-29)`,
    label: 'Crosswalk width that people walking and cycling can share' },
  { id: 'splitter.length.min', value: 50, unit: 'ft', min: 0, max: 300, source: `${GUIDE}, section 10.6.2 (page 10-49)`,
    label: 'Smallest length of splitter island advised' },
  { id: 'splitter.length.fast', value: 150, unit: 'ft', min: 0, max: 400, source: `${REPORT}, section 6.4.1 (page 6-22)`,
    label: 'Length of splitter island that helps on a fast road' },
  { id: 'splitter.fast.speed', value: 45, unit: 'mph', min: 15, max: 70, source: `${GUIDE}, section 10.6.2 (page 10-49)`,
    label: 'Approach speed from which a road counts as fast for its splitter island' },

  // Right of way
  { id: 'row.clear', value: 0, unit: 'ft', min: 0, max: 100, source: 'Set it to what the job needs',
    label: 'Smallest room allowed between an outer curb and a right of way line' },
  { id: 'row.want', value: 7, unit: 'ft', min: 0, max: 100, source: `A 5 ft sidewalk and the 2 ft buffer of ${GUIDE} (page 10-19)`,
    label: 'Room wanted between an outer curb and a right of way line' },

  // Road center lines (road-criteria.js has the tables by design speed)
  { id: 'align.e', value: 6, unit: 'percent', min: 4, max: 12, source: `${HDM}, Index 202.2 (page 200-10): 4 to 12 percent by the kind of road`,
    label: 'Superelevation the least curve radius of a road is worked out with' },
  { id: 'align.grade.max', value: 6, unit: 'percent', min: 0, max: 20, source: `${HDM}, Table 204.3 (page 200-27), for urban highways in level terrain; 4 in rural`,
    label: 'Steepest grade of a road' },
  { id: 'align.grade.min', value: 0.3, unit: 'percent', min: 0, max: 5, source: `${HDM}, Index 204.3 (page 200-27)`,
    label: 'Flattest grade of a road that still drains' },

  // Grading: the roundabout as a surface in the ground (roundabout/grading.js)
  { id: 'grade.circ', value: 2, unit: 'percent', min: 0, max: 4, source: `${REPORT}, section 6.8.7.2 (page 6-83); ${GUIDE}, section 11.4.1 (page 11-10): 1.5 to 3 percent`,
    label: 'Slope of the circulatory roadway, down from the truck apron to the outer curb' },
  { id: 'grade.apron', value: 2, unit: 'percent', min: 0, max: 4, source: `${REPORT}, section 6.8.7.4 (page 6-85); ${GUIDE}, section 11.6 (page 11-14): 2 percent at most`,
    label: 'Slope of the truck apron, down toward the circulatory roadway' },
  { id: 'grade.lane', value: 2, unit: 'percent', min: 0, max: 6, source: `${GUIDE}, section 11.4.1 (page 11-10)`,
    label: 'Cross slope of the legs, down from the center line to each side' },
  { id: 'grade.circle.max', value: 4, unit: 'percent', min: 0, max: 12, source: `${GUIDE}, section 11.3 (page 11-8); ${REPORT}, section 6.8.7.5 (page 6-86)`,
    label: 'Steepest slope outward across the circulatory roadway, its own slope and the tilt of the circle together' },
  { id: 'grade.entry.want', value: 2, unit: 'percent', min: 0, max: 12, source: `${REPORT}, section 6.8.7.5 (page 6-87)`,
    label: 'Grade of a leg beside the circle above which it gets a warning' },
  { id: 'grade.entry.max', value: 3, unit: 'percent', min: 0, max: 12, source: `${REPORT}, section 6.8.7.5 (page 6-87)`,
    label: 'Steepest grade of a leg beside the circle' },
  { id: 'grade.leg.max', value: 6, unit: 'percent', min: 0, max: 15, source: `${HDM}, Table 204.3 (page 200-27), for urban highways in level terrain`,
    label: 'Steepest grade along a leg' },
  { id: 'grade.k.crest', value: 19, unit: 'ft per percent', min: 1, max: 400, source: GREEN,
    label: 'Length of a crest vertical curve for each percent the grade changes (K)' },
  { id: 'grade.k.sag', value: 37, unit: 'ft per percent', min: 1, max: 400, source: GREEN,
    label: 'Length of a sag vertical curve for each percent the grade changes (K)' },
  { id: 'grade.curve.min', value: 90, unit: 'ft', min: 0, max: 800, source: GREEN,
    label: 'Shortest vertical curve' },
  { id: 'grade.curve.none', value: 0.5, unit: 'percent', min: 0, max: 5, source: `${HDM}, Index 204.4 (page 200-27)`,
    label: 'Change of grade that needs no vertical curve' },
  { id: 'grade.slope', value: 4, unit: 'ft per ft', min: 1, max: 20, source: `${HDM}, Index 304.1 (page 300-17)`,
    label: 'Side slopes of cuts and fills: feet across for each foot up or down' },
  { id: 'grade.catch.clear', value: 10, unit: 'ft', min: 0, max: 50, source: `${HDM}, Index 304.2 (page 300-19)`,
    label: 'Least room between the end of a side slope and a right of way line' },
  { id: 'grade.catch.want', value: 15, unit: 'ft', min: 0, max: 80, source: `${HDM}, Index 304.2 (page 300-19)`,
    label: 'Room wanted between the end of a side slope and a right of way line' },
  { id: 'grade.mound', value: 10, unit: 'ft per ft', min: 6, max: 100, source: `${REPORT}, section 9.3 (page 9-8): 3.5 to 6 ft high and no steeper than 6 to 1`,
    label: 'Slope of the mound on the central island: feet across for each foot up' },
  { id: 'grade.apron.lip', value: 0.25, unit: 'ft', min: 0, max: 0.5, source: `${REPORT}, section 6.8.7.4 (page 6-85): 2 to 3 inches`,
    label: 'Height of the curb around the truck apron' },
  { id: 'grade.curb', value: 0.5, unit: 'ft', min: 0, max: 1, source: METHOD,
    label: 'Height of the other curbs' },
  { id: 'grade.landing', value: 50, unit: 'ft', min: 0, max: 200, source: `${REPORT}, section 6.8.7.5 (page 6-87): about two car lengths`,
    label: 'Length of each leg beside the circle that keeps the grade at the circle' },
  { id: 'grade.blend', value: 75, unit: 'ft', min: 10, max: 200, source: `${GUIDE}, section 11.6 (page 11-15): the cross slope should change by 0.02 to 0.04 percent for each foot`,
    label: 'Length over which each leg turns from the slope of the circle to its own cross slope' },
  { id: 'grade.berm', value: 10, unit: 'ft', min: 0, max: 40, source: METHOD,
    label: 'Width graded behind the curb, for a sidewalk and its buffer' },
  { id: 'grade.berm.slope', value: 2, unit: 'percent', min: 0, max: 10, source: METHOD,
    label: 'Slope of the ground behind the curb, down toward the road' },
  { id: 'grade.reach', value: 200, unit: 'ft', min: 20, max: 500, source: METHOD,
    label: 'Farthest a side slope is followed to where it meets the ground' },

  // Truck turns. Which vehicles are checked: 1 for each one that is, 0 for each one that is not.
  { id: 'truck.WB-40', value: 1, unit: 'switch', min: 0, max: 1, source: 'Your usual design vehicle',
    label: 'Check the turns of a WB-40, the intermediate semitrailer' },
  { id: 'truck.WB-50', value: 1, unit: 'switch', min: 0, max: 1, source: `Your usual design vehicle. AASHTO left it out of the Green Book after 2004, and ${GUIDE} (section 4.4.2) says not to base new designs on it; WB-62 and WB-67 are its large trucks`,
    label: 'Check the turns of a WB-50, the older large semitrailer' },
  { id: 'truck.WB-62', value: 0, unit: 'switch', min: 0, max: 1, source: `${GUIDE}, section 4.4.2`,
    label: 'Check the turns of a WB-62, the interstate semitrailer with a 48 ft trailer' },
  { id: 'truck.WB-67', value: 0, unit: 'switch', min: 0, max: 1, source: `${GUIDE}, section 4.4.2`,
    label: 'Check the turns of a WB-67, the interstate semitrailer with a 53 ft trailer' },
  { id: 'truck.SU-30', value: 0, unit: 'switch', min: 0, max: 1, source: `${GUIDE}, section 4.4.2`,
    label: 'Check the turns of an SU-30, the single-unit truck' },
  { id: 'truck.SU-40', value: 0, unit: 'switch', min: 0, max: 1, source: 'AASHTO design vehicle',
    label: 'Check the turns of an SU-40, the three-axle single-unit truck' },
  { id: 'truck.BUS-40', value: 0, unit: 'switch', min: 0, max: 1, source: `${GUIDE}, section A.4: a bus should not need the truck apron`,
    label: 'Check the turns of a BUS-40, the city bus' },
  { id: 'truck.clear.min', value: 1, unit: 'ft', min: 0, max: 5, source: `${GUIDE}, sections 10.6.6 (page 10-55) and A.4, after AASHTO`,
    label: 'Smallest clearance between a truck\'s tires and a curb' },
  { id: 'truck.clear.want', value: 2, unit: 'ft', min: 0, max: 6, source: `${GUIDE}, sections 10.6.6 (page 10-55) and A.4, after AASHTO`,
    label: 'Clearance a truck\'s driver aims to keep from a curb' },
  { id: 'truck.step', value: 5, unit: 'ft', min: 2, max: 8, source: METHOD,
    label: 'Length of each step a truck is moved along by' },
  { id: 'truck.smooth', value: 3000, unit: 'weight', min: 100, max: 20000, source: METHOD,
    label: 'How much a truck\'s driver avoids turning the wheels quickly. The standard value keeps to about 1 degree for each foot driven' },

  // Units
  { id: 'units.sqftPerAcre', value: 43560, unit: 'sq ft', min: 43560, max: 43560, source: 'Definition of the acre',
    label: 'Square feet in one acre' },
];

const BY_ID = new Map(RULES.map((r) => [r.id, r]));

/** The row of a rule, or one made for a limit of her own (engine/limits.js), whose id names a figure. */
export function ruleById(id) {
  return BY_ID.get(id) || limitRule(id);
}

/**
 * Apply a project's overrides to the rules table.
 * Returns { values, get(id), problems, overridden, own }. Unknown ids are ignored (a rule may have been retired); own has
 * the limits of her own, by id (engine/limits.js).
 * A value that is not a finite number, or lies outside the rule's min and max, is reported in problems and
 * the standard value is kept; evaluate() then answers ok: false, so a bad setting is never silently used.
 */
export function resolveRules(overrides) {
  const values = Object.create(null);
  for (const r of RULES) values[r.id] = r.value;
  const problems = [];
  const overridden = [], own = {};
  if (overrides && typeof overrides === 'object') {
    for (const id of Object.keys(overrides)) {
      const r = ruleById(id);
      if (!r) continue;
      const v = overrides[id];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        problems.push(`The project setting for the ${lowerFirst(r.label)} is not a number.`);
        continue;
      }
      if (v < r.min || v > r.max) {
        problems.push(`The project setting for the ${lowerFirst(r.label)} is ${withUnit(v, r.unit)}, which is outside the allowed range of ${r.min} to ${withUnit(r.max, r.unit)}.`);
        continue;
      }
      if (r.own) { own[id] = v; continue; }
      values[id] = v;
      if (v !== r.value) overridden.push(id);
    }
  }
  return {
    values,
    problems,
    overridden,
    own,
    get(id) {
      const v = values[id];
      if (v === undefined) throw new Error(`Unknown rule ${id}`);
      return v;
    },
  };
}

// Units as they read in a sentence.
const UNIT_WORDS = {
  'ft': 'ft', 'mph': 'mph', 's': 'seconds', 'ft/s2': 'feet per second squared', 'ft/s per mph': 'feet per second for each mph',
  'passes': 'passes', 'sq ft': 'square feet', 'power': '', 'ft per (mph squared per ft/s2)': '',
};

/** A value with its unit, for a sentence: 99 ft/s2 gives "99 feet per second squared". */
export function withUnit(v, unit) {
  const w = UNIT_WORDS[unit] ?? unit;
  return w ? `${v} ${w}` : String(v);
}

/** What a limit's value reads as: "25 mph", or "on" and "off" for a switch. */
export function ruleValue(rule, v) {
  return rule.unit === 'switch' ? (v >= 0.5 ? 'on' : 'off') : withUnit(v, rule.unit);
}

/** What setting a limit did, for the command line and the history. value null puts the standard value back. */
export function ruleWords(id, value) {
  const r = ruleById(id);
  if (!r) return value === null ? `${id} put back to the standard value` : `${id} set to ${value} for this project`;
  if (r.own) { const p = parseLimit(id); return value === null || value === undefined ? `Your limit was removed: ${lowerFirst(r.label).replace(/ at (most|least)$/, '')}` : `Your limit: ${limitWords({ dir: p.dir, measure: p.measure, leg: p.leg, value })}`; }
  if (r.unit === 'switch' && id.startsWith('truck.')) return `${id.slice(6)} turns ${(value ?? r.value) >= 0.5 ? 'are now checked' : 'are no longer checked'}`;
  return value === null || value === undefined ? `${r.label} put back to the standard ${ruleValue(r, r.value)}` : `${r.label} set to ${ruleValue(r, value)} for this project`;
}

function lowerFirst(s) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}
