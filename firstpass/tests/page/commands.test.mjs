// The command line and the commands registry: AutoCAD style words and prompts, the runner (typed-ahead answers, Esc,
// Enter repeats, unknown commands), and the registry's promises: unique names and aliases, every ribbon button on a
// real tab with a real icon, the quick access toolbar in order, plain words in every description.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shortcutOf, matchKeyword, parseNumber, parsePoint, formatPrompt, findCommand, suggest, words, nameMatch, nameGoesOn, nameWords } from '../../public/js/commands/parser.js';
import { createRunner } from '../../public/js/commands/runner.js';
import { COMMANDS, ribbonEntries } from '../../public/js/commands/index.js';
import { TABS, entriesOf } from '../../public/js/ui/ribbon.js';
import { ICONS } from '../../public/icons/icons.js';
import site, { parseLatLon } from '../../public/js/commands/site.js';
import newProject from '../../public/js/commands/new.js';
import { op, applyOps } from '../../public/js/app/ops.js';
import { sampleProject } from '../../public/js/app/sample.js';

test('option keywords match by their capital letters or by the word', () => {
  assert.equal(shortcutOf('eXit'), 'X');
  assert.equal(shortcutOf('pHoto'), 'H');
  const kws = ['Extents', 'Window', 'Object', 'Previous'];
  assert.equal(matchKeyword(kws, 'e'), 'Extents');
  assert.equal(matchKeyword(kws, 'WIN'), 'Window');
  assert.equal(matchKeyword(kws, 'previous'), 'Previous');
  assert.equal(matchKeyword(kws, 'z'), null);
  assert.equal(matchKeyword(['Curbs', 'pHoto', 'Paths'], 'h'), 'pHoto');
});

test('numbers and points are read as she types them', () => {
  assert.equal(parseNumber('110'), 110);
  assert.equal(parseNumber(' 110.5 ft'), 110.5);
  assert.equal(parseNumber("110'"), 110);
  assert.equal(parseNumber('-3'), -3);
  assert.equal(parseNumber('abc'), null);
  assert.deepEqual(parsePoint('6636071.5,1976790.3'), { x: 6636071.5, y: 1976790.3 });
  assert.deepEqual(parsePoint('@10,-5', { x: 100, y: 200 }), { x: 110, y: 195 });
  assert.equal(parsePoint('@10,-5'), null);
  assert.equal(parsePoint('10'), null);
  assert.deepEqual(words('  ICD   110 '), ['ICD', '110']);
});

test('names are found by id or whole name in any case, or by the one name that starts so, never cut inside a number', () => {
  const items = [{ id: 'P1', name: 'Point 1' }, { id: 'P10', name: 'Point 10' }, { id: 'S1', name: 'Existing  ground' }, { id: 'L2', name: 'Edge' }];
  assert.equal(nameMatch(items, 'p10'), 'P10');
  assert.equal(nameMatch(items, 'point 1'), 'P1', 'the whole name, not the start of Point 10');
  assert.equal(nameMatch(items, ' POINT   10 '), 'P10');
  assert.equal(nameMatch(items, 'existing ground'), 'S1', 'spaces count once');
  assert.equal(nameMatch(items, 'exist'), 'S1');
  assert.equal(nameMatch(items, 'Point'), null, 'two names start so');
  assert.equal(nameMatch([{ id: 'P10', name: 'Point 10' }], 'Point 1'), null, 'a start never ends inside a number');
  assert.equal(nameMatch([{ id: 'P10', name: 'Point 10' }], 'Point'), 'P10');
  assert.equal(nameMatch(items, ''), null);
  assert.equal(nameMatch([], 'x'), null);
  // A space typed after "Point" goes on with the name; after "Point 1" or an id it ends the answer.
  assert.equal(nameGoesOn(['Point 1', 'Edge'], 'point'), true);
  assert.equal(nameGoesOn(['Point 1', 'Edge'], 'Point 1'), false);
  assert.equal(nameGoesOn(['Point 1', 'Edge'], 'S1'), false);
  assert.equal(nameGoesOn(['Point 1'], ''), false);
  // The longest run of words that names one thing; else one word.
  const find = (t) => nameMatch(items, t);
  assert.equal(nameWords(['Point', '1', '120'], find), 2);
  assert.equal(nameWords(['S1', '104'], find), 1);
  assert.equal(nameWords(['Existing', 'ground', 'E', '100'], find), 2);
  assert.equal(nameWords(['nothing', 'here'], find), 1);
  assert.equal(nameWords([], find), 0);
});

