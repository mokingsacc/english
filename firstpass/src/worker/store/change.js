// applyChange: the one gate for every change to a project, from the page or from Claude (ported in pattern from
// practice-hub's map/change.js and undo.js). It resolves the ops against the project (store/ops.js checks each value
// against the engine's tables), writes the new project, the ops and their exact inverse, and bumps seq, all in one D1
// batch. Undo applies a change's stored inverse as a new change, so an undo can itself be undone (a redo).
//
//   applyChange(db, project, {ops, actor, summary?, base_seq?, own?, batch_id?})   own: ids of changes after base_seq that the
//                                                sender made itself, which its ops may touch again
//   undoChange(db, project, {seq?, group?, actor, only_actor?, batch_id?})
//     -> {ok: true, seq, change, doc, text (doc as it was written)} | {ok: true, nothing: true, seq, summary, doc} | {ok: false, status, error, conflict?, seq?}
//        undoChange's answer also names the change it undid: undone: {seq, actor, summary, count?, more?}
//   changesSince(db, userId, projectId, since)   the poll: one indexed read; an empty list when nothing is new
//   docAt(db, row, seq)                          the project as it was after change seq, worked back from what it is now
//
// One command on the page can make several changes (TRIM makes one at each click). Their ids say which command and which
// step of it they came from, g_<command>-<step>-<part>, and undo takes the whole command back as one change.
//
// project is {id, user_id} (a loaded row works). Two writers at the same moment cannot both win: the change row's key
// (project, seq) is taken first in the batch, so the slower one fails, rolls back, re-reads and tries again.
import { OpError, CHANGED_AGAIN, resolveAndApply, applyResolved, overlaps, summarize } from './ops.js';
import { loadRow, parseDoc, DOC_MAX } from './projects.js';
import { HttpError, newId, isObj } from '../http.js';
import { TOO_LARGE } from '../../../public/js/app/object-ops.js';
import { stepWords } from '../../../public/js/app/ops.js';

export const ACTORS = ['user', 'claude'];
export const POLL_MAX = 50;          // more changes than this since a poll's seq: the whole project instead
export const HISTORY_MAX = 30;
// A change row holds its ops and their inverse; D1 keeps a row of at most 2,000,000 bytes. A put_object of a 5,000 point
// surface is about 1 MB of both together, so moving several large surfaces must go in more than one change.
export const CHANGE_MAX = 1_800_000;
export const CHANGE_TOO_LARGE = 'That change is too large to keep in one step. Make it in smaller parts, such as one surface at a time.';
const enc = new TextEncoder();
const TRIES = 4;
const BATCH_ID = /^[A-Za-z0-9_-]{6,64}$/;
/** The command a change came from ("g_ab12" of "g_ab12-3-1"), or null for a change that stands alone. */
export const commandOf = id => { const m = /^(g_[A-Za-z0-9]+)-\d+-\d+$/.exec(String(id || '')); return m ? m[1] : null; };

const refuse = (status, error, extra = {}) => ({ ok: false, status, error, ...(status === 409 ? { conflict: true } : {}), ...extra });
const isUnique = e => /UNIQUE constraint failed/i.test(String(e && e.message));
const parse = (s, fallback = null) => { try { return JSON.parse(s); } catch { return fallback; } };

/** A change row as the API and the connector hand it out. ops are left out unless asked for. */
export function changeOut(r, { ops = true } = {}) {
  return { seq: r.seq, batch_id: r.batch_id, at: new Date(r.at).toISOString(), actor: r.actor, summary: r.summary,
    ...(ops && r.ops != null ? { ops: parse(r.ops, []) } : {}), undone: r.undone ?? null, undo_of: r.undo_of ?? null };
}

