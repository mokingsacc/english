// Dragging one of the roundabout's own grips (app/grips/): the hand's place becomes one or two parameters, the draft of
// the whole design follows it live (app.setDraft), and the release makes one change of those parameters. The same face as
// app/object-drag.js, for ui/viewport.js, which owns the mouse.
// A radius is stored as it is built, so the drawing, the box and the checks all read one number. Where the curve could
// not be built as large as the hand asked, the engine shrank it and the next leg's curve in that corner by one factor
// until they met on the circle (derive.js fitCorner); both built values are stored, rounded down to a whole step, so on
// release the stored and the built radii agree and the drawing stays as it was under the hand.
//
//   const drag = createRoundDrag(app);
//   drag.start(grip, { k }) -> state | null    grip: a row of frameInfo().grips; k: the screen's px per ft
//   drag.move({ x, y })   drag.fields()   drag.enter(values)   drag.commit() -> { ok, summary?, error?, notes: [line] }
//   drag.cancel()   drag.state() -> { paths, values, params, built, word, ... } | null
import { paramFor, setAt } from '../engine/index.js';
import { gripPaths } from './grips/index.js';
import { linesOf } from './evaluator.js';

const BUILT = { entryRadius: 'entryRadiusBuilt', exitRadius: 'exitRadiusBuilt' };   // radii stored as built at the end of a drag
const RADII = [['entryRadiusBuilt', 'entry curb radius'], ['exitRadiusBuilt', 'exit curb radius']];

const LEG_PATH = /^legs\.([^.]+)\.([A-Za-z]+)$/;
/** The leg's name for a sentence: "the West leg", "the North leg". */
const legName = (name) => (/\bleg$/i.test(name) ? `The ${name}` : `The ${name} leg`);

function readPath(round, path) {
  if (path.startsWith('center.')) return round.center[path.slice(7)];
  const m = LEG_PATH.exec(path);
  return m ? round.legs.find((l) => l.id === m[1])[m[2]] : round[path];
}
/** For a radius path ('legs.N.entryRadius'): the leg and the built field the engine reports for it; else null. */
function builtOf(path) {
  const m = LEG_PATH.exec(path);
  return m && BUILT[m[2]] ? { leg: m[1], field: BUILT[m[2]] } : null;
}
/** The value kept for a parameter: to its step, or for a place to 0.001 ft, within its limits. */
function clampTo(p, v) {
  const step = p.path.startsWith('center.') ? 0.001 : p.step || 0.01;
  const r = Math.round(v / step) * step;
  return Math.max(p.min, Math.min(p.max, Math.round(r * 1e6) / 1e6));
}
function floorTo(p, v) {
  const step = (p && p.step) || 0.01;
  const r = Math.round(Math.floor(v / step + 1e-9) * step * 1e6) / 1e6;
  return p ? Math.max(p.min, Math.min(p.max, r)) : r;
}
function roundWith(round, sets) {
  let r = round;
  for (const [p, v] of sets) r = setAt(r, p, v) || r;
  return r;
}

/** The values to store: each curb radius built smaller than asked as built, the dragged ones and any the drag shrank. */
function asBuilt(d, sets, after) {
  const before = d.ctx.result && d.ctx.result.ok ? d.ctx.result : null;
  const draft = roundWith(d.round, sets);
  const out = sets.map((s) => s.slice());
  for (const L of after.geometry.legs) {
    for (const [field, builtField] of Object.entries(BUILT)) {
      const path = `legs.${L.id}.${field}`;
      const v = L[builtField];
      const i = out.findIndex(([p]) => p === path);
      const asked = i >= 0 ? out[i][1] : readPath(draft, path);
      if (!Number.isFinite(v) || !(asked - v > 0.005)) continue;   // built as asked
      if (i >= 0) { out[i][1] = floorTo(paramFor(path), v); continue; }
      const B = before && before.geometry.legs.find((l) => l.id === L.id);
      if (B && Math.abs(B[builtField] - v) > 0.005) out.push([path, floorTo(paramFor(path), v)]);   // this drag shrank it
    }
  }
  return out;
}

/** One line for each curb radius of another leg (or the other curve of this leg) that the drag changed by over 1 ft. */
function otherRadii(d, before, after) {
  if (!before || !before.ok || !after || !after.ok) return [];
  const mine = new Set(d.built.filter(Boolean).map((b) => `${b.leg}:${b.field}`));
  const out = [];
  for (const L of after.geometry.legs) {
    const B = before.geometry.legs.find((l) => l.id === L.id);
    if (!B) continue;
    for (const [field, words] of RADII) {
      if (mine.has(`${L.id}:${field}`)) continue;
      const a = B[field], b = L[field];
      if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) > 1) {
        out.push(`${legName(L.name)}'s ${words} is now built at ${b.toFixed(2)} ft, ${b < a ? 'down' : 'up'} from ${a.toFixed(2)} ft.`);
      }
    }
  }
  return out;
}

export function createRoundDrag(app) {
  let d = null;
  const rules = () => (app.store.get().project || {}).rules;
  const worked = (round) => app.evaluator.run(round, rules(), linesOf(app.store.get().project));
  function draft() { app.setDraft(roundWith(d.round, d.paths.map((p, i) => [p, d.values[i]]))); }

  return {
    start(g, { k }) {
      const round = app.round();
      const result = app.frameInfo().shown;   // the shape on screen (the last one built while the current one cannot be)
      const leg = g.leg ? round.legs.find((l) => l.id === g.leg.id) : null;
      // k lets a grip whose shape moves slowly under the hand be geared to the screen.
      const ctx = { round, leg, result, rules: rules(), k };
      const paths = gripPaths(g.grip, leg);
      d = {
        grip: g.grip, leg, round, ctx, paths, params: paths.map((p) => paramFor(p)), built: paths.map(builtOf),
        start: g.grip.start ? g.grip.start(ctx) : null, values: paths.map((p) => readPath(round, p)),
        word: g.grip.id === 'center' ? 'MOVE' : 'STRETCH',
      };
      return d;
    },
    move(P) {
      if (!d) return;
      let raw = d.grip.value(d.ctx, P, d.start);
      if (!Array.isArray(raw)) raw = [raw];
      if (d.grip.angle) raw = raw.map((b) => app.polarSnap(b));
      d.values = raw.map((v, i) => clampTo(d.params[i], v));
      draft();
    },
    fields: () => (d ? d.params.map((p, i) => ({ label: p.label, unit: p.unit, text: d.values[i].toFixed(2) })) : []),
    enter(vals) { if (d) { d.values = vals.map((v, i) => clampTo(d.params[i], v)); draft(); } },
    commit() {
      const was = d;
      d = null;
      if (!was) return { ok: true, nothing: true, notes: [] };
      let sets = was.paths.map((p, i) => [p, was.values[i]]);
      const built = was.built.some(Boolean) ? worked(roundWith(was.round, sets)) : null;
      if (built && built.ok) sets = asBuilt(was, sets, built);
      if (!sets.some(([p, v]) => Math.abs(readPath(was.round, p) - v) > 1e-9)) { app.setDraft(null); return { ok: true, nothing: true, notes: [] }; }
      const opt = app.option().id;
      const res = app.change(sets.map(([p, v]) => app.op.set(opt, p, v))) || { ok: false, error: 'Nothing was changed.' };
      app.setDraft(null);
      const notes = res.ok && !res.nothing ? otherRadii(was, was.ctx.result, worked(roundWith(was.round, sets))) : [];
      return { ...res, notes };
    },
    cancel() { if (!d) return false; d = null; app.setDraft(null); return true; },
    active: () => !!d,
    state: () => d,
  };
}
