// What a truck turn of an evaluate result looks like on the drawing, on screen and in the DXF file: the ground its body
// sweeps, the tracks of its tires, and the truck itself at the tightest place. Pure; made once for each turn and kept.
//
//   shownTurns(result, chosen) -> [turn]     the turns to draw: chosen (their keys), or for null the tightest of each truck
//   turnKey(turn) -> 'WB-50:N-S'             as a check's items and the Truck Turns window name it
//   turnShape(turn) -> { vehicle, edges: { left, right }, tracks: { frontLeft: [{x, y}], … }, tight, length, bodiesAt(d) }
//                      tight: how far along its way the truck is where a tire comes closest to a curb, ft;
//                      bodiesAt(d): the outlines of its tractor and trailer d feet along, four corners each

import { vehicleById, bodiesAt, axlesAt } from '../vehicles.js';
import { tireTracks, sweptEdges } from './truck-fit.js';

export const turnKey = (t) => `${t.vehicle}:${t.id}`;

export function shownTurns(result, chosen = null) {
  const T = result && result.trucks;
  if (!T) return [];
  const all = [...T.turns, ...T.lines].filter((t) => t.places && t.places.length);
  if (chosen) return all.filter((t) => chosen.includes(turnKey(t)));
  const worst = new Map();
  for (const t of all) if (!worst.has(t.vehicle) || t.gap < worst.get(t.vehicle).gap) worst.set(t.vehicle, t);
  // Every line drawn as a truck path shows, since it was drawn to be driven.
  return [...new Set([...worst.values(), ...T.lines.filter((t) => t.places)])];
}

const shapes = new WeakMap();
export function turnShape(t) {
  let s = shapes.get(t.places);
  if (!s) { s = build(t); shapes.set(t.places, s); }
  return s;
}

function build(t) {
  const v = vehicleById(t.vehicle), P = t.places, n = P.length / 5;
  const places = Array.from({ length: n }, (_, k) => ({ x: P[5 * k], y: P[5 * k + 1], a: P[5 * k + 2], b: P[5 * k + 3], steer: P[5 * k + 4] }));
  const along = new Float64Array(n);
  for (let k = 1; k < n; k++) along[k] = along[k - 1] + Math.hypot(places[k].x - places[k - 1].x, places[k].y - places[k - 1].y);
  // Where along the way one of its tires is at the tightest place.
  let tight = along[n - 1] / 2, best = Infinity;
  if (t.at) {
    places.forEach((s, k) => axlesAt(s, v).forEach((p) => {
      const d = Math.abs(Math.hypot(p.x - t.at.x, p.y - t.at.y) - v.width / 2);
      if (d < best) { best = d; tight = along[k]; }
    }));
  }
  return {
    vehicle: v, tight, length: along[n - 1], edges: sweptEdges(places, v), tracks: tireTracks(places, v),
    bodiesAt(d) {
      let k = 1;
      while (k < n - 1 && along[k] < d) k++;
      const f = Math.max(0, Math.min(1, (d - along[k - 1]) / (along[k] - along[k - 1] || 1)));
      const a = places[k - 1], b = places[k], mix = (q) => a[q] + (b[q] - a[q]) * f;
      return bodiesAt({ x: mix('x'), y: mix('y'), a: mix('a'), b: mix('b') }, v);
    },
  };
}
