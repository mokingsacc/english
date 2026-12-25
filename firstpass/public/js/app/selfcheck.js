// Check myself: one plain line each, green or red with what to do when red, for the data service, the Claude connector,
// the maths engine (a self-test on the page), the exports (a test drawing with a point, a 3D line, a flat shape and the
// ground under the roundabout, written as DXF and as LandXML here with its finished surface, and read back by each
// export's own check), the aerial photos, the public maps, the work this page does for Claude (a job of its own, worked out
// as Claude's are), the 3D view (shaded, or lines only and why), and the speed measured on this machine (the 3D view's frames when it is on). Every line is in her words: no commands, file names or codes. Speed is judged on
// the frames she sees (90
// percent within about 34 ms), not on how long the maths takes, since that runs beside the page. The server's lines
// come from GET /api/selfcheck. A new line: one function that answers { id, ok, title, text } and one entry in
// runSelfCheck.
import { evaluate, defaultRoundabout, CHECKS, speedFromRadius, stoppingSightDistance, resolveRules } from '../engine/index.js';
import { exportById } from '../engine/export/index.js';
import { validateObject } from '../engine/objects.js';
import { buildExport, wholeAnswer } from '../commands/export.js';
import { percentiles } from './evaluator.js';

const NO_KEY = 'This page has no key, so it works on its own and saves nothing. Open First Pass from the link you were given.';
export const FRAME_OK_MS = 34;   // 90 percent of frames within this: the drawing keeps up with the hand

/** The engine's self-test: formula values that never change, and the default roundabout built, checked and symmetric. */
export function engineSelfTest() {
  const problems = [];
  const rr = resolveRules({});
  const v100 = speedFromRadius(100, 1, rr);
  if (Math.abs(v100 - 20.37) > 0.05) problems.push(`the speed on a 100 ft curve came out ${v100.toFixed(2)} mph instead of 20.37 mph`);
  const ssd = [[25, 155], [45, 360]].filter(([v, d]) => stoppingSightDistance(v, rr) !== d);
  if (ssd.length) problems.push(`the stopping sight distance at ${ssd[0][0]} mph is not ${ssd[0][1]} ft`);
  const t0 = performance.now();
  const r = evaluate(defaultRoundabout(), {});
  const ms = performance.now() - t0;
  if (!r.ok) problems.push(`the default roundabout could not be built (${r.problems[0]})`);
  else {
    if (r.checks.length !== CHECKS.length || r.checks.some((c) => c.internalError)) problems.push('a check broke on the default roundabout');
    const v1 = r.legs.map((L) => L.V.V1).filter((v) => v !== null);
    if (v1.length !== r.legs.length || Math.max(...v1) - Math.min(...v1) > 0.5) problems.push('the four equal legs of the default roundabout gave different entry speeds');
    const again = evaluate(defaultRoundabout(), {});
    if (JSON.stringify(again.headline) !== JSON.stringify(r.headline)) problems.push('two runs on the same roundabout gave different answers');
  }
  return { ok: !problems.length, problems, ms };
}

