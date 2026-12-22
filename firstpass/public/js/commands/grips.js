// What a click on an object's grip starts, as the CAD original's hot grips: STRETCH that grip, or, with Enter (or their
// first two letters), MOVE, ROTATE, SCALE or MIRROR everything selected about it. Base point takes another base; Copy
// leaves the originals and goes on until Enter or eXit. On no list of commands: ui/viewport.js runs it with
// ctx.data = { id, path, at } (the grip), and a grip pressed and dragged never comes here.
import { moveBy, rotateAbout, scaleAbout, mirrorAcross } from '../engine/transform.js';
import { fieldsOf } from '../engine/objects.js';
import { draftObject } from '../app/object-drag.js';

const KW = ['Base point', 'Copy', 'Undo', 'eXit'], KW_REF = ['Base point', 'Copy', 'Undo', 'Reference', 'eXit'];
const MODES = [
  { id: 'STRETCH', text: 'Specify stretch point', kw: KW },
  { id: 'MOVE', text: 'Specify move point', kw: KW },
  { id: 'ROTATE', text: 'Specify rotation angle', kw: KW_REF },
  { id: 'SCALE', text: 'Specify scale factor', kw: KW_REF },
  { id: 'MIRROR', text: 'Specify second point', kw: KW },
];
const SWITCH = { ST: 'STRETCH', STRETCH: 'STRETCH', MO: 'MOVE', MOVE: 'MOVE', RO: 'ROTATE', ROTATE: 'ROTATE', SC: 'SCALE', SCALE: 'SCALE', MI: 'MIRROR', MIRROR: 'MIRROR' };
const DEG = 180 / Math.PI;
const isPt = (v) => !!v && typeof v === 'object' && Number.isFinite(v.x);

export const GRIPS_COMMAND = {
  name: 'GRIPS', aliases: [], description: 'What a clicked grip does.', hidden: true, noRepeat: true,
  async run(ctx) {
    const { id, path, at } = ctx.data;
    const drag = ctx.app.objectDrag;
    const own = () => ctx.objects().find((o) => o.id === id);
    const all = () => ctx.selectedObjects();
    let mode = 0, base = at, copy = false, copies = 0, ref = null;
    const next = (m) => { drag.cancel(); mode = m; ref = null; };

    /** The change the current mode makes with the answer p (a point, or a number for an angle or a factor). */
    const transformFor = (p) => {
      if (mode === 1) return moveBy(p.x - base.x, p.y - base.y);
      if (mode === 2) return rotateAbout(base, (isPt(p) ? Math.atan2(p.y - base.y, p.x - base.x) * DEG : p) - (ref || 0));
      if (mode === 3) { const f = isPt(p) ? Math.hypot(p.x - base.x, p.y - base.y) : p; return f > 0 ? scaleAbout(base, ref ? f / ref : f) : null; }
      return p.x === base.x && p.y === base.y ? null : mirrorAcross(base, p);
    };

    ctx.onEnd(() => drag.cancel());
    for (;;) {
      const M = MODES[mode];
      const obj = own();
      if (!obj) return;
      ctx.echo(`** ${M.id}${copy ? ' (multiple)' : ''} **`, 'prompt');
      const live = mode === 0 && !copy && !!drag.start({ id, path });
      const spec = {
        text: M.text, keywords: M.kw, hidden: Object.keys(SWITCH), base: mode === 4 || mode === 1 || mode === 0 ? base : { ...base }, band: 'line',
        ...(live ? { follow: (p) => drag.move(p) }
          : { ghost: mode === 0 ? (p) => [draftObject(obj, path, p)] : ctx.ghosts(all(), (p) => transformFor(p)) }),
      };
      const v = mode === 2 ? await ctx.point({ ...spec, angle: true, allowNumber: true }) : mode === 3 ? await ctx.point({ ...spec, allowNumber: true }) : await ctx.point(spec);
      if (v === null) { if (copies) return; next((mode + 1) % MODES.length); continue; }
      if (typeof v === 'string') {
        if (v === 'eXit') return;
        if (v === 'Base point') { drag.cancel(); const p = await ctx.point({ text: 'Specify base point' }); if (isPt(p)) base = p; continue; }
        if (v === 'Copy') { copy = true; drag.cancel(); continue; }
        if (v === 'Undo') { if (copies) { copies--; await ctx.undoLast(); } else ctx.echo('Nothing to undo.'); continue; }
        if (v === 'Reference') {
          const r = mode === 2 ? await ctx.angle({ text: 'Specify reference angle', def: 0, base }) : await ctx.distance({ text: 'Specify reference length', def: 1 });
          if (typeof r === 'number' && (mode === 2 || r > 0)) ref = r;
          continue;
        }
        next(MODES.findIndex((m) => m.id === SWITCH[v]));
        continue;
      }
      if (mode === 0) {
        // STRETCH follows the hand's motion from the base point, so another base moves the grip by the same step.
        const p = { x: at.x + v.x - base.x, y: at.y + v.y - base.y, ...(Number.isFinite(v.z) ? { z: v.z } : {}) };
        if (copy) { copies += ctx.change([ctx.copies(obj, fieldsOf(draftObject(obj, path, { ...p, z: p.z ?? at.z ?? null })))]).ok ? 1 : 0; continue; }
        if (!drag.active() && !drag.start({ id, path })) return;
        drag.move(p);
        const r = drag.commit();
        if (!r.ok) ctx.echo(r.error, 'error');
        else if (!r.nothing && r.summary) ctx.echo(r.summary, 'done');
        return;
      }
      const T = transformFor(v);
      if (!T) { ctx.echo('Value must be positive and nonzero.', 'error'); continue; }
      const objects = all();
      const ops = mode === 1 && !copy ? objects.map((o) => ctx.op.moveObject(o.id, v.x - base.x, v.y - base.y)) : ctx.transforms(objects, T, { copy });
      const r = ctx.changeAll(ops);
      if (!copy || !r.ok) return;
      copies++;
    }
  },
};
