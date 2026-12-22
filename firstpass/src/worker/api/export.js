// GET /api/projects/:id/export/:file: a project as a file to save, built from the stored project by the same export part
// the page uses (public/js/engine/export/), so the server's file and the page's are the same text.
// The file name picks the option and the export by its ending: "A.dxf" is option A as a DXF drawing (the roundabout and
// every object), "A.xml" the project's surfaces as LandXML (the same for every option, so its file is named
// <project>-surfaces.xml; the option must still exist). A new export in the registry needs no change here.
// ?units=survey (the default: US survey feet, as her state plane grid) or ?units=international picks the file's units;
// anything else is refused. Every file is run through its export's check first and never sent when it fails. The
// answer is the file itself (not JSON) with a download header and no-store; a refusal is JSON in plain words as
// everywhere else: 400 for units it does not know, 404 for a project, option or ending there is not, 422 when there is
// nothing to write (a shape that cannot be built, no surface for LandXML), 500 when the file failed its check. A line
// with levels on only some points is drawn flat on its own layer, and the file's note names it (export/dxf.js).
import { HttpError } from '../http.js';
import { needRow, parseDoc } from '../store/projects.js';
import { evaluate, objectsOf } from '../engine.js';
import { exportForFile, fileNameFor, EXPORTS } from '../../../public/js/engine/export/index.js';

export const UNITS = ['survey', 'international'];

async function exportFile(request, env, ctx, params, url, user) {
  const units = url.searchParams.get('units') || 'survey';
  if (!UNITS.includes(units)) throw new HttpError(400, 'Units are survey (US survey feet, the usual for California state plane drawings) or international (international feet).');
  const row = await needRow(env.DB, user.id, params.id);
  const want = exportForFile(params.file);
  if (!want) {
    const kinds = EXPORTS.map((e) => `<option id>.${e.ext} for the ${e.label}`).join(' or ');
    throw new HttpError(404, `Ask for a file as ${kinds}, such as A.${EXPORTS[0].ext}.`);
  }
  const doc = parseDoc(row);
  const opt = (doc.options || []).find(o => o.id === want.option);
  if (!opt) throw new HttpError(404, `There is no option ${want.option} in this project.`);
  const format = want.format;
  let text;
  try {
    const result = format.scope === 'project' ? null : evaluate(opt.round, doc.rules || {});
    text = format.build(result, { name: doc.name, epsg: doc.epsg, option: { id: opt.id, name: opt.name }, units, objects: objectsOf(doc), layers: doc.layers });
  } catch (e) {
    if (e && e.refused) throw new HttpError(422, e.message);
    throw e;
  }
  const check = format.check(text);
  if (!check.ok) throw new HttpError(500, `The file failed its own check, so it was not sent. ${check.problems[0]} Use Report a problem so it can be fixed.`);
  const file = fileNameFor(format, doc.name, opt.id);
  return new Response(text, {
    headers: {
      'Content-Type': format.mime,
      'Content-Disposition': `attachment; filename="${file}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export const routes = [
  { method: 'GET', pattern: '/api/projects/:id/export/:file', handler: exportFile },
];
