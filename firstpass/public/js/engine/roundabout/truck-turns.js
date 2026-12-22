// Every truck turn of an option: each vehicle the project checks, through each movement, on the best line a driver could
// steer (trucks.js) and along any line drawn as a truck's path, with how each one fits (truck-fit.js).
//
//   truckTurns(G, rr, { legs, objects, center, outline }) -> { vehicles: ['WB-40', ...], turns: [turn], lines: [turn] }
//   turn = { vehicle, id, from, to, kind, object?, status, says, short, gap, at, curb, body, cab, trailer, room, steer, hardOver,
//            quick, places? }   gap the closest a tire comes to a curb (ft, negative over it); places the way it is steered,
//            five numbers for each place about 2.5 ft on: x, y of the front axle, the headings of tractor and trailer, and
//            how far the wheels are turned (radians); short: what it says without the legs, the same for turns that fit alike
//
// Everything is in the roundabout's own coordinates; evaluate() moves it to the drawing's.

import { VEHICLES, follow, steerLimit, steerDegrees } from '../vehicles.js';
import { listMovements } from './fastest-path.js';
import { steerThrough, createTruckWorkspace, placesOf } from './trucks.js';
import { curbsOf, fitOf, tireTracks, sweptEdges } from './truck-fit.js';
import { wrap2Pi } from '../geom.js';
import { num, degrees, theLeg, sentence } from '../format.js';

let WS = null; // scratch arrays, written before they are read in every run

/** The vehicles this project checks, in the table's order. */
export const vehiclesOn = (rr) => VEHICLES.filter((v) => rr.get(`truck.${v.id}`) >= 0.5);

export function truckTurns(G, rr, { legs = null, vehicles = vehiclesOn(rr), objects = [], center = { x: 0, y: 0 }, outline = true } = {}) {
  if (!WS) WS = createTruckWorkspace();
  const curbs = curbsOf(G);
  const opts = {
    step: rr.get('truck.step'), rate: rr.get('truck.smooth'), rounds: 30, enough: 1e-4,
    want: { curb: rr.get('truck.clear.want'), island: rr.get('truck.clear.min'), inner: rr.get('truck.clear.min') },
  };
  const names = new Map(G.legs.map((L) => [L.id, L.name]));
  const turns = [], lines = [];
  // Two legs built alike and as far round from the legs they lead to are steered alike, so one is worked out and turned
  // round: a roundabout with four equal legs takes three turns to work out for a vehicle, not twelve.
  const steered = new Map();
  const steer = (mv, v) => {
    const A = G.legs[mv.i], B = G.legs[mv.j];
    const key = JSON.stringify([v.id, alike(A), alike(B), Math.round(wrap2Pi(B.theta - A.theta) * 1e9)]);
    let done = steered.get(key);
    if (done === undefined) {
      const run = steerThrough(G, mv, v, opts, WS);
      done = run && { theta: A.theta, places: placesOf(run, v) };
      steered.set(key, done);
    }
    return done && turnedBy(done.places, A.theta - done.theta);
  };
  for (const v of vehicles) {
    for (const mv of listMovements(G)) {
      if (legs && !legs.includes(mv.from)) continue;
      const base = { vehicle: v.id, id: mv.id, from: mv.from, to: mv.to, kind: mv.kind };
      const places = steer(mv, v);
      if (!places) { turns.push({ ...base, status: 'info', says: `The way from ${theLeg(names.get(mv.from))} to ${theLeg(names.get(mv.to))} is too long to steer a truck along.`, gap: null }); continue; }
      const where = `${mv.kind === 'through' ? 'going through from' : `turning ${mv.kind} from`} ${theLeg(names.get(mv.from))}${mv.kind === 'through' || G.legs.length > 4 ? ` to ${theLeg(names.get(mv.to))}` : ''}`;
      turns.push({ ...base, ...judged(places, v, curbs, rr, where, outline, mv) });
    }
    for (const line of objects) {
      const pts = line.points.map((p) => ({ x: p.x - center.x, y: p.y - center.y }));
      const places = follow(pts, v);
      if (places.length < 3) continue;
      lines.push({ vehicle: v.id, id: `${line.id}:${v.id}`, object: line.id, from: null, to: null, kind: 'line', ...judged(places, v, curbs, rr, `along ${line.name}`, outline) });
    }
  }
  return { vehicles: vehicles.map((v) => v.id), turns, lines };
}

/** Every number of a leg as it is built that a truck's line depends on. */
const alike = (L) => [
  L.offset, L.hw, L.entrySide.R, L.entrySide.W, L.exitSide.R, L.exitSide.W, L.sBody, L.sNose, L.approachWidth, L.departWidth, L.alphaT2, L.alphaT2x, L.entrySide.Rt, L.exitSide.Rt,
].map((n) => Math.round(n * 1e9));

