// ERASE (E): removes the selected legs and objects (or the one she picks). A roundabout keeps at least three legs.
// More than 60 removals, or more large surfaces than one change can hold, go as several changes (ctx.changeAll), each one U.
export default {
  name: 'ERASE',
  aliases: ['E', 'DELETE'],
  description: 'Removes the selected legs and objects.',
  ribbon: [
    { tab: 'home', panel: 'Modify', label: 'Erase', icon: 'erase' },
    { tab: 'roundabout', panel: 'Legs', label: 'Remove Leg', icon: 'erase' },
    { tab: 'ctx-leg', panel: 'Modify', label: 'Remove Leg', icon: 'erase', size: 'large' },
    { tab: 'ctx-obj', panel: 'Modify', label: 'Erase', icon: 'erase', size: 'large' },
  ],
  menu: [{ when: 'leg', label: 'Delete leg' }, { when: 'object', label: 'Delete' }],
  async run(ctx) {
    let legs = ctx.selectedLegs();
    let objects = ctx.selectedObjects();
    if (!legs.length && !objects.length) {
      if (ctx.selection().includes('round')) {
        ctx.echo('The roundabout itself cannot be erased. To remove a whole option, right-click its tab and choose Delete option.');
        return;
      }
      if (ctx.objects().length) {
        // A leg or an object: the object prompt takes a leg's name too, as 'leg:<id>'.
        const findObject = (s) => ctx.findObject(s) || (ctx.findLeg(s) ? `leg:${ctx.findLeg(s)}` : null);
        const id = await ctx.object({ text: 'Select an object or a leg to erase', findObject, legs: true });
        if (!id) return;
        if (id.startsWith('leg:')) legs = ctx.round().legs.filter((l) => `leg:${l.id}` === id);
        else objects = ctx.objects().filter((o) => o.id === id);
      } else {
        const id = await ctx.leg({ text: 'Select a leg to erase', findLeg: ctx.findLeg });
        if (!id) return;
        legs = ctx.round().legs.filter((l) => l.id === id);
      }
    }
    const ops = [...legs.map((l) => ctx.op.removeLeg(ctx.option().id, l.id)), ...objects.map((o) => ctx.op.removeObject(o.id))];
    const r = ctx.changeAll ? ctx.changeAll(ops) : ctx.change(ops);
    if (r && r.ok) ctx.select([]);
  },
};