export async function runSelfCheck(app) {
  const lines = [];
  const has = app.api.hasKey();
  const sc = has ? await app.api.selfcheck() : null;
  const server = (id) => (sc && sc.ok && sc.data ? sc.data.lines.find((l) => l.id === id) : null);
  const down = sc && sc.offline;

  // 1. The data service.
  if (!has) lines.push({ id: 'data', ok: false, title: 'Data service', text: NO_KEY });
  else if (down) lines.push({ id: 'data', ok: false, title: 'Data service', text: 'The First Pass server cannot be reached, so changes are not being saved. Check the internet connection. If it is working, tell the person who runs First Pass.' });
  else if (!sc.ok) lines.push({ id: 'data', ok: false, title: 'Data service', text: `The server answered with a problem: ${sc.error}` });
  else {
    const db = server('database'), us = server('users');
    const ok = !!(db && db.ok && (!us || us.ok));
    lines.push({ id: 'data', ok, title: 'Data service', text: ok ? `${db.text} Changes are saved as you make them.` : (db && !db.ok ? db.text : us.text) });
  }
  // 2. The connector.
  const cn = server('connector');
  lines.push(cn ? { id: 'connector', ok: cn.ok, title: 'Claude connector', text: cn.text }
    : { id: 'connector', ok: false, title: 'Claude connector', text: has ? 'Could not ask the server whether your connector link is set up. Try again when the data service answers.' : NO_KEY });
  // 3. The engine, on this page (and on the server when it answers).
  const eng = engineSelfTest();
  const se = server('engine');
  lines.push({ id: 'engine', ok: eng.ok && (!se || se.ok), title: 'Maths engine',
    text: eng.ok ? `The maths engine passes its self-test on this page (formula values, the default roundabout built and checked, the same answer twice) in ${eng.ms.toFixed(1)} ms.${se ? (se.ok ? ' The server\'s copy works too.' : ` On the server: ${se.text}`) : ''}`
      : `The maths engine failed its self-test: ${eng.problems.join('; ')}. Use Report a problem so it can be fixed.` });
  // 4. The export, built on this page (it needs no server).
  lines.push(exportLine(app));
  // 5. The aerial photo.
  const tl = server('tiles');
  const ph = app.store.get().photo;
  const pageOk = ph.state === 'on' || ph.state === 'loading';
  lines.push({ id: 'photo', ok: !!(tl && tl.ok && pageOk), title: 'Aerial photo',
    text: [tl ? tl.text : 'The photo service could not be asked (it needs the server).',
      pageOk ? 'The page places the photo under the drawing.' : `The page cannot place the photo yet: ${ph.why || 'the coordinate converter is not loaded'}. The drawing works without it.`].join(' ') });
  // 6. The public maps: ground and roads.
  const mp = server('maps');
  lines.push({ id: 'maps', ok: !!(mp && mp.ok), title: 'Public maps', text: mp ? mp.text : has ? 'Could not ask the server whether the public maps answer. Try again when the data service answers.' : NO_KEY });
  // 7. The longer work Claude asks this page for.
  lines.push(await jobsLine(app));
  // 8. The 3D view: shaded by the graphics card, or lines only.
  lines.push(view3Line(app));
  // 9. Speed on this machine.
  lines.push(speedLine(app));
  return lines;
}

/** The objects of the exports' self-test, about the default roundabout's center: a point, a 3D line, a flat closed shape
 * and the ground, one of each way the DXF writes an object. */
export function selfTestObjects(c = defaultRoundabout().center) {
  const at = (dx, dy, z) => ({ x: c.x + dx, y: c.y + dy, z });
  const raw = [
    { id: 'P1', kind: 'point', name: 'Test point', at: at(150, 150, 101.5) },
    { id: 'L1', kind: 'line', name: 'Test 3D line', points: [at(-200, -150, 98), at(-150, -140, 99), at(-100, -150, 100.5)] },
    { id: 'L2', kind: 'line', name: 'Test flat shape', closed: true, points: [at(160, 100, 102), at(200, 100, 102), at(200, 130, 102), at(160, 130, 102)] },
    { id: 'S1', kind: 'surface', name: 'Test ground', points: Array.from({ length: 49 }, (_, k) => { const i = (k % 7) - 3, j = Math.floor(k / 7) - 3; return at(130 * i, 130 * j, 100 + 2 * i - j + (i * j) / 4); }) },
  ];
  return raw.map((o) => {
    const v = validateObject(o);
    if (!v.ok) throw new Error(`the test drawing's ${o.id} is not valid (${v.problems[0]})`);
    return v.value;
  });
}

/** The exports' self-test: the default roundabout on the test ground, with its finished surface, and the test objects
 * written as DXF and as LandXML here, each read back by its export's own check, with the counts it found. */
