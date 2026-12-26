// EXPORT: saves the option on screen as a file, built here in the browser by the exports registry (public/js/engine/export/),
// so it works with no server and nothing of hers leaves the page. It asks which file: DXF, the roundabout with every
// object (points, lines, surfaces) and its finished surface, in state plane feet; or XML, the finished surface and her own
// surfaces, points and the legs' center lines with their profiles, as LandXML; or P, her points and the roundabout's layout
// points as a point file (EXPORTPOINTS also asks which of them and in what order). Each is named <project>-<option>. Enter
// takes DXF. Each format's option is its keyword (its ending in capitals unless the part names one): "landXML" for
// LandXML, so XML (its capitals, the CAD way) and LANDXML, the ribbon button's name, both answer, in any case. The
// ribbon's DXF and LandXML buttons answer the question for her. Every file goes through its export's check before it is
// handed to the browser: a file that fails it is not saved, and she reads one plain line instead. The file is marked in US
// survey feet unless Settings, DXF units, says international feet (kept on this computer); the line it echoes says which,
// the zone, and how to bring it in, and any note the writer gave (a line drawn without its levels) follows it on its own
// line. EXPORT waits for the whole answer, its finished surface and truck turns too. The drawing goes out as it is on
// screen: her layers that are off arrive turned off, and while the truck layers are on the turns on show go with it.
// The link #p=<project>&o=<option>&do=export-<format> (the format's id or ending: export-dxf, export-landxml or
// export-xml) runs it once the option is open, with the file type answered (exportLinkAnswers, used by app/main.js).
import { evaluate } from '../engine/evaluate.js';
import { EXPORTS, exportById, fileNameFor } from '../engine/export/index.js';
import { shownTurns } from '../engine/roundabout/turn-shapes.js';
import { objectsOf } from '../engine/objects.js';
import { POINT_ORDERS } from '../engine/export/points.js';
import { listing } from '../engine/format.js';
import { linesOf } from '../app/evaluator.js';
import { TRUCK_LAYERS } from '../draw/layer-view.js';
import { zoneNumber } from '../app/sample.js';
import { prefs } from '../app/prefs.js';

/** The units the file is marked in, from Settings on this computer: 'survey' (the default) or 'international'. */
export function exportUnits() {
  return prefs.get('dxf.units', 'survey') === 'international' ? 'international' : 'survey';
}

/** The line EXPORT echoes: the file, its units and zone, and how to bring it in at its true place. */
export function savedLine(file, epsg, units = 'survey', how = 'Insert it at 0,0 with scale 1.') {
  const z = zoneNumber(epsg);
  const where = z ? `California zone ${z} (EPSG ${epsg})` : `EPSG ${epsg}`;
  const unitWords = units === 'international' ? 'with its units set to feet' : 'in US survey feet';
  return `Saved ${file} ${unitWords}, ${where}. ${how}`;
}

const pad = (n) => String(n).padStart(2, '0');

/** Today in her own time zone, as YYYY-MM-DD (the date the drawing's note gives). */
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The time now in her own time zone, as HH:MM:SS (the LandXML header's time). */
export function localTime(d = new Date()) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** A format's option at the file type question: its keyword ("landXML": XML in capitals is what she types, and the
 * whole word works too), or its ending in capitals; and what she types of it. */
export const keywordOf = (format) => format.keyword || format.ext.toUpperCase();
const typedOf = (format) => keywordOf(format).replace(/[^A-Z]/g, '');

/** The question EXPORT asks, from the registry: "Enter a file type, DXF for the DXF drawing, XML for the ... or P for the ..." */
export const formatPromptText = () => `Enter a file type, ${listing(EXPORTS.map((e) => `${typedOf(e)} for the ${e.label}`), 'or')}`;

/** Whether the truck turns are on the drawing. */
const trucksShown = (app) => { const lv = app.layerView(); return TRUCK_LAYERS.some((n) => lv.on(n)); };

/** An option worked out whole, its finished surface and truck turns too, on the page itself. */
export function wholeAnswer(app, opt) {
  const result = app.evaluateOption(opt), project = app.project();
  if (!result.ok || (result.grading && result.trucks)) return result;
  return evaluate(opt.round, project.rules || {}, { objects: linesOf(project), trucks: true, grading: true });
}

/**
 * The file for the option on screen in one export's format: { ok, file, text, mime, units, counts, notes } or
 * { ok: false, error } in plain words. The file is checked with its export's own check, and refused when it fails.
 * notes are the writer's plain sentences about the file (a line drawn without its levels), most often none. answer: the
 * option worked out whole, when it is known; what it lacks is worked out here. more: what only this format takes.
 */
