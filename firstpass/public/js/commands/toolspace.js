// TOOLSPACE (TS): shows or hides the Toolspace palette (Prospector and Settings) on the left.
export default {
  name: 'TOOLSPACE',
  aliases: ['PROSPECTOR', 'SHOWTS'],
  description: 'Shows or hides the Toolspace palette.',
  transparent: true,
  ribbon: [
    { tab: 'home', panel: 'Palettes', label: 'Toolspace', icon: 'toolspace', size: 'large' },
    { tab: 'view', panel: 'Palettes', label: 'Toolspace', icon: 'toolspace' },
  ],
  async run(ctx) { ctx.ui.toolspace.toggle(); },
};
