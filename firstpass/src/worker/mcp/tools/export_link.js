// Connector tool export_link: links that open First Pass on one option and save a file in her browser, one for every
// format in the exports registry (public/js/engine/export/index.js), read each time the tool is listed or called, so a
// format added there is offered with no edit here. The export runs in the page, where her key already is, with the same
// writers as GET /api/projects/:id/export/<option>.<ext>; the links hold no secret. Each file is made here first, as the
// page and that route make it (the export's build, then its check), so a link is given only for a file that will be
// saved; for one that cannot be made, the answer passes on the reason in the same words she would see.
import { PROJECT_ARG, OPTION_ARG, projectFor, parseDoc, optionOf, refuse } from '../common.js';
import { READ_ONLY } from '../annotations.js';
import { evaluate, objectsOf } from '../../engine.js';
import * as registry from '../../../../public/js/engine/export/index.js';

const { EXPORTS, exportById, exportFileName } = registry;
/** The file's name as the page names it: the registry's fileNameFor (an export of the whole project is named by its tag). */
const fileName = (format, projectName, optionId) => (typeof registry.fileNameFor === 'function'
  ? registry.fileNameFor(format, projectName, optionId) : exportFileName(projectName, optionId, format.ext));

/** The page link (CONTRACT.md, "Keys, users and links"): #p=<project>&o=<option>&do=export-<format>. */
export const exportLink = (origin, projectId, optionId, format = 'dxf') =>
  `${origin}/#p=${encodeURIComponent(projectId)}&o=${encodeURIComponent(optionId)}&do=export-${encodeURIComponent(format)}`;

const list = items => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

// A file's own check reads all of it (a DXF of one 5,000 point surface, about 2.9 million characters, in about 0.2 s here),
// so a larger file is built, which is where every refusal comes from, and not checked again here: its check fails only on
// a fault in a writer, and the page still checks it before saving.
export const CHECK_MAX = 3_000_000;

/**
 * Whether a file can be made now, as the page and the download route make it: {ok: true}, or {ok: false, reason} in the
 * words she would see. evaluated() works the option out once for every format that needs it.
 */
export function readiness(format, doc, opt, evaluated) {
  let text;
  try {
    const result = format.scope === 'project' ? null : evaluated();
    text = format.build(result, { name: doc.name, epsg: doc.epsg, option: { id: opt.id, name: opt.name }, objects: objectsOf(doc), layers: doc.layers });
  } catch (e) {
    if (e && e.refused) return { ok: false, reason: e.message };
    console.error('export_link: a file could not be made', format.id, e && e.message);
    return { ok: false, reason: `The ${format.label} could not be made because of a fault on the server. Use Report a problem so it can be fixed.` };
  }
  if (typeof text === 'string' && text.length > CHECK_MAX) return { ok: true };
  const check = format.check(text);
  if (!check.ok) return { ok: false, reason: `The ${format.label} failed its own check, so it would not be saved. ${check.problems[0]} Use Report a problem so it can be fixed.` };
  return { ok: true };
}

export default {
  name: 'export_link',
  title: 'Links to save the drawing as a file',
  get description() {
    return `Links that open First Pass on an option and save a file in the browser where she uses First Pass. Files: ${list(EXPORTS.map(e => `${e.label} (${e.id})`))}. Give her the link for the file she wants; all when format is left out. Only a file that can be made now gets a link; for one that cannot, the answer says why.`;
  },
  get inputSchema() {
    return { type: 'object', properties: { project: PROJECT_ARG, option: OPTION_ARG, format: { type: 'string', enum: EXPORTS.map(e => e.id) } }, required: ['option'], additionalProperties: false };
  },
  annotations: READ_ONLY,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    const doc = parseDoc(row);
    const opt = optionOf(doc, args.option);
    if (args.format != null && !exportById(args.format)) refuse(`There is no file type called "${String(args.format).slice(0, 20)}". The types are ${list(EXPORTS.map(e => e.id))}.`);
    const formats = args.format != null ? [exportById(args.format)] : EXPORTS;
    let result;
    const evaluated = () => (result ??= evaluate(opt.round, doc.rules || {}));
    const links = [], notReady = [];
    for (const f of formats) {
      const ready = readiness(f, doc, opt, evaluated);
      if (ready.ok) links.push({ format: f.id, label: f.label, file: fileName(f, doc.name, opt.id), link: exportLink(ctx.origin, row.id, opt.id, f.id) });
      else notReady.push({ format: f.id, label: f.label, reason: ready.reason });
    }
    if (!links.length) {
      refuse(args.format != null
        ? `There is no link for the ${notReady[0].label}: it cannot be made. ${notReady[0].reason}`
        : `No file can be made from ${opt.name} yet. ${notReady.map(n => `The ${n.label}: ${n.reason}`).join(' ')}`);
    }
    const [first, ...rest] = links;
    const more = rest.map(l => ` For the ${l.label} instead (${l.file}): ${l.link} .`).join('');
    const cannot = notReady.map(n => ` The ${n.label} cannot be made: ${n.reason}`).join('');
    return {
      text: `Open this in the browser where First Pass is open: ${first.link} . It opens ${opt.name} and downloads the ${first.label}, ${first.file}.${more}${cannot}`,
      data: { link: first.link, links, project: row.id, option: opt.id, export_ready: true, ...(notReady.length ? { not_ready: notReady } : {}) },
    };
  },
};
