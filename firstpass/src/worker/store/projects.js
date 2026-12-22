// Projects in D1, always scoped to their owner: create, delete and put back (the only writes outside the change log), load,
// list, and the sample project on a real California site. A deleted project is left out everywhere for 30 days, in which it
// can be put back; it is then removed for good, with its changes, when its owner next deletes one or lists the deleted ones.
import { HttpError, newId, isObj } from '../http.js';
import { defaultRoundabout } from '../engine.js';
import { canonicalDoc, canonicalRound, cleanRound, OpError, LIMITS } from './ops.js';
import { placeSite, OpRefused, CA_ZONES } from '../../../public/js/app/ops.js';
import { OBJECT_LIMITS } from '../../../public/js/app/object-ops.js';

export const DEFAULT_EPSG = 2226;   // CCS83 zone 2, US survey feet (docs/design.md, Data model)
export const PROJECTS_MAX = 500;
export const DOC_MAX = OBJECT_LIMITS.docChars;   // 1,500,000 characters of project JSON (2 Dec 2026, for objects)

// The sample site: a rural four-way crossing of two paved two-lane county roads in Yolo County, between Davis and
// Woodland, open fields on three corners and a house on the fourth. The center is the middle of the crossing as the USGS
// NAIP photo shows it (each road's center line fitted from its pavement edges, 25 to 140 m out on both sides, 11 Nov
// 2026); the bearings are those roads' directions on the zone 2 grid. Easting and northing are fromLatLon(2226, site) in
// public/js/engine/crs.js (CCS83 zone 2, US survey feet), to 0.01 ft; tests/page/sample-site.test.mjs holds them to it.
// Keep public/js/app/sample.js the same.
export const SAMPLE = {
  name: 'Sample roundabout', epsg: 2226, site: { lat: 38.618855, lon: -121.729697 }, center: { x: 6638894.89, y: 1987310.58 },
  bearings: { N: 0.7, E: 90.6, S: 180.7, W: 270.6 },
};

/** The project as the API and the connector hand it out: {id, name, epsg, site, rules, options, seq, updated_at?}. */
export function projectOut(row, doc = parseDoc(row)) {
  return { id: row.id, ...doc, seq: row.seq, ...(row.updated_at != null ? { updated_at: new Date(row.updated_at).toISOString() } : {}) };
}

/** The document of a row, each roundabout with every parameter there is now (one kept from before has them filled in). */
export function parseDoc(row) {
  let doc;
  try { doc = JSON.parse(row.doc); } catch { throw new Error(`project ${row.id} holds JSON that cannot be read`); }
  for (const o of doc.options) o.round = canonicalRound(o.round);
  return doc;
}

/** One project row of this user's, or null. */
export async function loadRow(db, userId, projectId) {
  if (typeof projectId !== 'string' || !projectId || projectId.length > 64) return null;
  return db.prepare('SELECT id, user_id, doc, seq, created_at, updated_at FROM projects WHERE id = ?1 AND user_id = ?2 AND deleted_at IS NULL').bind(projectId, userId).first();
}

/** The row, or 404 in plain words (another user's project is "not there" too, never "not yours"). */
export async function needRow(db, userId, projectId) {
  const row = await loadRow(db, userId, projectId);
  if (!row) throw new HttpError(404, 'There is no project with that id.');
  return row;
}

/** This user's projects, newest change first: [{id, name, seq, updated_at, options: [{id, name}]}]. */
export async function listProjects(db, userId) {
  // The database reads the names out of the documents: they can be over a megabyte each, and her page asks every minute.
  const rows = (await db.prepare(`SELECT id, seq, updated_at, CASE WHEN json_valid(doc) THEN json_extract(doc, '$.name') END AS name,
      CASE WHEN json_valid(doc) THEN (SELECT json_group_array(json_object('id', json_extract(value, '$.id'), 'name', json_extract(value, '$.name'))) FROM json_each(doc, '$.options')) END AS options
    FROM projects WHERE user_id = ?1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT ?2`).bind(userId, PROJECTS_MAX).all()).results || [];
  return rows.map(r => ({ id: r.id, name: r.name ?? '(unreadable)', seq: r.seq, updated_at: new Date(r.updated_at).toISOString(), options: r.options ? JSON.parse(r.options) : [] }));
}

/** The newest-changed project of this user's, or null (the connector's default when no project is named). */
export async function latestRow(db, userId) {
  return db.prepare('SELECT id, user_id, doc, seq, created_at, updated_at FROM projects WHERE user_id = ?1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1').bind(userId).first();
}

export const DELETED_KEPT_MS = 30 * 86_400_000;

/** Deletes a project: it can be put back for 30 days. Answers false when it is not this user's, or is deleted already. */
export async function deleteProject(db, userId, projectId, now = Date.now()) {
  await dropOldDeleted(db, userId, now);
  const r = await db.prepare('UPDATE projects SET deleted_at = ?3 WHERE id = ?1 AND user_id = ?2 AND deleted_at IS NULL').bind(projectId, userId, now).run();
  return r.meta.changes > 0;
}

