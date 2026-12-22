// 3D (3DO, 3DORBIT): shows the drawing in three dimensions in the drawing area (ui/view3.js), the choice remembered on
// this browser. It can be typed while another command waits for an answer: that command goes on after it. A word after
// it picks a view: 3D Top, Front, Side, Corner or Fit. Typed with its space ("3D", Space, "Top", Enter) the word comes on
// the next line; the runner gives it to 3D (`follow`), so it never runs as a command or answers another command's prompt.
import { matchKeyword } from './parser.js';

export const VIEW_WORDS = ['Top', 'Front', 'Side', 'Corner', 'Fit'];

export default {
  name: '3D',
  aliases: ['3DO', '3DORBIT'],
  description: 'Shows the drawing in 3D: drag to turn it, the wheel zooms. Add Top, Front, Side, Corner or Fit for a view.',
  transparent: true,
  noRepeat: true,
  follow: VIEW_WORDS,
  ribbon: [{ tab: 'view', panel: 'Views', label: '3D', icon: 'view3d', size: 'large' }],
  async run(ctx) {
    const word = (ctx.args || [])[0];
    const v = word ? matchKeyword(VIEW_WORDS, word) : null;
    if (word && !v) { ctx.echo(`"${word}" is not a view. Type 3D with Top, Front, Side, Corner or Fit.`, 'error'); }
    ctx.app.setView('3d');
    if (v === 'Fit') { ctx.app.view3.fit(); ctx.echo('Fit: the whole drawing in view.', 'note'); }
    else if (v) { ctx.app.view3.named(v.toLowerCase()); ctx.echo(`${v} view.`, 'note'); }
  },
};
