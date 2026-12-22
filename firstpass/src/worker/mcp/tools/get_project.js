// Connector tool get_project: the project at a glance (options with their center and headline numbers, the objects with
// their measures, project settings that differ from the standard, the last changes, her other projects). Claude calls it
// first.
import { PROJECT_ARG, projectFor, parseDoc, evaluateOption, headlineView } from '../common.js';
import { READ_ONLY } from '../annotations.js';
import { listProjects } from '../../store/projects.js';
import { history } from '../../store/change.js';
import { ruleById, objectsOf, measuresOf } from '../../engine.js';
import { RULES } from '../../../../public/js/engine/rules.js';
import { measuresKey } from '../objects.js';

export const OBJECTS_SHOWN = 50;   // objects listed here; get_objects shows the others by id

export default {
  name: 'get_project',
  title: 'Project at a glance',
  description: 'Call first. The project: each option with its center (state plane ft) and headline numbers, the objects with their measures, project settings that differ from the standard, the last changes (seq, who, what) and her other projects. settings: every design number the checks use, with its id for change_settings.',
  inputSchema: { type: 'object', properties: { project: PROJECT_ARG, settings: { type: 'boolean' } }, additionalProperties: false },
  annotations: READ_ONLY,
  async run(ctx, args) {
    const row = await projectFor(ctx, args);
    const doc = parseDoc(row);
    const options = doc.options.map(o => {
      const r = evaluateOption(doc, o);
      return { id: o.id, name: o.name, center: o.round.center, legs: o.round.legs.map(l => l.id), icd: o.round.icd, ok: r.ok, headline: headlineView(r.headline) };
    });
    const all = objectsOf(doc);
    // Measures only (one triangulation for a surface, no contours): get_objects gives the rest.
    const measured = all.slice(0, OBJECTS_SHOWN).map(o => measuresOf(o));
    const objects = measured.map((ms, i) => ({ id: all[i].id, kind: all[i].kind, name: all[i].name, measures: Object.fromEntries(ms.map(m => [m.id, m.value])) }));
    const settings = Object.entries(doc.rules || {}).map(([id, value]) => {
      const r = ruleById(id);
      return { rule: id, label: r ? r.label : id, value, unit: r ? r.unit : null, standard: r ? r.value : null };
    });
    const changes = (await history(ctx.db, row.id, 8)).map(c => ({ seq: c.seq, actor: c.actor, summary: c.summary, ...(c.undone ? { undone: true } : {}) }));
    const others = (await listProjects(ctx.db, ctx.user.id)).filter(p => p.id !== row.id).slice(0, 10).map(p => ({ id: p.id, name: p.name }));
    const lines = [`Project "${doc.name}" (${row.id}), change ${row.seq}, ${options.length} option${options.length === 1 ? '' : 's'}.`];
    for (const o of options) lines.push(`${o.name} (${o.id}): ${o.headline ? o.headline.text : 'not worked out'}`);
    if (all.length) {
      const named = all.slice(0, 12).map(o => `${o.name} (${o.id}, ${o.kind})`);
      lines.push(`${all.length} object${all.length === 1 ? '' : 's'}: ${named.join(', ')}${all.length > 12 ? ` and ${all.length - 12} more` : ''}. get_objects gives their measures and points.`);
    }
    if (settings.length) lines.push(`${settings.length} project setting${settings.length === 1 ? ' differs' : 's differ'} from the standard.`);
    if (changes.length) lines.push(`Last change: ${changes[0].seq}, by ${changes[0].actor === 'claude' ? 'Claude' : 'her'}: ${changes[0].summary}.`);
    return {
      text: lines.join('\n'),
      data: { project: { id: row.id, name: doc.name, seq: row.seq, epsg: doc.epsg, site: doc.site }, options,
        objects, ...(all.length > OBJECTS_SHOWN ? { objects_total: all.length } : {}), ...(objects.length ? { measures_key: measuresKey(measured) } : {}),
        settings, changes, other_projects: others,
        ...(args.settings ? { all_settings: RULES.map(r => ({ rule: r.id, label: r.label, unit: r.unit, value: (doc.rules || {})[r.id] ?? r.value, standard: r.value, min: r.min, max: r.max, source: r.source })) } : {}) },
    };
  },
};
