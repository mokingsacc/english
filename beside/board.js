/* Beside's Together board: a countdown, "thinking of you", a shared to-do list and a calendar, for the two
   people on one Beside link. Kept by Beside's own server (beside-server/, /peerjs/board/<room>), asked
   every 5 s while the page is visible. Changes show straight away and are undone if they can't be saved.
   Use:  BesideBoard.mount(panelElement, { room, name });  BesideBoard.refresh(); */
(() => {
  'use strict';
  if (window.BesideBoard) return;

  // Server: the same origin on sitbeside.pages.dev; ?srv=host:port on this computer (automated tests), like app.js.
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const SRV = LOCAL ? new URLSearchParams(location.search).get('srv') : null;
  const BASE = SRV ? 'http://' + SRV : '';
  const POLL_MS = 5000;
  const PHOTO_MAX = 400 * 1024;
  const PHOTO_PX = 1600;
  const ROOM_RE = /^[A-Za-z0-9_]{4,40}$/;
  const LONDON = 'Europe/London';
  const LA = 'America/Los_Angeles';
  const ZONES = [{ z: LONDON, label: 'London' }, { z: LA, label: 'LA' }];
  const HERE = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || LONDON; } catch (e) { return LONDON; } })();
  const DAY = 864e5;
  const SHOW_TODOS = 6;
  const SHOW_DAYS = 3;
  const SHOW_THINKS = 6; // hearts listed before the "Show earlier hearts" fold
  const THINK_KEEP = 200; // hearts kept, both people together (the server keeps the same number)

  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };

  // ---------- tiny DOM helper: strings always become text (never HTML) ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'html') el.innerHTML = v; // only ever our own fixed icons
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
    return el;
  }
  // Icons come from Beside's one family (icons.js).
  const svg = (n, cls) => (window.BesideIcons ? window.BesideIcons.svg(n, 24, { cls }) : '');
  const I = {
    heart: svg('heartf'),
    chev: svg('chevd', 'bb-chev'),
    x: svg('x'),
    tick: svg('check'),
    photo: svg('photo'),
    plus: svg('plus'),
    clock: svg('clock'),
    cal: svg('calendar'),
    list: svg('list'),
    spark: svg('heart'),
  };

  // ---------- time, in both homes ----------
  const fmtCache = {};
  function fmt(z, o) {
    const k = z + JSON.stringify(o);
    return fmtCache[k] || (fmtCache[k] = new Intl.DateTimeFormat(undefined, { timeZone: z, ...o }));
  }
  function parts(t, z) {
    const p = {};
    fmt(z, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(t).forEach((x) => { if (x.type !== 'literal') p[x.type] = +x.value; });
    return { y: p.year, mo: p.month, d: p.day, h: p.hour % 24, mi: p.minute, s: p.second };
  }
  const offsetOf = (t, z) => { const p = parts(t, z); return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(t / 1000) * 1000; };
  // A wall-clock time in a zone (e.g. 19:30 in London) as a moment. Daylight saving handled by Intl.
  function zoned(y, mo, d, hh, mi, z) {
    const guess = Date.UTC(y, mo - 1, d, hh, mi);
    let t = guess - offsetOf(guess, z);
    t = guess - offsetOf(t, z);
    return t;
  }
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (t, z) => { const p = parts(t, z); return p.y + '-' + pad(p.mo) + '-' + pad(p.d); };
  // All-day events are kept at 12:00 UTC on their date, so the date is the same for both people.
  const evKey = (e) => (e.allDay ? keyOf(e.at, 'UTC') : keyOf(e.at, HERE));
  const timeIn = (t, z) => fmt(z, { hour: 'numeric', minute: '2-digit' }).format(t);
  const weekdayIn = (t, z) => fmt(z, { weekday: 'short' }).format(t);
  function dayLabel(key) {
    const [y, mo, d] = key.split('-').map(Number);
    const noon = Date.UTC(y, mo - 1, d, 12);
    const today = keyOf(Date.now(), HERE);
    const tmr = keyOf(Date.now() + DAY, HERE);
    const long = fmt('UTC', { weekday: 'short', day: 'numeric', month: 'short' }).format(noon);
    if (key === today) return ['Today', long];
    if (key === tmr) return ['Tomorrow', long];
    return [fmt('UTC', { weekday: 'long' }).format(noon), fmt('UTC', { day: 'numeric', month: 'short', ...(y !== parts(Date.now(), HERE).y ? { year: 'numeric' } : {}) }).format(noon)];
  }
  function ago(t) {
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < DAY / 1000) return Math.floor(s / 3600) + ' h ago';
    // A day or more: counted in calendar days on this device, so "yesterday" is the day before today for each of them.
    const dayNo = (x) => { const p = parts(x, HERE); return Date.UTC(p.y, p.mo - 1, p.d) / DAY; };
    const d = Math.max(1, dayNo(Date.now()) - dayNo(t));
    return d === 1 ? 'yesterday' : d + ' days ago';
  }
  // The zone the person probably thinks in: LA if their clock is LA's, otherwise London.
  const myZone = () => (HERE === LA || offsetOf(Date.now(), HERE) === offsetOf(Date.now(), LA) ? LA : LONDON);
  // "7:30 pm London · 11:30 am LA", with the weekday where it's a different day there.
  function bothTimes(t, dayKey) {
    return ZONES.map(({ z, label }) => {
      const k = keyOf(t, z);
      return timeIn(t, z) + ' ' + label + (dayKey && k !== dayKey ? ' (' + weekdayIn(t, z) + ')' : '');
    }).join('  ·  ');
  }
  // "17:12": the 24 hour clock the Plans page writes both times in.
  const hm = (t, z) => { const p = parts(t, z); return pad(p.h) + ':' + pad(p.mi); };
  const dayPart = (hr) => { const w = partOfDay(hr); return w === 'night' ? 'at night' : 'in the ' + w; };

  // ---------- photos: shrunk here, so they're small to send and keep ----------
  const dataBytes = (d) => { const b = d.slice(d.indexOf(',') + 1); return Math.floor(b.length * 3 / 4) - (b.endsWith('==') ? 2 : b.endsWith('=') ? 1 : 0); };
  async function shrink(file) {
    if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('That isn’t a photo.');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => rej(new Error('That photo couldn’t be opened. Try another one.'));
        i.src = url;
      });
      const w0 = img.naturalWidth, h0 = img.naturalHeight;
      if (!w0 || !h0) throw new Error('That photo couldn’t be opened. Try another one.');
      const c = document.createElement('canvas');
      const x = c.getContext('2d');
      let max = PHOTO_PX;
      for (let round = 0; round < 6; round++) {
        const s = Math.min(1, max / Math.max(w0, h0));
        c.width = Math.max(1, Math.round(w0 * s));
        c.height = Math.max(1, Math.round(h0 * s));
        x.fillStyle = '#fff'; // paint: a white page behind a see-through photo
        x.fillRect(0, 0, c.width, c.height);
        x.drawImage(img, 0, 0, c.width, c.height);
        for (const q of [0.82, 0.7, 0.56]) {
          let d = c.toDataURL('image/webp', q);
          if (!/^data:image\/webp/.test(d)) d = c.toDataURL('image/jpeg', q); // Safari before 17 can't make WebP
          if (dataBytes(d) < PHOTO_MAX) return d;
        }
        max = Math.round(max * 0.75);
      }
      throw new Error('That photo is too big to send. Try another one.');
    } finally { URL.revokeObjectURL(url); }
  }

  // ---------- the board, as the server has it plus changes on their way ----------
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  const empty = () => ({ v: -1, countdown: null, todos: [], events: [], thinks: [] });
  function applyOp(b, o) {
    const now = Date.now();
    switch (o.op) {
      case 'countdown.set': b.countdown = { title: o.title, at: o.at, by: o.by }; break;
      case 'countdown.clear': b.countdown = null; break;
      case 'todo.add': if (!b.todos.some((t) => t.id === o.id)) b.todos = b.todos.concat({ id: o.id, text: o.text, done: false, by: o.by, at: now }); break;
      case 'todo.toggle': b.todos = b.todos.map((t) => (t.id === o.id ? { ...t, done: o.done, doneAt: now } : t)); break;
      case 'todo.delete': b.todos = b.todos.filter((t) => t.id !== o.id); break;
      case 'event.add': if (!b.events.some((e) => e.id === o.id)) b.events = b.events.concat({ id: o.id, title: o.title, at: o.at, allDay: !!o.allDay, by: o.by }).sort((x, y) => x.at - y.at); break;
      case 'event.delete': b.events = b.events.filter((e) => e.id !== o.id); break;
      case 'think': if (!b.thinks.some((t) => t.id === o.id)) b.thinks = [{ id: o.id, from: o.from, note: o.note, at: now, photo: !!o.photo, local: o.photo || null, role: o.role }].concat(b.thinks).slice(0, THINK_KEEP); break;
      default:
    }
    return b;
  }

  let S = null; // the mounted board

  // This device's key and photo token (trusted devices: app.js holds them and hands them over). The key goes only to
  // Beside's own server, in a header. A picture on the page can't send a header, so a photo's address carries the
  // photo token instead, which opens photos and nothing else.
  const own = (k) => (S && typeof S.opts[k] === 'function' ? S.opts[k]() || '' : '');
  function api(path, opts, ms) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms || 10000);
    const k = own('key');
    const o = { cache: 'no-store', ...opts, signal: c.signal };
    if (k) o.headers = { ...(o.headers || {}), 'x-beside-key': k };
    return fetch(BASE + '/peerjs/board/' + S.room + (path || ''), o).finally(() => clearTimeout(t));
  }
  const photoUrl = (t) => t.local || BASE + '/peerjs/board/' + S.room + '/photo/' + encodeURIComponent(t.id) + (own('photoKey') ? '?k=' + encodeURIComponent(own('photoKey')) : '');

  function view() {
    const b = JSON.parse(JSON.stringify(S.server));
    S.pending.forEach((o) => applyOp(b, o));
    return b;
  }

  function accept(b) {
    if (!b || typeof b.v !== 'number' || b.same) return false;
    if (b.v < S.server.v) return false; // an older answer that arrived late
    const fresh = b.v !== S.server.v;
    S.server = b;
    return fresh;
  }

  async function poll() {
    if (!S || S.polling) return;
    S.polling = true;
    const me = S;
    try {
      const r = await api('?v=' + S.server.v, {}, 8000);
      // Locked and this device isn't on the list (any more): the page shows its own "not let in" screen.
      if (r.status === 403 && me === S && S.opts.onDenied) S.opts.onDenied();
      if ((r.ok || r.status === 404) && me === S && S.opts.onRoom) S.opts.onRoom(r.ok); // 404: the server doesn't know this room
      if (r.status === 404 && S.fails < 3) setTimeout(poll, 700); // ask again at once, to be sure
      if (!r.ok) throw new Error(String(r.status));
      const b = await r.json();
      if (me !== S) return;
      if (b && b.lock && S.opts.onLock) S.opts.onLock(b.lock); // the trusted devices list, for app.js
      S.fails = 0;
      S.loaded = true;
      if (accept(b) || S.offline) { S.offline = false; render(); }
      if (S.pending.length) pump();
    } catch (e) {
      if (me !== S) return;
      S.fails++;
      if (S.fails >= 2 && !S.offline) { S.offline = true; render(); }
    } finally {
      me.polling = false;
    }
  }
  function schedule() {
    clearTimeout(S.timer);
    const me = S;
    S.timer = setTimeout(async () => {
      if (me !== S) return;
      if (document.visibilityState === 'visible' && S.el.isConnected) await poll();
      if (me === S) schedule();
    }, POLL_MS);
  }
  function onVisible() { if (S && document.visibilityState === 'visible') { poll(); schedule(); } }

  // One change: shown at once and sent in order. With no connection it stays on this device and goes by itself later,
  // even if Beside was closed in between; only a plain no from the server takes it back. The change's own id (or its
  // plain yes or no) makes a repeat harmless, so nothing written on a patchy signal is lost or saved twice.
  const outAt = (room) => 'bboard.out.' + room;
  const keepOut = () => store.set(outAt(S.room), S.pending.length ? S.pending : null);
  function send(o, what) {
    o.by = S.name;
    S.pending.push(o);
    S.words.set(o, what);
    keepOut();
    render();
    pump();
  }
  async function pump() {
    const me = S;
    if (!me || me.pumping || !me.pending.length) return;
    me.pumping = true;
    clearTimeout(me.pumpT);
    for (let miss = 0; me === S && me.pending.length;) {
      const o = me.pending[0];
      let no = '', down = false;
      try {
        const r = await api('', { method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(o) }, 30000);
        if (r.ok) { const b = await r.json(); if (me === S) accept(b); }
        else if (r.status < 500 && r.status !== 429) no = (await r.text()).slice(0, 200) || 'Please try again.';
        else if (++me.bad > 5) no = 'Beside isn’t answering. Please try again.'; // it answers, but never takes this one
        else down = true;
      } catch (e) { down = true; }
      if (me !== S) break;
      if (down && !miss++) { await new Promise((r) => setTimeout(r, 1500)); continue; }
      if (down) {
        if (!me.stuck) { me.stuck = true; note('No connection. It’s kept here and goes by itself when you’re back online.'); }
        me.pumpT = setTimeout(pump, 8000);
        break;
      }
      miss = me.bad = 0;
      me.stuck = false;
      me.pending.shift();
      keepOut();
      if (no) note('Couldn’t save ' + (me.words.get(o) || 'that') + '. ' + no);
      render();
    }
    me.pumping = false;
    if (me === S) render();
  }

  function note(text, action) {
    if (S.opts.say) { S.opts.say(text, action); return; } // the page says it, in its own place
    const n = S.ui.note;
    n.replaceChildren(...[h('span', { text }), action ? h('button', { type: 'button', class: 'bb-note-act', onclick: () => { action.fn(); n.hidden = true; } }, action.label) : null,
      h('button', { type: 'button', class: 'bb-note-x', 'aria-label': 'Close', html: I.x, onclick: () => { n.hidden = true; } })].filter(Boolean));
    n.hidden = false;
    clearTimeout(S.noteT);
    S.noteT = setTimeout(() => { n.hidden = true; }, action ? 12000 : 9000);
  }

  // ---------- sections ----------
  const SECTIONS = [
    { id: 'countdown', title: 'Countdown', icon: I.clock },
    { id: 'think', title: 'Thinking of you', icon: I.spark },
    { id: 'todo', title: 'To do', icon: I.list },
    { id: 'cal', title: 'Calendar', icon: I.cal },
  ];
  function section(s) {
    if (S.split) { // tabs: each section is a plain card, always open
      const sum = h('span', { class: 'bb-sum' });
      const body = h('div', { class: 'bb-body', id: 'bb-' + s.id });
      const sec = h('section', { class: 'bb-sec bb-card', 'data-sec': s.id }, h('div', { class: 'bb-head bb-head-static' }, h('h2', { text: s.title }), sum), body);
      return { sec, sum, body };
    }
    const closed = (store.get('bboard.closed') || []).includes(s.id);
    const sum = h('span', { class: 'bb-sum' });
    const body = h('div', { class: 'bb-body', id: 'bb-' + s.id });
    const head = h('button', { type: 'button', class: 'bb-head', 'aria-expanded': String(!closed), 'aria-controls': 'bb-' + s.id, onclick: () => {
      const open = head.getAttribute('aria-expanded') !== 'true';
      head.setAttribute('aria-expanded', String(open));
      sec.classList.toggle('bb-closed', !open);
      const list = (store.get('bboard.closed') || []).filter((x) => x !== s.id);
      if (!open) list.push(s.id);
      store.set('bboard.closed', list);
    } }, h('span', { class: 'bb-ico', html: s.icon }), h('h2', { text: s.title }), sum, h('span', { html: I.chev }));
    const sec = h('section', { class: 'bb-sec' + (closed ? ' bb-closed' : ''), 'data-sec': s.id }, head, body);
    return { sec, sum, body };
  }
  // A "Show 4 more" / "Done (3)" fold that stays open or shut across refreshes.
  function fold(key, label, kids, end) {
    const open = !!S.folds[key];
    const wrap = h('div', { class: 'bb-fold' + (open ? ' bb-open' : '') + (end ? ' bb-fold-end' : '') });
    const btn = h('button', { type: 'button', class: 'bb-fold-btn', 'aria-expanded': String(open), 'data-fold': key, onclick: () => {
      const own = btn.closest('.bb-fold'), was = own.previousElementSibling; // closing a long list from its end: back to where it folds
      S.folds[key] = !S.folds[key]; render();
      const x = document.querySelector('.bboard [data-fold="' + key + '"]') || document.querySelector('[data-fold="' + key + '"]');
      if (x) { x.focus({ preventScroll: true }); if (end && was && !S.folds[key]) x.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); }
    } }, open ? label[1] : label[0], h('span', { html: I.chev }));
    if (open && end) wrap.append(...[].concat(kids), btn);
    else { wrap.append(btn); if (open) wrap.append(...[].concat(kids)); }
    return wrap;
  }

  // A date or a time is a designed row (icon, label, value, chevron) with the real input laid invisibly over it,
  // so a tap still opens the phone's own picker.
  function whenRow(input, icon, label, words) {
    const val = h('span', { class: 'bb-wv' });
    const paint = () => { val.textContent = words(input.value); };
    input.addEventListener('input', paint);
    input.addEventListener('change', paint);
    input.addEventListener('click', () => { try { input.showPicker(); } catch (e) { /* the system opens it itself */ } });
    const row = h('label', { class: 'bb-wrow' }, h('span', { class: 'bb-wi', html: svg(icon) }), h('span', { class: 'bb-wl', text: label }), val, h('span', { class: 'bb-wc', html: svg('chev') }), input);
    paint();
    return { row, paint };
  }
  // A date + time + "which home's clock" picker, shared by the countdown and the calendar.
  function whenPicker(allowAllDay) {
    let zone = zoneOf(whoMe());
    const date = h('input', { type: 'date', class: 'bb-pick', required: true, 'aria-label': 'Date' });
    const time = h('input', { type: 'time', class: 'bb-pick', 'aria-label': 'Time' + (allowAllDay ? ' (leave empty for all day)' : '') });
    const dayWords = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return m ? fmt('UTC', { weekday: 'short', day: 'numeric', month: 'short' }).format(Date.UTC(+m[1], m[2] - 1, +m[3], 12)) : 'Pick a day'; };
    const timeWords = (v) => (/^\d{2}:\d{2}/.test(v) ? v.slice(0, 5) : allowAllDay ? 'All day' : 'Not set');
    const dayRow = whenRow(date, 'calendar', 'Day', dayWords);
    const timeRow = whenRow(time, 'clock', 'Time', timeWords);
    // "My time" or "Semal's time": my home's clock first (Mo's is London, Semal's is LA).
    const zones = () => { const m = zoneOf(whoMe()); return [m, m === LA ? LONDON : LA]; };
    const btns = [0, 1].map((i) => h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => { zone = zones()[i]; paint(); } }));
    const seg = h('div', { class: 'bb-seg', role: 'group', 'aria-label': 'Whose time' }, btns);
    // The other person's time in words: "19:00 for you is 11:00 in the morning for Semal."
    const both = h('p', { class: 'bb-hint bb-both', 'aria-live': 'polite' });
    const words = () => {
      const w = read();
      const them = themName();
      if (!w) return '';
      if (w.allDay) return 'No time means all day, for both of you.';
      const [mz, tz] = zones();
      const [a, b, an, bn] = zone === tz ? [tz, mz, 'for ' + them, 'for you'] : [mz, tz, 'for you', 'for ' + them];
      const pb = parts(w.at, b);
      const k = keyOf(w.at, a), kb = keyOf(w.at, b);
      return hm(w.at, a) + ' ' + an + ' is ' + hm(w.at, b) + ' ' + dayPart(pb.h) + (kb < k ? ' the day before' : kb > k ? ' the next day' : '') + ' ' + bn + '.';
    };
    const paint = () => {
      const zs = zones();
      btns.forEach((b, i) => { b.dataset.z = zs[i]; b.textContent = i ? themName() + '’s time' : 'My time'; b.setAttribute('aria-pressed', String(zs[i] === zone)); });
      dayRow.paint(); timeRow.paint();
      both.textContent = words();
    };
    [date, time].forEach((x) => { x.addEventListener('input', paint); x.addEventListener('change', paint); });
    const el = h('div', { class: 'bb-when' }, h('div', { class: 'bb-when-row' }, dayRow.row, timeRow.row), seg, both);
    function read() {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.value);
      if (!m) return null;
      const [y, mo, d] = [+m[1], +m[2], +m[3]];
      const tm = /^(\d{2}):(\d{2})/.exec(time.value);
      if (!tm && allowAllDay) return { at: Date.UTC(y, mo - 1, d, 12), allDay: true };
      return { at: zoned(y, mo, d, tm ? +tm[1] : 0, tm ? +tm[2] : 0, zone), allDay: false };
    }
    paint();
    return {
      el,
      paint,
      set(t, dateOnly) {
        zone = zones()[0];
        const p = parts(t != null ? t : Date.now(), zone);
        date.value = p.y + '-' + pad(p.mo) + '-' + pad(p.d);
        time.value = t != null && !dateOnly ? pad(p.h) + ':' + pad(p.mi) : '';
        paint();
      },
      read,
    };
  }

  // The countdown's form: a title, a day and a time. done() runs after Save, Cancel or Clear.
  function cdForm(done) {
    const title = h('input', { type: 'text', class: 'bb-in', maxlength: 300, placeholder: 'What are you counting down to?', 'aria-label': 'Countdown title', autocomplete: 'off', enterkeyhint: 'done' });
    const when = whenPicker(false);
    const clear = h('button', { type: 'button', class: 'bb-btn bb-danger', onclick: () => {
      const old = view().countdown;
      done();
      send({ op: 'countdown.clear' }, 'that');
      if (old) note('Countdown cleared.', { label: 'Undo', fn: () => send({ op: 'countdown.set', title: old.title, at: old.at }, 'the countdown') });
    } }, 'Clear');
    const form = h('form', { class: 'bb-form', onsubmit: (e) => {
      e.preventDefault();
      const t = title.value.trim();
      const w = when.read();
      if (!t) { title.focus(); return; }
      if (!w) return;
      done();
      send({ op: 'countdown.set', title: t.slice(0, 300), at: w.at }, 'the countdown');
    } }, title, when.el, h('div', { class: 'bb-acts' },
      h('button', { type: 'submit', class: 'bb-btn bb-primary' }, 'Save'),
      h('button', { type: 'button', class: 'bb-btn bb-quiet', onclick: done }, 'Cancel'), clear));
    return { form, title, fill() { const c = view().countdown; title.value = c ? c.title : ''; when.set(c ? c.at : null); clear.hidden = !c; } };
  }

  function build() {
    const root = S.el;
    root.classList.add('bboard');
    const ui = {};
    ui.note = h('div', { class: 'bb-note', role: 'status', hidden: true });
    const secs = {};
    SECTIONS.forEach((s) => { secs[s.id] = section(s); });
    ui.secs = secs;

    // Countdown: the form lives in its section (the paper chain's sheet), and a second one in the Plans sheet.
    {
      const s = secs.countdown;
      ui.cdShow = h('div', { class: 'bb-cd' });
      const f = cdForm(() => { ui.cdForm.hidden = true; render(); });
      ui.cdForm = f.form;
      ui.cdForm.hidden = true;
      ui.cdOpen = () => {
        f.fill();
        ui.cdForm.hidden = false;
        render();
        f.title.focus();
      };
      if (S.split) {
        const g = cdForm(() => sheetClose());
        ui.cdSheet = () => { g.fill(); sheetOpen('Countdown', g.form, g.title); };
      }
      s.body.append(ui.cdShow, ui.cdForm);
    }

    // Thinking of you
    {
      const s = secs.think;
      ui.thTop = h('div', { class: 'bb-th-top' });
      let photo = null;
      const file = h('input', { type: 'file', accept: 'image/*', hidden: true, class: 'bb-file' });
      const prev = h('div', { class: 'bb-prev', hidden: true });
      const noteIn = h('textarea', { class: 'bb-in bb-ta', rows: 2, maxlength: 300, placeholder: 'Add a few words (optional)', 'aria-label': 'Note' });
      const showPhoto = () => {
        prev.replaceChildren();
        prev.hidden = !photo;
        if (photo) prev.append(h('img', { src: photo, alt: 'Photo to send' }), h('button', { type: 'button', class: 'bb-x', 'aria-label': 'Remove photo', html: I.x, onclick: () => { photo = null; showPhoto(); } }));
      };
      file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        file.value = '';
        if (!f) return;
        pick.disabled = true;
        pick.lastChild.textContent = 'Getting it ready…';
        try { photo = await shrink(f); showPhoto(); } catch (e) { note(e.message); }
        pick.disabled = false;
        pick.lastChild.textContent = 'Add a photo';
      });
      const pick = h('button', { type: 'button', class: 'bb-btn bb-quiet', onclick: () => file.click() }, h('span', { html: I.photo }), h('span', { text: 'Add a photo' }));
      const extra = h('div', { class: 'bb-th-extra', hidden: true }, noteIn, h('div', { class: 'bb-acts' }, pick, file), prev);
      // Hearts (tabs): one big round button with its words under it, and a quiet way to add a note or a photo.
      const goWord = S.split ? 'Send a heart' : 'I’m thinking of you';
      const moreWord = S.split ? 'Add a note or a photo' : 'Add a note or photo';
      const more = h('button', { type: 'button', class: 'bb-link', 'aria-expanded': 'false', onclick: () => {
        extra.hidden = !extra.hidden;
        more.setAttribute('aria-expanded', String(!extra.hidden));
        more.textContent = extra.hidden ? moreWord : 'Just send it plain';
        if (!extra.hidden) noteIn.focus(); else { noteIn.value = ''; photo = null; showPhoto(); }
      } }, moreWord);
      const circle = h('span', { class: 'bb-send-c', html: I.heart });
      const go = h('button', { type: 'button', class: S.split ? 'bb-send' : 'bb-btn bb-primary bb-warm', onclick: () => {
        if (go.disabled) return;
        sendThink(noteIn.value.trim().slice(0, 300), photo);
        noteIn.value = ''; photo = null; showPhoto();
        extra.hidden = true; more.textContent = moreWord; more.setAttribute('aria-expanded', 'false');
        go.disabled = true;
        go.classList.add('bb-sent');
        go.lastChild.textContent = 'Sent with love';
        circle.innerHTML = I.tick;
        setTimeout(() => { go.disabled = false; go.classList.remove('bb-sent'); go.lastChild.textContent = goWord; circle.innerHTML = I.heart; }, 2500);
      } }, circle, h('span', { class: 'bb-send-w', text: goWord }));
      ui.thGo = go;
      ui.thSent = h('p', { class: 'bb-hint bb-center' });
      ui.thList = h('div');
      if (S.split) {
        // the week of hearts, and the row that opens every note and photo (all kept hearts)
        ui.thEmpty = h('div', { class: 'bb-empty-pat', hidden: true });
        ui.thWeek = h('div', { class: 'bb-hweek bb-card', role: 'img' });
        ui.thNotes = h('button', { type: 'button', class: 'bb-rowbtn bb-card', 'aria-haspopup': 'dialog', onclick: () => notesOpen() },
          h('span', { class: 'bb-ri', html: svg('note') }), h('span', { class: 'bb-rl', text: 'Notes and photos' }), ' ', h('span', { class: 'bb-rv' }), h('span', { class: 'bb-rc', html: svg('chev') }));
        // two groups, so a wide panel can set them side by side: the note and the button, then the week and the row
        s.body.append(ui.thEmpty, h('div', { class: 'bb-hcol' }, ui.thTop, h('div', { class: 'bb-th-send' }, go, more, extra)), h('div', { class: 'bb-hcol' }, ui.thWeek, ui.thNotes));
      } else s.body.append(ui.thTop, h('div', { class: 'bb-th-send' }, go, more, extra, ui.thSent), ui.thList);
    }

    // To-do
    {
      const s = secs.todo;
      const inp = h('input', { type: 'text', class: 'bb-in', maxlength: 300, placeholder: 'Add a to-do', 'aria-label': 'New to-do', autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'enter' });
      const form = h('form', { class: 'bb-add', onsubmit: (e) => {
        e.preventDefault();
        const t = inp.value.trim();
        if (!t) { inp.focus(); return; }
        inp.value = '';
        send({ op: 'todo.add', id: newId(), text: t.slice(0, 300) }, '“' + short(t) + '”');
      } }, inp, h('button', { type: 'submit', class: 'bb-btn bb-primary bb-add-btn', 'aria-label': 'Add to-do' }, h('span', { html: I.plus }), h('span', { class: 'bb-add-word', text: 'Add' })));
      ui.todoList = h('div', { class: 'bb-list-wrap' });
      ui.todoIn = inp;
      if (S.split) {
        // tabs: the list, then the add line as the card's last row, then the done ones folded away
        form.classList.add('bb-add-row');
        form.prepend(h('span', { class: 'bb-ri', html: I.plus }));
        ui.todoForm = form;
        ui.todoDone = h('div');
        s.body.append(ui.todoList, form, ui.todoDone);
      } else s.body.append(form, ui.todoList);
    }

    // Calendar
    {
      const s = secs.cal;
      ui.calList = h('div', { class: 'bb-list-wrap' });
      const title = h('input', { type: 'text', class: 'bb-in', maxlength: 300, placeholder: 'What’s happening?', 'aria-label': 'Event title', autocomplete: 'off', enterkeyhint: 'done' });
      const when = whenPicker(true);
      const form = h('form', { class: 'bb-form', hidden: true, onsubmit: (e) => {
        e.preventDefault();
        const t = title.value.trim();
        const w = when.read();
        if (!t) { title.focus(); return; }
        if (!w) return;
        title.value = '';
        form.hidden = true; open.hidden = false;
        send({ op: 'event.add', id: newId(), title: t.slice(0, 300), at: w.at, allDay: w.allDay }, '“' + short(t) + '”');
      } }, title, when.el, h('div', { class: 'bb-acts' },
        h('button', { type: 'submit', class: 'bb-btn bb-primary' }, 'Add to calendar'),
        h('button', { type: 'button', class: 'bb-btn bb-quiet', onclick: () => { form.hidden = true; open.hidden = false; } }, 'Cancel')));
      const open = h('button', { type: 'button', class: 'bb-btn bb-quiet bb-wide', onclick: () => { when.set(null); form.hidden = false; open.hidden = true; title.focus(); } },
        h('span', { html: I.plus }), h('span', { text: 'Add an event' }));
      ui.calAddOn = (t) => { when.set(t, true); form.hidden = false; open.hidden = true; title.focus(); };
      if (S.split) {
        // tabs: a new plan is a sheet (the round button while the bar is empty, or a tap on a free day)
        form.hidden = false;
        form.querySelector('[type=submit]').textContent = 'Add to plans';
        form.querySelector('[type=submit]').className = 'bb-btn bb-primary bb-wide';
        form.querySelector('.bb-btn.bb-quiet').remove();
        title.placeholder = 'What is the plan?';
        title.setAttribute('aria-label', 'Plan title');
        form.addEventListener('submit', () => { if (form.hidden) { form.hidden = false; sheetClose(); } });
        ui.planOpen = (t) => { when.set(t == null ? null : t, t != null); title.value = ''; sheetOpen('New plan', form, title); };
        ui.calAddOn = (t) => ui.planOpen(t);
        ui.week = h('div', { class: 'bb-cal bb-card', role: 'group', 'aria-label': 'Calendar' });
        s.body.append(ui.week, ui.calList);
      } else s.body.append(ui.calList, open, form);
    }

    // Say it: one sentence becomes to-dos, events or a countdown (the keyboard's mic does the listening).
    {
      const inp = h('input', { type: 'text', class: 'bb-in', maxlength: 300, placeholder: 'Say it: dinner Friday 7pm', 'aria-label': 'Add by saying it', autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'send' });
      const go = h('button', { type: 'submit', class: 'bb-btn bb-primary bb-add-btn', 'aria-label': S.split ? 'New plan' : 'Add it' }, h('span', { html: I.plus }), h('span', { class: 'bb-add-word', text: 'Add' }));
      ui.talkIn = inp; ui.talkGo = go;
      ui.talk = h('form', { class: 'bb-add bb-talk', onsubmit: (e) => {
        e.preventDefault();
        const t = inp.value.trim();
        if (t) talk(t);
        else if (S.split && !typed) ui.planOpen();
        else inp.focus();
      } }, inp, go);
      // the return key on an empty line does nothing; the round button opens the New plan window
      let typed = false;
      inp.addEventListener('keydown', (e) => { typed = e.key === 'Enter'; });
      inp.addEventListener('keyup', () => { typed = false; });
      const goSays = () => go.setAttribute('aria-label', S && S.split && !inp.value.trim() ? 'New plan' : 'Add it');
      inp.addEventListener('input', goSays); ui.talkSays = goSays;
    }

    ui.status = h('p', { class: 'bb-status', role: 'status' });
    ui.clocks = h('div', { class: 'bb-clocks', 'aria-label': 'Your times and weather' });
    S.ui = ui;
    if (S.split) { buildSplit(ui, secs); return; }
    root.replaceChildren(ui.note, ui.clocks, ui.talk,
      h('div', { class: 'bb-grid' },
        h('div', { class: 'bb-col' }, secs.countdown.sec, secs.think.sec),
        h('div', { class: 'bb-col' }, secs.todo.sec, secs.cal.sec)),
      ui.status);
  }

  // ---------- the app's tabs: each part goes where the app asks (Home, Plans, Hearts) ----------
  const FIG = () => window.BesideFigures || null;
  // Who is who comes from the app: the room's host is Mo, the guest is Semal. Only with no role (the board's own
  // page) does the clock decide.
  const whoMe = () => (S && S.role === 'host' ? 'mo' : S && S.role === 'guest' ? 'semal' : myZone() === LA ? 'semal' : 'mo');
  const whoThem = () => (whoMe() === 'mo' ? 'semal' : 'mo');
  const zoneOf = (who) => (who === 'semal' ? LA : LONDON);
  // The figure for whoever sent something, picked by their name.
  const whoOf = (from) => {
    const n = String(from || '').trim().toLowerCase();
    const F = FIG();
    if (F) { const hit = Object.keys(F.NAME).find((k) => F.NAME[k].toLowerCase() === n); if (hit) return hit; }
    return isMe(from) ? whoMe() : whoThem();
  };
  // Who sent a heart. A heart says which side sent it (host is Mo, guest is Semal), so it is right on every device
  // whatever name that device goes by; hearts from before that are told by name.
  const whoSent = (t) => (t.role === 'host' ? 'mo' : t.role === 'guest' ? 'semal' : whoOf(t.from));
  const mine = (t) => (t.role && S.role ? t.role === S.role : isMe(t.from));
  const placeholderName = (n) => !n || /^(host|guest|someone)$/i.test(n.trim());
  const nameOf = (n) => (placeholderName(n) ? theirName(S.lastView) || 'them' : n); // never "Host" or "Guest" on the page
  // Their name: from the app, else the latest name on the board that isn't mine, else the figure's own name.
  function theirName(b) {
    if (S.them) return S.them;
    const names = [];
    (b ? b.thinks : []).forEach((t) => { if (!mine(t)) names.push([t.at || 0, t.from]); });
    (b ? b.todos : []).forEach((t) => names.push([t.at || 0, t.by]));
    (b ? b.events : []).forEach((e) => names.push([e.at || 0, e.by]));
    names.sort((x, y) => y[0] - x[0]);
    const n = names.map((x) => x[1]).find((x) => x && !isMe(x) && !placeholderName(x));
    return n || '';
  }
  // The other person's name, for words like "for Semal" and "Semal's time".
  const themName = () => nameFor(whoThem(), S && S.lastView) || 'them';
  const nameFor = (who, b) => (who === whoMe() ? (placeholderName(S.name) ? '' : S.name) : theirName(b)) || (FIG() ? FIG().NAME[who] : '');
  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  function buildSplit(ui, secs) {
    const T = S.t;
    const put = (k, ...kids) => { if (T[k]) { T[k].classList.add('bboard', 'bb-tabs'); T[k].replaceChildren(...kids.filter(Boolean)); } };
    // Say it: one line above the tab bar. Type it, or use the keyboard's own mic.
    ui.talk.prepend(h('span', { class: 'bb-ri', html: svg('mic') }));
    ui.talkIn.placeholder = 'Dinner Friday 7pm';
    ui.talkIn.setAttribute('aria-label', 'Say it. Type, or use your keyboard mic.');
    put('countdown', secs.countdown.sec);
    // Plans: the countdown leads (or, with nothing at all yet, the empty page), then the week and the plans, the
    // to-dos, and Say it above the tab bar.
    ui.pTop = h('div', { class: 'bb-ptop' });
    ui.pGrid = h('div', { class: 'bb-grid' }, h('div', { class: 'bb-col' }, secs.cal.sec), h('div', { class: 'bb-col' }, secs.todo.sec));
    put('plans', ui.pTop, ui.pGrid, ui.status, ui.talk);
    // Hearts: their latest note, one big button, the week, and the row to every note and photo
    put('hearts', secs.think.sec);
    put('note', ui.note);
  }
  const go = (tab) => { if (S && S.opts.go) S.opts.go(tab); };

  // ---------- the board's own sheet (a new plan, the countdown, notes and photos) ----------
  // Built once, the app's sheet look (index.html .sheet > .menu). It only fades in, like every sheet.
  let SH = null;
  function sheetEl() {
    if (SH) return SH;
    const title = h('h2', { id: 'bbSheetTitle' });
    const line = h('p');
    const pic = h('img', { class: 'pic', width: 48, height: 48, alt: '' });
    const body = h('div', { class: 'body bboard bb-tabs bb-sheet-body' });
    const x = h('button', { type: 'button', class: 'close', 'aria-label': 'Close', html: svg('x'), onclick: () => sheetClose() });
    const el = h('div', { class: 'sheet bb-psheet', hidden: true, onclick: (e) => { if (e.target === el) sheetClose(); } },
      h('div', { class: 'menu', role: 'dialog', tabindex: '-1', 'aria-modal': 'true', 'aria-labelledby': 'bbSheetTitle', onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); sheetClose(); } } },
        h('header', {}, pic, h('div', {}, title, line), x), body));
    document.body.append(el);
    SH = { el, title, line, pic, body, back: null, kind: '' };
    return SH;
  }
  const LOOKS = { Countdown: ['chain', 'The paper chain in the corner of the house.'], 'New plan': ['cal', 'It goes on both calendars.'], 'Notes and photos': ['heart', 'Every heart that came with words or a picture.'] };
  function sheetOpen(title, content, focus, kind) {
    const sh = sheetEl();
    const bs = document.getElementById('boardSheet');
    sh.el.classList.toggle('dark', !!bs && bs.classList.contains('dark')); // in a call, sheets are dark
    if (sh.el.hidden) sh.back = document.activeElement;
    sh.title.textContent = title;
    const [pic, line] = LOOKS[title] || ['cal', ''];
    sh.pic.src = 'things/' + pic + '.webp?v=1';
    sh.line.textContent = line;
    sh.kind = kind || '';
    sh.body.replaceChildren(content);
    sh.el.hidden = false;
    const fine = !!(window.matchMedia && matchMedia('(pointer: fine)').matches);
    try { (fine && focus ? focus : sh.el.firstElementChild).focus({ preventScroll: true }); } catch (e) { /* nothing to focus */ }
  }
  function sheetClose() {
    if (!SH || SH.el.hidden) return;
    SH.el.hidden = true;
    SH.kind = '';
    const b = SH.back;
    SH.back = null;
    if (b && b.isConnected && b.focus) { try { b.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
  }

  // ---------- a row you swipe to delete ----------
  // Swipe left to show Delete; a long swipe deletes at once. The same Delete button is there for a keyboard and a
  // screen reader (it slides into view when it has focus), and a right click or a mouse drag opens the row too.
  const OPEN_W = 96;
  function swipeRow(cls, label, kids, onDelete, data) {
    const del = h('button', { type: 'button', class: 'bb-del', 'aria-label': 'Delete ' + label, onclick: () => onDelete() }, 'Delete');
    const face = h('div', { class: 'bb-face' }, kids);
    const row = h('div', { class: 'bb-swipe ' + (cls || ''), ...(data || {}) }, del, face);
    let x0 = 0, y0 = 0, dx = 0, base = 0, on = false, drag = false, pid = null;
    const put = (x, anim) => { face.style.transition = anim ? '' : 'none'; face.style.transform = x ? 'translateX(' + x + 'px)' : ''; };
    const shut = () => { row.classList.remove('bb-open'); put(0, true); if (S && S.swOpen === row) S.swOpen = null; };
    const open = () => {
      if (S && S.swOpen && S.swOpen !== row && S.swOpen.bbShut) S.swOpen.bbShut();
      row.classList.add('bb-open'); put(-OPEN_W, true); if (S) S.swOpen = row;
    };
    row.bbShut = shut;
    face.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      x0 = e.clientX; y0 = e.clientY; dx = 0; on = true; drag = false; pid = e.pointerId;
      base = row.classList.contains('bb-open') ? -OPEN_W : 0;
    });
    face.addEventListener('pointermove', (e) => {
      if (!on || e.pointerId !== pid) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (!drag) {
        if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { on = false; return; } // a scroll
        if (Math.abs(mx) < 8) return;
        drag = true;
        row.classList.add('bb-drag');
        try { face.setPointerCapture(pid); } catch (er) { /* fine without */ }
      }
      dx = mx;
      put(Math.min(0, Math.max(-row.clientWidth, base + dx)), false);
    });
    const end = () => {
      if (!on) return;
      on = false;
      if (!drag) return;
      row.classList.remove('bb-drag');
      const x = base + dx;
      face.dataset.swiped = '1';
      setTimeout(() => { delete face.dataset.swiped; }, 0);
      if (x < -row.clientWidth * 0.6) { put(-row.clientWidth, true); row.classList.add('bb-gone'); setTimeout(onDelete, 160); }
      else if (x < -OPEN_W / 2) open(); else shut();
    };
    face.addEventListener('pointerup', end);
    face.addEventListener('pointercancel', () => { on = false; if (drag) { row.classList.remove('bb-drag'); shut(); } });
    // a tap after a swipe is not a tap on what is under the finger
    face.addEventListener('click', (e) => { if (face.dataset.swiped) { e.stopPropagation(); e.preventDefault(); } else if (row.classList.contains('bb-open')) { e.stopPropagation(); e.preventDefault(); shut(); } }, true);
    face.addEventListener('contextmenu', (e) => { if (e.pointerType === 'touch') return; e.preventDefault(); if (row.classList.contains('bb-open')) shut(); else open(); });
    del.addEventListener('focus', () => { if (!row.classList.contains('bb-open')) open(); });
    row.addEventListener('focusout', (e) => { if (!row.contains(e.relatedTarget) && row.classList.contains('bb-open') && !on) shut(); });
    row.addEventListener('keydown', (e) => { if (e.key === 'Escape' && row.classList.contains('bb-open')) { e.stopPropagation(); shut(); } });
    return row;
  }

  // ---------- empty moments: the two of you, one sentence, one button ----------
  function emptyPat(head, line, btnText, fn, big) {
    return h('div', { class: 'bb-empty-pat' + (big ? ' bb-big-empty' : '') },
      h('img', { class: 'bb-pair', src: 'things/wave.webp', alt: '', width: 256, height: 256 }),
      head ? h('p', { class: 'bb-empty-h', text: head }) : null,
      h('p', { class: 'bb-empty-line', text: line }),
      btnText ? h('button', { type: 'button', class: 'bb-btn bb-primary bb-empty-btn', onclick: fn }, h('span', { html: I.plus }), h('span', { text: btnText })) : null);
  }

  // Thinking of you: sent at once. The house shows it land on their wall.
  function sendThink(noteText, photo) {
    // role: the server pings the other person's devices (host is Mo, guest is Semal).
    send({ op: 'think', id: newId(), from: S.name, note: noteText || '', photo: photo || undefined, role: S.role || undefined }, 'that');
  }
  const short = (t) => (t.length > 40 ? t.slice(0, 38) + '…' : t);

  // "“Dinner”, Fri 6 Nov, 7:00 pm London"
  function said(a) {
    if (a.kind === 'todo') return '“' + short(a.text) + '” to the list';
    const z = myZone();
    const day = a.allDay ? fmt('UTC', { weekday: 'short', day: 'numeric', month: 'short' }).format(a.at) : fmt(z, { weekday: 'short', day: 'numeric', month: 'short' }).format(a.at);
    const time = a.allDay ? '' : ', ' + timeIn(a.at, z) + ' ' + (z === LA ? 'LA' : 'London');
    return (a.kind === 'countdown' ? 'a countdown to “' : '“') + short(a.title) + '”, ' + day + time;
  }
  async function talk(t) {
    if (S.talking) return;
    const me = S;
    S.talking = true;
    S.ui.talkGo.disabled = true;
    render();
    let msg = '';
    try {
      const r = await api('/talk', { method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ text: t.slice(0, 300), by: S.name, zone: myZone() }) }, 35000);
      if (r.ok) {
        const j = await r.json();
        if (me !== S) return;
        accept(j.board);
        if (j.added && j.added.length) {
          if (S.ui.talkIn.value.trim() === t) { S.ui.talkIn.value = ''; S.ui.talkSays(); }
          const undo = j.undo || [];
          note('Added ' + j.added.map(said).join(', and ') + '.', undo.length ? { label: 'Undo', fn: () => undo.forEach((o) => send(o, 'the undo')) } : null);
        } else note(j.reply || 'Nothing to add in that. Try a day, a time or a thing to do.');
      } else msg = [400, 429, 503].includes(r.status) ? (await r.text()).slice(0, 200) : 'Beside isn’t answering. Please try again.';
    } catch (e) {
      msg = 'The connection dropped. Please try again.';
    } finally {
      if (me === S) {
        S.talking = false;
        S.ui.talkGo.disabled = false;
        if (msg) note(msg);
        render();
      }
    }
  }
  const isMe = (n) => !!n && !!S.name && n.trim().toLowerCase() === S.name.trim().toLowerCase();

  function showPhoto(src) {
    const v = h('div', { class: 'bboard bb-viewer', role: 'dialog', 'aria-label': 'Photo', onclick: () => v.remove() }, h('img', { src, alt: '' }));
    const esc = (e) => { if (e.key === 'Escape') { v.remove(); document.removeEventListener('keydown', esc); } };
    document.addEventListener('keydown', esc);
    document.body.append(v);
  }

  // ---------- both your times and weather ----------
  // Weather from Open-Meteo (free, no key, no personal data: two fixed places), asked at most every 30 minutes.
  const PLACES = [
    { z: LONDON, label: 'London', lat: 51.51, lon: -0.13, unit: 'C' },
    { z: LA, label: 'Los Angeles', lat: 34.05, lon: -118.24, unit: 'F' },
  ];
  const WX = { at: 0, busy: false, now: {} };
  const SKY = [[0, 'Clear'], [1, 'Mostly clear'], [2, 'Partly cloudy'], [3, 'Cloudy'], [48, 'Fog'], [57, 'Drizzle'], [65, 'Rain'],
    [67, 'Freezing rain'], [77, 'Snow'], [82, 'Showers'], [86, 'Snow showers'], [99, 'Thunderstorms']];
  const sky = (c) => { for (const [max, w] of SKY) if (c <= max) return w; return ''; };
  function weather() {
    if (WX.busy || Date.now() - WX.at < 30 * 60000) return;
    WX.busy = true;
    const q = 'latitude=' + PLACES.map((p) => p.lat).join(',') + '&longitude=' + PLACES.map((p) => p.lon).join(',') + '&current=temperature_2m,weather_code,is_day&timezone=auto';
    fetch('https://api.open-meteo.com/v1/forecast?' + q, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      const list = Array.isArray(j) ? j : j ? [j] : [];
      list.forEach((x, i) => { if (x && x.current && PLACES[i]) WX.now[PLACES[i].z] = x.current; });
      if (list.length) { WX.at = Date.now(); render(); }
    }).catch(() => {}).finally(() => { WX.busy = false; });
  }
  function partOfDay(hr) { return hr < 5 ? 'night' : hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : hr < 21 ? 'evening' : 'night'; }
  // "Drizzle, 11°C": the weather words for one place, or nothing before the weather has come.
  function wxWords(p, w) {
    if (!w || typeof w.temperature_2m !== 'number') return '';
    const deg = p.unit === 'F' ? Math.round(w.temperature_2m * 9 / 5 + 32) : Math.round(w.temperature_2m);
    return (sky(w.weather_code) ? sky(w.weather_code) + ', ' : '') + deg + '°' + p.unit;
  }
  // "21° clear": shorter, for the line under the house, in the degrees of whoever is looking (Mo's phone says C,
  // Semal's F), so both places read the same way.
  function wxShort(w) {
    if (!w || typeof w.temperature_2m !== 'number') return '';
    const f = whoMe() === 'semal';
    const deg = Math.round(f ? w.temperature_2m * 9 / 5 + 32 : w.temperature_2m);
    const s = sky(w.weather_code);
    return deg + '°' + (s ? ' ' + s.toLowerCase() : '');
  }
  // What each window shows, so it matches the words.
  const winKind = (c) => (typeof c !== 'number' ? 'none' : c <= 1 ? 'clear' : c === 2 ? 'part' : c === 3 ? 'cloud' : c <= 48 ? 'fog' : c <= 57 ? 'drizzle'
    : c <= 67 || (c >= 80 && c <= 82) ? 'rain' : c >= 95 ? 'thunder' : 'snow');
  function drawClocks(now) {
    const el = S.ui.clocks;
    if (!el) return;
    if (S.split) return; // the house shows them
    el.replaceChildren(...PLACES.map((p) => {
      const t = parts(now, p.z);
      const wx = wxWords(p, WX.now[p.z]);
      return h('div', { class: 'bb-clock' + (p.z === HERE ? ' bb-mine' : '') },
        h('span', { class: 'bb-clock-place', text: p.label }),
        h('b', { class: 'bb-clock-time', text: fmt(p.z, { hour: 'numeric', minute: '2-digit' }).format(now) }),
        h('span', { class: 'bb-clock-sub', text: [partOfDay(t.h), wx].filter(Boolean).join(' · ') }));
    }));
  }

  // ---------- drawing ----------
  function render() {
    if (!S || !S.ui) return;
    const b = view();
    S.lastView = b;
    const ui = S.ui;
    const now = Date.now();
    drawClocks(now);
    weather();

    // Countdown
    {
      const c = b.countdown;
      const sec = ui.secs.countdown;
      ui.cdShow.replaceChildren();
      if (!ui.cdForm.hidden) { ui.cdShow.hidden = true; } else {
        ui.cdShow.hidden = false;
        if (!c) {
          sec.sum.textContent = '';
          ui.cdShow.append(h('div', { class: 'bb-empty' }, h('p', { text: S.loaded ? 'Counting down to something? Pick the day.' : 'Opening…' })));
          if (S.split && S.loaded) ui.cdShow.prepend(meet(60));
          if (S.loaded) ui.cdShow.append(h('button', { type: 'button', class: 'bb-btn bb-quiet bb-wide', onclick: ui.cdOpen }, 'Set a countdown'));
        } else if (S.split) {
          cdSplit(c, now, sec);
        } else {
          const left = c.at - now;
          const big = h('div', { class: 'bb-big' });
          if (left <= 0) {
            big.append(h('div', { class: 'bb-here', text: 'It’s here' }));
            sec.sum.textContent = 'It’s here';
          } else {
            const d = Math.floor(left / DAY);
            const hr = Math.floor((left % DAY) / 36e5);
            const mn = Math.floor((left % 36e5) / 6e4);
            const unit = (n, one, many) => h('div', { class: 'bb-unit' }, h('b', { text: String(n) }), h('span', { text: n === 1 ? one : many }));
            if (d > 0) big.append(unit(d, 'day', 'days'), unit(hr, 'hour', 'hours'));
            else big.append(unit(hr, 'hour', 'hours'), unit(mn, 'minute', 'minutes'));
            sec.sum.textContent = d > 0 ? d + (d === 1 ? ' day' : ' days') : hr + ' h ' + mn + ' min';
          }
          ui.cdShow.append(
            h('p', { class: 'bb-cd-title', text: c.title }),
            big,
            h('p', { class: 'bb-cd-when', text: fmt(HERE, { weekday: 'long', day: 'numeric', month: 'long' }).format(c.at) }),
            h('p', { class: 'bb-hint bb-center', text: bothTimes(c.at, keyOf(c.at, HERE)) }),
            h('div', { class: 'bb-center' }, h('button', { type: 'button', class: 'bb-link', onclick: ui.cdOpen }, 'Change')));
        }
      }
    }

    // Thinking of you
    {
      const sec = ui.secs.think;
      const top = b.thinks.find((t) => !mine(t));
      ui.thTop.replaceChildren();
      if (top && S.split) {
        // their latest heart leads: who and when, then their own words in the voice font
        const fresh = S.seenThink && S.seenThink !== top.id;
        const who = whoSent(top), f = FIG();
        ui.thTop.append(h('div', { class: 'bb-latest bb-card' + (fresh ? ' bb-pulse' : '') },
          h('p', { class: 'bb-latest-who' }, h('span', { class: 'bb-head-fig bb-fig-' + who, html: f ? f.figure(who, { pose: 'head', label: '' }) : I.heart }),
            h('span', { text: 'From ' + nameOf(top.from) + ', ' + ago(top.at) })),
          h('p', { class: top.note ? 'bb-latest-note' : 'bb-latest-plain', text: top.note || nameOf(top.from) + ' is thinking of you' }),
          top.photo ? h('button', { type: 'button', class: 'bb-th-photo', 'aria-label': 'Open photo', onclick: () => showPhoto(photoUrl(top)) }, h('img', { src: photoUrl(top), alt: 'Photo from ' + nameOf(top.from), loading: 'lazy' })) : null));
        sec.sum.textContent = nameOf(top.from) + ' · ' + ago(top.at);
      } else if (top) {
        const fresh = S.seenThink && S.seenThink !== top.id;
        ui.thTop.append(h('div', { class: 'bb-th-card' + (fresh ? ' bb-pulse' : '') },
          h('p', { class: 'bb-th-line' }, h('span', { html: I.heart, class: 'bb-th-heart' }), h('span', {}, h('b', { text: nameOf(top.from) }), ' is thinking of you'), h('span', { class: 'bb-ago', text: (S.split ? '' : ' · ') + ago(top.at) })),
          top.note ? h('p', { class: 'bb-th-note', text: top.note }) : null,
          top.photo ? h('button', { type: 'button', class: 'bb-th-photo', 'aria-label': 'Open photo', onclick: () => showPhoto(photoUrl(top)) }, h('img', { src: photoUrl(top), alt: 'Photo from ' + nameOf(top.from), loading: 'lazy' })) : null));
        sec.sum.textContent = nameOf(top.from) + ' · ' + ago(top.at);
      } else sec.sum.textContent = '';
      if (top) S.seenThink = top.id; else if (!S.seenThink && S.loaded) S.seenThink = '-';
      const sent = b.thinks.find(mine);
      ui.thSent.textContent = sent ? 'You last sent one ' + ago(sent.at) + '.' : '';
      const rest = b.thinks.filter((t) => t !== top); // every other heart kept, newest first
      ui.thList.replaceChildren();
      if (S.split) thSplit(b, rest);
      else if (rest.length) {
        const row = (t) => h('div', { class: 'bb-row bb-th-row' },
          t.photo ? h('button', { type: 'button', class: 'bb-thumb', 'aria-label': 'Open photo', onclick: () => showPhoto(photoUrl(t)) }, h('img', { src: photoUrl(t), alt: '', loading: 'lazy' })) : h('span', { class: 'bb-dot', html: I.heart }),
          h('div', { class: 'bb-row-main' }, h('p', {}, h('b', { text: mine(t) ? 'You' : nameOf(t.from) }), h('span', { class: 'bb-ago', text: ' · ' + ago(t.at) })), t.note ? h('p', { class: 'bb-sub', text: t.note }) : null));
        ui.thList.append(fold('think', ['Earlier (' + rest.length + ')', 'Hide earlier'], S.folds.think ? thRows(rest, row) : []));
      }
    }

    // To-do
    {
      const sec = ui.secs.todo;
      const open = b.todos.filter((t) => !t.done).reverse(); // newest first
      const done = b.todos.filter((t) => t.done).sort((x, y) => (y.doneAt || 0) - (x.doneAt || 0));
      sec.sum.textContent = open.length ? open.length + ' to go' : done.length ? 'All done' : '';
      if (S.split) todoSplit(open, done);
      else {
      const row = (t) => h('div', { class: 'bb-row bb-todo' + (t.done ? ' bb-done' : ''), 'data-id': t.id },
        h('button', { type: 'button', class: 'bb-tick', role: 'checkbox', 'aria-checked': String(!!t.done), 'aria-label': (t.done ? 'Not done: ' : 'Done: ') + t.text, html: I.tick, onclick: () => send({ op: 'todo.toggle', id: t.id, done: !t.done }, '“' + short(t.text) + '”') }),
        h('div', { class: 'bb-row-main' }, h('p', { class: 'bb-todo-text', text: t.text }), t.by && !isMe(t.by) ? h('p', { class: 'bb-sub', text: S.split ? 'Added by ' + nameOf(t.by) : nameOf(t.by) }) : null),
        h('button', { type: 'button', class: 'bb-x', 'aria-label': 'Delete ' + t.text, html: I.x, onclick: () => {
          send({ op: 'todo.delete', id: t.id }, 'that');
          note('Deleted “' + short(t.text) + '”.', { label: 'Undo', fn: () => send({ op: 'todo.add', id: t.id, text: t.text }, '“' + short(t.text) + '”') });
        } }));
      ui.todoList.replaceChildren();
      if (!open.length && S.split && S.loaded) ui.todoList.append(h('div', { class: 'bb-empty bb-empty-sofa' }, h('img', { class: 'bb-pair', src: 'things/sofa.webp', alt: '', width: 256, height: 256 }),
        h('p', { class: 'bb-empty-h', text: done.length ? 'All done for today' : 'Nothing on the list yet' }), h('p', { text: 'Say it at the top to add one.' })));
      else if (!open.length) ui.todoList.append(h('p', { class: 'bb-empty', text: S.loaded ? (done.length ? 'All done. Lovely.' : 'Nothing on the list yet.') : '' }));
      else {
        ui.todoList.append(h('div', { class: 'bb-list' }, open.slice(0, SHOW_TODOS).map(row)));
        if (open.length > SHOW_TODOS) ui.todoList.append(fold('todoMore', ['Show ' + (open.length - SHOW_TODOS) + ' more', 'Show fewer'], h('div', { class: 'bb-list' }, open.slice(SHOW_TODOS).map(row)), true));
      }
      if (done.length) ui.todoList.append(fold('done', ['Done (' + done.length + ')', 'Hide done'], h('div', { class: 'bb-list' }, done.map(row))));
      }
    }

    // Calendar
    {
      const sec = ui.secs.cal;
      const today = keyOf(now, HERE);
      const isPast = (e) => (e.allDay ? evKey(e) < today : e.at < now - 36e5);
      const up = b.events.filter((e) => !isPast(e));
      const past = b.events.filter(isPast).reverse();
      const groups = [];
      up.forEach((e) => {
        const k = evKey(e);
        let g = groups[groups.length - 1];
        if (!g || g.k !== k) groups.push(g = { k, list: [] });
        g.list.push(e);
      });
      groups.forEach((g) => g.list.sort((x, y) => (y.allDay - x.allDay) || (x.at - y.at)));
      groups.sort((x, y) => (x.k < y.k ? -1 : x.k > y.k ? 1 : 0));
      sec.sum.textContent = up.length ? (dayLabel(groups[0].k)[0] === 'Today' ? 'Today' : 'Next: ' + dayLabel(groups[0].k)[0]) : '';
      if (S.split) calSplit(b, today, up, past);
      else {
      const evRow = (e, k) => h('div', { class: 'bb-row bb-ev', 'data-id': e.id },
        h('div', { class: 'bb-row-main' }, h('p', { class: 'bb-ev-title', text: e.title }),
          h('p', { class: 'bb-sub bb-times', text: e.allDay ? 'All day' : bothTimes(e.at, k) })),
        h('button', { type: 'button', class: 'bb-x', 'aria-label': 'Delete ' + e.title, html: I.x, onclick: () => {
          send({ op: 'event.delete', id: e.id }, 'that');
          note('Deleted “' + short(e.title) + '”.', { label: 'Undo', fn: () => send({ op: 'event.add', id: e.id, title: e.title, at: e.at, allDay: !!e.allDay }, '“' + short(e.title) + '”') });
        } }));
      const day = (g) => {
        const [a, bLabel] = dayLabel(g.k);
        return h('div', { class: 'bb-day', 'data-day': g.k }, h('p', { class: 'bb-day-h' }, h('b', { text: a }), h('span', { text: bLabel })), h('div', { class: 'bb-list' }, g.list.map((e) => evRow(e, g.k))));
      };
      ui.calList.replaceChildren();
      if (ui.week) monthGrid(b, today);
      if (!groups.length) ui.calList.append(h('p', { class: 'bb-empty', text: S.loaded ? 'Nothing planned yet.' : '' }));
      else {
        ui.calList.append(...groups.slice(0, SHOW_DAYS).map(day));
        if (groups.length > SHOW_DAYS) ui.calList.append(fold('calMore', ['Show ' + (groups.length - SHOW_DAYS) + ' more ' + (groups.length - SHOW_DAYS === 1 ? 'day' : 'days'), 'Show fewer'], groups.slice(SHOW_DAYS).map(day)));
      }
      if (past.length) {
        const rows = past.slice(0, 30).map((e) => {
          const r = evRow(e, evKey(e));
          r.querySelector('.bb-times').textContent = fmt(e.allDay ? 'UTC' : HERE, { weekday: 'short', day: 'numeric', month: 'short' }).format(e.at) + (e.allDay ? '  ·  all day' : '  ·  ' + bothTimes(e.at, evKey(e)));
          return r;
        });
        ui.calList.append(fold('past', ['Past (' + past.length + ')', 'Hide past'], h('div', { class: 'bb-list bb-past' }, rows)));
      }
      }
    }

    ui.status.textContent = S.stuck && S.pending.length ? (S.pending.length === 1 ? 'One change is' : S.pending.length + ' changes are') + ' kept here until you’re back online.' : S.offline ? 'No connection. Beside keeps trying.' : S.talking ? 'Reading that…' : '';
    if (S.split) { homeSplit(b); plansTop(b, now); }
    if (SH && !SH.el.hidden && SH.kind === 'notes') notesFill();
    if (S.opts.onRender) { try { S.opts.onRender({ me: whoMe(), them: theirName(b), theirFigure: whoThem() }); } catch (e) { /* the app's own business */ } }
  }

  // ---------- tabs: Home's cards, the countdown's two figures, the week, both clocks on each plan ----------
  // Two heads with a dotted path between them: the path shortens as the day comes (two months away is the whole width).
  function meet(days) {
    const f = FIG();
    const here = days <= 0;
    const far = Math.round(8 + Math.min(1, days / 60) * 92);
    return h('div', { class: 'bb-meet' + (here ? ' bb-meet-here' : ''), role: 'img', 'aria-label': here ? 'The two of you, together' : 'The two of you, a little closer each day' },
      h('span', { class: 'bb-meet-h bb-meet-mo', html: f ? f.figure('mo', { pose: 'head', label: '' }) : '' }),
      here ? h('span', { class: 'bb-meet-heart', html: f ? f.softHeart() : '' }) : h('span', { class: 'bb-meet-path', style: 'width:' + far + '%' }),
      h('span', { class: 'bb-meet-h bb-meet-semal', html: f ? f.figure('semal', { pose: 'head', label: '' }) : '' }));
  }
  function cdSplit(c, now, sec) {
    const ui = S.ui;
    const left = c.at - now;
    let num = '', unit = '';
    if (left <= 0) sec.sum.textContent = 'It’s here';
    else {
      const d = Math.floor(left / DAY), hr = Math.floor((left % DAY) / 36e5), mn = Math.max(1, Math.floor((left % 36e5) / 6e4));
      if (d > 0) { num = String(d); unit = (d === 1 ? 'day' : 'days') + ' to go'; } else if (hr > 0) { num = String(hr); unit = (hr === 1 ? 'hour' : 'hours') + ' to go'; } else { num = String(mn); unit = (mn === 1 ? 'minute' : 'minutes') + ' to go'; }
      sec.sum.textContent = num + ' ' + unit;
    }
    const mz = zoneOf(whoMe()), at = parts(c.at, mz);
    ui.cdShow.append(
      left <= 0 ? h('div', { class: 'bb-here', text: 'It’s here' }) : h('div', { class: 'bb-cd-num' }, h('b', { text: num }), h('span', { text: unit.replace('to go', 'until') })),
      h('p', { class: 'bb-cd-title', text: c.title }),
      meet(Math.ceil(left / DAY)),
      h('p', { class: 'bb-cd-when', text: fmt(mz, { weekday: 'long', day: 'numeric', month: 'long' }).format(c.at) + (at.h || at.mi ? ', ' + hm(c.at, mz) : '') }),
      h('button', { type: 'button', class: 'bb-btn bb-quiet bb-wide', onclick: ui.cdOpen, 'aria-label': 'Change the countdown' }, 'Change'));
  }
  // A full month, with the months before and after a tap away. A dot marks a day with plans. Tapping a day goes
  // to its plans in the list below, or starts a new plan on that day.
  const CAL_BACK = 12, CAL_AHEAD = 36; // how far it goes, in months
  function monthGrid(b, today) {
    const ui = S.ui;
    const has = new Set(b.events.map(evKey));
    const by = planDots(b);
    const [ty, tm] = today.split('-').map(Number);
    const nowIdx = ty * 12 + tm - 1;
    const idx = Math.min(nowIdx + CAL_AHEAD, Math.max(nowIdx - CAL_BACK, S.calMonth == null ? nowIdx : S.calMonth));
    const y = Math.floor(idx / 12), mo = idx % 12 + 1;
    const go = (n) => { S.calMonth = idx + n; render(); };
    const mid = Date.UTC(y, mo - 1, 15, 12);
    const title = fmt('UTC', { month: 'long', year: 'numeric' }).format(mid);
    const arrow = (d, label, n, off) => h('button', { type: 'button', class: 'bb-cal-go', 'aria-label': label, disabled: off, onclick: () => go(n), html: svg(d) });
    const head = h('div', { class: 'bb-cal-head' },
      h('h2', { class: 'bb-cal-title', 'aria-live': 'polite', text: title }),
      idx === nowIdx ? null : h('button', { type: 'button', class: 'bb-cal-today', onclick: () => go(nowIdx - idx), text: 'Today' }),
      arrow('chevl', 'Previous month', -1, idx <= nowIdx - CAL_BACK),
      arrow('chev', 'Next month', 1, idx >= nowIdx + CAL_AHEAD));
    // Weeks start on Monday.
    const names = [];
    for (let i = 0; i < 7; i++) names.push(h('span', { text: fmt('UTC', { weekday: 'narrow' }).format(Date.UTC(2024, 0, 1 + i, 12)) }));
    const first = (new Date(Date.UTC(y, mo - 1, 1, 12)).getUTCDay() + 6) % 7;
    const count = new Date(Date.UTC(y, mo, 0, 12)).getUTCDate();
    const cells = [];
    for (let i = 0; i < first; i++) cells.push(h('span', { class: 'bb-cal-blank' }));
    for (let d = 1; d <= count; d++) {
      const noon = Date.UTC(y, mo - 1, d, 12);
      const k = keyOf(noon, 'UTC');
      const past = k < today, plans = has.has(k);
      const long = fmt('UTC', { weekday: 'long', day: 'numeric', month: 'long' }).format(noon);
      cells.push(h('button', { type: 'button', class: 'bb-cal-day' + (k === today ? ' bb-today' : '') + (past ? ' bb-past' : ''),
        'aria-label': long + (k === today ? ', today' : '') + (plans ? ', has plans' : ''), 'data-key': k, onclick: () => {
          dayTap(k, y, mo, d, plans, past);
        } }, h('span', { class: 'bb-dn', text: String(d) }), dotsFor(by[k])));
    }
    ui.week.replaceChildren(head, h('div', { class: 'bb-cal-names', 'aria-hidden': 'true' }, names), h('div', { class: 'bb-cal-grid' }, cells));
  }
  // The newest few hearts, then every earlier one under a fold, so the list stays short until it is asked for.
  // (Rows are only built when they are on show: there can be 200.)
  function thRows(rest, row) {
    const more = rest.length - SHOW_THINKS;
    return [h('div', { class: 'bb-list' }, rest.slice(0, SHOW_THINKS).map(row)),
      more > 0 ? fold('thinkMore', ['Show earlier hearts (' + more + ')', 'Hide earlier hearts'], S.folds.thinkMore ? h('div', { class: 'bb-list' }, rest.slice(SHOW_THINKS).map(row)) : [], true) : null].filter(Boolean);
  }
  // Hearts (tabs): today's count in the heading, the week as dots in each person's colour, and the row to every
  // note and photo. With no hearts at all: the two of you, one sentence, and the big button.
  function thSplit(b, rest) {
    const ui = S.ui;
    const none = S.loaded && !b.thinks.length;
    ui.thEmpty.hidden = !none;
    if (none && !ui.thEmpty.firstChild) ui.thEmpty.append(emptyPat('No hearts yet', 'Send ' + themName() + ' a heart to say you are thinking of them.', '', null));
    if (!none) ui.thEmpty.replaceChildren();
    ui.thWeek.hidden = ui.thNotes.hidden = !b.thinks.length;
    const now = Date.now();
    const today = keyOf(now, HERE);
    const cnt = document.getElementById('bHeartsToday');
    const nToday = b.thinks.filter((t) => t.at && keyOf(t.at, HERE) === today).length;
    if (cnt) cnt.textContent = S.loaded && nToday ? nToday + ' today' : '';
    // the last seven days, today on the right
    const days = [];
    for (let i = 6; i >= 0; i--) { const t = now - i * DAY; days.push({ k: keyOf(t, HERE), t, me: 0, them: 0 }); }
    const at = {};
    days.forEach((d) => { at[d.k] = d; });
    b.thinks.forEach((t) => { const d = t.at && at[keyOf(t.at, HERE)]; if (d) { if (mine(t)) d.me++; else d.them++; } });
    const them = themName();
    const sum = days.reduce((a, d) => [a[0] + d.me, a[1] + d.them], [0, 0]);
    const MAX = 8; // dots per person per day; the words carry the exact numbers
    const key = JSON.stringify(days.map((d) => [d.k, d.me, d.them])) + them;
    if (ui.thWeek.dataset.k !== key) {
      ui.thWeek.dataset.k = key;
      ui.thWeek.setAttribute('aria-label', 'This week you sent ' + sum[0] + (sum[0] === 1 ? ' heart' : ' hearts') + ' and ' + them + ' sent ' + sum[1] + '.');
      const dots = (n, c) => Array.from({ length: Math.min(MAX, n) }, () => h('i', { class: c }));
      ui.thWeek.replaceChildren(
        h('div', { class: 'bb-hweek-head', 'aria-hidden': 'true' }, h('h2', { text: 'This week' }),
          h('span', { class: 'bb-key' }, h('span', {}, h('i', { class: 'bb-me' }), 'You'), h('span', {}, h('i', { class: 'bb-them' }), them))),
        h('div', { class: 'bb-hweek-days', 'aria-hidden': 'true' }, days.map((d, i) => h('div', { class: 'bb-hday' + (i === 6 ? ' bb-today' : '') },
          h('div', { class: 'bb-hdots' }, dots(d.me, 'bb-me'), dots(d.them, 'bb-them')),
          h('span', { text: fmt(HERE, { weekday: 'narrow' }).format(d.t) })))));
    }
    const notes = b.thinks.filter((t) => t.note || t.photo).length;
    ui.thNotes.querySelector('.bb-rv').textContent = String(notes);
    ui.thNotes.setAttribute('aria-label', 'Notes and photos ' + notes);
  }
  // Notes and photos: every heart with words or a photo, newest first, then every kept heart under one fold.
  function notesOpen() { sheetOpen('Notes and photos', h('div', { class: 'bb-notes' }), null, 'notes'); notesFill(); }
  function notesFill() {
    const b = S.lastView;
    const f = FIG();
    const box = SH.body.firstChild;
    const row = (t) => h('div', { class: 'bb-row bb-th-row' },
      t.photo ? h('button', { type: 'button', class: 'bb-thumb', 'aria-label': 'Open photo', onclick: () => showPhoto(photoUrl(t)) }, h('img', { src: photoUrl(t), alt: '', loading: 'lazy' }))
        : h('span', { class: 'bb-dot bb-dot-fig bb-fig-' + whoSent(t), html: f ? f.figure(whoSent(t), { pose: 'head', label: '' }) : I.heart }),
      h('div', { class: 'bb-row-main' }, h('p', {}, h('b', { text: mine(t) ? 'You' : nameOf(t.from) }), h('span', { class: 'bb-ago', text: ', ' + ago(t.at) })), t.note ? h('p', { class: 'bb-th-note', text: t.note }) : null));
    const withWords = b.thinks.filter((t) => t.note || t.photo);
    const kids = [];
    if (withWords.length) kids.push(h('div', { class: 'bb-list' }, withWords.slice(0, 30).map(row)));
    else kids.push(h('p', { class: 'bb-hint', text: 'No notes or photos yet. Add one under Send a heart.' }));
    if (withWords.length > 30) kids.push(fold('notesMore', ['Show earlier notes (' + (withWords.length - 30) + ')', 'Hide earlier notes'], S.folds.notesMore ? h('div', { class: 'bb-list' }, withWords.slice(30).map(row)) : [], true));
    if (b.thinks.length) kids.push(fold('thinkAll', ['Every heart (' + b.thinks.length + ')', 'Hide every heart'], S.folds.thinkAll ? thRows(b.thinks, row) : []));
    const fk = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fold : '';
    box.replaceChildren(...kids);
    if (fk) { const x = box.querySelector('[data-fold="' + fk + '"]'); if (x) x.focus(); }
  }
  // ---------- Plans (tabs) ----------
  const whoBy = (by) => (by ? whoOf(by) : whoMe());
  // "Tomorrow", "Sat", "27 Nov": the day word on the right of a plan.
  function dayWord(k) {
    const [y, mo, d] = k.split('-').map(Number);
    const noon = Date.UTC(y, mo - 1, d, 12);
    const [t0, t1, t2] = keyOf(Date.now(), HERE).split('-').map(Number);
    const n = Math.round((noon - Date.UTC(t0, t1 - 1, t2, 12)) / DAY);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n > 1 && n < 7) return fmt('UTC', { weekday: 'short' }).format(noon);
    return fmt('UTC', { weekday: 'short', day: 'numeric', month: 'short', ...(y !== t0 ? { year: 'numeric' } : {}) }).format(noon);
  }
  // "17:12 for you, 09:12 for Semal", with the weekday where it is another day there.
  function bothLine(e) {
    if (e.allDay) return 'All day';
    const mz = zoneOf(whoMe()), tz = mz === LA ? LONDON : LA;
    return hm(e.at, mz) + ' for you, ' + hm(e.at, tz) + (keyOf(e.at, tz) !== keyOf(e.at, mz) ? ' ' + weekdayIn(e.at, tz) : '') + ' for ' + themName();
  }
  function delEvent(e) {
    send({ op: 'event.delete', id: e.id }, 'that');
    note('Deleted “' + short(e.title) + '”.', { label: 'Undo', fn: () => send({ op: 'event.add', id: e.id, title: e.title, at: e.at, allDay: !!e.allDay }, '“' + short(e.title) + '”') });
  }
  function delTodo(t) {
    send({ op: 'todo.delete', id: t.id }, 'that');
    note('Deleted “' + short(t.text) + '”.', { label: 'Undo', fn: () => send({ op: 'todo.add', id: t.id, text: t.text }, '“' + short(t.text) + '”') });
  }
  // A tap on a day: go to its plans, or start a new plan on that day.
  function dayTap(k, y, mo, d, plans, past) {
    const ui = S.ui;
    let g = ui.calList.querySelector('[data-day="' + k + '"]');
    // Plans on that day sit in the "Show more" fold: open it, then go to them.
    if (!g && plans && !past && !S.folds.calMore) { S.folds.calMore = true; render(); g = ui.calList.querySelector('[data-day="' + k + '"]'); }
    // A day gone by: its plans are in the Past fold.
    if (!g && plans && past) { if (!S.folds.past) { S.folds.past = true; render(); } g = ui.calList.querySelector('[data-day="' + k + '"]') || ui.calList.querySelector('.bb-past'); }
    if (g) { g.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' }); g.classList.remove('bb-flash'); void g.offsetWidth; g.classList.add('bb-flash'); }
    else if (!past) ui.calAddOn(zoned(y, mo, d, 12, 0, myZone()));
  }
  // Who has plans on which day: a dot in the colour of whoever added each.
  function planDots(b) {
    const m = {};
    b.events.forEach((e) => { const k = evKey(e); (m[k] = m[k] || new Set()).add(whoBy(e.by)); });
    return m;
  }
  const dotsFor = (set) => h('u', { class: 'bb-pdots', 'aria-hidden': 'true' }, ['mo', 'semal'].filter((w) => set && set.has(w)).map((w) => h('i', { class: 'bb-p-' + w })));
  // One week, Monday first, today filled; "Whole month" opens the month in place.
  function weekStrip(b, today) {
    const ui = S.ui;
    const by = planDots(b);
    const [ty, tm, td] = today.split('-').map(Number);
    const noon = Date.UTC(ty, tm - 1, td, 12);
    const mon = noon - ((new Date(noon).getUTCDay() + 6) % 7) * DAY;
    const days = [];
    for (let i = 0; i < 7; i++) {
      const t = mon + i * DAY;
      const k = keyOf(t, 'UTC');
      const [y, mo, d] = k.split('-').map(Number);
      const plans = by[k], past = k < today;
      days.push(h('button', { type: 'button', class: 'bb-wday' + (k === today ? ' bb-today' : '') + (past ? ' bb-past' : ''), 'data-key': k,
        'aria-label': fmt('UTC', { weekday: 'long', day: 'numeric', month: 'long' }).format(t) + (k === today ? ', today' : '') + (plans ? ', has plans' : ''),
        onclick: () => dayTap(k, y, mo, d, !!plans, past) },
      h('span', { class: 'bb-wl', text: fmt('UTC', { weekday: 'narrow' }).format(t) }), h('b', { text: String(d) }), dotsFor(plans)));
    }
    const toggle = h('button', { type: 'button', class: 'bb-month-go', 'aria-expanded': 'false', onclick: () => { S.folds.month = true; render(); const x = ui.week.querySelector('.bb-month-go'); if (x) x.focus(); } },
      h('span', { text: 'Whole month' }), h('span', { html: svg('chevd') }));
    ui.week.replaceChildren(h('div', { class: 'bb-week-head' }, h('h2', { text: fmt('UTC', { month: 'long' }).format(noon) }), toggle), h('div', { class: 'bb-week' }, days));
  }
  function calSplit(b, today, up, past) {
    const ui = S.ui;
    if (S.folds.month) {
      monthGrid(b, today);
      ui.week.append(h('div', { class: 'bb-center' }, h('button', { type: 'button', class: 'bb-month-go', 'aria-expanded': 'true', onclick: () => { S.folds.month = false; render(); const x = ui.week.querySelector('.bb-month-go'); if (x) x.focus(); } },
        h('span', { text: 'One week' }), h('span', { class: 'bb-up', html: svg('chevd') }))));
    } else weekStrip(b, today);
    const list = up.slice().sort((x, y) => (evKey(x) < evKey(y) ? -1 : evKey(x) > evKey(y) ? 1 : (y.allDay - x.allDay) || (x.at - y.at)));
    const row = (e, old) => {
      const k = evKey(e);
      return swipeRow('bb-prow' + (old ? ' bb-old' : ''), e.title, [
        h('span', { class: 'bb-pbar bb-p-' + whoBy(e.by), 'aria-hidden': 'true' }),
        h('div', { class: 'bb-row-main' }, h('p', { class: 'bb-ev-title', text: e.title }), h('p', { class: 'bb-sub bb-times', text: bothLine(e) })),
        h('span', { class: 'bb-dayw', text: old ? fmt(e.allDay ? 'UTC' : HERE, { weekday: 'short', day: 'numeric', month: 'short' }).format(e.at) : dayWord(k) })],
      () => delEvent(e), { 'data-id': e.id, 'data-day': k });
    };
    const SHOW = 6;
    const kids = [];
    if (!list.length) {
      if (S.loaded) kids.push(emptyPat('', 'Nothing planned yet. Add the next time you will see each other.', 'Add a plan', () => ui.planOpen()));
    } else {
      kids.push(h('div', { class: 'bb-list' }, list.slice(0, SHOW).map((e) => row(e))));
      if (list.length > SHOW) kids.push(fold('calMore', ['Show ' + (list.length - SHOW) + ' more', 'Show fewer'], h('div', { class: 'bb-list' }, list.slice(SHOW).map((e) => row(e))), true));
    }
    if (past.length) kids.push(fold('past', ['Past (' + past.length + ')', 'Hide past'], h('div', { class: 'bb-list bb-past' }, past.slice(0, 30).map((e) => row(e, true)))));
    ui.calList.classList.add('bb-card', 'bb-plist');
    ui.calList.classList.toggle('bb-none', !list.length);
    ui.calList.replaceChildren(...kids);
  }
  function todoSplit(open, done) {
    const ui = S.ui;
    const row = (t) => swipeRow('bb-todo' + (t.done ? ' bb-done' : ''), t.text, [
      h('button', { type: 'button', class: 'bb-tick', role: 'checkbox', 'aria-checked': String(!!t.done), 'aria-label': (t.done ? 'Not done: ' : 'Done: ') + t.text, html: I.tick, onclick: () => send({ op: 'todo.toggle', id: t.id, done: !t.done }, '“' + short(t.text) + '”') }),
      h('div', { class: 'bb-row-main' }, h('p', { class: 'bb-todo-text', text: t.text }), t.by && !isMe(t.by) ? h('p', { class: 'bb-sub', text: 'From ' + nameOf(t.by) }) : null)],
    () => delTodo(t), { 'data-id': t.id });
    const none = !open.length && S.loaded;
    ui.todoList.replaceChildren();
    if (none) {
      // the add line waits behind the one button until it is asked for
      const shown = !!ui.todoForm.dataset.shown;
      ui.todoList.append(emptyPat('', done.length ? 'All done. Add the next thing to do together.' : 'Nothing on the list yet. Add something to do together.', shown ? '' : 'Add a to-do', () => {
        ui.todoForm.dataset.shown = '1'; render(); ui.todoIn.focus();
      }));
      ui.todoForm.hidden = !shown;
    } else {
      ui.todoForm.hidden = false;
      ui.todoList.append(h('div', { class: 'bb-list' }, open.slice(0, SHOW_TODOS).map(row)));
      if (open.length > SHOW_TODOS) ui.todoList.append(fold('todoMore', ['Show ' + (open.length - SHOW_TODOS) + ' more', 'Show fewer'], h('div', { class: 'bb-list' }, open.slice(SHOW_TODOS).map(row)), true));
    }
    ui.todoDone.replaceChildren();
    if (done.length) ui.todoDone.append(fold('done', [done.length + ' done', 'Hide done'], h('div', { class: 'bb-list' }, done.map(row))));
  }
  // The top of Plans: the countdown leads; with nothing planned at all, the empty page instead.
  function plansTop(b, now) {
    const ui = S.ui;
    const c = b.countdown && now < b.countdown.at + 2 * DAY ? b.countdown : null; // it has been and gone: room for the next one
    const nothing = S.loaded && !c && !b.todos.length && !b.events.some((e) => (e.allDay ? evKey(e) >= keyOf(now, HERE) : e.at >= now - 36e5));
    if (S.t.plans) S.t.plans.classList.toggle('bb-plans-empty', nothing);
    const key = nothing ? 'none' : !c ? (S.loaded ? 'set' : '') : JSON.stringify([c.title, c.at, Math.floor((c.at - now) / 6e4), themName()]);
    if (ui.pTop.dataset.k === key) return;
    ui.pTop.dataset.k = key;
    if (nothing) {
      ui.pTop.replaceChildren(emptyPat('Nothing planned yet', 'Add the next time you will see each other, or something to do together.', 'Add a plan', () => ui.planOpen(), true));
      return;
    }
    if (!c) {
      ui.pTop.replaceChildren(S.loaded ? h('button', { type: 'button', class: 'bb-rowbtn bb-card', 'aria-haspopup': 'dialog', onclick: ui.cdSheet },
        h('span', { class: 'bb-ri', html: svg('clock') }), h('span', { class: 'bb-rl', text: 'Set a countdown' }), h('span', { class: 'bb-rc', html: svg('chev') })) : '');
      return;
    }
    const left = c.at - now;
    let num = '', unit = '';
    if (left > 0) {
      const d = Math.floor(left / DAY), hr = Math.floor((left % DAY) / 36e5), mn = Math.max(1, Math.floor((left % 36e5) / 6e4));
      if (d > 0) { num = String(d); unit = d === 1 ? 'day until' : 'days until'; } else if (hr > 0) { num = String(hr); unit = hr === 1 ? 'hour until' : 'hours until'; } else { num = String(mn); unit = mn === 1 ? 'minute until' : 'minutes until'; }
    }
    const mz = zoneOf(whoMe());
    const p = parts(c.at, mz);
    const when = fmt(mz, { weekday: 'short', day: 'numeric', month: 'short' }).format(c.at) + (p.h || p.mi ? ', ' + hm(c.at, mz) : '');
    const words = left > 0 ? [num, unit, c.title, when].join(' ') : 'It’s here ' + c.title + ' ' + when;
    ui.pTop.replaceChildren(h('button', { type: 'button', class: 'bb-hero', 'aria-label': words + '. Change the countdown', 'aria-haspopup': 'dialog', onclick: ui.cdSheet },
      left > 0 ? h('b', { class: 'bb-hero-n', text: num }) : h('span', { class: 'bb-hero-n bb-hero-heart', html: I.heart }), ' ',
      h('span', { class: 'bb-hero-w' },
        h('span', { class: 'bb-hero-t', text: left > 0 ? unit : 'It’s here' }), ' ',
        h('span', { class: 'bb-voice', text: c.title }), ' ',
        h('span', { class: 'bb-hero-d', text: when })),
      meet(Math.ceil(left / DAY))));
  }
  function homeSplit(b) {
    const f = FIG();
    if (S.t.shared) S.t.shared.textContent = 'Shared with ' + (theirName(b) || (f ? f.NAME[whoThem()] : 'them'));
  }

  // ---------- styles (all under .bboard; only Beside's system tokens, set in index.html) ----------
  const CSS = `
.bboard{container-type:inline-size;position:relative;font:var(--body);color:var(--ink);-webkit-font-smoothing:antialiased;min-width:0}
.bboard *,.bboard *::before,.bboard *::after{box-sizing:border-box}
.bboard :where(p,h2){margin:0;padding:0}
.bboard [hidden]{display:none !important}
.bboard button{font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer;-webkit-tap-highlight-color:transparent}
.bboard svg{width:20px;height:20px;flex:none;display:block}
.bboard .bb-grid{display:grid;gap:14px;min-width:0}
.bboard .bb-col{display:grid;gap:14px;align-content:start;min-width:0}
@container (min-width:700px){.bboard .bb-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}.bboard .bb-col{gap:16px}}
.bboard .bb-talk{margin:0 0 14px}
.bboard .bb-talk .bb-btn:disabled{opacity:.6}
.bboard .bb-clocks{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 12px}
.bboard .bb-clock{display:flex;flex-direction:column;gap:2px;padding:12px 16px;border-radius:var(--r3);background:var(--surface);box-shadow:var(--e1);min-width:0}
.bboard .bb-clock.bb-mine{background:var(--surface-2)}
.bboard .bb-clock-place{font:var(--caption);font-weight:600;color:var(--ink-2)}
.bboard .bb-clock-time{font:var(--display);color:var(--ink);font-variant-numeric:tabular-nums}
.bboard .bb-clock-sub{font:var(--callout);color:var(--ink-2);overflow-wrap:anywhere}
.bboard .bb-sec{background:var(--surface);border-radius:var(--r3);box-shadow:var(--e1);min-width:0;overflow:hidden}
.bboard .bb-head{width:100%;display:flex;align-items:center;gap:10px;min-height:56px;padding:6px 16px 6px 18px;text-align:left}
.bboard .bb-head:focus-visible,.bboard .bb-fold-btn:focus-visible,.bboard .bb-link:focus-visible{outline:2px solid var(--ink);outline-offset:-2px;border-radius:var(--r2)}
.bboard .bb-ico{color:var(--ink-2);display:grid;place-items:center}
.bboard .bb-head h2{font:var(--caption);font-weight:600;color:var(--ink-2);white-space:nowrap}
.bboard .bb-sum{flex:1;min-width:0;text-align:right;font:var(--callout);color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:0;transition:opacity var(--press) var(--ease)}
.bboard .bb-closed .bb-sum{opacity:1}
.bboard .bb-chev{color:var(--ink-3);transition:transform var(--press) var(--ease);width:18px;height:18px}
.bboard .bb-closed .bb-head .bb-chev{transform:rotate(-90deg)}
.bboard .bb-closed .bb-body{display:none}
.bboard .bb-body{padding:0 18px 18px;display:grid;gap:14px;min-width:0}
/* buttons: Beside's one button (52 tall, fully round, Headline), in its kinds */
.bboard .bb-btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:52px;padding:0 22px;border-radius:var(--round);font:var(--headline);background:var(--fill);color:var(--ink);user-select:none;-webkit-user-select:none;transition:transform var(--press) var(--ease),filter var(--press) var(--ease),background-color var(--press) var(--ease);text-align:center}
.bboard .bb-btn:active{transform:scale(.97)}
.bboard .bb-btn:focus-visible,.bboard .bb-x:focus-visible,.bboard .bb-tick:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.bboard .bb-primary{background:var(--them);color:var(--on-them)}
.bboard .bb-primary:hover{filter:brightness(1.05)}
.bboard .bb-quiet{background:var(--fill);color:var(--ink)}
.bboard .bb-danger{background:none;color:var(--end)}
.bboard .bb-wide{width:100%}
.bboard .bb-link{min-height:44px;padding:0 6px;color:var(--ink-2);font:var(--callout);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line)}
.bboard .bb-link:hover{color:var(--ink)}
/* the field: 52 tall, fully round, on a fill */
.bboard .bb-in{font:var(--body);color:var(--ink);background:var(--fill);border:0;border-radius:var(--round);min-height:52px;padding:0 18px;width:100%;min-width:0;-webkit-appearance:none;appearance:none}
.bboard .bb-in::placeholder{color:var(--ink-3)}
.bboard .bb-in:focus{outline:2px solid var(--ink);outline-offset:1px}
.bboard .bb-ta{padding:14px 18px;border-radius:var(--r3);resize:vertical;min-height:76px}
.bboard .bb-hint{font:var(--callout);color:var(--ink-2)}
.bboard .bb-center{text-align:center;display:flex;justify-content:center;flex-wrap:wrap}
.bboard .bb-empty{color:var(--ink-2);font:var(--callout);text-align:center;padding:4px 0}
.bboard .bb-acts{display:flex;flex-wrap:wrap;gap:8px}
.bboard .bb-acts .bb-btn{flex:1 1 auto}
.bboard .bb-form{display:grid;gap:10px}
.bboard .bb-when{display:grid;gap:10px}
/* a date and a time: designed rows with the real picker laid invisibly over each */
.bboard .bb-when-row{display:grid;border-radius:var(--r3);background:var(--fill);overflow:hidden}
.bboard .bb-wrow{position:relative;display:flex;align-items:center;gap:13px;min-height:56px;padding:8px 16px;font:var(--body);font-weight:500;cursor:pointer}
.bboard .bb-wrow + .bb-wrow::before{content:"";position:absolute;left:53px;right:0;top:0;height:1px;background:var(--line)}
.bboard .bb-wi{color:var(--ink-2)}
.bboard .bb-wi svg{width:22px;height:22px}
.bboard .bb-wl{flex:1;min-width:0}
.bboard .bb-wv{font:var(--callout);color:var(--ink-2);white-space:nowrap;font-variant-numeric:tabular-nums}
.bboard .bb-wc{color:var(--ink-3)}
.bboard .bb-wc svg{width:18px;height:18px}
.bboard .bb-pick{position:absolute;inset:0;z-index:1;width:100%;height:100%;margin:0;padding:0;border:0;opacity:0;cursor:pointer;font:var(--body);-webkit-appearance:none;appearance:none}
.bboard .bb-wrow:focus-within{box-shadow:inset 0 0 0 2px var(--ink)}
/* the segmented control */
.bboard .bb-seg{display:grid;grid-template-columns:1fr 1fr;padding:3px;border-radius:var(--r2);background:var(--fill)}
.bboard .bb-seg button{min-height:44px;border-radius:var(--r1);font:var(--callout);font-weight:600;color:var(--ink-2);transition:background-color var(--press) var(--ease)}
.bboard .bb-seg button[aria-pressed="true"]{background:var(--raised);color:var(--ink);box-shadow:var(--e1)}
/* countdown */
.bboard .bb-cd{display:grid;gap:6px;text-align:center;padding-top:2px}
.bboard .bb-cd-title{font:var(--title);font-family:var(--font-voice);font-weight:500;font-variation-settings:"opsz" 40,"SOFT" 50;overflow-wrap:anywhere;text-wrap:balance}
.bboard .bb-big{display:flex;justify-content:center;gap:clamp(18px,7cqi,40px);padding:4px 0 2px}
.bboard .bb-unit{display:flex;flex-direction:column;align-items:center;min-width:0}
.bboard .bb-unit b{font:var(--display);color:var(--ink);font-variant-numeric:tabular-nums lining-nums}
.bboard .bb-unit span{font:var(--caption);font-weight:600;color:var(--ink-3);margin-top:4px}
.bboard .bb-here{font:var(--display);color:var(--ink)}
.bboard .bb-cd-when{font:var(--callout);font-weight:600}
/* thinking of you */
.bboard .bb-th-card{background:var(--surface-2);border-radius:var(--r3);padding:14px 16px;display:grid;gap:8px}
.bboard .bb-th-line{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:0;font:var(--headline)}
.bboard .bb-th-line b{font-weight:700}
.bboard .bb-th-heart{color:var(--them);margin-right:8px;align-self:center}
.bboard .bb-th-heart svg{width:20px;height:20px}
.bboard .bb-ago{font:var(--callout);color:var(--ink-2);white-space:pre}
.bboard .bb-th-note{font:var(--body);font-family:var(--font-voice);font-style:italic;white-space:pre-wrap;overflow-wrap:anywhere}
.bboard .bb-th-photo{display:block;border-radius:var(--r2);overflow:hidden;cursor:zoom-in;max-width:100%;justify-self:start}
.bboard .bb-th-photo img{display:block;max-width:100%;max-height:260px;border-radius:var(--r2)}
.bboard .bb-pulse{animation:bb-pulse var(--arrive) var(--ease) 2}
@keyframes bb-pulse{0%,100%{box-shadow:0 0 0 0 transparent}40%{box-shadow:0 0 0 6px color-mix(in srgb,var(--them) 35%,transparent)}}
.bboard .bb-th-send{display:grid;gap:4px;justify-items:center}
.bboard .bb-warm{width:100%;gap:10px}
.bboard .bb-warm svg{width:22px;height:22px}
.bboard .bb-warm.bb-sent{background:var(--go);color:var(--on-go)}
.bboard .bb-th-extra{display:grid;gap:10px;width:100%;margin-top:4px}
.bboard .bb-prev{position:relative;justify-self:start}
.bboard .bb-prev img{display:block;max-width:180px;max-height:140px;border-radius:var(--r2)}
.bboard .bb-prev .bb-x{position:absolute;top:-12px;right:-12px;background:var(--ink);color:var(--bg)}
/* lists */
.bboard .bb-list{display:grid}
.bboard .bb-list-wrap{display:grid;gap:10px;min-width:0}
.bboard .bb-row{display:flex;align-items:center;gap:10px;min-height:56px;padding:4px 0;border-top:1px solid var(--line);min-width:0}
.bboard .bb-list > .bb-row:first-child{border-top:0}
.bboard .bb-row-main{flex:1;min-width:0}
.bboard .bb-row-main p{overflow-wrap:anywhere}
.bboard .bb-sub{font:var(--caption);color:var(--ink-2);margin-top:1px}
/* the close button: the x icon in a circle */
.bboard .bb-x{display:grid;place-items:center;width:44px;height:44px;border-radius:50%;background:var(--fill);color:var(--ink-2);flex:none;transition:transform var(--press) var(--ease)}
.bboard .bb-x:hover{color:var(--end)}
.bboard .bb-x:active{transform:scale(.92)}
.bboard .bb-x svg{width:18px;height:18px}
/* the to-do tick: a 26 px circle, filled green when done */
.bboard .bb-tick{display:grid;place-items:center;width:44px;height:44px;flex:none;margin-left:-9px;border-radius:50%;color:transparent;position:relative}
.bboard .bb-tick::before{content:"";position:absolute;inset:9px;border-radius:50%;box-shadow:inset 0 0 0 2px var(--ink-3);background:transparent;transition:background-color var(--press) var(--ease),box-shadow var(--press) var(--ease)}
.bboard .bb-tick svg{position:relative;width:16px;height:16px;stroke-width:2.5}
.bboard .bb-tick:hover::before{box-shadow:inset 0 0 0 2px var(--go)}
.bboard .bb-done .bb-tick{color:var(--on-go)}
.bboard .bb-done .bb-tick::before{background:var(--go);box-shadow:none}
.bboard .bb-done .bb-todo-text{text-decoration:line-through;text-decoration-color:var(--ink-3);color:var(--ink-2)}
.bboard .bb-add{display:flex;gap:8px}
.bboard .bb-add .bb-in{flex:1}
.bboard .bb-add-btn{flex:none;padding:0 20px}
.bboard .bb-add-btn svg{width:20px;height:20px}
@container (max-width:340px){.bboard .bb-add-word{display:none}.bboard .bb-add-btn{width:52px;padding:0}}
.bboard .bb-fold{display:grid}
.bboard .bb-fold-btn{display:inline-flex;align-items:center;gap:6px;justify-self:start;min-height:44px;padding:0 4px;font:var(--callout);font-weight:600;color:var(--ink-2)}
.bboard .bb-fold-btn:hover{color:var(--ink)}
.bboard .bb-fold-btn .bb-chev{width:16px;height:16px;transform:rotate(-90deg)}
.bboard .bb-fold.bb-open > .bb-fold-btn .bb-chev{transform:none}
.bboard .bb-th-row .bb-dot{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:color-mix(in srgb,var(--them) 18%,transparent);color:var(--them);flex:none}
.bboard .bb-th-row .bb-dot svg{width:18px;height:18px}
.bboard .bb-thumb{width:40px;height:40px;border-radius:var(--r2);overflow:hidden;flex:none;cursor:zoom-in}
.bboard .bb-thumb img{width:100%;height:100%;object-fit:cover;display:block}
/* calendar */
.bboard .bb-day{display:grid;gap:2px}
.bboard .bb-day-h{display:flex;align-items:baseline;gap:8px;font:var(--callout);padding-top:2px}
.bboard .bb-day-h b{font-weight:700}
.bboard .bb-day-h span{color:var(--ink-3)}
.bboard .bb-ev{padding-left:12px;border-top:0;position:relative}
.bboard .bb-ev::before{content:"";position:absolute;left:0;top:12px;bottom:12px;width:3px;border-radius:var(--round);background:var(--them)}
.bboard .bb-past .bb-ev::before{background:var(--line)}
.bboard .bb-past .bb-ev-title{color:var(--ink-2)}
.bboard .bb-ev-title{font-weight:600}
.bboard .bb-times{font-variant-numeric:tabular-nums}
/* notes are pills: short, near the bottom, and they leave by themselves */
.bboard .bb-note{position:sticky;top:8px;z-index:5;display:flex;align-items:center;gap:6px;margin:0 0 12px;padding:4px 0 4px 18px;min-height:44px;border-radius:var(--r3);background:var(--ink);color:var(--bg);font:var(--callout);font-weight:600;box-shadow:var(--e2);animation:bb-fade var(--move) var(--ease)}
.bboard .bb-note > span{flex:1;min-width:0;overflow-wrap:anywhere}
.bboard .bb-note .bb-note-act{min-height:44px;padding:0 14px;border-radius:var(--round);font:var(--callout);font-weight:700;color:var(--bg);background:color-mix(in srgb,var(--bg) 16%,transparent)}
.bboard .bb-note .bb-note-x{display:grid;place-items:center;width:44px;height:44px;border-radius:50%;flex:none}
.bboard .bb-note .bb-note-x svg{width:18px;height:18px}
.bboard.dark .bb-note,.sheet.dark .bb-note{background:var(--glass);color:var(--on-glass);box-shadow:var(--glass-edge),var(--e2);-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur)}
@keyframes bb-fade{from{opacity:0}}
.bboard .bb-status{min-height:1.4em;margin-top:10px;text-align:center;font:var(--caption);color:var(--ink-3)}
.bboard.bb-viewer{position:fixed;inset:0;z-index:80;display:grid;place-items:center;padding:16px;background:color-mix(in srgb,var(--bg) 94%,transparent);cursor:zoom-out;animation:bb-fade var(--move) var(--ease)}
.bboard.bb-viewer img{max-width:100%;max-height:calc(100dvh - 32px);border-radius:var(--r1)}
/* ---------- tabs: the parts the app spreads over Home, Plans and Hearts ---------- */
.bb-tabs{font-family:var(--font-ui)}
.bb-tabs .bb-sec.bb-card{background:var(--surface);box-shadow:var(--e1);border-radius:var(--r3)}
.bb-tabs .bb-head-static{min-height:0;padding:16px 18px 8px;display:flex;align-items:baseline;gap:10px}
.bb-tabs .bb-head-static h2{font:var(--headline);color:var(--ink)}
.bb-tabs .bb-head-static .bb-sum{opacity:1;font:var(--caption);color:var(--ink-3)}
.bb-tabs .bb-body{padding:0 16px 16px;gap:12px}
.bb-tabs .bb-grid{gap:14px}
@container (min-width:700px){.bb-tabs .bb-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px}}
/* paint:start (the two skies: hidden today; each sky keeps its own paint) */
/* the weather pictures: .bboard.bb-tabs beats the board's small-icon size (.bboard svg) */
/* paint:end */
.bboard.bb-tabs .bb-meet-heart svg{width:14px;height:14px}
/* Home: the latest heart, the countdown, the next plan */
/* a figure sits on a soft tint of that person's colour */
.bb-tabs .bb-heart-btn{width:52px;height:52px;border-radius:50%;flex:none;display:grid;place-items:center;background:var(--them);color:var(--on-them);transition:transform var(--press) var(--ease)}
.bb-tabs .bb-heart-btn:active{transform:scale(.92)}
.bb-tabs .bb-heart-btn svg{width:22px;height:22px}
.bb-tabs[id=bHomeCount] .bb-sec{height:100%}
.bb-tabs .bb-sec.bb-card[data-sec=countdown]{background:none;box-shadow:none;border-radius:0;overflow:visible}
.bb-tabs [data-sec=countdown] .bb-head{display:none}
.bb-tabs [data-sec=countdown] .bb-body{padding:0}
/* the countdown, opened: the number, the words, and the two of them a little closer each day */
.bb-tabs .bb-cd{display:flex;flex-direction:column;align-items:center;gap:0;padding:0;text-align:center}
.bb-tabs .bb-cd-num{display:flex;flex-direction:column;align-items:center}
.bb-tabs .bb-cd-num b{font:700 92px/88px var(--font-ui);letter-spacing:-.055em;margin-left:-.04em;font-variant-numeric:lining-nums tabular-nums}
.bb-tabs .bb-cd-num span{font:var(--headline);color:var(--ink-2);margin-top:4px}
.bb-tabs .bb-cd-title{font:italic 400 25px/32px var(--font-voice);color:var(--ink);text-wrap:balance;overflow-wrap:anywhere}
.bb-tabs .bb-here{font:700 40px/48px var(--font-ui);letter-spacing:-.03em}
.bb-tabs .bb-cd .bb-meet{margin:20px 0 14px;--hd:44px}
.bb-tabs .bb-cd-when{font:var(--callout);color:var(--ink-2)}
.bb-tabs .bb-cd > .bb-btn{margin-top:18px}
.bb-tabs .bb-cd .bb-empty{padding:0;font:var(--callout)}
.bb-meet{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;--hd:30px}
.bb-meet-h{width:var(--hd);height:var(--hd);border-radius:50%;overflow:hidden;flex:none}
.bb-meet-h svg{width:100%;height:100%}
.bb-meet-path{flex:0 1 auto;height:4px;min-width:12px;background:radial-gradient(circle closest-side,currentColor 92%,transparent) 0 50%/11px 4px round;opacity:.32;transition:width var(--arrive) var(--ease)}
.bb-meet-here{gap:0;position:relative;padding-top:12px}
.bb-meet-here .bb-meet-mo{margin-right:-6px}
.bb-meet-heart{position:absolute;left:50%;top:-4px;width:18px;height:18px;margin-left:-9px}
.bb-meet-heart svg{width:100%;height:100%}
.bb-tabs .bb-label{font:var(--caption);color:var(--ink-2)}
/* Plans: the month (the week and the rest are under "Plans (tabs)" below) */
/* the month calendar: each day drawn as in the week (a round today, a dot for each of you with a plan) */
.bb-tabs .bb-cal-head{display:flex;align-items:center;gap:2px;min-height:44px;padding:0 0 0 6px}
.bb-tabs .bb-cal-title{flex:1;min-width:0;font:var(--headline)}
.bb-tabs .bb-cal-go{width:44px;height:44px;min-width:44px;border-radius:50%;display:grid;place-items:center;color:var(--ink-2)}
.bb-tabs .bb-cal-go svg{width:20px;height:20px}
.bb-tabs .bb-cal-go:disabled{opacity:.3}
.bb-tabs .bb-cal-today{min-height:44px;padding:0 10px;font:var(--callout);font-weight:600;color:var(--ink)}
.bb-tabs .bb-cal-names,.bb-tabs .bb-cal-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}
.bb-tabs .bb-cal-names{padding:2px 0;font:var(--caption);color:var(--ink-3);text-align:center}
.bboard.bb-tabs .bb-cal-day{min-width:0;height:48px;display:flex;flex-direction:column;align-items:center;gap:2px;transition:transform var(--press) var(--ease)}
.bb-tabs .bb-cal-day:active{transform:scale(.95)}
.bb-tabs .bb-dn{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;font:var(--headline);font-variant-numeric:tabular-nums}
.bb-tabs .bb-cal-day.bb-past .bb-dn{color:var(--ink-3)}
.bb-tabs .bb-cal-day.bb-today .bb-dn{background:var(--ink);color:var(--bg)}
@media (hover:hover){.bb-tabs .bb-cal-go:not(:disabled):hover,.bb-tabs .bb-cal-day:not(.bb-today):hover .bb-dn,.bb-tabs .bb-wday:not(.bb-today):hover b{background:var(--fill)}}
.bb-tabs .bb-day.bb-flash{animation:bb-flash var(--arrive) var(--ease)}
@keyframes bb-flash{0%,100%{background:transparent}30%{background:var(--fill)}}
.bb-tabs .bb-day{border-radius:var(--r2)}
.bb-tabs .bb-ev-title{font:var(--headline)}
.bb-tabs .bb-ev{padding-left:0;align-items:flex-start;padding-top:8px;padding-bottom:8px}
.bb-tabs .bb-ev::before{display:none}
.bb-tabs .bb-past .bb-ev-title{font:var(--headline)}
.bb-tabs .bb-empty-sofa{display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 0 4px}
.bb-tabs .bb-empty-h{font:var(--headline);color:var(--ink)}
/* Hearts */
.bb-tabs .bb-dot-fig{overflow:hidden}
.bb-tabs .bb-dot-fig svg{width:100%;height:100%}
.bb-tabs .bb-th-row .bb-dot.bb-dot-fig{width:40px;height:40px;border-radius:50%}
.bb-tabs .bb-th-card{border-radius:var(--r3)}
.bb-tabs .bb-th-line{font:var(--headline);row-gap:2px}
.bb-tabs .bb-th-line .bb-ago{flex-basis:100%;padding-left:28px}
.bb-tabs [data-sec=think] .bb-head-static .bb-sum{display:none}
/* ---------- Plans (tabs): the countdown leads, one week, the plans, the to-dos, Say it above the tab bar ---------- */
.bb-tabs .bb-card{background:var(--surface);border-radius:var(--r3);box-shadow:var(--e1)}
.bboard .bb-ink{background:var(--ink);color:var(--bg)}
.bb-tabs .bb-ptop{margin:0 0 14px}
.bb-tabs .bb-ptop:empty{display:none}
.bb-tabs.bb-plans-empty .bb-grid{display:none}
.bboard.bb-tabs .bb-hero{width:100%;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:14px 16px;padding:16px 20px 18px;border-radius:var(--r3);text-align:left;color:var(--ink);background:var(--skyglow),var(--sky);box-shadow:var(--e1);transition:transform var(--press) var(--ease)}
.bboard.bb-tabs .bb-hero:active{transform:scale(.985)}
.bb-tabs .bb-hero-n{font:700 68px/64px var(--font-ui);letter-spacing:-.05em;font-variant-numeric:lining-nums tabular-nums}
.bboard.bb-tabs .bb-hero-heart svg{width:44px;height:44px}
.bb-tabs .bb-hero-w{display:flex;flex-direction:column;min-width:0}
.bb-tabs .bb-hero-t{font:var(--headline)}
.bb-tabs .bb-voice{font:italic 400 21px/27px var(--font-voice);overflow-wrap:anywhere}
.bb-tabs .bb-hero-d{font:var(--callout);opacity:.8}
.bb-tabs .bb-hero .bb-meet{grid-column:1 / -1}
.bboard.bb-tabs .bb-rowbtn{width:100%;display:flex;align-items:center;gap:13px;min-height:56px;padding:8px 16px;text-align:left;font:var(--body);font-weight:500;color:var(--ink)}
.bb-tabs .bb-ri{flex:none;color:var(--ink-2);display:grid;place-items:center}
.bboard.bb-tabs .bb-ri svg{width:22px;height:22px}
.bb-tabs .bb-rl{flex:1;min-width:0}
.bb-tabs .bb-rv{font:var(--callout);color:var(--ink-2);font-variant-numeric:tabular-nums}
.bb-tabs .bb-rc{color:var(--ink-3)}
.bboard.bb-tabs .bb-rc svg{width:18px;height:18px}
.bb-tabs .bb-hero:focus-visible,.bb-tabs .bb-rowbtn:focus-visible,.bb-tabs .bb-wday:focus-visible,.bb-tabs .bb-month-go:focus-visible,.bb-tabs .bb-send:focus-visible,.bb-tabs .bb-del:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
/* the calendar and the to-dos lose their card heads here: the page (or the sheet) names them */
.bb-tabs .bb-sec[data-sec=cal],.bb-tabs .bb-sec[data-sec=think]{background:none;box-shadow:none;border-radius:0;overflow:visible}
.bb-tabs [data-sec=cal] > .bb-head,.bb-tabs [data-sec=think] > .bb-head{display:none}
.bb-tabs [data-sec=todo] > .bb-head{justify-content:space-between;padding:14px 18px 6px}
.bb-tabs [data-sec=cal] > .bb-body,.bb-tabs [data-sec=think] > .bb-body{padding:0;gap:14px}
.bb-tabs [data-sec=todo] > .bb-body{padding:0;gap:0}
/* one week, and the month a tap away */
.bb-tabs .bb-cal.bb-card{margin:0;padding:12px 12px 8px}
.bb-tabs .bb-week-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 6px 4px}
.bb-tabs .bb-week-head h2{font:var(--headline)}
.bboard.bb-tabs .bb-month-go{display:inline-flex;align-items:center;gap:2px;min-height:44px;padding:0 6px;border-radius:var(--r2);font:var(--caption);color:var(--ink-2)}
.bboard.bb-tabs .bb-month-go svg{width:18px;height:18px}
.bb-tabs .bb-up svg{transform:rotate(180deg)}
.bb-tabs .bb-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}
.bboard.bb-tabs .bb-wday{display:flex;flex-direction:column;align-items:center;gap:3px;min-width:0;padding:2px 0 4px;border-radius:var(--r2)}
.bb-tabs .bb-wday .bb-wl{font:var(--caption);color:var(--ink-3)}
.bb-tabs .bb-wday b{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;font:var(--headline);font-variant-numeric:tabular-nums}
.bb-tabs .bb-wday.bb-today b{background:var(--ink);color:var(--bg)}
.bb-tabs .bb-wday.bb-past b{color:var(--ink-3)}
.bb-tabs .bb-pdots{display:flex;justify-content:center;gap:3px;height:6px;text-decoration:none}
.bb-tabs .bb-pdots i{display:block;width:6px;height:6px;border-radius:50%}
.bb-tabs .bb-p-mo{background:var(--mo)}
.bb-tabs .bb-p-semal{background:var(--semal)}
/* the plans: title, both times in one line, the day on the right */
.bb-tabs .bb-plist{gap:0;padding:0;overflow:hidden}
.bb-tabs .bb-plist.bb-none{padding:4px 0}
.bb-tabs .bb-plist > .bb-fold,.bb-tabs [data-sec=todo] .bb-fold{border-top:1px solid var(--line);padding:0 8px 0 16px}
.bb-tabs .bb-plist > .bb-fold > .bb-list,.bb-tabs [data-sec=todo] .bb-fold > .bb-list{margin:0 -8px 0 -16px}
.bboard.bb-tabs .bb-plist .bb-fold-btn,.bboard.bb-tabs [data-sec=todo] .bb-fold-btn{width:calc(100% + 24px);margin:0 -8px 0 -16px;justify-content:space-between;min-height:52px;padding:0 12px 0 16px;font:var(--callout);color:var(--ink-2)}
.bb-tabs .bb-fold-btn .bb-chev{transform:none}
/* the rest of a long list: the same hairline as between its rows, so an open list reads as one */
.bb-tabs .bb-list-wrap{gap:0}
.bb-tabs .bb-plist > .bb-fold-end,.bb-tabs [data-sec=todo] .bb-fold-end{position:relative;border-top:0}
.bb-tabs .bb-fold-end::before,.bb-tabs .bb-fold-end.bb-open > .bb-fold-btn::before{content:"";position:absolute;z-index:2;left:16px;right:0;top:0;height:1px;background:var(--line)}
.bb-tabs .bb-fold-end > .bb-fold-btn{position:relative}
/* in the dark a card's edge is a fine line, and it runs over the rows too */
.dark .bb-tabs :is(.bb-plist,[data-sec=todo]).bb-card{position:relative;box-shadow:none}
.dark .bb-tabs :is(.bb-plist,[data-sec=todo]).bb-card::after{content:"";position:absolute;inset:0;z-index:3;border-radius:inherit;box-shadow:var(--e1);pointer-events:none}
.bb-tabs .bb-fold.bb-open > .bb-fold-btn .bb-chev{transform:rotate(180deg)}
.bb-tabs .bb-pbar{width:4px;align-self:stretch;border-radius:var(--round);flex:none}
.bb-tabs .bb-dayw{font:var(--caption);color:var(--ink-2);white-space:nowrap;padding-top:3px}
.bb-tabs .bb-prow .bb-face{align-items:flex-start;padding:12px 16px}
.bb-tabs .bb-old .bb-ev-title{color:var(--ink-2)}
.bb-tabs .bb-old .bb-pbar{opacity:.4}
/* a row you swipe: Delete waits underneath */
.bb-tabs .bb-swipe{position:relative;overflow:hidden;border-radius:0}
.bboard.bb-tabs .bb-del{position:absolute;top:0;right:0;bottom:0;width:96px;display:grid;place-items:center;background:var(--end-fill);color:var(--on-end);font:var(--headline)}
.bb-tabs .bb-face{position:relative;z-index:1;display:flex;align-items:center;gap:12px;min-height:56px;padding:6px 16px;background:var(--surface);touch-action:pan-y;-webkit-user-select:none;user-select:none;transition:transform var(--move) var(--ease)}
.bb-tabs .bb-swipe:not(.bb-open):not(.bb-drag) .bb-del{opacity:0}
.bb-tabs .bb-cal-title,.bb-tabs .bb-ev-title,.bb-tabs .bb-todo-text,.bb-tabs .bb-latest-note,.bb-tabs .bb-latest-plain,.bb-tabs .bb-notes .bb-th-note{color:var(--ink)}
.bb-tabs .bb-list > .bb-swipe + .bb-swipe::before{content:"";position:absolute;z-index:2;left:16px;right:0;top:0;height:1px;background:var(--line)}
.bb-tabs .bb-swipe.bb-gone{opacity:0;transition:opacity var(--move) var(--ease)}
.bb-tabs .bb-swipe.bb-flash .bb-face{animation:bb-flash var(--arrive) var(--ease)}
/* the to-dos: the round tick, "From Semal", the add line, the done ones folded */
.bb-tabs .bb-todo .bb-face{gap:8px;padding:6px 16px 6px 12px}
.bb-tabs .bb-todo .bb-tick{margin-left:-4px}
.bb-tabs .bb-todo-text{font:var(--body)}
.bb-tabs .bb-list-wrap:empty{display:none}
.bboard.bb-tabs .bb-add-row{display:flex;align-items:center;gap:10px;min-height:56px;padding:4px 6px 4px 16px;border-top:1px solid var(--line)}
.bb-tabs .bb-list-wrap:empty + .bb-add-row,.bb-tabs .bb-list-wrap:has(> .bb-empty-pat) + .bb-add-row{border-top:0}
.bboard.bb-tabs .bb-add-row .bb-in{flex:1;background:transparent;padding:0;min-height:44px;border-radius:0}
.bboard.bb-tabs .bb-add-row .bb-in:focus{outline:none}
.bboard.bb-tabs .bb-add-row:focus-within{box-shadow:inset 0 0 0 2px var(--ink);border-radius:var(--r2)}
.bboard.bb-tabs .bb-add-row .bb-add-btn{min-height:44px;height:44px;padding:0 18px}
.bboard.bb-tabs .bb-add-row .bb-add-btn > :first-child,.bboard.bb-tabs .bb-add-row:has(.bb-in:placeholder-shown) .bb-add-btn{display:none}
.bb-tabs .bb-add-row .bb-ri{color:var(--ink-3)}
/* Say it: one line that stays above the tab bar */
.bboard.bb-tabs .bb-talk{position:sticky;bottom:8px;z-index:4;display:flex;align-items:center;gap:8px;min-height:52px;padding:4px 4px 4px 16px;margin:14px 0 0;border-radius:var(--round);background:var(--surface);box-shadow:var(--e2)}
.tabpanel .bboard.bb-tabs .bb-talk{bottom:var(--page-b,24px)}
.bboard.bb-tabs .bb-talk .bb-in{flex:1;background:transparent;padding:0;min-height:44px;border-radius:0}
.bboard.bb-tabs .bb-talk .bb-in:focus{outline:none}
.bboard.bb-tabs .bb-talk:focus-within{box-shadow:0 0 0 2px var(--ink),var(--e2)}
.bboard.bb-tabs .bb-talk .bb-add-btn{width:44px;height:44px;min-height:44px;padding:0;border-radius:50%}
.bb-tabs .bb-talk .bb-add-word{display:none}
.bb-tabs .bb-talk .bb-ri{color:var(--ink-2)}
/* On the tab, Say it floats over the list: a soft fade of the page colour behind it, down to the bottom of the
   screen, so no row shows around it; and room above it, so the last row scrolls clear. The pill is drawn by
   ::after, because a sticky bar paints its own layers above its background. */
/* However little there is, it stands at the bottom of the page. */
#tabPlans{flex:1 0 auto}
#tabPlans > #boardMount{flex:1 0 auto;display:flex;flex-direction:column}
#tabPlans > #boardMount > .bb-grid{padding-bottom:24px}
.tabpanel .bboard.bb-tabs .bb-talk{margin-top:auto;background:none;box-shadow:none}
.tabpanel .bboard.bb-tabs .bb-talk::before,.tabpanel .bboard.bb-tabs .bb-talk::after{content:"";position:absolute;z-index:-1;pointer-events:none}
.tabpanel .bboard.bb-tabs .bb-talk::before{left:calc(-1 * max(16px,env(safe-area-inset-left)));right:calc(-1 * max(16px,env(safe-area-inset-right)));top:-24px;bottom:calc(-1 * var(--page-b,24px));background:linear-gradient(color-mix(in srgb,var(--bg) 0%,transparent),var(--bg) 24px)}
.tabpanel .bboard.bb-tabs .bb-talk::after{inset:0;border-radius:var(--round);background:var(--surface);box-shadow:var(--e2)}
.tabpanel .bboard.bb-tabs .bb-talk:focus-within{box-shadow:none}
.tabpanel .bboard.bb-tabs .bb-talk:focus-within::after{box-shadow:0 0 0 2px var(--ink),var(--e2)}
/* empty moments: the two of you, one sentence, one button */
.bb-tabs .bb-empty-pat{display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;padding:20px 16px}
.bboard.bb-tabs .bb-pair{display:block;width:132px;height:auto;margin-bottom:2px}
.bb-tabs .bb-empty-pat .bb-empty-h{font:var(--title);color:var(--ink)}
.bb-tabs .bb-empty-line{font:var(--body);color:var(--ink-2);max-width:32ch;text-wrap:balance}
.bb-tabs .bb-empty-btn{margin-top:10px}
.bb-tabs .bb-big-empty{min-height:max(320px,calc(100dvh - 360px));justify-content:center}
/* Hearts: their latest note, one big button, the week as dots, the row to every note */
.bb-tabs .bb-latest{display:grid;gap:10px;padding:16px 18px}
.bb-tabs .bb-latest-who{display:flex;align-items:center;gap:10px;font:var(--caption);color:var(--ink-2)}
.bb-tabs .bb-head-fig{width:36px;height:36px;border-radius:50%;overflow:hidden;flex:none;background:color-mix(in srgb,var(--mo) 20%,var(--surface))}
.bb-tabs .bb-head-fig.bb-fig-semal{background:color-mix(in srgb,var(--semal) 26%,var(--surface))}
.bboard.bb-tabs .bb-head-fig svg{width:100%;height:100%}
.bb-tabs .bb-latest-note{font:var(--title);font-family:var(--font-voice);font-style:italic;font-weight:400;letter-spacing:0;white-space:pre-wrap;overflow-wrap:anywhere}
.bb-tabs .bb-latest-plain{font:var(--headline)}
.bb-tabs .bb-th-send{gap:0;padding:4px 0 0}
.bboard.bb-tabs .bb-send{display:flex;flex-direction:column;align-items:center;gap:12px;padding:6px 12px 2px;border-radius:var(--r3)}
.bb-tabs .bb-send-c{width:96px;height:96px;border-radius:50%;display:grid;place-items:center;background:var(--them);color:var(--on-them);box-shadow:var(--e2);transition:transform var(--press) var(--ease),background-color var(--move) var(--ease)}
.bboard.bb-tabs .bb-send-c svg{width:44px;height:44px}
.bb-tabs .bb-send:active .bb-send-c{transform:scale(.94)}
.bb-tabs .bb-send.bb-sent .bb-send-c{background:var(--go);color:var(--on-go)}
.bboard.bb-tabs .bb-send:disabled{opacity:1}
.bb-tabs .bb-send-w{font:var(--headline)}
.bboard.bb-tabs .bb-th-send .bb-link{text-decoration:none;color:var(--ink-2)}
.bb-tabs .bb-th-extra{max-width:520px}
.bb-tabs .bb-hweek{padding:16px 14px 12px}
.bb-tabs .bb-hweek-head{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:0 4px 10px}
.bb-tabs .bb-hweek-head h2{font:var(--headline)}
.bb-tabs .bb-key{display:flex;gap:10px;font:var(--caption);color:var(--ink-2);min-width:0}
.bb-tabs .bb-key > span{display:flex;align-items:center;gap:5px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bb-tabs .bb-key i,.bb-tabs .bb-hdots i{display:block;flex:none;width:9px;height:9px;border-radius:50%}
.bb-tabs .bb-hweek .bb-me{background:var(--me)}
.bb-tabs .bb-hweek .bb-them{background:var(--them)}
.bb-tabs .bb-hweek-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));align-items:end}
.bb-tabs .bb-hday{display:flex;flex-direction:column;align-items:center;gap:6px}
.bb-tabs .bb-hdots{display:flex;flex-direction:column-reverse;justify-content:flex-start;gap:3px;min-height:92px}
.bb-tabs .bb-hday span{font:var(--caption);color:var(--ink-3)}
.bb-tabs .bb-hday.bb-today span{color:var(--ink);font-weight:700}
.bb-tabs .bb-notes{display:grid;gap:6px}
.bb-tabs .bb-notes .bb-th-note{font:var(--callout);font-family:var(--font-voice);font-style:italic;font-weight:400;margin-top:2px}
/* ---------- Plans and Hearts on a wide panel ----------
   Laid out by the panel's own width (a sidebar may take some of the window), never the window's: one column when
   narrow, two from 760 px of panel, the content capped at 1080 px and centred. */
#tabPlans,#tabHearts{container:bpanel / inline-size;max-width:1080px}
.tabpanel .bb-tabs .bb-grid{grid-template-columns:minmax(0,1fr)}
.bb-tabs .bb-hcol{display:grid;gap:14px;align-content:start;min-width:0}
.bb-tabs .bb-hcol:has(> .bb-hweek[hidden]){display:none}
@container bpanel (min-width:760px){
  /* Plans: the countdown, the week and the plans on the left, the to-dos on the right. Say it spans the whole
     grid from the bottom, so it can still float while you scroll; the last row keeps its place free. */
  #tabPlans > #boardMount.bb-tabs:not(.bb-plans-empty){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:auto 1fr auto 76px;column-gap:18px;align-items:start}
  #boardMount.bb-tabs:not(.bb-plans-empty) > *{grid-column:1 / -1}
  #boardMount.bb-tabs:not(.bb-plans-empty) > .bb-ptop{grid-column:1;grid-row:1}
  #boardMount.bb-tabs:not(.bb-plans-empty) > .bb-grid{display:contents}
  #boardMount.bb-tabs:not(.bb-plans-empty) > .bb-grid > .bb-col:first-child{grid-column:1;grid-row:2}
  #boardMount.bb-tabs:not(.bb-plans-empty) > .bb-grid > .bb-col:last-child{grid-column:2;grid-row:1 / span 2}
  #boardMount.bb-tabs:not(.bb-plans-empty) > .bb-status{grid-row:3}
  #boardMount.bb-tabs:not(.bb-plans-empty) > .bb-talk{grid-row:1 / -1;align-self:end;margin:0}
  /* Hearts: the newest note and the button on the left, the week and the notes on the right */
  #bHearts [data-sec=think] > .bb-body{grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:18px;align-items:start}
  #bHearts [data-sec=think] > .bb-body > .bb-empty-pat{grid-column:1 / -1}
  #bHearts [data-sec=think] > .bb-body:has(.bb-hweek[hidden]){grid-template-columns:minmax(0,1fr)}
}
.bb-psheet .bb-both{text-align:center}
/* notes sit above the tab bar */
@media (prefers-reduced-motion:reduce){.bboard *,.bboard *::before,.bboard *::after{animation:none !important;transition:none !important}}
html.is-hidden .bboard *,html.is-hidden .bboard *::before,html.is-hidden .bboard *::after{animation-play-state:paused !important;transition:none !important}
`;

  function mount(el, opts) {
    if (!el) throw new Error('BesideBoard.mount needs an element');
    const o = opts || {};
    const room = String(o.room || '');
    const name = String(o.name || '').trim().slice(0, 40) || 'Someone';
    if (S && S.el === el && S.room === room) { S.name = name; if (o.them != null) S.them = String(o.them).trim().slice(0, 40); if (o.role) S.role = o.role; render(); return; }
    if (S) { clearTimeout(S.timer); S.el.classList.remove('bboard'); }
    if (!document.getElementById('bboard-css')) document.body.append(h('style', { id: 'bboard-css', text: CSS })); // after us.css and games.css, which are in the body too
    S = { el, room, name, server: empty(), pending: store.get(outAt(room)) || [], words: new Map(), bad: 0, folds: {}, fails: 0, loaded: false, offline: false, timer: 0,
      split: !!o.targets, t: o.targets || {}, opts: o, them: String(o.them || '').trim().slice(0, 40), role: o.role === 'host' || o.role === 'guest' ? o.role : '' };
    if (!ROOM_RE.test(room)) {
      el.classList.add('bboard');
      el.replaceChildren(h('p', { class: 'bb-empty', text: 'This opens once you’re on a Beside link.' }));
      S = null;
      return;
    }
    build();
    render();
    poll();
    schedule();
    pump();
  }

  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', onVisible);
  window.addEventListener('online', onVisible);
  setInterval(() => { if (S && document.visibilityState === 'visible') render(); }, 30000); // "2 h ago", the countdown
  // Nobody looking: every animation waits (html.is-hidden), and the words catch up the moment they look again.
  function seen() {
    const hid = document.visibilityState === 'hidden';
    document.documentElement.classList.toggle('is-hidden', hid);
    if (hid && document.getAnimations) document.getAnimations().forEach((a) => { if (window.CSSTransition && a instanceof CSSTransition) { try { a.finish(); } catch (e) {} } });
    if (!hid && S) render();
  }
  document.addEventListener('visibilitychange', seen);
  seen();

  // In a call with their camera off: their character in the circle in place of their letter. Only for Mo and
  // Semal (by name, or the other person's name on this board); anyone else keeps their letter.
  document.addEventListener('beside:face', (e) => {
    const el = document.getElementById('avatarFig');
    const F = FIG();
    if (!el) return;
    const n = String((e.detail && e.detail.name) || '').trim().toLowerCase();
    let who = F && n ? Object.keys(F.NAME).find((k) => F.NAME[k].toLowerCase() === n) : '';
    if (!who && F && n && S && theirName(S.lastView).trim().toLowerCase() === n) who = whoThem();
    if ((el.dataset.who || '') === (who || '')) return;
    el.dataset.who = who || '';
    el.innerHTML = who ? '<span class="who-fig-in">' + F.figure(who, { pose: 'head', label: '' }) + '</span>' : '';
  });

  // The house on Home (app.js draws it): both rooms' time, weather and light, the countdown, the next plan, the
  // list and the day's hearts. The light is off late at night there (11 pm to 6 am).
  const leftWords = (left) => { const d = Math.floor(left / DAY), hr = Math.floor((left % DAY) / 36e5), mn = Math.max(1, Math.floor((left % 36e5) / 6e4)), n = d || hr || mn; return n + ' ' + (d ? 'day' : hr ? 'hour' : 'minute') + (n === 1 ? '' : 's'); }; // counted the way its own window counts
  function house() {
    const b = S ? S.lastView || view() : empty(); // no board yet: the clocks still come from local time
    const F = FIG();
    const now = Date.now();
    const rooms = PLACES.map((p) => {
      const who = p.z === LA ? 'semal' : 'mo';
      const t = parts(now, p.z);
      const w = WX.now[p.z];
      const night = w && typeof w.is_day === 'number' ? w.is_day === 0 : t.h < 6 || t.h >= 19;
      return { who, zone: p.z, mine: who === whoMe(), name: S ? nameFor(who, b) : F ? F.NAME[who] : '', place: p.label, time: timeIn(now, p.z), h: t.h, mi: t.mi,
        words: wxWords(p, w), kind: w ? winKind(w.weather_code) : 'none', night, late: t.h >= 23 || t.h < 6,
        // Home's line under the house: "04:24" and "21° clear", both in this viewer's own degrees
        clock: pad(t.h) + ':' + pad(t.mi), wx: wxShort(w) };
    });
    const c = b.countdown;
    const up = b.events.filter((e) => (e.allDay ? evKey(e) >= keyOf(now, HERE) : e.at >= now - 36e5)).sort((x, y) => x.at - y.at)[0];
    return {
      loaded: !!(S && S.loaded), rooms,
      // today: on the day itself; past: the day has gone, so the chain shows its name, not "Today" for good
      countdown: c ? { title: c.title, days: Math.max(1, Math.ceil((c.at - now) / DAY)), today: keyOf(c.at, HERE) === keyOf(now, HERE), past: c.at < now && keyOf(c.at, HERE) !== keyOf(now, HERE), left: c.at > now ? leftWords(c.at - now) : '' } : null,
      next: up ? { title: up.title, day: fmt(up.allDay ? 'UTC' : HERE, { weekday: 'short' }).format(up.at) + ' ' + fmt(up.allDay ? 'UTC' : HERE, { day: 'numeric' }).format(up.at) } : null,
      todos: b.todos.filter((t) => !t.done).map((t) => t.text),
      month: monthOf(now, b.events),
      // the hearts sent in the last 24 hours, oldest first, each landing on the wall of the one it was sent to
      // (Mo, 5 Nov 2026: "when i send a heart it should land on her wall and vice versa")
      hearts: b.thinks.filter((t) => t.at && now - t.at < DAY).sort((x, y) => x.at - y.at).map((t) => ({ id: String(t.id), at: t.at, who: whoSent(t) === 'mo' ? 'semal' : 'mo' })),
    };
  }
  // This month for the wall calendar: its name, the Monday-first offset of day 1, the day count, today and plan days.
  function monthOf(now, events) {
    const p = parts(now, HERE);
    const pre = p.y + '-' + pad(p.mo) + '-';
    const first = (new Date(Date.UTC(p.y, p.mo - 1, 1)).getUTCDay() + 6) % 7;
    const count = new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate();
    const plans = [...new Set(events.map(evKey).filter((k) => k.startsWith(pre)).map((k) => +k.slice(8)))];
    return { name: fmt(HERE, { month: 'long' }).format(now), first, count, today: p.d, plans };
  }
  // Home's calendar sheet: this month's days with whose plans fall on each, and the next plan in both clocks
  // ("Thu 12, 17:12 for you, 09:12 for Semal").
  function monthSheet() {
    const b = S ? S.lastView || view() : empty();
    const now = Date.now();
    const m = monthOf(now, b.events);
    const p = parts(now, HERE);
    const pre = p.y + '-' + pad(p.mo) + '-';
    const days = {};
    b.events.forEach((e) => {
      const k = evKey(e);
      if (!k.startsWith(pre)) return;
      const d = +k.slice(8), who = whoOf(e.by);
      days[d] = days[d] || { who: [], titles: [] };
      if (!days[d].who.includes(who)) days[d].who.push(who);
      days[d].titles.push(e.title);
    });
    const up = b.events.filter((e) => (e.allDay ? evKey(e) >= keyOf(now, HERE) : e.at >= now - 36e5)).sort((x, y) => x.at - y.at)[0];
    let next = null;
    if (up) {
      const z = up.allDay ? 'UTC' : HERE;
      const day = fmt(z, { weekday: 'short' }).format(up.at) + ' ' + fmt(z, { day: 'numeric' }).format(up.at);
      const hm = (zz) => { const q = parts(up.at, zz); return pad(q.h) + ':' + pad(q.mi); };
      const them = nameFor(whoThem(), b) || 'them';
      next = { title: up.title, who: whoOf(up.by), key: evKey(up),
        line: day + ', ' + (up.allDay ? 'all day' : hm(zoneOf(whoMe())) + ' for you, ' + hm(zoneOf(whoThem())) + ' for ' + them) };
    }
    return { ...m, y: p.y, mo: p.mo, key: pre, days, next, loaded: !!(S && S.loaded) };
  }
  // Home's to-do sheet: open ones newest first, then the done ones, latest done first (as the list on Plans).
  function todoList() {
    if (!S) return { items: [], loaded: false };
    const b = S.lastView || view();
    const open = b.todos.filter((t) => !t.done).reverse();
    const done = b.todos.filter((t) => t.done).sort((x, y) => (y.doneAt || 0) - (x.doneAt || 0));
    const them = nameFor(whoThem(), b);
    const from = (t) => (!t.by || isMe(t.by) ? '' : placeholderName(t.by) ? them : t.by);
    return { items: open.concat(done).map((t) => ({ id: String(t.id), text: t.text, done: !!t.done, from: from(t) })), loaded: !!S.loaded };
  }
  const todoById = (id) => (S ? (S.lastView || view()).todos.find((t) => String(t.id) === String(id)) : null);

  window.BesideBoard = {
    closeSheet: () => sheetClose(),
    mount,
    refresh() { if (S) { poll(); schedule(); } },
    // Which figure is this person's (Mo's home is London, Semal's is LA), and the other one's name if known.
    people() { return { me: whoMe(), them: S ? theirName(S.lastView) : '' }; },
    // A heart, the same as the Hearts tab sends (the call's end sheet offers one).
    heart() { if (!S) return false; sendThink('', null); return true; },
    house,
    // Every heart kept, for Messages: who sent it, its words, its photo.
    hearts() { const b = S && (S.lastView || view()); return b ? b.thinks.filter((t) => t.at).map((t) => ({ id: String(t.id), at: t.at, mine: mine(t), note: t.note || '', photo: t.photo ? photoUrl(t) : '' })) : []; },
    month: monthSheet,
    // The to-do list from Home's sheet: the same add, tick and delete as on Plans (with its Undo).
    todoList,
    todoAdd(text) {
      const t = String(text || '').trim();
      if (!S || !t) return false;
      send({ op: 'todo.add', id: newId(), text: t.slice(0, 300) }, '“' + short(t) + '”');
      return true;
    },
    todoTick(id) {
      const t = todoById(id);
      if (!t) return false;
      send({ op: 'todo.toggle', id: t.id, done: !t.done }, '“' + short(t.text) + '”');
      return true;
    },
    todoDelete(id) {
      const t = todoById(id);
      if (!t) return false;
      send({ op: 'todo.delete', id: t.id }, 'that');
      note('Deleted “' + short(t.text) + '”.', { label: 'Undo', fn: () => send({ op: 'todo.add', id: t.id, text: t.text }, '“' + short(t.text) + '”') });
      return true;
    },
    // Plans, at one day of this month (its plans, or a new plan on it), the same as a tap on that day there; no day:
    // Plans with a new plan open.
    planDay(key) {
      if (!S) return;
      go('plans');
      if (key) {
        if (S.calMonth != null) { S.calMonth = null; render(); }
        const find = () => S.ui.week && S.ui.week.querySelector('[data-key="' + key + '"]');
        let d = find();
        // A day outside this week's strip: open the whole month, where every day of it is.
        if (!d && !S.folds.month) { S.folds.month = true; render(); d = find(); }
        if (d) { d.click(); return; }
      }
      if (!key && S.ui.calAddOn) S.ui.calAddOn(null);
    },
  };
})();
