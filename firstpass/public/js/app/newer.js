// Notices a project that appeared since the page opened, such as one Claude just made with new_project, and offers it
// once (ui/offer.js shows the offer; she opens it or says not now). The smallest honest way to learn of it: her list
// of projects (GET /api/projects), asked when she comes back to the page (the window's focus, the tab showing again),
// which is when she has been talking to Claude, and every minute while the page shows. The first answer is the list as
// it was; a project in a later one that was not there, and is not the one on screen, is offered. A project opened or
// made on this page is marked seen, so it is never offered.
//   const watch = createNewerWatch({ api, current: () => projectId, onNew: (p) => ... });
//   watch.start()  watch.seen(id)  watch.check() -> Promise   watch.stop()
export const NEWER_EVERY_MS = 60_000;   // while the page shows
export const NEWER_GAP_MS = 4_000;      // two checks at least this far apart (focus and visibility come together)

const realClock = { now: () => Date.now(), setInterval: (f, ms) => setInterval(f, ms), clearInterval: (t) => clearInterval(t) };

export function createNewerWatch({ api, current = () => null, onNew = () => {}, doc = globalThis.document, win = globalThis.window, clock = realClock, every = NEWER_EVERY_MS }) {
  let known = null;          // the ids seen so far; null until the first answer
  const marked = new Set();  // opened or made on this page before the first answer
  let busy = null, last = -Infinity, timer = 0, stopped = false;

  async function ask() {
    const r = await api.listProjects();
    if (!r || !r.ok || !r.data || !Array.isArray(r.data.projects)) return null;
    const list = r.data.projects.filter((p) => p && typeof p.id === 'string');
    if (!known) { known = new Set([...list.map((p) => p.id), ...marked]); return null; }
    const fresh = list.filter((p) => !known.has(p.id));
    for (const p of list) known.add(p.id);
    const cur = current();
    // The newest first (the list comes newest first): one offer at a time.
    const pick = fresh.find((p) => p.id !== cur) || null;
    if (pick) onNew(pick);
    return pick;
  }

  function check() {
    if (stopped || !api.hasKey()) return Promise.resolve(null);
    if (busy) return busy;
    last = clock.now();
    busy = ask().catch(() => null).finally(() => { busy = null; });
    return busy;
  }

  const visible = () => !doc || doc.visibilityState !== 'hidden';
  const soon = () => { if (visible() && clock.now() - last >= NEWER_GAP_MS) check(); };

  return {
    start() {
      check();
      if (win && win.addEventListener) win.addEventListener('focus', soon);
      if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', soon);
      timer = clock.setInterval(() => { if (visible()) check(); }, every);
    },
    /** A project opened or made here: never offered. */
    seen(id) { if (!id) return; if (known) known.add(id); else marked.add(id); },
    check,
    stop() {
      stopped = true;
      clock.clearInterval(timer);
      if (win && win.removeEventListener) win.removeEventListener('focus', soon);
      if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', soon);
    },
  };
}
