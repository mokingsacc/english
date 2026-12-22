// PANORAMA: shows or hides the Panorama window (Checks and Compare) under the drawing.
export default {
  name: 'PANORAMA',
  aliases: ['PANO'],
  description: 'Shows or hides the Panorama window with Checks and Compare.',
  transparent: true,
  ribbon: [
    { tab: 'home', panel: 'Palettes', label: 'Panorama', icon: 'panorama' },
    { tab: 'view', panel: 'Palettes', label: 'Panorama', icon: 'panorama' },
  ],
  async run(ctx) { ctx.ui.panorama.toggle(); },
};
