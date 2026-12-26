// The page's side of the change ops (docs/design.md, Server; the server's own copy is src/worker/store/ops.js): builders
// for every op, and a local apply that checks each value against the engine's parameters and rules tables in the same
// plain words. The page applies a change at once with applyOps and sends the same ops to the server, which answers with
// the project as it now stands. With no server, applyOps is the whole story (undo is then held on the page).
//
//   op.set(option, path, value)  op.addOption(from?)  op.removeOption(option)  op.renameOption(option, name)  op.renameProject(name)
//   op.addLeg(option, bearing?, {name?, ...its values}?)  op.removeLeg(option, leg)  op.setRule(rule, value | null)
//   op.setSite(lat, lon, epsg?, option?, { stay? })  places the drawing at a place in California (see placeSite); stay: what is
//                                  drawn stays where it is and only the options move
//   op.addObject({kind, ...fields}, {id?, name?, index?, near?})  op.removeObject(id)  op.setObject(id, path, value)
//   op.putObject(id, {...fields})  op.moveObject(id, dx, dy, dz?)  op.putLayer({name, color, linetype})
//   op.removeLayer(name)  op.renameLayer(name, new name)  the objects and layers (docs/design.md, Phase 2): resolved and
//                                  applied by object-ops.js, the very code the server runs
//   applyOps(project, ops) -> new project (the input is not changed), throws OpRefused with a sentence she reads
//   applyNamed(project, ops) -> { doc, ops }: as applyOps, with the id every new option, leg and object got written into its op
//   takenIds(doc, ops) -> what those ops add that is in doc already; renameIds(ops, taken, id)  the ops with another id for it
//   opsBetween(optionId, from, to)   the set ops that make one roundabout into another
//   partWords(words, i, n), stepWords(words, n)   what one of a change's parts is called, and what a step of n changes is
//   changeParts(project, items) -> [[op, ...], ...] many ops cut into changes the server takes (at most 400 ops each,
//                                  and small enough for one stored row); an item that is a list of ops stays in one change
// A new op: a builder here, a case in APPLY, and the same op on the server (store/ops.js). placeSite, inCalifornia and
// siteWords are shared with the server, which imports them from here, so both place a site to the same hundredth of a foot.

import { PARAMS, paramFor, paramText, legField, LEG_PARAMS, LEG_COUNT, defaultLeg, defaultRoundabout } from '../engine/index.js';
import { ruleById, ruleWords } from '../engine/rules.js';
import { fromLatLon, zoneFor } from '../engine/crs.js';
import { r3 } from '../engine/kinds/fields.js';
import { objectsOf, getPath } from '../engine/objects.js';
import {
  OBJECT_OPS, OBJECT_LIMITS, TOO_LARGE, copyDrawing, drawingChars, sameObjects, resolveObjectOp, applyObjectOp, objectOpWords, objectSummary, shiftObjects,
} from './object-ops.js';

export class OpRefused extends Error {}

export const MAX_OPTIONS = 12;
export const MAX_OBJECTS = OBJECT_LIMITS.objects;

export const op = {
  set: (option, path, value) => ({ op: 'set', option, path, value }),
  addOption: (from, id) => ({ op: 'add_option', ...(from ? { from } : {}), ...(id ? { id } : {}) }),
  /** An option with a shape of its own: { id, name, round }. */
  putOption: (option) => ({ op: 'add_option', option }),
  removeOption: (option) => ({ op: 'remove_option', option }),
  renameOption: (option, name) => ({ op: 'rename_option', option, name }),
  renameProject: (name) => ({ op: 'rename_project', name }),
  addLeg: (option, bearing, leg = null) => ({ op: 'add_leg', option, ...(bearing == null ? {} : { bearing }), ...(leg ? { leg } : {}) }),
  removeLeg: (option, leg) => ({ op: 'remove_leg', option, leg }),
  setRule: (rule, value) => ({ op: 'set_rule', rule, value }),
  setSite: (lat, lon, epsg, option, { stay = false } = {}) => ({ op: 'set_site', lat, lon, ...(epsg == null ? {} : { epsg }), ...(option == null ? {} : { option }), ...(stay ? { stay } : {}) }),
  // Give a new object its id (nextId in engine/objects.js) when later changes may name it before the server answers.
  addObject: (object, { id, name, index, near } = {}) => ({ op: 'add_object', object, ...(id == null ? {} : { id }), ...(name == null ? {} : { name }),
    ...(index == null ? {} : { index }), ...(near == null ? {} : { near }) }),
  removeObject: (id) => ({ op: 'remove_object', object: id }),
  setObject: (id, path, value) => ({ op: 'set_object', object: id, path, value }),
  putObject: (id, value) => ({ op: 'put_object', object: id, value }),
  moveObject: (id, dx, dy, dz = 0) => ({ op: 'move_object', object: id, dx, dy, dz }),
  putLayer: (layer) => ({ op: 'put_layer', layer }),
  removeLayer: (name) => ({ op: 'remove_layer', layer: name }),
  renameLayer: (layer, name) => ({ op: 'rename_layer', layer, name }),
};

