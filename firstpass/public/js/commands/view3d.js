// The commands that say how the drawing is looked at: 3D (with a view after it: 3D SW), 3DORBIT, VSCURRENT (the visual
// style), PERSPECTIVE, OBJECTVIEWER (3D framed on what is selected), and what stands over the drawing: COMPASS, NAVBAR,
// and CLEANSCREENON and CLEANSCREENOFF, the full drawing area. Each can be used while another command waits. The switch
// itself is app/look.js, shared with the corner controls and the compass. "3D", Space, "Top", Enter: the word on the next
// line goes to 3D (`follow`), so it never runs as a command or answers another command's prompt.
import { matchKeyword } from './parser.js';
import { OVERLAYS, STYLE_NAMES, viewLabel } from '../app/look.js';

/** A word after 3D, and the view it names. Side and Corner are the names Right and SW Isometric had before. */
const WORDS = { Top: 'top', Left: 'left', Right: 'right', FRont: 'front', Back: 'back', SW: 'sw', SE: 'se', NE: 'ne', NW: 'nw', Fit: 'fit', SIDe: 'right', Corner: 'sw' };
export const VIEW_WORDS = Object.keys(WORDS);
const FLYOUT = [['top', 'Top'], ['left', 'Left'], ['right', 'Right'], ['front', 'FRont'], ['back', 'Back'], ['sw', 'SW'], ['se', 'SE'], ['ne', 'NE'], ['nw', 'NW']]
  .map(([id, word]) => ({ label: viewLabel(id), icon: 'view3d', args: [word] }));

const STYLE_WORDS = { '2dwireframe': '2d', Wireframe: 'wireframe', Shaded: 'shaded', Edges: 'edges', 'X-ray': 'xray' };
const STYLE_ICONS = { '2d': 'styleFlat', wireframe: 'styleWire', shaded: 'styleShaded', edges: 'styleEdges', xray: 'styleXray' };
const styleItem = ([word, id]) => ({ label: STYLE_NAMES[id], icon: STYLE_ICONS[id], args: [word] });

const orbit = {
  name: '3DORBIT',
  aliases: ['3DO', 'ORBIT'],
  description: 'Turns the drawing in 3D as you drag. Esc or Enter ends it.',
  transparent: true,
  ribbon: [{ tab: 'view', panel: 'Navigate', label: 'Orbit', icon: 'orbit' }],
  async run(ctx) {
    if (ctx.app.view() !== '3d') ctx.app.look.view('sw');
    ctx.view.orbitMode(true);
    try {
      await ctx.text({ text: 'Press ESC or ENTER to exit, or right-click to display shortcut menu', view: true });
    } finally {
      ctx.view.orbitMode(false);
    }
  },
};

const view3d = {
  name: '3D',
  aliases: [],
  description: 'Shows the drawing in 3D: drag to turn it, the wheel zooms. Add Top, Front, SW or another view.',
  transparent: 'word',
  noRepeat: true,
  follow: VIEW_WORDS,
  ribbon: [{ tab: 'view', panel: 'Views', label: '3D', icon: 'view3d', size: 'large', flyout: FLYOUT }],
  async run(ctx) {
    const word = (ctx.args || [])[0];
    const v = word ? matchKeyword(VIEW_WORDS, word) : null;
    if (word && !v) ctx.echo(`"${word}" is not a view. Type 3D with Top, Left, Right, Front, Back, SW, SE, NE, NW or Fit.`, 'error');
    ctx.app.setView('3d');
    if (v === 'Fit') { ctx.app.view3.fit(); ctx.echo('Fit: the whole drawing in view.', 'note'); }
    else if (v) { ctx.app.view3.named(WORDS[v]); ctx.echo(`${viewLabel(WORDS[v])} view.`, 'note'); }
  },
};

const visualStyle = {
  name: 'VSCURRENT',
  aliases: ['VS', 'SHADEMODE'],
  description: 'Sets the visual style: 2D Wireframe is the plan, the others draw it in 3D.',
  transparent: true,
  ribbon: [{ tab: 'view', panel: 'Visual Styles', label: 'Visual Styles', icon: 'styleShaded', size: 'large', args: ['Shaded'], flyout: Object.entries(STYLE_WORDS).map(styleItem) }],
  async run(ctx) {
    const now = Object.keys(STYLE_WORDS).find((k) => STYLE_WORDS[k] === ctx.app.look.now().style);
    const v = await ctx.keyword({ text: 'Enter an option', join: ' ', keywords: Object.keys(STYLE_WORDS), def: now });
    if (v) ctx.app.look.style(STYLE_WORDS[v]);
  },
};

const perspective = {
  name: 'PERSPECTIVE',
  aliases: [],
  description: 'Draws the 3D view in perspective (1) or with parallel lines kept parallel (0).',
  transparent: true,
  async run(ctx) {
    const now = ctx.app.view3.camera.parallel ? 0 : 1;
    const v = await ctx.number({ text: 'Enter new value for PERSPECTIVE', def: now, defValue: now, min: 0, max: 1, whole: true });
    if (v !== null) ctx.app.view3.setParallel(v === 0);
  },
};

const objectViewer = {
  name: 'OBJECTVIEWER',
  aliases: [],
  description: 'Shows what is selected in 3D, framed on it.',
  transparent: true,
  menu: [
    { when: 'round', label: 'Object Viewer...' }, { when: 'leg', label: 'Object Viewer...' }, { when: 'object', label: 'Object Viewer...' },
  ],
  async run(ctx) {
    const keys = ctx.app.selection();
    if (ctx.app.view() !== '3d') ctx.app.look.view('sw');
    if (keys.length) ctx.app.zoomToKeys(keys);
    else ctx.echo('Nothing is selected, so all of the drawing is shown.', 'note');
  },
};

/** What stands over the drawing: ON, OFF or Toggle, as the CAD original asks. */
const overlay = (id, name, icon, description) => ({
  name,
  aliases: [],
  description,
  transparent: true,
  noRepeat: true,
  ribbon: [{ tab: 'view', panel: 'Viewport Tools', label: OVERLAYS[id], icon, args: ['Toggle'] }],
  async run(ctx) {
    const v = await ctx.keyword({ text: 'Enter an option', join: ' ', keywords: ['ON', 'OFF', 'Toggle'], def: ctx.app.look.shows(id) ? 'OFF' : 'ON' });
    if (v) ctx.app.look.show(id, v === 'Toggle' ? undefined : v === 'ON');
  },
});

const clean = (name, on, extra = {}) => ({
  name,
  aliases: [],
  description: on ? 'Puts the ribbon and the palettes away, to give the drawing the whole window (Ctrl+0).' : 'Brings the ribbon and the palettes back (Ctrl+0).',
  transparent: true,
  noRepeat: true,
  ...extra,
  async run(ctx) { ctx.app.look.clean(on); if (on) ctx.echo('Full drawing area. Ctrl+0 brings the ribbon and the palettes back.', 'note'); },
});

export default [
  view3d, orbit, visualStyle, perspective, objectViewer,
  overlay('compass', 'COMPASS', 'compass', 'Shows or hides the compass at the top right of the drawing.'),
  overlay('navbar', 'NAVBAR', 'navbar', 'Shows or hides the navigation bar at the right of the drawing.'),
  clean('CLEANSCREENON', true, { ribbon: [{ tab: 'view', panel: 'Viewport Tools', label: 'Full Drawing Area', icon: 'cleanScreen' }] }),
  clean('CLEANSCREENOFF', false),
];
