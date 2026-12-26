// What the connector's tools share: the project a call is about, the engine's results in compact form (numbers to one
// place, no drawing geometry), and the shapes of their answers ({text, data} or a refusal).
import { HttpError } from '../http.js';
import { evaluate } from '../engine.js';
import { needRow, latestRow, parseDoc } from '../store/projects.js';
import { findPlace } from '../api/maps.js';
import { linesOf, withoutGround } from '../../../public/js/app/evaluator.js';
import { BUILT, checksView, designView, headlineView, legsView, r1, told } from '../../../public/js/app/tell.js';

export const UNDO_SAY = 'Say "undo" to put it back.';
export const PROJECT_ARG = { type: 'string', maxLength: 64, description: 'Project id. Leave out for the project changed most recently.' };
export const OPTION_ARG = { type: 'string', maxLength: 8, description: 'Option id, such as "A".' };
export const REASON_ARG = { type: 'string', minLength: 1, maxLength: 200, description: 'Why, in a few plain words from what she asked. It is the step name she sees in her history.' };

export const FULL_ARG = { type: 'boolean', description: 'true: her open First Pass page works it out whole (a few seconds).' };

/** A refusal she or Claude can act on: {refused: message}. */
export class Refusal extends Error {}
export const refuse = message => { throw new Refusal(message); };

/** The project row a call is about: the one named, else the newest-changed one of this user's. */
export async function projectFor(ctx, args) {
  if (args.project) {
    try { return await needRow(ctx.db, ctx.user.id, args.project); } catch (e) {
      if (e instanceof HttpError) refuse('There is no project with that id. get_project lists the projects.');
      throw e;
    }
  }
  const row = await latestRow(ctx.db, ctx.user.id);
  if (!row) refuse('There are no projects yet. Ask her to open First Pass, which makes a sample project.');
  return row;
}

/** The page link that opens a project (CONTRACT.md, "Keys, users and links"). */
export const projectLink = (origin, projectId, optionId = null) => `${origin}/#p=${encodeURIComponent(projectId)}${optionId ? `&o=${encodeURIComponent(optionId)}` : ''}`;

export const PLACE_ARG = { type: 'string', minLength: 1, maxLength: 200, description: 'An address, two roads that cross ("E Valley Pkwy & N Ash St, Escondido") or "latitude, longitude", in California.' };
/** The one place in California the words name: {lat, lon, words}; refuses, saying what to give instead, when there is none or there are several. */
export async function onePlace(ctx, words) {
  const r = await findPlace(ctx.env, words);
  if (r.error) refuse(r.error);
  const say = p => [p.name || `${p.lat}, ${p.lon}`, p.city].filter(Boolean).join(', ');
  if (r.places.length > 1) refuse(`There are ${r.places.length} places like that: ${r.places.map(p => `${say(p)} (${p.lat}, ${p.lon})`).join('; ')}. Ask her which one, then give its latitude and longitude as the place.`);
  const [p] = r.places;
  return { lat: p.lat, lon: p.lon, words: say(p) };
}

export function optionOf(doc, id) {
  const opt = doc.options.find(o => o.id === id);
  if (!opt) refuse(`There is no option ${String(id).slice(0, 8)}. This project has ${doc.options.map(o => o.id).join(', ')}.`);
  return opt;
}

export { parseDoc, evaluate, BUILT, checksView, designView, headlineView, legsView, r1, told };

export const NOT_COUNTED = 'Truck turns, grades and earthwork are not in this answer: get_option with full works them out.';
/**
 * One option worked out: {ok, problems, headline, checks}, held inside the right of way lines of the drawing. Its truck turns
 * and its surface take more computing than one call to the server has: get_option with full asks her page for those.
 */
export function evaluateOption(doc, opt) {
  const r = evaluate(opt.round, doc.rules || {}, { objects: withoutGround(linesOf(doc)), trucks: 'later', grading: 'later' });
  return r.ok && r.headline ? { ...r, headline: { ...r.headline, text: `${r.headline.text} ${NOT_COUNTED}` } } : r;
}

/** The answer of a changing tool when the store refused: the store's own words. */
export function storeRefusal(r) {
  refuse(r.conflict ? `${r.error} Call get_option or get_objects again to see the drawing as it is now.` : r.error);
}
