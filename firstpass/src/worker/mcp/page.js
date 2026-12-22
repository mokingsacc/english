// What takes more computing than one call to the server has is worked out by her own open First Pass page (docs/design.md, "Her
// page works for the chat"): the job is put down in the asks table, the page takes it within about a second (api/asks.js), and
// this waits for the answer, looking less and less often, since one request may look at the database only so many times.
//   const answer = await askPage(ctx, row, 'checks', { options: ['A'] })     the job's answer (public/js/app/asks/), with seq:
//                                                                             the change the drawing was at when it was worked out
// It refuses with words for the chat when no page takes the job (PageAway, with the link to give her), or when the job cannot be done.
import { addAsk, askState, dropAsk } from '../store/asks.js';
import { noteTrace } from '../debug/trace.js';
import { Refusal, projectLink } from './common.js';

export const TAKE_MS = 8000, LOOKS_MAX = 34;
/** No First Pass page of hers is open to work it out. */
export class PageAway extends Refusal {}

const pause = ms => new Promise(r => setTimeout(r, ms));
/** How long to wait before look n: often at first, since most answers take about a second. */
const gapBefore = n => (n < 6 ? 500 : n < 14 ? 1000 : n < 22 ? 2000 : 4000);

export async function askPage(ctx, row, kind, args, { seconds = 60 } = {}) {
  const sleep = ctx.env.ASK_SLEEP || pause, id = await addAsk(ctx.db, { userId: ctx.user.id, projectId: row.id, kind, args });
  noteTrace(t => { t.patient = true; });
  let waited = 0, state = null;
  try {
    for (let n = 0; n < LOOKS_MAX && waited < seconds * 1000; n++) {
      const gap = gapBefore(n);
      await sleep(gap);
      waited += gap;
      state = await askState(ctx.db, id);
      if (!state || state.state === 'done' || state.state === 'failed') break;
      if (state.state === 'new' && waited >= TAKE_MS) break;
    }
  } finally { await dropAsk(ctx.db, id); }
  if (state && state.state === 'done') return JSON.parse(state.answer);
  if (state && state.state === 'failed') throw new Refusal(state.answer);
  if (state && state.state === 'new') {
    throw new PageAway(`Her own computer works this out, and no First Pass page of hers is open now. Give her this link to open one, in the browser where she uses First Pass, and try again when she says it is open: ${projectLink(ctx.origin, row.id)} .`);
  }
  throw new Refusal('Her page is still working on it, or was closed. Try again, and ask for less at once.');
}
