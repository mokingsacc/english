// Runs commands the way a CAD command line does. A line she enters is split into words (a space ends a word as Enter does): the first
// word names a command and the rest answer its prompts in turn, so "ICD 110" sets the diameter in one go. A prompt for an
// object or a leg takes the longest run of words that names one ("LEVEL Point 1 120": Point 1, then 120), so a name
// with a space is never cut and its last word never answers the next prompt (parser.js nameWords). A running
// command asks with ctx.number / point / text / keyword / leg / object; the answer comes from the command line, a click in
// the drawing, or a clicked option. A point prompt may carry a sketch ({ pts, closed }: the points a command has taken
// so far, drawn as a line while it asks, app/frame.js). Esc cancels ("*Cancel*"). Enter on an empty line repeats the last command.
// A transparent command (ZOOM, PAN, 3DORBIT, LAYER ...) started from a button, or typed with an apostrophe first ('Z), runs
// inside the waiting command: it asks its own questions, after ">>", and then that command asks again ("Resuming LINE
// command."). Esc ends only the one inside. transparent: 'word' lets it be typed without the apostrophe too (3D, PLAN),
// except at a text prompt.
// Type-ahead: a line typed while a command waits for the one before it to end (EXPORT sent by Space while U waits for the
// server) goes to that command's prompts, never runs as a command of its own. A command may name `follow` words (3D:
// Top, Front, Side, Corner, Fit): typed on the very next line after it ("3D", Space, "Top"), such a word runs it again
// with that word, unless the word answers the waiting prompt or names a command.
// A point prompt takes a click, a typed point (parser.js parsePoint), a distance alone (that far from the base point
// toward the cursor), an object snap for the next pick (END, MID, CEN ...) and a transparent point word ('BD, a bearing
// and a distance; point-words.js), which asks its own questions and hands its point to the prompt that waits.
// A number prompt with whole: true takes a count (min to max); decimals says how its default is shown.
// "Select objects:" (ctx.pickSet, pick-set.js) is a prompt of type 'set': clicks, windows and words add to the set or
// take away from it until Enter. A single pick that needs its place (TRIM, FILLET) is ctx.entity; with fence: true a line
// drawn across several objects answers it too. A point prompt with vector: true asks how far (a displacement): what she
// types is east, north and up from nothing, whatever was picked before.
// ctx.wait(promise, text) waits for something slow (a map service): the words stand at the prompt until it comes, Esc cancels the
// command there and then, and what she types meanwhile is kept for the questions after it.
//   const runner = createRunner({ commands, io, context });  runner.submit('ICD 110');  runner.run('ZOOM', ['E'])
// io = { echo(text, kind), prompt(spec | null), cursor?() -> the point under the cursor, as Ortho and Polar hold it, or
// null, relative?() -> whether a plain x,y is a step from the last point (Dynamic Input), snapOnce?(word) -> takes an
// object snap for the next pick, ended?() after each command }; context(base) adds the page's helpers to each ctx.

import { findCommand, words, formatPrompt, matchKeyword, parseNumber, parsePoint, parseAngle, parseBearing, nameWords } from './parser.js';
import { POINT_WORDS } from './point-words.js';
import { SNAP_MODES } from '../app/snaps.js';

const BAD_BEARING = 'Requires a valid bearing: degrees clockwise from north (89.4), or N89d24\'E.';
export class Cancel extends Error {
  constructor() { super('*Cancel*'); }
}

