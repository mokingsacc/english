// The routes an open First Pass page takes the chat's jobs by (store/asks.js; the page's side is public/js/app/asks.js).
//   GET  /api/asks?wait=<seconds, at most 25>  -> {ask: {id, project, kind} | null}     answers as soon as there is one
//   POST /api/asks/:id/take                    -> {ask: {id, project, kind, args} | null}     null: another page has it
//   POST /api/asks/:id/answer {answer} | {error: words}  -> {ok: true} | 404 when nobody waits for it any more
// The first is a long poll: the page asks again as soon as it is answered, so a job reaches it within about a second, and it
// works in a tab she is not looking at, where the browser holds a page's timers back.
import { json, readJson, HttpError } from '../http.js';
import { ANSWER_MAX, answerAsk, nextAsk, takeAsk } from '../store/asks.js';

export const WAIT_MAX = 25, LOOK_MS = 1250;
const pause = ms => new Promise(r => setTimeout(r, ms));

async function next(request, env, ctx, params, url, user) {
  const asked = Number(url.searchParams.get('wait')), until = Date.now() + 1000 * Math.min(WAIT_MAX, asked > 0 ? asked : 0);
  for (;;) {
    const ask = await nextAsk(env.DB, user.id);
    if (ask || Date.now() + LOOK_MS > until || (request.signal && request.signal.aborted)) return json({ ask });
    await pause(LOOK_MS);
  }
}

async function take(request, env, ctx, params, url, user) {
  return json({ ask: await takeAsk(env.DB, user.id, params.id) });
}

async function answer(request, env, ctx, params, url, user) {
  const body = await readJson(request, ANSWER_MAX);
  const failed = typeof body.error === 'string';
  if (!failed && (body.answer === null || typeof body.answer !== 'object')) throw new HttpError(400, 'Send the job\'s answer, or error with why there is none.');
  if (!(await answerAsk(env.DB, user.id, params.id, failed ? { ok: false, answer: body.error.slice(0, 1000) } : { ok: true, answer: body.answer }))) throw new HttpError(404, 'Nobody waits for that any more.');
  return json({ ok: true });
}

export const routes = [
  { method: 'GET', pattern: '/api/asks', handler: next, slow: true },
  { method: 'POST', pattern: '/api/asks/:id/take', handler: take },
  { method: 'POST', pattern: '/api/asks/:id/answer', handler: answer },
];