function checkReq(req, { undo = false } = {}) {
  if (!isObj(req)) return 'The change is malformed.';
  if (!ACTORS.includes(req.actor)) return 'Who made the change? actor is user or claude.';
  if (!undo && !Array.isArray(req.ops)) return 'Send the changes as a list in ops.';
  if (req.summary != null && (typeof req.summary !== 'string' || req.summary.length > 300)) return 'summary is a sentence of at most 300 characters.';
  if (req.base_seq != null && (!Number.isInteger(req.base_seq) || req.base_seq < 0)) return 'base_seq is the seq your copy of the project was at.';
  if (req.own != null && !(Array.isArray(req.own) && req.own.length <= 500 && req.own.every(x => typeof x === 'string' && BATCH_ID.test(x)))) return 'own is a list of at most 500 change ids.';
  if (req.batch_id != null && (typeof req.batch_id !== 'string' || !BATCH_ID.test(req.batch_id))) return 'The change id must be 6 to 64 letters, digits, dashes or underscores.';
  return null;
}

const cleanSummary = s => String(s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);

async function byBatch(db, projectId, batchId) {
  return db.prepare('SELECT * FROM changes WHERE project_id = ?1 AND batch_id = ?2').bind(projectId, batchId).first();
}

/** One write: the change row first (its key is the lock), then the project, then the undo marks. */
async function commit(db, row, { doc, ops, inverse, actor, summary, batchId, undoOf = null, undoes = [], marks = [], now = Date.now() }) {
  const text = JSON.stringify(doc);
  if (text.length > DOC_MAX) return refuse(400, TOO_LARGE);
  const opsText = JSON.stringify(ops), inverseText = JSON.stringify(inverse);
  if (opsText.length + inverseText.length > CHANGE_MAX / 3 && enc.encode(opsText).length + enc.encode(inverseText).length > CHANGE_MAX) {
    return refuse(400, CHANGE_TOO_LARGE);
  }
  const seq = row.seq + 1;
  const batch_id = batchId || newId('c_', 16);
  const stmts = [
    db.prepare(`INSERT INTO changes (project_id, seq, batch_id, at, actor, summary, ops, inverse, undone, undo_of)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, ?9)`).bind(row.id, seq, batch_id, now, actor, summary, opsText, inverseText, undoOf),
    db.prepare('UPDATE projects SET doc = ?1, seq = ?2, updated_at = ?3 WHERE id = ?4 AND seq = ?5').bind(text, seq, now, row.id, row.seq),
  ];
  if (undoes.length) stmts.push(db.prepare('UPDATE changes SET undone = ?1 WHERE project_id = ?2 AND seq IN (SELECT value FROM json_each(?3)) AND undone IS NULL').bind(seq, row.id, JSON.stringify(undoes)));
  stmts.push(...marks);
  await db.batch(stmts);
  return { ok: true, seq, doc, text, change: { seq, batch_id, at: new Date(now).toISOString(), actor, summary, ops, undone: null, undo_of: undoOf } };
}

/** Changes after `since` but those of own, ops parsed: {ops: [...all their ops], last: summary}, or null when there are more than max. */
async function opsSince(db, projectId, since, own = [], max = POLL_MAX) {
  const rows = (await db.prepare('SELECT seq, summary, ops FROM changes WHERE project_id = ?1 AND seq > ?2 AND batch_id NOT IN (SELECT value FROM json_each(?4)) ORDER BY seq LIMIT ?3').bind(projectId, since, max + 1, JSON.stringify(own)).all()).results || [];
  if (rows.length > max) return null;
  return { ops: rows.flatMap(r => parse(r.ops, [])), last: rows.length ? rows[rows.length - 1].summary : null };
}

