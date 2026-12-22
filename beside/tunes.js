/* The record player's real records: any song that is on YouTube, at the same second in both homes.
   Mo, 21 Dec 2026: "connect us to apple music so we can listen to what is being played by the other person"; and 22 Dec:
   "if not apple music then youtube or spotify or whatever, just figure it out". YouTube needs nothing from either of
   them. What is on lives in one shared thing (music): which song, and the moment it began. Every device works out from
   that where the song is now, so whoever comes in later lands in the middle of it, and nothing has to be sent.
   The picture stays in sight while a song plays, as YouTube asks of everyone who plays its videos on a page. */
(() => {
  'use strict';
  if (window.BesideTunes) return;
  const U = window.BesideUs, T = window.BesideTalk, { h, ico, btn } = T.ui;
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  const ID = /^[\w-]{11}$/, LINK = /(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})/, LIST = /youtube\.com\/[^\s]*[?&]list=([\w-]{12,60})/;
  let O = null, P = null, shut = '', off = false, hushed = false, live = null, waitT = 0; // shut: the song that won't play on this device. off: no music here until it is asked for, or the music ends
  const key = (m) => (m ? m.y + m.at : '');

  // ---------- what is on ----------
  const now = () => { const m = U.get('music'); return m && typeof m.y === 'string' && ID.test(m.y) ? m : null; };
  // On, and not something left running long after both of them went.
  const on = () => { const m = now(); return m && m.on && U.now() - m.at < ((m.d || 1200) + 45) * 1000 ? m : null; };
  const at = (m) => Math.max(0, m.on ? (U.now() - m.at) / 1000 : m.s || 0);
  const ver = () => (U.things.music || { e: 0 }).e;
  const song = (s) => ({ y: s.y, t: String(s.t || '').slice(0, 140), c: String(s.c || '').slice(0, 80), ...(s.d ? { d: Math.round(s.d) } : {}) });
  // Titles as people say them, without what the video was labelled.
  const tidy = (t) => String(t || '').replace(/\s*[([][^)\]]*\b(official|video|audio|lyrics?|visuali[sz]er|remaster(ed)?|4k|hd|hq|m\/?v)\b[^)\]]*[)\]]/gi, '').replace(/\s*[|｜].*$/, '').trim() || String(t || ''), who = (c) => String(c || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/, '').trim();

  const tellT = () => { const n = +(get('beside.put') || 0); set('beside.put', String(U.now())); return U.now() - n < 36e5 ? '' : 'Put a song on at home'; };
  async function put(s, q) {
    const m = now(); shut = ''; off = false; const d = { on: true, ...song(s), at: Math.round(U.now() + 700), by: O.role, q: q || (m && m.q) || [], ...(m && m.r ? { r: 1 } : {}) };
    await U.thing('music', d, { tell: tellT() }); keep(s, true);
  }
  // Change what is on only if nobody else has since: both devices reach the end of a song at the same time.
  async function change(f) { for (let i = 0; i < 4; i++) { const m = now(), d = f(m); if (!d) return false; if (await U.thing('music', d, { was: ver() })) return true; await new Promise((r) => setTimeout(r, 80 + Math.random() * 200)); } return false; }
  const pause = () => change((m) => m && m.on && { ...m, on: false, s: Math.round(at(m) * 10) / 10 });
  const play = () => { shut = ''; off = false; return change((m) => m && !m.on && { ...m, on: true, at: Math.round(U.now() - (m.s || 0) * 1000 + 300) }); };
  const line = (s) => change((m) => (m ? { ...m, q: [...(m.q || []), ...(Array.isArray(s) ? s : [s]).map(song)].slice(0, 60) } : null));
  let going = '';
  async function next(y) { // after the song y: the next in line, or one of their records, or silence
    const m = now(); if (!m || m.y !== y || going === key(m)) return; going = key(m); const q = (m.q || []).slice(); let s = q.shift(); if (!s && m.r) { const r = records().filter((x) => x.y !== y).sort((a, b) => a.l - b.l); s = r[Math.floor(Math.random() * Math.min(r.length, Math.max(3, r.length / 2)))]; }
    const d = s ? { on: true, ...song(s), at: Math.round(U.now() + 700), by: m.by, q, ...(m.r ? { r: 1 } : {}) } : { ...m, on: false, s: 0, q: [], over: 1 };
    try { if (await U.thing('music', d, { was: ver() }) && s) keep(s); } catch (e) { going = ''; }
  }

  // ---------- their records: everything either of them has put on ----------
  const records = () => U.list('rec').map((r) => ({ y: r.id, ...r.d })).filter((r) => ID.test(r.y)).sort((a, b) => (b.l || 0) - (a.l || 0));
  function keep(s, mine) {
    const k = 'rec:' + s.y, r = U.get(k); U.thing(k, { ...song({ ...r, ...s, t: s.t || (r && r.t), c: s.c || (r && r.c) }), by: (r && r.by) || (mine ? O.role : s.by || O.role), n: ((r && r.n) || 0) + 1, l: U.now(), ...(r && r.v ? { v: r.v } : {}) }).catch(() => {});
    const all = records().filter((x) => !(x.v && (x.v.host || x.v.guest)) && x.y !== s.y); if (all.length > 80) U.thing('rec:' + all[all.length - 1].y, null).catch(() => {}); // the oldest one nobody loves makes room
  }
  const love = (y) => { const r = U.get('rec:' + y); if (!r) return; const v = { ...(r.v || {}) }; if (v[O.role]) delete v[O.role]; else v[O.role] = 1; U.thing('rec:' + y, { ...r, v }).catch(O.fail); };

  // ---------- the player, a small picture that stays in a corner ----------
  let api = null;
  const ready = () => (api = api || new Promise((ok, no) => {
    const have = () => window.YT && window.YT.Player; if (have()) return ok(); if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) { const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { s.remove(); api = null; no(new Error('YouTube didn’t load. Check the internet and try again.')); }; document.head.append(s); }
    let n = 0; const t = setInterval(() => { if (have()) { clearInterval(t); ok(); } else if (++n > 150) { clearInterval(t); api = null; no(new Error('YouTube didn’t load. Check the internet and try again.')); } }, 100);
  }));
  function card() {
    const pic = h('div', { class: 'tn-pic' }, h('div', {})), t = h('b', {}), s = h('small', {}), bar = h('i', {}), pp = btn('tn-b', 'pause', 'Pause in both homes', () => { const m = now(); if (P && P.held) return held(false); (m && m.on ? pause() : play()).catch(O.fail); });
    const name = h('button', { type: 'button', class: 'tn-n', 'aria-label': 'Records', onclick: () => { if (!P.dragged) O.sheet(); } }, t, s), el = h('section', { class: 'tn', 'aria-label': 'Playing in both homes', 'data-at': get('beside.tune.at') || (innerWidth < 700 || innerHeight < 520 ? 'tr' : 'br') }, pic, h('div', { class: 'tn-line', 'aria-hidden': 'true' }, bar), h('div', { class: 'tn-bar' }, pp, name, btn('tn-b', 'x', 'Not on this device', () => { off = true; drop(); })));
    document.body.append(el); drag(el); return { el, pic, t, s, bar, pp };
  }
  function drag(el) { // take it by the strip under the picture; it goes to the nearest corner
    const b = el.querySelector('.tn-bar'); let a = null; // on a phone held upright it has a place of its own, and stays there
    b.addEventListener('pointerdown', (e) => { if (P) P.dragged = false; if (el.offsetWidth < 240) a = [e.clientX, e.clientY, e.pointerId]; });
    addEventListener('pointermove', (e) => { if (!a || e.pointerId !== a[2] || !el.isConnected) return; const x = e.clientX - a[0], y = e.clientY - a[1]; if (P && !P.dragged && Math.hypot(x, y) < 7) return; if (P && !P.dragged) { P.dragged = true; el.classList.add('held'); } el.style.transform = 'translate(' + x + 'px,' + y + 'px)'; });
    const up = (e) => { if (!a || e.pointerId !== a[2]) return; a = null; if (!P || !P.dragged) return; const r = el.getBoundingClientRect(), v = (r.top + r.height / 2 < innerHeight / 2 ? 't' : 'b') + (r.left + r.width / 2 < innerWidth / 2 ? 'l' : 'r'); el.classList.remove('held'); el.style.transform = ''; el.dataset.at = v; set('beside.tune.at', v); setTimeout(() => { if (P) P.dragged = false; }, 60); }; addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  function drop() { const p = P; P = null; clearInterval(live); live = null; if (!p) return; try { if (p.p) p.p.destroy(); } catch (e) { /* gone */ } p.el.remove(); if (O.changed) O.changed(); }
  function held(v) { if (!P) return; P.held = v; if (!v) { P.quiet = 0; P.tries = 0; try { P.p.playVideo(); } catch (e) { /* gone */ } tick(); } draw(); }
  function open(m) {
    const c = card(), p = P = { ...c, y: m.y, p: null, ok: false, quiet: performance.now() + 5000, tries: 0, held: false, need: false, sk: 0 }; draw(); live = setInterval(tick, 1000);
    ready().then(() => {
      if (P !== p) return; const n = now(); if (!n) return drop(); p.y = n.y;
      p.p = new window.YT.Player(p.pic.firstChild, { videoId: n.y, width: 200, height: 200, playerVars: { playsinline: 1, rel: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, autoplay: n.on ? 1 : 0, start: Math.floor(at(n)) }, events: { onReady: () => { if (P !== p) return; p.ok = true; p.quiet = 0; vol(); tick(); }, onStateChange: (e) => state(p, e.data), onError: (e) => wrong(p, e.data), onAutoplayBlocked: () => { if (P === p) { p.need = true; draw(); } } } });
    }).catch((e) => { if (P === p) { drop(); O.fail(e); shut = p.y; } });
  }
  // It won't play here. The song only ends when it plays for neither of them.
  function wrong(p, c) {
    const m = now(); if (P !== p || !m || m.y !== p.y) return; shut = m.y; drop(); O.note(c === 101 || c === 150 ? 'YouTube won’t let that one play here.' : 'YouTube couldn’t play that one here.');
    change((n) => { if (!n || n.y !== m.y || n.at !== m.at) return null; const x = { ...(n.x || {}), [O.role]: 1 }; return { ...n, x }; }).then(() => { const n = now(); if (n && n.y === m.y && n.x && (n.x[O.them2] || !U.here[O.them2])) { U.thing('rec:' + n.y, null).catch(() => {}); next(n.y); } }).catch(() => {});
  }
  function state(p, st) {
    if (P !== p) return; const m = now(); if (!m || m.y !== p.y) return;
    if (st === 1) { p.need = false; p.tries = 0; if (p.held) p.held = false; if (!m.on && performance.now() > p.quiet) play().catch(() => {}); learn(p, m); draw(); setTimeout(tick, 60); }
    if (st === 0 && m.on && at(m) > 5) next(m.y);
    // A press on the picture, or a phone call coming in, stops it here only. The button under it stops it for both.
    if (st === 2 && m.on && performance.now() > p.quiet && document.visibilityState === 'visible') { p.held = true; draw(); }
  }
  // How long the song is and what it is called, once YouTube has said so. One device writes it down.
  function learn(p, m) { if (p.told === m.y || (m.by !== O.role && U.here[m.by])) return; let d = 0, v = {}; try { d = p.p.getDuration() || 0; v = p.p.getVideoData() || {}; } catch (e) { /* not yet */ } if (!d || (v.video_id && v.video_id !== m.y)) return; p.told = m.y; if (m.d && m.t) return; const t = m.t || tidy(v.title), c = m.c || who(v.author); change((n) => n && n.y === m.y && { ...n, t, c, d: Math.round(d) }).catch(() => {}); const r = U.get('rec:' + m.y); if (r && (!r.t || !r.d)) U.thing('rec:' + m.y, { ...r, t: r.t || t, c: r.c || c, d: Math.round(d) }).catch(() => {}); }
  function vol() { if (!P || !P.ok) return; const v = Math.round(100 * Math.max(0, Math.min(1, O.volume()))); if (v === P.vol) return; P.vol = v; try { P.p.setVolume(v); if (v === 0) P.p.mute(); else if (P.p.isMuted()) P.p.unMute(); } catch (e) { /* gone */ } }
  function tick() {
    const p = P, m = now(); if (!p || !m) return; const want = at(m); if (m.on && m.d && want > m.d + 3) return void next(m.y); // it never started here, and it is over
    if (m.d) p.bar.style.transform = 'scaleX(' + Math.min(1, want / m.d).toFixed(4) + ')'; if (!p.ok || p.held || m.y !== p.y) return; vol(); let st, cur; try { st = p.p.getPlayerState(); cur = p.p.getCurrentTime() || 0; } catch (e) { return; } const t = performance.now(); if (t < p.quiet) return;
    if (!m.on) { if (st === 1 || st === 3) { p.quiet = t + 1200; p.p.pauseVideo(); } return; }
    if (st === 1) { // out by more than a breath: jump, and next time aim ahead by what this device took to start
      const off = want - cur; if (p.sk && !p.aimed && off > .2 && off < 3) { p.lead = Math.min(2.5, (p.lead || .1) + off); } if (p.sk) p.aimed = true;
      if (Math.abs(off) > .7 && t - p.sk > 4500 && !(m.d && want > m.d - 2)) { p.sk = t; p.aimed = false; p.quiet = t + 1500; p.p.seekTo(want + (p.lead || .1), true); }
    }
    else if (st !== 3 && st !== 0) { p.quiet = t + 1800; p.p.playVideo(); if (++p.tries > 1 && !p.need) { p.need = true; draw(); } }
  }
  function draw() {
    const p = P, m = now(); if (!p || !m) return; const s = p.held ? 'Paused on this device' : p.need && m.on ? (matchMedia('(hover:none)').matches ? 'Tap' : 'Press') + ' the picture to hear it' : !m.on ? 'Paused in both homes' : m.c || (m.by === O.role ? 'You put this on' : O.them() + ' put this on'), playing = m.on && !p.held; p.t.textContent = m.t || 'A song'; p.s.textContent = s; p.el.classList.toggle('need', p.need && !!m.on);
    if (p.pl !== playing) { p.pl = playing; p.pp.replaceChildren(ico(playing ? 'pause' : 'play', 20)); p.pp.setAttribute('aria-label', playing ? 'Pause in both homes' : 'Play'); p.pp.title = playing ? 'Pause in both homes' : 'Play'; }
  }
  // Called whenever something changed: the song, a call, this device.
  function sync() {
    if (!O) return; const m = now(), a = on(), busy = O.busy(); if (!a && (!m || m.over)) off = false; if (m && shut !== m.y) shut = ''; if (busy || !m || off || shut || (!a && (!P || m.over || !m.s))) return drop();
    if (!P) return a ? open(m) : undefined;
    if (P.y !== m.y) { P.y = m.y; P.held = false; P.tries = 0; P.quiet = performance.now() + 4000; if (P.ok) try { P.p.loadVideoById({ videoId: m.y, startSeconds: at(m) }); } catch (e) { drop(); return open(m); } }
    else if (P.ok) { P.quiet = 0; if (!m.on) try { P.quiet = performance.now() + 1200; P.p.pauseVideo(); } catch (e) { /* gone */ } }
    draw(); tick();
  }

  // ---------- finding a song ----------
  // A link is looked up at YouTube. Words are looked up in Wikidata, which knows the videos of a great many songs and
  // asks for no account; what it doesn't know is one press away on YouTube itself, and comes back as a link.
  const json = async (u) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 9000); try { const r = await fetch(u, { signal: c.signal, credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin' }); if (!r.ok) throw Object.assign(new Error('That didn’t load. Try again.'), { status: r.status }); return await r.json(); } finally { clearTimeout(t); } };
  async function look(y) { // its name; and whether it may play outside YouTube
    try { const j = await json('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + y)); return { y, t: tidy(j.title), c: who(j.author_name) }; } catch (e) { if (e.status === 401 || e.status === 403) throw new Error('YouTube only lets that one play on YouTube itself. Try another version.'); if (e.status === 400 || e.status === 404) throw new Error('YouTube doesn’t have that video.'); return { y }; }
  }
  const cache = new Map();
  async function find(words) {
    const k = words.toLowerCase(); if (cache.has(k)) return cache.get(k); const api = (o) => json('https://www.wikidata.org/w/api.php?format=json&origin=*&' + new URLSearchParams(o));
    const a = await api({ action: 'query', list: 'search', srsearch: words + ' haswbstatement:P1651', srlimit: 12, srprop: '' }), ids = ((a.query && a.query.search) || []).map((x) => x.title).filter((x) => /^Q\d+$/.test(x)); if (!ids.length) { cache.set(k, []); return []; }
    const e = (await api({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels|descriptions|claims', languages: 'en|mul' })).entities || {}, out = [], seen = new Set();
    for (const i of ids) { const x = e[i]; if (!x) continue; const val = (o) => ((o && (o.en || o.mul)) || {}).value || '', c = ((x.claims || {}).P1651 || []).sort((p, q) => (q.rank === 'preferred') - (p.rank === 'preferred')).map((q) => (((q.mainsnak || {}).datavalue) || {}).value).find((q) => ID.test(q || '')), d = val(x.descriptions); if (!c || seen.has(c) || !val(x.labels) || !words.toLowerCase().split(/[^\p{L}\p{N}]+/u).some((w) => w.length > 2 && val(x.labels).toLowerCase().includes(w)) || !/song|single|music|track|composition|recording|anthem|aria|nocturne|sonata|piece/i.test(d) || /\b(album|channel|band|group|singer)\b/i.test(d.split(' by ')[0])) continue; seen.add(c); out.push({ y: c, t: val(x.labels), c: (/ by (.+)$/.exec(d) || [0, d])[1].replace(/,.*$/, ''), w: d }); }
    cache.set(k, out.slice(0, 8)); return cache.get(k);
  }
  // Every song of a YouTube list, read by a player that is put away again straight after.
  function readList(id) { return ready().then(() => new Promise((ok, no) => { const el = h('div', { class: 'tn-read' }, h('div', {})); document.body.append(el); let p = null, n = 0; const done = (v) => { clearInterval(t); try { p.destroy(); } catch (e) { /* gone */ } el.remove(); if (v && v.length) ok(v); else no(new Error('That list couldn’t be opened. Is it set to private?')); }, t = setInterval(() => { let v = null; try { v = p.getPlaylist(); } catch (e) { /* not yet */ } if ((v && v.length) || ++n > 40) done(v); }, 250); p = new window.YT.Player(el.firstChild, { width: 200, height: 200, playerVars: { listType: 'playlist', list: id, autoplay: 0 }, events: { onError: () => done(null) } }); })); }

  // ---------- the sheet ----------
  const pic = (y) => h('img', { src: 'https://i.ytimg.com/vi/' + y + '/mqdefault.jpg', alt: '', loading: 'lazy', draggable: 'false', referrerpolicy: 'no-referrer' });
  const START = [['h_m-BjrxmgI', 'Hey There Delilah', 'Plain White T’s'], ['xUNqsfFUwhY', 'Here Comes the Sun', 'The Beatles'], ['k4V3Mo61fJM', 'Fix You', 'Coldplay'], ['2Vv-BfVoq4g', 'Perfect', 'Ed Sheeran'], ['V9PVRfjEBTI', 'Birds of a Feather', 'Billie Eilish'], ['450p7goxZqg', 'All of Me', 'John Legend']].map(([y, t, c]) => ({ y, t, c }));
  function sheet(own, opts) {
    const o = opts || {}, use = o.use || ((s) => put(s)), inCall = !!o.use; let res = null, miss = false, busy = '', words = '', sent = false, all = false; const top = h('div', { class: 'tn-now' }), out = h('div', { class: 'tn-out', 'aria-live': 'polite' }), mine = h('div', {}), box = h('div', { class: 'tn-sheet' });
    const inp = h('input', { type: 'text', 'aria-label': 'A song or a YouTube link', placeholder: 'A song, or a YouTube link', autocomplete: 'off', enterkeyhint: 'search', maxlength: 400, ...(matchMedia('(hover:hover)').matches ? { 'data-first': true } : {}) }), go = h('button', { type: 'submit', class: 'tn-go', 'aria-label': 'Find it' }, ico('search', 22)), form = h('form', { class: 'tn-find', onsubmit: (e) => { e.preventDefault(); ask(inp.value.trim()); } }, inp, go);
    const row = (s, extra) => h('div', { class: 'tn-row' }, h('button', { type: 'button', class: 'tn-song', onclick: () => pick(s) }, pic(s.y), h('span', {}, h('b', {}, s.t || 'A song'), h('small', {}, s.w || s.c || ''))), extra || (!inCall && now() ? btn('tn-add', 'plus', 'Play it after this one', () => later(s)) : null));
    async function pick(s) { if (busy) return; busy = s.y; try { const k = U.get('rec:' + s.y) ? null : await look(s.y); await use({ ...(k || {}), ...s, t: s.t || (k && k.t), c: s.c || (k && k.c) }); res = null; inp.value = ''; } catch (e) { O.fail(e); } busy = ''; paint(); }
    async function later(s) { try { if (!U.get('rec:' + s.y)) await look(s.y); await line(s); O.note('Next up: ' + (s.t || 'that one') + '.'); } catch (e) { O.fail(e); } paint(); }
    async function ask(v) {
      if (!v || busy) return; words = v; sent = miss = false; const l = LINK.exec(v), g = LIST.exec(v); busy = 'find'; res = null; paint();
      try {
        if (l) { const s = await look(l[1]); busy = ''; if (inCall || !on()) return pick(s); res = [s]; } else if (g && !inCall) { const ids = await readList(g[1]), s = ids.slice(0, 60).map((y) => ({ y })), f = await look(s[0].y).catch(() => s[0]); await put(f, s.slice(1)); O.note(ids.length > 60 ? 'The first 60 songs of it are lined up.' : ids.length + ' songs are lined up.'); inp.value = ''; } else if (/^https?:/i.test(v)) throw new Error('That link isn’t from YouTube.'); else { const k = v.toLowerCase(), ours = records().filter((r) => (r.t + ' ' + r.c).toLowerCase().includes(k)); const f = await find(v).catch(() => { miss = true; return []; }); res = [...ours.slice(0, 3), ...f.filter((x) => !ours.some((r) => r.y === x.y))]; }
      } catch (e) { O.fail(e); } busy = ''; paint();
    }
    async function paste() { let v = ''; try { v = await navigator.clipboard.readText(); } catch (e) { /* not allowed */ } if (LINK.test(v) || LIST.test(v)) { inp.value = v; ask(v); } else { inp.focus(); O.note('Copy the song’s link on YouTube first, then paste it here.'); } }
    function paint() {
      const m = now(), a = on(), rs = records();
      const q = m && m.q && m.q.length ? m.q : null; top.replaceChildren(...(!inCall && m && !m.over && (a || m.s) ? [h('div', { class: 'tn-row big' }, h('div', { class: 'tn-song' }, pic(m.y), h('span', {}, h('b', {}, m.t || 'A song'), h('small', {}, (a ? 'Playing in both homes' : 'Paused') + (m.c ? ', ' + m.c : '')))), btn('tn-add', a ? 'pause' : 'play', a ? 'Pause in both homes' : 'Play in both homes', () => { (a ? pause() : play()).then(paint).catch(O.fail); }), q || m.r ? btn('tn-add', 'skip', 'Next song', () => { going = ''; next(m.y).then(paint); }) : null, btn('tn-add' + (((U.get('rec:' + m.y) || {}).v || {})[O.role] ? ' lv' : ''), 'heart', 'Love this one', () => { love(m.y); paint(); })), off || shut === m.y ? h('button', { type: 'button', class: 'btn sm', onclick: () => { shut = ''; off = false; O.music(); paint(); } }, 'Hear it on this device too') : null, q ? h('p', { class: 'hint' }, 'After this: ' + (q[0].t || 'the next song on the list') + (q.length > 1 ? ', and ' + (q.length - 1) + ' more' : '')) : null] : []).filter(Boolean));
      const yt = () => { sent = true; window.open('https://www.youtube.com/results?search_query=' + encodeURIComponent(words), '_blank', 'noopener'); paint(); };
      out.replaceChildren(...(busy === 'find' ? [h('p', { class: 'hint' }, 'Looking for it')] : res ? [...res.map((s) => row(s)), res.length ? null : h('p', { class: 'hint' }, miss ? 'That couldn’t be looked up just now.' : 'Nothing by that name here yet.'), LINK.test(words) ? null : sent ? h('div', { class: 'tn-yt' }, h('p', { class: 'hint' }, 'On YouTube, press Share on the song and copy its link. Then come back.'), h('button', { type: 'button', class: 'btn primary sm', onclick: paste }, 'Paste the link')) : h('button', { type: 'button', class: 'btn sm', onclick: yt }, res.length ? 'Not the right one? Look on YouTube' : 'Look on YouTube')].filter(Boolean) : []));
      const list = rs.length ? [...rs.filter((r) => r.v && (r.v.host || r.v.guest)), ...rs.filter((r) => !(r.v && (r.v.host || r.v.guest)))] : [], more = [...list, ...START.filter((s) => !list.some((r) => r.y === s.y))], few = all ? more : more.slice(0, 6);
      mine.replaceChildren(...(few.length ? [h('h3', {}, rs.length ? 'Our records' : 'To start you off'), h('div', { class: 'tn-grid' }, few.map((s) => h('button', { type: 'button', class: 'tn-lp' + (a && a.y === s.y ? ' on' : ''), onclick: () => pick(s) }, h('span', {}, pic(s.y), s.v && (s.v.host || s.v.guest) ? h('i', { 'aria-label': 'Loved' }, ico('heartf', 14)) : null), h('b', {}, s.t || 'A song'), h('small', {}, s.c || '')))), more.length > few.length ? h('button', { type: 'button', class: 'btn quiet', onclick: () => { all = true; paint(); } }, 'Show all ' + more.length) : null, !inCall && rs.length > 2 && m ? h('label', { class: 'ush-pick' }, h('span', {}, 'Keep going with our records'), h('input', { type: 'checkbox', class: 'tn-sw', checked: m.r ? true : null, onchange: (e) => { const v = e.target.checked; change((n) => { if (!n) return null; const d = { ...n }; if (v) d.r = 1; else delete d.r; return d; }).catch(O.fail); } })) : null].filter(Boolean) : []));
    }
    box.append(top, form, out, mine, ...(own ? [own] : [])); paint(); box.paint = paint; return box;
  }

  // Quiet while a voice note is recorded, and only back on what this stopped: a song somebody paused stays paused.
  function hush(v) {
    if (v) { if (P && !P.held && on()) { P.held = hushed = true; try { P.p.pauseVideo(); } catch (e) { /* gone */ } draw(); } } else if (hushed) { hushed = false; if (on()) held(false); else if (P) { P.held = false; draw(); } }
  }
  function boot(o) { O = o; O.them2 = O.role === 'host' ? 'guest' : 'host'; addEventListener('online', () => sync()); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (P) { P.quiet = 0; P.tries = 0; } sync(); } }); setInterval(() => { if (!P && O) sync(); }, 15000); }
  window.BesideTunes = { boot, sync, on, now, at: () => { const m = on(); return m ? at(m) : 0; }, quiet: drop, sheet, put, next, pause, play, line, keep, love, records, find, look, hush, _: () => P };
})();
