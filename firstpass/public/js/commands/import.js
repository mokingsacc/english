// Bringing files of hers into the drawing. Each asks for the file, then shows what is in it (ui/import-view.js):
//   LANDXMLIN      surfaces, alignments with their profiles, points, parcels and feature lines, as this drawing's own objects
//   IMPORTPOINTS   a point file: as points, as a surface, or both        DXFIN   a drawing's lines, arcs, texts and points
//   IMPORT         any of the three, told by what the file is (a file dropped on the page comes here too)
//   XATTACH (ATTACH, XA)   a DXF shown faded under the design, kept in this browser and no part of the project (app/bases.js)
//   XREF (XR)      the list of those: unload, detach, their layers        NCOPY   copies single lines out of one into the drawing
// Everything one file brings is one step for U: the roundabout moved to it and its legs pointed along the roads when she asks,
// the layers, then the objects.
import { objKey } from '../app/selection.js';
import { moveOps } from '../app/import-place.js';
import { circleWords, legOps, planWords } from '../app/road-legs.js';
import { legsFrom } from '../engine/roundabout/from-roads.js';
import { layersOf, sameName, LAYER_LIMITS } from '../engine/layers.js';
import { boundsOf } from '../engine/objects.js';
import { groundOf } from '../engine/ground.js';
import { roughExtents } from '../app/model-index.js';
import { listing, whole } from '../engine/format.js';

const WORDS = { surface: ['surface', 'surfaces'], alignment: ['alignment', 'alignments'], point: ['point', 'points'], line: ['line', 'lines'], arc: ['arc', 'arcs'], circle: ['circle', 'circles'], text: ['text', 'texts'] };
const NEAR_FT = 4000;   // a view wider than this shows the roundabout as a dot: it is framed alone instead

/** "1 surface, 2 alignments and 120 points". */
export function countWords(objects) {
  const n = new Map();
  for (const o of objects) n.set(o.kind, (n.get(o.kind) || 0) + 1);
  return listing([...n].map(([k, c]) => `${whole(c)} ${(WORDS[k] || [k, `${k}s`])[c === 1 ? 0 : 1]}`));
}

/** The view over the roundabout and what came in, or over the roundabout alone when that would be too wide to see it. */
function frame(ctx, boxes) {
  const r = roughExtents(ctx.round()), all = [r, ...boxes.filter(Boolean)];
  const b = { x0: Math.min(...all.map((q) => q.x0)), y0: Math.min(...all.map((q) => q.y0)), x1: Math.max(...all.map((q) => q.x1)), y1: Math.max(...all.map((q) => q.y1)) };
  const v = Math.max(b.x1 - b.x0, b.y1 - b.y0) > NEAR_FT ? r : b;
  ctx.view.window({ x: v.x0, y: v.y0 }, { x: v.x1, y: v.y1 });
}

async function bringIn(ctx, type, how) {
  const got = await ctx.ui.dialogs.importFile({ type, how, file: (ctx.data && ctx.data.file) || null });
  if (!got) { ctx.echo('*Cancel*', 'cancel'); return; }
  const items = [], project = ctx.project(), had = groundOf(ctx.objects()), taken = new Set(ctx.objects().map((o) => o.id));
  if (got.move) items.push(...moveOps({ op: ctx.op, project, option: ctx.option(), to: got.move, epsg: got.move.epsg }));
  const round = ctx.round(), plan = got.roads ? legsFrom(round, got.roads, { center: got.move || round.center, rules: project.rules }) : null;
  if (plan && plan.ok) items.push(...legOps(ctx.option(), plan));
  const mine = layersOf(project), fresh = got.layers.filter((l) => !mine.some((m) => sameName(m.name, l.name)));
  if (mine.filter((l) => l.own).length + fresh.length > LAYER_LIMITS.layers) { ctx.echo(`Not imported: that needs ${whole(fresh.length)} new layers, and a project holds at most ${LAYER_LIMITS.layers}. Choose fewer layers, or attach the drawing with XATTACH.`, 'error'); return; }
  for (const l of fresh) items.push(ctx.op.putLayer(l));
  let renumbered = 0;
  for (const { id, name, ...rest } of got.objects) {
    const free = id && !taken.has(id);
    if (id && !free) renumbered++;
    if (free) taken.add(id);
    items.push(ctx.op.addObject(rest, { id: free ? id : null, name }));
  }
  const what = got.how === 'attach' ? `Moved the roundabout to ${got.name}` : `Imported ${countWords(got.objects)} from ${got.name}`;
  if (items.length) {
    const r = ctx.changeAll(items, what);
    if (!r.ok) return;
  }
  const has = groundOf(ctx.objects());
  if (had && has && has.id !== had.id) ctx.echo(`${has.name} is now the existing ground. ${had.name} stays in the drawing but is not used: to go back, set Use as to Existing ground in its Properties.`, 'note');
  if (got.how === 'attach') {
    const { base, kept } = await ctx.app.bases.attach({ name: got.name.replace(/\.dxf$/i, ''), sheet: got.sheet, core: got.core });
    ctx.echo(`Attached ${base.name} under the design. It can be snapped to and traced; NCOPY copies a line out of it, and XREF turns its layers on and off.`, 'done');
    ctx.echo(kept ? 'It is kept on this computer only: Claude does not see it, and it is not in what you export.' : 'This browser would not keep it, so it is here until the page closes. Attach it again next time.', kept ? 'note' : 'error');
    frame(ctx, [base.core]);
  } else frame(ctx, got.objects.map((o) => { const b = boundsOf({ id: 'x', name: 'x', ...o }); return b && { x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY }; }));
  if (plan && plan.ok) { ctx.echo(`The roundabout has ${planWords(plan)}.`); const c = circleWords(round, plan); if (c) ctx.echo(c, plan.tight ? 'error' : 'note'); }
  if (renumbered) ctx.echo(`${whole(renumbered)} of the points ${renumbered === 1 ? 'has a number' : 'have numbers'} already used in this drawing, so ${renumbered === 1 ? 'it' : 'they'} got new ones.`);
  for (const n of got.notes) ctx.echo(n);
}

