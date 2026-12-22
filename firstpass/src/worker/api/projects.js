// Project routes: list, create, delete and put back her projects, and read one with its recent history. A project's name is
// changed as any other part of it is: by a change (the rename_project op).
//   GET  /api/projects                       -> {projects: [{id, name, seq, updated_at, options: [{id, name}]}]}
//   GET  /api/projects?deleted=1             -> {projects: [{id, name, deleted_at}]}     those she can still put back
//   POST /api/projects {name?, epsg?, site?, round?, sample?}  -> 201 {project}
//   POST /api/projects {copy: <a project's id>, name?}         -> 201 {project}     everything in it, with no history
//   GET  /api/projects/:id                   -> {project, history: [{seq, batch_id, at, actor, summary, undone, undo_of}]}
//   GET  /api/projects/:id?at=<seq>          -> {project}     as it stood after that change
//   DELETE /api/projects/:id                 -> {ok}          kept for 30 days
//   POST /api/projects/:id/restore           -> {ok}
import { json, readJson, HttpError } from '../http.js';
import { listProjects, createProject, deleteProject, deletedProjects, restoreProject, needRow, projectOut } from '../store/projects.js';
import { docAt, history } from '../store/change.js';

async function list(request, env, ctx, params, url, user) {
  return json({ projects: await (url.searchParams.get('deleted') === '1' ? deletedProjects : listProjects)(env.DB, user.id) });
}

async function create(request, env, ctx, params, url, user) {
  const body = await readJson(request, 500_000);
  const row = await createProject(env.DB, user.id, body);
  return json({ project: projectOut(row) }, 201);
}

async function get(request, env, ctx, params, url, user) {
  const row = await needRow(env.DB, user.id, params.id), at = url.searchParams.get('at');
  if (at != null) {
    const seq = Number(at);
    if (at === '' || !Number.isInteger(seq) || seq < 0) throw new HttpError(400, 'at is the number of a change in the history, or 0.');
    return json({ project: { id: row.id, ...(await docAt(env.DB, row, seq)), seq: Math.min(seq, row.seq) } });
  }
  return json({ project: projectOut(row), history: await history(env.DB, row.id) });
}

async function remove(request, env, ctx, params, url, user) {
  if (!(await deleteProject(env.DB, user.id, params.id))) throw new HttpError(404, 'There is no project with that id.');
  return json({ ok: true });
}

async function restore(request, env, ctx, params, url, user) {
  if (!(await restoreProject(env.DB, user.id, params.id))) throw new HttpError(404, 'That project is no longer there to put back.');
  return json({ ok: true });
}

export const routes = [
  { method: 'GET', pattern: '/api/projects', handler: list },
  { method: 'POST', pattern: '/api/projects', handler: create },
  { method: 'GET', pattern: '/api/projects/:id', handler: get },
  { method: 'DELETE', pattern: '/api/projects/:id', handler: remove },
  { method: 'POST', pattern: '/api/projects/:id/restore', handler: restore },
];
