// Connector tool export_link: links that open First Pass on one option and save a file in her browser, one for every
// format in the exports registry (public/js/engine/export/index.js), read each time the tool is listed or called, so a
// format added there is offered with no edit here. The file is made in the page, where her key already is; the links hold
// no secret. Each format says itself whether there is anything to write (its refusal), so a link is given only for a file
// that will be saved, and for one that cannot be made the answer passes on the reason in the words she would see.
import { PROJECT_ARG, OPTION_ARG, projectFor, parseDoc, optionOf, refuse } from '../common.js';
import { READ_ONLY } from '../annotations.js';
import { evaluate, objectsOf } from '../../engine.js';
import { EXPORTS, exportById, fileNameFor } from '../../../../public/js/engine/export/index.js';

/** The page link (CONTRACT.md, "Keys, users and links"): #p=<project>&o=<option>&do=export-<format>. */
export const exportLink = (origin, projectId, optionId, format = 'dxf') =>
  `${origin}/#p=${encodeURIComponent(projectId)}&o=${encodeURIComponent(optionId)}&do=export-${encodeURIComponent(format)}`;

const list = items => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

export default {
  name: 'export_link',
  title: 'Links to save the drawing as a file',
  get description() {
    return `Links that open First Pass on an option and save a file in the browser where she uses First Pass. Files: ${list(EXPORTS.map(e => `${e.label} (${e.id})`))}. The DXF has the plan and every object; the LandXML the finished surface, her surfaces, points and alignments, and each leg's center line with its profile; the point file her points and the layout points. Give her the link for the file she wants; all when format is left out. If a file cannot be made, the answer says why.`;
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
    // Whether the shape can be built is all the writers need to know here, which takes a small part of the whole answer's time.
    const result = evaluate(opt.round, doc.rules || {}, { paths: false });
    const links = [], notReady = [];
    for (const f of formats) {
      const reason = f.refusal(result, objectsOf(doc));
      if (reason) notReady.push({ format: f.id, label: f.label, reason });
      else links.push({ format: f.id, label: f.label, file: fileNameFor(f, doc.name, opt.id), link: exportLink(ctx.origin, row.id, opt.id, f.id) });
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
