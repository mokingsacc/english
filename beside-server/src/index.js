/* Beside's call server. It speaks the PeerJS server protocol, so the PeerJS client in Beside works
   unchanged: each browser keeps one WebSocket open with its id, and OFFER / ANSWER / CANDIDATE / LEAVE
   messages are passed to the browser they're addressed to. One Durable Object holds every socket, so
   two browsers anywhere in the world always meet in the same place. It never sees the picture or sound.

   /peerjs/health   is it up (Beside checks this before choosing a server)
   /peerjs/turn     short-lived relay passwords (Cloudflare TURN) for networks that block direct calls;
                    ?room= with the x-beside-key header: once that room is locked, only for its listed devices
   .../peerjs/id    a fresh random id (PeerJS asks for one when it isn't given one)
   .../peerjs?id=   the WebSocket
   /peerjs/board/<room>   the Together board: GET it, or POST one change ({op, ...}); one Durable Object per room.
                          A heart ({op: 'think', role}) also pings the other person's devices.
   /peerjs/board/<room>/photo/<id>   a "thinking of you" photo
   /peerjs/board/<room>/push   POST: let this device ring ({role, name, open, web|voip, alert}), or {off} to stop
   /peerjs/board/<room>/ring   POST {role, name}: ring the other person's devices; GET: the last ring
   /peerjs/board/<room>/chat, /blob/<id>, /live   their messages, the things in the house and who is in it (home.js)
   /peerjs/board/<room>/talk   POST {text, by, zone}: one sentence becomes to-dos, events or a countdown (Claude reads it)
   /peerjs/board/<room>/hello  POST {role, name, kind, pub, ask, recover}: this device says hello with its key (trusted devices, below).
                               One listed with the recovery code is named on the other listed devices.
   /peerjs/push/key            the public key browsers need to say yes to rings */

import { sendWeb, sendVoip, sendAlert, vapidPublic, pushHostOk } from './push.js';
import { Home, Nope } from './home.js';
import { understand, toOps, TalkError, TALK_ZONES, TALK_MAX } from './talk.js';

const STALE_MS = 120000; // PeerJS beats every 5 s (up to ~60 s in a hidden, throttled tab); silent longer = a dead line
const QUEUE_MS = 5000; // like peerjs-server: hold a message for a browser that's reconnecting, then EXPIRE
const TURN_TTL = 12 * 3600; // open (and a page from before that sends no room)
const TURN_LOCKED_TTL = 3600; // locked: a listed device's relay passwords last an hour (the page renews them in good time)
const JSON_H = { 'content-type': 'application/json', 'cache-control': 'no-store' };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (p === '/peerjs/health') return new Response('{"ok":true}', { headers: { ...JSON_H, 'access-control-allow-origin': '*' } });
    if (p === '/peerjs/turn') return turn(req, env);
    if (p.startsWith('/peerjs/board/')) return board(req, env, p);
    if (p === '/peerjs/push/key') return new Response(JSON.stringify({ key: vapidPublic(env) }), { headers: { ...JSON_H, ...CORS } });
    if (/\/peerjs\/id$/.test(p)) return new Response(crypto.randomUUID(), { headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
    if (/\/peerjs$/.test(p) && req.headers.get('upgrade') === 'websocket') {
      return env.LOBBY.get(env.LOBBY.idFromName('lobby')).fetch(req);
    }
    return new Response('Not found', { status: 404 });
  },
};

// Only Beside's own pages get relay passwords (a page elsewhere can't set these headers).
function ownPage(req) {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  const o = req.headers.get('origin') || req.headers.get('referer') || '';
  if (!o) return !!site;
  try { return new URL(o).host === new URL(req.url).host; } catch (e) { return false; }
}

// One room only. The optional Worker secret HOME_ROOM is the SHA-256 (hex) of the room code. Once it is set, every
// board route and the relay passwords answer for that room alone, so a made-up room name gets nothing (and can't spend
// the AI key on Say it). Set it once, in beside-server/ on a Mac, typing the room code at the silent prompt (so it is
// never written down or kept in the shell's history):
//   read -rs R && printf %s "$R" | shasum -a 256 | cut -c1-64 | npx -y wrangler@4.151.0 secret put HOME_ROOM; unset R
// Unset (wrangler secret delete HOME_ROOM), any room works, as before. A New link needs it set again, for the new code.
async function homeRoom(env, room) {
  return !env.HOME_ROOM || (await sha(room)) === String(env.HOME_ROOM).trim().toLowerCase();
}

// The page sends its room and its key. Locked: only a listed device gets passwords, and they last an hour; anyone else
// gets none. Open, or no room (a page from before): as before, 12 hours.
async function turn(req, env) {
  const none = (status) => new Response('{"iceServers":[]}', { status, headers: JSON_H });
  if (!env.TURN_KEY_ID || !env.TURN_KEY_TOKEN) return none(200);
  if (!ownPage(req)) return none(403);
  let ttl = TURN_TTL;
  const room = new URL(req.url).searchParams.get('room');
  if (room != null) {
    if (!ROOM_RE.test(room) || !(await homeRoom(env, room))) return none(403);
    // The lock lives in the room's Board: ask it whether this key is listed (only this Worker can reach /turn there).
    const b = await env.BOARD.get(env.BOARD.idFromName(room)).fetch('https://board/turn', { headers: { 'x-beside-key': req.headers.get('x-beside-key') || '' } });
    const s = b.ok ? await b.json() : null;
    if (!s) return none(502);
    if (s.on && !s.listed) return none(403);
    if (s.on) ttl = TURN_LOCKED_TTL;
  }
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env.TURN_KEY_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ ttl }),
  });
  if (!r.ok) return new Response('{"iceServers":[]}', { status: 502, headers: JSON_H });
  const j = await r.json();
  // Browsers block port 53, so those addresses would only time out.
  const iceServers = (j.iceServers || []).map((s) => ({
    ...s,
    urls: [].concat(s.urls).filter((u) => !/:53(\?|$)/.test(u)),
  })).filter((s) => s.urls.length);
  return new Response(JSON.stringify({ iceServers, ttl }), { headers: JSON_H });
}

// ---------- the Together board ----------
const CORS = { 'access-control-allow-origin': '*' };
const ROOM_RE = /^[A-Za-z0-9_]{4,40}$/;
const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
const TEXT_MAX = 300;
const NAME_MAX = 40;
const TODO_MAX = 200;
const EVENT_MAX = 300;
const THINK_KEEP = 200; // hearts kept, both people together (each about 100 bytes; photos are kept apart, one key each)
const PHOTO_MAX = 400 * 1024; // bytes, after the browser shrinks it
const BODY_MAX = 700 * 1024; // the photo as base64 plus the rest
const AT_MIN = Date.UTC(2000, 0, 1);
const AT_MAX = Date.UTC(2100, 0, 1);
const PHOTO_RE = /^data:image\/(jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

const plain = (msg, status = 400) => new Response(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...CORS } });

