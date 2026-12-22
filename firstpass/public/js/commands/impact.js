// IMPACT: opens the Impact tab of the Panorama window: what the last change did to every figure of the design, before and
// after. The tab's list measures from other moments too: as opened, a moment she marked, an earlier change, another option.
export default {
  name: 'IMPACT',
  aliases: ['IM'],
  description: 'Shows everything the last change affects, before and after.',
  ribbon: [
    { tab: 'analyze', panel: 'Design Checks', label: 'Impact', icon: 'impact', size: 'large' },
    { tab: 'output', panel: 'Reports', label: 'Impact', icon: 'impact', size: 'large' },
    { tab: 'ctx-round', panel: 'Analyze', label: 'Impact', icon: 'impact', size: 'large' },
  ],
  async run(ctx) { ctx.ui.panorama.show('impact'); },
};
