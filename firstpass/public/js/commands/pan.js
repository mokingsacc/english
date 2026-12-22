// PAN (P): real-time pan. The cursor becomes a hand; drag to move the drawing; Esc or Enter ends it.
export default {
  name: 'PAN',
  aliases: ['P'],
  description: 'Moves the view with the hand cursor. Esc or Enter ends it.',
  transparent: true,
  ribbon: [{ tab: 'view', panel: 'Navigate', label: 'Pan', icon: 'pan' }],
  menu: { when: 'any', label: 'Pan' },
  async run(ctx) {
    ctx.view.panMode(true);
    try {
      await ctx.text({ text: 'Press ESC or ENTER to exit, or right-click to display shortcut menu', view: true });
    } finally {
      ctx.view.panMode(false);
    }
  },
};