async function board(req, env, p) {
  const m = p.match(/^\/peerjs\/board\/([^/]*)(\/(?:photo|blob)\/([^/]+)|\/(push|ring|talk|hello|chat|live))?\/?$/);
  // HOME_ROOM set: any other room isn't here at all (not even a preflight).
  if (env.HOME_ROOM && !(m && (await homeRoom(env, m[1])))) return plain('Not found', 404);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...CORS, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, x-beside-key', 'access-control-max-age': '86400' } });
  }
  if (!m) return plain('Not found', 404);
  if (!ROOM_RE.test(m[1])) return plain('That board name isn’t right: use 4 to 40 letters, numbers or _.');
  if (m[3] && !ID_RE.test(m[3])) return plain('Not found', 404);
  const blob = m[2] && m[2].startsWith('/blob/');
  const post = req.method === 'POST' && (!m[3] || blob) && m[4] !== 'live', get = req.method === 'GET' && m[4] !== 'push' && m[4] !== 'talk' && m[4] !== 'hello';
  if (!post && !get) return plain('Only GET and POST work here.', 405);
  return env.BOARD.get(env.BOARD.idFromName(m[1])).fetch(req);
}

// Each check returns an error message, or the cleaned value.
class Bad extends Error {}
function text(v, what, max = TEXT_MAX, optional = false) {
  if (v == null || v === '') { if (optional) return ''; throw new Bad(`Please write the ${what}.`); }
  if (typeof v !== 'string') throw new Bad(`The ${what} must be text.`);
  const s = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s && !optional) throw new Bad(`Please write the ${what}.`);
  if (s.length > max) throw new Bad(`The ${what} is too long (at most ${max} characters).`);
  return s;
}
function when(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < AT_MIN || v > AT_MAX) throw new Bad('That date isn’t right.');
  return Math.round(v);
}
function newId(v) {
  if (v == null) return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  if (typeof v !== 'string' || !ID_RE.test(v)) throw new Bad('That id isn’t right.');
  return v;
}
function oldId(v) {
  if (typeof v !== 'string' || !ID_RE.test(v)) throw new Bad('That id isn’t right.');
  return v;
}

const SUBS_MAX = 12;
const RING_GAP = 8000; // one ring per room every 8 s at most
const HEART_GAP = 2000; // one heart ping per person every 2 s at most: the page's heart button rests 2.5 s, so every heart tapped pings
const HEART_KEEP = 24 * 3600; // seconds a heart's ping waits for a device that is off or out of signal, as long as it stays on the wall
// Whose clock a ping lands on: the host is Mo in London, the guest is Semal in Los Angeles (as the page's house has it).
const HOME = { host: 'Europe/London', guest: 'America/Los_Angeles' };
const hourIn = (zone, t) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(t));
const RING_RE = /^(host|guest)$/;
const VOIP_RE = /^[0-9a-f]{64,200}$/;
const TALK_DAY = 60; // sentences per board per day
const TALK_ALL_DAY = 200; // sentences per day across every board, so made-up board names can't run up a bill