export function exportSelfTest() {
  const t0 = performance.now();
  try {
    const objects = selfTestObjects(), r = evaluate(defaultRoundabout(), {}, { objects, grading: true });
    if (!r.ok) return { ok: false, problems: ['the default roundabout could not be built, so there was nothing to draw'], ms: 0 };
    const opts = { name: 'Check myself', epsg: 2226, option: { id: 'A', name: 'Option A' }, date: '2026-12-02', time: '12:00:00', objects }, finished = r.grading.mesh.tris.length / 3;
    const dxf = exportById('dxf'), landxml = exportById('landxml');
    const d = dxf.check(dxf.build(r, opts));
    const x = landxml.check(landxml.build(r, opts));
    const problems = [...d.problems, ...x.problems].map((p) => p.replace(/\.$/, '').toLowerCase());
    if (!d.counts.ARC || !d.counts.LWPOLYLINE) problems.push('the drawing came out without its arcs or outlines');
    if (d.counts.POINT !== 1 || !(d.counts.POLYLINE > 2) || d.counts['3DFACE'] !== 72 + finished) problems.push('the drawing came out without its point, 3D lines or surfaces');
    if (x.counts.surfaces !== 2 || x.counts.faces !== 72 + finished || x.counts.cogo !== 1 || x.counts.alignments !== 4) problems.push('the LandXML file came out without its surfaces, its point or the center lines of the legs');
    return { ok: !problems.length, problems, counts: d.counts, landxml: x.counts, ms: performance.now() - t0 };
  } catch (e) {
    return { ok: false, problems: [`writing it failed (${(e && e.message) || e})`], ms: performance.now() - t0 };
  }
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function exportLine(app) {
  const title = 'DXF and LandXML export';
  const t = exportSelfTest();
  if (!t.ok) return { id: 'export', ok: false, title, text: `The exports failed their self-test: ${t.problems.join('; ')}. Use Report a problem so it can be fixed.` };
  const n = t.counts, x = t.landxml;
  const opt = app.option(), answer = opt ? wholeAnswer(app, opt) : null;
  const [here, xml] = ['dxf', 'landxml'].map((f) => (opt ? buildExport(app, exportById(f), { answer }) : { ok: false, error: 'There is no option on screen.' }));
  const both = here.ok && xml.ok, name = opt ? opt.name : 'The option on screen';
  return {
    id: 'export', ok: true, title,
    text: `The exports work on this page: a test drawing made a well formed DXF drawing (${plural(n.LINE, 'line')}, ${plural(n.ARC, 'arc')}, ${plural(n.LWPOLYLINE, 'outline')} and paths, ${plural(n.POINT, 'point')}, ${plural(n.POLYLINE, '3D line')}, ${plural(n['3DFACE'], 'triangle')}) and a well formed LandXML file (${plural(x.surfaces, 'surface')}, ${plural(x.cogo, 'point')}, ${plural(x.alignments, 'center line')} with a profile) in ${t.ms.toFixed(1)} ms.`
      + (both ? ` ${name} can be saved as either too.` : [[here, 'a DXF drawing'], [xml, 'LandXML']].map(([r, what]) => (r.ok ? ` ${name} can be saved as ${what}.` : ` ${name} cannot be saved as ${what} yet: ${r.error}`)).join('')),
  };
}

/** What this page works out for Claude: whether it is listening, and a job of its own on the drawing on screen. */
export async function jobsLine(app) {
  const line = (ok, text) => ({ id: 'jobs', ok, title: 'Work for Claude', text });
  if (!app.api.hasKey()) return line(false, NO_KEY);
  const state = app.asks ? app.asks.state() : 'off';
  if (state === 'off') return line(false, 'This page is not listening for what Claude asks it to work out, such as truck turns, pictures and searches. Reload the page.');
  if (state === 'busy') return line(true, 'This page is working something out for Claude now, beside the drawing.');
  let ms;
  try { ms = await app.asks.test(app.project()); }
  catch (e) { return line(false, `This page could not do a test job of the kind Claude asks for: ${String((e && e.message) || e).replace(/\.$/, '')}. Reload the page, and use Report a problem if it happens again.`); }
  if (state === 'away') return line(false, 'This page can do the work Claude asks for, but the server is not answering, so nothing Claude asks can reach it. It tries again by itself.');
  return line(true, `Claude can have this page work out truck turns, grades, pictures and searches while First Pass is open: a test job took ${(ms / 1000).toFixed(1)} seconds, beside the drawing.`);
}

/** The 3D view's line: green when it draws shaded surfaces, red with what to do when it can draw lines only. */
export function view3Line(app) {
  const title = '3D view';
  const p = app.view3 && app.view3.probe ? app.view3.probe() : { kind: 'wire', note: '' };
  if (p.kind === 'gl') return { id: 'view3d', ok: true, title, text: 'The 3D view draws shaded surfaces here with the graphics card.' };
  const lost = /stopped drawing/.test(p.note || '');
  return {
    id: 'view3d', ok: false, title,
    text: lost
      ? 'The 3D view shows lines only, because the graphics card stopped drawing for this page. It comes back by itself when the card recovers, or reload the page.'
      : 'The 3D view shows lines only, because this browser cannot draw shaded 3D here. Everything else works. Turn on hardware acceleration in the browser settings, or use another browser.',
  };
}

function speedLine(app) {
  const round = app.round();
  const rules = app.store.get().project.rules;
  for (let i = 0; i < 3; i++) evaluate(round, rules);
  const times = [];
  for (let i = 0; i < 15; i++) { const t0 = performance.now(); evaluate(round, rules); times.push(performance.now() - t0); }
  const ev = percentiles(times);
  const m = app.meter.summary();
  const beside = app.evaluator.async();
  // A drag frame paints the whole model again, so the drawing is timed painting it from scratch, not from the quick frames
  // that only lay the cursor over a kept picture.
  // In the 3D view its own picture is timed the same way.
  const in3d = !!(app.view && app.view() === '3d' && app.view3);
  const bench = in3d ? app.view3.bench(15) : app.layers.bench ? app.layers.bench(15) : [];
  const draws = percentiles(bench.length ? bench : in3d ? app.view3.stats.draws.slice(-120) : app.layers.stats.draws.slice(-120));
  return speedVerdict({ frames: m.frames && m.frames.n > 10 ? m.frames : null, draw: draws, evaluate: ev, beside, view3: in3d });
}

/**
 * The speed line from what was measured: judged on the frames she saw while moving the drawing (90 percent within
 * FRAME_OK_MS); before she has moved it, on a frame's own work timed here (drawing from scratch, plus the maths when it
 * cannot run beside the page). Pure, for tests.
 */
export function speedVerdict({ frames = null, draw = null, evaluate: ev = null, beside = true, view3 = false }) {
  const mathsWords = ev ? ` Working out the shape takes ${ev.p50.toFixed(1)} ms${beside ? ', beside the page, so it does not hold up the drawing' : ''}.` : '';
  if (frames) {
    const ok = frames.p90 < FRAME_OK_MS;
    return {
      id: 'speed', ok, title: 'Speed on this machine',
      text: `While you moved the drawing${view3 ? ' in the 3D view' : ''}, 90 percent of frames came within ${Number(frames.p90).toFixed(1)} ms, and half within ${Number(frames.p50).toFixed(1)} ms. The drawing keeps up with your hand when 90 percent come within ${FRAME_OK_MS} ms.${mathsWords}`
        + (ok ? '' : ' That is slower than it should be: close other heavy tabs or programs, or use Report a problem with these numbers.'),
    };
  }
  const work = (draw ? draw.p90 : 0) + (beside || !ev ? 0 : ev.p90);
  const ok = work < FRAME_OK_MS;
  return {
    id: 'speed', ok, title: 'Speed on this machine',
    text: `Drawing a frame${view3 ? ' of the 3D view' : ''} takes about ${work.toFixed(1)} ms here, and the drawing keeps up with your hand when a frame takes under ${FRAME_OK_MS} ms.${mathsWords} Move or zoom the drawing for a few seconds, then run this again to measure the frames you see.`
      + (ok ? '' : ' That is slower than it should be: close other heavy tabs or programs, or use Report a problem with these numbers.'),
  };
}
