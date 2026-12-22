// Words in the drawing, with the CAD original's prompts:
//   TEXT (DT)       a start point, a height in feet, a rotation angle, then the lines; an empty line ends it
//   MTEXT (T, MT)   two corners, then a small window to type any number of lines in
//   TEXTEDIT (ED)   that window for a text already there (a double click on it does the same)
import { HEIGHT } from '../engine/kinds/text.js';
import { objKey } from '../app/selection.js';
import { isPt, placed, r3 } from './drawing.js';

let height = HEIGHT.default, rotation = 0;

const heightOf = (ctx, spec = {}) => ctx.distance({ text: 'Specify height', def: height, defValue: height, ...spec });
const goodHeight = (ctx, v) => { if (v >= HEIGHT.min && v <= HEIGHT.max) return true; ctx.echo(`A text's height is from ${HEIGHT.min} to ${HEIGHT.max} ft.`, 'error'); return false; };

const text = {
  name: 'TEXT',
  aliases: ['DT', 'DTEXT'],
  description: 'Writes words in the drawing, one line after another.',
  async run(ctx) {
    ctx.echo(`Text height:  ${height.toFixed(4)}  Justify:  Left`);
    const at = await ctx.point({ text: 'Specify start point of text' });
    if (!isPt(at)) return;
    const h = await heightOf(ctx, { base: at });
    if (typeof h !== 'number' || !goodHeight(ctx, h)) return;
    const r = await ctx.angle({ text: 'Specify rotation angle of text', def: rotation, defValue: rotation, base: at });
    if (typeof r !== 'number') return;
    height = r3(h); rotation = r;
    const lines = [];
    for (;;) { const t = await ctx.text({ text: lines.length ? 'Enter text (Enter alone ends it)' : 'Enter text' }); if (!t) break; lines.push(t); }
    if (lines.length) ctx.change([ctx.draws('text', { at: placed(at), text: lines.join('\n'), height, rotation })]);
  },
};

const mtext = {
  name: 'MTEXT',
  aliases: ['T', 'MT'],
  description: 'Writes any number of lines of text in a window, placed by its top left corner.',
  ribbon: [
    { tab: 'home', panel: 'Draw', label: 'Text', icon: 'text' },
    { tab: 'annotate', panel: 'Text', label: 'Multiline Text', icon: 'text', size: 'large', flyout: [{ label: 'Multiline Text', icon: 'text' }] },
  ],
  async run(ctx) {
    ctx.echo(`Text height:  ${height.toFixed(4)}`);
    const a = await ctx.point({ text: 'Specify first corner' });
    if (!isPt(a)) return;
    let turn = 0, b;
    for (;;) {
      b = await ctx.point({ text: 'Specify opposite corner', keywords: ['Height', 'Rotation'], base: a, band: 'window' });
      if (b === 'Height') { const h = await heightOf(ctx); if (typeof h === 'number' && goodHeight(ctx, h)) height = r3(h); continue; }
      if (b === 'Rotation') { const r = await ctx.angle({ text: 'Specify rotation angle', def: turn, defValue: turn, base: a }); if (typeof r === 'number') turn = r; continue; }
      break;
    }
    if (!isPt(b)) return;
    const got = await ctx.ui.dialogs.textEditor({ title: 'Edit Text', text: '', height });
    if (!got || !got.text) return;
    if (!goodHeight(ctx, got.height)) return;
    height = got.height;
    // The window's top left corner is the top of the first line; a text is kept by that line's foot.
    const w = (turn * Math.PI) / 180, x = Math.min(a.x, b.x), y = Math.max(a.y, b.y);
    ctx.change([ctx.draws('text', { at: placed({ x: x + height * Math.sin(w), y: y - height * Math.cos(w), z: a.z }), text: got.text, height, rotation: turn })]);
  },
};

const textedit = {
  name: 'TEXTEDIT',
  aliases: ['ED', 'DDEDIT', 'MTEDIT'],
  description: 'Changes the words of a text.',
  menu: { when: 'object', label: 'Edit Text...', kinds: ['text'] },
  async run(ctx) {
    let o = ctx.selectedObjects().find((x) => x.kind === 'text') || null;
    while (!o) {
      const v = await ctx.entity({ text: 'Select an annotation object' });
      if (v === null) return;
      const got = ctx.objectAt(v);
      if (got && got.kind === 'text') o = got; else ctx.echo('That is not a text.', 'error');
    }
    ctx.select([objKey(o.id)]);
    ctx.onEnd(() => ctx.clearPicked());
    const got = await ctx.ui.dialogs.textEditor({ title: 'Edit Text', text: o.text, height: o.height });
    if (!got) return;
    if (!got.text) { ctx.echo('A text cannot be empty. ERASE removes it.', 'error'); return; }
    if (!goodHeight(ctx, got.height)) return;
    const ops = [];
    if (got.text !== o.text) ops.push(ctx.op.setObject(o.id, 'text', got.text));
    if (got.height !== o.height) ops.push(ctx.op.setObject(o.id, 'height', got.height));
    if (ops.length) ctx.change(ops);
  },
};

export default [text, mtext, textedit];
