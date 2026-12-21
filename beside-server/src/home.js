/* The house the two of them share, kept in the room's Board object (index.js): the messages they leave each other, the
   things in the house (lamps, notes, photos, the plant, a game), and who is in it right now.
   Mo, 21 Dec 2026: "i want it to be like our own super cool private and secure imessage/ whatsapp" and "make the house
   here like a 3d game please, where we can do things and leave eachother messages".

   What the server can and can't see. Each device keeps a private key that never leaves it (its public half, box, is on
   the trusted devices list). The first device to write makes a message key and seals a copy for every listed device
   (wraps); words, photos, voice notes and notes on the wall are locked with it in the browser, so all this file ever
   holds is scrambled bytes (c), who sent them, when, and the message's number.

     GET  /chat?role=&last=60      the latest messages, every thing in the house, and the state
     GET  /chat?role=&after=<e>    only what changed since change number e
     GET  /chat?role=&before=<n>   older messages
     POST /chat {op, role, ...}    send, later (sent at a time they pick), edit, mark (a reaction, or a present opened),
                                   del, seen, thing, nudge ("come in"), keys
     POST, GET /blob/<id>          a locked photo or voice note
     GET  /live?role=              a WebSocket: who is here, where they stand, what they do, and each change at once
                                   (the key goes in Sec-WebSocket-Protocol, never in the address)  */

const ID = /^[A-Za-z0-9_-]{6,40}$/;
const ROLE = /^(host|guest)$/;
const KID = /^[0-9a-f]{16}$/;
const DEV = /^[0-9a-f]{12}$/;
const THING = /^[a-z]{1,16}(:[A-Za-z0-9_-]{1,40})?$/;
const C_MAX = 24000; // one locked message (4,000 characters, whatever the language)
const V_MAX = 40000; // one thing in the house (the drawing on the easel is the big one)
const LATER_MAX = 30; // messages waiting for their time
const LATER_MS = 60 * 864e5;
const NUDGE_MS = 60000;
const WRAP_MAX = 600;
const THINGS_MAX = 400;
const ROWS_MAX = 100000;
const BLOB_MAX = 1900000; // a Durable Object keeps at most 2 MB under one key
const BYTES_MAX = 900e6;
const PAGE = 60;
const SYNC = 300;
const BLOBS_EACH = 6;
const TELL_MAX = 140;
const TELLS = 40; // notifications per person in ten minutes
const LIVE_MAX = 4000; // characters in one live message
const LIVE_RATE = 40; // live messages a second from one device
const ACTIVE_MS = 75000; // they are looking at Beside right now: no notification on top
const POSE_MAX = 600;

const pad = (n) => String(n).padStart(10, '0');
const other = (r) => (r === 'host' ? 'guest' : 'host');
export class Nope extends Error { constructor(m, status = 400) { super(m); this.status = status; } }
const need = (ok, m) => { if (!ok) throw new Nope(m); };
const small = (v, max, what) => {
  need(v != null && typeof v === 'object' && !Array.isArray(v), `That ${what} isn’t right.`);
  need(JSON.stringify(v).length <= max, `That ${what} is too long.`);
  return v;
};
const words = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const fresh = () => ({ e: 0, n: 0, bytes: 0, seen: { host: 0, guest: 0 }, got: { host: 0, guest: 0 }, last: { host: 0, guest: 0 }, pose: { host: null, guest: null }, kids: [], cur: '', later: [] });

