// PLAN: the drawing from above again, north up, in place of the 3D view (the choice remembered on this browser). It can
// be typed while another command waits for an answer: that command goes on after it.
export default {
  name: 'PLAN',
  aliases: [],
  description: 'Shows the drawing from above, north up, in place of the 3D view.',
  transparent: 'word',
  noRepeat: true,
  ribbon: [{ tab: 'view', panel: 'Views', label: 'Plan', icon: 'plan', size: 'large' }],
  async run(ctx) {
    ctx.app.setView('plan');
  },
};
