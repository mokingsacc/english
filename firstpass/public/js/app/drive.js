// A truck driven along its turn on the drawing: start(turn) runs it from one end to the other at an even speed, over the
// drawing and without painting the rest again; stop() takes it away. One at a time, and Esc stops it (ui/keys.js).
//   app.drive.start(turn)   app.drive.now() -> { shape, d, turn } while one is moving, else null
import { turnShape } from '../engine/index.js';

const FT_PER_S = 70;      // a turn takes six or seven seconds to watch
const PAUSE_MS = 600;     // it stands at the end before it goes

export function createDrive({ request, now = () => performance.now(), frame = (f) => requestAnimationFrame(f) }) {
  let on = null;
  function step() {
    if (!on) return;
    const t = now();
    on.d = Math.min(on.shape.length, ((t - on.t0) / 1000) * FT_PER_S);
    if (on.d >= on.shape.length) { on.end = on.end || t; if (t - on.end > PAUSE_MS) { on = null; request('cursor'); return; } }
    request('cursor');
    frame(step);
  }
  return {
    start(turn) { const was = !!on; on = { turn, shape: turnShape(turn), d: 0, t0: now(), end: 0 }; if (!was) frame(step); },
    stop() { if (!on) return false; on = null; request('cursor'); return true; },
    now: () => on,
  };
}
