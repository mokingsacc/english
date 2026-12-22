// The single table of every roundabout parameter. The Properties palette, the command line, validation
// and the connector's tool schema all read this table.
//
// Row shape: { path, label, unit, min, max, step, default, group, help, auto?, bearing? }
//   auto  the words for no number of her own (null, the default): the value then comes from the ground
//         (roundabout/grading.js), and is 0 where there is no ground.
//   bearing  true for degrees clockwise from north, shown and typed the way a survey writes them (N 89°24'00" E)
// The defaults together make the roundabout a new design starts from: one that passes every check as it stands, with
// WB-40 and WB-50 as its trucks (tests/engine/evaluate.test.mjs holds it to that).
// Paths: 'icd' for the whole roundabout, 'legs.*.entryRadius' for a value every leg has. A concrete leg
// path names the leg by its position or its id: 'legs.0.entryRadius' or 'legs.N.entryRadius'.

export const LEG_COUNT = { min: 3, max: 6 };

const GROUND = 'By ground';

export const PARAMS = [
  { path: 'center.x', label: 'Center easting', unit: 'ft', min: -100000000, max: 100000000, step: 1, default: 6000000,
    group: 'Location', help: 'The easting of the center of the roundabout, in state plane feet.' },
  { path: 'center.y', label: 'Center northing', unit: 'ft', min: -100000000, max: 100000000, step: 1, default: 2000000,
    group: 'Location', help: 'The northing of the center of the roundabout, in state plane feet.' },

  { path: 'icd', label: 'Inscribed circle diameter', unit: 'ft', min: 70, max: 300, step: 1, default: 130,
    group: 'Circle', help: 'The diameter of the outer curb of the circulatory roadway, measured across the circle.' },
  { path: 'circWidth', label: 'Circulatory roadway width', unit: 'ft', min: 12, max: 40, step: 0.5, default: 18,
    group: 'Circle', help: 'The width of the roadway that runs around the central island, from the outer curb to the edge of the truck apron.' },
  { path: 'apronWidth', label: 'Truck apron width', unit: 'ft', min: 0, max: 30, step: 0.5, default: 10,
    group: 'Circle', help: 'The width of the mountable truck apron around the central island. Cars stay off it; long trucks may run over it.' },

  { path: 'elevation', label: 'Circle elevation', unit: 'ft', min: -300, max: 15000, step: 0.1, default: null, auto: GROUND,
    group: 'Elevation', help: 'The elevation of the outer edge of the circulatory roadway, half way between its high side and its low side. By ground sets it so that the edge lies as close to the ground as it can all the way round.' },
  { path: 'tilt', label: 'Circle tilt', unit: 'percent', min: 0, max: 10, step: 0.1, default: null, auto: GROUND,
    group: 'Elevation', help: 'How much the whole circle leans, like a plate, down toward the tilt direction. By ground leans it the way the ground does, as far as the slope across the roadway allows.' },
  { path: 'tiltBearing', label: 'Tilt direction', unit: 'degrees', bearing: true, min: 0, max: 360, step: 1, default: null, auto: GROUND,
    group: 'Elevation', help: 'The compass direction the circle leans down toward, measured clockwise from north.' },

  { path: 'legs.*.bearing', label: 'Bearing', unit: 'degrees', bearing: true, min: 0, max: 360, step: 0.5, default: 0,
    group: 'Leg position', help: 'The compass direction of the leg, measured clockwise from north, looking from the center outward along the leg.' },
  { path: 'legs.*.offsetLeft', label: 'Approach offset to the left', unit: 'ft', min: -30, max: 30, step: 0.5, default: 0,
    group: 'Leg position', help: 'How far the center line of the leg is shifted to the left of the center of the circle, as seen by a driver entering. A shift to the left slows entering traffic; a shift to the right speeds it up.' },
  { path: 'legs.*.approachSpeed', label: 'Approach speed', unit: 'mph', min: 15, max: 70, step: 1, default: 45,
    group: 'Leg approach', help: 'The speed of traffic on the road before the roundabout. It sets stopping sight distance and is the highest speed any path can reach.' },
  { path: 'legs.*.approachWidth', label: 'Approach lane width', unit: 'ft', min: 10, max: 20, step: 0.5, default: 12,
    group: 'Leg approach', help: 'The width of the entering lane on the road before the splitter island. Beside the island it widens to the entry width.' },
  { path: 'legs.*.entryWidth', label: 'Entry width', unit: 'ft', min: 12, max: 26, step: 0.5, default: 18,
    group: 'Leg entry', help: 'The width of the entering roadway at the circle, measured the way NCHRP Report 672 measures it: from the point where the splitter island meets the inscribed circle, square to the outer curb. The lane has this width beside the body of the splitter island and keeps it along the entry curb curve. A wider entry puts the outer curb further out and allows faster entries.' },
  { path: 'legs.*.entryRadius', label: 'Entry curb radius', unit: 'ft', min: 30, max: 250, step: 1, default: 55,
    group: 'Leg entry', help: 'The radius of the curb that turns entering traffic onto the circle. A larger radius allows faster entries. Where this curve would run into the next exit curve before reaching the circle, both are built smaller and the tool says so.' },
  { path: 'legs.*.exitWidth', label: 'Exit width', unit: 'ft', min: 12, max: 26, step: 0.5, default: 21,
    group: 'Leg exit', help: 'The width of the exiting roadway at the circle, measured from the point where the splitter island meets the inscribed circle, square to the outer curb, the same way as the entry width. The lane keeps this width along the exit curb curve and beside the body of the splitter island. A wider exit puts the outer curb further out and allows faster exits.' },
  { path: 'legs.*.exitRadius', label: 'Exit curb radius', unit: 'ft', min: 40, max: 500, step: 1, default: 65,
    group: 'Leg exit', help: 'The radius of the curb that turns exiting traffic off the circle. Exits are usually given a larger radius than entries. Where this curve would run into the entry curve before it on the circle, both are built smaller and the tool says so.' },
  { path: 'legs.*.departWidth', label: 'Departure lane width', unit: 'ft', min: 10, max: 20, step: 0.5, default: 12,
    group: 'Leg exit', help: 'The width of the exiting lane on the road beyond the splitter island. Beside the island it narrows to it from the exit width.' },
  { path: 'legs.*.splitterLength', label: 'Splitter island length', unit: 'ft', min: 20, max: 300, step: 1, default: 150,
    group: 'Leg splitter island', help: 'The length of the splitter island, measured along the leg from the circle out to its nose. Where its curves begin too far out, or its lanes need more room to widen beside it, the island is built longer and the tool says so.' },
  { path: 'legs.*.splitterWidth', label: 'Splitter island width', unit: 'ft', min: 4, max: 40, step: 0.5, default: 16,
    group: 'Leg splitter island', help: 'The width of the body of the splitter island, where the entry and exit curves begin. Beside the curves its edges follow the lanes, so it is wider at the circle. Beyond the curves it tapers to a point at its nose.' },
  { path: 'legs.*.crosswalkSetback', label: 'Crosswalk setback', unit: 'ft', min: 0, max: 100, step: 1, default: 20,
    group: 'Leg crosswalk', help: 'How far back the crosswalk is, measured along the leg from where the splitter island meets the circle to the near edge of the crosswalk. NCHRP Research Report 1043 advises 20 ft, one car length, or more. 0 means no crosswalk on this leg.' },
  { path: 'legs.*.crosswalkWidth', label: 'Crosswalk width', unit: 'ft', min: 6, max: 30, step: 0.5, default: 10,
    group: 'Leg crosswalk', help: 'The width of the crosswalk, measured along the leg. 10 ft lets people walking and cycling share it.' },
  { path: 'legs.*.grade', label: 'Grade at the circle', unit: 'percent', min: -12, max: 12, step: 0.1, default: null, auto: GROUND,
    group: 'Leg profile', help: 'The grade of the leg over its first 50 ft from the circle, going away from it: positive goes up. By ground takes the grade that keeps the leg closest to the ground, up to 2 percent, or 3 where the ground is steep. Beyond it the leg runs on vertical curves to meet the ground at the tie-in.' },
  { path: 'legs.*.tieIn', label: 'Tie-in distance', unit: 'ft', min: 0, max: 1000, step: 5, default: null, auto: GROUND,
    group: 'Leg profile', help: 'How far beyond the nose of the splitter island the leg meets the existing road or ground again. The new surface ends there. By ground takes the shortest, from 50 ft, that keeps the grade and the vertical curves of the leg within the limits.' },
];