export function buildExport(app, format = exportById('dxf'), { units = exportUnits(), now = new Date(), answer = null, more = {} } = {}) {
  const project = app.project(), opt = app.option();
  if (!project || !opt) return { ok: false, error: 'There is no option on screen to export.' };
  let text;
  const notes = [];
  try {
    const result = answer && (!answer.ok || (answer.grading && answer.trucks)) ? answer : wholeAnswer(app, opt);
    text = format.build(result, {
      name: project.name, epsg: project.epsg, option: { id: opt.id, name: opt.name },
      date: localDate(now), time: localTime(now), units, objects: objectsOf(project), layers: project.layers, notes,
      off: app.store.get().layersOff, trucks: trucksShown(app) ? shownTurns(result, app.store.get().turns) : null, ...more,
    });
  } catch (e) {
    return { ok: false, error: e && e.refused ? e.message : `The ${format.label} could not be written (${(e && e.message) || e}). Use Report a problem so it can be fixed.` };
  }
  const check = format.check(text);
  if (!check.ok) return { ok: false, error: `The ${format.label} failed its own check, so it was not saved. ${check.problems[0]} Use Report a problem so it can be fixed.` };
  return { ok: true, text, mime: format.mime, file: fileNameFor(format, project.name, opt.id), units, counts: check.counts, notes };
}

/** The export a word names: a format's keyword, ending or id, in any case (DXF, XML, landXML, LANDXML). Null for none. */
export function exportByWord(word) {
  const w = String(word ?? '').trim().toLowerCase();
  if (!w) return null;
  return EXPORTS.find((e) => keywordOf(e).toLowerCase() === w || e.ext === w || e.id === w) || null;
}

/** The answers a page link's do=export-<format> gives EXPORT: [the file type] for a format named by its id or its
 * ending ('export-dxf', 'export-landxml', 'export-xml'); [] for a format there is not, so she is asked; null when the
 * link asks for no export. */
export function exportLinkAnswers(doWord) {
  const m = /^export-([a-z0-9]{1,16})$/i.exec(String(doWord || ''));
  if (!m) return null;
  const w = m[1].toLowerCase();
  const format = EXPORTS.find((e) => e.id === w || e.ext === w);
  return format ? [typedOf(format)] : [];
}

/** Hands the text to the browser as a file to save. */
export function download(text, file, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = file;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Works the design out whole, makes the file, checks it and hands it over; the lines she reads say what was saved. */
async function save(ctx, format, more = {}, how = format.how) {
  const project = ctx.project(), option = ctx.option();
  let answer = null;
  if (project && option) {
    const design = [option.round, project.rules, linesOf(project)], quick = ctx.app.evaluator.full(...design);
    if (quick.ok && !quick.grading) ctx.echo('Working out the finished surface and the truck turns...', 'note');
    answer = await ctx.app.evaluator.whole(...design);
  }
  const r = buildExport(ctx.app, format, { answer, more });
  if (!r.ok) { ctx.echo(`Not exported: ${r.error}`, 'error'); return; }
  download(r.text, r.file, r.mime);
  ctx.echo(savedLine(r.file, ctx.project().epsg, r.units, how || 'Insert it at 0,0 with scale 1.'), 'done');
  for (const note of r.notes || []) ctx.echo(note, 'note');
}

const WHICH = { All: 'all', Layout: 'layout', Mine: 'mine' };
const pointsOut = {
  name: 'EXPORTPOINTS',
  aliases: ['EXPPOINTS'],
  description: 'Saves points as a text file: your own, and the layout points of the roundabout with their elevations.',
  ribbon: [{ tab: 'output', panel: 'Export', label: 'Points', icon: 'exportPoints', size: 'large' }],
  menu: { when: 'object', kinds: ['point'], label: 'Export Points...' },
  async run(ctx) {
    const own = ctx.objects().some((o) => o.kind === 'point');
    const which = own ? await ctx.keyword({ text: 'Points to export', keywords: Object.keys(WHICH), def: 'All' }) : 'Layout';
    if (!which) return;
    const format = await ctx.keyword({ text: 'Point file format', keywords: POINT_ORDERS, def: POINT_ORDERS[0] });
    if (!format) return;
    await save(ctx, exportById('points'), { points: { which: WHICH[which], format } }, `Import it as points from a file, in the format ${format} (comma delimited).`);
  },
};

const exportFile = {
  name: 'EXPORT',
  aliases: ['EXP'],
  description: 'Saves the option on screen as a DXF drawing, a LandXML file with its finished surface and profiles, or a point file, in state plane feet, to open in your CAD program.',
  ribbon: [
    { tab: 'output', panel: 'Export', label: 'DXF', icon: 'export', size: 'large', args: ['DXF'] },
    { tab: 'output', panel: 'Export', label: 'LandXML', icon: 'export', size: 'large', args: ['XML'] },
  ],
  qat: 7,
  async run(ctx) {
    let format = EXPORTS[0];
    if (EXPORTS.length > 1) {
      const keywords = EXPORTS.map(keywordOf);
      const kw = await ctx.keyword({ text: formatPromptText(), join: ' ', keywords, def: keywords[0] });
      if (!kw) return;
      format = exportByWord(kw) || EXPORTS[0];
    }
    await save(ctx, format);
  },
};

/** The CAD original's own words for one format: no question asked. */
const straight = (name, id, description) => ({ name, aliases: [], description, async run(ctx) { await save(ctx, exportById(id)); } });
const dxfOut = straight('DXFOUT', 'dxf', 'Saves the option on screen as a DXF drawing (EXPORT, then DXF).');
const xmlOut = straight('LANDXMLOUT', 'landxml', 'Saves the surfaces, alignments with their profiles, and points as a LandXML file (EXPORT, then XML).');

export default [exportFile, dxfOut, xmlOut, pointsOut];
