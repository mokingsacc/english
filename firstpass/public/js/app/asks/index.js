// The jobs her page does for the chat (docs/design.md, "Her page works for the chat"): what takes more computing than the server
// has is asked of an open First Pass page. Each job is given the drawing as the server keeps it and answers in plain JSON; none
// touches the page, so any open page can do the work of any of her projects. Pure: they run in a worker (app/ask-worker.js).
//   await workOut({ kind, project, before, args }) -> the job's answer, or throws an Error whose words are for the chat
// A new job: one file here and one name in JOBS; its tool on the server asks for it (src/worker/mcp/page.js).
import { checks } from './checks.js';
import { impact } from './impact.js';
import { design } from './design.js';
import { commands } from './commands.js';
import { picture } from './picture.js';

export const JOBS = { checks, impact, design, commands, picture };

export async function workOut(job, how) {
  const run = Object.hasOwn(JOBS, job.kind) ? JOBS[job.kind] : null;
  if (!run) throw new Error('Her First Pass page is an older version that cannot do this. Ask her to reload it, then try again.');
  return run(job, how);
}
