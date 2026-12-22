// A file she picks or drops, opened in a worker of its own (app/import-worker.js), or here where workers cannot start.
//   pickFile(accept) -> the file she chooses, or null        openForImport(file) -> { read(more), take(choice), end() }
// read and take answer as app/import-session.js does.
import { createImport } from './import-session.js';

export const FILE_MAX = 400 * 1024 * 1024;

export function pickFile(accept) {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    const end = (file) => { input.remove(); done(file); };
    input.addEventListener('change', () => end(input.files[0] || null));
    input.addEventListener('cancel', () => end(null));
    document.body.append(input);
    input.click();
  });
}

export function openForImport(file) {
  let worker = null, here = null, id = 0, sent = false;
  const waiting = new Map();
  try {
    worker = new Worker(new URL('./import-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (w) w(e.data.answer); };
    worker.onerror = () => { for (const w of waiting.values()) w({ ok: false, error: 'The file could not be read: the browser stopped the part that reads it. Try again, or close other tabs if the file is very large.' }); waiting.clear(); };
  } catch { worker = null; }
  const ask = (what, args, move = []) => {
    if (!worker) { here = here || createImport(); return Promise.resolve().then(() => here[what](args)).catch((e) => ({ ok: false, error: `First Pass could not read this file (${e.message}).` })); }
    return new Promise((done) => { waiting.set(++id, done); worker.postMessage({ id, ask: what, args }, move); });
  };
  return {
    name: file.name,
    async read(more = {}) {
      if (sent) return ask('read', { name: file.name, ...more });
      if (file.size > FILE_MAX) return { ok: false, error: 'The file is larger than 400 MB, which is more than First Pass opens.' };
      let bytes;
      try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { return { ok: false, error: 'The file could not be read. If it is open in another program, close it there and try again.' }; }
      sent = true;
      return ask('read', { name: file.name, bytes, ...more }, [bytes.buffer]);
    },
    take: (choice) => ask('take', choice),
    thin: (args) => ask('thin', args),
    end() { if (worker) worker.terminate(); waiting.clear(); },
  };
}

/** A surface of points alone (x, y, z, ...) thinned to what a drawing holds, off the page (import-session.js thin). */
export async function thinPoints(pts, most) {
  const s = openForImport({ name: 'points' });
  try { return await s.thin({ pts, ...(most ? { most } : {}) }); } finally { s.end(); }
}
