// ZOOM (Z): real time (the cursor becomes a glass, and dragging it up or down zooms), a window picked in the drawing, a
// scale factor ("2x" of the view as it is, "0.9" of the whole drawing), or the options of the CAD original. Object zooms
// to the selection, or to what she picks at "Select objects:". In 3D the same options frame the view she looks from.
export const ZOOM_FLYOUT = [
  { label: 'Extents', icon: 'zoomExtents', args: ['E'] }, { label: 'Window', icon: 'zoomWindow', args: ['W'] },
  { label: 'Previous', icon: 'zoomPrevious', args: ['P'] }, { label: 'Realtime', icon: 'zoomRealtime', args: [''] },
  { label: 'All', icon: 'zoomAll', args: ['A'] }, { label: 'Scale', icon: 'zoomScale', args: ['S'] },
  { label: 'Center', icon: 'zoomCenter', args: ['C'] }, { label: 'Object', icon: 'zoomObject', args: ['O'] },
  { label: 'In', icon: 'zoomIn', args: ['2x'] }, { label: 'Out', icon: 'zoomOut', args: ['.5x'] },
];

/** A scale as typed: nX is of the view as it is, a plain n of the whole drawing (1 shows all of it). */
function scaleTo(ctx, v) {
  if (typeof v === 'object') { ctx.view.scale(v.scale); return true; }
  if (!(v > 0)) { ctx.echo('Requires a positive number.', 'error'); return false; }
  ctx.view.extents();
  if (v !== 1) ctx.view.scale(v);
  return true;
}

export default {
  name: 'ZOOM',
  aliases: ['Z'],
  description: 'Zooms to the whole drawing, a window, the selection or a scale, or by dragging.',
  transparent: true,
  ribbon: [
    { tab: 'view', panel: 'Navigate', label: 'Extents', icon: 'zoomExtents', size: 'large', args: ['E'], flyout: ZOOM_FLYOUT },
    { tab: 'ctx-round', panel: 'General', label: 'Zoom to', icon: 'zoomObject', args: ['O'] },
    { tab: 'ctx-leg', panel: 'General', label: 'Zoom to', icon: 'zoomObject', args: ['O'] },
    { tab: 'ctx-obj', panel: 'General', label: 'Zoom to', icon: 'zoomObject', args: ['O'] },
  ],
  menu: { when: 'any', label: 'Zoom', args: [''] },
  async run(ctx) {
    const v = await ctx.point({ text: 'Specify corner of window, enter a scale factor (nX or nXP), or', join: ' ', keywords: ['All', 'Center', 'Extents', 'Previous', 'Scale', 'Window', 'Object'], def: 'real time', scale: true, allowNumber: true });
    if (v === 'real time' || v === null) {
      ctx.view.zoomMode(true);
      try { await ctx.text({ text: 'Press ESC or ENTER to exit, or right-click to display shortcut menu', view: true }); } finally { ctx.view.zoomMode(false); }
      return;
    }
    if (v === 'All' || v === 'Extents') { ctx.view.extents(); return; }
    if (v === 'Previous') { if (!ctx.view.previous()) ctx.echo('No previous view saved.'); return; }
    if (v === 'Scale') {
      for (;;) {
        const s = await ctx.text({ text: 'Enter a scale factor (nX or nXP)' });
        if (s === null) return;
        const m = /^(\d*\.?\d+)\s*(xp?)?$/i.exec(s);
        if (m && Number(m[1]) > 0) { scaleTo(ctx, m[2] ? { scale: Number(m[1]) } : Number(m[1])); return; }
        ctx.echo('Requires a scale factor, such as 2x or 0.9x.', 'error');
      }
    }
    if (v === 'Center') {
      const p = await ctx.point({ text: 'Specify center point' });
      if (!p || typeof p !== 'object') return;
      const now = ctx.view.height();
      const h = await ctx.point({ text: 'Enter magnification or height', def: now, defValue: now, scale: true, allowNumber: true });
      ctx.view.center(p, h && typeof h === 'object' && 'scale' in h ? now / h.scale : typeof h === 'number' && h > 0 ? h : now);
      return;
    }
    if (v === 'Object') {
      const got = await ctx.pickSet({ legs: 'leg' });
      if (!got) return;
      ctx.view.object(got.keys);
      ctx.clearPicked();
      return;
    }
    if (typeof v === 'number' || (typeof v === 'object' && 'scale' in v)) { scaleTo(ctx, v); return; }
    const first = v === 'Window' ? await ctx.point({ text: 'Specify first corner' }) : v;
    if (!first || typeof first !== 'object') return;
    const second = await ctx.point({ text: 'Specify opposite corner', base: first, band: 'window' });
    if (!second || typeof second !== 'object') return;
    ctx.view.window(first, second);
  },
};
