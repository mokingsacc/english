// PLOT (PRINT, Ctrl+P): the option on screen as printable sheets: the plan at a true scale with a title block, then what
// the change affects, the checks, the design's figures and the limits with their sources (ui/plot.js, loaded when it is
// first used). Window < in it picks the area to plot on the drawing, by its two corners.
export default {
  name: 'PLOT',
  aliases: ['PRINT'],
  description: 'Prints the plan to scale with a report, or saves it as a PDF.',
  ribbon: [{ tab: 'output', panel: 'Plot', label: 'Plot', icon: 'plot', size: 'large' }],
  qat: 4,
  async run(ctx) {
    const { openPlot } = await import('../ui/plot.js');
    let picked = null;
    for (;;) {
      const r = await openPlot(ctx.app, { picked });
      if (!r || r.pick !== 'window') return;
      const a = await ctx.point({ text: 'Specify first corner' });
      if (!a) return;
      const b = await ctx.point({ text: 'Specify opposite corner', base: a, band: 'window' });
      if (!b) return;
      if (Math.abs(a.x - b.x) > 1 && Math.abs(a.y - b.y) > 1) picked = { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
      else ctx.echo('That window is too small to plot.', 'error');
    }
  },
};
