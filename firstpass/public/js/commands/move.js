// MOVE (M): moves the whole roundabout from a base point to a second point, or by a typed displacement (east,north).
// With objects selected it moves them instead (and the roundabout too when it is selected with them): one move_object
// each, every point by the same shift, levels kept. The centre's easting and northing go as one pair in the same change,
// after the objects, so however many changes a large move takes (ctx.changeAll), the roundabout is never half moved.
export default {
  name: 'MOVE',
  aliases: ['M'],
  description: 'Moves the roundabout, or the selected objects, to a new place.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Move', icon: 'move' },
    { tab: 'roundabout', panel: 'Circle', label: 'Move', icon: 'move' },
    { tab: 'ctx-round', panel: 'Modify', label: 'Move', icon: 'move', size: 'large' },
    { tab: 'ctx-obj', panel: 'Modify', label: 'Move', icon: 'move', size: 'large' },
  ],
  menu: [{ when: 'round', label: 'Move' }, { when: 'object', label: 'Move' }],
  async run(ctx) {
    const c = ctx.round().center;
    const objects = ctx.selectedObjects ? ctx.selectedObjects() : [];
    const withRound = !objects.length || ctx.selection().includes('round');
    const base = await ctx.point({ text: 'Specify base point', keywords: ['Displacement'], def: 'Displacement' });
    if (base === null) return;
    let dx, dy;
    if (base === 'Displacement') {
      const d = await ctx.point({ text: 'Specify displacement (east,north)', def: '0.00,0.00', defValue: { x: 0, y: 0 } });
      if (!d || typeof d !== 'object') return;
      dx = d.x; dy = d.y;
    } else {
      const to = await ctx.point({ text: 'Specify second point', base, band: 'line' });
      if (!to || typeof to !== 'object') return;
      dx = to.x - base.x; dy = to.y - base.y;
    }
    if (!dx && !dy) return;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const centre = [ctx.op.set(ctx.option().id, 'center.x', c.x + dx), ctx.op.set(ctx.option().id, 'center.y', c.y + dy)];
    if (!objects.length) { ctx.change(centre, 'Moved the centre'); return; }
    const items = objects.map((o) => ({ op: 'move_object', object: o.id, dx: r3(dx), dy: r3(dy), dz: 0 }));
    if (withRound) items.push(centre);
    ctx.changeAll(items);
  },
};
