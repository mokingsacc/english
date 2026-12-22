// How the drawing area looks, in one place for the corner controls, the compass, the ribbon and the commands: which side
// it is seen from (Top is the plan view; any other view is drawn in 3D), the visual style (2D Wireframe is the plan
// view), a parallel or a perspective picture, the vertical scale, what stands over the drawing (the compass and the
// navigation bar), and the full drawing area with the ribbon and the palettes put away.
//   const look = createLook(app, frameEl);  look.now()  look.view('sw')  look.style('shaded')  look.clean()
import { prefs } from './prefs.js';
import { VIEWS, STYLES } from '../draw3d/index.js';

/** The styles in the order the lists show them; '2d' is the plan view. */
export const STYLE_NAMES = { '2d': '2D Wireframe', ...Object.fromEntries(Object.entries(STYLES).map(([k, s]) => [k, s.label])) };
export const styleName = (id) => STYLE_NAMES[id] || STYLE_NAMES['2d'];
export const viewLabel = (id) => (VIEWS[id] ? VIEWS[id].label : 'Custom View');
/** What can stand over the drawing, each on until she turns it off (kept on this browser). */
export const OVERLAYS = { compass: 'Compass', navbar: 'Navigation Bar' };

export function createLook(app, frame) {
  let clean = false;
  const in3d = () => app.view() === '3d';

  const look = {
    /** { mode: 'plan' | '3d', view (a name of VIEWS, or null when turned by hand), style, scale, parallel, yaw, pitch }. */
    now() {
      if (!in3d()) return { mode: 'plan', view: 'top', style: '2d', scale: 1, parallel: true, yaw: 0, pitch: 90 };
      const c = app.view3.camera;
      return { mode: '3d', view: c.named(), style: app.view3.style(), scale: c.vscale, parallel: c.parallel, yaw: c.yaw, pitch: c.pitch };
    },
    /** Seen from a named side, all of it. In the plan view Top only shows everything; any other view opens 3D. */
    view(name) {
      if (!VIEWS[name]) return false;
      if (!in3d() && name === 'top') { app.zoomExtents(); return true; }
      app.setView('3d', { quiet: false });
      return app.view3.named(name);
    },
    /** A visual style. Between the plan view and the 3D view seen from the top, the drawing stays where it is. */
    style(id) {
      if (id === '2d') {
        if (in3d() && app.view3.camera.named() === 'top') app.planFrom(app.view3.camera);
        app.setView('plan');
        return true;
      }
      if (!STYLES[id]) return false;
      if (!in3d()) { app.view3.takePlan(app.camera); app.setView('3d'); }
      app.view3.setStyle(id);
      return true;
    },
    /** Turned by hand (the compass): from the plan view it opens 3D over the same place first. */
    turn(dx, dy) {
      if (!in3d()) { app.view3.takePlan(app.camera); app.setView('3d'); }
      app.view3.orbit(dx, dy);
    },
    /** Seen from a compass side (the bearing she then faces), as steeply as now, or at a slant from straight above. */
    face(yaw) {
      const slant = in3d() && app.view3.camera.pitch < 80 ? app.view3.camera.pitch : VIEWS.sw.pitch;
      app.setView('3d');
      app.view3.turnTo(yaw, slant);
    },
    shows: (id) => prefs.get(`look.${id}`, true) !== false,
    show(id, on = !look.shows(id)) { if (OVERLAYS[id]) { prefs.set(`look.${id}`, !!on); app.request('view'); } },
    /** The full drawing area: the ribbon and the palettes put away until it is turned off again (never kept). */
    clean(on = !clean) {
      clean = !!on;
      frame.classList.toggle('clean', clean);
      app.layout();
      app.request('view');
      return clean;
    },
    isClean: () => clean,
  };
  return look;
}
