// Runs commands the way a CAD command line does. A line she enters is split into words (a space ends a word as Enter does): the first
// word names a command and the rest answer its prompts in turn, so "ICD 110" sets the diameter in one go. A prompt for an
// object or a leg takes the longest run of words that names one ("LEVEL Point 1 120": Point 1, then 120), so a name
// with a space is never cut and its last word never answers the next prompt (parser.js nameWords). A running
// command asks with ctx.number / point / text / keyword / leg / object; the answer comes from the command line, a click in
// the drawing, or a clicked option. A point prompt may carry a sketch ({ pts, closed }: the points a command has taken
// so far, drawn as a line while it asks, app/frame.js). Esc cancels ("*Cancel*"). Enter on an empty line repeats the last command.
// A transparent command (3D, PLAN) typed at a prompt, or started from a button, runs beside the waiting command, which
// then asks again; at a text prompt it is typed with an apostrophe first ('PLAN).
// Type-ahead: a line typed while a command waits for the one before it to end (EXPORT sent by Space while U waits for the
// server) goes to that command's prompts, never runs as a command of its own. A command may name `follow` words (3D:
// Top, Front, Side, Corner, Fit): typed on the very next line after it ("3D", Space, "Top"), such a word runs it again
// with that word, unless the word answers the waiting prompt or names a command.
//   const runner = createRunner({ commands, io, context });  runner.submit('ICD 110');  runner.run('ZOOM', ['E'])
// io = { echo(text, kind), prompt(spec | null) }; context(base) adds the page's helpers to each command's ctx.

import { findCommand, words, formatPrompt, matchKeyword, parseNumber, parsePoint, nameWords } from './parser.js';

export class Cancel extends Error {
  constructor() { super('*Cancel*'); }
}