// ---------- trusted devices ----------
// Mo, 13 Nov 2026: "ok we need some security then, what do you propose, anyway only we can access this link and no one
// else can". The link used to be the only lock. Now each device makes its own random key and sends it with every
// request in the x-beside-key header. The server never keeps the key: only h = SHA-256(key), to know the device again,
// and p = SHA-256(key + ':photo'), a token that only opens photos (a picture on the page can't send a header, so its
// address carries p, never the key). Each device also makes an ECDSA P-256 key pair and sends its public key (pub);
// a call never passes through here, so the two pages check each other's signature with it when a call starts.
// Nothing secret about one device ever goes to another.
// While the room is open (the default) a device is listed the first time it says hello, and nothing else changes.
// Once locked, every route answers 403 to a device that isn't listed; a new device can only ask (and shows a code the
// people compare), a listed one lets it in, and the recovery code made at Lock lists a device when nobody can.
// A device can only remove devices added after it, so a device that got in while the room was open can't push out
// the ones that were there first. The recovery code removes any device (the earliest too, or the one in hand).
// Lock also makes the room's call id (cid): the call server's links are named by it instead of the room code, and only
// a listed device is given it, so the old link alone no longer reaches the call layer. A new one at each Lock, and at
// each Remove while locked (the removed device knew it); none while open (the room code is used, as before).
const KEY_RE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes, base64url: a key, a photo token, and pub's x and y
const DEV_RE = /^[0-9a-f]{12}$/; // a device's id: the first 12 hex of h
const DEVICES_MAX = 20;
const IDLE_MS = 24 * 3600e3; // open and full: only a device not seen for a day makes room for a new one
const ASKS_MAX = 5;
const HOUR = 3600e3;
const ASKS_HOUR = 10; // new asks per room per hour
const TRIES_HOUR = 5; // wrong recovery codes per room per hour
const ASK_MS = 24 * HOUR; // an ask nobody answered goes after a day
const SEEN_MS = 60e3; // "last seen" is written at most once a minute
const KIND_MAX = 24;
const LOCK_OPS = ['lock', 'letin', 'refuse', 'forget'];
const NOT_IN = 'This device isn’t let in yet.';
const REC_ABC = 'ACDEFGHJKMNPQRTUVWXY34679'; // letters and digits with no look-alikes
const EC = { name: 'ECDSA', namedCurve: 'P-256' };
const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const b64u = (d) => btoa(String.fromCharCode(...d)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function sha(s) { return Array.from(await digest(s), (x) => x.toString(16).padStart(2, '0')).join(''); }
// A recovery code as typed: capitals, no spaces or dashes.
const recNorm = (s) => s.toUpperCase().replace(/[\s-]+/g, '');
// A call id: 16 random bytes as hex (a PeerJS id may only hold letters and digits, with single - or _ between them).
const newCid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
const FULL = `The list is full (${DEVICES_MAX}). Remove a device on one that is let in, then try again.`;
// The city a request came from, as Cloudflare sees it (never an address), or ''.
function placeOf(req) {
  const c = req.cf || {};
  return [c.city, c.country].filter((x) => typeof x === 'string' && x).join(', ').slice(0, 60);
}
function recoveryCode() {
  let s = '';
  while (s.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 250 && s.length < 12) s += REC_ABC[b % REC_ABC.length];
  return s;
}
// A device's public key: exactly {kty: 'EC', crv: 'P-256', x, y}, and a real point. Missing: null (an older page).
async function pubKey(v, alg = EC, use = ['verify']) {
  if (v == null) return null;
  const bad = new Bad('This device’s key isn’t right. Reload Beside.');
  if (typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join() !== 'crv,kty,x,y') throw bad;
  if (v.kty !== 'EC' || v.crv !== 'P-256' || !KEY_RE.test(v.x) || !KEY_RE.test(v.y)) throw bad;
  const pub = { kty: 'EC', crv: 'P-256', x: v.x, y: v.y };
  try { await crypto.subtle.importKey('jwk', pub, alg, false, use); } catch (e) { throw bad; }
  return pub;
}

export class Board {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env || {};
    this.b = null;
    this.subs = [];
    this.ring = null;
    this.hearts = {}; // when each person last pinged the other
    this.lock = { on: false, devices: [], asks: [] };
    this.home = new Home(this); // messages, the house, and who is in it
    ctx.blockConcurrencyWhile(async () => {
      this.b = (await ctx.storage.get('board')) || { v: 0, countdown: null, todos: [], events: [], thinks: [] };
      this.subs = (await ctx.storage.get('subs')) || [];
      this.ring = (await ctx.storage.get('ring')) || null;
      this.lock = (await ctx.storage.get('lock')) || this.lock;
      await this.home.load();
    });
  }

  // Who is asking: the hash of the key they sent, and their listed device if it is one. A photo's address may carry
  // the device's photo token instead (it opens photos and nothing else).
  async who(req, url) {
    // A WebSocket can't send a header of its own, so its key comes as the second protocol it offers: "beside, <key>".
    const k = req.headers.get('x-beside-key') || (/\/live\/?$/.test(url.pathname) && (req.headers.get('sec-websocket-protocol') || '').split(',').map((x) => x.trim())[1]) || '';
    let h = '', dev = null;
    if (KEY_RE.test(k)) {
      h = await sha(k);
      dev = this.lock.devices.find((d) => d.h === h) || null;
    } else if (req.method === 'GET' && /\/photo\//.test(url.pathname)) {
      const p = url.searchParams.get('k') || '';
      if (KEY_RE.test(p)) dev = this.lock.devices.find((d) => d.p === p) || null;
    }
    if (dev && Date.now() - dev.seen > SEEN_MS) { dev.seen = Date.now(); dev.place = placeOf(req) || dev.place; await this.ctx.storage.put('lock', this.lock); }
    return { k: h ? k : '', h, dev };
  }
  listed(h) { return !!h && this.lock.devices.some((d) => d.h === h); }
  // The list as a listed device sees it (only ever a listed one): never anyone's h or p; pub is public, for the check at
  // a call's start. Locked, it carries the call id.
  lockView(h) {
    const L = this.lock, now = Date.now(), role = (L.devices.find((d) => d.h === h) || {}).role;
    // place: roughly where a device was last seen (its city). Only for your own devices, and for one asking to come in.
    return {
      on: L.on,
      ...(L.on && L.cid ? { cid: L.cid } : {}),
      devices: L.devices.map((d) => ({ id: d.id, label: d.label, role: d.role, kind: d.kind, added: d.added, seen: d.seen, pub: d.pub, box: d.box, me: d.h === h, ...(d.place && d.role === role ? { place: d.place } : {}) })),
      asks: L.asks.filter((a) => now - a.at < ASK_MS).map((a) => ({ id: a.id, label: a.label, kind: a.kind, at: a.at, ...(a.place ? { place: a.place } : {}) })),
      // a device that rings but isn't on the list (it hasn't opened Beside since the update): Lock stops its rings
      strays: this.subs.some((s) => !this.listed(s.h)),
    };
  }
  // Puts a device on the list. Full: the device seen longest ago makes room, but only one not seen for a day, so a
  // device someone is using now is never pushed off. False when none can (nothing changes).
  enlist(d, now) {
    const L = this.lock;
    if (L.devices.length >= DEVICES_MAX) {
      const i = L.devices.reduce((i, x, j) => (x.seen < L.devices[i].seen ? j : i), 0);
      if (now - L.devices[i].seen < IDLE_MS) return false;
      L.devices.splice(i, 1);
    }
    L.devices.push({ ...d, added: now, seen: now });
    L.asks = L.asks.filter((a) => a.h !== d.h);
    return true;
  }
  // A recovery code tried (its hash): null when right, else [status, why]. A wrong one counts: 5 an hour per room.
  recTry(rh, now) {
    const L = this.lock;
    L.fails = (L.fails || []).filter((t) => now - t < HOUR);
    if (L.fails.length >= TRIES_HOUR) return [429, 'Too many tries. Try again in an hour.'];
    if (!L.rec || rh !== L.rec) { L.fails.push(now); return [403, 'That code isn’t right.']; }
    return null;
  }
  // Asks older than a day go. True when one went.
  tidy(now) {
    const n = this.lock.asks.length;
    this.lock.asks = this.lock.asks.filter((a) => now - a.at < ASK_MS);
    return this.lock.asks.length !== n;
  }

  // A device opening Beside: listed (seen again), listed now (the room is open), or, locked, kept out. {ask: true}
  // (the "Ask to come in" button) adds or refreshes its ask; a plain hello only says whether it is still asked, so a
  // "No" stays a no while the page keeps checking. {recover: code} lists it with the recovery code made at Lock.
  // A page from before key pairs sends no pub: never listed, and while open it carries on exactly as before.
  async hello(req, me) {
    const raw = await req.text();
    if (raw.length > 2000) return plain('That’s too big.');
    let o, role, label, kind, pub, box;
    try { o = JSON.parse(raw); } catch (e) { return plain('That couldn’t be read.'); }
    if (!o || typeof o !== 'object') return plain('That couldn’t be read.');
    try {
      if (typeof o.role !== 'string' || !RING_RE.test(o.role)) throw new Bad('Say who this device belongs to.');
      role = o.role;
      kind = text(o.kind, 'device', KIND_MAX, true) || 'browser';
      label = (text(o.name, 'name', NAME_MAX, true) || (role === 'host' ? 'Host' : 'Guest')) + ', ' + kind;
      pub = await pubKey(o.pub);
      box = await pubKey(o.box, { name: 'ECDH', namedCurve: 'P-256' }, []); // what this device's copy of the message key is sealed with
    } catch (e) {
      if (e instanceof Bad) return plain(e.message);
      throw e;
    }
    const L = this.lock;
    if (!me.h || !pub) return L.on ? this.reply({ in: false, asked: false }, 403) : this.reply({ in: true, lock: null });
    const p = b64u(await digest(me.k + ':photo'));
    const rec = typeof o.recover === 'string' && o.recover.trim() && o.recover.length <= 40 ? await sha(recNorm(o.recover)) : '';
    // From here to the write there is no other await, so two hellos at once can't undo each other.
    const now = Date.now();
    const place = placeOf(req);
    const me1 = { id: me.h.slice(0, 12), h: me.h, pub, p, label, role, kind, ...(box ? { box } : {}), ...(place ? { place } : {}) };
    let write = this.tidy(now), joined = false;
    const out = async (status, msg) => {
      if (write) await this.ctx.storage.put('lock', L);
      return this.reply({ in: false, asked: L.asks.some((a) => a.h === me.h), ...(msg ? { msg } : {}) }, status);
    };
    const dev = L.devices.find((d) => d.h === me.h);
    if (dev) {
      if (now - dev.seen > SEEN_MS || ['label', 'role', 'kind', 'p'].some((f) => dev[f] !== me1[f]) || JSON.stringify(dev.pub) !== JSON.stringify(pub) || (box && JSON.stringify(dev.box) !== JSON.stringify(box))) {
        // A new box: this device lost the old one, so its sealed copies are no use to it and it needs new ones.
        if (box && dev.box && JSON.stringify(dev.box) !== JSON.stringify(box)) await this.home.forget(dev.id);
        Object.assign(dev, { seen: now, label, role, kind, p, pub, ...(box ? { box } : {}), ...(place ? { place } : {}) });
        write = true;
      }
    } else if (!L.on) {
      // A full list where every device was seen today: this one carries on unlisted, as a page from before would.
      if (!this.enlist(me1, now)) { if (write) await this.ctx.storage.put('lock', L); return this.reply({ in: true, lock: null }); }
      write = true;
    } else if (rec) {
      const why = this.recTry(rec, now); // the code stays good until the next Lock makes a new one
      write = true;
      if (why) return out(why[0], why[1]);
      if (!this.enlist(me1, now)) return out(403, FULL);
      joined = true;
    } else {
      if (o.ask === true) {
        const had = L.asks.find((a) => a.h === me.h);
        if (!had) {
          L.askLog = (L.askLog || []).filter((t) => now - t < HOUR);
          if (L.askLog.length >= ASKS_HOUR) return out(429, 'Too many devices asked to come in. Try again in an hour.');
          L.askLog.push(now);
        }
        // pub and p are kept with the ask, so Let in on another device can list it
        L.asks = L.asks.filter((a) => a !== had).concat({ ...me1, at: now }).slice(-ASKS_MAX);
        write = true;
      }
      return out(403);
    }
    if (write) await this.ctx.storage.put('lock', L);
    if (joined) {
      try { await this.sendNotice(`A new device joined with the recovery code: ${label}. If this was not you, open Trusted devices and remove it.`, [me.h]); } catch (e) { /* listed either way */ }
    }
    return this.reply({ in: true, lock: this.lockView(me.h) });
  }

  // Lock, Unlock, Let in, No and Remove, from a listed device. Everything is checked before anything changes.
  // rec: the hash of a fresh recovery code, kept when this turns the lock on. byCode: Remove with the right recovery
  // code (checked already), which may remove any device, this one too.
  lockOp(o, h, rec, byCode) {
    const L = this.lock, now = Date.now();
    const dev = h && L.devices.find((d) => d.h === h);
    if (!dev) return false;
    this.tidy(now);
    if (o.op === 'lock') {
      if (typeof o.on !== 'boolean') throw new Bad('“on” must be true or false.');
      if (o.on && !(L.devices.some((d) => d.role === 'host') && L.devices.some((d) => d.role === 'guest'))) throw new Bad('Open Beside once on both people’s devices first, so they are listed.');
      if (o.on && !L.on) {
        L.rec = rec;
        L.cid = newCid();
        // Rings and hearts go only to listed devices from now on: a ring registration no listed device made goes.
        this.subs = this.subs.filter((s) => this.listed(s.h));
      }
      if (!o.on) delete L.cid; // open: calls use the room code again
      L.on = o.on;
      return true;
    }
    if (typeof o.id !== 'string' || !DEV_RE.test(o.id)) throw new Bad('That device isn’t right.');
    if (o.op === 'letin') {
      const a = L.asks.find((x) => x.id === o.id);
      if (!a) return true; // already let in, or the ask went
      if (!L.devices.some((d) => d.h === a.h)) {
        if (L.devices.length >= DEVICES_MAX) throw new Bad(`The list is full (${DEVICES_MAX}). Remove a device first.`);
        L.devices.push({ id: a.id, h: a.h, pub: a.pub, box: a.box, place: a.place, p: a.p, label: a.label, role: a.role, kind: a.kind, added: now, seen: a.at });
      }
      L.asks = L.asks.filter((x) => x !== a);
    } else if (o.op === 'refuse') {
      L.asks = L.asks.filter((x) => x.id !== o.id);
    } else {
      const x = L.devices.find((d) => d.id === o.id);
      if (!x) return true; // already gone
      if (!byCode && x === dev) throw new Bad('This is the device you’re using, so it stays on the list.');
      if (!byCode && !(x.added > dev.added)) throw new Bad('This device can only remove devices added after it.');
      L.devices = L.devices.filter((d) => d !== x);
      this.subs = this.subs.filter((s) => s.h !== x.h); // it doesn't ring any more either
      if (L.on) L.cid = newCid(); // it knew the call id: a new one, so the old one reaches nobody
    }
    return true;
  }

  // Where a ring should open on this device: Beside's own address only.
  openLink(v, req) {
    try {
      const u = new URL(String(v || ''));
      const own = new URL(req.url);
      const okHost = u.host === 'sitbeside.pages.dev' || u.host === own.host || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(u.host);
      if ((u.protocol === 'https:' || u.hostname === 'localhost' || u.hostname === '127.0.0.1') && okHost && String(v).length < 300) return u.href;
    } catch (e) {}
    throw new Bad('That link isn’t Beside’s.');
  }

  // me: who is asking. A listed device's registration carries its h, so Lock and Remove know whose rings these are.
  async push(o, req, me) {
    const role = typeof o.role === 'string' && RING_RE.test(o.role) ? o.role : null;
    const key = o.voip ? 'voip:' + o.voip : o.web && o.web.endpoint ? 'web:' + o.web.endpoint : o.endpoint ? 'web:' + o.endpoint : null;
    if (!key) throw new Bad('Nothing to ring.');
    let subs = this.subs.filter((s) => s.key !== key);
    if (o.off) {
      if (subs.length === this.subs.length) return { on: false };
      this.subs = subs;
      await this.ctx.storage.put('subs', subs);
      return { on: false };
    }
    if (!role) throw new Bad('Say who this device belongs to.');
    const s = { key, role, name: text(o.name, 'name', NAME_MAX, true), open: this.openLink(o.open, req), at: Date.now() };
    if (me.dev && me.h) s.h = me.h;
    if (o.voip) {
      if (typeof o.voip !== 'string' || !VOIP_RE.test(o.voip)) throw new Bad('That device code isn’t right.');
      s.kind = 'voip'; s.token = o.voip; s.env = o.env === 'sandbox' ? 'sandbox' : 'production';
      if (typeof o.alert === 'string' && VOIP_RE.test(o.alert)) s.alert = o.alert; // the app's notification token, for hearts
    } else {
      const w = o.web || {};
      if (typeof w.endpoint !== 'string' || w.endpoint.length > 1000 || !pushHostOk(w.endpoint, this.env)) throw new Bad('This browser’s ring address isn’t one Beside knows.');
      if (!w.keys || typeof w.keys.p256dh !== 'string' || typeof w.keys.auth !== 'string' || w.keys.p256dh.length > 200 || w.keys.auth.length > 100) throw new Bad('This browser’s ring keys are missing.');
      s.kind = 'web'; s.endpoint = w.endpoint; s.keys = { p256dh: w.keys.p256dh, auth: w.keys.auth };
    }
    subs = [s].concat(subs).slice(0, SUBS_MAX);
    this.subs = subs;
    await this.ctx.storage.put('subs', subs);
    return { on: true, devices: subs.filter((x) => x.role === role).length };
  }

  // Locked: rings and heart pings reach listed devices only.
  rings(s) { return !this.lock.on || this.listed(s.h); }

  async sendRing(o) {
    if (typeof o.role !== 'string' || !RING_RE.test(o.role)) throw new Bad('Say who is ringing.');
    const now = Date.now();
    if (this.ring && now - this.ring.at < RING_GAP && this.ring.role === o.role) return { sent: this.ring.sent || 0, again: true };
    const name = text(o.name, 'name', NAME_MAX, true) || (o.role === 'host' ? 'Your person' : 'Your guest');
    const id = newId();
    const to = this.subs.filter((s) => s.role !== o.role && this.rings(s));
    this.ring = { id, role: o.role, name, at: now, sent: 0 };
    const results = await Promise.all(to.map((s) => {
      const ring = { id, name, from: o.role, link: s.open };
      return (s.kind === 'voip'
        ? sendVoip(this.env, s, { ring })
        : sendWeb(this.env, s, { title: name + ' is calling', body: 'Tap to join on Beside.', url: s.open, id, tag: 'beside-ring' })
      ).catch(() => 'fail');
    }));
    const gone = new Set(to.filter((s, i) => results[i] === 'gone').map((s) => s.key));
    if (gone.size) this.subs = this.subs.filter((s) => !gone.has(s.key));
    this.ring.sent = results.filter((r) => r === 'ok').length;
    await this.ctx.storage.put({ subs: this.subs, ring: this.ring });
    const names = [...new Set(to.filter((s) => !gone.has(s.key) && s.name).map((s) => s.name))];
    return { sent: this.ring.sent, devices: to.length - gone.size, gone: gone.size, names };
  }

  // A heart was saved: a soft ping on the other person's devices. Never stops the heart itself being saved.
  // (Mo, 10 Nov 2026: "whenever we send hearts the notifications appear straight away".) The ping is held a day for a
  // device that can't be reached just then (it used to be dropped at once, or after a minute in a browser), tried once
  // more if the push service didn't take it, and on the iPhone it comes through a Focus or a notification summary
  // (Time Sensitive). Only late at night there (11 pm to 6 am, when the house on Home says a heart will wait) is it an
  // ordinary notification, which a Sleep Focus keeps quiet until morning.
  async sendHeart(role, t) {
    const now = Date.now();
    if (now - (this.hearts[role] || 0) < HEART_GAP) return;
    this.hearts[role] = now;
    const title = (t.from || 'Your person') + ' is thinking of you';
    const body = t.note ? t.note.slice(0, 140) : t.photo ? 'They sent you a photo.' : 'Open Beside to send one back.';
    const hour = hourIn(HOME[role === 'host' ? 'guest' : 'host'], now);
    const level = hour >= 23 || hour < 6 ? 'active' : 'time-sensitive';
    const to = this.subs.filter((s) => s.role !== role && (s.kind === 'web' || s.alert) && this.rings(s));
    await this.notify(to, { kind: 'heart', title, body, tag: 'beside-heart' },
      { aps: { alert: { title, body }, sound: 'ping.wav', 'thread-id': 'beside-hearts', 'interruption-level': level }, kind: 'heart' }, 'heart');
  }

  // Mo, 14 Nov 2026: "will i be notified each time a device is added". A device listed with the recovery code, or let
  // in, tells every other listed device of both people (never the new one, nor the one that let it in). A security
  // notice, so it comes through a Focus at any hour. Never stops the device being listed.
  async sendNotice(body, skip) {
    const title = 'Beside';
    const to = this.subs.filter((s) => this.listed(s.h) && !skip.includes(s.h) && (s.kind === 'web' || s.alert));
    // kind 'heart' on the web: every page's service worker, an older one too, shows it as a gentle notification that
    // opens Beside (any other kind rings). Its own tag keeps it apart from hearts.
    await this.notify(to, { kind: 'heart', title, body, tag: 'beside-device' },
      { aps: { alert: { title, body }, sound: 'default', 'thread-id': 'beside-devices', 'interruption-level': 'time-sensitive' }, kind: 'device' }, 'device');
  }

  // A gentle notification on each of these devices: a web push, or the app's ordinary notification (never a call
  // screen). Held a day for a device that is off, and tried once more if the push service didn't take it.
  async notify(to, web, app, topic) {
    if (!to.length) return;
    const once = (s) => (s.kind === 'web' ? sendWeb(this.env, s, { ...web, url: s.open }, topic, HEART_KEEP) : sendAlert(this.env, s, app, HEART_KEEP)).catch(() => 'fail');
    const results = await Promise.all(to.map(async (s) => { const r = await once(s); return r === 'fail' ? once(s) : r; }));
    const gone = to.filter((s, i) => results[i] === 'gone');
    if (!gone.length) return;
    // A web device that is gone is forgotten; the app keeps ringing and only loses its notification token.
    this.subs = this.subs.filter((s) => !(s.kind === 'web' && gone.includes(s))).map((s) => (gone.includes(s) ? { ...s, alert: undefined } : s));
    await this.ctx.storage.put('subs', this.subs);
  }

  // One sentence: Claude reads it, then every change is checked and saved together, with how to undo them.
  async talk(req) {
    const raw = await req.text();
    if (raw.length > 4000) return plain('That’s too long.');
    let o, sentence, by;
    try { o = JSON.parse(raw); } catch (e) { return plain('That couldn’t be read.'); }
    if (!o || typeof o !== 'object') return plain('That couldn’t be read.');
    try { sentence = text(o.text, 'sentence', TALK_MAX); by = text(o.by, 'name', NAME_MAX, true); } catch (e) {
      if (e instanceof Bad) return plain(e.message);
      throw e;
    }
    const zone = TALK_ZONES.includes(o.zone) ? o.zone : TALK_ZONES[0];
    if (!this.env.ANTHROPIC_API_KEY) return plain('Say it isn’t switched on yet.', 503);
    const full = 'The board has heard enough for today. Please add the rest by hand.';
    if (!(await this.count(1, TALK_DAY))) return plain(full, 429);
    const meter = this.env.BOARD.get(this.env.BOARD.idFromName('meter:talk'));
    const take = (n) => meter.fetch('https://meter/meter', { method: 'POST', body: String(n) }).then((r) => r.ok);
    if (!(await take(1))) { await this.count(-1); return plain(full, 429); }
    let got;
    try { got = await understand(this.env, sentence, by, zone); } catch (e) {
      // A sentence that failed doesn't count.
      await this.count(-1);
      await take(-1);
      if (e instanceof TalkError) return plain(e.message, 503);
      throw e;
    }
    // From here to this.b = ... there is no await (the board may have changed while Claude was reading).
    let b = this.b;
    const added = [], undo = [];
    let why = '';
    for (const op of toOps(got.items, zone)) {
      op.by = by;
      if (op.op !== 'countdown.set') op.id = newId();
      let next;
      try { next = this.apply(b, op); } catch (e) {
        if (e instanceof Bad) { why = why || e.message; continue; }
        throw e;
      }
      if (!next) continue;
      if (op.op === 'todo.add') { added.push({ kind: 'todo', id: op.id, text: op.text }); undo.push({ op: 'todo.delete', id: op.id }); }
      if (op.op === 'event.add') { added.push({ kind: 'event', id: op.id, title: op.title, at: op.at, allDay: op.allDay }); undo.push({ op: 'event.delete', id: op.id }); }
      if (op.op === 'countdown.set') {
        added.push({ kind: 'countdown', title: op.title, at: op.at });
        undo.push(b.countdown ? { op: 'countdown.set', title: b.countdown.title, at: b.countdown.at } : { op: 'countdown.clear' });
      }
      b = next.board;
    }
    if (!added.length) return this.reply({ board: this.b, added, reply: why || got.reply || 'Nothing in that could go on the board.' });
    b.v = this.b.v + 1;
    this.b = b;
    await this.ctx.storage.put('board', b);
    this.home.all({ t: 'board', v: b.v });
    return this.reply({ board: b, added, undo: undo.reverse() });
  }

  // Today's count of sentences in this object, moved by n; false when that would pass max.
  async count(n, max = Infinity) {
    const day = new Date().toISOString().slice(0, 10);
    const use = (await this.ctx.storage.get('talk')) || {};
    const now = use.day === day ? use.n : 0;
    if (n > 0 && now + n > max) return false;
    await this.ctx.storage.put('talk', { day, n: Math.max(0, now + n) });
    return true;
  }

  // Messages, the house and the live line (home.js). The lock was checked already.
  async house(req, url, me) {
    const role = url.searchParams.get('role') || '';
    try {
      if (/\/live\/?$/.test(url.pathname)) {
        if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return plain('Not found', 404);
        if (!RING_RE.test(role)) return plain('Say who this is.');
        return this.home.join(me, role);
      }
      const bl = url.pathname.match(/\/blob\/([^/]+)\/?$/);
      if (bl && req.method === 'GET') {
        const d = await this.home.getBlob(bl[1]);
        return d ? new Response(d, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, max-age=31536000, immutable', ...CORS } }) : plain('That is no longer kept.', 404);
      }
      if (bl) {
        return this.reply(await this.home.putBlob(bl[1], await req.arrayBuffer())); // read in full even when too big: answering mid-upload breaks the connection
      }
      if (req.method === 'GET') return this.reply(await this.home.get(me, url.searchParams));
      const raw = await req.text();
      if (raw.length > 64 * 1024) return plain('That’s too long.');
      let o;
      try { o = JSON.parse(raw); } catch (e) { return plain('That couldn’t be read.'); }
      if (!o || typeof o !== 'object' || Array.isArray(o)) return plain('That couldn’t be read.');
      return this.reply(await this.home.post(me, o));
    } catch (e) {
      if (e instanceof Nope) return plain(e.message, e.status);
      throw e;
    }
  }
  webSocketMessage(ws, raw) { return this.home.message(ws, raw); }
  async webSocketClose(ws, code) { await this.home.left(ws); try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch (e) {} }
  alarm() { return this.home.alarm(); } // a message whose time came
  async webSocketError(ws) { await this.home.left(ws); }

  // A message, or something new in the house: a gentle notification with the words the page chose (home.js tell).
  async sendTell(role, title, body, x) {
    const now = Date.now();
    const to = this.subs.filter((s) => s.role !== role && (s.kind === 'web' || s.alert) && this.rings(s));
    const hour = hourIn(HOME[role === 'host' ? 'guest' : 'host'], now);
    const level = hour >= 23 || hour < 6 ? 'active' : 'time-sensitive';
    // kind 'heart' on the web, so an older copy of the page's service worker shows it gently and never as a call.
    await this.notify(to, { kind: 'heart', k: 'msg', title, body, tag: 'beside-msg', go: x.go, id: x.id, c: x.c },
      { aps: { alert: { title, body }, sound: 'default', 'thread-id': 'beside-messages', 'interruption-level': level, 'mutable-content': 1 }, kind: 'heart', go: x.go, c: x.c }, 'msg');
  }

  reply(b, status = 200) { return new Response(JSON.stringify(b), { status, headers: { ...JSON_H, ...CORS } }); }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/meter') { // the one shared count for Say it (only this Worker can reach it)
      const n = Number(await req.text()) === -1 ? -1 : 1;
      return new Response(null, { status: (await this.count(n, TALK_ALL_DAY)) ? 204 : 429 });
    }
    const me = await this.who(req, url);
    // For the relay passwords (only this Worker can reach it): is the room locked, and is this key listed?
    if (url.pathname === '/turn') return this.reply({ on: !!this.lock.on, listed: !!me.dev });
    if (/\/hello\/?$/.test(url.pathname)) return this.hello(req, me);
    // Locked: a device that isn't listed gets nothing at all, checked before anything else.
    if (this.lock.on && !me.dev) return plain(NOT_IN, 403);
    if (/\/(chat|live)\/?$/.test(url.pathname) || /\/blob\/[^/]+\/?$/.test(url.pathname)) return this.house(req, url, me);
    const ph = url.pathname.match(/\/photo\/([^/]+)\/?$/);
    if (ph) {
      const d = await this.ctx.storage.get('photo:' + ph[1]);
      const m = typeof d === 'string' && d.match(PHOTO_RE);
      if (!m) return plain('That photo is no longer kept.', 404);
      const bin = atob(m[2]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, { headers: { 'content-type': 'image/' + m[1], 'cache-control': 'private, max-age=31536000, immutable', ...CORS } });
    }
    if (/\/talk\/?$/.test(url.pathname)) return this.talk(req);
    const sub = url.pathname.match(/\/(push|ring)\/?$/);
    if (sub && req.method === 'GET') return this.reply({ ring: this.ring && Date.now() - this.ring.at < 120000 ? this.ring : null });
    if (sub) {
      const raw = await req.text();
      if (raw.length > 4000) return plain('That’s too big.');
      let o;
      try { o = JSON.parse(raw); } catch (e) { return plain('That couldn’t be read.'); }
      if (!o || typeof o !== 'object') return plain('That couldn’t be read.');
      try { return this.reply(sub[1] === 'push' ? await this.push(o, req, me) : await this.sendRing(o)); } catch (e) {
        if (e instanceof Bad) return plain(e.message);
        throw e;
      }
    }
    if (req.method === 'GET') {
      const b = this.b;
      // A listed device also gets the list, so the page's 5 s check brings asks and changes with no extra asking.
      const lock = me.dev ? this.lockView(me.h) : undefined;
      // ?v= the version the page already has: answer briefly when nothing changed (it asks every 5 s).
      if (url.searchParams.get('v') === String(b.v)) return this.reply(lock ? { v: b.v, same: true, lock } : { v: b.v, same: true });
      return this.reply(lock ? { ...b, lock } : b);
    }
    const raw = await req.text(); // read in full even when too big: answering mid-upload breaks the connection
    if (raw.length > BODY_MAX) return plain('That’s too big to save. Try a smaller photo.');
    let o;
    try { o = JSON.parse(raw); } catch (e) { return plain('That change couldn’t be read.'); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return plain('That change couldn’t be read.');
    if (LOCK_OPS.includes(o.op)) {
      // Remove with the recovery code: the code is checked first, and a wrong one is counted (and kept) even though
      // nothing else changes.
      const byCode = o.op === 'forget' && o.recover != null;
      if (byCode) {
        if (!me.dev) return plain(NOT_IN, 403);
        if (typeof o.recover !== 'string' || !o.recover.trim() || o.recover.length > 40) return plain('Type the recovery code.');
        const why = this.recTry(await sha(recNorm(o.recover)), Date.now());
        if (why) { await this.ctx.storage.put('lock', this.lock); return plain(why[1], why[0]); }
      }
      // Lock: a new recovery code, shown once in this answer; only its hash is kept.
      const code = o.op === 'lock' && o.on === true ? recoveryCode() : '';
      const rec = code ? await sha(code) : '';
      // Let in: the ask of a device not listed yet (it gets a notice below once it is)
      const asked = o.op === 'letin' && this.lock.asks.find((a) => a.id === o.id && !this.listed(a.h));
      let done;
      try { done = this.lockOp(o, me.h, rec, byCode); } catch (e) {
        if (e instanceof Bad) return plain(e.message);
        throw e;
      }
      if (!done) return plain(NOT_IN, 403);
      await this.ctx.storage.put({ lock: this.lock, subs: this.subs });
      if (o.op === 'forget' && !this.lock.devices.some((d) => d.id === o.id)) await this.home.forget(o.id);
      this.home.tidy();
      if (asked && this.listed(asked.h)) {
        try { await this.sendNotice(`A new device was let in: ${asked.label}.`, [me.h, asked.h]); } catch (e) { /* let in either way */ }
      }
      // This device removed itself with the code: it is signed out, so no list (and no call id) goes back to it.
      if (!this.listed(me.h)) return this.reply({ lock: null, out: true });
      return this.reply({ lock: this.lockView(me.h), ...(rec && this.lock.rec === rec ? { recovery: code } : {}) });
    }
    // From here to this.b = ... there is no await, so two changes at once can't overwrite each other.
    const b = this.b;
    let next;
    try { next = this.apply(b, o); } catch (e) {
      if (e instanceof Bad) return plain(e.message);
      throw e;
    }
    if (!next) return this.reply(b); // nothing to do (already done, or already gone)
    next.board.v = b.v + 1;
    this.b = next.board;
    const puts = { board: next.board };
    if (next.photo) puts['photo:' + next.photo.id] = next.photo.data;
    // Not awaited one by one: the Durable Object holds the answer until both are written.
    const writes = [this.ctx.storage.put(puts)];
    if (next.drop && next.drop.length) writes.push(this.ctx.storage.delete(next.drop.map((id) => 'photo:' + id)));
    await Promise.all(writes);
    this.home.all({ t: 'board', v: next.board.v }); // the other one's page asks for it at once
    if (o.op === 'think' && typeof o.role === 'string' && RING_RE.test(o.role)) {
      try { await this.sendHeart(o.role, next.board.thinks[0]); } catch (e) { /* the heart is saved either way */ }
    }
    return this.reply(next.board);
  }

  // Checks everything first, then returns the new board (the old one is left alone), or null for "no change".
  apply(b, o) {
    const by = text(o.by, 'name', NAME_MAX, true);
    const nb = { ...b };
    const now = Date.now();
    switch (o.op) {
      case 'countdown.set':
        nb.countdown = { title: text(o.title, 'title'), at: when(o.at), by, set: now };
        return { board: nb };
      case 'countdown.clear':
        if (!b.countdown) return null;
        nb.countdown = null;
        return { board: nb };
      case 'todo.add': {
        const id = newId(o.id);
        const t = text(o.text, 'to-do');
        if (b.todos.some((x) => x.id === id)) return null;
        if (b.todos.length >= TODO_MAX) throw new Bad(`The list is full (${TODO_MAX}). Delete a few done ones first.`);
        nb.todos = b.todos.concat({ id, text: t, done: false, by, at: now });
        return { board: nb };
      }
      case 'todo.toggle': {
        const id = oldId(o.id);
        if (o.done != null && typeof o.done !== 'boolean') throw new Bad('“done” must be true or false.');
        const i = b.todos.findIndex((x) => x.id === id);
        if (i < 0) return null;
        const done = o.done == null ? !b.todos[i].done : o.done;
        if (done === b.todos[i].done) return null;
        nb.todos = b.todos.slice();
        nb.todos[i] = { ...b.todos[i], done, doneAt: done ? now : undefined };
        return { board: nb };
      }
      case 'todo.delete': {
        const id = oldId(o.id);
        if (!b.todos.some((x) => x.id === id)) return null;
        nb.todos = b.todos.filter((x) => x.id !== id);
        return { board: nb };
      }
      case 'event.add': {
        const id = newId(o.id);
        const ev = { id, title: text(o.title, 'title'), at: when(o.at), allDay: o.allDay === true, by };
        if (o.allDay != null && typeof o.allDay !== 'boolean') throw new Bad('“allDay” must be true or false.');
        if (b.events.some((x) => x.id === id)) return null;
        if (b.events.length >= EVENT_MAX) throw new Bad(`The calendar is full (${EVENT_MAX}). Delete a few old ones first.`);
        nb.events = b.events.concat(ev).sort((x, y) => x.at - y.at);
        return { board: nb };
      }
      case 'event.delete': {
        const id = oldId(o.id);
        if (!b.events.some((x) => x.id === id)) return null;
        nb.events = b.events.filter((x) => x.id !== id);
        return { board: nb };
      }
      case 'think': {
        const id = newId(o.id);
        const from = text(o.from, 'name', NAME_MAX);
        const note = text(o.note, 'note', TEXT_MAX, true);
        let photo = null;
        if (o.photo != null && o.photo !== '') {
          const m = typeof o.photo === 'string' && o.photo.match(PHOTO_RE);
          if (!m) throw new Bad('The photo must be a JPEG or WebP picture.');
          const b64 = m[2];
          const bytes = Math.floor(b64.length * 3 / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
          if (bytes > PHOTO_MAX) throw new Bad('That photo is too big (at most 400 KB).');
          photo = { id, data: o.photo };
        }
        if (b.thinks.some((x) => x.id === id)) return null;
        // role: who sent it, whatever name that device goes by (the page puts the heart on the other one's wall)
        const role = typeof o.role === 'string' && RING_RE.test(o.role) ? o.role : undefined;
        const all = [{ id, from, note, at: now, photo: !!photo, role }].concat(b.thinks);
        nb.thinks = all.slice(0, THINK_KEEP);
        return { board: nb, photo, drop: all.slice(THINK_KEEP).filter((x) => x.photo).map((x) => x.id) };
      }
      default:
        throw new Bad('Unknown change.');
    }
  }
}

export class Lobby {
  constructor(ctx) {
    this.ctx = ctx;
    this.queue = new Map(); // id -> [{ msg, at }]
  }

  sockets(id) { return this.ctx.getWebSockets(id).filter((s) => s.readyState === 1); }
  info(ws) { try { return ws.deserializeAttachment() || {}; } catch (e) { return {}; } }

  async fetch(req) {
    const url = new URL(req.url);
    const id = url.searchParams.get('id') || '';
    const token = url.searchParams.get('token') || '';
    const pair = new WebSocketPair();
    const [client, ws] = Object.values(pair);
    if (!id || id.length > 64 || !/^[A-Za-z0-9_-]+$/.test(id) || !token) {
      ws.accept();
      ws.send(JSON.stringify({ type: 'ERROR', payload: { msg: 'No id, token, or key supplied to websocket server' } }));
      ws.close(1008, 'bad id');
      return new Response(null, { status: 101, webSocket: client });
    }
    const now = Date.now();
    const old = this.sockets(id).filter((o) => {
      if (now - (this.info(o).seen || 0) < STALE_MS) return true;
      try { o.close(1001, 'stale'); } catch (e) {}
      return false;
    });
    if (old.some((o) => this.info(o).token !== token)) {
      // Someone else holds this id (Beside reads this as "your link is busy").
      ws.accept();
      ws.send(JSON.stringify({ type: 'ID-TAKEN', payload: { msg: 'ID is taken' } }));
      ws.close(1008, 'id taken');
      return new Response(null, { status: 101, webSocket: client });
    }
    // Same browser coming back (a reconnect): the new socket replaces the old one.
    old.forEach((o) => { try { o.close(1000, 'replaced'); } catch (e) {} });
    this.ctx.acceptWebSocket(ws, [id]);
    ws.serializeAttachment({ id, token, seen: now });
    ws.send(JSON.stringify({ type: 'OPEN' }));
    const waiting = this.queue.get(id);
    if (waiting) {
      this.queue.delete(id);
      waiting.forEach((q) => { try { ws.send(q.msg); } catch (e) {} });
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, raw) {
    const me = this.info(ws);
    if (!me.id || typeof raw !== 'string' || raw.length > 256 * 1024) return;
    me.seen = Date.now();
    ws.serializeAttachment(me);
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.type !== 'string' || m.type === 'HEARTBEAT') return;
    const dst = typeof m.dst === 'string' ? m.dst : '';
    if (m.type === 'LEAVE' && !dst) { try { ws.close(1000, 'leave'); } catch (e) {} return; }
    if (!dst) return;
    const out = JSON.stringify({ type: m.type, src: me.id, dst, payload: m.payload });
    const to = this.sockets(dst).filter((s) => s !== ws);
    if (to.length) {
      to.forEach((s) => { try { s.send(out); } catch (e) {} });
      return;
    }
    if (m.type === 'LEAVE' || m.type === 'EXPIRE') return;
    this.hold(dst, out, me.id);
  }

  hold(dst, msg, src) {
    const list = this.queue.get(dst) || [];
    if (list.length >= 50) return;
    list.push({ msg, src, at: Date.now() });
    this.queue.set(dst, list);
    this.ctx.storage.getAlarm().then((a) => { if (a == null) this.ctx.storage.setAlarm(Date.now() + QUEUE_MS); });
  }

  // Messages nobody collected: tell each sender the other browser isn't there (PeerJS: "peer-unavailable").
  async alarm() {
    const now = Date.now();
    const told = new Set();
    for (const [dst, list] of this.queue) {
      const keep = list.filter((q) => now - q.at < QUEUE_MS);
      list.filter((q) => now - q.at >= QUEUE_MS).forEach((q) => {
        const key = q.src + '>' + dst;
        if (told.has(key)) return;
        told.add(key);
        const exp = JSON.stringify({ type: 'EXPIRE', src: dst, dst: q.src });
        this.sockets(q.src).forEach((s) => { try { s.send(exp); } catch (e) {} });
      });
      if (keep.length) this.queue.set(dst, keep); else this.queue.delete(dst);
    }
    if (this.queue.size) await this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  webSocketClose(ws) { try { ws.close(1000, 'bye'); } catch (e) {} }
  webSocketError(ws) { try { ws.close(1011, 'error'); } catch (e) {} }
}