/** The object snaps she can type at a point prompt for the next pick, by the words the CAD original takes. */
export const SNAP_WORDS = { ...Object.fromEntries(SNAP_MODES.map((m) => [m.word, m.id])), ENDP: 'end', NODE: 'node', NON: 'none' };
const SNAP_ECHO = { ...Object.fromEntries(SNAP_MODES.map((m) => [m.id, m.echo])), none: 'non of' };
/** What "Select objects:" takes besides names and clicks. */
export const SET_WORDS = ['Window', 'Crossing', 'Last', 'Previous', 'ALL', 'Remove', 'Add', 'Undo'];
/** The questions a command can ask. */
const ASKS = ['number', 'point', 'text', 'keyword', 'leg', 'object', 'askSet', 'entity', 'angle', 'distance'];
const NAMED = { object: 'findObject', leg: 'findLeg', set: 'find', entity: 'find' };
const PLACED = /^(.+)@(-?\d*\.?\d+),(-?\d*\.?\d+)$/;

export function createRunner({ commands, io, context = (c) => c }) {
  let running = null;      // { cmd, promise }
  let waiting = null;      // { spec, resolve, reject, line }
  let wording = null;      // a transparent point word asking its questions ('BD): { dropped }
  let inside = null;       // a transparent command asking its own questions while `running` waits: { cmd, promise, dropped }
  let queue = [];          // words typed ahead for the prompts still to come
  let last = null;         // the last command name, for Enter and Repeat
  let starting = null;     // a command waiting for the one before it to end: { words typed meanwhile, cancelled }
  let follow = null;       // a command just typed that takes one more word on the next line (3D, then Top)
  let lastPoint = null;    // the last point given at any prompt, for @ where there is no base point
  const recent = [];       // recent answers she typed, for the right-click menu

  function lineOf(spec) {
    // As the CAD original shows a default: a length to four decimals, an angle as short as it is, a count whole.
    const decimals = spec.decimals ?? (spec.angle ? 'trim' : spec.whole ? 0 : spec.type === 'point' ? 4 : 2);
    return `${inside ? '>>' : ''}${formatPrompt({ text: spec.text, keywords: spec.keywords || [], def: spec.def ?? null, join: spec.join, decimals })}`;
  }
  /** The name of the command whose question is being asked. */
  const asking = () => (inside || running).cmd.name;

  /** The finder of a prompt that takes a name (an object, a leg, a set of them), else null. */
  const finderOf = (spec) => (NAMED[spec.type] && spec[NAMED[spec.type]] ? (s) => picked(spec, s) : null);
  /** What a name names at such a prompt, or null. The place it is picked at can follow it (L1@100,200), for a prompt that needs one. */
  function picked(spec, s) {
    const find = spec[NAMED[spec.type]], m = PLACED.exec(s), key = find(s) || (m ? find(m[1]) : null);
    return !key ? null : spec.type === 'entity' ? { key, at: m ? { x: Number(m[2]), y: Number(m[3]) } : null } : key;
  }
  /** The option she means: one the prompt shows, or one of the words it takes without showing. */
  const optionOf = (spec, s) => matchKeyword(spec.keywords || [], s) || matchKeyword(spec.hidden || [], s);

  /**
   * The next answer from the words typed ahead: one word, or the words of one name for an object or a leg prompt. When
   * the words name nothing there, all of them are the answer, so the refusal quotes what she typed and no word of it is
   * left to answer the next prompt.
   */
  function nextTyped(spec) {
    if (spec.rest) return queue.splice(0).join(' ');   // a place or a sentence: everything typed ahead is its answer
    const find = finderOf(spec);
    if (!find || optionOf(spec, queue[0])) return queue.shift();
    const k = nameWords(queue, find);
    if (k === 1 && !find(queue[0])) return queue.splice(0).join(' ');
    return queue.splice(0, k).join(' ');
  }

  /** Asks one prompt. Resolves with the answer, or rejects with Cancel. */
  function ask(spec) {
    if (!running) return Promise.reject(new Cancel());
    if (queue.length) {
      const typed = nextTyped(spec);
      const got = interpret(spec, typed);
      io.echo(`${lineOf(spec)} ${typed}`.trimEnd(), 'prompt');
      if (got.ok) return Promise.resolve(keep(spec, got.value));
      io.echo(got.error, 'error');
      queue = [];
    }
    return new Promise((resolve, reject) => {
      waiting = { spec, resolve, reject };
      io.prompt({ ...spec, command: asking(), line: lineOf(spec) });
    });
  }

  /** Waits for a promise with words at the prompt. It may come while a transparent command asks: it is then handed over when that ends. */
  function hold(promise, text) {
    if (!running) return Promise.reject(new Cancel());
    return new Promise((resolve, reject) => {
      const me = { spec: { type: 'wait', text, keywords: [] }, resolve, reject, over: null };
      const end = (fn) => (v) => { me.over = () => fn(v); if (waiting === me) finish(me); };
      waiting = me;
      io.prompt({ ...me.spec, command: asking(), line: text });
      promise.then(end(resolve), end(reject));
    });
  }
  function finish(w) { waiting = null; io.prompt(null); w.over(); }
  /** A prompt that stood aside for a transparent command or word asks again. */
  function resume(w) {
    waiting = w;
    if (w.over) { finish(w); return; }
    io.echo(`Resuming ${asking()} command.`, 'note');
    io.prompt({ ...w.spec, command: asking(), line: w.spec.type === 'wait' ? w.spec.text : lineOf(w.spec) });
  }

  /** The value of a prompt, remembered when it is a point. */
  function keep(spec, v) {
    if (spec.type === 'point' && !spec.vector && !inside && v && typeof v === 'object' && Number.isFinite(v.x)) lastPoint = { x: v.x, y: v.y, z: v.z };
    return v;
  }

  /** What a typed answer means for a prompt: { ok, value } or { ok: false, error }. */
  function interpret(spec, typed) {
    const s = String(typed ?? '').trim();
    if (s === '') {
      if (spec.def !== undefined && spec.def !== null) return { ok: true, value: spec.defValue !== undefined ? spec.defValue : spec.def };
      return { ok: true, value: null };
    }
    const kw = optionOf(spec, s);
    if (kw) return { ok: true, value: kw };
    if (spec.bearing || spec.band === 'bearing') {
      const b = parseBearing(s);
      if (b !== null) return { ok: true, value: b };
      if (spec.type === 'number') return { ok: false, error: BAD_BEARING };
    }
    if (spec.type === 'number') {
      const v = parseNumber(s);
      if (v === null) return { ok: false, error: spec.keywords && spec.keywords.length ? `Enter a number or one of the options in square brackets.` : 'Enter a number.' };
      if (spec.whole && (!Number.isInteger(v) || v < spec.min || v > spec.max)) return { ok: false, error: `Requires an integer between ${spec.min} and ${spec.max}.` };
      if (spec.min !== undefined && (v < spec.min || v > spec.max)) return { ok: false, error: `Enter a number from ${spec.min} to ${spec.max}${spec.unit ? ` ${spec.unit}` : ''}.` };
      return { ok: true, value: v };
    }
    if (spec.type === 'point') {
      const sc = spec.scale ? /^(\d*\.?\d+)\s*xp?$/i.exec(s) : null;
      if (sc && Number(sc[1]) > 0) return { ok: true, value: { scale: Number(sc[1]) } };
      if (spec.angle) { const a = parseAngle(s); if (a !== null) return { ok: true, value: a }; }
      const p = spec.vector ? parsePoint(s, { x: 0, y: 0, z: 0 }) : parsePoint(s, spec.base || lastPoint, { relative: !!spec.base && !!(io.relative && io.relative()) });
      if (p) return { ok: true, value: p };
      const v = parseNumber(s);
      if (v !== null && spec.allowNumber) return { ok: true, value: v };
      if (v !== null && spec.base) {
        // A distance alone: that far from the base point, the way the cursor shows.
        const c = io.cursor ? io.cursor() : null;
        const dx = c ? c.x - spec.base.x : 0, dy = c ? c.y - spec.base.y : 0, d = Math.hypot(dx, dy);
        if (d > 0) return { ok: true, value: { x: spec.base.x + (dx / d) * v, y: spec.base.y + (dy / d) * v, ...(Number.isFinite(spec.base.z) ? { z: spec.base.z } : {}) } };
        return { ok: false, error: 'Point the cursor the way to go, then type the distance, or type it as distance<angle.' };
      }
      return { ok: false, error: spec.band === 'bearing' ? BAD_BEARING : spec.angle ? 'Requires a valid angle, or a second point.' : 'Point or option keyword required. Click a point, or type x,y or @x,y or distance<angle.' };
    }
    if (spec.type === 'leg') {
      const id = spec.findLeg ? spec.findLeg(s) : null;
      if (id) return { ok: true, value: id };
      return { ok: false, error: `There is no leg called "${s}". Click a leg, or type its id or name.` };
    }
    if (spec.type === 'object') {
      const id = spec.findObject ? spec.findObject(s) : null;
      if (id) return { ok: true, value: id };
      return { ok: false, error: `There is no object called "${s}". Click an object, or type its id or name.` };
    }
    if (spec.type === 'set' || spec.type === 'entity') {
      const got = spec.find ? picked(spec, s) : null;
      if (got) return { ok: true, value: spec.type === 'set' ? { add: [got] } : got };
      const corner = spec.type === 'set' ? parsePoint(s, lastPoint) : null;
      if (corner) return { ok: true, value: { corner } };
      return { ok: false, error: `*Invalid selection* There is no object called "${s}". Click an object, or type its name${spec.type === 'set' ? `, or ${SET_WORDS.join(', ')}` : ''}.` };
    }
    if (spec.type === 'keyword') return { ok: false, error: 'Choose one of the options in square brackets.' };
    return { ok: true, value: s };
  }

  /** A word at a point prompt that is not its answer: an object snap for the next pick. True when it was one. */
  function snapWord(spec, s) {
    const mode = SNAP_WORDS[String(s || '').trim().replace(/^_/, '').toUpperCase()];
    if (!mode || spec.type !== 'point' || !io.snapOnce || matchKeyword(spec.keywords || [], s)) return false;
    io.echo(`${lineOf(spec)} _${SNAP_ECHO[mode]}`, 'prompt');
    io.prompt({ ...spec, command: asking(), line: `${lineOf(spec)} _${SNAP_ECHO[mode]}` });
    io.snapOnce(mode);   // after the prompt, which starts every pick afresh
    return true;
  }

  /** A transparent point word ('NE, 'BD, 'PN): its own prompts run, then its point answers the one that waits. */
  async function pointWord(def, typed) {
    const outer = waiting, me = { dropped: false };
    waiting = null;
    wording = me;
    queue = typed;
    let p = null;
    try {
      p = await def.run({ number: (q) => ask({ ...q, type: 'number' }), text: (q) => ask({ ...q, type: 'text' }), point: (q) => ask({ ...q, type: 'point' }), echo: (t, kind) => io.echo(t, kind),
        base: outer.spec.base || null, ...(outer.spec.points ? { points: outer.spec.points } : {}) });
    } catch (e) {
      if (!(e instanceof Cancel)) io.echo(e && e.message ? e.message : String(e), 'error');
      else io.echo('*Cancel*', 'cancel');
    }
    wording = null;
    if (!running) return;
    queue = [];
    if (me.dropped) { io.prompt(null); outer.reject(new Cancel()); return; }
    if (!p) { resume(outer); return; }
    io.prompt(null);
    outer.resolve(keep(outer.spec, p));
  }

  function answer(typed, { echoAs } = {}) {
    if (!waiting || waiting.spec.type === 'wait') return false;
    const w = waiting;
    const got = interpret(w.spec, typed);
    io.echo(`${lineOf(w.spec)} ${echoAs ?? typed}`.trimEnd(), 'prompt');
    // A bad answer asks again; the words typed after it are dropped, so none of them answers a later prompt.
    if (!got.ok) { queue = []; io.echo(got.error, 'error'); io.prompt({ ...w.spec, command: asking(), line: lineOf(w.spec) }); return true; }
    if (typed && String(typed).trim()) { recent.unshift(String(typed).trim()); recent.splice(8); }
    waiting = null;
    io.prompt(null);
    w.resolve(keep(w.spec, got.value));
    return true;
  }

  /** Answers the waiting prompt with a value picked in the drawing: its line goes to the history, with words after it. */
  function settle(words, value) {
    const w = waiting;
    waiting = null;
    io.prompt(null);
    if (words !== null) io.echo(`${lineOf(w.spec)} ${words}`.trimEnd(), 'prompt');
    w.resolve(keep(w.spec, value));
    return true;
  }

  /** What every command is handed: its name and words, and the questions it can ask. ends: what to do when it is over. */
  function baseOf(cmd, args, data, ends, typed = cmd.name) {
    return {
      name: cmd.name,
      /** Typed with a dash first ("-LAYER"): it then asks on the command line and opens no window. */
      noWindow: String(typed).replace(/^['_]+/, '').startsWith('-'),
      args: args.slice(),
      data,
      echo: (t, kind) => io.echo(t, kind),
      number: (spec) => ask({ ...spec, type: 'number' }),
      point: (spec) => ask({ ...spec, type: 'point' }),
      text: (spec) => ask({ ...spec, type: 'text' }),
      keyword: (spec) => ask({ ...spec, type: 'keyword' }),
      leg: (spec) => ask({ ...spec, type: 'leg' }),
      object: (spec) => ask({ ...spec, type: 'object' }),
      /** "Select objects:", one answer at a time; commands ask through ctx.pickSet. */
      askSet: (spec) => ask({ ...spec, type: 'set', hidden: SET_WORDS }),
      /** One object and where it was picked: { key, at: { x, y } | null, shift }, an option, or null for Enter. */
      entity: (spec) => ask({ ...spec, type: 'entity' }),
      /** An angle in degrees counterclockwise from east: typed, or the way from base to a point. An option or null as asked. */
      async angle({ base: from, ...spec }) {
        const v = await ask({ ...spec, base: from, type: 'point', angle: true, band: spec.band || 'angle' });
        return v && typeof v === 'object' ? (Math.atan2(v.y - from.y, v.x - from.x) * 180) / Math.PI : v;
      },
      /** A length: typed, or the distance between two points she picks (from base when there is one). */
      async distance({ base: from = null, second = 'Specify second point', ...spec }) {
        const v = await ask({ ...spec, base: from, type: 'point', allowNumber: true, ...(from ? { band: 'line' } : {}) });
        if (!v || typeof v !== 'object') return v;
        if (from) return Math.hypot(v.x - from.x, v.y - from.y);
        const to = await ask({ text: second, type: 'point', base: v, band: 'line' });
        return to && typeof to === 'object' ? Math.hypot(to.x - v.x, to.y - v.y) : null;
      },
      moreTyped: () => queue.length > 0,
      wait: hold,
      /** Runs when the command ends, however it ends. */
      onEnd: (fn) => ends.push(fn),
    };
  }

  /**
   * Runs a command by its name or an alias. word may also be a command object that is on no list (the grips' STRETCH):
   * it runs without its name on the command line and is not what Enter repeats. data: handed to it as ctx.data.
   */
  async function run(word, args = [], data = null) {
    follow = null;
    const own = word && typeof word === 'object';
    const cmd = own ? word : findCommand(commands, word);
    if (!cmd) {
      io.echo(`Unknown command "${String(word).toUpperCase()}". Press F1 for help.`, 'error');
      return false;
    }
    if (running && cmd.transparent) return runInside(cmd, args, data, own ? cmd.name : word);
    if (running) cancel({ all: true });
    // A command started while another winds down waits for it, so prompts never mix; what she types meanwhile is kept
    // for its prompts (starting.words), and Esc meanwhile means it does not start.
    if (running && running.promise) {
      const me = { words: [], cancelled: false };
      starting = me;
      try { await running.promise; } catch { /* cancelled */ }
      if (starting === me) starting = null;
      if (me.cancelled) return false;
      args = [...args, ...me.words];
    }
    if (!own) io.echo(`Command: ${cmd.name}`, 'command');
    if (!own && !cmd.noRepeat) last = cmd.name;
    queue = args.slice();
    const ends = [];
    const ctx = context(baseOf(cmd, args, data, ends, own ? cmd.name : word));
    const me = { cmd, promise: null };
    running = me;
    me.promise = (async () => {
      try {
        await cmd.run(ctx);
      } catch (e) {
        if (e instanceof Cancel) io.echo('*Cancel*', 'cancel');
        else { io.echo(e && e.message ? e.message : String(e), 'error'); console.error(e); }
      } finally {
        if (running === me) { running = null; waiting = null; queue = []; io.prompt(null); }
        for (const fn of ends) fn();
        if (io.ended) io.ended(cmd.name);
      }
    })();
    await me.promise;
    return true;
  }

  /**
   * A transparent command typed or clicked while another command runs: its questions come first, after ">>", then the
   * waiting prompt is asked again ("Resuming LINE command."). One at a time: another one ends the one before it.
   */
  async function runInside(cmd, args = [], data = null, typed = cmd.name) {
    while (inside) { const was = inside; cancel(); await was.promise; }
    if (!running) return run(cmd.name, args, data);
    const host = running, outer = waiting, me = { cmd, promise: null, dropped: false }, ends = [];
    waiting = null;
    queue = args.slice();
    io.echo(`${cmd.name}, while ${host.cmd.name} waits`, 'command');
    const base = baseOf(cmd, args, data, ends, typed);
    // Between two of its prompts (it is waiting for the server) the other command may ask at any moment, so nothing else can.
    if (outer) inside = me;
    else for (const q of ASKS) base[q] = () => Promise.reject(new Error(`${cmd.name} cannot ask a question while ${host.cmd.name} is busy.`));
    me.promise = (async () => {
      try { await cmd.run(context({ ...base, transparent: true })); } catch (e) {
        if (e instanceof Cancel) io.echo('*Cancel*', 'cancel');
        else io.echo(e && e.message ? e.message : String(e), 'error');
      }
      for (const fn of ends) fn();
      if (!outer) return;
      inside = null;
      queue = [];
      if (me.dropped) { io.prompt(null); outer.reject(new Cancel()); return; }
      resume(outer);
    })();
    await me.promise;
    return true;
  }

  /** The transparent command a line typed at a prompt names ('Z, '3D or 3D), unless its first word answers the prompt. */
  function insideOf(spec, ws) {
    const first = String(ws[0] || '');
    const quoted = first.startsWith("'");
    const cmd = findCommand(commands, quoted ? first.slice(1) : first);
    if (!cmd || !cmd.transparent) return null;
    if (!quoted && (cmd.transparent !== 'word' || spec.type === 'text' || matchKeyword(spec.keywords || [], first))) return null;
    return cmd;
  }

  /** Ends the command that asks: a transparent one only (the one it is inside goes on), or, with all, both. */
  function cancel({ all = false } = {}) {
    queue = [];
    follow = null;
    if (all) for (const x of [inside, wording]) if (x) x.dropped = true;
    if (starting) { starting.cancelled = true; starting = null; }
    if (waiting) {
      const w = waiting;
      waiting = null;
      io.prompt(null);
      w.reject(new Cancel());
      return true;
    }
    return false;
  }

  /** Whether a word typed on the line after a command with `follow` words is one of them for that command. */
  function follows(f, ws) {
    if (!f || ws.length !== 1 || !matchKeyword(f.follow || [], ws[0]) || findCommand(commands, ws[0])) return false;
    return !(waiting && (waiting.spec.type === 'text' || matchKeyword(waiting.spec.keywords || [], ws[0])));
  }
  /** After a typed command alone on its line, its `follow` words are taken on the next line. */
  const armFollow = (cmd, ws) => { follow = cmd && cmd.follow && ws.length === 1 ? cmd : null; };

  /** A line from the command line (Enter, or a space at the end of a word). */
  function submit(line) {
    const f = follow;
    follow = null;
    const ws = words(line);
    if (follows(f, ws)) {
      if (running && f.transparent) runInside(f, ws);
      else run(f.name, ws);
      return true;
    }
    if (waiting) {
      if (waiting.spec.type === 'point' && ws.length) {
        const def = POINT_WORDS[ws[0].replace(/^['_]+/, '').toUpperCase()];
        if (def && (def.plain || ws[0].startsWith("'"))) { pointWord(def, ws.slice(1)); return true; }
        if (ws.length === 1 && snapWord(waiting.spec, ws[0])) return true;
      }
      const other = insideOf(waiting.spec, ws);
      if (other) { runInside(other, ws.slice(1), null, ws[0]); armFollow(other, ws); return true; }
      if (waiting.spec.type === 'wait') { queue.push(...ws); if (ws.length) io.echo(line, 'note'); return true; }
      if (waiting.spec.type === 'text') return answer(line);
      if (!ws.length) return answer('');
      queue = ws;
      const first = nextTyped(waiting.spec);
      return answer(first);
    }
    // Typed ahead of a command that has not started yet: its words (an empty line is Enter at its first prompt).
    if (starting) { starting.words.push(...(ws.length ? ws : [''])); return true; }
    if (!ws.length) {
      if (last) run(last);
      return true;
    }
    run(ws[0], ws.slice(1));
    armFollow(findCommand(commands, ws[0]), ws);
    return true;
  }

  return {
    run, submit, cancel, answer,
    /**
     * A point picked in the drawing answers a point prompt. As in the CAD original its coordinates are not written after
     * the prompt; a snapped point keeps its place and its elevation as they are ({ x, y, z }). picked tells it from a
     * typed one, whose elevation she gave herself.
     */
    pick(point) {
      if (!waiting || waiting.spec.type !== 'point') return false;
      return settle('', { x: point.x, y: point.y, ...(Number.isFinite(point.z) ? { z: point.z } : {}), picked: true });
    },
    /** What she clicked, or caught in a window, at "Select objects:" ({ keys, remove, how }); pick-set.js says what was found. */
    pickSet(keys, { remove = false, region = null } = {}) {
      if (!waiting || waiting.spec.type !== 'set') return false;
      return settle(null, { [remove ? 'remove' : 'add']: keys, picked: true, ...(region ? { region } : {}) });
    },
    /** One object clicked where a command needs the place too. */
    pickEntity(key, at, shift = false) {
      if (!waiting || waiting.spec.type !== 'entity') return false;
      return settle('', { key, at, shift });
    },
    /** A line drawn across the objects a command works on one at a time (TRIM, EXTEND): the path, in drawing coordinates. */
    pickFence(path, shift = false) {
      if (!waiting || waiting.spec.type !== 'entity' || !waiting.spec.fence) return false;
      return settle('', { fence: path, shift });
    },
    /** A leg clicked in the drawing answers a leg prompt. */
    pickLeg(id, name) {
      if (!waiting || waiting.spec.type !== 'leg') return false;
      return settle(name || id, id);
    },
    /** An object clicked in the drawing answers an object prompt. */
    pickObject(id, name) {
      if (!waiting || waiting.spec.type !== 'object') return false;
      return settle(name || id, id);
    },
    waiting: () => (waiting ? waiting.spec : null),
    running: () => (running ? running.cmd.name : null),
    last: () => last,
    recent: () => recent.slice(),
  };
}