// ---------------------------------------------------------------- the site: a place in California

/** California's state plane zones, CCS83 zones 1 to 6 in US survey feet. */
export const CA_ZONES = [2225, 2226, 2227, 2228, 2229, 2230];
/**
 * California's outline, roughly, as [lon, lat] corners a little outside the state line (a few miles at most), so every
 * place in the state is in and Reno, Las Vegas, Tijuana, Oregon and the open sea far out are not.
 */
export const CALIFORNIA = [[-124.6, 42.02], [-119.9, 42.02], [-119.9, 39.0], [-114.5, 35.0], [-114.0, 34.3], [-114.4, 34.0],
  [-114.4, 33.0], [-114.6, 32.68], [-117.13, 32.51], [-117.5, 32.4], [-118.6, 32.4], [-121.5, 34.0], [-124.6, 40.0]];

/** Whether a latitude and longitude lie in California (CALIFORNIA). */
export function inCalifornia(lat, lon) {
  let inside = false;
  for (let i = 0, j = CALIFORNIA.length - 1; i < CALIFORNIA.length; j = i++) {
    const [x1, y1] = CALIFORNIA[i], [x2, y2] = CALIFORNIA[j];
    if ((y1 > lat) !== (y2 > lat) && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

const r2 = (v) => Math.round(v * 100) / 100;
const r6 = (v) => Math.round(v * 1e6) / 1e6;
/** "California zone 5 (EPSG 2229)". */
export const zoneWords = (epsg) => `California zone ${epsg - 2224} (EPSG ${epsg})`;
const EXAMPLE = 'such as 34.0522, -118.2437';

/**
 * Where a site puts the drawing: { site: {lat, lon}, epsg, centers: {optionId: {x, y}}, shift: {dx, dy} }. The zone is the
 * one the place lies in (crs.js zoneFor) unless epsg names another California zone. Every option's center moves by one
 * shift, so the option named (the one on screen; the first when none is named) lands on the site and the options keep
 * their places to one another; bearings are not changed. shift is that option's move to the nearest 0.001 ft, which
 * every object makes too. Throws OpRefused in plain words.
 */
export function placeSite(doc, { lat, lon, epsg = null, option = null } = {}) {
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!num(lat) || !num(lon)) throw new OpRefused(`Give the site as a latitude and a longitude in degrees, ${EXAMPLE}.`);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new OpRefused(Math.abs(lon) <= 90 && Math.abs(lat) <= 180
      ? `A latitude is between -90 and 90 degrees. Give the latitude first, then the longitude, ${EXAMPLE}.`
      : `Give the site as a latitude and a longitude in degrees, ${EXAMPLE}.`);
  }
  if (!inCalifornia(lat, lon)) throw new OpRefused(`${r6(lat)}, ${r6(lon)} is outside California. First Pass draws on California's state plane grid, so give a place in California, ${EXAMPLE}.`);
  const zone = epsg == null ? zoneFor(lat, lon) : epsg;
  if (!CA_ZONES.includes(zone)) throw new OpRefused('The zone must be one of California\'s state plane zones, EPSG 2225 to 2230 (zones 1 to 6).');
  const focus = option == null ? doc.options[0] : doc.options.find((o) => o.id === option);
  if (!focus) throw new OpRefused(`There is no option ${option} in this project.`);
  const to = fromLatLon(zone, lat, lon);
  const dx = to.x - focus.round.center.x, dy = to.y - focus.round.center.y;
  const centers = {};
  for (const o of doc.options) centers[o.id] = { x: r2(o.round.center.x + dx), y: r2(o.round.center.y + dy) };
  const shift = { dx: r3(centers[focus.id].x - focus.round.center.x), dy: r3(centers[focus.id].y - focus.round.center.y) };
  return { site: { lat: r6(lat), lon: r6(lon) }, epsg: zone, centers, shift };
}

/** The step name of a site change: "Placed the drawing at 34.0522, -118.2437 in California zone 5 (EPSG 2229), was zone 2". */
export function siteWords(placed, wasEpsg) {
  const moved = wasEpsg != null && wasEpsg !== placed.epsg ? `, was zone ${wasEpsg - 2224}` : '';
  return `Placed the drawing at ${placed.site.lat}, ${placed.site.lon} in ${zoneWords(placed.epsg)}${moved}`;
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const fmt = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
const legWords = (name) => (/\bleg\b/i.test(name) ? `the ${name}` : `the ${name} leg`);

/** The next free option id: A, B, ... Z, then A2. */
export function nextOptionId(project) {
  const taken = new Set(project.options.map((o) => o.id));
  for (let n = 1; ; n++) {
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { const id = n === 1 ? c : `${c}${n}`; if (!taken.has(id)) return id; }
  }
}

/** The changes that make one roundabout into another with the same legs, for one step. */
export function opsBetween(optionId, from, to) {
  const out = [], differ = (a, b) => (a ?? null) !== (b ?? null);
  for (const p of PARAMS) {
    if (p.path.startsWith('center.')) { const k = p.path.slice(7); if (from.center[k] !== to.center[k]) out.push(op.set(optionId, p.path, to.center[k])); continue; }
    if (!p.path.startsWith('legs.*.')) { if (differ(from[p.path], to[p.path])) out.push(op.set(optionId, p.path, to[p.path])); continue; }
    const f = legField(p), legs = to.legs.filter((L, i) => differ(from.legs[i][f], L[f]));
    if (legs.length === to.legs.length && legs.every((L) => L[f] === legs[0][f])) out.push(op.set(optionId, p.path, legs[0][f]));
    else for (const L of legs) out.push(op.set(optionId, `legs.${L.id}.${f}`, L[f]));
  }
  return out;
}

/** The middle of the widest gap between the legs, to the nearest half degree (where LEG puts a new leg). */
export function freeBearing(legs) {
  if (!legs.length) return 0;
  const b = legs.map((l) => l.bearing).sort((x, y) => x - y);
  let best = -1, at = 0;
  for (let i = 0; i < b.length; i++) {
    const next = i + 1 < b.length ? b[i + 1] : b[0] + 360;
    if (next - b[i] > best) { best = next - b[i]; at = (b[i] + best / 2) % 360; }
  }
  return (Math.round(at * 2) / 2) % 360;
}

function needOption(doc, id) {
  const opt = doc.options.find((o) => o.id === id);
  if (!opt) throw new OpRefused(`There is no option ${id} in this project.`);
  return opt;
}

function checkValue(param, value, whose) {
  if (value === null && param.auto) return null;   // no number of her own: it comes from the ground
  const name = whose ? `${param.label} of ${whose}` : param.label;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new OpRefused(`${name} must be a number${param.unit ? ` in ${param.unit}` : ''}.`);
  if (value < param.min || value > param.max) {
    throw new OpRefused(`${name} must be between ${fmt(param.min)} and ${fmt(param.max)} ${param.unit}; ${fmt(value)} ${param.unit} is outside that range.`);
  }
  return value;
}

function legsFor(round, key) {
  if (key === '*') return round.legs;
  const byId = round.legs.find((l) => l.id === key);
  if (byId) return [byId];
  if (/^\d+$/.test(key) && round.legs[Number(key)]) return [round.legs[Number(key)]];
  return [];
}

function legName(v) {
  const name = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!name) throw new OpRefused('A leg name cannot be empty.');
  if (name.length > 40) throw new OpRefused('A leg name can be at most 40 characters.');
  return name;
}

const APPLY = {
  set(doc, o) {
    const opt = needOption(doc, o.option);
    const round = opt.round;
    const m = /^legs\.([^.]+)\.([A-Za-z]+)$/.exec(o.path || '');
    if (m) {
      const legs = legsFor(round, m[1]);
      if (!legs.length) throw new OpRefused(`${opt.name} has no leg "${m[1]}".`);
      if (m[2] === 'name') {
        const name = legName(o.value);
        for (const l of legs) l.name = name;
        return;
      }
      const p = paramFor(`legs.*.${m[2]}`);
      if (!p) throw new OpRefused(`There is no setting called "${o.path}".`);
      checkValue(p, o.value, m[1] === '*' ? 'every leg' : legWords(legs[0].name));
      for (const l of legs) l[m[2]] = o.value;
      return;
    }
    const p = paramFor(o.path);
    if (!p || p.path.startsWith('legs.')) throw new OpRefused(`There is no setting called "${o.path}".`);
    checkValue(p, o.value, null);
    if (o.path.startsWith('center.')) round.center[o.path.slice(7)] = o.value;
    else round[o.path] = o.value;
  },
  add_option(doc, o, state) {
    if (doc.options.length >= MAX_OPTIONS) throw new OpRefused(`A project holds at most ${MAX_OPTIONS} options. Remove one first.`);
    const own = o.option && typeof o.option === 'object' ? o.option : null, id = (own ? own.id : o.id) || nextOptionId(doc);
    if (doc.options.some((x) => x.id === id)) throw new OpRefused(`There is already an option ${id}. Give the new one another id.`);
    let round;
    if (own) round = clone(own.round);
    else if (o.from) round = clone(needOption(doc, o.from).round);
    else { round = defaultRoundabout(); if (doc.options[0]) round.center = { ...doc.options[0].round.center }; }
    doc.options.push({ id, name: (own ? own.name : o.name) || `Option ${id}`, kind: 'roundabout', round });
    state.added = id;
  },
  remove_option(doc, o) {
    const i = doc.options.findIndex((x) => x.id === o.option);
    if (i < 0) throw new OpRefused(`There is no option ${o.option} in this project.`);
    if (doc.options.length <= 1) throw new OpRefused('A project needs at least one option, so the last one cannot be removed.');
    doc.options.splice(i, 1);
  },
  rename_option(doc, o) {
    const opt = needOption(doc, o.option);
    const name = String(o.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name) throw new OpRefused('An option name cannot be empty.');
    if (name.length > 60) throw new OpRefused('An option name can be at most 60 characters.');
    opt.name = name;
  },
  rename_project(doc, o) {
    const name = String(o.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name) throw new OpRefused('A project name cannot be empty.');
    if (name.length > 60) throw new OpRefused('A project name can be at most 60 characters.');
    doc.name = name;
  },
  add_leg(doc, o, state) {
    const opt = needOption(doc, o.option);
    const legs = opt.round.legs;
    if (legs.length >= LEG_COUNT.max) throw new OpRefused(`A roundabout here has at most ${LEG_COUNT.max} legs; ${opt.name} already has ${legs.length}.`);
    const src = o.leg && typeof o.leg === 'object' ? o.leg : {}, turned = o.bearing ?? src.bearing;
    const bearing = turned == null ? freeBearing(legs) : checkValue(paramFor('legs.*.bearing'), turned, 'the new leg');
    const leg = defaultLeg(bearing);
    let id = o.id ?? leg.id;
    if (o.id != null && legs.some((l) => l.id === id)) throw new OpRefused(`${opt.name} already has a leg "${id}". Give the new one another id.`);
    for (let n = 2; legs.some((l) => l.id === id); n++) id = `${leg.id}${n}`;
    let name = src.name == null ? leg.name : legName(src.name);
    if (src.name == null) for (let n = 2; legs.some((l) => l.name === name); n++) name = `${leg.name} ${n}`;
    for (const p of LEG_PARAMS) { const k = legField(p); if (k !== 'bearing' && src[k] != null) leg[k] = checkValue(p, src[k], 'the new leg'); }
    legs.push({ ...leg, id, name });
    state.added = id;
  },
  remove_leg(doc, o) {
    const opt = needOption(doc, o.option);
    const legs = opt.round.legs;
    const i = legs.findIndex((l) => l.id === o.leg);
    if (i < 0) throw new OpRefused(`${opt.name} has no leg "${o.leg}".`);
    if (legs.length <= LEG_COUNT.min) throw new OpRefused(`A roundabout needs at least ${LEG_COUNT.min} legs, so ${legWords(legs[i].name)} cannot be removed.`);
    legs.splice(i, 1);
  },
  set_site(doc, o) {
    const p = placeSite(doc, { lat: o.lat, lon: o.lon, epsg: o.epsg ?? null, option: o.option ?? null });
    doc.site = p.site;
    doc.epsg = p.epsg;
    for (const opt of doc.options) opt.round.center = p.centers[opt.id];
    if (!o.stay) shiftObjects(doc, p.shift);
  },
  set_rule(doc, o) {
    const r = ruleById(o.rule);
    if (!r) throw new OpRefused(`There is no design limit called "${o.rule}".`);
    const rules = { ...(doc.rules || {}) };
    if (o.value === null || o.value === undefined) delete rules[r.id];
    else rules[r.id] = checkValue({ label: r.label, unit: r.unit, min: r.min, max: r.max }, o.value, null);
    doc.rules = Object.fromEntries(Object.keys(rules).sort().map((k) => [k, rules[k]]));
  },
};
// The object ops: resolved and applied by the server's own code (object-ops.js). state holds the ids used so far in
// this change, so none is used twice.
for (const name of OBJECT_OPS) {
  APPLY[name] = (doc, o, state) => {
    const r = resolveObjectOp(doc, o, state);
    if (!r.ok) throw new OpRefused(r.error);
    for (const x of r.ops) if (applyObjectOp(doc, x)) throw new OpRefused('That was changed again since.');
    if (name === 'add_object') state.added = r.ops[0].object.id;
  };
}

const drawingOf = (p) => ({ name: p.name, epsg: p.epsg ?? null, site: p.site ?? null, rules: p.rules || {}, options: p.options,
  layers: Array.isArray(p.layers) ? p.layers : [], objects: Array.isArray(p.objects) ? p.objects : [] });

/** The project with the ops applied in order (each sees the ones before). Throws OpRefused. */
export const applyOps = (project, ops) => applyNamed(project, ops).doc;

const ADDS = { add_object: 'object', add_option: 'option', add_leg: 'leg' };
/** applyOps, and the ops with the id each new thing got, so that ops made after them go on naming the same thing. */
export function applyNamed(project, ops) {
  if (!Array.isArray(ops) || !ops.length) throw new OpRefused('There is nothing to change.');
  const doc = copyDrawing(project);
  const state = { ids: new Set(), added: null }, named = [];
  for (const o of ops) {
    const fn = APPLY[o && o.op];
    if (!fn) throw new OpRefused(`There is no change called "${o && o.op}".`);
    fn(doc, o, state);
    named.push(ADDS[o.op] && addedId(o) == null ? { ...o, id: state.added } : o);
  }
  // The server keeps a project of at most 1,500,000 characters; with objects the page says so before sending.
  if (ops.some((o) => OBJECT_OPS.includes(o.op)) && drawingChars(drawingOf(doc)) > OBJECT_LIMITS.docChars) throw new OpRefused(TOO_LARGE);
  return { doc, ops: named };
}

/** The id an op that adds something gives it, or undefined. */
const addedId = (o) => o.id ?? (o.op === 'add_object' ? (o.object || {}).id : o.op === 'add_option' ? (o.option || {}).id : undefined);

/** What the ops add under an id that doc has already (someone else added one meanwhile): [{ kind, id, option? }]. */
export function takenIds(doc, ops) {
  const out = [];
  for (const o of ops) {
    const kind = ADDS[o && o.op], id = kind && addedId(o);
    if (id == null) continue;
    const inOption = kind === 'leg' ? doc.options.find((x) => x.id === o.option) : null;
    const there = kind === 'object' ? objectsOf(doc) : kind === 'option' ? doc.options : inOption ? inOption.round.legs : [];
    if (there.some((x) => x.id === id)) out.push({ kind, id, ...(kind === 'leg' ? { option: o.option } : {}) });
  }
  return out;
}

/** A free id like the taken one, used neither in doc nor by what the waiting ops add. */
export function freeId(doc, ops, { kind, id, option }) {
  const mine = ops.filter((o) => ADDS[o.op] === kind).map(addedId);
  const at = kind === 'leg' ? doc.options.find((o) => o.id === option) : null;
  const used = new Set([...mine, ...(kind === 'object' ? objectsOf(doc) : kind === 'option' ? doc.options : at ? at.round.legs : []).map((x) => x.id)]);
  if (kind === 'option') return nextOptionId({ options: [...used].map((x) => ({ id: x })) });
  const m = /^(.*?)(\d*)$/.exec(id);
  let n = kind === 'object' ? Math.max(0, ...[...used].map((x) => (new RegExp(`^${m[1]}\\d+$`).test(x) ? Number(x.slice(m[1].length)) : 0))) + 1 : 2;
  while (used.has(`${m[1]}${n}`)) n++;
  return `${m[1]}${n}`;
}

/** The ops with what they call { kind, id, option? } called `to`. */
export function renameIds(ops, { kind, id, option }, to) {
  const at = (o, k) => (o[k] === id ? { ...o, [k]: to } : o);
  return ops.map((o) => {
    if (kind === 'object') {
      if (!OBJECT_OPS.includes(o.op)) return o;
      if (o.op !== 'add_object') return at(o, 'object');
      return addedId(o) === id ? { ...o, id: to, object: { ...o.object, ...(o.object.id === undefined ? {} : { id: to }) } } : o;
    }
    if (kind === 'option') {
      if (o.op !== 'add_option') return at(o, 'option');
      if (o.option && typeof o.option === 'object') return o.option.id === id ? { ...o, option: { ...o.option, id: to, name: o.option.name === `Option ${id}` ? `Option ${to}` : o.option.name } } : o;
      return at(at(o, 'id'), 'from');
    }
    if (o.option !== option) return o;
    if (o.op === 'add_leg') return at(o, 'id');
    if (o.op === 'remove_leg') return at(o, 'leg');
    return o.op === 'set' && String(o.path).startsWith(`legs.${id}.`) ? { ...o, path: `legs.${to}.${o.path.slice(6 + id.length)}` } : o;
  });
}

// ---------------------------------------------------------------- many ops as changes the server takes

// The server takes at most 400 ops in one change (src/worker/store/ops.js LIMITS.opsPerChange), and keeps a change's ops
// with their undo data in one row of at most 1,800,000 bytes (store/change.js CHANGE_MAX). The page cuts its changes
// below both, with room to spare for the estimate (opBytes counts characters, and most are plain ASCII digits).
export const OPS_PER_CHANGE = 400;
export const CHANGE_BYTES = 1_400_000;

const size = (v) => (v === undefined ? 0 : JSON.stringify(v).length);

/**
 * About how many bytes one op takes in the stored change: the op as sent and what it replaces (a removed or replaced
 * object, the old value at a path), each kept twice, once to make the change and once to undo it.
 */
export function opBytes(project, o) {
  if (!o || typeof o !== 'object') return 0;
  const obj = typeof o.object === 'string' && project ? objectsOf(project).find((x) => x.id === o.object) : null;
  let was = 0;
  if (obj && (o.op === 'remove_object' || o.op === 'put_object')) was = size(obj);
  else if (obj && o.op === 'set_object' && typeof o.path === 'string') was = size(getPath(obj, o.path));
  return 2 * (size(o) + was) + 200;
}

const PART = / \(part \d+ of (\d+)\)$/;
/** One of the changes a big one is cut into, so the history shows they belong together. */
export const partWords = (words, i, n) => (n > 1 ? `${words} (part ${i + 1} of ${n})` : words);
/** A step of n changes in the words of its last: the parts of one big change are that change, and the rest are counted. */
export function stepWords(words, n = 1) {
  const m = PART.exec(words || ''), what = String(words || '').replace(PART, ''), others = m ? n - Number(m[1]) : n - 1;
  return others > 0 ? `${what}, and ${others} more with it` : what;
}

/**
 * Many ops cut into as few changes as the server takes, in order: at most maxOps ops and about maxBytes bytes each
 * (opBytes). items: ops, or lists of ops that must go in one change (a center's easting and northing), never split.
 * A single item larger than a change goes alone, and the server's own check answers for it.
 */
export function changeParts(project, items, { maxOps = OPS_PER_CHANGE, maxBytes = CHANGE_BYTES } = {}) {
  const parts = [];
  let cur = [], bytes = 0;
  for (const item of items || []) {
    const group = Array.isArray(item) ? item.filter(Boolean) : item ? [item] : [];
    if (!group.length) continue;
    const b = group.reduce((t, o) => t + opBytes(project, o), 0);
    if (cur.length && (cur.length + group.length > maxOps || bytes + b > maxBytes)) { parts.push(cur); cur = []; bytes = 0; }
    cur.push(...group);
    bytes += b;
  }
  if (cur.length) parts.push(cur);
  return parts;
}

/** True when two projects hold the same drawing (names, site and zone, options, rules, objects), whatever their seq. */
export function sameDrawing(a, b) {
  const A = drawingOf(a), B = drawingOf(b), head = (d) => JSON.stringify({ ...d, objects: null });
  return head(A) === head(B) && sameObjects(A.objects, B.objects);
}

/** A short step name for a local change, in the words the server uses. */
export function describe(project, ops) {
  // Of two values for the same thing the last one counts, in the first one's place.
  const last = new Map(ops.filter((o) => o.op === 'set').map((o) => [`${o.option} ${o.path}`, o]));
  ops = [...new Set(ops.map((o) => (o.op === 'set' ? last.get(`${o.option} ${o.path}`) : o)))];
  const o = ops[0];
  if (!o) return 'Nothing changed';
  if (OBJECT_OPS.includes(o.op)) return objectWords(project, ops);
  const opt = (id) => project.options.find((x) => x.id === id);
  const optName = (id) => (opt(id) ? opt(id).name : `Option ${id}`);
  let text;
  if (o.op === 'set') {
    const m = /^legs\.([^.]+)\.([A-Za-z]+)$/.exec(o.path);
    const leg = m && opt(o.option) ? opt(o.option).round.legs.find((l) => l.id === m[1]) : null;
    if (m && m[2] === 'name') text = `Renamed ${legWords(leg ? leg.name : m[1])} to "${o.value}"`;
    else if (ops.length === 2 && ops.every((x) => x.op === 'set' && x.path.startsWith('center.'))) text = 'Moved the center';
    else {
      const p = paramFor(o.path);
      text = `${p ? p.label : o.path}${m ? ` of ${legWords(leg ? leg.name : m[1])}` : ''} set to ${p ? paramText(p, o.value) : fmt(o.value)}`;
    }
  } else if (o.op === 'add_option') text = `Added a new option${o.from ? ` as a copy of ${optName(o.from)}` : ''}`;
  else if (o.op === 'remove_option') text = `Removed ${optName(o.option)}`;
  else if (o.op === 'rename_option') text = `Renamed ${optName(o.option)} to "${o.name}"`;
  else if (o.op === 'rename_project') text = `Renamed the project to "${o.name}"`;
  else if (o.op === 'add_leg') text = `Added a leg to ${optName(o.option)}`;
  else if (o.op === 'remove_leg') {
    const leg = opt(o.option) && opt(o.option).round.legs.find((l) => l.id === o.leg);
    text = `Removed ${legWords(leg ? leg.name : o.leg)} from ${optName(o.option)}`;
  } else if (o.op === 'set_site') {
    try { text = siteWords(placeSite(project, { lat: o.lat, lon: o.lon, epsg: o.epsg ?? null, option: o.option ?? null }), project.epsg); } catch { text = 'Placed the drawing at a new site'; }
  } else if (o.op === 'set_rule') text = ruleWords(o.rule, o.value ?? null);
  else text = 'Changed the drawing';
  if (ops.length > 1 && text !== 'Moved the center') text += ` and ${ops.length - 1} more change${ops.length === 2 ? '' : 's'}`;
  return text;
}

/** The words for a change that starts with an object op: resolved on a copy, then named as the server names it. */
function objectWords(project, ops) {
  try {
    const doc = copyDrawing(project);
    const state = { ids: new Set() };
    const resolved = [];
    for (const x of ops) {
      if (!OBJECT_OPS.includes(x.op)) { resolved.push(null); continue; }
      const r = resolveObjectOp(doc, x, state);
      if (!r.ok) return 'Changed the objects';
      for (const y of r.ops) { applyObjectOp(doc, y); resolved.push(y); }
    }
    const done = resolved.filter(Boolean);
    if (!done.length) return 'Nothing changed';
    if (done.length === resolved.length) return objectSummary(project, done);
    return `${objectOpWords(project, done[0])} and ${resolved.length - 1} more change${resolved.length === 2 ? '' : 's'}`;
  } catch {
    return 'Changed the objects';
  }
}
