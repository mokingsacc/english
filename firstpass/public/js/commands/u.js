// U: undoes the last command (hers or Claude's), as one step. Ctrl+Z does the same.
export default {
  name: 'U',
  aliases: ['UNDO'],
  description: 'Undoes the last command, yours or Claude\'s.',
  qat: 5,
  noRepeat: false,
  async run(ctx) {
    const r = await ctx.app.sync.undo();
    ctx.echo(r.ok ? r.summary : r.error, r.ok ? 'done' : 'error');
  },
};
