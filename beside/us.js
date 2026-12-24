/* Us: the private line between the two homes. It keeps the messages and the things in the house, locks and unlocks them on
   this device, and holds a live line open so each change shows on the other screen at once. No drawing here: talk.js shows
   the messages, home.js the house.
   Mo, 21 Dec 2026: "i want it to be like our own super cool private and secure imessage/ whatsapp".

   How it is locked. Each device has a key pair of its own (the box): the public half goes on the trusted devices list,
   the private half never leaves the device. A message key (AES-GCM, 256 bits) is made in the browser and a copy is sealed
   for every listed device (ECDH on P-256, then HKDF); everything they write is locked with it before it is sent, and tied
   to its own id and writer, so a message can't be swapped for another one. Photos and voice notes each get a key of their
   own, which travels inside the locked message. The server only ever holds scrambled bytes.
   Until both of them have opened this version once there is nobody to seal a copy for, so the first words may go unlocked
   (each row says which). */
(() => {
  'use strict';
  if (window.BesideUs) return;

  const enc = new TextEncoder(), dec = new TextDecoder(), SUB = window.crypto && crypto.subtle;
  const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const un64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
  const newId = () => b64(rand(12));
  const hex = (u) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode, or full */ } } };
  const other = (r) => (r === 'host' ? 'guest' : 'host');
  const EC = { name: 'ECDH', namedCurve: 'P-256' };

  let O = null, box = null, ws = null, on = false, stopped = false, tries = 0, pingT = 0, retryT = 0, pollT = 0, syncing = null, again = false, lastPong = 0;
  const K = {}, CK = {}; // message keys by id: the raw bytes, and ready to use
  const fns = {};
  const U = window.BesideUs = {
    e: 0, n: 0, rows: [], out: [], things: {}, later: [], seen: { host: 0, guest: 0 }, got: { host: 0, guest: 0 }, last: { host: 0, guest: 0 }, pose: { host: null, guest: null }, here: { host: 0, guest: 0 },
    older: false, loaded: false, live: false, cut: false, old: false, off: 0, locked: false, cur: '', role: '', them: '',
    now: () => Date.now() + U.off, newId, on(ev, f) { (fns[ev] = fns[ev] || []).push(f); return U; },
  };
  const say = (ev, ...a) => (fns[ev] || []).forEach((f) => { try { f(...a); } catch (e) { console.error(e); } });

  // ---------- this device's box ----------
  U.boxReady = (async () => {
    if (!SUB) return null;
    try {
      let jwk = null, priv = null;
      try { jwk = JSON.parse(store.get('beside.box') || 'null'); } catch (e) { /* made again below */ }
      if (jwk && jwk.d) try { priv = await SUB.importKey('jwk', jwk, EC, false, ['deriveBits']); } catch (e) { priv = null; }
      if (!priv) { const p = await SUB.generateKey(EC, true, ['deriveBits']); jwk = await SUB.exportKey('jwk', p.privateKey); store.set('beside.box', JSON.stringify(jwk)); priv = p.privateKey; }
      box = { priv, pub: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y } };
      return box.pub;
    } catch (e) { return null; }
  })();
  async function wrapKey(secret, kid, dev) {
    const k = await SUB.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
    return SUB.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(kid), info: enc.encode('beside key for ' + dev) }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const pubOf = (j) => SUB.importKey('jwk', { kty: 'EC', crv: 'P-256', x: j.x, y: j.y }, EC, false, []);
  async function sealKey(raw, kid, dev) { // a copy of a message key only that device can open
    const e = await SUB.generateKey(EC, true, ['deriveBits']), ej = await SUB.exportKey('jwk', e.publicKey), i = rand(12);
    const s = await SUB.deriveBits({ name: 'ECDH', public: await pubOf(dev.box) }, e.privateKey, 256);
    return { x: ej.x, y: ej.y, i: b64(i), t: b64(new Uint8Array(await SUB.encrypt({ name: 'AES-GCM', iv: i }, await wrapKey(s, kid, dev.id), raw))) };
  }
  async function openKey(w, kid, me) {
    const s = await SUB.deriveBits({ name: 'ECDH', public: await pubOf(w) }, box.priv, 256);
    return new Uint8Array(await SUB.decrypt({ name: 'AES-GCM', iv: un64(w.i) }, await wrapKey(s, kid, me), un64(w.t)));
  }
  // For the iPhone app: what its notifications need to open a message by themselves, and to send a reply (app.js hands it over).
  U.line = () => ({ base: O.base(), key: O.key(), role: O.role, name: O.name(), cur: U.cur, keys: Object.fromEntries(Object.entries(K).map(([k, v]) => [k, b64(v)])) });
  const keysAt = () => 'beside.mk.' + O.room;
  function keep() { store.set(keysAt(), JSON.stringify(Object.fromEntries(Object.entries(K).map(([k, v]) => [k, b64(v)])))); toWorker(); say('line'); }
  // The service worker reads the keys from here to show a message's own words in its notification, on this device.
  function toWorker() {
    try {
      const q = indexedDB.open('beside', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('kv');
      q.onsuccess = () => { const db = q.result; try { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put({ keys: { ...K }, role: O.role, them: U.them }, 'us'); t.oncomplete = () => db.close(); } catch (e) { db.close(); } };
      q.onerror = () => {};
    } catch (e) { /* the notification then says it without the words */ }
  }
  const aes = async (kid) => CK[kid] || (K[kid] ? (CK[kid] = await SUB.importKey('raw', K[kid], 'AES-GCM', false, ['encrypt', 'decrypt'])) : null);

  // ---------- locking and unlocking ----------
  let st = { boxes: [], me: '', kids: [] };
  const canLock = () => !!SUB && !!st.me && !!box && ['host', 'guest'].every((r) => st.boxes.some((b) => b.role === r));
  // The key to write with: the newest one, or a new one when there is none yet or this device has no copy of it.
  async function writeKey() {
    if (!U.cur && !canLock()) return '';
    if (U.cur && K[U.cur]) return U.cur;
    if (!canLock()) throw new Error('This device is still getting its key. Trying again in a moment.');
    return newKey();
  }
  async function newKey() {
    const kid = hex(rand(8)), raw = rand(32), wraps = {};
    for (const b of st.boxes) try { wraps[b.id] = await sealKey(raw, kid, b); } catch (e) { /* that device asks again */ }
    const j = await post({ op: 'keys', kid, new: true, was: U.cur, wraps });
    if (!j.late) { K[kid] = raw; keep(); }
    await takeState(j);
    if (U.cur && K[U.cur]) return U.cur;
    throw new Error('This device is still getting its key. Trying again in a moment.');
  }
  U.look = () => { if (O) sync().catch(() => {}); };
  U.rotate = () => { if (O && U.cur && canLock()) sync().then(newKey).catch(() => {}); }; // a device was taken off the list
  async function seal(d, aad) {
    const kid = await writeKey();
    if (!kid) return { o: 1, d };
    const i = rand(12);
    return { k: kid, i: b64(i), t: b64(new Uint8Array(await SUB.encrypt({ name: 'AES-GCM', iv: i, additionalData: enc.encode(aad) }, await aes(kid), enc.encode(JSON.stringify(d))))) };
  }
  async function open(c, aad) { // undefined: locked with a key this device doesn't have (yet)
    if (!c) return undefined;
    if (c.o) return c.d;
    const k = await aes(c.k);
    if (!k) return undefined;
    try { return JSON.parse(dec.decode(await SUB.decrypt({ name: 'AES-GCM', iv: un64(c.i), additionalData: enc.encode(aad) }, k, un64(c.t)))); } catch (e) { return undefined; }
  }

  // ---------- talking to the server ----------
  let missed = 0;
  const cut = (v) => { if (!v) missed = 0; if (U.cut !== v) { U.cut = v; say('who'); say('state'); } }; // no connection at all, for the headers
  async function call(path, o, ms) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms || 15000);
    try {
      const r = await fetch(O.base() + path, { cache: 'no-store', signal: c.signal, ...o, headers: { 'x-beside-key': O.key(), ...((o && o.headers) || {}) } }).catch((e) => { if (!U.live && ++missed > 1) cut(true); throw e; });
      cut(false);
      if (!r.ok) { const m = (await r.text().catch(() => '')).slice(0, 200), e = new Error(m || 'Beside’s server didn’t answer.'); e.status = r.status; if (r.status === 403 && O.denied) O.denied(); throw e; }
      return r;
    } finally { clearTimeout(t); }
  }
  const post = (o) => call('/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: O.role, ...o }) }).then((r) => r.json());
  const get = (q) => call('/chat?role=' + O.role + q).then((r) => r.json());

  async function takeState(j) {
    if (!j || !Array.isArray(j.kids)) return;
    st = { boxes: j.boxes || [], me: j.me || '', kids: j.kids };
    U.cur = j.cur || ''; U.off = (j.now || Date.now()) - Date.now();
    let more = false;
    for (const kid in j.wraps || {}) if (!K[kid] && box) try { K[kid] = await openKey(j.wraps[kid], kid, st.me); more = true; } catch (e) { /* not ours */ }
    if (more) { keep(); await unlockRest(); }
    // Devices that still need a copy of a key this one has.
    const need = {};
    for (const [kid, dev] of j.lack || []) if (K[kid] && dev !== st.me) { const b = st.boxes.find((x) => x.id === dev); if (b) try { (need[kid] = need[kid] || {})[dev] = await sealKey(K[kid], kid, b); } catch (e) { /* next time */ } }
    for (const kid in need) await post({ op: 'keys', kid, wraps: need[kid] }).catch(() => {});
    const was = U.locked; U.locked = !!U.cur; if (was !== U.locked) say('locked'); say('line');
  }
  function counts(j, line) { // line: said on the live line, which knows best who is here; an answer may be older than it
    for (const k of ['seen', 'got', 'last', 'pose', 'here']) if (j[k] && (line || !U.live || !/^(pose|here)$/.test(k))) U[k] = j[k];
    if (j.n != null) U.n = j.n;
  }

  // ---------- the messages ----------
  const byId = new Map();
  async function readRow(r) {
    if (r.del) { r.m = null; r.x = null; r.rx = {}; return r; }
    r.m = await open(r.c, 'm:' + r.id + ':' + r.role); r.shut = r.m === undefined; r.plain = !!(r.c && r.c.o);
    r.rx = {};
    for (const w in r.r || {}) { const v = await open(r.r[w], 'r:' + r.id + ':' + w); if (v && typeof v.e === 'string') r.rx[w] = v.e; }
    r.opened = Object.keys(r.x || {});
    return r;
  }
  async function takeRows(list, quiet, back) { // back: older ones, asked for
    const fresh = [], changed = [], top = U.rows.length ? U.rows[U.rows.length - 1].n : 0, low = U.rows.length ? U.rows[0].n : 0;
    for (const r of list) {
      const had = byId.get(r.id);
      if (had && had.e >= r.e) continue;
      if (!had && !back && U.older && r.n < low) continue; // changed, but further back than is loaded: it comes when they scroll there
      await readRow(r);
      const now = byId.get(r.id);
      if (now && now.e >= r.e) continue;
      byId.set(r.id, r); if (now) U.rows[U.rows.indexOf(now)] = r; else { U.rows.push(r); if (r.n > top) fresh.push(r); }
      const i = U.out.findIndex((o) => o.id === r.id); if (i >= 0) { U.out.splice(i, 1); keepOut(); keepFiles(r.id, null); }
      if (U.later.some((q) => q.id === r.id)) { U.later = U.later.filter((q) => q.id !== r.id); say('later'); } // it has gone
      changed.push(r.id);
    }
    if (!changed.length) return;
    U.rows.sort((a, b) => a.n - b.n);
    say('rows', changed, quiet ? [] : fresh);
  }
  async function unlockRest() {
    const ids = [];
    for (const r of U.rows) if (r.shut || Object.keys(r.r || {}).length > Object.keys(r.rx || {}).length) { await readRow(r); ids.push(r.id); }
    if (ids.length) say('rows', ids, []);
    const ks = [];
    for (const k in U.things) if (U.things[k].shut) { await readThing(k, U.things[k]); ks.push(k); }
    if (ks.length) say('things', ks);
  }
  async function readThing(k, t) { t.d = t.v == null ? null : await open(t.v, 't:' + k); t.shut = t.v != null && t.d === undefined; return t; }
  async function takeThings(map, first) {
    const ks = [];
    for (const k in map) {
      const t = map[k], had = U.things[k]; if (had && had.e >= t.e) continue;
      await readThing(k, t); if (U.things[k] && U.things[k].e >= t.e) continue;
      if (t.v == null) { if (!had && first) continue; delete U.things[k]; ks.push(k); } else { U.things[k] = t; ks.push(k); }
    }
    if (ks.length) say('things', ks, first);
  }

  // Kept on this device, still locked, so Messages and the house are there the moment Beside opens.
  const cacheAt = () => 'beside.us.' + O.room + '.' + O.role;
  let cacheT = 0;
  function cache() { clearTimeout(cacheT); cacheT = setTimeout(() => { const s = JSON.stringify({ e: U.e, n: U.n, seen: U.seen, got: U.got, last: U.last, pose: U.pose, cur: U.cur, rows: U.rows.slice(-60).map(({ n, e, id, role, at, c, b, r, x, ed, del }) => ({ n, e, id, role, at, c, b, r, x, ed, del })), things: Object.fromEntries(Object.entries(U.things).map(([k, t]) => [k, { v: t.v, by: t.by, at: t.at, e: t.e, b: t.b }])) }); if (s.length < 1500000) store.set(cacheAt(), s); }, 800); }
  const outAt = () => 'beside.out.' + O.room + '.' + O.role;
  // Photos and voice notes not sent yet stay on this device until they are, even if Beside is closed.
  const kv = (fn) => new Promise((ok) => { try { const q = indexedDB.open('beside', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onerror = () => ok(null); q.onsuccess = () => { const db = q.result; let v = null; try { const t = db.transaction('kv', 'readwrite'); fn(t.objectStore('kv'), (x) => { v = x; }); t.oncomplete = () => { db.close(); ok(v); }; t.onerror = t.onabort = () => { db.close(); ok(null); }; } catch (e) { db.close(); ok(null); } }; } catch (e) { ok(null); } });
  const filesAt = () => 'out.' + O.room + '.' + O.role + '.';
  const keepFiles = (id, v) => kv((s) => { if (v) s.put(v, filesAt() + id); else s.delete(filesAt() + id); });
  async function filesBack() {
    const all = (await kv((s, set) => { const out = [], c = s.openCursor(); c.onsuccess = () => { const q = c.result; if (!q) return set(out); if (String(q.key).startsWith(filesAt())) out.push([String(q.key).slice(filesAt().length), q.value]); q.continue(); }; })) || [];
    for (const [id, v] of all) { const make = U.preps[v.k]; if (!make || U.out.some((r) => r.id === id)) continue; if (byId.has(id)) { keepFiles(id, null); continue; } U.out.push({ id, role: O.role, at: v.at, m: v.m, state: 'waiting', tell: v.tell, files: v.x, prep: () => make(v.m, v.x) }); }
    if (all.length) { U.out.sort((a, b) => a.at - b.at); say('rows', all.map((q) => q[0]), []); }
  }
  U.preps = {}; // kind -> (message, files) -> { m, b }: how what was kept is sent up
  function keepOut() { store.set(outAt(), U.out.length ? JSON.stringify(U.out.filter((o) => !o.files).map(({ id, m, at, tell, b }) => ({ id, m, at, tell, b }))) : null); }

  function sync() {
    if (syncing) { again = true; return syncing; }
    syncing = (async () => {
      do {
        again = false;
        const first = !U.loaded, j = await get(first ? '&last=60' : '&after=' + U.e);
        counts(j); await takeState(j);
        if (first) {
          const n0 = j.rows && j.rows.length ? j.rows[0].n : 0, topN = U.rows.length ? U.rows[U.rows.length - 1].n : 0;
          if (j.older && topN && n0 > topN + 1) { const ids = U.rows.map((r) => r.id); U.rows = []; byId.clear(); say('rows', ids, []); } // a gap: what was kept here is loaded again by scrolling
          else if (j.older && topN) U.older = true;
          U.older = !!j.older; U.later = await laters(j.later);
          const gone = Object.keys(U.things).filter((k) => U.things[k].e > 0 && !(j.things || {})[k]); // taken down while this was closed
          gone.forEach((k) => delete U.things[k]); if (gone.length) say('things', gone, true);
        }
        await takeRows(j.rows || [], first); await takeThings(j.things || {}, first);
        U.e = Math.max(U.e, j.e || 0); if (j.more) again = true;
        if (first) { U.loaded = true; say('loaded'); }
      } while (again);
      say('state'); cache(); flush(); flushLate();
    })().finally(() => { syncing = null; });
    return syncing;
  }
  const laters = async (l) => { const out = []; for (const x of l || []) out.push({ id: x.id, when: x.when, m: await open(x.c, 'm:' + x.id + ':' + O.role) }); return out; };
  U.more = async () => { // older messages
    if (!U.older || !U.rows.length || U.moring) return 0;
    U.moring = true;
    try { const j = await get('&before=' + U.rows[0].n), n = U.rows.length; U.older = !!j.older; await takeRows(j.rows, true, true); return U.rows.length - n; } finally { U.moring = false; }
  };

  // Sending: it shows at once, goes when it can, and only once (the server knows an id it has had).
  U.send = (m, o) => {
    const r = { id: newId(), role: O.role, at: U.now(), m, state: 'sending', tell: o && o.tell != null ? o.tell : 'Sent you a message', b: (o && o.b) || undefined, files: o && o.files, prep: o && o.prep };
    if (o && o.keep) keepFiles(r.id, { ...o.keep, m, at: r.at, tell: r.tell });
    U.out.push(r); keepOut(); say('rows', [r.id], [r]); flush(); return r.id;
  };
  let flushing = false, flushT = 0;
  async function flush() {
    if (flushing || !U.loaded) return; flushing = true; clearTimeout(flushT);
    try {
      const tried = new Set();
      for (let r; (r = U.out.find((x) => x.state !== 'failed' && !tried.has(x.id)));) { // also what was written meanwhile
        tried.add(r.id);
        try {
          if (r.prep) { const p = await r.prep(); r.m = p.m; r.b = p.b; r.prep = null; r.files = null; keepOut(); say('rows', [r.id], []); } // photos and voice notes go up first
          const j = await post({ op: 'send', id: r.id, c: await seal(r.m, 'm:' + r.id + ':' + O.role), b: r.b, tell: r.tell, name: O.name() });
          await takeRows([j.row], true); U.e = Math.max(U.e, 0); cache();
        } catch (e) {
          if (e && (e.stop || e.status === 507)) { r.state = 'failed'; r.why = e.stop ? e.message : 'There is no room left. Delete some photos first.'; say('rows', [r.id], []); continue; }
          if (e && e.status && e.status !== 429 && e.status < 500 && e.status !== 403) { r.state = 'failed'; r.why = e.message; say('rows', [r.id], []); continue; }
          r.state = 'waiting'; say('rows', [r.id], []); flushT = setTimeout(flush, 6000); break;
        }
      }
    } finally { flushing = false; }
  }
  U.retry = (id) => { const r = U.out.find((x) => x.id === id); if (r) { r.state = 'sending'; say('rows', [id], []); flush(); } };
  U.drop = (id) => { keepFiles(id, null); U.out = U.out.filter((x) => x.id !== id); keepOut(); say('rows', [id], []); };
  U.edit = async (id, m) => { const j = await post({ op: 'edit', id, c: await seal(m, 'm:' + id + ':' + O.role) }); await takeRows([j.row], true); cache(); };
  U.react = async (id, e, tell) => { const j = await post({ op: 'mark', id, k: 'r', v: e ? await seal({ e }, 'r:' + id + ':' + O.role) : null, tell: e ? tell : undefined, name: O.name() }); await takeRows([j.row], true); cache(); };
  U.unwrap = async (id) => { const j = await post({ op: 'mark', id, k: 'x', v: { at: U.now() } }); await takeRows([j.row], true); cache(); };
  U.del = async (id) => { const j = await post({ op: 'del', id }); await takeRows([j.row], true); cache(); };
  U.sendLater = async (m, when) => { const id = newId(), j = await post({ op: 'later', id, when, c: await seal(m, 'm:' + id + ':' + O.role), tell: 'Sent you a message', name: O.name() }); U.later = await laters(j.later); say('later'); };
  U.notLater = async (id) => { const j = await post({ op: 'later', id, c: null }); U.later = await laters(j.later); say('later'); };
  let seenSent = 0;
  U.markSeen = () => { if (!O) return; const n = U.rows.length ? U.rows[U.rows.length - 1].n : 0; if (n <= (U.seen[O.role] || 0) || n <= seenSent) return; seenSent = n; U.seen = { ...U.seen, [O.role]: n }; if (!tx({ t: 'seen', n })) post({ op: 'seen', n }).catch(() => { seenSent = 0; }); cache(); say('state'); };
  U.unread = () => { const s = U.seen[U.role] || 0; return U.rows.filter((r) => r.role !== U.role && r.n > s && !r.del && !(r.m && r.m.t === 'c' && !r.m.miss)).length; }; // a call you were both in is nothing new

  // ---------- the things in the house ----------
  // o.was: change it only if nobody else has since (a turn in the game). Answers false when someone was quicker.
  // o.keep: words someone wrote. With no connection they stay on this device and go by themselves later ('wait').
  const lateAt = () => 'beside.late.' + O.room + '.' + O.role;
  let late = {}, lating = false;
  const keepLate = () => store.set(lateAt(), Object.keys(late).length ? JSON.stringify(late) : null);
  function lateBack() {
    try { late = JSON.parse(store.get(lateAt()) || '{}') || {}; } catch (e) { late = {}; }
    const ks = Object.keys(late); if (!ks.length) return;
    for (const k of ks) if (late[k].d == null) delete U.things[k]; else U.things[k] = { d: late[k].d, by: O.role, at: late[k].at || U.now(), e: 0, wait: true };
    say('things', ks, true);
  }
  async function flushLate() {
    if (lating) return; lating = true;
    try { for (const k of Object.keys(late)) if ((await U.thing(k, late[k].d, { keep: true, tell: late[k].tell })) === 'wait') break; } catch (e) { /* the server said no to it */ } finally { lating = false; }
  }
  U.thing = async (k, d, o) => {
    const had = U.things[k];
    if (had && had.shut) throw new Error('This device is still getting its key. Try again in a moment.'); // never write over what it can’t read yet
    if (!(o && o.was != null)) { if (d == null) delete U.things[k]; else U.things[k] = { ...(had || {}), d, by: O.role, at: U.now(), e: (had && had.e) || 0 }; say('things', [k]); } // here at once
    try {
      const j = await post({ op: 'thing', k, v: d == null ? null : await seal(d, 't:' + k), b: o && o.b, was: o && o.was, tell: o && o.tell, name: O.name() });
      if (late[k]) { delete late[k]; keepLate(); }
      if (j.thing) await takeThings({ [k]: j.thing }); cache(); return !j.late;
    } catch (e) {
      if (o && o.keep && !(e && e.status && e.status < 500 && e.status !== 429)) { late[k] = { d: d == null ? null : d, tell: o.tell, at: U.now() }; keepLate(); if (U.things[k]) U.things[k].wait = true; say('things', [k]); return 'wait'; }
      if (late[k]) { delete late[k]; keepLate(); }
      if (!(o && o.was != null)) { if (had) U.things[k] = had; else delete U.things[k]; say('things', [k]); }
      throw e;
    }
  };
  U.get = (k) => (U.things[k] && U.things[k].d) || null;
  U.list = (kind) => Object.entries(U.things).filter(([k, t]) => k.startsWith(kind + ':') && t.d).map(([k, t]) => ({ id: k.slice(kind.length + 1), ...t })).sort((a, b) => a.at - b.at);
  U.nudge = () => post({ op: 'nudge', tell: 'Wants you to come and sit with them', name: O.name() });

  // ---------- photos and voice notes ----------
  U.put = async (bytes, type) => { // type: what it is, so the one who sent it never waits to see it
    const k = rand(32), i = rand(12), id = newId(), key = await SUB.importKey('raw', k, 'AES-GCM', false, ['encrypt']);
    await call('/blob/' + id, { method: 'POST', body: await SUB.encrypt({ name: 'AES-GCM', iv: i }, key, bytes) }, 90000);
    if (type) { const u = URL.createObjectURL(new Blob([bytes], { type })); urls.set(id, Promise.resolve(u)); ready.set(id, u); }
    return { id, k: b64(k), i: b64(i) };
  };
  const urls = new Map(), ready = new Map();
  U.ready = (ref) => ready.get(ref.id) || ''; // already here: it can be shown at once
  U.url = (ref, type) => { // a photo or voice note, unlocked, as something the page can show
    if (!urls.has(ref.id)) urls.set(ref.id, (async () => {
      const buf = await (await call('/blob/' + ref.id, { cache: 'force-cache' }, 60000)).arrayBuffer(), key = await SUB.importKey('raw', un64(ref.k), 'AES-GCM', false, ['decrypt']);
      return URL.createObjectURL(new Blob([await SUB.decrypt({ name: 'AES-GCM', iv: un64(ref.i) }, key, buf)], { type: type || 'image/jpeg' }));
    })().then((u) => { ready.set(ref.id, u); return u; }).catch((e) => { urls.delete(ref.id); throw e; }));
    return urls.get(ref.id);
  };

  // ---------- the live line ----------
  function tx(m) { if (!ws || ws.readyState !== 1) return false; try { ws.send(JSON.stringify(m)); return true; } catch (e) { return false; } }
  U.stand = (p) => tx({ t: 'here', p });
  U.typing = (v, k) => tx({ t: 'typing', on: !!v, k });
  U.do = async (k, d) => tx({ t: 'do', k, d: d == null ? undefined : await seal(d, 'do:' + k).catch(() => undefined) });
  U.ring = (kind) => tx({ t: 'do', k: 'ring', d: { o: 1, d: { k: kind } } }); // voice or video is no secret, and must never wait for a key
  const looking = () => tx({ t: 'on', on: document.visibilityState === 'visible' && document.hasFocus() !== false });
  function connect() {
    if (stopped || !on || (ws && ws.readyState < 2) || document.visibilityState === 'hidden') return;
    clearTimeout(retryT);
    let s; try { s = new WebSocket(new URL(O.base() + '/live?role=' + O.role, location.href).href.replace(/^http/, 'ws'), // whole: older iPhones refuse a short one
      ['beside', O.key()]); } catch (e) { return later(); }
    ws = s; const slow = setTimeout(() => { if (s.readyState === 0) s.close(); }, 9000);
    s.onopen = () => { clearTimeout(slow); if (ws !== s) return; tries = 0; lastPong = Date.now(); U.live = true; cut(false); looking(); sync().catch(() => {}); clearInterval(pingT); pingT = setInterval(() => { if (ws !== s || s.readyState > 1) return; if (Date.now() - lastPong > 65000) { s.close(); lost(s); return; } try { s.send('ping'); } catch (e) { /* closing */ } looking(); }, 25000); say('live'); };
    s.onmessage = (e) => { if (ws !== s) return; lastPong = Date.now(); if (e.data !== 'pong') hear(e.data); };
    s.onclose = (e) => { clearTimeout(slow); if (e.code === 4403 && O.denied) O.denied(); lost(s); }; s.onerror = () => {};
  }
  function lost(s) { if (ws !== s) return; ws = null; U.live = false; U.here = { host: 0, guest: 0 }; clearInterval(pingT); say('live'); say('who'); later(); }
  function later() { if (stopped || !on) return; clearTimeout(retryT); retryT = setTimeout(connect, Math.min(30000, 800 * 2 ** tries++) * (.7 + Math.random() * .6)); }
  async function hear(raw) {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.t === 'hi') { U.off = m.now - Date.now(); seenSent = 0; counts(m, true); say('who'); say('hi'); say('here', other(O.role), U.pose[other(O.role)], true); }
    else if (m.t === 'who') { U.here = m.here; U.last = m.last || U.last; say('who'); }
    else if (m.t === 'here') { U.pose[m.role] = { ...m.p, at: U.now() }; say('here', m.role, m.p); }
    else if (m.t === 'do') say('do', m.role, m.k, m.d === undefined ? undefined : await open(m.d, 'do:' + m.k));
    else if (m.t === 'typing') say('typing', m.role, m.on, m.k);
    else if (m.t === 'seen') { U.seen = m.seen; U.got = m.got; say('state'); cache(); }
    else if (m.t === 'row') {
      if (m.seen) U.seen = m.seen; if (m.e > U.e + 1 || !U.loaded) return void sync().catch(() => {}); // something in between was missed
      await takeRows([m.row]); U.e = Math.max(U.e, m.e); U.n = Math.max(U.n, m.row.n); if (m.row.role !== O.role) tx({ t: 'got', n: m.row.n }); say('state'); cache();
    } else if (m.t === 'thing') { if (m.e > U.e + 1 || !U.loaded) return void sync().catch(() => {}); await takeThings({ [m.k]: m.thing }); U.e = Math.max(U.e, m.e); cache(); }
    else if (m.t === 'keys') sync().catch(() => {});
    else if (m.t === 'board') say('board');
  }

  // o: { room, role, key(), base(), name(), them, denied() }
  U.start = async (o) => {
    O = o; if (navigator.onLine === false) U.cut = true; U.role = o.role; U.them = o.them || ''; await U.boxReady;
    try { const k = JSON.parse(store.get(keysAt()) || '{}'); for (const id in k) K[id] = un64(k[id]); } catch (e) { /* the copies come again */ }
    try { U.out = (JSON.parse(store.get(outAt()) || '[]') || []).map((r) => ({ ...r, role: O.role, state: 'waiting' })); } catch (e) { U.out = []; }
    try { const c = JSON.parse(store.get(cacheAt()) || 'null'); if (c && c.rows) { counts(c); U.here = { host: 0, guest: 0 }; U.cur = c.cur || ''; U.locked = !!U.cur; await takeRows(c.rows, true); await takeThings(c.things || {}, true); say('state'); } } catch (e) { /* no cache */ }
    lateBack();
    on = true; if (Object.keys(K).length) toWorker();
    filesBack().then(flush).catch(() => {});
    const begin = () => sync().then(() => { U.old = false; connect(); }).catch((e) => { if (e && e.status === 404) { U.old = true; say('state'); } if (!stopped) setTimeout(begin, e && e.status === 404 ? 60000 : 5000); });
    begin();
    // Without the live line (some networks), a look every 12 seconds; and each time Beside comes back to the front.
    pollT = setInterval(() => { if (!U.live && U.loaded && document.visibilityState === 'visible') sync().catch(() => {}); }, 12000);
    const back = () => { if (document.visibilityState === 'visible') { if (!U.live) { tries = 0; connect(); } else { looking(); try { ws.send('ping'); } catch (e) { /* closing */ } } if (U.loaded) sync().catch(() => {}); } else looking(); };
    document.addEventListener('visibilitychange', back); addEventListener('focus', looking); addEventListener('blur', looking); addEventListener('online', back); addEventListener('offline', () => { const s = ws; if (s) { lost(s); try { s.close(); } catch (e) { /* closed */ } } cut(true); }); addEventListener('pageshow', (e) => { if (e.persisted) back(); });
  };
  U.stop = () => { stopped = true; on = false; clearInterval(pollT); clearInterval(pingT); if (ws) ws.close(); };
  U.setThem = (n) => { if (n && n !== U.them) { U.them = n; if (O) toWorker(); } };
  U._ = { K, seal, open, b64, un64 };
})();
