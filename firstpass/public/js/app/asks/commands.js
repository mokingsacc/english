// Commands typed from the chat, run as she would type them on a copy of the drawing with nothing shown (app/unseen.js). Her
// own page is not touched: what the commands changed comes back as ops, and the connector makes them one step of hers to
// undo. All of it or none: the first line that goes wrong, or a question left without an answer, and nothing is changed.
//   args: { option, lines: ['OFFSET 5 L1 100,200', ''] }     '' is Enter
//   -> { said: [what the command line shows], parts: [[op]], words: [what each change is called], wrong: null | { line, why } }
import { createUnseen } from '../unseen.js';
import { changeParts } from '../ops.js';
import { COMMANDS } from '../../commands/index.js';
import { findCommand, words } from '../../commands/parser.js';

const SCREEN = 'it only changes what she sees on her own screen';
/** The commands that open a window, take or save a file, or change her screen: why each is not run from here, or what does it instead. */
const ELSEWHERE = {
  NEW: 'new_project starts one', OPEN: 'name the project in each call', SITE: 'set_site does that', SITEDATA: 'site_from_maps does that', EXPORT: 'export_link gives the links that save files', EXPORTPOINTS: 'export_link gives the links that save files',
  CHECK: 'get_option with full gives every check', TRUCKTURNS: 'get_option with full gives every truck turn', IMPACT: 'impact gives that report', COMPARE: 'compare_options does that', LIMITS: 'change_settings sets them',
  SETTINGS: 'change_settings sets them', FINDDESIGN: 'find_design does that', U: 'undo takes back a change', REDO: 'undo puts back what an undo took', PLOT: 'she prints from her page, with PLOT', CREATEPROFILEVIEW: 'get_objects gives an alignment with its profile',
  ...Object.fromEntries(['IMPORT', 'LANDXMLIN', 'IMPORTPOINTS', 'DXFIN', 'XATTACH', 'XREF', 'NCOPY'].map((n) => [n, 'it takes a file from her computer, so she runs it on her page'])),
  ...Object.fromEntries(['MTEXT', 'TEXTEDIT', 'QSELECT', 'DSETTINGS', 'OSNAP', 'LAYER', 'SELECT', 'SELECTSIMILAR', 'COPYCLIP', 'COPYBASE', 'CUTCLIP', 'PASTECLIP', 'PASTEORIG'].map((n) => [n, 'it needs her screen'])),
  ...Object.fromEntries(['TOOLSPACE', 'PROPERTIES', 'PANORAMA', 'LAYOFF', 'LAYON', 'LAYISO', 'LAYUNISO', 'SHOW', 'GEOMAP', 'ZOOM', 'PAN', '3D', '3DORBIT', 'VSCURRENT', 'PERSPECTIVE', 'OBJECTVIEWER', 'COMPASS', 'NAVBAR', 'CLEANSCREENON', 'CLEANSCREENOFF',
    'PLAN', 'REGEN', 'DRIVE', 'HELP', 'QSAVE', 'CHECKMYSELF', 'REPORT'].map((n) => [n, SCREEN])),
};
/** The commands a chat can run, as typed, for the tool that offers them. */
export const RUNNABLE = COMMANDS.filter((c) => !c.hidden && !ELSEWHERE[c.name]);
const MOST_SAID = 160, LONGEST = 400;

export async function commands({ project, args }, { ms = 25000 } = {}) {
  const said = [], end = Date.now() + ms;
  let wrong = null, asked = null;
  const page = createUnseen({
    project, optionId: args.option || null,
    echo: (text, kind) => { for (const t of String(text).split('\n')) said.push(t.slice(0, LONGEST)); if (kind === 'error' && !wrong) wrong = { why: String(text) }; },
    prompt: (s) => { asked = s ? s.line : null; },
  });
  await page.start();
  said.length = 0;
  for (const [i, line] of args.lines.entries()) {
    const first = words(line)[0], cmd = !page.runner.running() && first ? findCommand(COMMANDS, first) : null;
    if (cmd && ELSEWHERE[cmd.name]) wrong = { why: `${cmd.name} is not run from here: ${ELSEWHERE[cmd.name]}.` };
    else if (!page.runner.running() && !first) continue;   // Enter with nothing running would run the last command again
    else {
      page.runner.submit(line);
      if (!(await page.settled(Math.max(0, end - Date.now()))) && !wrong) wrong = { why: 'That took too long, so it was stopped.' };
    }
    if (wrong) { wrong = { line: i + 1, typed: line, ...wrong }; break; }
  }
  if (!wrong && page.runner.running()) wrong = { line: args.lines.length, typed: args.lines[args.lines.length - 1], why: `${page.runner.running()} still asks: "${asked}" Give its answer on the next line, or "" (Enter) where that ends it.` };
  const made = wrong ? [] : page.app.sync.made();
  if (said.length > MOST_SAID) said.splice(MOST_SAID / 2, said.length - MOST_SAID, `(${said.length - MOST_SAID} lines left out)`);
  return { said, parts: changeParts(project, made.map((m) => m.ops)), words: made.map((m) => m.words), wrong };
}