export function createRunner({ commands, io, context = (c) => c }) {
  let running = null;      // { cmd, promise }
  let waiting = null;      // { spec, resolve, reject, line }
  let queue = [];          // words typed ahead for the prompts still to come
  let last = null;         // the last command name, for Enter and Repeat
  let starting = null;     // a command waiting for the one before it to end: { words typed meanwhile, cancelled }
  let follow = null;       // a command just typed that takes one more word on the next line (3D, then Top)
  const recent = [];       // recent answers she typed, for the right-click menu

  function lineOf(spec) {
    return formatPrompt({ text: spec.text, keywords: spec.keywords || [], def: spec.def ?? null, join: spec.join });
  }

  /** The finder of a prompt that takes a name (an object or a leg), else null. */
  const finderOf = (spec) => (spec.type === 'object' ? spec.findObject : spec.type === 'leg' ? spec.findLeg : null);

  /**
   * The next answer from the words typed ahead: one word, or the words of one name for an object or a leg prompt. When
   * the words name nothing there, all of them are the answer, so the refusal quotes what she typed and no word of it is
   * left to answer the next prompt.
   */
  function nextTyped(spec) {
    const find = finderOf(spec);
    if (!find || matchKeyword(spec.keywords || [], queue[0])) return queue.shift();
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
      io.echo(`${lineOf(spec)} ${typed}`, 'prompt');
      if (got.ok) return Promise.resolve(got.value);
      io.echo(got.error, 'error');
      queue = [];
    }
    return new Promise((resolve, reject) => {
      waiting = { spec, resolve, reject };
      io.prompt({ ...spec, command: running.cmd.name, line: lineOf(spec) });
    });
  }

  /** What a typed answer means for a prompt: { ok, value } or { ok: false, error }. */
  function interpret(spec, typed) {
    const s = String(typed ?? '').trim();
    if (s === '') {
      if (spec.def !== undefined && spec.def !== null) return { ok: true, value: spec.defValue !== undefined ? spec.defValue : spec.def };
      return { ok: true, value: null };
    }
    const kw = matchKeyword(spec.keywords || [], s);
    if (kw) return { ok: true, value: kw };
    if (spec.type === 'number') {
      const v = parseNumber(s);
      if (v === null) return { ok: false, error: spec.keywords && spec.keywords.length ? `Enter a number or one of the options in square brackets.` : 'Enter a number.' };
      if (spec.min !== undefined && (v < spec.min || v > spec.max)) return { ok: false, error: `Enter a number from ${spec.min} to ${spec.max}${spec.unit ? ` ${spec.unit}` : ''}.` };
      return { ok: true, value: v };
    }
    if (spec.type === 'point') {
      const sc = spec.scale ? /^(\d*\.?\d+)\s*xp?$/i.exec(s) : null;
      if (sc && Number(sc[1]) > 0) return { ok: true, value: { scale: Number(sc[1]) } };
      const p = parsePoint(s, spec.base);
      if (p) return { ok: true, value: p };
      const v = spec.allowNumber ? parseNumber(s) : null;
      if (v !== null) return { ok: true, value: v };
      return { ok: false, error: 'Pick a point in the drawing, or type easting,northing (or @east,north from the last point).' };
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
    if (spec.type === 'keyword') return { ok: false, error: 'Choose one of the options in square brackets.' };
    return { ok: true, value: s };
  }

  function answer(typed, { echoAs } = {}) {
    if (!waiting) return false;
    const w = waiting;
    const got = interpret(w.spec, typed);
    io.echo(`${lineOf(w.spec)} ${echoAs ?? typed}`, 'prompt');
    // A bad answer asks again; the words typed after it are dropped, so none of them answers a later prompt.
    if (!got.ok) { queue = []; io.echo(got.error, 'error'); io.prompt({ ...w.spec, command: running.cmd.name, line: lineOf(w.spec) }); return true; }
    if (typed && String(typed).trim()) { recent.unshift(String(typed).trim()); recent.splice(8); }
    waiting = null;
    io.prompt(null);
    w.resolve(got.value);
    return true;
  }

  /** Answers the waiting prompt with a value picked in the drawing (echoed as words). */
  function settle(words, value) {
    const w = waiting;
    waiting = null;
    io.prompt(null);
    io.echo(`${lineOf(w.spec)} ${words}`, 'prompt');
    w.resolve(value);
    return true;
  }

  async function run(word, args = []) {
    follow = null;
    const cmd = findCommand(commands, word);
    if (!cmd) {
      io.echo(`Unknown command "${String(word).toUpperCase()}". Press F1 for help.`, 'error');
      return false;
    }
    if (running && cmd.transparent) return runBeside(cmd, args);
    if (running) cancel();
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
    io.echo(`Command: ${cmd.name}`, 'command');
    if (!cmd.noRepeat) last = cmd.name;
    queue = args.slice();
    const base = {
      name: cmd.name,
      args: args.slice(),
      echo: (t, kind) => io.echo(t, kind),
      number: (spec) => ask({ ...spec, type: 'number' }),
      point: (spec) => ask({ ...spec, type: 'point' }),
      text: (spec) => ask({ ...spec, type: 'text' }),
      keyword: (spec) => ask({ ...spec, type: 'keyword' }),
      leg: (spec) => ask({ ...spec, type: 'leg' }),
      object: (spec) => ask({ ...spec, type: 'object' }),
      moreTyped: () => queue.length > 0,
    };
    const ctx = context(base);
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
      }
    })();
    await me.promise;
    return true;
  }

  /**
   * A transparent command (3D, PLAN) typed or clicked while another command runs: it runs beside it without asking
   * anything, and the waiting prompt is asked again ("Resuming LINE command."). Its words come in ctx.args.
   */
  async function runBeside(cmd, args) {
    const host = running;
    io.echo(`${cmd.name}, while ${host.cmd.name} waits`, 'command');
    const refuse = () => Promise.reject(new Error(`${cmd.name} cannot ask a question while ${host.cmd.name} waits.`));
    const ctx = context({ name: cmd.name, args: args.slice(), transparent: true, echo: (t, kind) => io.echo(t, kind), number: refuse, point: refuse, text: refuse, keyword: refuse, leg: refuse, object: refuse, moreTyped: () => false });
    try { await cmd.run(ctx); } catch (e) { io.echo(e && e.message ? e.message : String(e), 'error'); }
    if (running === host && waiting) {
      io.echo(`Resuming ${host.cmd.name} command.`, 'note');
      io.prompt({ ...waiting.spec, command: host.cmd.name, line: lineOf(waiting.spec) });
    }
    return true;
  }

  /** The transparent command a line typed at a prompt names ('3D or 3D), unless its first word answers the prompt. */
  function besideOf(spec, ws) {
    const first = String(ws[0] || '');
    const quoted = first.startsWith("'");
    const cmd = findCommand(commands, quoted ? first.slice(1) : first);
    if (!cmd || !cmd.transparent) return null;
    if (!quoted && (spec.type === 'text' || matchKeyword(spec.keywords || [], first))) return null;
    return cmd;
  }

  function cancel() {
    queue = [];
    follow = null;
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
      if (running && f.transparent) runBeside(f, ws);
      else run(f.name, ws);
      return true;
    }
    if (waiting) {
      const beside = besideOf(waiting.spec, ws);
      if (beside) { runBeside(beside, ws.slice(1)); armFollow(beside, ws); return true; }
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
     * A point picked in the drawing answers a point prompt, to the hundredth of a foot; exact (a snap to an object's
     * point) keeps it as it is, its level too ({ x, y, z }), so a line drawn from a surveyed point starts on it.
     */
    pick(point, label, exact = false) {
      if (!waiting || waiting.spec.type !== 'point') return false;
      if (!exact) return answer(`${point.x.toFixed(2)},${point.y.toFixed(2)}`, { echoAs: label || `${point.x.toFixed(2)},${point.y.toFixed(2)}` });
      return settle(`${label || 'point'} at ${point.x},${point.y}`, { x: point.x, y: point.y, ...(Number.isFinite(point.z) ? { z: point.z } : {}) });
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
