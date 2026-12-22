// The exports registry (docs/design.md, Modular rule). Each export is one file in this folder that default-exports
// { id, label, ext, mime, build(result, { name, epsg, option, date?, time?, units?, objects, notes? }) -> text,
//   check(text), scope?: 'option' | 'project', fileTag?, how? }; listing it here is all it takes for the page's EXPORT
// command and the server's GET /api/projects/:id/export/<option>.<ext> to offer it. build throws an Error with refused:
// true and a plain sentence when there is nothing to write; notes, when given a list, gets a plain sentence for anything
// in the file she should know (EXPORT echoes them after the saved line; the file's own note or desc says it too);
// check(text) -> { ok, problems } is run on every file before it is handed over, and a file that fails it is never saved
// or sent. export/mesh.js is not an export: it holds what the writers share about a surface's triangles.
//   scope 'option' (the default): the file is one option's drawing, named <project>-<option>.<ext>.
//   scope 'project': the file is the same whatever the option (the surfaces), named <project>-<fileTag>.<ext>; the
//     route still names an option, so every export's link has the same shape.
//   how: the sentence EXPORT adds after "Saved <file> ...", saying how to bring the file in.
//   keyword: its option at EXPORT's file type question, in the CAD way (the capitals are what she types, the whole
//     word works too): 'landXML' takes XML and LANDXML. Its ending in capitals when left out.
import dxf from './dxf.js';
import landxml from './landxml.js';

export const EXPORTS = [dxf, landxml];

export const exportById = (id) => EXPORTS.find((e) => e.id === id) || null;

/** The export a file name asks for by its ending ("A.dxf"), with the option id: { format, option } or null. */
export function exportForFile(file) {
  const m = /^([A-Za-z0-9_-]{1,8})\.([a-z0-9]{1,8})$/i.exec(String(file || ''));
  if (!m) return null;
  const format = EXPORTS.find((e) => e.ext === m[2].toLowerCase());
  return format ? { format, option: m[1] } : null;
}

/** The file name both the page and the server give an export: "<project>-<option>.<ext>", in letters, digits, dashes. */
export function exportFileName(projectName, optionId, ext) {
  const clean = (s) => String(s || '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  const p = clean(projectName).slice(0, 60) || 'First-Pass';
  const o = clean(optionId).slice(0, 8) || 'A';
  return `${p}-${o}.${ext}`;
}

/** The file name of one export: by its option, or by its fileTag for an export of the whole project. */
export function fileNameFor(format, projectName, optionId) {
  return exportFileName(projectName, format.scope === 'project' ? format.fileTag : optionId, format.ext);
}

/** The words for the exports a file can be asked for: "<option id>.dxf or <option id>.xml". */
export const fileEndings = () => EXPORTS.map((e) => `<option id>.${e.ext}`).join(' or ');
