// Her own limits and the search that keeps them:
//   LIMITS              any figure of the design held at most or at least at a value of hers (ui/limits.js)
//   FINDDESIGN (FD)     opens the Find a Design tab: the shape that keeps every limit and is best at one thing (ui/search-view.js)
const limits = {
  name: 'LIMITS',
  aliases: ['LIMIT'],
  description: 'Sets limits of your own on any figure of the design: a speed, an angle, the room to a line, a truck\'s clearance.',
  ribbon: [
    { tab: 'analyze', panel: 'Design Checks', label: 'Your Limits', icon: 'limits', size: 'large' },
    { tab: 'roundabout', panel: 'Design', label: 'Your Limits', icon: 'limits' },
  ],
  async run(ctx) {
    const { openLimits } = await import('../ui/limits.js');
    openLimits(ctx.app);
  },
};

const find = {
  name: 'FINDDESIGN',
  aliases: ['FD', 'OPTIMIZE'],
  description: 'Finds a shape that keeps every check and limit and is best at what you choose.',
  ribbon: [
    { tab: 'analyze', panel: 'Design Checks', label: 'Find a Design', icon: 'findDesign', size: 'large' },
    { tab: 'roundabout', panel: 'Design', label: 'Find a Design', icon: 'findDesign', size: 'large' },
    { tab: 'ctx-round', panel: 'Analyze', label: 'Find a Design', icon: 'findDesign', size: 'large' },
  ],
  async run(ctx) { ctx.ui.panorama.show('search'); },
};

export default [limits, find];