const BY_PATH = new Map(PARAMS.map((p) => [p.path, p]));

export const LEG_PARAMS = PARAMS.filter((p) => p.path.startsWith('legs.*.'));
export const ROUND_PARAMS = PARAMS.filter((p) => !p.path.startsWith('legs.*.'));

/** The leg field name of a leg parameter row: 'legs.*.entryRadius' gives 'entryRadius'. */
export function legField(param) {
  return param.path.slice('legs.*.'.length);
}

/** A row's value as she reads it: "55 ft", "22.5 degrees" ("22.5\u00b0" with symbols), "2%", or "by ground" for none of her own. */
export function paramText(p, v, { symbols = false } = {}) {
  if (v === null || v === undefined) return p.auto ? p.auto.toLowerCase() : 'none';
  const n = String(Number.isInteger(v) ? v : Math.round(v * 100) / 100);
  return p.unit === 'percent' ? `${n}%` : symbols && p.unit === 'degrees' ? `${n}\u00b0` : `${n} ${p.unit}`;
}

/**
 * The table row for a path. Accepts 'icd', 'legs.*.entryRadius', 'legs.2.entryRadius' or 'legs.N.entryRadius'.
 * Returns null for a path that is not in the table.
 */
export function paramFor(path) {
  if (typeof path !== 'string') return null;
  const direct = BY_PATH.get(path);
  if (direct) return direct;
  const m = /^legs\.([^.]+)\.([A-Za-z]+)$/.exec(path);
  if (!m) return null;
  return BY_PATH.get(`legs.*.${m[2]}`) || null;
}
