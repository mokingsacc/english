/* Messages: the two of them, one thread that is kept. Words, photos, voice notes, presents, answers and the hearts they
   have always sent, with reactions, replies, edits, "Read", typing, and messages that wait until the other wakes up.
   us.js keeps and locks everything; this file only shows it.
   Mo, 21 Dec 2026: "i wanna be able to leave messages here for her, i want it to be like our own super cool private and
   secure imessage/ whatsapp". */
(() => {
  'use strict';
  if (window.BesideTalk) return;
  const U = window.BesideUs, svg = (n, s) => (window.BesideIcons ? window.BesideIcons.svg(n, s || 22) : '');

  // ---------- small helpers (the house uses them too) ----------
  function h(tag, a, ...kids) {
    const e = document.createElement(tag);
    for (const k in a || {}) { const v = a[k]; if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v === true ? '' : v); }
    e.append(...kids.flat().filter((x) => x != null && x !== false)); return e;
  }
  const ico = (n, s) => { const t = document.createElement('template'); t.innerHTML = svg(n, s); return t.content.firstChild; };
  // The things in the house, as little pictures (things/, drawn in Blender from the same models: house-src/things).
  const pic = (n, s, late) => h('img', { class: 'pic', loading: late ? 'lazy' : null /* only once it is on show */, src: 'things/' + n + '.webp?v=1', width: s || 48, height: s || 48, alt: '', draggable: 'false', decoding: 'async' });
  // A slider shows how far it is: the part behind the thumb is filled (--pct).
  const fillBar = (r) => r.style.setProperty('--pct', ((r.value - r.min) / ((r.max || 100) - r.min) * 100).toFixed(1) + '%');
  const btn = (cls, icon, label, fn, words) => h('button', { type: 'button', class: cls, 'aria-label': words ? null : label, title: words ? null : label, onclick: fn }, icon && ico(icon), words && h('span', {}, label));
  const Z = { mo: 'Europe/London', semal: 'America/Los_Angeles' };
  const fmts = {}, fmt = (z, o) => { const k = (z || '') + JSON.stringify(o); return (fmts[k] = fmts[k] || new Intl.DateTimeFormat('en-GB', { timeZone: z || undefined, ...o })); };
  const clock = (t, z) => fmt(z, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t);
  const dayKey = (t, z) => fmt(z, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
  function dayWords(t) {
    const n = Date.now(); if (dayKey(t) === dayKey(n)) return 'Today'; if (dayKey(t) === dayKey(n - 864e5)) return 'Yesterday';
    return n - t < 6 * 864e5 ? fmt('', { weekday: 'long' }).format(t) : fmt('', { weekday: 'short', day: 'numeric', month: 'long', ...(n - t > 300 * 864e5 ? { year: 'numeric' } : {}) }).format(t);
  }
  const ago = (t) => { const m = Math.max(0, Math.round((U.now() - t) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + (m === 1 ? ' minute ago' : ' minutes ago') : m < 1440 ? Math.round(m / 60) + (Math.round(m / 60) === 1 ? ' hour ago' : ' hours ago') : m < 2880 ? 'yesterday' : Math.round(m / 1440) + ' days ago'; };
  // The next time it is h:mi on the clock in zone z.
  function nextAt(z, hh, mi) {
    const now = Date.now();
    for (let d = 0; d < 3; d++) {
      const p = Object.fromEntries(fmt(z, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(now + d * 864e5).map((x) => [x.type, +x.value]));
      const off = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor((now + d * 864e5) / 1000) * 1000, t = Date.UTC(p.year, p.month - 1, p.day, hh, mi) - off;
      if (t > now + 60000) return t;
    }
    return now + 864e5;
  }
  // One sheet at a time: from the bottom on a phone, in the middle on a computer. Three sizes (s, m, l), one heading: the
  // thing's own picture, its name, a line under it if it needs one, and the way out.
  let sheetNow = null;
  const tabIn = (e, el) => { const f = [...el.querySelectorAll('button,input,textarea,select,a[href]')].filter((q) => !q.disabled && q.getClientRects().length && !q.closest('[inert]')); if (!f.length) return e.preventDefault(); const a = f[0], z = f[f.length - 1], on = document.activeElement; if (!el.contains(on) || (e.shiftKey ? on === a || on === el : on === z)) { e.preventDefault(); (e.shiftKey ? z : a).focus(); } };
  function sheet(title, body, o) {
    closeSheet(); o = o || {};
    const back = document.activeElement, x = h('button', { type: 'button', class: 'close', 'aria-label': 'Close', onclick: () => closeSheet() }, ico('x', 20));
    const box = h('div', { class: 'menu ushome sz-' + (o.size || 's'), role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' }, h('header', {}, o.pic && pic(o.pic, 48), h('div', {}, h('h2', {}, title), o.sub && h('p', {}, o.sub)), x), h('div', { class: 'body' }, body));
    const el = h('div', { class: 'sheet us-sheet', onclick: (e) => { if (e.target === el) closeSheet(); } }, box);
    box.addEventListener('input', (e) => { if (e.target.type === 'range') fillBar(e.target); }); box.querySelectorAll('input[type=range]').forEach(fillBar);
    document.body.append(el); sheetNow = { el, back, end: o.end, title }; (box.querySelector('[data-first]') || box).focus({ preventScroll: true }); return sheetNow;
  }
  function closeSheet() { const s = sheetNow; if (!s) return; sheetNow = null; if (s.end) s.end(); s.el.classList.add('going'); setTimeout(() => s.el.remove(), 180); if (s.back && s.back.isConnected && s.back.getClientRects().length) s.back.focus({ preventScroll: true }); }
  addEventListener('keydown', (e) => {
    if (!sheetNow) return; if (e.key === 'Escape') { e.preventDefault(); closeSheet(); }
    if (e.key === 'Tab') tabIn(e, sheetNow.el);
  });
  // On a phone, any window goes away with a pull on its top (every window has a close button, which does the work).
  let pull = null;
  addEventListener('pointerdown', (e) => { const hd = !e.button && innerWidth < 600 && e.target.closest && e.target.closest('.sheet > .menu > header'), x = hd && hd.querySelector('.close'); if (x && !e.target.closest('button')) pull = { m: hd.parentNode, x, y: e.clientY, id: e.pointerId, t: Date.now(), d: 0 }; });
  addEventListener('pointermove', (e) => { if (!pull || e.pointerId !== pull.id) return; pull.d = Math.max(0, e.clientY - pull.y); pull.m.style.cssText = 'transition:none;transform:translateY(' + pull.d + 'px)'; }, { passive: true });
  ['pointerup', 'pointercancel'].forEach((k) => addEventListener(k, (e) => {
    if (!pull || e.pointerId !== pull.id) return; const { m, x, d, t } = pull; pull = null; if (!d) return;
    const gone = d > 120 || (d > 36 && d / (Date.now() - t) > .55); m.style.cssText = 'transition:transform .22s var(--ease);transform:' + (gone ? 'translateY(100%)' : 'none'); setTimeout(() => { if (gone) x.click(); m.style.cssText = ''; }, gone ? 190 : 230);
  }));
  // A photo, made small enough to send and keep, with a tiny blurred copy that shows while the real one loads.
  async function shrink(file, max) {
    let src; try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { src = await new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(file); i.onload = () => { ok(i); setTimeout(() => URL.revokeObjectURL(u), 1000); }; i.onerror = () => no(Object.assign(new Error('That photo couldn’t be opened here.'), { stop: true })); i.src = u; }); }
    const W = src.width, H = src.height, at = (m) => { const k = Math.min(1, m / Math.max(W, H)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k)); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height); return c; };
    for (const [m, q] of [[max || 1800, .84], [1600, .76], [1200, .7]]) { const c = at(m), b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', q)); if (b && b.size < 1800000) return { bytes: await b.arrayBuffer(), w: c.width, h: c.height, th: at(20).toDataURL('image/jpeg', .5) }; }
    throw Object.assign(new Error('That photo is too big to send.'), { stop: true });
  }
  // Photos chosen now, sent up when the message goes.
  U.preps.p = async (m, x) => { const p = await upPhotos(x); return { m: { ...m, p }, b: p.map((q) => q.id) }; }; // photos, with their words or in a present
  U.preps.v = async (m, x) => { const b = await U.put(x, m.y || 'audio/mp4'); return { m: { ...m, b }, b: [b.id] }; };
  const upPhotos = async (files) => { const p = []; for (const f of files) { const s = await shrink(f), r = await U.put(s.bytes, 'image/jpeg'); p.push({ ...r, w: s.w, h: s.h, th: s.th }); } return p; };
  const CLEAR = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', wants = new Set(); let wantT = 0;
  function photo(p, alt, cls) {
    const u0 = U.ready(p), i = h('img', { class: ((cls || '') + (u0 ? '' : ' soft')).trim(), alt: alt || 'Photo', width: p.w, height: p.h, draggable: 'false', src: u0 || p.th || CLEAR }); if (u0) return i;
    const load = () => U.url(p).then(async (u) => { const q = new Image(); q.src = u; try { await q.decode(); } catch (e) { /* shown as it comes */ } i.src = u; i.classList.remove('soft'); }).catch(() => { wants.add(load); clearTimeout(wantT); wantT = setTimeout(again, 20000); });
    load(); return i;
  }
  // Any other picture that can't be fetched leaves its place empty, never a broken one, and is asked for again.
  const broken = new Set(); addEventListener('error', (e) => { const i = e.target; if (i && i.tagName === 'IMG' && !i.classList.contains('soft')) { i.classList.add('noimg'); broken.add(i); } }, true);
  addEventListener('load', (e) => { const i = e.target; if (i && i.tagName === 'IMG' && broken.delete(i)) i.classList.remove('noimg'); }, true);
  const again = () => { clearTimeout(wantT); for (const i of broken) if (i.isConnected) i.src = i.src; else broken.delete(i); // eslint-disable-line no-self-assign
    const l = [...wants]; wants.clear(); l.forEach((f) => f()); };
  const isPic = (f) => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name);
  const pickPhotos = (many) => new Promise((ok) => { const i = h('input', { type: 'file', accept: 'image/*', multiple: many }); i.style.display = 'none'; document.body.append(i); i.onchange = () => { ok([...i.files].filter(isPic)); i.remove(); }; i.click(); });

  // ---------- how things move ----------
  // One light spring for everything here (--spring in us.css). Nothing moves for someone who asked their device for less.
  const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
  let curve = ''; const SPRING = () => curve || (curve = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim() || 'ease-out');
  function glide(el, from, to, ms, o) { if (!el || !el.animate || calm()) return null; const q = { duration: ms, ...o }; try { return el.animate([from, to], { ...q, easing: SPRING() }); } catch (e) { return el.animate([from, to], { ...q, easing: 'cubic-bezier(.22,1,.36,1)' }); } }
  // A small tap in the hand, on the devices that can give one.
  const tick = () => { try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) { /* not allowed yet */ } };

  // ---------- the thread ----------
  let O = null, R = null, re = null, editing = null, typingT = 0, typedAt = 0, theyType = '', theyT = 0, stuck = true, nodes = new Map(), shown = false, files = [];
  const mineRole = () => U.role, first = () => O.them();
  const YT = /(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/, URLS = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;
  const neat = (u) => { const s = u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''); return s.length > 48 ? s.slice(0, 46) + '…' : s; };
  function wordsEl(x) { const out = []; let at = 0; for (const m of x.matchAll(URLS)) { out.push(x.slice(at, m.index), h('a', { href: m[0], target: '_blank', rel: 'noopener noreferrer' }, neat(m[0]))); at = m.index + m[0].length; } out.push(x.slice(at)); return out.filter((q) => q !== ''); }
  const onlyEmoji = (x) => { try { return x.length < 24 && /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D|\p{Emoji_Modifier}|\p{Extended_Pictographic})*\s*){1,3}$/u.test(x); } catch (e) { return false; } };
  const gist = (r) => { const m = r && r.m; if (!m) return r && r.del ? 'Deleted' : 'A message'; return m.t === 't' ? m.x : m.t === 'p' ? m.x || (m.p && m.p.length > 1 ? m.p.length + ' photos' : 'Photo') : m.t === 'v' ? 'Voice note' : m.t === 'g' ? 'A present' : m.t === 'q' ? m.q : m.t === 'h' ? (m.k === 'kiss' ? 'Left a kiss' : 'Left a hug') : m.t === 'heart' ? m.x || 'A heart' : m.t === 'c' ? 'Call' : 'A message'; };
  const long = (s) => (s < 60 ? s + ' seconds' : s < 3600 ? Math.round(s / 60) + (Math.round(s / 60) === 1 ? ' minute' : ' minutes') : Math.floor(s / 3600) + (Math.floor(s / 3600) === 1 ? ' hour ' : ' hours ') + Math.round((s % 3600) / 60) + ' minutes');
  const secs = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  const sounds = new Map(); // a voice note goes on playing when its row is drawn again
  function voice(m) {
    let a = sounds.get(m.b && m.b.id) || null; const w0 = m.w && m.w.length ? m.w : [.4], bars = Array.from({ length: 28 }, (_, i) => Math.max(...w0.slice(Math.floor(i * w0.length / 28), Math.max(Math.floor(i * w0.length / 28) + 1, Math.ceil((i + 1) * w0.length / 28))))).map((v) => h('i', { style: '--v:' + Math.max(.12, v).toFixed(2) })), t = h('small', {}, secs(m.s || 0)), wave = h('span', { class: 'tk-wave', 'aria-hidden': 'true' }, bars);
    const b = h('button', { type: 'button', class: 'tk-play', 'aria-label': 'Play voice note, ' + secs(m.s || 0) }, ico('play', 20)), face = (n, l) => { b.replaceChildren(ico(n, 20)); b.setAttribute('aria-label', l); };
    const draw = () => { const k = a && m.s ? a.currentTime / (isFinite(a.duration) && a.duration ? a.duration : m.s) : 0; bars.forEach((e, i) => e.classList.toggle('on', i / bars.length < k)); t.textContent = secs(a && a.currentTime ? a.currentTime : m.s || 0); };
    b.onclick = async () => {
      if (a && !a.paused) return a.pause();
      if (!a) { b.disabled = true; try { const u = await U.url(m.b, m.y || 'audio/mp4'); a = new Audio(u); sounds.set(m.b.id, a); wire(); } catch (e) { b.disabled = false; O.note(U.cut ? 'No connection. Try again when you’re back online.' : 'That voice note couldn’t be opened. Try again.'); return; } b.disabled = false; }
      a.play().catch(() => O.note('This browser can’t play that voice note.'));
    };
    function wire() { a.ontimeupdate = draw; a.onpause = () => face('play', 'Play voice note'); a.onended = () => { a.currentTime = 0; draw(); face('play', 'Play voice note'); }; a.onplay = () => { face('pause', 'Pause voice note'); document.querySelectorAll('.tk-play').forEach((q) => { if (q !== b && q.stop) q.stop(); }); }; b.stop = () => a.pause(); draw(); if (!a.paused) face('pause', 'Pause voice note'); }
    if (a) wire();
    wave.onclick = (e) => { if (!a) return b.click(); const r = wave.getBoundingClientRect(); a.currentTime = (e.clientX - r.left) / r.width * (isFinite(a.duration) ? a.duration : m.s); draw(); };
    return h('div', { class: 'tk-voice' }, b, wave, t);
  }
  function body(r) {
    const m = r.m, mine = r.role === mineRole();
    if (r.del) return [h('div', { class: 'tk-b tk-gone' }, 'Deleted')];
    if (r.shut || !m) return [h('div', { class: 'tk-shut' }, pic('lock', 40), h('span', {}, h('b', {}, (r.many > 1 ? r.many + ' messages' : '1 message') + ' still locked here'), h('small', {}, 'Open Beside once on another device of yours, and ' + (r.many > 1 ? 'they open.' : 'it opens.'))))];
    const quote = m.re && h('button', { type: 'button', class: 'tk-q', onclick: () => jump(m.re.id) }, h('b', {}, m.re.role === mineRole() ? 'You' : first()), h('span', {}, m.re.x));
    if (m.t === 'heart') return [h('div', { class: 'tk-heart' }, pic('heart', 58), m.photo && h('img', { src: m.photo, alt: 'Photo sent with a heart', loading: 'lazy', class: 'tk-hp', onclick: (e) => { const t = e.currentTarget; viewer([{ src: m.photo }], 0, () => t); } }), m.x && h('em', {}, m.x))];
    if (m.t === 'h') return [h('div', { class: 'tk-left' }, pic('hug', 44), h('span', {}, (mine ? 'You left a ' : first() + ' left you a ') + 'hug'))];
    if (m.t === 'c') return [h('div', { class: 'tk-left tk-call' + (m.miss ? ' miss' : '') }, ico(m.k === 'voice' ? 'phone' : 'video', 20), h('span', {}, m.miss ? (mine ? 'No answer' : 'Missed ' + (m.k || 'video') + ' call') : (m.k === 'voice' ? 'Voice' : 'Video') + ' call, ' + long(m.s)), m.miss && h('button', { type: 'button', class: 'tk-back', onclick: () => O.call(m.k || 'video') }, mine ? 'Call again' : 'Call back'))];
    if (m.t === 'q') return [h('div', { class: 'tk-card' }, h('small', {}, pic('ask', 28), 'Question of the day'), h('b', {}, m.q), ['host', 'guest'].map((w) => h('p', {}, h('i', {}, w === mineRole() ? 'You' : first()), h('span', {}, (m.a && m.a[w]) || ''))))];
    if (m.t === 'g') {
      const open = (r.opened || []).some((w) => w !== r.role);
      if (!open) return [h('button', { type: 'button', class: 'tk-gift', onclick: () => (mine ? O.note(first() + ' hasn’t opened it yet.') : O.unwrap(r)) }, pic('gift' + ((m.c || 0) % 5 || ''), 104), h('b', {}, mine ? 'Your present' : 'A present for you'), h('small', {}, mine ? 'Not opened yet' : 'Tap to open it'))];
      return [h('div', { class: 'tk-card tk-opened' }, h('small', {}, ico('gift', 16), mine ? 'Your present, opened' : 'A present from ' + first()), m.p && m.p.length ? h('button', { type: 'button', class: 'tk-shot', onclick: (e) => { const t = e.currentTarget; viewer(m.p, 0, () => t); } }, photo(m.p[0])) : null, m.x && h('p', { class: 'tk-gw' }, m.x))];
    }
    const out = [];
    if (m.t === 'v') out.push(h('div', { class: 'tk-b' }, quote, voice(m)));
    if (m.t === 'p') { const ps = m.p || (r.files || []).map((f) => ({ src: (f.url = f.url || URL.createObjectURL(f)) })); const ph = h('div', { class: 'tk-ph n' + Math.min(4, ps.length) }, ps.map((p, i) => h('button', { type: 'button', class: 'tk-shot', 'aria-label': 'Open photo', onclick: () => viewer(ps, i, (k) => ph.children[k]), style: ps.length === 1 && p.w ? 'aspect-ratio:' + clampR(p.w / p.h) : '' }, p.src ? h('img', { src: p.src, alt: 'Photo' }) : photo(p)))); out.push(ph); }
    if (m.x && (m.t === 't' || m.t === 'p')) out.push(h('div', { class: 'tk-b' + (m.t === 't' && !quote && onlyEmoji(m.x) ? ' tk-big' : '') }, m.t === 't' && quote, h('span', { class: 'tk-x' }, wordsEl(m.x)), r.ed && h('small', { class: 'tk-ed' }, 'Edited'))); const yt = m.t === 't' && m.x && window.BesideTunes && YT.exec(m.x); if (yt) out.push(h('button', { type: 'button', class: 'tk-both', onclick: () => window.BesideTunes.look(yt[1]).then((s) => window.BesideTunes.put(s)).catch((e) => O.note(e.message)) }, pic('music', 28), 'Play it in both homes'));
    return out;
  }
  const clampR = (r) => Math.max(.62, Math.min(1.9, r)).toFixed(3);

  // Everything in the thread, oldest first: messages, ones still going, and the hearts from before there were messages.
  function items() {
    const oldest = U.older && U.rows.length ? U.rows[0].at : 0;
    const hearts = (O.hearts() || []).filter((t) => t.at >= oldest).map((t) => ({ id: 'heart' + t.id, role: t.mine ? U.role : U.role === 'host' ? 'guest' : 'host', at: t.at, heart: true, rx: {}, m: { t: 'heart', x: t.note, photo: t.photo } }));
    const all = [];
    for (const r of U.rows.filter((r) => !(r.del && !r.m && r.role === undefined)).concat(hearts).sort((a, b) => a.at - b.at)) {
      const z = all[all.length - 1]; if (r.shut && !r.del && z && z.many) { z.many++; z.n = r.n; continue; }
      all.push(r.shut && !r.del ? { id: 'shut' + r.id, role: 'none', at: r.at, n: r.n, rx: {}, shut: true, many: 1 } : r);
    }
    return all.concat(U.out);
  }
  let drawT = 0, slowT = 0;
  const draw = () => { if (!drawT) drawT = requestAnimationFrame(() => { drawT = 0; if (R) render(); }); };
  function render() {
    if (!R || !shown) return;
    const L = R.list, keepBottom = stuck, was = L.scrollHeight - L.scrollTop, all = items(), kids = [], next = new Map(), seen = U.seen, them = U.role === 'host' ? 'guest' : 'host', from = keepBottom && R.live && !calm() ? places() : null;
    let prev = null, lastMine = null; for (const r of all) if (r.role === U.role && !r.heart && !r.del) lastMine = r;
    const newAt = R.newN && all.find((r) => r.n > R.newN && r.role !== U.role);
    if (U.older) kids.push(R.more); else if (all.length || U.loaded) kids.push(R.top);
    all.forEach((r, i) => {
      const nx = all[i + 1], gap = !prev || r.at - prev.at > 45 * 60000 || dayKey(prev.at) !== dayKey(r.at), mine = r.role === U.role;
      if (r === newAt && prev) kids.push(cached('new', 'new', () => h('div', { class: 'tk-new' }, 'New')));
      if (gap) { const k = 'd' + Math.floor(r.at / 60000); kids.push(cached(k, k + dayWords(r.at), () => h('div', { class: 'tk-day' }, h('b', {}, dayWords(r.at)), ' ' + clock(r.at)))); }
      const f = gap || !prev || prev.role !== r.role || r.at - prev.at > 180000, l = !nx || nx.role !== r.role || nx.at - r.at > 180000, open = (r.opened || []).length, rx = JSON.stringify(r.rx || {});
      // Most messages go in a blink, so "Sending" is only said once one takes longer.
      const soon = r.state === 'sending' ? 1400 - (U.now() - r.at) : 0; if (soon > 0) { clearTimeout(slowT); slowT = setTimeout(draw, soon + 30); }
      const st = r === lastMine ? (r.state === 'failed' ? 'Not sent. ' + (r.why || '') : r.state === 'waiting' ? 'Waiting for the internet' : r.state ? (soon > 0 ? '\u00a0' : 'Sending') : (seen[them] || 0) >= r.n ? 'Read' : (U.got[them] || 0) >= r.n ? 'Delivered' : 'Sent') : r.state === 'failed' ? 'Not sent' : '';
      const sig = [r.e, r.state, f, l, st, rx, open, r.many, r.m && r.m.p && r.m.p.length].join('|');
      kids.push(cached(r.id, sig, () => {
        const row = h('div', { class: 'tk-row' + (mine ? ' mine' : '') + (f ? ' f' : '') + (l ? ' l' : '') + (rx.length > 2 && !r.del ? ' rx' : '') + (r.heart || r.shut || (r.m && /^(c|h)$/.test(r.m.t)) ? ' soft' : ''), 'data-id': r.id }, h('div', { class: 'tk-in' }, body(r), rxEl(r)), st && h('small', { class: 'tk-st' + (r.state === 'failed' ? ' bad' : '') }, st, r.state === 'failed' && [h('button', { type: 'button', onclick: () => U.retry(r.id) }, 'Try again'), h('button', { type: 'button', onclick: () => U.drop(r.id) }, 'Remove')]));
        if (holds(r)) row.append(h('button', { type: 'button', class: 'tk-dots', 'aria-label': 'React, reply and more', onclick: () => menu(r.id) }, ico('smile', 18)));
        return row;
      }, r, i > all.length - 4, rx));
      prev = r;
    });
    if (theyType) kids.push(R.typing);
    nodes = next; if (!all.length && U.loaded) kids.push(R.empty);
    // only what changed is touched, so nothing flickers and a voice note keeps playing
    let at = L.firstChild; for (const k of kids) { if (k === at) at = at.nextSibling; else L.insertBefore(k, at); } while (at) { const n = at.nextSibling; at.remove(); at = n; }
    if (keepBottom) bottom(); else if (R.grew) { L.scrollTop = L.scrollHeight - was; R.grew = false; }
    if (from) settle(from); if (flying && !flying.el) fly(); if (pop && pop.id && !holds((next.get(pop.id) || {}).r)) unpop();
    head(); lateUi(); downUi();
    function cached(id, sig, make, r, last, rx) {
      const c = nodes.get(id), n = c && c.sig === sig ? c : { sig, el: make() }; n.r = r;
      if (n !== c && r) { if (!c && R.live && last && !(flying && flying.id === id)) n.el.classList.add('pop'); if (c && rx !== c.rx && rx.length > 2) n.el.classList.add('rxnew'); if ((pop && pop.id === id) || (flying && flying.id === id && flying.el)) n.el.classList.add('held'); }
      n.rx = rx; next.set(id, n); return n.el;
    }
  }
  // When something new comes in at the bottom, every row on the screen glides from where it stood to its new place.
  const gliding = new WeakMap(), keyOf = (n) => n.dataset.id || n;
  function places() { const top = R.list.getBoundingClientRect().top, m = new Map(); for (let n = R.list.lastElementChild; n; n = n.previousElementSibling) { const r = n.getBoundingClientRect(); m.set(keyOf(n), r.top); if (r.bottom < top) break; } return m; }
  function settle(was) {
    const l = []; for (let n = R.list.lastElementChild, i = 0; n && i <= was.size + 3; n = n.previousElementSibling, i++) if (was.has(keyOf(n))) { const a = gliding.get(n); if (a) a.cancel(); l.push(n); }
    const to = l.map((n) => n.getBoundingClientRect().top); l.forEach((n, i) => { const d = was.get(keyOf(n)) - to[i]; if (Math.abs(d) >= 1 && Math.abs(d) < 900) gliding.set(n, glide(n, { transform: 'translateY(' + d + 'px)' }, { transform: 'none' }, 460)); });
  }
  // A copy of a bubble lying exactly over it, free to move while the real one keeps its place.
  function ghost(row) {
    const q = row.querySelector('.tk-in'); q.style.transition = 'none'; q.classList.remove('press'); const a = q.getBoundingClientRect(), z = R.root.getBoundingClientRect(), c = q.cloneNode(true); q.style.transition = c.style.transition = c.style.transform = '';
    const g = h('div', { class: row.className.replace(/\b(pop|held|flash|rxnew)\b/g, '') + ' tk-ghost', 'aria-hidden': 'true', inert: true }, c); g.style.cssText = 'left:' + (a.left - z.left) + 'px;top:' + (a.top - z.top) + 'px;width:' + a.width + 'px'; return { g, a, z };
  }
  // What was just typed goes up to its place from the box it was typed in.
  let flying = null;
  function fly() {
    const f = flying, n = nodes.get(f.id), b = n && n.el.querySelector('.tk-b'); if (!b || calm()) { if (!b && Date.now() - f.t < 400) return; flying = null; return; }
    const { g, a } = ghost(n.el); f.el = g; n.el.classList.add('held'); R.root.append(g);
    const done = () => { if (!g.isConnected) return; g.remove(); if (flying === f) flying = null; const m = nodes.get(f.id); if (m) m.el.classList.remove('held'); };
    glide(g, { transform: 'translate(' + (f.x - a.left) + 'px,' + (f.y - a.top) + 'px)' }, { transform: 'none' }, 460).onfinish = done; setTimeout(done, 700);
    const w = g.querySelector('.tk-b'), s = getComputedStyle(R.input), k = w.animate([{ backgroundColor: getComputedStyle(R.input.parentNode).backgroundColor, color: s.color }, {}], { duration: 240, easing: 'ease-out' }); k.id = 'ink';
  }
  const bottom = (soft) => { R.miss = 0; downUi(); if (soft && !calm()) R.list.scrollTo({ top: R.list.scrollHeight, behavior: 'smooth' }); else R.list.scrollTop = R.list.scrollHeight; };
  function downUi() { const L = R.list, d = L.scrollHeight - L.scrollTop - L.clientHeight, on = !stuck && (d > 500 || R.miss > 0); R.down.hidden = !on; R.down.lastChild.hidden = !R.miss; R.down.lastChild.textContent = R.miss; R.down.setAttribute('aria-label', R.miss ? R.miss + (R.miss === 1 ? ' new message' : ' new messages') : 'Newest messages'); }
  function rxEl(r) { const v = r.del ? [] : Object.values(r.rx || {}); return v.length ? h('span', { class: 'tk-rx', 'aria-label': 'Reactions: ' + v.join(' ') }, [...new Set(v)].join(''), v.length > 1 && new Set(v).size === 1 ? h('i', {}, '2') : null) : null; }
  function jump(id) { const n = R.list.querySelector('[data-id="' + CSS.escape(id) + '"]'); if (!n) return O.note('That one is further back. Scroll up to load it.'); n.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); n.classList.remove('flash'); void n.offsetWidth; n.classList.add('flash'); }

  // ---------- fingers ----------
  // On the thread: pull left for the times, pull a bubble right to answer it, hold it for more, twice quickly for a heart.
  // From the left edge of a phone: back to the house. Up and down stay the browser's own scrolling (touch-action in us.css).
  const holds = (r) => !!r && !r.shut && !r.del && !r.state, can = (r) => holds(r) && !r.heart && !!r.m;
  const stretch = (d, most) => (d < most ? Math.max(0, d) : most + 40 * (1 - Math.exp((most - d) / 160))); // past its end it gives a little, less and less
  const under = (t) => { const row = t && t.closest && t.closest('.tk-row[data-id]'), n = row && nodes.get(row.dataset.id), q = row && t.closest('.tk-in'); return n && n.el === row ? { row, r: n.r, q } : {}; };
  let G = null, noTap = 0;
  // The times, for as long as the thread is pulled aside.
  let T = null; const WIDE = 62;
  function times(d) {
    if (!T) { const z = R.list.getBoundingClientRect(); T = []; for (const n of nodes.values()) { if (!n.r || !n.r.at || n.r.shut) continue; const a = n.el.getBoundingClientRect(); if (a.bottom < z.top || a.top > z.bottom) continue; const q = n.el.querySelector('.tk-in'), t = h('time', { class: 'tk-t' }, clock(n.r.at)); t.style.top = q.offsetTop + q.offsetHeight / 2 + 'px'; n.el.append(t); T.push([n.el.classList.contains('mine') ? q : null, t]); } }
    const x = stretch(d, WIDE); for (const [q, t] of T) { if (q) q.style.transform = 'translateX(' + -x + 'px)'; t.style.transform = 'translateX(' + (WIDE - x) + 'px)'; t.style.opacity = Math.min(1, x / WIDE); }
  }
  function timesOff() { const l = T; T = null; if (!l) return; for (const [q, t] of l) { const from = t.style.transform, o = t.style.opacity; if (q) { const f = q.style.transform; q.style.transform = ''; glide(q, { transform: f }, { transform: 'none' }, 420); } const a = glide(t, { transform: from, opacity: o }, { transform: 'translateX(' + WIDE + 'px)', opacity: 0 }, 420); if (a) a.onfinish = () => t.remove(); else t.remove(); } }
  // A bubble pulled aside: an arrow comes out from behind it, and past the mark letting go answers it.
  const FAR = 54;
  function aside(g, d) {
    if (!g.arrow) { g.arrow = h('i', { class: 'tk-sw', 'aria-hidden': 'true' }, ico('reply', 18)); g.arrow.style.left = g.q.offsetLeft + 'px'; g.arrow.style.top = g.q.offsetTop + g.q.offsetHeight / 2 + 'px'; g.row.append(g.arrow); }
    const x = stretch(d, 68), on = d >= FAR; g.q.style.transform = 'translateX(' + x + 'px)'; const k = Math.min(1, x / FAR); g.arrow.style.opacity = k; g.arrow.style.scale = .4 + .6 * k; if (on !== !!g.on) { g.on = on; g.arrow.classList.toggle('on', on); if (on) tick(); }
  }
  function asideOff(g) { const f = g.q.style.transform, a = g.arrow; g.q.style.transform = ''; glide(g.q, { transform: f }, { transform: 'none' }, 420); if (a) { const o = glide(a, { opacity: a.style.opacity }, { opacity: 0 }, 200); a.style.opacity = 0; if (o) o.onfinish = () => a.remove(); else a.remove(); } }
  // The whole thread pulled away to the right, with the house behind it.
  const pane = () => R.root.closest('#tabTalk');
  function away(g, d) { const p = pane(); if (!g.back) { g.back = true; O.peek(true); } p.style.transform = 'translateX(' + Math.max(0, d) + 'px)'; }
  function awayOff(g, gone) { const p = pane(), f = p.style.transform, w = innerWidth, end = () => { p.style.transform = ''; if (gone) O.home(); else O.peek(false); }; const a = glide(p, { transform: f }, { transform: gone ? 'translateX(' + w + 'px)' : 'none' }, gone ? 340 : 420); p.style.transform = gone ? 'translateX(' + w + 'px)' : ''; if (a) a.onfinish = end; else end(); }
  function still(g) { clearTimeout(g.t1); clearTimeout(g.t2); if (g.q) g.q.classList.remove('press'); }
  function drop1(gone) { // everything a finger was moving goes back, or goes through with it
    const g = G; if (!g) return; G = null; still(g); cancelAnimationFrame(g.f); for (const k of ['touchmove', 'touchend', 'touchcancel']) g.el.removeEventListener(k, k === 'touchmove' ? moved : lifted);
    if (g.k === 'times') timesOff(); if (g.k === 'reply') { asideOff(g); if (gone && g.on) replyTo(g.r); } if (g.k === 'back') awayOff(g, gone && (g.d > innerWidth * .36 || (g.v > .45 && g.d > 24)));
    if (g.k === 'menu' && gone && g.hot) { g.hot.classList.remove('hot'); g.hot.click(); }
  }
  function touched(e) {
    if (e.touches.length > 1) return drop1(false); if (G) drop1(false); if (pop || !shown) return;
    const p = e.touches[0], o = R.list.contains(e.target) ? under(e.target) : {};
    const g = G = { el: e.target, x: p.clientX, y: p.clientY, lx: p.clientX, lt: e.timeStamp, v: 0, d: 0, k: '', list: R.list.contains(e.target), edge: innerWidth < 700 && p.clientX < 28 && !!pane() && !rec, ...o };
    g.el.addEventListener('touchmove', moved, { passive: true }); g.el.addEventListener('touchend', lifted); g.el.addEventListener('touchcancel', lifted); // on the thing itself, so they still arrive if its row is drawn again
    if (g.q && holds(g.r)) { g.t1 = setTimeout(() => g.q.classList.add('press'), 120); g.t2 = setTimeout(() => { if (G !== g || g.k) return; g.k = 'menu'; tick(); menu(g.r.id, true); }, 400); }
  }
  function moved(e) {
    const g = G, p = e.touches[0]; if (!g || !p) return; const dx = p.clientX - g.x, dy = p.clientY - g.y, dt = e.timeStamp - g.lt; if (dt > 0) { g.v = g.v * .4 + (p.clientX - g.lx) / dt * .6; g.lx = p.clientX; g.lt = e.timeStamp; }
    if (!g.k) {
      if (Math.hypot(dx, dy) < 9) return; still(g); const side = Math.abs(dx) > Math.abs(dy) * 1.2; g.x0 = p.clientX;
      g.k = side && dx > 0 && g.edge ? 'back' : side && dx < 0 && g.list ? 'times' : side && dx > 0 && g.q && can(g.r) ? 'reply' : 'scroll';
    }
    if (g.k === 'scroll') { if (dy > 0 && document.activeElement === R.input && p.clientY > R.foot.getBoundingClientRect().top) R.input.blur(); return; } // the finger reached the keyboard and takes it down with it
    if (g.k === 'menu') { if (!g.far && Math.hypot(dx, dy) < 16) return; g.far = true; const b = document.elementFromPoint(p.clientX, p.clientY), k = (b && b.closest && b.closest('.tk-menu button')) || null; if (k !== (g.hot || null)) { if (g.hot) g.hot.classList.remove('hot'); g.hot = k; if (k) { k.classList.add('hot'); tick(); } } return; }
    g.d = p.clientX - g.x0; if (!g.f) g.f = requestAnimationFrame(() => { g.f = 0; if (G !== g) return; if (g.k === 'times') times(-g.d); else if (g.k === 'reply') aside(g, g.d); else away(g, g.d); });
  }
  function lifted(e) { const g = G; if (!g) return; if (e.timeStamp - g.lt > 90) g.v = 0; if (g.k && g.k !== 'scroll') noTap = e.timeStamp; drop1(e.type === 'touchend'); }
  // On a Mac, two fingers sideways do the same as a finger on the phone.
  let W = null;
  function wheeled(e) {
    if (e.ctrlKey || pop || (!W && Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.2)) return; e.preventDefault(); const o = under(e.target);
    if (!W) { if (Date.now() - noTap2 < 260) { noTap2 = Date.now(); return; } W = { d: 0, k: e.deltaX > 0 ? 'times' : can(o.r) && o.q ? 'reply' : '', ...o }; }
    W.d = Math.max(0, W.d + (W.k === 'times' ? e.deltaX : -e.deltaX)); if (W.k === 'times') times(W.d * .7); else if (W.k) aside(W, W.d * .7); clearTimeout(W.t); W.t = setTimeout(() => { const w = W; W = null; noTap2 = Date.now(); if (w.k === 'times') timesOff(); else if (w.k) { asideOff(w); if (w.on) replyTo(w.r); } }, 130);
  }
  let noTap2 = 0, had = '', last = null, mouse = false;
  function fingers() {
    const L = R.list, B = R.root; B.addEventListener('touchstart', touched, { passive: true }); L.addEventListener('wheel', wheeled, { passive: false });
    B.addEventListener('click', (e) => { if (e.isTrusted && noTap && e.timeStamp - noTap < 380 && !(popDown && e.target.closest('.tk-menu'))) { e.preventDefault(); e.stopPropagation(); } }, true); // the end of a pull or a hold is not also a tap
    // A right click on a Mac selects the word under it first: only words chosen before that keep the browser's own menu.
    L.addEventListener('pointerdown', (e) => { had = String(getSelection() || ''); mouse = e.pointerType === 'mouse'; }, true);
    L.addEventListener('contextmenu', (e) => { if (pop) return e.preventDefault(); const { r, q } = under(e.target); if (!q || !holds(r) || had) return; e.preventDefault(); if (G) { G.k = 'menu'; still(G); } else getSelection().removeAllRanges(); menu(r.id, !!G); });
    L.addEventListener('click', (e) => { if (e.target.closest('button,a,.tk-wave')) return; const { r, q } = under(e.target); if (!q || !can(r) || (mouse && String(getSelection() || ''))) return; if (last && last.id === r.id && e.timeStamp - last.t < 320) { last = null; tick(); react(r, (r.rx || {})[U.role] === '❤️' ? '' : '❤️'); } else last = { id: r.id, t: e.timeStamp }; });
    L.addEventListener('animationend', (e) => { const row = e.target.closest('.tk-row'); if (row) row.classList.remove(e.target.classList.contains('tk-rx') ? 'rxnew' : e.animationName === 'flash' ? 'flash' : 'pop'); });
    // Pressing a button here never takes the keyboard away from what is being written.
    B.addEventListener('mousedown', (e) => { if (document.activeElement === R.input && e.target.closest('.tk-foot button,.tk-pop')) e.preventDefault(); });
  }

  const RX = ['❤️', '😂', '🥺', '😮', '👍', '🔥'];
  const react = (r, e) => { if (r.heart) return; r.rx = { ...(r.rx || {}) }; if (e) r.rx[U.role] = e; else delete r.rx[U.role]; draw(); U.react(r.id, e, 'Reacted to your message').catch((x) => O.note(x.message)); };
  let pop = null, popDown = false; // it closes only for a tap that began on it, not for the finger lifting after the hold
  function unpop() {
    const p = pop; if (!p) return; pop = null; R.root.classList.remove('popped'); const free = () => { if (!p.el.isConnected) return; p.el.remove(); const n = nodes.get(p.id); if (n && !(flying && flying.id === p.id) && !(pop && pop.id === p.id)) n.el.classList.remove('held'); };
    if (p.back && p.back.isConnected && p.el.contains(document.activeElement)) p.back.focus({ preventScroll: true }); p.el.classList.add('off'); p.el.inert = true; if (calm()) return free();
    const m = p.lift && nodes.get(p.id), q = m && holds(m.r) && m.el.querySelector('.tk-in').getBoundingClientRect(), z = R.root.getBoundingClientRect(), to = q ? 'translate(' + (q.left - z.left - parseFloat(p.lift.style.left)) + 'px,' + (q.top - z.top - parseFloat(p.lift.style.top)) + 'px)' : 'scale(.8)';
    const a = p.lift && glide(p.lift, { transform: p.lift.style.transform || 'none' }, { transform: to, ...(q ? {} : { opacity: 0 }) }, 300); if (p.lift) { p.lift.style.transform = to; if (!q) p.lift.style.opacity = 0; } if (a) a.onfinish = free; setTimeout(free, p.lift ? 420 : 200);
  }
  function popUp(id, kids, held) {
    const el = h('div', { class: 'tk-pop', role: 'dialog', 'aria-modal': 'true', 'aria-label': id ? 'Message' : 'Send', onpointerdown: () => { popDown = true; }, onclick: (e) => { if (popDown && !e.target.closest('.tk-menu')) unpop(); } }, h('i', { class: 'tk-dim' }), kids);
    pop = { el, id, back: document.activeElement }; popDown = false; R.root.classList.toggle('popped', !!held); R.root.append(el); return el;
  }
  // A held bubble lifts off the thread, with the faces above it and what can be done with it below.
  function menu(id, held, again) {
    unpop(); const n = nodes.get(id), r = n && n.r, row = n && n.el; if (!holds(r)) return;
    // A phone on its side with the keyboard up has no room for any of this: the keyboard goes first.
    if (!again && document.activeElement === R.input && R.list.clientHeight < 240 && matchMedia('(pointer:coarse)').matches) { R.input.blur(); setTimeout(() => menu(id, held, true), 380); return; }
    const mine = r.role === U.role, m = r.m || {}, act = (icon, label, fn, cls) => h('button', { type: 'button', class: cls || '', onclick: () => { unpop(); fn(); } }, h('span', {}, label), ico(icon, 20));
    const { g, a, z } = ghost(row), faces = can(r) ? h('div', { class: 'tk-menu tk-rxs' }, RX.map((e, i) => h('button', { type: 'button', style: '--i:' + i, 'aria-label': 'React ' + e, 'aria-pressed': String((r.rx || {})[U.role] === e), onclick: () => { unpop(); react(r, (r.rx || {})[U.role] === e ? '' : e); } }, e))) : null;
    const acts = h('div', { class: 'tk-menu tk-acts' }, can(r) && act('reply', 'Reply', () => replyTo(r)), m.x && act('copy', 'Copy', () => navigator.clipboard && navigator.clipboard.writeText(m.x).then(() => O.note('Copied'))), mine && m.t === 't' && act('draw', 'Edit', () => editIt(r)), m.p && m.p.length ? act('photo', 'Put it in a frame', () => O.frame(m.p[0])) : null, mine && !r.heart && h('button', { type: 'button', class: 'bad', onclick: (e) => { const b = e.currentTarget; if (b.dataset.sure) { unpop(); U.del(r.id).catch((x) => O.note(x.message)); } else { b.dataset.sure = '1'; b.firstChild.textContent = 'Tap again to delete it'; } } }, h('span', {}, 'Delete for both'), ico('bin', 20)), h('small', {}, dayWords(r.at) + ', ' + clock(r.at) + ' for you, ' + clock(r.at, Z[O.who()]) + ' for ' + first() + (r.plain ? '. Sent before the lock was on.' : '')));
    const el = popUp(id, [g, faces, acts], held); pop.lift = g; row.classList.add('held'); el.classList.toggle('mine', mine);
    // All three have to fit between the top and the box you type in: the bubble moves as far as it must, and a very tall one shrinks.
    const pad = (e, s) => parseFloat(getComputedStyle(e)['padding' + s]) || 0, lo = Math.max(8, pad(R.root.firstChild, 'Top')), hi = R.foot.getBoundingClientRect().bottom - z.top - pad(R.foot, 'Bottom'), up = faces ? faces.offsetHeight + (row.classList.contains('rx') ? 20 : 10) : 0, dn = acts.offsetHeight + 10, t0 = a.top - z.top, k = Math.max(.2, Math.min(1, (hi - lo - up - dn) / a.height)), y = Math.max(lo + up, Math.min(t0, hi - dn - a.height * k));
    const side = (w) => Math.max(10, Math.min(z.width - w - 10, mine ? a.right - z.left - w : a.left - z.left)); if (faces) { faces.style.left = side(faces.offsetWidth) + 'px'; faces.style.top = y - up + 'px'; } acts.style.left = side(acts.offsetWidth) + 'px'; acts.style.top = Math.max(lo, Math.min(y + a.height * k + 10, hi - acts.offsetHeight)) + 'px';
    const to = 'translateY(' + (y - t0) + 'px) scale(' + k + ')'; g.style.transform = to; glide(g, { transform: 'scale(' + (held ? .97 : 1) + ')' }, { transform: to }, 420); if (!held) { const f = (faces || acts).querySelector('button'); if (f) f.focus({ preventScroll: true }); }
  }
  addEventListener('keydown', (e) => { if (!pop) return; if (e.key === 'Escape') { e.stopPropagation(); unpop(); } if (e.key === 'Tab') { e.stopPropagation(); tabIn(e, pop.el); } }, true);

  // ---------- writing ----------
  function replyTo(r) { editing = null; re = { id: r.id, role: r.role, x: gist(r).slice(0, 120) }; reUi(); R.input.focus(); }
  // Words not sent yet stay on this device, through a reload and through an edit of another message.
  const DRAFT = 'beside.draft.talk', kept = () => { try { return localStorage.getItem(DRAFT) || ''; } catch (e) { return ''; } }, keepW = (v) => { try { if (v) localStorage.setItem(DRAFT, v); else localStorage.removeItem(DRAFT); } catch (e) { /* private mode */ } };
  function editIt(r) { re = null; editing = r; R.input.value = r.m.x; grow(); reUi(); R.input.focus(); }
  function reUi() { R.re.hidden = !re && !editing; if (editing) R.re.replaceChildren(ico('draw', 18), h('span', {}, h('b', {}, 'Editing'), h('i', {}, editing.m.x)), x()); else if (re) R.re.replaceChildren(ico('reply', 18), h('span', {}, h('b', {}, re.role === U.role ? 'You' : first()), h('i', {}, re.x)), x()); function x() { return btn('tk-x0', 'x', 'Cancel', () => { if (editing) { R.input.value = kept(); grow(); } re = editing = null; reUi(); }); } }
  function filesUi() { R.files.hidden = !files.length; R.files.replaceChildren(...files.map((f, i) => h('span', {}, h('img', { src: (f.url = f.url || URL.createObjectURL(f)), alt: 'Photo to send' }), h('button', { type: 'button', 'aria-label': 'Take this photo out', onclick: () => { files.splice(i, 1); filesUi(); sendUi(); } }, ico('x', 14))))); }
  const sendUi = () => { const any = !!R.input.value.trim() || files.length > 0; R.send.hidden = !any; R.mic.hidden = any || !canRecord(); };
  function grow() { const i = R.input; i.style.height = 'auto'; i.style.height = Math.min(140, i.scrollHeight) + 'px'; sendUi(); }
  function typed() { grow(); if (!editing) keepW(R.input.value); const now = Date.now(); if (now - typedAt > 3000 && R.input.value) { typedAt = now; U.typing(true); } clearTimeout(typingT); typingT = setTimeout(() => { typedAt = 0; U.typing(false); }, 4000); }
  // One line of words, from here or from the house.
  function sendWords(x, o) { x = String(x || '').trim().slice(0, 4000); if (!x) return false; if (!U.role) { O.note('Open your Beside link on this device first.'); return false; } stuck = true; U.send({ t: 't', x, ...((o && o.re) ? { re: o.re } : {}) }); return true; }
  function sendPhotos(list, x, r) { stuck = true; const m = { t: 'p', x: x || undefined, ...(r ? { re: r } : {}) }; U.send(m, { files: list, tell: list.length > 1 ? 'Sent you ' + list.length + ' photos' : 'Sent you a photo', keep: { k: 'p', x: [...list] }, prep: () => U.preps.p(m, list) }); }
  function submit(e) {
    if (e) e.preventDefault(); const x = R.input.value.trim(), box = R.input.getBoundingClientRect(); clearTimeout(typingT); typedAt = 0; U.typing(false);
    const was = editing; if (editing) { const r = editing; editing = null; if (x && x !== r.m.x) U.edit(r.id, { ...r.m, x: x.slice(0, 4000) }).catch((q) => { O.note(q.message); if (!R.input.value && !editing) { editIt(r); R.input.value = x; grow(); } }); }
    else if (files.length) { sendPhotos(files, x.slice(0, 4000), re); files = []; filesUi(); } else { if (!sendWords(x, { re })) return; flying = { id: U.out[U.out.length - 1].id, x: box.left + 2, y: box.top + 2, t: Date.now() }; }
    if (!was) keepW(''); R.input.value = was ? kept() : ''; re = null; reUi(); grow(); stuck = true; draw(); R.input.focus();
  }
  // Six at a time, and only ones this device can open: anything left out is said now, not when it is sent.
  const opens = (f) => new Promise((ok) => { const i = new Image(); f.url = f.url || URL.createObjectURL(f); i.onload = () => ok(true); i.onerror = () => ok(false); i.src = f.url; });
  async function addFiles(l) {
    const all = [...l], pics = all.filter(isPic), fine = []; let bad = 0; if (all.length && !pics.length) return O.note('Only photos can go here.');
    for (const f of pics) { if (files.length + fine.length >= 6) break; if (await opens(f)) fine.push(f); else bad++; }
    const left = pics.length - fine.length - bad; files = files.concat(fine).slice(0, 6); filesUi(); sendUi(); if (files.length) R.input.focus();
    if (bad) O.note(bad === 1 ? 'One photo couldn’t be opened here, so it was left out.' : bad + ' photos couldn’t be opened here, so they were left out.'); else if (left > 0) O.note('Six photos at a time. Send these, then the rest.');
  }

  // ---------- voice notes ----------
  // Tap the microphone to record with both hands free, or hold it: letting go sends, sliding away throws it out.
  const canRecord = () => !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  let rec = null, recAsk = false; const hush = (v) => { if (window.BesideTunes) window.BesideTunes.hush(v); }; // a song from the record player stays out of a voice note
  // box: the row it shows in, when that is not the one in Messages.
  async function record(holding, box) {
    const F = box || R.form, there = () => (box ? box.getClientRects().length > 0 : shown);
    if (rec || recAsk) return; if (O.busy()) return O.note('End the call first, then record.');
    let s; recAsk = true; try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { return O.note('Beside needs the microphone for voice notes. Allow it, then try again.'); } finally { recAsk = false; }
    if (!there() || O.busy() || (holding && holding() === 'gone')) return s.getTracks().forEach((t) => t.stop()); // a call began meanwhile, or it was slid away already
    const y = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '', parts = [], mr = new MediaRecorder(s, { ...(y ? { mimeType: y } : {}), audioBitsPerSecond: 48000 });
    const time = h('b', {}, '0:00'), say = h('span', {}, ''), bin = btn('tk-x0', 'bin', 'Throw it away', () => stop(false)), go = h('button', { type: 'button', class: 'tk-send', 'aria-label': 'Send voice note', onclick: () => stop(true) }, ico('send', 18)), bar = h('div', { class: 'tk-rec', role: 'status' }, bin, h('i', { class: 'tk-dot', 'aria-hidden': 'true' }), time, say, go), len = () => (Date.now() - rec.at) / 1000;
    const free = () => { rec.held = false; F.classList.remove('hold'); bar.classList.remove('hold'); say.style.cssText = ''; say.textContent = 'Recording'; go.focus({ preventScroll: true }); };
    rec = { mr, s, box, at: Date.now(), parts, keep: false, held: !!(holding && holding() === 'on'), stop: (k) => stop(k), free, over: () => (len() < .6 ? free() : stop(true)), slide: (d) => { say.style.transform = 'translateX(' + -d * .8 + 'px)'; say.style.opacity = 1 - d / 130; } };
    hush(true); F.append(bar); F.classList.add('rec'); tick(); if (rec.held) { F.classList.add('hold'); bar.classList.add('hold'); say.replaceChildren(ico('chevl', 16), 'Slide to cancel'); } else free(); U.typing(true, 'voice');
    const tm = setInterval(() => { const n = len(); time.textContent = secs(n); if (Math.round(n) % 4 === 0) U.typing(true, 'voice'); if (n > 240) stop(true); }, 500);
    mr.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
    mr.onstop = async () => {
      clearInterval(tm); hush(false); s.getTracks().forEach((t) => t.stop()); bar.remove(); F.classList.remove('rec', 'hold'); U.typing(false); const q = rec; rec = null; const len = Math.round((Date.now() - q.at) / 100) / 10; if (!q.keep || len < .6 || !parts.length) return;
      const type = (mr.mimeType || y || 'audio/mp4').split(';')[0], blob = new Blob(parts, { type }), buf = await blob.arrayBuffer(), w = await peaks(buf.slice(0)), m = { t: 'v', s: len, w, y: type }; stuck = true;
      U.send(m, { tell: 'Sent you a voice note', files: [1], keep: { k: 'v', x: buf }, prep: () => U.preps.v(m, buf) });
    };
    mr.start(1000);
    function stop(keep) { if (!rec) return; rec.keep = keep; try { mr.stop(); } catch (e) { rec = null; } }
  }
  let heldAt = 0;
  function micHold(mic, box) {
    let g = null; mic.addEventListener('contextmenu', (e) => e.preventDefault()); mic.addEventListener('click', () => { if (Date.now() - heldAt > 500) record(null, box); });
    mic.addEventListener('pointerdown', (e) => { if (e.button || rec || recAsk) return; const q = g = { id: e.pointerId, x: e.clientX, on: false }; q.t = setTimeout(() => { if (g !== q) return; q.on = true; record(() => (q.gone ? 'gone' : g === q ? 'on' : ''), box); }, 230); });
    addEventListener('pointermove', (e) => { if (!g || e.pointerId !== g.id || !g.on) return; const d = Math.max(0, g.x - e.clientX), on = rec && rec.held; if (on) rec.slide(d); if (d > 110) { g.gone = true; heldAt = Date.now() + 3000; g = null; tick(); if (on) rec.stop(false); } });
    const up = (e) => { if (!g || e.pointerId !== g.id) { if (heldAt > Date.now()) heldAt = Date.now(); return; } const q = g; g = null; clearTimeout(q.t); if (!q.on) return; heldAt = Date.now(); if (rec && rec.held) { if (e.type === 'pointercancel') rec.free(); else rec.over(); } };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  async function peaks(buf) { try { const C = window.OfflineAudioContext || window.webkitOfflineAudioContext, c = new C(1, 44100, 44100), a = await new Promise((ok, no) => { const p = c.decodeAudioData(buf, ok, no); if (p && p.catch) p.catch(no); }), d = a.getChannelData(0), n = 40, out = []; let top = .01; for (let i = 0; i < n; i++) { let v = 0; const s = Math.floor(i * d.length / n), e = Math.floor((i + 1) * d.length / n); for (let k = s; k < e; k += 40) v = Math.max(v, Math.abs(d[k])); out.push(v); top = Math.max(top, v); } return out.map((v) => Math.round(v / top * 100) / 100); } catch (e) { return []; } }

  // ---------- later, photos full size ----------
  function lateUi() { const l = U.later; R.late.hidden = !l.length; if (!l.length) return; R.late.replaceChildren(ico('clock', 18), h('span', {}, l.length === 1 ? 'Goes at ' + clock(l[0].when, Z[O.who()]) + ' for ' + first() : l.length + ' messages waiting'), h('button', { type: 'button', onclick: lateSheet }, 'See')); }
  function lateSheet() { sheet('Waiting to go', h('div', { class: 'ush-list' }, U.later.map((q) => h('div', { class: 'ush-late' }, h('p', {}, gist({ m: q.m })), h('small', {}, dayWords2(q.when) + ' ' + clock(q.when, Z[O.who()]) + ' for ' + first() + ', ' + clock(q.when) + ' for you'), h('button', { type: 'button', class: 'btn sm', onclick: () => U.notLater(q.id).then(() => (U.later.length ? lateSheet() : closeSheet())).catch((e) => O.note(e.message)) }, 'Don’t send it'))))); }
  const dayWords2 = (t) => { const z = Z[O.who()], n = Date.now(); return dayKey(t, z) === dayKey(n, z) ? 'Today' : dayKey(t, z) === dayKey(n + 864e5, z) ? 'Tomorrow' : fmt(z, { weekday: 'long', day: 'numeric', month: 'long' }).format(t); };
  function laterSheet() {
    const z = Z[O.who()], x = h('textarea', { class: 'ush-area', rows: 3, placeholder: 'What should it say?', 'aria-label': 'Message', maxlength: 4000, 'data-first': true }); x.value = R.input.value;
    let when = nextAt(z, 7, 30); const opts = [['When they wake up', nextAt(z, 7, 30)], ['At their lunch', nextAt(z, 12, 30)], ['Tonight, their time', nextAt(z, 21, 0)]], say = h('small', { class: 'ush-when' });
    const pick = h('input', { type: 'datetime-local', 'aria-label': 'Or pick a time, on your clock' }), bs = opts.map(([l, t]) => h('button', { type: 'button', class: 'ush-chip', 'aria-pressed': String(t === when), onclick: (e) => { when = t; pick.value = ''; bs.forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); tell(); } }, l));
    const tell = () => { say.textContent = dayWords2(when) + ', ' + clock(when, z) + ' for ' + first() + ' and ' + clock(when) + ' for you'; }; tell();
    pick.onchange = () => { const t = new Date(pick.value).getTime(); if (t > Date.now()) { when = t; bs.forEach((b) => b.setAttribute('aria-pressed', 'false')); tell(); } };
    const go = h('button', { type: 'button', class: 'btn primary wide', onclick: async () => { const v = x.value.trim(); if (!v) return x.focus(); go.disabled = true; try { await U.sendLater({ t: 't', x: v }, when); if (!editing) { R.input.value = ''; keepW(''); } grow(); closeSheet(); O.note('It will go by itself.'); } catch (e) { go.disabled = false; O.note(e.message); } } }, 'Leave it to go then');
    sheet('Send it later', [x, h('div', { class: 'ush-chips' }, bs), h('label', { class: 'ush-pick' }, h('span', {}, 'Or pick a time'), pick), say, go]);
  }
  // A photo, full size. It grows out of the bubble it was pressed in and goes back there. Two fingers or a double tap make
  // it bigger, a swipe goes to the next one, and a pull down puts it away. at(k): where photo k stands in the thread.
  function viewer(ps, i, at) {
    let k = i, s = 1, x = 0, y = 0, g = null, tapT = 0, hid = null, shutting = false; const P = new Map(), GAP = 24;
    const thumb = (j) => { const t = at && at(j), m = t && t.isConnected && (t.matches('img') ? t : t.querySelector('img')); return m && m.getClientRects().length ? m : null; };
    const cells = ps.map((p, j) => h('div', { class: 'tk-full-i', style: 'left:calc(' + j + ' * (100% + ' + GAP + 'px))' })), strip = h('div', { class: 'tk-strip' }, cells), bg = h('i', { class: 'tk-full-bg' }), im = () => cells[k].firstChild;
    const size = (j) => { const m = cells[j] && cells[j].firstChild, w = m && (ps[j].w || m.naturalWidth), q = m && (ps[j].h || m.naturalHeight); if (!w || !q) return; const c = cells[j].getBoundingClientRect(), f = Math.min(c.width / w, c.height / q, 3); m.style.width = w * f + 'px'; m.style.height = q * f + 'px'; };
    const fill = (j) => { const c = cells[j]; if (!c || c.firstChild) return; const t = thumb(j), m = ps[j].src || (t && t.complete && !t.classList.contains('soft')) ? h('img', { src: ps[j].src || t.src, alt: 'Photo', draggable: 'false' }) : photo(ps[j]); m.addEventListener('load', () => size(j)); c.append(m); size(j); };
    const tell = () => { const m = im(); if (m) m.style.transform = x || y || s !== 1 ? 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')' : ''; }, slide = (d) => { strip.style.transform = 'translateX(calc(' + -k + ' * (100% + ' + GAP + 'px) + ' + (d || 0) + 'px))'; };
    const soft = (el, on) => { if (el) el.style.transition = on && !calm() ? 'transform .4s var(--spring)' : ''; }, hide = (m) => { if (hid) hid.style.visibility = ''; hid = m; if (hid) hid.style.visibility = 'hidden'; };
    const edges = () => { const m = im(), c = cells[k].getBoundingClientRect(); return m ? [Math.max(0, (m.offsetWidth * s - c.width) / 2), Math.max(0, (m.offsetHeight * s - c.height) / 2)] : [0, 0]; }, hold1 = (v, e) => (Math.abs(v) <= e ? v : Math.sign(v) * (e + (Math.abs(v) - e) * .35)), clampTo = (v, e) => Math.max(-e, Math.min(e, v));
    const rest = (nx, ny) => { s = Math.max(1, Math.min(4, s)); const [ex, ey] = edges(); x = s === 1 ? 0 : clampTo(nx == null ? x : nx, ex); y = s === 1 ? 0 : clampTo(ny == null ? y : ny, ey); soft(im(), 1); tell(); bg.style.transition = 'opacity .25s'; bg.style.opacity = ''; };
    const zoom = (to, px, py) => { const c = cells[k].getBoundingClientRect(), mx = px - c.left - c.width / 2, my = py - c.top - c.height / 2; x = mx - (mx - x) * to / s; y = my - (my - y) * to / s; s = to; rest(); };
    const go = (d) => { const j = Math.max(0, Math.min(ps.length - 1, k + d)); if (j !== k) { const m = im(); s = 1; x = y = 0; soft(m, 0); tell(); k = j; fill(k); fill(k - 1); fill(k + 1); hide(thumb(k)); } soft(strip, 1); slide(); prev.hidden = k === 0; nxt.hidden = k === ps.length - 1; };
    const prev = btn('tk-nav a', 'chevl', 'Back', () => go(-1)), nxt = btn('tk-nav b', 'chev', 'Next', () => go(1)), key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } if (e.key === 'Tab') { e.stopPropagation(); tabIn(e, v); } if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
    // Where the photo stands in the thread, as a move and a cut of the full one: the thread shows it cropped to its box.
    const small = () => { const t = thumb(k), m = im(); if (!t || !m || !m.offsetWidth) return null; const b = (t.closest('.tk-shot') || t).getBoundingClientRect(), c = cells[k].getBoundingClientRect(); if (b.bottom < 0 || b.top > innerHeight || !b.width) return null; const w = m.offsetWidth, q = m.offsetHeight, f = Math.max(b.width / w, b.height / q), cx = (w - b.width / f) / 2, cy = (q - b.height / f) / 2; return { transform: 'translate(' + (b.left + b.width / 2 - c.left - c.width / 2) + 'px,' + (b.top + b.height / 2 - c.top - c.height / 2) + 'px) scale(' + f + ')', clipPath: 'inset(' + cy + 'px ' + cx + 'px round ' + 18 / f + 'px)' }; }, whole = { clipPath: 'inset(0px 0px round 0px)' };
    function shut() {
      if (shutting) return; shutting = true; removeEventListener('keydown', key, true); removeEventListener('resize', sized); clearTimeout(tapT); const m = im(), to = small(), end = () => { hide(null); v.remove(); if (back && back.isConnected) back.focus({ preventScroll: true }); }; v.classList.add('off'); if (calm() || !m || !m.animate) return setTimeout(end, 60);
      soft(m, 0); const from = { transform: m.style.transform || 'none', ...whole }, a = to ? glide(m, from, to, 360, { fill: 'forwards' }) : m.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.92)' }], { duration: 200, fill: 'forwards' }); bg.animate([{ opacity: bg.style.opacity || 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }); a.onfinish = end; setTimeout(end, 500);
    }
    const save = btn('tk-nav s', 'upload', 'Save or share', async () => { try { const u = ps[k].src || (await U.url(ps[k])), b = await (await fetch(u)).blob(), f = new File([b], 'beside.jpg', { type: 'image/jpeg' }); if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f] }); else h('a', { href: u, download: 'beside.jpg' }).click(); } catch (e) { /* closed */ } });
    const back = document.activeElement, v = h('div', { class: 'tk-full', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo' }, bg, strip, prev, nxt, save, btn('tk-nav x', 'x', 'Close', shut)), sized = () => cells.forEach((c, j) => size(j));
    const mid = () => { const q = [...P.values()]; return q.length > 1 ? { x: (q[0].x + q[1].x) / 2, y: (q[0].y + q[1].y) / 2, d: Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y) || 1 } : { ...q[0], d: 1 }; };
    const begin = () => { const m = im(), q = m && new DOMMatrix(getComputedStyle(m).transform); if (q) { s = q.a || 1; x = q.e; y = q.f; } soft(m, 0); soft(strip, 0); tell(); g = { ...mid(), k: P.size > 1 ? 'pinch' : '', s, x0: x, y0: y, vx: 0, vy: 0, l: null }; };
    v.addEventListener('pointerdown', (e) => { if (e.button || shutting || e.target.closest('button') || P.size > 1) return; P.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { v.setPointerCapture(e.pointerId); } catch (x1) { /* gone already */ } const on = im() && im().contains(e.target); begin(); g.on = on; });
    v.addEventListener('pointermove', (e) => {
      const p = P.get(e.pointerId); if (!p || !g) return; const dt = Math.max(1, e.timeStamp - (g.lt || e.timeStamp - 16)); g.vx = g.vx * .3 + (e.clientX - p.x) / dt * .7; g.vy = g.vy * .3 + (e.clientY - p.y) / dt * .7; g.lt = e.timeStamp; p.x = e.clientX; p.y = e.clientY; const m = mid(), dx = m.x - g.x, dy = m.y - g.y;
      if (g.k === 'pinch') { const c = cells[k].getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2, t = g.s * m.d / g.d; s = t < 1 ? 1 - (1 - t) * .5 : t > 4 ? 4 + (t - 4) * .3 : t; x = m.x - cx - (g.x - cx - g.x0) * s / g.s; y = m.y - cy - (g.y - cy - g.y0) * s / g.s; return tell(); }
      if (!g.k) { if (Math.hypot(dx, dy) < 8) return; g.k = s > 1.02 ? 'pan' : Math.abs(dx) > Math.abs(dy) ? 'side' : 'down'; g.x = m.x; g.y = m.y; return; }
      if (g.k === 'pan') { const [ex, ey] = edges(); x = hold1(g.x0 + dx, ex); y = hold1(g.y0 + dy, ey); tell(); } else if (g.k === 'side') slide((k === 0 && dx > 0) || (k === ps.length - 1 && dx < 0) ? dx * .35 : dx); else { x = dx; y = dy; s = Math.max(.6, 1 - Math.abs(dy) / 1000); tell(); bg.style.transition = ''; bg.style.opacity = Math.max(.15, 1 - Math.abs(dy) / 380); v.classList.toggle('quiet', Math.abs(dy) > 12); }
    });
    const up = (e) => {
      if (!P.delete(e.pointerId) || !g) return; if (P.size) { const on = g.on; begin(); g.on = on; g.was = true; return; } const q = g, m = { x: e.clientX, y: e.clientY }, bad = e.type === 'pointercancel'; g = null; if (e.timeStamp - (q.lt || 0) > 90) q.vx = q.vy = 0; v.classList.remove('quiet');
      if (q.k === 'pinch') rest(); else if (q.k === 'pan') rest(x + q.vx * 140, y + q.vy * 140); else if (q.k === 'side') { const d = m.x - q.x; go(!bad && (Math.abs(d) > innerWidth * .3 || Math.abs(q.vx) > .35) && Math.sign(d) === (Math.sign(q.vx) || Math.sign(d)) ? (d < 0 ? 1 : -1) : 0); } else if (q.k === 'down') { if (!bad && (Math.abs(m.y - q.y) > 110 || Math.abs(q.vy) > .5)) shut(); else { s = 1; rest(); } }
      else if (!bad && !q.was) { if (!q.on) return shut(); if (tapT) { clearTimeout(tapT); tapT = 0; if (s > 1.02) { s = 1; rest(); } else zoom(2.5, m.x, m.y); } else tapT = setTimeout(() => { tapT = 0; v.classList.toggle('bare'); }, 270); }
    }; v.addEventListener('pointerup', up); v.addEventListener('pointercancel', up);
    // On a Mac: pinch on the trackpad, or two fingers to move a photo that is bigger than the window.
    let wT = 0, s0 = 1; const near = (t, e) => { const c = cells[k].getBoundingClientRect(), mx = e.clientX - c.left - c.width / 2, my = e.clientY - c.top - c.height / 2; t = Math.max(.8, Math.min(5, t)); x = mx - (mx - x) * t / s; y = my - (my - y) * t / s; s = t; };
    for (const n of ['gesturestart', 'gesturechange', 'gestureend']) v.addEventListener(n, (e) => { e.preventDefault(); if (P.size || shutting) return; if (n === 'gesturestart') s0 = s; else if (n === 'gestureend') return rest(); soft(im(), 0); near(s0 * e.scale, e); tell(); });
    v.addEventListener('wheel', (e) => { e.preventDefault(); if (shutting) return; if (e.ctrlKey) near(s * Math.exp(-e.deltaY * .01), e); else if (s > 1.02) { const [ex, ey] = edges(); x = clampTo(x - e.deltaX, ex); y = clampTo(y - e.deltaY, ey); } else return; soft(im(), 0); tell(); clearTimeout(wT); wT = setTimeout(() => rest(), 160); }, { passive: false });
    document.body.append(v); addEventListener('keydown', key, true); addEventListener('resize', sized); fill(k); slide(); go(0); soft(strip, 0); v.querySelector('.x').focus({ preventScroll: true }); fill(k - 1); fill(k + 1);
    const from = small(); if (from) { glide(im(), from, { transform: 'none', ...whole }, 400); hide(thumb(k)); } else if (!calm()) im().animate([{ opacity: 0, transform: 'scale(.94)' }, {}], { duration: 220, easing: 'ease-out' });
  }
  function plus() {
    unpop(); const it = (icon, label, fn) => h('button', { type: 'button', onclick: () => { unpop(); fn(); } }, h('span', {}, label), ico(icon, 20));
    const box = h('div', { class: 'tk-menu tk-acts tk-plusm' }, it('photo', 'Photos', async () => addFiles(await pickPhotos(true))), it('gift', 'Wrap a present', () => O.gift()), it('clock', 'Send later', laterSheet), it('draw', 'Draw something', () => O.draw()));
    popUp('', [box]); box.style.left = '12px'; box.style.bottom = R.foot.offsetHeight + 6 + 'px'; box.querySelector('button').focus({ preventScroll: true });
  }

  // ---------- the top ----------
  function status() {
    const them = U.role === 'host' ? 'guest' : 'host', p = O.place(), l = U.last[them];
    if (U.cut) return ['No connection'];
    if (theyType) return [theyType === 'voice' ? 'Recording a voice note' : 'Typing'];
    return [U.here[them] ? 'Here now' : l ? 'Here ' + ago(l) : p && p.late ? 'Asleep' : 'Not here yet', p ? ', ' + p.clock + ' there' : ''];
  }
  function head() { if (!R) return; R.name.textContent = first(); const s = status(); if (R.sub.textContent !== s.join('')) R.sub.replaceChildren(...s.map((x) => h('span', {}, x))); R.root.classList.toggle('there', !U.cut && !!U.here[U.role === 'host' ? 'guest' : 'host']); R.lock.lastChild.textContent = U.locked ? (O.sealed() ? 'Only the two of you can read this.' : 'Only the two of you can read this. Lock Beside in setup too, and only your own devices get in.') : 'Once ' + first() + ' has opened the new Beside, only the two of you can read these.'; }
  function cards() { if (!R) return; const c = O.card(); R.card.hidden = !c; if (c) R.card.replaceChildren(pic(c.pic, 40), h('span', {}, h('b', {}, c.title), h('small', {}, c.words)), h('button', { type: 'button', class: 'btn sm', onclick: c.go }, c.label), btn('tk-x0', 'x', 'Not now', () => { c.no(); cards(); })); }

  function mount(root, o) {
    O = o; const input = h('textarea', { rows: 1, placeholder: 'Message ' + o.them(), 'aria-label': 'Message', maxlength: 4000, enterkeyhint: 'send', autocapitalize: 'sentences' });
    R = { root, input, list: h('div', { class: 'tk-list', role: 'log', 'aria-label': 'Messages', tabindex: '0' }), re: h('div', { class: 'tk-re', hidden: true }), files: h('div', { class: 'tk-files', hidden: true }), late: h('div', { class: 'tk-late', hidden: true }), card: h('div', { class: 'tk-note', hidden: true }),
      name: h('b', {}), sub: h('small', { role: 'status' }), face: h('span', { class: 'tk-face', 'aria-hidden': 'true' }), send: h('button', { type: 'submit', class: 'tk-send', 'aria-label': 'Send', hidden: true }, ico('send', 18)), mic: btn('tk-ic tk-mic', 'mic', 'Record a voice note', () => {}),
      down: h('button', { type: 'button', class: 'tk-down', hidden: true, 'aria-label': 'Newest messages', onclick: () => { stuck = true; bottom(true); } }, ico('chevd', 20), h('b', { hidden: true })), more: h('button', { type: 'button', class: 'tk-more', onclick: () => older() }, 'Older messages'), typing: h('div', { class: 'tk-row f l' }, h('div', { class: 'tk-in' }, h('div', { class: 'tk-b tk-typing', 'aria-label': 'Typing' }, h('i'), h('i'), h('i')))), top: null, empty: null, newN: 0, live: false, miss: 0 };
    R.lock = h('p', { class: 'tk-lock' }, ico('lock', 16), h('span', {})); R.top = R.lock; R.empty = h('div', { class: 'tk-empty' }, pic('mugs', 132), h('b', {}, 'Say the first thing'), h('p', {}, 'Leave a message, a photo or your voice. It waits here until it is read.'));
    R.form = h('form', { class: 'tk-form', autocomplete: 'off', onsubmit: submit }, btn('tk-ic', 'plus', 'Photos, presents and more', plus), h('div', { class: 'tk-field' }, input, R.mic, R.send)); R.foot = h('div', { class: 'tk-foot' }, R.down, R.card, R.late, R.re, R.files, R.form);
    root.classList.add('talk'); root.replaceChildren(h('header', { class: 'tk-top' }, R.face, h('div', { class: 'tk-who' }, R.name, R.sub), btn('tk-ic', 'heart', 'Send a heart', (e) => { stuck = true; o.heart(e.currentTarget); }), btn('tk-ic', 'phone', 'Voice call', () => o.call('voice')), btn('tk-ic', 'video', 'Video call', () => o.call('video'))), R.list, R.foot);
    input.addEventListener('input', typed); input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer:coarse)').matches) submit(e); if (e.key === 'Escape' && (re || editing)) { e.preventDefault(); R.re.querySelector('button').click(); } if (e.key === 'ArrowUp' && !input.value) { const r = [...U.rows].reverse().find((q) => q.role === U.role && q.m && q.m.t === 't' && !q.del); if (r) { e.preventDefault(); editIt(r); } } });
    input.addEventListener('paste', (e) => { const f = [...((e.clipboardData || {}).files || [])]; if (f.some((q) => /^image\//.test(q.type))) { e.preventDefault(); addFiles(f); } });
    root.addEventListener('dragover', (e) => { if ([...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); root.classList.add('drop'); } }); root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop'); }); root.addEventListener('drop', (e) => { root.classList.remove('drop'); if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } });
    fingers(); micHold(R.mic);
    let mT = 0; R.list.addEventListener('scroll', () => { const L = R.list, d = L.scrollHeight - L.scrollTop - L.clientHeight; stuck = d < 60; if (stuck) R.miss = 0; downUi(); if (L.scrollTop < 240 && U.older && !mT) mT = setTimeout(() => { mT = 0; older(); }, 60); }, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(() => { if (stuck && shown) bottom(); }).observe(R.list);
    R.list.addEventListener('load', () => { if (stuck) bottom(); }, true); // a photo arrived and took its room
    input.value = kept(); sendUi();
  }
  const older = () => { R.grew = !stuck; return U.more().then(() => draw()).catch(() => {}); };
  U.on('rows', (ids, fresh) => { if (shown && fresh.some((r) => r.role !== U.role)) R && R.root.dispatchEvent(new CustomEvent('fresh')); const n = fresh.filter((r) => r.role !== U.role).length; if (n) theyType = ''; if (n && R && shown && !stuck) R.miss += n; draw(); }).on('state', draw).on('loaded', draw).on('locked', draw).on('later', draw).on('live', () => { if (U.live) again(); }).on('who', () => head()).on('hi', () => setTimeout(read, 300)).on('typing', (role, on, k) => { if (role === U.role) return; theyType = on ? k || 'text' : ''; clearTimeout(theyT); if (on) theyT = setTimeout(() => { theyType = ''; draw(); }, 6000); draw(); });
  setInterval(() => { if (shown) head(); }, 20000);
  // Words that couldn't be sent from a notification, back where they can be.
  function draft(x) { if (!R || !x) return; R.input.value = (R.input.value.trim() ? R.input.value.trim() + '\n' : '') + x; keepW(R.input.value); grow(); sendUi(); R.input.focus(); }
  // The row it was recording in is going away.
  function recEnd(box) { if (!rec || !!rec.box !== !!box) return; rec.stop(false); if (!O.busy()) O.note('The recording stopped when you left. It was not sent.'); }
  // Shown or not: read only counts while it is really on the screen.
  function show(v) { if (!R || shown === v) return; shown = v; if (v) { R.newN = U.unread() ? U.seen[U.role] || 0 : 0; stuck = true; R.live = false; R.miss = 0; render(); cards(); grow(); requestAnimationFrame(() => { if (!R) return; bottom(); R.live = true; read(); }); } else { unpop(); R.newN = 0; recEnd(false); if (O.busy()) sounds.forEach((a) => a.pause()); } }
  const read = () => { if (shown && document.visibilityState === 'visible' && document.hasFocus() !== false && !O.busy()) U.markSeen(); };
  U.on('rows', () => setTimeout(read, 400)); addEventListener('focus', () => setTimeout(read, 300)); document.addEventListener('visibilitychange', () => setTimeout(read, 300));

  window.BesideTalk = { ui: { h, ico, pic, btn, sheet, closeSheet, sheetOpen: () => sheetNow && sheetNow.title, shrink, upPhotos, photo, pickPhotos, viewer, clock, ago, nextAt, dayKey, Z, wordsEl }, mount, show, draw, sendWords, sendPhotos, gist, cards, typing: () => theyType, focus: () => R && R.input.focus(), face: (src) => { if (R) R.root.querySelectorAll('.tk-face').forEach((f) => f.replaceChildren(h('img', { src, alt: '' }))); }, isShown: () => shown, later: laterSheet, holdMic: micHold, canRecord, recording: () => !!rec || recAsk, recEnd, draft };
})();
