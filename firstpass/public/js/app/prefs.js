// Remembered settings on this browser only (palette sizes, which palettes are open, display layers, toggles): a small
// wrapper on localStorage under fp.ui that never throws, so a private window or blocked storage just forgets.
// Every tab of the page shares them: a tab reads again what another tab wrote (the storage event), and set() writes
// one setting into what is stored now, so a tab open since earlier never writes its old copy of the others back.
//   prefs.get('toolspace.width', 240);  prefs.set('toolspace.width', 260)
const KEY = 'fp.ui';
let cache = null;

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}
function load() {
  if (!cache) cache = read();
  return cache;
}

// Another tab changed them: read them again when next asked.
try { if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) cache = null; }); } catch { /* one tab only */ }

export const prefs = {
  get(name, fallback) {
    const v = load()[name];
    return v === undefined ? fallback : v;
  },
  set(name, value) {
    const now = read();
    if (cache) for (const k of Object.keys(cache)) if (!(k in now)) now[k] = cache[k];   // kept here when storage forgets
    now[name] = value;
    cache = now;
    try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* not remembered */ }
  },
};
