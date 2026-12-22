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
    if (e.key === 'Tab') { const f = [...sheetNow.el.querySelectorAll('button,input,textarea,select,a[href]')].filter((q) => !q.disabled && q.getClientRects().length); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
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
  U.preps.v = async (m, x) => { const b = await U.put(x); return { m: { ...m, b }, b: [b.id] }; };
  const upPhotos = async (files) => { const p = []; for (const f of files) { const s = await shrink(f), r = await U.put(s.bytes); p.push({ ...r, w: s.w, h: s.h, th: s.th }); } return p; };
  const CLEAR = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', wants = new Set(); let wantT = 0;
  function photo(p, alt, cls) {
    const i = h('img', { class: ((cls || '') + ' soft').trim(), alt: alt || 'Photo', width: p.w, height: p.h, draggable: 'false', src: p.th || CLEAR });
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
    if (r.shut || !m) return [h('div', { class: 'tk-shut' }, pic('lock', 40), h('span', {}, h('b', {}, (r.many > 1 ? r.many + ' messages are' : 'A message is') + ' still locked here'), h('small', {}, 'Open Beside once on another device of yours, and ' + (r.many > 1 ? 'they open.' : 'it opens.'))))];
    const quote = m.re && h('button', { type: 'button', class: 'tk-q', onclick: () => jump(m.re.id) }, h('b', {}, m.re.role === mineRole() ? 'You' : first()), h('span', {}, m.re.x));
    if (m.t === 'heart') return [h('div', { class: 'tk-heart' }, pic('heart', 58), m.photo && h('img', { src: m.photo, alt: 'Photo sent with a heart', loading: 'lazy', class: 'tk-hp', onclick: () => viewer([{ src: m.photo }], 0) }), m.x && h('em', {}, m.x))];
    if (m.t === 'h') return [h('div', { class: 'tk-left' }, pic('hug', 44), h('span', {}, (mine ? 'You left a ' : first() + ' left you a ') + 'hug'))];
    if (m.t === 'c') return [h('div', { class: 'tk-left tk-call' + (m.miss ? ' miss' : '') }, ico('video', 20), h('span', {}, m.miss ? (mine ? 'You rang. No answer.' : first() + ' rang') : 'You were together for ' + long(m.s)), m.miss && !mine && h('button', { type: 'button', class: 'tk-back', onclick: () => O.call() }, 'Ring back'))];
    if (m.t === 'q') return [h('div', { class: 'tk-card' }, h('small', {}, pic('ask', 28), 'Question of the day'), h('b', {}, m.q), ['host', 'guest'].map((w) => h('p', {}, h('i', {}, w === mineRole() ? 'You' : first()), h('span', {}, (m.a && m.a[w]) || ''))))];
    if (m.t === 'g') {
      const open = (r.opened || []).some((w) => w !== r.role);
      if (!open) return [h('button', { type: 'button', class: 'tk-gift', onclick: () => (mine ? O.note(first() + ' hasn’t opened it yet.') : O.unwrap(r)) }, pic('gift' + ((m.c || 0) % 5 || ''), 104), h('b', {}, mine ? 'Your present' : 'A present for you'), h('small', {}, mine ? 'Not opened yet' : 'Tap to open it'))];
      return [h('div', { class: 'tk-card tk-opened' }, h('small', {}, ico('gift', 16), mine ? 'Your present, opened' : 'A present from ' + first()), m.p && m.p.length ? h('button', { type: 'button', class: 'tk-shot', onclick: () => viewer(m.p, 0) }, photo(m.p[0])) : null, m.x && h('p', { class: 'tk-gw' }, m.x))];
    }
    const out = [];
    if (m.t === 'v') out.push(h('div', { class: 'tk-b' }, quote, voice(m)));
    if (m.t === 'p') { const ps = m.p || (r.files || []).map((f) => ({ src: (f.url = f.url || URL.createObjectURL(f)) })); out.push(h('div', { class: 'tk-ph n' + Math.min(4, ps.length) }, ps.map((p, i) => h('button', { type: 'button', class: 'tk-shot', 'aria-label': 'Open photo', onclick: () => viewer(ps, i), style: ps.length === 1 && p.w ? 'aspect-ratio:' + clampR(p.w / p.h) : '' }, p.src ? h('img', { src: p.src, alt: 'Photo' }) : photo(p))))); }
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
  let drawT = 0;
  const draw = () => { if (!drawT) drawT = requestAnimationFrame(() => { drawT = 0; if (R) render(); }); };
  function render() {
    if (!R || !shown) return;
    const L = R.list, keepBottom = stuck, was = L.scrollHeight - L.scrollTop, all = items(), kids = [], next = new Map(), seen = U.seen, them = U.role === 'host' ? 'guest' : 'host';
    let prev = null, lastMine = null; for (const r of all) if (r.role === U.role && !r.heart && !r.del) lastMine = r;
    const newAt = R.newN && all.find((r) => r.n > R.newN && r.role !== U.role);
    if (U.older) kids.push(R.more); else if (all.length || U.loaded) kids.push(R.top);
    all.forEach((r, i) => {
      const nx = all[i + 1], gap = !prev || r.at - prev.at > 45 * 60000 || dayKey(prev.at) !== dayKey(r.at), mine = r.role === U.role;
      if (r === newAt && prev) kids.push(cached('new', 'new', () => h('div', { class: 'tk-new' }, 'New')));
      if (gap) { const k = 'd' + Math.floor(r.at / 60000); kids.push(cached(k, k + dayWords(r.at), () => h('div', { class: 'tk-day' }, h('b', {}, dayWords(r.at)), ' ' + clock(r.at)))); }
      const f = gap || !prev || prev.role !== r.role || r.at - prev.at > 180000, l = !nx || nx.role !== r.role || nx.at - r.at > 180000, open = (r.opened || []).length;
      const st = r === lastMine ? (r.state === 'failed' ? 'Not sent. ' + (r.why || '') : r.state === 'waiting' ? 'Waiting for the internet' : r.state ? 'Sending' : (seen[them] || 0) >= r.n ? 'Read' : (U.got[them] || 0) >= r.n ? 'Delivered' : 'Sent') : r.state === 'failed' ? 'Not sent' : '';
      const sig = [r.e, r.state, f, l, st, JSON.stringify(r.rx), open, r.many, r.m && r.m.p && r.m.p.length].join('|');
      kids.push(cached(r.id, sig, () => {
        const row = h('div', { class: 'tk-row' + (mine ? ' mine' : '') + (f ? ' f' : '') + (l ? ' l' : '') + (r.heart || r.shut || (r.m && /^(c|h)$/.test(r.m.t)) ? ' soft' : ''), 'data-id': r.id }, h('div', { class: 'tk-in' }, body(r), rxEl(r)), st && h('small', { class: 'tk-st' + (r.state === 'failed' ? ' bad' : '') }, st, r.state === 'failed' && [h('button', { type: 'button', onclick: () => U.retry(r.id) }, 'Try again'), h('button', { type: 'button', onclick: () => U.drop(r.id) }, 'Remove')]));
        if (!r.shut) hold(row, r); return row;
      }));
      prev = r;
    });
    if (theyType) kids.push(R.typing);
    nodes = next; if (!all.length && U.loaded) kids.push(R.empty);
    // only what changed is touched, so nothing flickers and a voice note keeps playing
    let at = L.firstChild; for (const k of kids) { if (k === at) at = at.nextSibling; else L.insertBefore(k, at); } while (at) { const n = at.nextSibling; at.remove(); at = n; }
    if (keepBottom) bottom(); else if (R.grew) { L.scrollTop = L.scrollHeight - was; R.grew = false; }
    head(); lateUi();
    function cached(id, sig, make) { const c = nodes.get(id); const n = c && c.sig === sig ? c : { sig, el: make() }; if (!c && R.live && !/^d|^new/.test(id)) n.el.classList.add('pop'); next.set(id, n); return n.el; }
  }
  const bottom = () => { R.list.scrollTop = R.list.scrollHeight; R.down.hidden = true; };
  function rxEl(r) { const v = Object.values(r.rx || {}); return v.length ? h('span', { class: 'tk-rx', 'aria-label': 'Reactions: ' + v.join(' ') }, [...new Set(v)].join(''), v.length > 1 && new Set(v).size === 1 ? h('i', {}, '2') : null) : null; }
  function jump(id) { const n = R.list.querySelector('[data-id="' + CSS.escape(id) + '"]'); if (!n) return O.note('That one is further back. Scroll up to load it.'); n.scrollIntoView({ block: 'center', behavior: 'smooth' }); n.classList.remove('flash'); void n.offsetWidth; n.classList.add('flash'); }

  // Press and hold (or right-click, or the dots on a computer): reactions, reply, copy, edit, delete. Twice quickly: a heart.
  const RX = ['❤️', '😂', '🥺', '😮', '👍', '🔥'];
  function hold(row, r) {
    if (r.del || r.state) return; const b = row.querySelector('.tk-in'); let t = 0, x0 = 0, y0 = 0, dx = 0, tapAt = 0;
    const can = !r.heart && r.m && !r.shut;
    b.addEventListener('contextmenu', (e) => { if (window.getSelection && String(getSelection())) return; e.preventDefault(); menu(row, r); });
    b.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; t = setTimeout(() => { t = 0; if (navigator.vibrate) navigator.vibrate(8); menu(row, r); }, 420); }, { passive: true });
    b.addEventListener('touchmove', (e) => { const X = e.touches[0].clientX - x0, Y = e.touches[0].clientY - y0; if (Math.abs(X) + Math.abs(Y) > 9) { clearTimeout(t); t = 0; } if (can && X > 12 && Math.abs(Y) < 24) { dx = Math.min(70, X); b.style.transform = 'translateX(' + dx * .7 + 'px)'; } }, { passive: true });
    b.addEventListener('touchend', () => { clearTimeout(t); b.style.transform = ''; if (dx > 56) replyTo(r); dx = 0; });
    b.addEventListener('touchcancel', () => { clearTimeout(t); b.style.transform = ''; dx = 0; });
    b.addEventListener('click', (e) => { if (!can || e.target.closest('button,a,.tk-wave')) return; if (e.timeStamp - tapAt < 320) { tapAt = 0; react(r, (r.rx || {})[U.role] === '❤️' ? '' : '❤️'); } else tapAt = e.timeStamp; });
    row.append(h('button', { type: 'button', class: 'tk-dots', 'aria-label': 'React, reply and more', onclick: () => menu(row, r) }, ico('smile', 18)));
  }
  const react = (r, e) => { if (r.heart) return; r.rx = { ...(r.rx || {}) }; if (e) r.rx[U.role] = e; else delete r.rx[U.role]; draw(); U.react(r.id, e, 'Reacted to your message').catch((x) => O.note(x.message)); };
  let pop = null, popDown = false; // it closes only for a tap that began on it, not for the finger lifting after the hold
  const unpop = () => { if (pop) { pop.remove(); pop = null; } document.querySelectorAll('.tk-row.held').forEach((n) => n.classList.remove('held')); };
  function menu(row, r) {
    unpop(); const mine = r.role === U.role, m = r.m || {}, act = (icon, label, fn, cls) => h('button', { type: 'button', class: cls || '', onclick: () => { unpop(); fn(); } }, h('span', {}, label), ico(icon, 20));
    const box = h('div', { class: 'tk-menu', role: 'dialog', 'aria-label': 'Message' }, !r.heart && !r.shut && h('div', { class: 'tk-rxs' }, RX.map((e) => h('button', { type: 'button', 'aria-label': 'React ' + e, 'aria-pressed': String((r.rx || {})[U.role] === e), onclick: () => { unpop(); react(r, (r.rx || {})[U.role] === e ? '' : e); } }, e))),
      h('div', { class: 'tk-acts' }, !r.heart && !r.shut && act('reply', 'Reply', () => replyTo(r)), m.x && act('copy', 'Copy', () => navigator.clipboard && navigator.clipboard.writeText(m.x).then(() => O.note('Copied'))), mine && m.t === 't' && act('draw', 'Edit', () => editIt(r)), m.p && m.p.length ? act('photo', 'Put it in a frame', () => O.frame(m.p[0])) : null, mine && !r.heart && h('button', { type: 'button', class: 'bad', onclick: (e) => { const b = e.currentTarget; if (b.dataset.sure) { unpop(); U.del(r.id).catch((x) => O.note(x.message)); } else { b.dataset.sure = '1'; b.firstChild.textContent = 'Tap again to delete it'; } } }, h('span', {}, 'Delete for both'), ico('bin', 20)), h('small', {}, dayWords(r.at) + ', ' + clock(r.at) + ' for you, ' + clock(r.at, Z[O.who()]) + ' for ' + first() + (r.plain ? '. Sent before the lock was on.' : ''))));
    pop = h('div', { class: 'tk-pop', onpointerdown: () => { popDown = true; }, onclick: (e) => { if (e.target === pop && popDown) unpop(); } }, box); popDown = false; R.root.append(pop); row.classList.add('held');
    const a = row.querySelector('.tk-in').getBoundingClientRect(), z = R.root.getBoundingClientRect(), W = box.offsetWidth, H = box.offsetHeight, end = R.foot.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(R.foot).paddingBottom) || 0), y = a.bottom + 8 + H < end ? a.bottom + 8 - z.top : Math.max(8, a.top - z.top - H - 8);
    box.style.top = y + 'px'; box.style.left = Math.max(10, Math.min(z.width - W - 10, mine ? a.right - z.left - W : a.left - z.left)) + 'px'; const f = box.querySelector('button'); if (f) f.focus({ preventScroll: true });
  }
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop) { e.stopPropagation(); unpop(); } }, true);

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
    if (e) e.preventDefault(); const x = R.input.value.trim(); clearTimeout(typingT); typedAt = 0; U.typing(false);
    const was = editing; if (editing) { const r = editing; editing = null; if (x && x !== r.m.x) U.edit(r.id, { ...r.m, x: x.slice(0, 4000) }).catch((q) => { O.note(q.message); if (!R.input.value && !editing) { editIt(r); R.input.value = x; grow(); } }); }
    else if (files.length) { sendPhotos(files, x.slice(0, 4000), re); files = []; filesUi(); } else if (!sendWords(x, { re })) return;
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
  const canRecord = () => !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  let rec = null, recAsk = false; const hush = (v) => { if (window.BesideTunes) window.BesideTunes.hush(v); }; // a song from the record player stays out of a voice note
  async function record() {
    if (rec || recAsk) return; if (O.busy()) return O.note('End the call first, then record.');
    let s; recAsk = true; try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { return O.note('Beside needs the microphone for voice notes. Allow it, then try again.'); } finally { recAsk = false; }
    if (!shown || O.busy()) return s.getTracks().forEach((t) => t.stop()); // a call began meanwhile
    const y = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '', parts = [], mr = new MediaRecorder(s, { ...(y ? { mimeType: y } : {}), audioBitsPerSecond: 48000 });
    rec = { mr, s, at: Date.now(), parts, keep: false, stop: (k) => stop(k) }; hush(true); const time = h('b', {}, '0:00'), bar = h('div', { class: 'tk-rec', role: 'status' }, btn('tk-x0', 'bin', 'Throw it away', () => stop(false)), h('i', { class: 'tk-dot', 'aria-hidden': 'true' }), time, h('span', {}, 'Recording'), h('button', { type: 'button', class: 'tk-send', 'aria-label': 'Send voice note', onclick: () => stop(true) }, ico('send', 20)));
    R.form.hidden = true; R.form.after(bar); U.typing(true, 'voice'); bar.lastChild.focus();
    const tm = setInterval(() => { const n = (Date.now() - rec.at) / 1000; time.textContent = secs(n); if (Math.round(n) % 4 === 0) U.typing(true, 'voice'); if (n > 240) stop(true); }, 500);
    mr.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
    mr.onstop = async () => {
      clearInterval(tm); hush(false); s.getTracks().forEach((t) => t.stop()); bar.remove(); R.form.hidden = false; U.typing(false); const q = rec; rec = null; const len = Math.round((Date.now() - q.at) / 100) / 10; if (!q.keep || len < .6 || !parts.length) return;
      const type = (mr.mimeType || y || 'audio/mp4').split(';')[0], blob = new Blob(parts, { type }), buf = await blob.arrayBuffer(), w = await peaks(buf.slice(0)), m = { t: 'v', s: len, w, y: type }; stuck = true;
      U.send(m, { tell: 'Sent you a voice note', files: [1], keep: { k: 'v', x: buf }, prep: () => U.preps.v(m, buf) });
    };
    mr.start(1000);
    function stop(keep) { if (!rec) return; rec.keep = keep; try { mr.stop(); } catch (e) { rec = null; } }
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
  function viewer(ps, i) {
    let k = i; const im = h('div', { class: 'tk-full-i' }), show = () => { const p = ps[k]; im.replaceChildren(p.src ? h('img', { src: p.src, alt: 'Photo' }) : photo(p)); prev.hidden = k === 0; nxt.hidden = k === ps.length - 1; }, go = (d) => { k = Math.max(0, Math.min(ps.length - 1, k + d)); show(); };
    const prev = btn('tk-nav a', 'chevl', 'Back', () => go(-1)), nxt = btn('tk-nav b', 'chev', 'Next', () => go(1)), shut = () => { v.remove(); removeEventListener('keydown', key, true); }, key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
    const save = btn('tk-nav s', 'upload', 'Save or share', async () => { try { const u = ps[k].src || (await U.url(ps[k])), b = await (await fetch(u)).blob(), f = new File([b], 'beside.jpg', { type: 'image/jpeg' }); if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f] }); else h('a', { href: u, download: 'beside.jpg' }).click(); } catch (e) { /* closed */ } });
    const v = h('div', { class: 'tk-full', role: 'dialog', 'aria-label': 'Photo', onclick: (e) => { if (e.target === v || e.target === im) shut(); } }, im, prev, nxt, save, btn('tk-nav x', 'x', 'Close', shut)); let x0 = 0; im.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true }); im.addEventListener('touchend', (e) => { const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 50) go(d < 0 ? 1 : -1); }, { passive: true });
    document.body.append(v); addEventListener('keydown', key, true); show(); v.querySelector('.x').focus();
  }
  function plus() {
    unpop(); const it = (icon, label, fn) => h('button', { type: 'button', onclick: () => { unpop(); fn(); } }, h('span', {}, label), ico(icon, 20));
    const box = h('div', { class: 'tk-menu tk-plusm', role: 'dialog', 'aria-label': 'Send' }, h('div', { class: 'tk-acts' }, it('photo', 'Photos', async () => addFiles(await pickPhotos(true))), it('gift', 'Wrap a present', () => O.gift()), it('clock', 'Send later', laterSheet), it('draw', 'Draw something', () => O.draw())));
    pop = h('div', { class: 'tk-pop', onclick: (e) => { if (e.target === pop) unpop(); } }, box); R.root.append(pop); box.style.left = '12px'; box.style.bottom = R.foot.offsetHeight + 6 + 'px'; box.querySelector('button').focus({ preventScroll: true });
  }

  // ---------- the top ----------
  function status() {
    const them = U.role === 'host' ? 'guest' : 'host', p = O.place(), there = p ? p.clock + ' there' : '';
    if (U.cut) return 'No connection';
    if (theyType) return theyType === 'voice' ? 'Recording a voice note' : 'Typing';
    if (U.here[them]) return 'Here now' + (there ? ', ' + there : ''); const l = U.last[them]; return (l ? 'Last here ' + ago(l) : p && p.late ? 'Asleep' : 'Not here yet') + (there ? ', ' + there : '');
  }
  function head() { if (!R) return; R.name.textContent = first(); const s = status(); if (R.sub.textContent !== s) R.sub.textContent = s; R.root.classList.toggle('there', !U.cut && !!U.here[U.role === 'host' ? 'guest' : 'host']); R.lock.lastChild.textContent = U.locked ? (O.sealed() ? 'Only the two of you can read this.' : 'Only the two of you can read this. Lock Beside in setup too, and only your own devices get in.') : 'Once ' + first() + ' has opened the new Beside, only the two of you can read these.'; }
  function cards() { if (!R) return; const c = O.card(); R.card.hidden = !c; if (c) R.card.replaceChildren(pic(c.pic, 40), h('span', {}, h('b', {}, c.title), h('small', {}, c.words)), h('button', { type: 'button', class: 'btn sm', onclick: c.go }, c.label), btn('tk-x0', 'x', 'Not now', () => { c.no(); cards(); })); }

  function mount(root, o) {
    O = o; const input = h('textarea', { rows: 1, placeholder: 'Message ' + o.them(), 'aria-label': 'Message', maxlength: 4000, enterkeyhint: 'send', autocapitalize: 'sentences' });
    R = { root, input, list: h('div', { class: 'tk-list', role: 'log', 'aria-label': 'Messages', tabindex: '0' }), re: h('div', { class: 'tk-re', hidden: true }), files: h('div', { class: 'tk-files', hidden: true }), late: h('div', { class: 'tk-late', hidden: true }), card: h('div', { class: 'tk-note', hidden: true }),
      name: h('b', {}), sub: h('small', { role: 'status' }), face: h('span', { class: 'tk-face', 'aria-hidden': 'true' }), send: h('button', { type: 'submit', class: 'tk-send', 'aria-label': 'Send', hidden: true }, ico('send', 20)), mic: btn('tk-ic', 'mic', 'Record a voice note', record),
      down: h('button', { type: 'button', class: 'tk-down', hidden: true, 'aria-label': 'Newest messages', onclick: () => { stuck = true; bottom(); } }, ico('chevd', 20)), more: h('button', { type: 'button', class: 'tk-more', onclick: () => older() }, 'Older messages'), typing: h('div', { class: 'tk-row f l' }, h('div', { class: 'tk-in' }, h('div', { class: 'tk-b tk-typing', 'aria-label': 'Typing' }, h('i'), h('i'), h('i')))), top: null, empty: null, newN: 0, live: false };
    R.lock = h('p', { class: 'tk-lock' }, ico('lock', 16), h('span', {})); R.top = R.lock; R.empty = h('div', { class: 'tk-empty' }, pic('mugs', 132), h('b', {}, 'Say the first thing'), h('p', {}, 'Leave a message, a photo or your voice. It waits here until it is read.'));
    R.form = h('form', { class: 'tk-form', autocomplete: 'off', onsubmit: submit }, btn('tk-ic', 'plus', 'Photos, presents and more', plus), h('div', { class: 'tk-field' }, input), R.mic, R.send); R.foot = h('div', { class: 'tk-foot' }, R.down, R.card, R.late, R.re, R.files, R.form);
    root.classList.add('talk'); root.replaceChildren(h('header', { class: 'tk-top' }, R.face, h('div', { class: 'tk-who' }, R.name, R.sub), btn('tk-ic', 'heart', 'Send a heart', (e) => { stuck = true; o.heart(e.currentTarget); }), btn('tk-ic', 'video', 'Ring ' + o.them(), () => o.call())), R.list, R.foot);
    input.addEventListener('input', typed); input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer:coarse)').matches) submit(e); if (e.key === 'Escape' && (re || editing)) { e.preventDefault(); R.re.querySelector('button').click(); } if (e.key === 'ArrowUp' && !input.value) { const r = [...U.rows].reverse().find((q) => q.role === U.role && q.m && q.m.t === 't' && !q.del); if (r) { e.preventDefault(); editIt(r); } } });
    input.addEventListener('paste', (e) => { const f = [...((e.clipboardData || {}).files || [])]; if (f.some((q) => /^image\//.test(q.type))) { e.preventDefault(); addFiles(f); } });
    root.addEventListener('dragover', (e) => { if ([...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); root.classList.add('drop'); } }); root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop'); }); root.addEventListener('drop', (e) => { root.classList.remove('drop'); if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } });
    let mT = 0; R.list.addEventListener('scroll', () => { const L = R.list, d = L.scrollHeight - L.scrollTop - L.clientHeight; stuck = d < 60; if (stuck) R.down.hidden = true; else if (d > 500) R.down.hidden = false; if (L.scrollTop < 240 && U.older && !mT) mT = setTimeout(() => { mT = 0; older(); }, 60); }, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(() => { if (stuck && shown) bottom(); }).observe(R.list);
    R.list.addEventListener('load', () => { if (stuck) bottom(); }, true); // a photo arrived and took its room
    input.value = kept(); sendUi();
  }
  const older = () => { R.grew = !stuck; return U.more().then(() => draw()).catch(() => {}); };
  U.on('rows', (ids, fresh) => { if (shown && fresh.some((r) => r.role !== U.role)) R && R.root.dispatchEvent(new CustomEvent('fresh')); if (fresh.some((r) => r.role !== U.role)) { theyType = ''; } draw(); }).on('state', draw).on('loaded', draw).on('locked', draw).on('later', draw).on('live', () => { if (U.live) again(); }).on('who', () => head()).on('hi', () => setTimeout(read, 300)).on('typing', (role, on, k) => { if (role === U.role) return; theyType = on ? k || 'text' : ''; clearTimeout(theyT); if (on) theyT = setTimeout(() => { theyType = ''; draw(); }, 6000); draw(); });
  setInterval(() => { if (shown) head(); }, 20000);
  // Shown or not: read only counts while it is really on the screen.
  function show(v) { if (!R || shown === v) return; shown = v; if (v) { R.newN = U.unread() ? U.seen[U.role] || 0 : 0; stuck = true; R.live = false; render(); cards(); grow(); requestAnimationFrame(() => { if (!R) return; bottom(); R.live = true; read(); }); } else { unpop(); R.newN = 0; if (O.busy()) { if (rec) rec.stop(false); sounds.forEach((a) => a.pause()); } } }
  const read = () => { if (shown && document.visibilityState === 'visible' && document.hasFocus() !== false && !O.busy()) U.markSeen(); };
  U.on('rows', () => setTimeout(read, 400)); addEventListener('focus', () => setTimeout(read, 300)); document.addEventListener('visibilitychange', () => setTimeout(read, 300));

  window.BesideTalk = { ui: { h, ico, pic, btn, sheet, closeSheet, sheetOpen: () => sheetNow && sheetNow.title, shrink, upPhotos, photo, pickPhotos, viewer, clock, ago, nextAt, dayKey, Z, wordsEl }, mount, show, draw, sendWords, sendPhotos, gist, cards, typing: () => theyType, focus: () => R && R.input.focus(), face: (src) => { if (R) R.root.querySelectorAll('.tk-face').forEach((f) => f.replaceChildren(h('img', { src, alt: '' }))); }, isShown: () => shown, later: laterSheet };
})();
