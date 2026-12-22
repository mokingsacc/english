// Number formatting for the sentences the engine writes. Plain and the same everywhere (no locale).

/** Whole number with thousands separators: 26356 gives "26,356". */
export function whole(v) {
  if (!Number.isFinite(v)) return String(v);
  const r = Math.round(v);
  const s = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return r < 0 ? `-${s}` : s;
}

/** Number with at most `places` decimals, trailing zeros dropped: 19.30 gives "19.3". */
export function num(v, places = 1) {
  if (!Number.isFinite(v)) return String(v);
  const f = 10 ** places;
  const r = Math.round(v * f) / f;
  if (Math.abs(r) >= 1000) return whole(r);
  return String(r === 0 ? 0 : r);
}

/** A speed in whole miles per hour (limits and figures that are not compared). */
export function mph(v) {
  return `${whole(v)} mph`;
}

/**
 * A speed set against a limit or another speed, to one decimal: "25.2 mph". When one decimal would read the same as the
 * number it is set against while the two differ, two decimals: "25.04 mph, above the limit of 25 mph".
 */
export function mph1(v, against = null) {
  if (!Number.isFinite(v)) return String(v);
  let s = v.toFixed(1);
  if (against !== null && Number.isFinite(against) && Math.round(v * 100) !== Math.round(against * 100)
    && Number(s) === Math.round(against * 10) / 10) s = v.toFixed(2);
  return `${s} mph`;
}

export function ft(v) {
  return `${whole(v)} ft`;
}

/** An angle in degrees: "22.6°". */
export function degrees(v, places = 1) {
  return `${num(v, places)}\u00b0`;
}

/** A radius in ft, or "straight" when there is no curve. */
export function radius(r) {
  return r === Infinity || r === null || r === undefined ? 'straight' : `${whole(r)} ft`;
}

/** "a" or "an" before a number written out in figures: "an 80 ft radius", "a 65 ft radius". */
export function article(figures) {
  return /^(8|1[18](?!\d))/.test(String(figures)) ? 'an' : 'a';
}

/** "the North leg" from a leg name. */
export function theLeg(name) {
  return /^(the|leg)\b/i.test(name) ? name : `the ${name}`;
}

/** Join phrases as "a", "a and b", or "a, b and c". */
export function listing(parts, word = 'and') {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} ${word} ${parts[parts.length - 1]}`;
}

/** Capitalize the first letter of a sentence. */
export function sentence(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const COMPASS = [['N', 'North'], ['NE', 'Northeast'], ['E', 'East'], ['SE', 'Southeast'], ['S', 'South'], ['SW', 'Southwest'], ['W', 'West'], ['NW', 'Northwest']];
/**
 * A bearing (degrees clockwise from north) the way a survey writes it, to the second: 89.4 is N 89\u00b024'00" E.
 */
export function quadrant(bearing) {
  const az = ((bearing % 360) + 360) % 360, north = az <= 90 || az >= 270, east = az <= 180;
  let s = Math.round((az <= 90 ? az : az < 180 ? 180 - az : az <= 270 ? az - 180 : 360 - az) * 3600);
  const d = Math.floor(s / 3600); s -= d * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const two = (v) => String(v).padStart(2, '0');
  return `${north ? 'N' : 'S'} ${d}\u00b0${two(m)}'${two(s)}" ${east ? 'E' : 'W'}`;
}

/** The nearest of the eight compass points to a bearing: { short: 'NE', name: 'Northeast' }. */
export function compassName(bearing) {
  const [short, name] = COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
  return { short, name };
}