/** Applies one change of ops to the project. See the file's head for the answer's shape. */
export async function applyChange(db, project, req) {
  const bad = checkReq(req);
  if (bad) return refuse(400, bad);
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const row = await loadRow(db, project.user_id, project.id);
    if (!row) return refuse(404, 'There is no project with that id.');
    if (req.batch_id) {
      const prev = await byBatch(db, row.id, req.batch_id);
      if (prev) return { ok: true, replay: true, seq: row.seq, change: changeOut(prev), doc: parseDoc(row) };
    }
    const doc = parseDoc(row);
    let r;
    try { r = resolveAndApply(doc, req.ops); } catch (e) {
      if (e instanceof OpError) return refuse(e.conflict ? 409 : 400, e.message, e.conflict ? { seq: row.seq } : {});
      throw e;
    }
    if (!r.ops.length) return { ok: true, nothing: true, seq: row.seq, summary: 'Nothing changed: the drawing already has those values.', doc };
    if (req.base_seq != null && req.base_seq < row.seq) {
      const since = await opsSince(db, row.id, req.base_seq, req.own || []);
      if (!since || overlaps(since.ops, r.ops)) {
        const what = since && since.last ? ` ("${since.last}")` : '';
        return refuse(409, `That part was changed meanwhile${what}. Bring the drawing up to date and make the change again.`, { seq: row.seq });
      }
    }
    const summary = req.summary && cleanSummary(req.summary) ? cleanSummary(req.summary) : summarize(doc, r.ops);
    try {
      return await commit(db, row, { doc: r.doc, ops: r.ops, inverse: r.inverse, actor: req.actor, summary, batchId: req.batch_id });
    } catch (e) {
      if (isUnique(e)) continue;   // another change took this seq (or this batch id) first: read again
      throw e;
    }
  }
  return refuse(409, 'Several changes arrived at the same moment. Send it once more.');
}

/** The change an undo took back, as its answer names it: {seq, actor, summary}. */
const undoneOf = c => ({ seq: c.seq, actor: c.actor, summary: c.summary });
// A group's own id, and every id that goes on from it with a dash ('.' is the character after '-'), by the index on ids.
const IN_GROUP = "(batch_id = ?2 OR (batch_id > ?2 || '-' AND batch_id < ?2 || '.'))";
const LIVE = 'undone IS NULL AND undo_of IS NULL';

/** The newest live changes of a group, newest first, as many as one change can hold; more: whether some are left. */
async function membersOf(db, projectId, group) {
  const rows = (await db.prepare(`SELECT seq, length(CAST(ops AS BLOB)) + length(CAST(inverse AS BLOB)) AS bytes FROM changes
    WHERE project_id = ?1 AND ${IN_GROUP} AND ${LIVE} ORDER BY seq DESC`).bind(projectId, group).all()).results || [];
  const take = [];
  let bytes = 0;
  for (const r of rows) {
    if (take.length && bytes + r.bytes > CHANGE_MAX * 0.95) break;
    take.push(r.seq);
    bytes += r.bytes;
  }
  const list = !take.length ? [] : (await db.prepare('SELECT * FROM changes WHERE project_id = ?1 AND seq IN (SELECT value FROM json_each(?2)) ORDER BY seq DESC').bind(projectId, JSON.stringify(take)).all()).results || [];
  return { list, more: take.length < rows.length };
}

/**
 * Undoes changes by applying their stored inverses as one new change.
 *   seq: that change alone.
 *   group: the live changes of a command, or of one step of it, or the one change with that id.
 *   neither: the newest change that is neither undone nor an undo (only_actor: only that actor's, as the connector's undo
 *     does for Claude's own), with the rest of its command.
 * undone.more names the group when it was too large to take back in one change: ask again with it.
 */
