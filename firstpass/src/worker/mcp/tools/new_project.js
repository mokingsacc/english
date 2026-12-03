// Connector tool new_project: a new project from a sentence ("a new design for Elm and 5th"), with its roundabout as
// Option A at a site in California. A new project has no history, so it is made directly (store/projects.js
// createProject, as POST /api/projects does) and is not a step that undo takes back. Her page shows the project named in
// its address; the answer gives the link that opens this one there. Since it cannot be undone and projects cannot be
// deleted yet, the same name again within ten minutes (a retry after a timeout, say) gives back the project already made.
import { refuse, parseDoc } from '../common.js';
import { ADDING_WRITE } from '../annotations.js';
import { createProject, latestRow, SAMPLE } from '../../store/projects.js';
import { zoneWords } from '../../../../public/js/app/ops.js';
import { LIMITS } from '../../store/ops.js';

export const AGAIN_MS = 10 * 60 * 1000;   // the same name within this long gives back the project already made

/** The page link that opens a project (CONTRACT.md, "Keys, users and links"). */
export const projectLink = (origin, projectId, optionId = 'A') => `${origin}/#p=${encodeURIComponent(projectId)}&o=${encodeURIComponent(optionId)}`;

const sameName = s => String(s).trim().replace(/\s+/g, ' ').toLowerCase();
const r6 = v => Math.round(v * 1e6) / 1e6;

/** Her project of this name made in the last ten minutes (at this site, when one is given): {row, doc}, or null. */
async function madeJustNow(db, userId, name, site, now = Date.now()) {
  const rows = (await db.prepare('SELECT id, user_id, doc, seq, created_at, updated_at FROM projects WHERE user_id = ?1 AND created_at >= ?2 ORDER BY created_at DESC LIMIT 50')
    .bind(userId, now - AGAIN_MS).all()).results || [];
  for (const row of rows) {
    let doc;
    try { doc = JSON.parse(row.doc); } catch { continue; }
    if (sameName(doc.name) !== sameName(name)) continue;
    if (site && !(doc.site && doc.site.lat === r6(site.lat) && doc.site.lon === r6(site.lon))) continue;
    return { row, doc };
  }
  return null;
}

/** "less than a minute" or "3 minutes". */
const agoWords = ms => (ms < 60_000 ? 'less than a minute' : `${Math.floor(ms / 60_000)} minute${ms < 120_000 ? '' : 's'}`);

export default {
  name: 'new_project',
  title: 'Start a new project',
  description: 'Start a new project with the standard four-leg roundabout as Option A, at a place in California by latitude and longitude (left out: her latest project\'s site). Answers with its id and the link that opens it on her page: give her the link, and name the project in later calls. It cannot be undone or deleted yet: the same name again within 10 minutes gives back that project.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: LIMITS.nameMax },
      lat: { type: 'number', minimum: -90, maximum: 90 },
      lon: { type: 'number', minimum: -180, maximum: 180 },
      roundabout: { type: 'boolean', description: 'false when she wants no roundabout. Every project keeps one for now, so the answer says so.' },
    },
    required: ['name'],
    additionalProperties: false,
  },
  annotations: ADDING_WRITE,
  async run(ctx, args) {
    if ((args.lat == null) !== (args.lon == null)) refuse('Give both the latitude and the longitude of the site, or neither.');
    const again = await madeJustNow(ctx.db, ctx.user.id, args.name, args.lat != null ? { lat: args.lat, lon: args.lon } : null);
    if (again) {
      const { row, doc } = again;
      const opt = doc.options[0];
      const link = projectLink(ctx.origin, row.id, opt.id);
      const since = row.seq ? ` It has had ${row.seq} change${row.seq === 1 ? '' : 's'} since.` : '';
      return {
        text: `A project called "${doc.name}" (${row.id}) was made ${agoWords(Date.now() - row.created_at)} ago, so no second copy was made.${since} `
          + `Her page opens it from this link, in the browser where First Pass is open: ${link} . Name it in your next calls: project "${row.id}". `
          + 'To start another project, give it a different name.',
        data: { project: { id: row.id, name: doc.name, seq: row.seq, epsg: doc.epsg, site: doc.site },
          options: [{ id: opt.id, name: opt.name, center: opt.round.center }], link, roundabout: true, again: true },
      };
    }
    let body, from;
    if (args.lat != null) {
      body = { name: args.name, site: { lat: args.lat, lon: args.lon } };
      from = null;
    } else {
      const last = await latestRow(ctx.db, ctx.user.id);
      const doc = last ? parseDoc(last) : null;
      if (doc && doc.site && Number.isFinite(doc.site.lat) && Number.isFinite(doc.site.lon)) {
        body = { name: args.name, site: { lat: doc.site.lat, lon: doc.site.lon }, epsg: doc.epsg };
        from = `the site of "${doc.name}"`;
      } else {
        body = { name: args.name, site: { ...SAMPLE.site } };
        from = 'the sample site in Yolo County';
      }
    }
    const row = await createProject(ctx.db, ctx.user.id, body);
    const doc = parseDoc(row);
    const opt = doc.options[0];
    const link = projectLink(ctx.origin, row.id, opt.id);
    const none = args.roundabout === false ? ', since every project has one for now; she can leave it aside' : '';
    return {
      text: `Made the project "${doc.name}" (${row.id}) at ${doc.site.lat}, ${doc.site.lon}${from ? `, ${from},` : ''} in ${zoneWords(doc.epsg)}, `
        + `with the standard four-leg roundabout as ${opt.name}${none}. Her page opens it from this link, in the browser where First Pass is open: ${link} . `
        + `Name it in your next calls: project "${row.id}".`,
      data: { project: { id: row.id, name: doc.name, seq: row.seq, epsg: doc.epsg, site: doc.site },
        options: [{ id: opt.id, name: opt.name, center: opt.round.center }], link, roundabout: true },
    };
  },
};