function turnedBy(places, t) {
  if (Math.abs(t) < 1e-12) return places;
  const c = Math.cos(t), s = Math.sin(t);
  return places.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c, a: p.a + t, b: p.b + t, steer: p.steer }));
}

/** What the truck's places come to: how close, onto the apron or not, how hard it steers, its status and its sentence. */
function judged(places, v, curbs, rr, where, outline, mv = null) {
  const tracks = tireTracks(places, v), edges = sweptEdges(places, v);
  const fit = fitOf(places, v, curbs, { tracks, edges });
  const min = rr.get('truck.clear.min'), want = rr.get('truck.clear.want');
  let steer = 0, quick = 0;
  for (let k = 1; k < places.length; k++) {
    steer = Math.max(steer, Math.abs(places[k].steer));
  }
  for (let k = 0; k < places.length; k++) {
    // How fast the wheels are turned, over about ten feet, so one step's jump is not read as a jerk.
    let j = k;
    while (j < places.length - 1 && Math.hypot(places[j].x - places[k].x, places[j].y - places[k].y) < 10) j++;
    const run = Math.hypot(places[j].x - places[k].x, places[j].y - places[k].y);
    if (run >= 9) quick = Math.max(quick, Math.abs(places[j].steer - places[k].steer) / run);
  }
  const lock = steerLimit(v), hardOver = steer > 0.98 * lock;
  const gap = fit.tires.gap, onApron = curbs.Rc - curbs.Ra > 1e-6;
  const curb = fit.tires.name;
  let status = 'pass';
  const worse = (s) => { if (s === 'fail' || status === 'pass') status = s; };
  if (gap < min - 0.005 || steer > lock * 1.001) worse('fail');
  if ((onApron && fit.cab > 0.25) || hardOver) worse('warn');
  // The same words twice: with each curb by its full name, and as the truck's own entry and exit curbs.
  const words = (called) => {
    const parts = [];
    if (gap < 0) parts.push(`its tires run ${num(-gap)} ft over ${called(curb)}`);
    else if (gap < min - 0.005) parts.push(`its tires come within ${num(gap)} ft of ${called(curb)}, less than the ${num(min)} ft they need`);
    else if (gap < want - 0.05) parts.push(`its tires keep ${num(gap)} ft from ${called(curb)}, more than the ${num(min)} ft they need but less than the ${num(want)} ft wanted`);
    else parts.push(`its tires keep ${num(Math.min(gap, 99))} ft or more from every curb`);
    if (onApron && fit.cab > 0.25) parts.push(v.trailer ? `its cab runs ${num(fit.cab)} ft onto the truck apron` : `it runs ${num(fit.cab)} ft onto the truck apron, which a ${v.what} should not need`);
    if (v.trailer && fit.trailer > 0.05 && onApron) parts.push(`its trailer uses ${num(fit.trailer)} ft of the truck apron`);
    if (steer > lock * 1.001) parts.push(`its wheels would have to turn ${degrees(steerDegrees(steer), 0)}, more than the ${degrees(steerDegrees(lock), 0)} they can`);
    else if (hardOver) parts.push('its wheels have to be turned hard over');
    if (fit.body.gap < -0.05 && gap >= 0) parts.push(`its body passes ${num(-fit.body.gap)} ft over ${called(fit.body.name)}, so keep signs and posts clear there`);
    return parts.length < 2 ? parts[0] : `${parts.slice(0, -1).join('; ')}; and ${parts[parts.length - 1]}`;
  };
  const ownName = (c) => {
    if (!mv || !c.leg || (c.leg !== mv.from && c.leg !== mv.to)) return c.what;
    const side = c.leg === mv.from ? 'entry' : 'exit';
    return c.what.includes('splitter island') ? `the splitter island at its ${side}` : `its ${side} curb`;
  };
  const round = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);
  return {
    status, says: sentence(`a ${v.id} ${where}: ${words((c) => c.what)}.`), short: words(ownName), gap: round(gap), at: fit.tires.at, curb,
    body: { gap: round(fit.body.gap), at: fit.body.at, curb: fit.body.name },
    cab: onApron ? round(Math.max(0, fit.cab)) : 0, trailer: onApron ? round(Math.max(0, fit.trailer)) : 0, room: round(fit.room),
    steer: steerDegrees(steer), hardOver, quick: steerDegrees(quick),
    ...(outline ? { places: Float64Array.from(places.flatMap((p) => [p.x, p.y, p.a, p.b, p.steer])) } : {}),
  };
}