export async function undoChange(db, project, req = {}) {
  const bad = checkReq(req, { undo: true });
  if (bad) return refuse(400, bad);
  if (req.seq != null && (!Number.isInteger(req.seq) || req.seq < 1)) return refuse(400, 'seq is the number of a change in the history.');
  if (req.group != null && (typeof req.group !== 'string' || !/^[A-Za-z0-9_-]{4,64}$/.test(req.group))) return refuse(400, 'group is the start of the ids of a command\'s changes.');
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const row = await loadRow(db, project.user_id, project.id);
    if (!row) return refuse(404, 'There is no project with that id.');
    if (req.batch_id) {
      const prev = await byBatch(db, row.id, req.batch_id);
      if (prev) {
        const was = prev.undo_of != null ? await db.prepare('SELECT seq, actor, summary FROM changes WHERE project_id = ?1 AND seq = ?2').bind(row.id, prev.undo_of).first() : null;
        return { ok: true, replay: true, seq: row.seq, change: changeOut(prev), doc: parseDoc(row), ...(was ? { undone: undoneOf(was) } : {}) };
      }
    }
    let targets, more = null;
    if (req.seq != null) {
      const one = await db.prepare('SELECT * FROM changes WHERE project_id = ?1 AND seq = ?2').bind(row.id, req.seq).first();
      if (!one) return refuse(404, 'No change has that number.');
      if (one.undone != null) return refuse(409, `"${one.summary}" was already undone.`, { seq: row.seq });
      targets = [one];
    } else {
      const who = ACTORS.includes(req.only_actor) ? req.only_actor : null;
      let group = req.group || null;
      if (!group) {
        const newest = await db.prepare(`SELECT * FROM changes WHERE project_id = ?1 AND ${LIVE} AND (?2 IS NULL OR actor = ?2) ORDER BY seq DESC LIMIT 1`).bind(row.id, who).first();
        targets = newest ? [newest] : [];
        group = newest ? commandOf(newest.batch_id) : null;
      }
      if (group) { const m = await membersOf(db, row.id, group); targets = m.list; more = m.more ? group : null; }
      if (!targets.length) return refuse(400, who === 'claude' ? 'There is no change of Claude\'s left to undo.' : 'There is nothing to undo.');
    }
    const target = targets[0], n = targets.length;     // the newest first: each inverse fits what the one before it left
    const ops = targets.flatMap(c => {
      const list = parse(c.inverse, null);
      if (!Array.isArray(list)) throw new Error(`change ${c.seq} of ${row.id} has no inverse`);
      return list;
    });
    let doc;
    try { doc = applyResolved(parseDoc(row), ops); } catch (e) {
      if (e instanceof OpError) return refuse(409, CHANGED_AGAIN, { seq: row.seq });
      throw e;
    }
    const redo = target.undo_of != null;
    // Undoing an undo puts the change back (Redo); undoing a redo takes it away again (Undo).
    const base = target.summary.replace(/^(Undo|Redo): /, '');
    const summary = `${redo && target.summary.startsWith('Undo: ') ? 'Redo' : 'Undo'}: ${stepWords(base.slice(0, 240), n)}`.slice(0, 300);
    try {
      const r = await commit(db, row, { doc, ops, inverse: targets.slice().reverse().flatMap(c => parse(c.ops, [])), actor: req.actor, summary, batchId: req.batch_id,
        undoOf: target.seq, undoes: targets.map(c => c.seq), marks: redo ? await liveAgain(db, row.id, target) : [] });
      return r.ok ? { ...r, undone: { ...undoneOf(target), ...(n > 1 ? { count: n } : {}), ...(more ? { more } : {}) } } : r;
    } catch (e) {
      if (isUnique(e)) continue;
      throw e;
    }
  }
  return refuse(409, 'Several changes arrived at the same moment. Send it once more.');
}

/**
 * What else is marked when an undo (or a redo) is itself undone: everything it had taken back counts as live again, so
 * undo can reach it once more; and when it was a redo, what that had brought back is gone once more with it.
 */
async function liveAgain(db, projectId, target) {
  const out = [db.prepare('UPDATE changes SET undone = NULL WHERE project_id = ?1 AND undone = ?2').bind(projectId, target.seq)];
  const under = await db.prepare('SELECT seq, undo_of FROM changes WHERE project_id = ?1 AND seq = ?2').bind(projectId, target.undo_of).first();
  if (!under || under.undo_of == null) return out;
  const first = await db.prepare('SELECT seq, batch_id FROM changes WHERE project_id = ?1 AND seq = ?2').bind(projectId, under.undo_of).first();
  if (first) out.push(db.prepare(`UPDATE changes SET undone = ?3 WHERE project_id = ?1 AND ${IN_GROUP} AND ${LIVE} AND seq < ?3`).bind(projectId, commandOf(first.batch_id) || first.batch_id, under.seq));
  return out;
}

/**
 * The poll: what changed after `since`, in one indexed read. Answers
 *   {seq, changes: []}                       nothing new (the usual answer, every 1.5 s)
 *   {seq, changes: [...], project_doc}       the new changes with their ops, and the project as it now stands
 *   {seq, reset: true, changes: [], project_doc}  too many to list, or since is ahead of the project: take the whole project
 * or null when the project is not this user's.
 */
