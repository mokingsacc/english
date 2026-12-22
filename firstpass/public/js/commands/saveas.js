// SAVEAS: a copy of this project under another name, which opens: everything drawn after it goes in the copy, and the project
// stays as it was. The copy starts with no history of its own.
export default {
  name: 'SAVEAS',
  aliases: [],
  description: 'Makes a copy of this project under a new name and opens it. This one stays as it is.',
  ribbon: [{ tab: 'manage', panel: 'Project', label: 'Save As', icon: 'saveas' }],
  async run(ctx) {
    const { sync, api } = ctx.app, now = ctx.project();
    if (sync.mode() !== 'server') { ctx.echo('Saving needs the server. Open First Pass from your link (the one with #k= in it).', 'error'); return; }
    const name = await ctx.text({ text: 'Enter a name for the copy', def: `${now.name.slice(0, 55)} copy` });
    if (name === null) return;
    await sync.settle();
    const why = sync.holds();
    if (why) { ctx.echo(why, 'error'); return; }
    const r = await ctx.wait(api.createProject({ copy: now.id, name }), 'Copying the project...');
    if (!r.ok) { ctx.echo(r.error, 'error'); return; }
    const o = await ctx.app.openProject(r.data.project.id);
    if (!o.ok) { ctx.echo(o.error, 'error'); return; }
    ctx.echo(`This is now "${r.data.project.name}". "${now.name}" stays as it was.`, 'done');
  },
};
