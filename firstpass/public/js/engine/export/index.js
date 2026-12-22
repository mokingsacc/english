// The exports registry (docs/design.md, Modular rule). Each export is one file in this folder that default-exports
// { id, label, ext, mime, build(result, { name, epsg, option, date?, time?, units?, objects, layers?, notes? }) -> text,
//   check(text), refusal(result, objects) -> null or a plain sentence, how?, keyword? }; listing it here is all it takes for
// the page's EXPORT command and the connector's export_link to offer it. result: evaluate() with its trucks and grading.
// build throws an Error with refused: true and the refusal's sentence when there is nothing to write; notes, when given a
// list, gets a plain sentence for anything in the file she should know (EXPORT echoes them after the saved line; the file's
// own note or desc says it too); check(text) -> { ok, problems } is run on every file before it is handed over, and a file
// that fails it is never saved. export/mesh.js and export/grade-entities.js are not exports: the writers share them.
//   how: the sentence EXPORT adds after "Saved <file> ...", saying how to bring the file in.
//   keyword: its option at EXPORT's file type question, in the CAD way (the capitals are what she types, the whole
//     word works too): 'landXML' takes XML and LANDXML. Its ending in capitals when left out.
import dxf from './dxf.js';
import landxml from './landxml.js';
import points from './points.js';

export const EXPORTS = [dxf, landxml, points];

export const exportById = (id) => EXPORTS.find((e) => e.id === id) || null;

/** The file name of an export: "<project>-<option>.<ext>", in letters, digits, dashes. */
export function exportFileName(projectName, optionId, ext) {
  const clean = (s) => String(s || '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  const p = clean(projectName).slice(0, 60) || 'First-Pass';
  const o = clean(optionId).slice(0, 8) || 'A';
  return `${p}-${o}.${ext}`;
}

/** The file name of one export for an option. */
export const fileNameFor = (format, projectName, optionId) => exportFileName(projectName, optionId, format.ext);