export async function changesSince(db, userId, projectId, since) {
  if (typeof projectId !== 'string' || !projectId || projectId.length > 64) return null;
  const rows = (await db.prepare(`SELECT p.seq AS head, CASE WHEN c.seq = p.seq THEN p.doc END AS doc,
      c.seq, c.batch_id, c.at, c.actor, c.summary, c.ops, c.undone, c.undo_of
    FROM projects p LEFT JOIN changes c ON c.project_id = p.id AND c.seq > ?2
    WHERE p.id = ?1 AND p.user_id = ?3 AND p.deleted_at IS NULL ORDER BY c.seq LIMIT ?4`).bind(projectId, since, userId, POLL_MAX + 1).all()).results || [];
  if (!rows.length) return null;
  const head = rows[0].head;
  if (since === head) return { seq: head, changes: [] };
  const changes = rows.filter(r => r.seq != null);
  const last = changes[changes.length - 1];
  if (since > head || changes.length > POLL_MAX || !last || last.doc == null) {
    const doc = await db.prepare('SELECT doc FROM projects WHERE id = ?1 AND user_id = ?2').bind(projectId, userId).first('doc');
    return { seq: head, reset: true, changes: [], project_doc: doc };
  }
  return { seq: head, changes: changes.map(r => changeOut(r)), project_doc: last.doc };
}

export const BACK_MAX = 300, BACK_BYTES = 4_000_000;   // how far docAt goes back: changes, and characters of their inverses

/** The project's document as it stood after change seq (0: as it was made), each later change taken back. Throws HttpError in plain words. */
export async function docAt(db, row, seq) {
  const doc = parseDoc(row);
  if (seq >= row.seq) return doc;
  const far = 'That change is too far back to work the drawing out from. Pick a later one.';
  if (row.seq - seq > BACK_MAX) throw new HttpError(400, far);
  const size = await db.prepare('SELECT sum(length(inverse)) AS n FROM changes WHERE project_id = ?1 AND seq > ?2').bind(row.id, seq).first('n');
  if (Number(size) > BACK_BYTES) throw new HttpError(400, far);
  const rows = (await db.prepare('SELECT seq, inverse FROM changes WHERE project_id = ?1 AND seq > ?2 ORDER BY seq DESC').bind(row.id, seq).all()).results || [];
  try { return applyResolved(doc, rows.flatMap(r => parse(r.inverse, []))); } catch (e) {
    if (e instanceof OpError) throw new HttpError(409, 'The drawing as it was at that change cannot be worked out any more. Pick a later one.');
    throw e;
  }
}

/**
 * What to work back to for how things were before a change (the newest live one when seq is null), with the rest of its
 * command: {since: the seq before it, seq, summary}, or null when there is no such change.
 */
export async function beforeChange(db, projectId, seq = null) {
  const c = seq == null ? await db.prepare(`SELECT seq, batch_id, summary FROM changes WHERE project_id = ?1 AND ${LIVE} ORDER BY seq DESC LIMIT 1`).bind(projectId).first()
    : await db.prepare('SELECT seq, batch_id, summary FROM changes WHERE project_id = ?1 AND seq = ?2').bind(projectId, seq).first();
  if (!c) return null;
  const group = commandOf(c.batch_id), first = group ? await db.prepare(`SELECT min(seq) AS n FROM changes WHERE project_id = ?1 AND ${IN_GROUP}`).bind(projectId, group).first('n') : c.seq;
  return { since: first - 1, seq: c.seq, summary: c.summary };
}

/** The newest changes, newest first, without their ops (the history list). */
export async function history(db, projectId, limit = HISTORY_MAX) {
  const rows = (await db.prepare('SELECT seq, batch_id, at, actor, summary, undone, undo_of FROM changes WHERE project_id = ?1 ORDER BY seq DESC LIMIT ?2')
    .bind(projectId, Math.min(Math.max(1, limit), 100)).all()).results || [];
  return rows.map(r => changeOut(r, { ops: false }));
}
