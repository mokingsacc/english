// The words at the top left of the drawing, laid out as in the CAD original: [-] [Top] [2D Wireframe]. Each opens its
// list: what stands over the drawing, the side it is seen from, and the visual style. [Vertical 2x] joins them while
// heights are drawn taller than they are. All of it goes through app/look.js, as the ribbon and the commands do.
//   const vc = createViewportControls(app, viewportEl);  vc.update()  (each frame; writes only what changed)
import { h, setText } from './dom.js';
import { openMenu } from './menu.js';
import { VIEWS, VSCALES } from '../draw3d/index.js';
import { OVERLAYS, STYLE_NAMES, styleName, viewLabel } from '../app/look.js';

export const SCALE_WORDS = { 1: 'True (1)', 2: '2 times', 5: '5 times', 10: '10 times' };

export function createViewportControls(app, host) {
  const button = (id, tip, text, menu) => {
    const b = h('button', { type: 'button', class: 'vp-btn', 'data-vp': id, 'aria-haspopup': 'menu', 'data-tip': tip, 'data-tip-text': text });
    b.addEventListener('click', () => { const r = b.getBoundingClientRect(); openMenu(menu(), r.left, r.bottom + 2); });
    return b;
  };
  const back = () => app.focusDrawing();
  const pick = (run) => () => { run(); back(); };

  const areaMenu = () => [
    ...Object.entries(OVERLAYS).map(([id, label]) => ({ label, checked: app.look.shows(id), run: pick(() => app.look.show(id)) })),
    { sep: true },
    { label: 'Full Drawing Area', hint: 'Ctrl+0', checked: app.look.isClean(), run: pick(() => app.look.clean()) },
  ];
  const viewMenu = () => {
    const now = app.look.now();
    const item = (id) => ({ label: VIEWS[id].label, checked: now.view === id, run: pick(() => app.look.view(id)) });
    return [
      ...['top', 'left', 'right', 'front', 'back'].map(item), { sep: true }, ...['sw', 'se', 'ne', 'nw'].map(item), { sep: true },
      { label: 'Parallel', checked: now.parallel, disabled: now.mode === 'plan', run: pick(() => app.view3.setParallel(true)) },
      { label: 'Perspective', checked: !now.parallel, disabled: now.mode === 'plan', run: pick(() => app.view3.setParallel(false)) },
    ];
  };
  const styleMenu = () => {
    const now = app.look.now();
    return [
      ...Object.entries(STYLE_NAMES).map(([id, label]) => ({ label, checked: now.style === id, run: pick(() => app.look.style(id)) })),
      { sep: true },
      { label: 'Vertical Exaggeration', disabled: now.mode === 'plan', sub: VSCALES.map((s) => ({ label: SCALE_WORDS[s], checked: now.scale === s, run: pick(() => app.view3.setScale(s)) })) },
    ];
  };

  const area = button('area', 'Viewport controls', 'What stands over the drawing, and the full drawing area.', areaMenu);
  const view = button('view', 'View controls', 'The side the drawing is seen from. Top is the plan.', viewMenu);
  const style = button('style', 'Visual style controls', '2D Wireframe is the plan. The other styles draw it in 3D.', styleMenu);
  const tall = button('scale', 'Vertical exaggeration', 'Heights are drawn taller so gentle ground shows. The elevations and numbers you read stay true.', () => styleMenu().pop().sub);
  host.append(h('div', { class: 'vp-ctl', role: 'toolbar', 'aria-label': 'Viewport controls' }, area, view, style, tall));

  return {
    update() {
      const now = app.look.now();
      setText(area, app.look.isClean() ? '[+]' : '[-]');
      setText(view, `[${viewLabel(now.view)}]`);
      setText(style, `[${styleName(now.style)}]`);
      setText(tall, `[Vertical ${now.scale}x]`);
      if (tall.hidden !== (now.scale === 1)) tall.hidden = now.scale === 1;
    },
  };
}
