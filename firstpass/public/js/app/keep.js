// The browser's own store for what is too large for its preferences: the drawings attached under a design. Nothing here is
// ever sent anywhere. Where the browser has no such store, or will not let the page use it, everything answers as empty and
// put says false, so the caller can say that it will be gone when the page closes.
//   const keep = createKeep();  await keep.all(project) -> [record]   await keep.put(record) -> true | false   await keep.remove(id)
//     record: { id, project, ... } of anything a browser can copy, typed arrays among it
const NAME = 'firstpass', STORE = 'attached';

export function createKeep(idb = globalThis.indexedDB) {
  let opening = null;
  const open = () => {
    opening = opening || new Promise((done) => {
      let q;
      try { q = idb.open(NAME, 1); } catch { done(null); return; }
      q.onupgradeneeded = () => { q.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('project', 'project'); };
      q.onsuccess = () => { const db = q.result; db.onversionchange = () => { db.close(); opening = null; }; done(db); };
      q.onerror = q.onblocked = () => done(null);
    });
    return opening;
  };
  /** One request, or null for anything that goes wrong (no store, no room, a private window). */
  const ask = async (mode, make) => {
    const db = await open();
    if (!db) return null;
    return new Promise((done) => {
      try {
        const t = db.transaction(STORE, mode), q = make(t.objectStore(STORE));
        t.oncomplete = () => done({ value: q.result });
        t.onerror = t.onabort = () => done(null);
      } catch { done(null); }
    });
  };
  return {
    async all(project) { const r = await ask('readonly', (s) => s.index('project').getAll(project)); return r ? r.value : []; },
    async put(record) { return !!(await ask('readwrite', (s) => s.put(record))); },
    async remove(id) { return !!(await ask('readwrite', (s) => s.delete(id))); },
  };
}