export class Home {
  // board: the room's Board (its storage, lock list and notifications)
  constructor(board) {
    this.b = board;
    this.s = board.ctx.storage;
    this.h = fresh();
    this.tells = { host: [], guest: [] };
    this.nudged = { host: 0, guest: 0 };
    this.rate = new Map();
    // A ping is answered without waking the object.
    try { board.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); } catch (e) { /* an older runtime */ }
  }
  async load() { this.h = { ...fresh(), ...((await this.s.get('home')) || {}) }; }

  // ---------- what a page is told ----------
  async state(me) {
    const h = this.h, devs = this.b.lock.devices;
    const mine = (me.dev && (await this.s.get('w:' + me.dev.id))) || {};
    // Listed devices that still lack a copy of a key: any device that has it seals one for them.
    const lack = [];
    if (me.dev && h.kids.length) {
      const all = await this.s.get(devs.filter((d) => d.box).map((d) => 'w:' + d.id));
      for (const d of devs) if (d.box) for (const k of h.kids) if (!((all.get('w:' + d.id) || {})[k])) lack.push([k, d.id]);
    }
    return { now: Date.now(), e: h.e, n: h.n, seen: h.seen, got: h.got, last: h.last, pose: h.pose, here: this.here(), cur: h.cur, kids: h.kids, wraps: mine, lack,
      boxes: devs.filter((d) => d.box).map((d) => ({ id: d.id, role: d.role, box: d.box })), me: me.dev ? me.dev.id : '' };
  }

  async get(me, q) {
    const num = (k) => { const v = Number(q.get(k)); return Number.isInteger(v) && v >= 0 ? v : null; };
    const after = q.has('after') ? num('after') : null, before = q.has('before') ? num('before') : null;
    if (after != null) {
      const log = await this.s.list({ prefix: 'e:', start: 'e:' + pad(after + 1), limit: SYNC });
      const refs = [...log.values()], ms = refs.filter((r) => r[0] === 'm').map((r) => 'm:' + pad(+r.slice(1))), ts = refs.filter((r) => r[0] === 't').map((r) => 't:' + r.slice(1));
      const rows = await this.many(ms), things = await this.many(ts);
      const st = await this.state(me);
      if (refs.length === SYNC) st.e = Number([...log.keys()].pop().slice(2)); // more to come: ask again from there
      return { ...st, rows: [...rows.values()], things: Object.fromEntries([...things].map(([k, v]) => [k.slice(2), v])), more: refs.length === SYNC };
    }
    if (before != null) {
      const rows = await this.s.list({ prefix: 'm:', end: 'm:' + pad(before), reverse: true, limit: PAGE });
      return { rows: [...rows.values()].reverse(), older: rows.size === PAGE };
    }
    const rows = await this.s.list({ prefix: 'm:', reverse: true, limit: PAGE });
    const things = await this.s.list({ prefix: 't:' });
    return { ...(await this.state(me)), rows: [...rows.values()].reverse(), older: rows.size === PAGE, later: await this.laters(q.get('role')), things: Object.fromEntries([...things].filter(([, v]) => v.v != null).map(([k, v]) => [k.slice(2), v])), first: true };
  }
  // storage.get takes at most 128 keys at once
  async many(keys) {
    const out = new Map();
    for (let i = 0; i < keys.length; i += 128) for (const [k, v] of await this.s.get(keys.slice(i, i + 128))) out.set(k, v);
    return out;
  }

  // ---------- changes ----------
  async post(me, o) {
    need(typeof o.role === 'string' && ROLE.test(o.role), 'Say who this is.');
    const role = o.role, now = Date.now();
    if (o.op === 'send') return this.send(role, o, now);
    // A message for later ("when they wake up"): only its writer sees it until then.
    if (o.op === 'later') {
      need(typeof o.id === 'string' && ID.test(o.id), 'That id isn’t right.');
      if (o.c == null) { // not after all
        const i = this.h.later.find((x) => x.id === o.id && x.role === role);
        if (i) { const it = await this.s.get('l:' + i.id); this.h.later = this.h.later.filter((x) => x !== i); await this.s.delete('l:' + i.id); await this.drop(it && it.b); await this.s.put('home', this.h); }
        return { later: await this.laters(role) };
      }
      need(Number.isFinite(o.when) && o.when > now - 60000 && o.when < now + LATER_MS, 'Pick a time in the next two months.');
      const it = { id: o.id, role, when: Math.round(o.when), at: now, c: small(o.c, C_MAX, 'message'), b: this.blobs(o.b), tell: words(o.tell, TELL_MAX), name: words(o.name, 40) };
      if (!this.h.later.some((x) => x.id === o.id)) {
        need(this.h.later.length < LATER_MAX, 'Enough messages are waiting already.');
        this.h.later = this.h.later.concat({ id: it.id, role, when: it.when });
        await this.s.put({ home: this.h, ['l:' + it.id]: it });
        await this.wake();
      }
      return { later: await this.laters(role) };
    }
    if (o.op === 'nudge') {
      if (now - this.nudged[role] < NUDGE_MS) return { again: true };
      this.nudged[role] = now;
      await this.tell(role, o, {}, true);
      return { ok: true };
    }
    if (o.op === 'edit' || o.op === 'mark' || o.op === 'del') {
      need(typeof o.id === 'string' && ID.test(o.id), 'That id isn’t right.');
      const n = await this.s.get('i:' + o.id), old = n && (await this.s.get('m:' + pad(n)));
      if (!old) throw new Nope('That message is gone.', 404);
      let row;
      if (o.op === 'mark') {
        need(o.k === 'r' || o.k === 'x', 'Unknown mark.');
        if (old.del) return { row: old };
        const set = { ...(old[o.k] || {}) };
        if (o.v == null) delete set[role]; else set[role] = small(o.v, 900, 'reaction');
        row = { ...old, [o.k]: set };
      } else {
        need(old.role === role, 'Only the one who wrote it can change it.');
        if (old.del) return { row: old };
        row = o.op === 'edit' ? { ...old, c: small(o.c, C_MAX, 'message'), ed: now } : { n: old.n, id: old.id, role: old.role, at: old.at, del: 1 };
      }
      if (o.op === 'del') await this.drop(old.b);
      await this.save('m:' + pad(old.n), row, old.e, 'm' + old.n);
      this.all({ t: 'row', row, e: this.h.e });
      if (o.op === 'mark' && o.v != null) await this.tell(role, o, {});
      return { row };
    }
    if (o.op === 'seen') { this.seen(role, o.n, true); await this.s.put('home', this.h); return { seen: this.h.seen }; }
    if (o.op === 'thing') {
      need(typeof o.k === 'string' && THING.test(o.k), 'That isn’t in the house.');
      const v = o.v == null ? null : small(o.v, V_MAX, 'thing'), b = this.blobs(o.b);
      const old = await this.s.get('t:' + o.k);
      // was: the version this change was made on (a game's turn). Someone moved meanwhile: nothing changes.
      if (o.was != null && (old ? old.e : 0) !== o.was) return { thing: old || null, k: o.k, late: true };
      if (!old && v == null) return { thing: null, k: o.k };
      if (!old) await this.roomFor();
      const row = { v, by: role, at: now, ...(b.length ? { b } : {}) };
      if (old && old.b) await this.drop(old.b.filter((x) => !b.includes(x)));
      await this.save('t:' + o.k, row, old && old.e, 't' + o.k);
      this.all({ t: 'thing', k: o.k, thing: row, e: this.h.e });
      if (v != null) await this.tell(role, o, {});
      return { thing: row, k: o.k };
    }
    if (o.op === 'keys') return this.keys(me, o, now);
    throw new Nope('Unknown change.');
  }
  async send(role, o, now) {
    need(typeof o.id === 'string' && ID.test(o.id), 'That id isn’t right.');
    const c = small(o.c, C_MAX, 'message'), b = this.blobs(o.b);
    const had = await this.s.get('i:' + o.id);
    if (had) return { row: await this.s.get('m:' + pad(had)), again: true }; // sent twice on a patchy line: once is enough
    need(this.h.n < ROWS_MAX, 'Messages are full.');
    const h = this.h;
    h.n++; h.e++;
    const row = { n: h.n, e: h.e, id: o.id, role, at: now, c, ...(b.length ? { b } : {}) };
    if (!o.late) { // written now, so they have read everything before it (one sent for later says nothing about that)
      h.seen[role] = Math.max(h.seen[role], row.n);
      h.got[role] = Math.max(h.got[role], row.n);
      h.last[role] = now;
    }
    await this.s.put({ home: h, ['m:' + pad(row.n)]: row, ['i:' + row.id]: row.n, ['e:' + pad(row.e)]: 'm' + row.n });
    this.all({ t: 'row', row, e: h.e, seen: h.seen });
    await this.tell(role, o, { c, id: o.id });
    return { row };
  }
  async laters(role) { const out = []; for (const x of this.h.later) if (x.role === role) { const it = await this.s.get('l:' + x.id); if (it) out.push({ id: it.id, when: it.when, c: it.c }); } return out.sort((x, y) => x.when - y.when); }
  async wake() { if (this.h.later.length) await this.s.setAlarm(Math.max(Date.now() + 500, Math.min(...this.h.later.map((x) => x.when)))); }
  // The time came: each one goes out as if it were written now.
  async alarm() {
    const now = Date.now();
    for (const x of this.h.later.filter((x) => x.when <= now + 1000).sort((a, b) => a.when - b.when)) {
      const it = await this.s.get('l:' + x.id);
      if (it) await this.send(it.role, { ...it, op: 'send', late: true }, Date.now());
      this.h.later = this.h.later.filter((y) => y.id !== x.id);
      await this.s.delete('l:' + x.id);
      await this.s.put('home', this.h);
    }
    await this.wake();
  }
  // One row changed: its place in the change log moves to the end, so a page that was away gets it once.
  async save(key, row, oldE, ref) {
    this.h.e++;
    row.e = this.h.e;
    if (oldE) await this.s.delete('e:' + pad(oldE));
    await this.s.put({ home: this.h, [key]: row, ['e:' + pad(row.e)]: ref });
  }
  // The house holds THINGS_MAX things; what was taken down longest ago makes room.
  async roomFor() {
    const all = await this.s.list({ prefix: 't:' });
    if (all.size < THINGS_MAX) return;
    const gone = [...all].filter(([, v]) => v.v == null).sort((x, y) => x[1].at - y[1].at).slice(0, 60);
    need(gone.length, 'The house is full. Take something down first.');
    await this.s.delete(gone.flatMap(([k, v]) => [k, 'e:' + pad(v.e)]).slice(0, 128));
  }
  seen(role, n, tell) {
    const h = this.h;
    if (!Number.isInteger(n) || n < 0) return false;
    const v = Math.min(n, h.n);
    if (v <= h.seen[role]) return false;
    h.seen[role] = v;
    h.got[role] = Math.max(h.got[role], v);
    if (tell) this.all({ t: 'seen', role, seen: h.seen, got: h.got });
    return true;
  }

  // ---------- keys ----------
  // {kid, new: true, was, wraps}: a new message key, unless someone just made one (was: the one this page knew).
  // {kid, wraps}: copies of a key for devices that lack one. A copy is never overwritten, except a device's own.
  async keys(me, o, now) {
    if (!me.dev) throw new Nope('This device isn’t on the list yet.', 403);
    need(typeof o.kid === 'string' && KID.test(o.kid), 'That key isn’t right.');
    need(o.wraps && typeof o.wraps === 'object' && !Array.isArray(o.wraps), 'That key isn’t right.');
    const h = this.h;
    if (o.new === true) {
      if (h.cur !== (o.was || '') || h.kids.includes(o.kid)) return { ...(await this.state(me)), late: true };
      need(o.wraps[me.dev.id], 'That key isn’t right.');
      need(h.kids.length < 200, 'Too many keys.');
    } else need(h.kids.includes(o.kid), 'That key isn’t right.');
    const ids = Object.keys(o.wraps).filter((id) => DEV.test(id) && this.b.lock.devices.some((d) => d.id === id && d.box)).slice(0, 40);
    const have = await this.s.get(ids.map((id) => 'w:' + id));
    const puts = {};
    for (const id of ids) {
      const w = have.get('w:' + id) || {};
      if (w[o.kid] && id !== me.dev.id) continue;
      puts['w:' + id] = { ...w, [o.kid]: { ...small(o.wraps[id], WRAP_MAX, 'key'), by: me.dev.id } };
    }
    if (o.new === true) { h.kids = h.kids.concat(o.kid); h.cur = o.kid; puts.home = h; }
    if (Object.keys(puts).length) await this.s.put(puts);
    this.all({ t: 'keys' });
    return this.state(me);
  }
  async forget(devId) { await this.s.delete('w:' + devId); }

  // ---------- photos and voice notes (locked bytes) ----------
  blobs(v) {
    if (v == null) return [];
    need(Array.isArray(v) && v.length <= BLOBS_EACH && v.every((x) => typeof x === 'string' && ID.test(x)), 'Those photos aren’t right.');
    return v;
  }
  async putBlob(id, buf) {
    need(ID.test(id), 'That id isn’t right.');
    need(buf.byteLength > 0 && buf.byteLength <= BLOB_MAX, 'That’s too big to send.');
    if (await this.s.get('z:' + id)) return { id };
    if (this.h.bytes + buf.byteLength > BYTES_MAX) throw new Nope('There’s no room for more photos. Delete a few old ones first.', 507);
    this.h.bytes += buf.byteLength;
    await this.s.put({ home: this.h, ['blob:' + id]: new Uint8Array(buf), ['z:' + id]: buf.byteLength });
    return { id };
  }
  async getBlob(id) { return ID.test(id) ? this.s.get('blob:' + id) : null; }
  async drop(ids) {
    for (const id of ids || []) {
      const z = await this.s.get('z:' + id);
      if (!z) continue;
      this.h.bytes = Math.max(0, this.h.bytes - z);
      await this.s.delete(['blob:' + id, 'z:' + id]);
    }
  }

  // ---------- live ----------
  socks() { return this.b.ctx.getWebSockets('live').filter((w) => w.readyState === 1); }
  info(ws) { try { return ws.deserializeAttachment() || {}; } catch (e) { return {}; } }
  // How many of each person's devices have Beside open.
  here() { const n = { host: 0, guest: 0 }; for (const w of this.socks()) { const r = this.info(w).role; if (r) n[r]++; } return n; }
  all(m, but) { const s = JSON.stringify(m); for (const w of this.socks()) if (w !== but) { try { w.send(s); } catch (e) { /* closing */ } } }
  join(me, role) {
    const pair = new WebSocketPair(), [client, ws] = Object.values(pair);
    this.b.ctx.acceptWebSocket(ws, ['live', role]);
    ws.serializeAttachment({ role, h: me.h, on: Date.now() });
    const h = this.h;
    ws.send(JSON.stringify({ t: 'hi', now: Date.now(), e: h.e, n: h.n, here: this.here(), pose: h.pose, last: h.last, seen: h.seen, got: h.got }));
    this.all({ t: 'who', here: this.here(), last: h.last }, ws);
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': 'beside' } });
  }
  async message(ws, raw) {
    const a = this.info(ws);
    if (!a.role || typeof raw !== 'string' || raw.length > LIVE_MAX) return;
    if (this.b.lock.on && !this.b.listed(a.h)) { try { ws.close(4403, 'not let in'); } catch (e) {} return; }
    const now = Date.now(), r = this.rate.get(ws) || { at: now, n: 0 };
    if (now - r.at > 1000) { r.at = now; r.n = 0; }
    this.rate.set(ws, r);
    if (++r.n > LIVE_RATE) return;
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'here') { // where their figure is, and what it is doing
      const p = m.p;
      if (!p || typeof p !== 'object' || JSON.stringify(p).length > POSE_MAX) return;
      this.h.pose[a.role] = { ...p, at: now };
      ws.serializeAttachment({ ...a, pose: this.h.pose[a.role], on: now });
      this.all({ t: 'here', role: a.role, p }, ws);
    } else if (m.t === 'do') this.all({ t: 'do', role: a.role, k: String(m.k || '').slice(0, 24), d: m.d }, ws); // a wave, a hug, a dance step
    else if (m.t === 'typing') this.all({ t: 'typing', role: a.role, on: !!m.on, k: m.k === 'voice' ? 'voice' : 'text' }, ws);
    else if (m.t === 'on') ws.serializeAttachment({ ...a, on: m.on ? now : 0 }); // looking at Beside right now, or not
    else if (m.t === 'seen') { if (this.seen(a.role, m.n, true)) await this.s.put('home', this.h); }
    else if (m.t === 'got' && Number.isInteger(m.n) && m.n > this.h.got[a.role]) {
      this.h.got[a.role] = Math.min(m.n, this.h.n);
      this.all({ t: 'seen', role: a.role, seen: this.h.seen, got: this.h.got });
      await this.s.put('home', this.h);
    }
  }
  async left(ws) {
    const a = this.info(ws);
    this.rate.delete(ws);
    if (!a.role) return;
    // After a sleep the object forgets where they stood; the socket kept it.
    if (a.pose && (!this.h.pose[a.role] || a.pose.at > this.h.pose[a.role].at)) this.h.pose[a.role] = a.pose;
    this.h.last[a.role] = Date.now();
    await this.s.put('home', this.h);
    const here = { host: 0, guest: 0 };
    for (const w of this.socks()) if (w !== ws) { const r = this.info(w).role; if (r) here[r]++; }
    this.all({ t: 'who', here, last: this.h.last }, ws);
  }
  // Locked, or a device taken off the list: its line closes at once.
  tidy() { if (this.b.lock.on) for (const w of this.socks()) if (!this.b.listed(this.info(w).h)) { try { w.close(4403, 'not let in'); } catch (e) {} } }

  // ---------- the notification ----------
  // tell: plain words chosen by the page that never hold the message itself ("Sent you a photo."). The locked message
  // rides along when it is small, so the other device can open it by itself and show the words; Apple, Google and this
  // server can't. Nothing is sent while they are looking at Beside.
  async tell(role, o, extra, always) {
    const body = words(o.tell, TELL_MAX);
    if (!body) return;
    const now = Date.now(), to = other(role), log = (this.tells[role] = this.tells[role].filter((t) => now - t < 600e3));
    if (log.length >= TELLS) return;
    if (!always && this.socks().some((w) => { const a = this.info(w); return a.role === to && a.on && now - a.on < ACTIVE_MS; })) return;
    log.push(now);
    const c = extra.c && JSON.stringify(extra.c).length <= 2200 ? extra.c : undefined;
    const go = o.op === 'thing' || o.op === 'nudge' ? 'home' : 'chat';
    try { await this.b.sendTell(role, words(o.name, 40) || (role === 'host' ? 'Mo' : 'Semal'), body, { c, id: extra.id, go }); } catch (e) { /* saved either way */ }
  }
}