test('prompts read like the CAD original', () => {
  assert.equal(formatPrompt({ text: 'Specify inscribed circle diameter', def: 130 }), 'Specify inscribed circle diameter <130.00>:');
  assert.equal(formatPrompt({ text: 'Specify corner of window, or', join: ' ', keywords: ['Extents', 'Window'], def: 'Extents' }),
    'Specify corner of window, or [Extents/Window] <Extents>:');
  assert.equal(formatPrompt({ text: 'Select a leg' }), 'Select a leg:');
});

test('commands are found by name or alias in any case, and autocomplete puts the exact word first', () => {
  assert.equal(findCommand(COMMANDS, 'icd').name, 'ICD');
  assert.equal(findCommand(COMMANDS, 'z').name, 'ZOOM');
  assert.equal(findCommand(COMMANDS, 'e').name, 'ERASE');
  assert.equal(findCommand(COMMANDS, 'nothing'), null);
  const s = suggest(COMMANDS, 'z');
  assert.equal(s[0].name, 'ZOOM');
  assert.equal(s[0].via, 'Z');
  assert.ok(suggest(COMMANDS, 'pro').some((x) => x.name === 'PROPERTIES'));
  assert.deepEqual(suggest(COMMANDS, 'icd 1'), []);
});

// A runner with one test command that asks for a number then a keyword, and records what it got.
function harness() {
  const lines = [], prompts = [], got = [];
  const cmd = {
    name: 'TRY', aliases: ['T'], description: 'A test command.',
    async run(ctx) {
      const n = await ctx.number({ text: 'Specify size', def: 5, min: 1, max: 9, unit: 'ft' });
      const k = await ctx.keyword({ text: 'Choose', join: ' ', keywords: ['Yes', 'No'], def: 'No' });
      got.push([n, k]);
    },
  };
  const runner = createRunner({ commands: [cmd], io: { echo: (t, kind) => lines.push([kind, t]), prompt: (s) => prompts.push(s) } });
  return { runner, lines, prompts, got };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('a line with the answers typed ahead runs the whole command, as "ICD 110" does', async () => {
  const h = harness();
  await h.runner.run('TRY', ['7', 'y']);
  assert.deepEqual(h.got, [[7, 'Yes']]);
  assert.deepEqual(h.lines.map((l) => l[1]), ['Command: TRY', 'Specify size <5.00>: 7', 'Choose [Yes/No] <No>: y']);
});

test('prompts wait for an answer; Enter takes the default; a bad answer asks again', async () => {
  const h = harness();
  const done = h.runner.run('t');
  await tick();
  assert.equal(h.runner.waiting().type, 'number');
  h.runner.submit('12');
  assert.match(h.lines.at(-1)[1], /^Enter a number from 1 to 9 ft\.$/);
  assert.equal(h.runner.waiting().type, 'number');
  h.runner.submit('');
  await tick();
  assert.equal(h.runner.waiting().type, 'keyword');
  h.runner.answer('Yes');
  await done;
  assert.deepEqual(h.got, [[5, 'Yes']]);
  assert.equal(h.runner.running(), null);
});

test('Esc cancels the running command; Enter on an empty line repeats the last one', async () => {
  const h = harness();
  const done = h.runner.run('TRY');
  await tick();
  assert.ok(h.runner.cancel());
  await done;
  assert.equal(h.lines.at(-1)[1], '*Cancel*');
  assert.deepEqual(h.got, []);
  assert.equal(h.runner.last(), 'TRY');
  h.runner.submit('');
  await tick();
  assert.equal(h.runner.running(), 'TRY');
  h.runner.cancel();
});

test('a transparent command (3D, PLAN) runs while another waits, which then asks again; Enter still repeats the other', async () => {
  const lines = [], prompts = [], views = [], got = [];
  const ask = {
    name: 'ASK', aliases: [], description: 'A test command.',
    async run(ctx) { got.push(await ctx.number({ text: 'Specify size', def: 5 })); got.push(await ctx.text({ text: 'Type a name' })); },
  };
  const view = { name: 'VIEWX', aliases: ['VX'], description: 'A test view command.', transparent: 'word', noRepeat: true, async run(ctx) { views.push(ctx.args.slice()); } };
  const runner = createRunner({ commands: [ask, view], io: { echo: (t, kind) => lines.push([kind, t]), prompt: (s) => prompts.push(s) } });
  const done = runner.run('ASK');
  await tick();
  runner.submit('vx Top');
  await tick();
  assert.deepEqual(views, [['Top']]);
  assert.equal(runner.running(), 'ASK');
  assert.deepEqual(lines.slice(-2), [['command', 'VIEWX, while ASK waits'], ['note', 'Resuming ASK command.']]);
  assert.equal(prompts.at(-1).line, 'Specify size <5.00>:');
  // A button runs it the same way.
  await runner.run('VIEWX');
  assert.equal(runner.waiting().type, 'number');
  runner.submit('7');
  await tick();
  // At a text prompt the word is the answer; with an apostrophe it is the command.
  runner.submit("'VIEWX");
  await tick();
  assert.equal(views.length, 3);
  assert.equal(runner.waiting().type, 'text');
  runner.submit('VIEWX');
  await done;
  assert.deepEqual(got, [7, 'VIEWX']);
  assert.equal(runner.last(), 'ASK');
  // Alone it runs as any command, and is not the one Enter repeats.
  await runner.run('VIEWX', ['Side']);
  assert.deepEqual(views.at(-1), ['Side']);
  assert.equal(runner.last(), 'ASK');
});

test('"3D Top" typed with its space: the word after 3D picks the view, alone or while another command waits', async () => {
  // The command line sends "3D" on Space (Space ends a word as Enter does) and then "Top" on Enter, as two lines.
  const lines = [], prompts = [], views = [], got = [];
  const ask = { name: 'ASK', aliases: [], description: 'A test command.', async run(ctx) { got.push(await ctx.point({ text: 'Specify a point', keywords: ['Undo'] })); } };
  const top = { name: 'TOPPER', aliases: [], description: 'A command whose name starts like a view word.', async run() { got.push('TOPPER ran'); } };
  const view = { name: 'VIEWX', aliases: ['VX'], description: 'A test view command.', transparent: 'word', noRepeat: true, follow: ['Top', 'Front', 'Side', 'Corner', 'Fit'], async run(ctx) { views.push(ctx.args.slice()); } };
  const runner = createRunner({ commands: [ask, top, view], io: { echo: (t, kind) => lines.push([kind, t]), prompt: (s) => prompts.push(s) } });
  runner.submit('VIEWX');
  await tick();
  runner.submit('Top');
  await tick();
  assert.deepEqual(views, [[], ['Top']]);
  assert.ok(!lines.some(([k]) => k === 'error'), JSON.stringify(lines));
  // Only the very next line: a view word later is a command again (here unknown).
  runner.submit('Front');
  await tick();
  assert.deepEqual(views.length, 2);
  assert.match(lines.at(-1)[1], /^Unknown command "FRONT"/);
  // While ASK waits at a point prompt: "VX" runs beside it, and "Side" picks the view instead of answering the point.
  const done = runner.run('ASK');
  await tick();
  runner.submit('VX');
  await tick();
  runner.submit('Side');
  await tick();
  assert.deepEqual(views.at(-1), ['Side']);
  assert.equal(runner.waiting().type, 'point', 'ASK still waits');
  assert.ok(!lines.some(([k, t]) => k === 'error' && /Pick a point/.test(t)), 'the word did not answer the point prompt');
  // A word that answers the waiting prompt's own options answers it; a command's name runs the command.
  runner.submit('VX');
  await tick();
  runner.submit('Undo');
  await done;
  assert.deepEqual(got, ['Undo']);
  runner.submit('VIEWX');
  await tick();
  runner.submit('TOPPER');
  await tick();
  assert.equal(got.at(-1), 'TOPPER ran');
  // Esc in between forgets the word.
  runner.submit('VIEWX');
  await tick();
  runner.cancel();
  runner.submit('Corner');
  await tick();
  assert.match(lines.at(-1)[1], /^Unknown command "CORNER"/);
});

test('a transparent command with questions of its own runs inside the other: ">>" before its prompts, then the other asks again', async () => {
  const lines = [], prompts = [], got = [], views = [];
  const line = { name: 'LINEX', aliases: ['LX'], description: 'A test line.', async run(ctx) { for (let i = 0; i < 2; i++) got.push(await ctx.point({ text: 'Specify next point', base: { x: 0, y: 0 } })); } };
  const zoom = {
    name: 'ZOOMX', aliases: ['ZX'], description: 'A test zoom.', transparent: true,
    async run(ctx) { const a = await ctx.point({ text: 'Specify corner of window', keywords: ['All'] }); views.push(a === 'All' ? a : [a, await ctx.point({ text: 'Specify opposite corner', base: a })]); },
  };
  const quick = { name: 'PLANX', aliases: [], description: 'A test plan.', transparent: 'word', async run() { views.push('plan'); } };
  const other = { name: 'OTHERX', aliases: [], description: 'Another command.', async run(ctx) { got.push(await ctx.text({ text: 'Other' })); } };
  const runner = createRunner({ commands: [line, zoom, quick, other], io: { echo: (t, kind) => lines.push([kind, t]), prompt: (s) => prompts.push(s) } });
  const done = runner.run('LINEX');
  await tick();
  // Without the apostrophe its short name is not taken for a command: it is an answer, and a wrong one.
  runner.submit('ZX');
  await tick();
  assert.equal(lines.at(-1)[0], 'error');
  assert.equal(runner.waiting().text, 'Specify next point');
  runner.submit("'ZX");
  await tick();
  assert.equal(prompts.at(-1).line, '>>Specify corner of window or [All]:');
  assert.equal(prompts.at(-1).command, 'ZOOMX');
  assert.equal(runner.running(), 'LINEX', 'the line still runs');
  runner.pick({ x: 1, y: 2 });
  await tick();
  assert.equal(prompts.at(-1).line, '>>Specify opposite corner:');
  runner.submit('5,6');
  await tick(); await tick();
  assert.deepEqual(views, [[{ x: 1, y: 2, picked: true }, { x: 5, y: 6 }]]);
  assert.deepEqual(lines.at(-1), ['note', 'Resuming LINEX command.']);
  assert.equal(prompts.at(-1).line, 'Specify next point:');
  assert.deepEqual(got, [], 'none of it answered the line');
  // Esc ends only the one inside; a button starts another one in its place, and the line goes on after it.
  runner.run('ZOOMX');
  await tick();
  runner.cancel();
  await tick(); await tick();
  assert.equal(runner.waiting().text, 'Specify next point');
  runner.run('ZOOMX');
  await tick();
  runner.run('PLANX');
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(views.at(-1), 'plan');
  assert.equal(runner.waiting().text, 'Specify next point');
  runner.submit('3,4');
  await tick();
  assert.deepEqual(got, [{ x: 3, y: 4 }]);
  // Another command that is not transparent ends both.
  runner.run('ZOOMX');
  await tick();
  runner.run('OTHERX');
  await done;
  for (let i = 0; i < 4; i++) await tick();
  assert.equal(runner.running(), 'OTHERX');
  assert.equal(runner.waiting().text, 'Other');
  runner.submit('x');
  await tick();
  assert.deepEqual(got.at(-1), 'x');
  assert.equal(runner.last(), 'OTHERX');
});

test('another command started while a point word asks (\'BD) ends the word and the command it helps', async () => {
  const got = [], prompts = [];
  const line = { name: 'LINEX', aliases: [], description: 'A test line.', async run(ctx) { got.push(await ctx.point({ text: 'Specify next point', base: { x: 0, y: 0 } })); } };
  const other = { name: 'OTHERX', aliases: [], description: 'Another command.', async run(ctx) { got.push(await ctx.text({ text: 'Other' })); } };
  const runner = createRunner({ commands: [line, other], io: { echo: () => {}, prompt: (s) => prompts.push(s) } });
  const done = runner.run('LINEX');
  await tick();
  runner.submit("'BD");
  await tick();
  assert.equal(runner.waiting().type !== 'point', true, 'the word asks');
  runner.run('OTHERX');
  await done;
  for (let i = 0; i < 4; i++) await tick();
  assert.equal(runner.waiting().text, 'Other');
  assert.deepEqual(got, []);
});

test('typed ahead while a command winds down: the words go to the next command, never run as a command', async () => {
  // The review's case: U waits for the server; EXPORT is sent by Space and waits for U to end; "DXF" and Enter come before
  // EXPORT asks. They answer EXPORT's question, as the CAD original keeps type-ahead.
  const lines = [], got = [];
  let finish;
  const slow = { name: 'U', aliases: [], description: 'A test undo.', async run(ctx) { await new Promise((r) => { finish = r; }); ctx.echo('Undid it.', 'done'); } };
  const exp = { name: 'EXPORT', aliases: [], description: 'A test export.', async run(ctx) { got.push(await ctx.keyword({ text: 'Enter a file type', join: ' ', keywords: ['DXF', 'landXML'], def: 'DXF' })); } };
  const runner = createRunner({ commands: [slow, exp], io: { echo: (t, kind) => lines.push([kind, t]), prompt: () => {} } });
  const u = runner.run('U');
  await tick();
  runner.submit('EXPORT');
  await tick();
  runner.submit('XML');
  await tick();
  assert.ok(!lines.some(([k]) => k === 'error'), JSON.stringify(lines));
  finish();
  await u;
  for (let i = 0; i < 5; i++) await tick();
  assert.deepEqual(got, ['landXML']);
  assert.deepEqual(lines.map((l) => l[1]), ['Command: U', 'Undid it.', 'Command: EXPORT', 'Enter a file type [DXF/landXML] <DXF>: XML']);
  // An empty line typed ahead is Enter at the prompt: it takes the default.
  const u2 = runner.run('U');
  await tick();
  runner.submit('EXPORT');
  runner.submit('');
  finish();
  await u2;
  for (let i = 0; i < 5; i++) await tick();
  assert.deepEqual(got, ['landXML', 'DXF']);
  // Esc while it waits to start: it does not start.
  const u3 = runner.run('U');
  await tick();
  runner.submit('EXPORT');
  runner.cancel();
  finish();
  await u3;
  for (let i = 0; i < 5; i++) await tick();
  assert.deepEqual(got, ['landXML', 'DXF']);
  assert.equal(runner.running(), null);
});

test('3D and PLAN are transparent, kept out of Enter, on the View tab (design.md)', () => {
  for (const w of ['3D', '3DO', '3DORBIT', 'PLAN']) assert.ok(findCommand(COMMANDS, w), w);
  for (const name of ['3D', 'PLAN']) {
    const c = findCommand(COMMANDS, name);
    assert.equal(c.transparent, 'word');
    assert.equal(c.noRepeat, true);
    assert.ok(ribbonEntries().some((e) => e.command === name && e.tab === 'view' && e.panel === 'Views'));
  }
});

test('an unknown command says so in plain words', async () => {
  const h = harness();
  assert.equal(await h.runner.run('XYZ'), false);
  assert.deepEqual(h.lines.at(-1), ['error', 'Unknown command "XYZ". Press F1 for help.']);
});

test('every command has a unique name and aliases, a description in plain words, and a run', () => {
  const seen = new Set();
  for (const c of COMMANDS) {
    for (const w of [c.name, ...(c.aliases || [])]) {
      assert.ok(!seen.has(w), `${w} is used twice`);
      assert.equal(w, w.toUpperCase(), `${w} is not in capitals`);
      seen.add(w);
    }
    assert.equal(typeof c.run, 'function', c.name);
    assert.ok(c.description && c.description.length > 10, `${c.name} has no description`);
    assert.doesNotMatch(c.description, /->|=>|[<>|~^]/, `${c.name} description has a symbol`);
  }
});

test('every ribbon button is on a tab that exists, with an icon that exists, and runs a command', () => {
  const tabs = new Map(TABS.map((t) => [t.id, t]));
  const entries = ribbonEntries();
  assert.ok(entries.length > 20);
  for (const e of entries) {
    assert.ok(tabs.has(e.tab), `${e.command} names tab ${e.tab}`);
    assert.ok(ICONS[e.icon], `${e.command} names icon ${e.icon}`);
    assert.ok(COMMANDS.some((c) => c.name === e.command));
    assert.ok(e.label && e.panel, `${e.command} needs a label and a panel`);
    for (const f of e.flyout || []) assert.ok(ICONS[f.icon], `${e.command} flyout icon ${f.icon}`);
  }
  // Each listed panel has at least one button, so no empty panel is drawn.
  for (const t of TABS) for (const p of t.panels) assert.ok(entriesOf(t, entries).some((e) => e.panel === p), `${t.id} panel ${p} is empty`);
  for (const id of ['home', 'roundabout', 'analyze', 'output', 'manage']) assert.ok(tabs.has(id));
});

test('the quick access toolbar has new, open, save, plot, undo, redo and export in that order', () => {
  const qat = COMMANDS.filter((c) => c.qat).sort((a, b) => a.qat - b.qat).map((c) => c.name);
  assert.deepEqual(qat, ['NEW', 'OPEN', 'QSAVE', 'PLOT', 'U', 'REDO', 'EXPORT']);
});

test('right-click menu entries name a scope the menu knows (one for each scope, or several under one submenu that say what each does)', () => {
  for (const c of COMMANDS) {
    const list = Array.isArray(c.menu) ? c.menu : c.menu ? [c.menu] : [];
    for (const m of list) assert.ok(['any', 'round', 'leg', 'object'].includes(m.when) && m.label, c.name);
    const alone = list.filter((m) => !m.group);
    assert.equal(new Set(alone.map((m) => m.when)).size, alone.length, `${c.name} names a scope twice`);
    const grouped = list.filter((m) => m.group && list.filter((x) => x.group === m.group && x.when === m.when).length > 1);
    assert.ok(grouped.every((m) => m.args), `${c.name} has entries of one submenu that do the same`);
    assert.equal(new Set(list.map((m) => `${m.when}/${m.label}`)).size, list.length, `${c.name} says the same words twice`);
  }
});

test('the design.md command words all exist', () => {
  for (const w of ['ICD', 'MOVE', 'LEG', 'ZOOM', 'U', 'OPTION', 'EXPORT', 'CHECK', 'ERASE', 'PAN', 'REDO', 'PROPERTIES', 'LAYER', 'COMPARE', 'HELP']) {
    assert.ok(findCommand(COMMANDS, w), w);
  }
});

test('every icon is an SVG fragment drawn on the 32 grid with no outside files or text', () => {
  for (const [name, svg] of Object.entries(ICONS)) {
    assert.equal(typeof svg, 'string', name);
    assert.doesNotMatch(svg, /<text|href=|url\(/i, name);
  }
});

test('a site is read as Google Maps copies it, and in degrees, minutes and seconds', () => {
  assert.deepEqual(parseLatLon('34.0522, -118.2437'), { lat: 34.0522, lon: -118.2437 });
  assert.deepEqual(parseLatLon('34.0522,-118.2437'), { lat: 34.0522, lon: -118.2437 });
  assert.deepEqual(parseLatLon('34.0522 -118.2437'), { lat: 34.0522, lon: -118.2437 });
  assert.deepEqual(parseLatLon('34.0522° N, 118.2437° W'), { lat: 34.0522, lon: -118.2437 });
  assert.deepEqual(parseLatLon('118.2437 W 34.0522 N'), { lat: 34.0522, lon: -118.2437 });
  const dms = parseLatLon('34°03\'08.0"N 118°14\'37.3"W');
  assert.ok(Math.abs(dms.lat - 34.0522) < 1e-4 && Math.abs(dms.lon + 118.2437) < 1e-4);
  assert.deepEqual(parseLatLon('34.0522,'), { lat: 34.0522 });
  for (const bad of ['', 'downtown', '1, 2, 3']) assert.equal(parseLatLon(bad), null, bad);
});

// SITE and NEW run on a page stand-in: the ops applied as the page applies them, the view and the server recorded.
function page({ mode = 'local', api = {} } = {}) {
  const lines = [], views = [], made = [];
  let project = { ...sampleProject(), id: mode === 'server' ? 'p_1' : null, seq: 0 };
  const context = (base) => {
    const ctx = {
      ...base, op,
      project: () => project,
      option: () => project.options[0],
      round: () => project.options[0].round,
      change(ops, summary, { quiet = false } = {}) {
        try { project = applyOps(project, ops); } catch (e) { base.echo(e.message, 'error'); return { ok: false, error: e.message }; }
        if (!quiet) base.echo(summary || 'changed', 'done');
        return { ok: true, summary };
      },
      view: { window: (a, b) => views.push([a, b]) },
      app: {
        sync: { mode: () => mode, settle: async () => {}, holds: () => false, resetLocal: () => { project = { ...sampleProject(), id: null, seq: 0 }; } },
        zoomFirst: () => views.push('first'),
        api: { ...api, createProject: async (body) => { made.push(body); return { ok: true, data: { project: { id: 'p_2', name: body.name, epsg: body.site ? 2229 : 2226, site: body.site || null } } }; } },
        openProject: async () => ({ ok: true }),
      },
    };
    return ctx;
  };
  const runner = createRunner({ commands: [site, newProject], io: { echo: (t, kind) => lines.push([kind, t]), prompt: () => {} }, context });
  return { runner, lines, views, made, project: () => project };
}

test('SITE (LOCATE): pasted after the command, the drawing goes to Los Angeles in zone 5 and the view follows', async () => {
  const h = page();
  await h.runner.run('LOCATE', ['34.0522,', '-118.2437']);
  assert.equal(h.project().epsg, 2229);
  assert.deepEqual(h.project().site, { lat: 34.0522, lon: -118.2437 });
  assert.equal(h.views.length, 1);
  const [a, b] = h.views[0];
  const c = h.project().options[0].round.center;
  assert.ok(a.x < c.x && c.x < b.x && a.y < c.y && c.y < b.y, 'the view frames the roundabout at its new place');
  assert.ok(findCommand(COMMANDS, 'SITE') && findCommand(COMMANDS, 'LOCATE'));
  assert.ok(ribbonEntries().some((e) => e.command === 'SITE' && e.tab === 'insert' && e.panel === 'Location'));
});

test('SITE says why a place cannot be used and asks again; Enter keeps the site', async () => {
  const h = page();
  const typed = async (...lines) => { for (const t of lines) { h.runner.submit(t); await new Promise((r) => setTimeout(r, 0)); } };
  await typed('SITE', '36.1699,-115.1398', 'nowhere', '37.7749,-122.4194');
  assert.ok(h.lines.some(([k, t]) => k === 'error' && /^36\.1699, -115\.1398 is outside California\./.test(t)));
  assert.ok(h.lines.some(([k, t]) => k === 'error' && /as Google Maps copies them/.test(t)));
  assert.equal(h.project().epsg, 2227);
  const before = JSON.stringify(h.project());
  await h.runner.run('SITE', ['']);
  assert.equal(JSON.stringify(h.project()), before);
});

test('SITE looks up an address or two roads that cross, says what it found, and asks which when there are two', async () => {
  const asked = [], places = {
    'e valley pkwy & n ash st, escondido': [{ lat: 33.130471, lon: -117.067041, name: 'E Valley Pkwy and N Ash St', city: 'Escondido' }],
    'lake wohlford rd & valley center rd': [{ lat: 33.1536, lon: -117.0344, name: 'Lake Wohlford Rd and Valley Center Rd', city: 'Escondido' }, { lat: 33.2332, lon: -117.0131, name: 'Lake Wohlford Rd and Valley Center Rd', city: 'Valley Center' }],
  };
  const api = { hasKey: () => true, findPlace: async (w) => { asked.push(w); const p = places[w.toLowerCase()]; return p ? { ok: true, data: { places: p } } : { ok: false, status: 404, error: 'No place of that name was found in California.' }; } };
  const h = page({ api });
  const typed = async (...lines) => { for (const t of lines) { h.runner.submit(t); await new Promise((r) => setTimeout(r, 0)); } };
  // The whole of a place typed after the command is one answer, spaces and all.
  await typed('SITE E Valley Pkwy & N Ash St, Escondido');
  assert.deepEqual(asked, ['E Valley Pkwy & N Ash St, Escondido']);
  assert.deepEqual(h.project().site, { lat: 33.130471, lon: -117.067041 });
  assert.equal(h.project().epsg, 2230);
  assert.ok(h.lines.some(([, t]) => t === 'Found E Valley Pkwy and N Ash St, Escondido: 33.130471, -117.067041.'));
  await typed('SITE', 'Lake Wohlford Rd & Valley Center Rd');
  assert.ok(h.lines.some(([, t]) => /^2 {2}Lake Wohlford Rd and Valley Center Rd, Valley Center {2}\(33\.2332, -117\.0131, 5\.6 miles north of 1\)$/.test(t)));
  await typed('2');
  assert.deepEqual(h.project().site, { lat: 33.2332, lon: -117.0131 });
  // Not found: it says so and asks again; Esc leaves the site as it was.
  await typed('SITE', '12 Nowhere Rd, Escondido');
  assert.ok(h.lines.some(([k, t]) => k === 'error' && t === 'No place of that name was found in California.'));
  h.runner.cancel();
  assert.deepEqual(h.project().site, { lat: 33.2332, lon: -117.0131 });
});

test('SITE without a First Pass link says a name cannot be looked up, and how to give the numbers', async () => {
  const h = page({ api: { hasKey: () => false } });
  h.runner.submit('SITE');
  await new Promise((r) => setTimeout(r, 0));
  h.runner.submit('E Valley Pkwy & N Ash St, Escondido');
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(h.lines.some(([k, t]) => k === 'error' && /needs your First Pass link\. Enter the latitude and longitude as Google Maps copies them/.test(t)));
  h.runner.cancel();
});

test('NEW asks for the site after the name: Enter keeps the sample, a place in California is sent to the server', async () => {
  const s = page({ mode: 'server' });
  await s.runner.run('NEW', ['Elm', '']);
  assert.deepEqual(s.made, [{ sample: true, name: 'Elm' }]);
  await s.runner.run('NEW', ['Downtown', '34.0522,-118.2437']);
  assert.deepEqual(s.made[1], { sample: true, name: 'Downtown', site: { lat: 34.0522, lon: -118.2437 } });
  assert.match(s.lines.at(-2)[1], /^Made and opened the project "Downtown" at 34\.0522, -118\.2437 in California zone 5 \(EPSG 2229\)\.$/);
  assert.equal(s.lines.at(-1)[1], 'SITEDATA brings in the ground and the roads there.');
  // With no server, the fresh sample is placed on the page.
  const l = page();
  await l.runner.run('NEW', ['37.7749, -122.4194']);
  assert.equal(l.project().epsg, 2227);
  assert.match(l.lines.at(-1)[1], /^A fresh sample is open in California zone 3 \(EPSG 2227\)\./);
  const k = page();
  await k.runner.run('NEW', ['']);
  assert.equal(k.project().epsg, 2226);
  assert.deepEqual(k.views, ['first']);
});