const into = (name, aliases, description, type, how, more = {}) => ({ name, aliases, description, ...more, run: (ctx) => bringIn(ctx, type, how) });
const insert = (panel, label, icon, extra = {}) => ({ tab: 'insert', panel, label, icon, ...extra });

const xref = {
  name: 'XREF',
  aliases: ['XR', 'EXTERNALREFERENCES'],
  description: 'Lists the drawings attached under the design, with their layers.',
  ribbon: [insert('Reference', 'External References', 'xref')],
  menu: { when: 'any', label: 'External References...' },
  transparent: 'word',
  async run(ctx) { ctx.ui.xrefs.toggle(); },
};

const ncopy = {
  name: 'NCOPY',
  aliases: [],
  description: 'Copies lines out of an attached drawing into this one, at the same place.',
  ribbon: [insert('Reference', 'Copy Nested Objects', 'ncopy')],
  async run(ctx) {
    const B = ctx.app.bases;
    if (!B.list().some((b) => b.on)) { ctx.echo('No drawing is attached. XATTACH attaches a DXF of yours under the design.', 'error'); return; }
    let row = false, done = 0;
    /** What a pick would copy: the line's own objects, on the layer that is current. */
    const copy = (key) => B.objects(key).map((o) => (row && o.kind === 'line' ? { ...o, use: 'right_of_way' } : o));
    for (;;) {
      const pick = await ctx.entity({
        text: `Select nested objects to copy${row ? ' as right of way' : ''}`, keywords: [row ? 'Lines' : 'Rightofway'], bases: true,
        ghost: (p) => copy(B.pick(p.x, p.y, ctx.app.pickReach())),
      });
      if (!pick) break;
      if (pick === 'Rightofway' || pick === 'Lines') { row = pick === 'Rightofway'; continue; }
      const objects = copy(pick.key);
      if (!objects.length) { ctx.echo('That is not a line of an attached drawing.', 'error'); continue; }
      const { base, layer } = B.at(pick.key);
      if (ctx.changeAll(objects.map(({ kind, id, name, ...f }) => ctx.draws(kind, f, row ? null : undefined)), `Copied ${countWords(objects)} from ${base.name}, layer ${layer}${row ? ', as right of way' : ''}`).ok) done++;
    }
    if (done) ctx.onEnd(() => ctx.select(ctx.objects().slice(-1).map((o) => objKey(o.id))));
  },
};

export default [
  into('LANDXMLIN', ['IMPORTLANDXML'], 'Imports surfaces, alignments, profiles and points from a LandXML file.', 'landxml', 'insert', { ribbon: [insert('Import', 'LandXML', 'import', { size: 'large' })] }),
  into('IMPORTPOINTS', ['IMPPOINTS'], 'Imports a survey point file as points, as a surface, or both.', 'points', 'insert', { ribbon: [insert('Import', 'Points from File', 'importPoints', { size: 'large' })] }),
  into('DXFIN', [], 'Imports the lines, arcs, texts and points of a DXF drawing as objects.', 'dxf', 'insert', { ribbon: [insert('Import', 'DXF Drawing', 'importDxf')] }),
  into('IMPORT', ['IMP'], 'Imports a LandXML file, a point file or a DXF drawing.', 'any', 'attach', { ribbon: [insert('Import', 'Any File', 'open')] }),
  into('XATTACH', ['ATTACH', 'XA'], 'Shows a DXF drawing of yours under the design, faded, to snap to and trace.', 'dxf', 'attach', { ribbon: [insert('Reference', 'Attach', 'attach', { size: 'large' })] }),
  xref, ncopy,
];