export async function restoreProject(db, userId, projectId) {
  const r = await db.prepare('UPDATE projects SET deleted_at = NULL WHERE id = ?1 AND user_id = ?2 AND deleted_at IS NOT NULL').bind(projectId, userId).run();
  return r.meta.changes > 0;
}

/** The projects this user can still put back, the newest deleted first: [{id, name, deleted_at}]. */
export async function deletedProjects(db, userId, now = Date.now()) {
  await dropOldDeleted(db, userId, now);
  const rows = (await db.prepare("SELECT id, json_extract(doc, '$.name') AS name, deleted_at FROM projects WHERE user_id = ?1 AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT ?2").bind(userId, PROJECTS_MAX).all()).results || [];
  return rows.map(r => ({ id: r.id, name: r.name || '(unnamed)', deleted_at: new Date(r.deleted_at).toISOString() }));
}

const dropOldDeleted = (db, userId, now) => db.batch([
  db.prepare('DELETE FROM changes WHERE project_id IN (SELECT id FROM projects WHERE user_id = ?1 AND deleted_at < ?2)').bind(userId, now - DELETED_KEPT_MS),
  db.prepare('DELETE FROM projects WHERE user_id = ?1 AND deleted_at < ?2').bind(userId, now - DELETED_KEPT_MS),
]);

/**
 * The document of a new project from a request body {name?, epsg?, site?, round?, sample?}. Throws OpError.
 * A site without a round places the sample (or the default roundabout) there, in the site's zone (or epsg's), as the
 * set_site op does; a site with a round keeps the round's center as given.
 */
export function newDoc(body = {}) {
  const sample = body.sample === true;
  let name = body.name ?? (sample ? SAMPLE.name : 'Untitled project');
  if (typeof name !== 'string' || !name.trim() || name.trim().length > LIMITS.nameMax) throw new OpError(`A project name is 1 to ${LIMITS.nameMax} characters.`);
  name = name.trim().replace(/\s+/g, ' ');
  const zoneOk = v => Number.isInteger(v) && CA_ZONES.includes(v);
  if (body.epsg != null && !zoneOk(body.epsg)) throw new OpError('epsg is a California state plane zone in US survey feet, 2225 to 2230 (zones 1 to 6), such as 2226 for zone 2.');
  const place = body.site == null ? null : isObj(body.site) ? body.site : { lat: NaN, lon: NaN };
  const placed = place ? placed0(place, body.epsg) : null;
  const epsg = placed ? placed.epsg : body.epsg ?? (sample ? SAMPLE.epsg : DEFAULT_EPSG);
  const site = placed ? placed.site : sample ? { ...SAMPLE.site } : null;
  let round;
  if (body.round != null) round = cleanRound(body.round, 'That roundabout');
  else {
    round = cleanRound(defaultRoundabout());
    if (sample) {
      round.center = { ...SAMPLE.center };
      for (const leg of round.legs) if (SAMPLE.bearings[leg.id] !== undefined) leg.bearing = SAMPLE.bearings[leg.id];
    }
  }
  if (placed && body.round == null) round.center = { ...placed.center };
  return canonicalDoc({ name, epsg, site, rules: {}, options: [{ id: 'A', name: 'Option A', kind: 'roundabout', round }] });
}

/** A site checked and placed as set_site places it: {site, epsg, center}. Throws OpError in plain words. */
function placed0(place, epsg) {
  const probe = { options: [{ id: 'A', round: { center: { x: 0, y: 0 } } }] };
  try {
    const p = placeSite(probe, { lat: place.lat, lon: place.lon, epsg: epsg ?? null });
    return { site: p.site, epsg: p.epsg, center: p.centers.A };
  } catch (e) {
    if (e instanceof OpRefused) throw new OpError(e.message);
    throw e;
  }
}

/** The document of a project that starts as a copy of another of this user's (body.copy), under a name of its own. */
async function copyOf(db, userId, body) {
  const doc = parseDoc(await needRow(db, userId, body.copy));
  return { ...doc, name: newDoc({ name: body.name ?? `${doc.name.slice(0, LIMITS.nameMax - 5)} copy` }).name };
}

/** Creates a project for this user (body: newDoc's, or {copy: a project's id, name?}). Returns its row. */
export async function createProject(db, userId, body = {}, now = Date.now()) {
  let doc;
  try { doc = body.copy != null ? await copyOf(db, userId, body) : newDoc(body); } catch (e) { if (e instanceof OpError) throw new HttpError(400, e.message); throw e; }
  const n = await db.prepare('SELECT count(*) AS n FROM projects WHERE user_id = ?1 AND deleted_at IS NULL').bind(userId).first('n');
  if (Number(n) >= PROJECTS_MAX) throw new HttpError(400, `You have ${PROJECTS_MAX} projects, the most one person can keep.`);
  const id = newId('p_');
  const text = JSON.stringify(doc);
  await db.prepare('INSERT INTO projects (id, user_id, doc, seq, created_at, updated_at) VALUES (?1, ?2, ?3, 0, ?4, ?4)').bind(id, userId, text, now).run();
  return { id, user_id: userId, doc: text, seq: 0, created_at: now, updated_at: now };
}
