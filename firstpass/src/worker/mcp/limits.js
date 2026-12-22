// The limits a chat gives as the tools take them ("the fastest entry of the North leg at most 22 mph"), and as the project's
// settings keep them (public/js/engine/limits.js): shared by change_settings and find_design.
import { MEASURES } from '../../../public/js/engine/measures.js';
import { limitId, limitRule, limitWords, parseLimit } from '../../../public/js/engine/limits.js';
import { refuse } from './common.js';

const FIGURES = MEASURES.map(m => m.id);
/** One limit: { figure, most or least, of?: a leg's id or a truck's name }. The figures are listed once, in find_design. */
export const limitArg = clear => ({ type: 'object', additionalProperties: false, required: ['figure'], properties: { figure: clear ? { type: 'string', maxLength: 20, description: 'As in find_design.' } : { type: 'string', enum: FIGURES, description: 'As in get_option\'s figures, in the same unit.' }, most: { type: 'number' }, least: { type: 'number' },
  of: { type: 'string', maxLength: 12, description: 'One leg\'s id or one truck ("WB-50"); left out: all of them.' }, ...(clear ? { clear: { type: 'string', enum: ['most', 'least'], description: 'Takes that limit away.' } } : {}) } });

/** Limits as rules, { id: value } (null: taken away), checked; refuses in words. round: the legs they may name. */
export function limitRules(limits, round) {
  const out = {};
  for (const l of limits || []) {
    const sides = [['max', l.most], ['min', l.least], ...(l.clear ? [[l.clear === 'most' ? 'max' : 'min', null]] : [])].filter(([, v]) => v !== undefined);
    if (!FIGURES.includes(l.figure)) refuse(`There is no figure called "${l.figure}". The figures are ${FIGURES.join(', ')}.`);
    if (!sides.length) refuse(`Give the limit on ${l.figure} as most or least.`);
    for (const [dir, value] of sides) {
      const id = limitId(dir, l.figure, l.of ?? null), p = parseLimit(id), r = p && limitRule(id);
      if (!r) refuse(`${l.figure} is one figure for the whole design, so leave out "of".`);
      const truck = l.figure.startsWith('truck.');
      if (l.of != null && !truck && round && !round.legs.some(x => x.id === l.of)) refuse(`There is no leg "${l.of}". The legs are ${round.legs.map(x => x.id).join(', ')}.`);
      if (value !== null && (value < r.min || value > r.max)) refuse(`${r.label} must be between ${r.min} and ${r.max} ${r.unit}.`);
      out[id] = value;
    }
  }
  return out;
}

/** Limits in words, for an answer. */
export const limitsSay = (rules, round) => Object.entries(rules).filter(([, v]) => v !== null).map(([id, value]) => { const p = parseLimit(id); return limitWords({ ...p, value }, new Map((round ? round.legs : []).map(l => [l.id, l.name]))); });
