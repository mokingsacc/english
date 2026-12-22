// The jobs the chat asks of her open First Pass page (migrations/0003_asks.sql; the page's side is public/js/app/asks.js,
// the connector's mcp/page.js). A row lives only while a connector call waits for it.
//   addAsk(db, {userId, projectId, kind, args}) -> id        nextAsk(db, userId) -> {id, project, kind} | null
//   takeAsk(db, userId, id) -> {id, project, kind, args} | null   one page gets it, the first to ask
//   answerAsk(db, userId, id, {ok, answer}) -> true | false     askState(db, id) -> {state, answer} | null     dropAsk(db, id)
import { newId } from '../http.js';

export const ASK_KINDS = ['checks', 'impact', 'design', 'commands', 'picture'];
export const ASK_NEW_MS = 20_000;          // a job no page took in this long is nobody's: the call that made it has given up
export const ANSWER_MAX = 1_400_000;       // characters of an answer (a picture is the largest)
const KEPT_MS = 10 * 60_000;

export async function addAsk(db, { userId, projectId, kind, args }, now = Date.now()) {
  const id = newId('a_', 16);
  await db.batch([
    db.prepare('DELETE FROM asks WHERE made_at < ?1').bind(now - KEPT_MS),
    db.prepare("INSERT INTO asks (id, user_id, project_id, kind, args, state, made_at) VALUES (?1, ?2, ?3, ?4, ?5, 'new', ?6)").bind(id, userId, projectId, kind, JSON.stringify(args || {}), now),
  ]);
  return id;
}

/** The oldest job no page has taken yet, without taking it: a page that has gone away since it asked loses nothing. */
export async function nextAsk(db, userId, now = Date.now()) {
  const r = await db.prepare("SELECT id, project_id, kind FROM asks WHERE user_id = ?1 AND state = 'new' AND made_at > ?2 ORDER BY made_at LIMIT 1").bind(userId, now - ASK_NEW_MS).first();
  return r ? { id: r.id, project: r.project_id, kind: r.kind } : null;
}

export async function takeAsk(db, userId, id) {
  const r = await db.prepare("UPDATE asks SET state = 'taken' WHERE id = ?1 AND user_id = ?2 AND state = 'new'").bind(id, userId).run();
  if (!r.meta.changes) return null;
  const row = await db.prepare('SELECT id, project_id, kind, args FROM asks WHERE id = ?1').bind(id).first();
  return row ? { id: row.id, project: row.project_id, kind: row.kind, args: JSON.parse(row.args) } : null;
}

export async function answerAsk(db, userId, id, { ok, answer }) {
  const r = await db.prepare("UPDATE asks SET state = ?3, answer = ?4 WHERE id = ?1 AND user_id = ?2 AND state = 'taken'").bind(id, userId, ok ? 'done' : 'failed', ok ? JSON.stringify(answer) : String(answer)).run();
  return r.meta.changes > 0;
}

export const askState = (db, id) => db.prepare('SELECT state, answer FROM asks WHERE id = ?1').bind(id).first();
export const dropAsk = (db, id) => db.prepare('DELETE FROM asks WHERE id = ?1').bind(id).run();
