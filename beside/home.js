/* Home: the flat they share, seen through their own eyes, and everything they can do in it together or leave for each
   other. flat3d.js, flat-folk.js and flat-life.js draw it (house3d.js is the simpler house, for a device that can't);
   us.js keeps and locks what is in it, talk.js shows the messages; this file joins them: walking and looking, hugs,
   notes, the record player, the plant, presents, the question of the day, games, a drawing, photos in frames.
   Mo, 21 Dec 2026: "make the house here like a 3d game please, where we can do things and leave eachother messages"; and an hour later "make it wayyy better graphics, and the 3d house
   needs to be like a first person game". */
(() => {
  'use strict';
  if (window.BesideHome) return;
  const U = window.BesideUs, T = window.BesideTalk, N = window.BesideTunes, { h, ico, btn, sheet, closeSheet, clock, ago, Z } = T.ui;
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  const other = (r) => (r === 'host' ? 'guest' : 'host'), whoOf = (r) => (r === 'host' ? 'mo' : 'semal');
  let O = null, H = null, E = {}, hs = null, on = false, flat = false, ready = false, me = 'host', them = 'guest';
  const their = () => O.them(), fail = (e) => O.note((e && e.message) || 'That didn’t work. Try again.');
  // One day for both of them, wherever they are: it turns at 4 in the morning in London, 8 in the evening in Los Angeles.
  const today = () => new Date(U.now() - 4 * 36e5).toISOString().slice(0, 10), dayNo = () => Math.floor((U.now() - 4 * 36e5) / 864e5);

  // ---------- starting ----------
  const script = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(src)); document.head.append(s); });
  function can3d() { try { const c = document.createElement('canvas'), g = c.getContext('webgl2') || c.getContext('webgl'); if (!g) return false; const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return true; } catch (e) { return false; } }
  function boot(root, o) {
    O = o; me = o.role; them = other(me); E.root = root; if (N) N.boot({ role: me, them: their, busy: () => O.busy(), fail, note: (x) => O.note(x), volume: loud, sheet: () => records(), music, changed: () => tags() }); if (!can3d()) return flatNow(); build(); show3d();
  }
  function flatNow() { flat = true; ready = false; E.root.classList.add('flat'); O.flat(); }
  // The full flat wants WebGL 2 and a fair graphics chip. A device that stopped twice while opening it, or that asked for
  // the simpler house, gets that one; a device with no 3D at all gets the drawn house.
  const MODE = 'beside.flat.mode', TRY = 'beside.flat.try'; let lost = 0, okT = 0, away = false;
  const fullOk = () => { if (get(MODE) === 'lite' || +(get(TRY) || 0) > 1 || lost > 1 || !window.DecompressionStream) return false; try { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return false; const y = !!(g.getExtension('EXT_color_buffer_float') || g.getExtension('EXT_color_buffer_half_float')) && g.getParameter(g.MAX_TEXTURE_SIZE) >= 4096, x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return y; } catch (e) { return false; } };
  const fonts = () => (document.fonts && document.fonts.load ? Promise.race([Promise.all(['700 40px Figtree', '500 30px Fraunces'].map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 1500))]).catch(() => {}) : 0);
  const eyes = (o) => ({ me: whoOf(me), onPose: posed, onFrame: frame, onDraw: labels, ...o });
  async function full3d() {
    const n = +(get(TRY) || 0), settled = () => { clearTimeout(okT); set(TRY, '0'); }; set(TRY, String(n + 1)); addEventListener('pagehide', settled, { once: true });
    await Promise.all([script('vendor/three.r180.min.js'), fonts()]); await script('flat3d.js?v=1'); await script('flat-folk.js?v=1'); await script('flat-life.js?v=1');
    H = await window.BesideFlat.make(E.canvas, eyes({ onLoad: (k) => { E.bar.style.transform = 'scaleX(' + Math.max(.04, k) + ')'; }, onView: viewUi })); okT = setTimeout(settled, 12000);
  }
  async function lite3d() { await Promise.all([script('vendor/three.r128.min.js'), fonts()]); await script('house3d.js?v=1'); H = window.BesideHouse.make(E.canvas, eyes()); }
  function canvas2() { const c = E.canvas.cloneNode(false); E.canvas.replaceWith(c); E.canvas = c; pointer(c); }
  async function show3d() {
    E.root.classList.remove('ready'); if (fullOk()) { E.load.hidden = false; try { await full3d(); } catch (e) { console.warn('Beside: the simpler house instead.', e); if (/fetch|load|network|\.(bin|json|avif|webp|js)\b/i.test(String(e && e.message))) set(TRY, '0'); /* a download cut short says nothing about the device */ if (H) try { H.stop(); } catch (q) { /* gone */ } H = null; canvas2(); } }
    if (!H) { E.load.hidden = true; try { await lite3d(); } catch (e) { console.warn('Beside: the house stays flat.', e); return flatNow(); } }
    E.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!H) return; play(false); try { H.stop(); } catch (q) { /* gone */ } H = null; clearTimeout(okT); if (++lost > 2) return flatNow(); reset(); const again = () => { if (document.visibilityState !== 'visible') return; document.removeEventListener('visibilitychange', again); show3d(); }; document.addEventListener('visibilitychange', again); setTimeout(again, 900); });
    if (!on && O.busy() && putAway()) { away = true; return; } // a call began while the door was opening
    E.root.classList.toggle('real', !!H.flat); H.wrapHere = true; ready = true; size(); if (!on) H.run(false);
    const F = 'beside.face' + (H.flat ? 4 : 3) + '.', f = get(F + whoOf(them)); if (f) T.face(f); else setTimeout(() => { if (!H) return; const p = H.portrait(whoOf(them), 176); if (p.length > 500) { set(F + whoOf(them), p); T.face(p); O.face(p); } }, 60);
    stand(); all(); if (hs) board(hs); if (H.flat && on) H.intro(); viewUi(); requestAnimationFrame(() => requestAnimationFrame(() => { E.root.classList.add('ready'); setTimeout(() => { E.load.hidden = true; }, 1200); })); setTimeout(welcome, H.flat ? 3200 : 1300); if (H.flat) setTimeout(coach, 4200);
  }
  function build() {
    const c = h('canvas', { class: 'hs-canvas', tabindex: '0', role: 'img', 'aria-label': 'Your home. Tap where you want to walk, or use the arrow keys. Everything in it is also under Around the house.' });
    E = { ...E, canvas: c, skyA: h('i'), skyB: h('i'), stars: h('i', { class: 'st' }), title: h('h1', {}), sub: h('p', {}), tags: h('div', { class: 'hs-tags' }), over: h('div', { class: 'hs-over', 'aria-live': 'polite' }), hover: h('span', { class: 'hs-hover', hidden: true }), bar: h('i'), dot: h('i', { class: 'hs-dot', 'aria-hidden': 'true' }) };
    E.load = h('div', { class: 'hs-load ' + (new Date().getHours() % 19 < 7 ? 'n' : 'd'), role: 'status' }, h('p', {}, 'Opening the door'), h('span', {}, E.bar));
    E.use = h('button', { type: 'button', class: 'hs-use', hidden: true, onclick: () => use() }, h('kbd', {}, 'E'), h('span', {}));
    E.stick = h('div', { class: 'hs-stick', 'aria-hidden': 'true' }, h('i')); thumb(E.stick);
    E.view = btn('hs-r hs-view', 'eye', 'See yourself from behind', () => { if (H && H.flat) H.view(H.mode() === 'eyes' ? 'back' : 'eyes'); }); E.play = h('button', { type: 'button', class: 'hs-play', onclick: () => play(true) }, ico('pad', 20), h('span', {}, 'Play'));
    E.keys = h('div', { class: 'hs-keys', 'aria-hidden': 'true' }, [['W A S D', 'walk'], ['Shift', 'run'], ['E', 'use'], ['H', 'hug'], ['Q', 'wave'], ['F', 'high five'], ['G', 'dance'], ['V', 'view'], ['Enter', 'talk'], ['Esc', 'leave']].map(([a, b]) => h('span', {}, a.split(' ').map((x) => h('kbd', {}, x)), b)));
    const A = [['hug', 'Hug'], ['wave', 'Wave'], ['five', 'High five'], ['music', 'Dance', 'dance'], ['sofa', 'Sit', 'sofa'], ['bed', 'Sleep', 'bed']];
    E.acts = h('div', { class: 'hs-acts', role: 'toolbar', 'aria-label': 'Do something' }, A.map(([i, l, k]) => h('button', { type: 'button', 'data-act': k || i, onclick: () => act(k || i) }, h('i', {}, ico(i, 24)), h('span', {}, l))), h('button', { type: 'button', 'data-act': 'around', onclick: around }, h('i', {}, ico('spark', 24)), h('span', {}, 'Around the house')));
    E.say = h('input', { type: 'text', maxlength: 1000, 'aria-label': 'Say something', enterkeyhint: 'send', autocomplete: 'off' });
    E.form = h('form', { class: 'hs-say', onsubmit: (e) => { e.preventDefault(); if (T.sendWords(E.say.value)) { E.say.value = ''; sayUi(); } if (E.playing) quick(false); } }, btn('hs-r', 'smile', 'What are you up to?', status), h('label', {}, E.say), E.heart = btn('hs-r hot', 'heart', 'Send a heart', () => heart()), E.go = h('button', { type: 'submit', class: 'hs-r go', 'aria-label': 'Send', hidden: true }, ico('send', 20)));
    const sayUi = () => { const v = !!E.say.value.trim(); E.go.hidden = !v; E.heart.hidden = v; }; E.say.addEventListener('input', sayUi);
    E.ring = h('button', { type: 'button', class: 'btn primary hs-ring', onclick: () => O.ring() }, ico('video', 22), h('span', {}, 'Ring'));
    E.box = h('div', { class: 'hs' }, h('div', { class: 'hs-sky', 'aria-hidden': 'true' }, E.skyA, E.skyB, E.stars), h('div', { class: 'hs-stage' }, c, E.load, E.dot, E.tags, E.over, E.hover, h('header', { class: 'hs-top' }, h('div', {}, E.title, E.sub), E.ring, btn('hs-r set', 'sliders', 'Calls and setup', () => O.setup())), h('div', { class: 'hs-tools' }, E.play, E.view), E.keys, h('div', { class: 'hs-dock' }, h('div', { class: 'hs-pad' }, E.stick, E.use), E.acts, E.form)), E.side = h('aside', { class: 'hs-side', 'aria-label': 'Messages' }));
    E.root.prepend(E.box); E.stage = E.box.children[1]; pointer(c); keyboard(); if (window.ResizeObserver) new ResizeObserver(size).observe(E.stage);
  }
  function size() { if (H && E.stage) { const r = E.stage.getBoundingClientRect(); if (r.width > 40) H.size(Math.round(r.width), Math.round(r.height)); } }
  // A phone needs its memory for the call: the flat is put away while one lasts, and built again after.
  function putAway() { if (!H || !H.flat || H.tier !== 's') return false; clearTimeout(okT); set(TRY, '0'); try { H.stop(); } catch (e) { /* gone */ } H = null; reset(); return true; }
  const reset = () => { stand.done = false; frameSig.fill(''); boardSig = ''; skyT = 0; useId = ''; E.root.classList.remove('ready'); canvas2(); };
  function show(v) { on = v; if (!v) play(false); if (!v && O && O.busy() && putAway()) { away = true; quietBubbles(); return music(); } if (v && away) { away = false; show3d(); } if (H) { H.run(v && document.visibilityState === 'visible'); if (v) { size(); stand(); all(); } } if (!v) quietBubbles(); music(); }
  document.addEventListener('visibilitychange', () => { if (H) H.run(on && document.visibilityState === 'visible'); music(); });

  // ---------- where the two of them are ----------
  const asleep = (role) => { const r = hs && hs.rooms.find((x) => x.who === whoOf(role)); return !!r && r.late; };
  let stoodAt = 0, stoodT = 0;
  function posed(p) { clearTimeout(stoodT); const go = () => { stoodAt = Date.now(); U.stand(p); if (U.pose) U.pose[me] = p; }, w = 110 - (Date.now() - stoodAt); if (w <= 0) go(); else stoodT = setTimeout(go, w); }
  // On opening: me where I was, them where they are. Away and late there, they are in bed.
  function stand() {
    if (!H) return; if (!stand.done && U.pose[me]) { stand.done = true; const p = U.pose[me]; H.put(whoOf(me), p.a === 'bed' && !asleep(me) ? (H.flat ? { a: 'stand', r: .6 } : { x: 5.4, z: 10.2, r: 1, a: 'stand' }) : p, true); }
    theirs(U.pose[them], true);
  }
  function theirs(p, now) { if (!H) return; const here = U.here[them] > 0; if (!here && asleep(them)) p = { a: 'bed' }; else if (!p) p = { a: 'sofa' }; else if (!here && p.a === 'bed') p = { a: 'sofa' }; if (!H.flat && p.v === 2) { if (p.m && Math.hypot(...p.m) > .05) return; p = { ...p, x: p.x / 9 * 14.2, z: p.z / 7.5 * 14.2 }; } H.put(whoOf(them), p, now); }
  U.on('here', (role, p, first) => { if (role === them && p) theirs(p, !!first); }).on('who', () => { const h1 = U.here[them] > 0; if (h1 !== E.was) { E.was = h1; if (h1) { if (!O.sheetOpen() && !T.ui.sheetOpen()) toast(their() + ' is here', 'house'); U.stand(H ? H.pose() : { a: 'sofa' }); } else theirs(U.pose[them]); } top(); }).on('live', () => { if (U.live && H) U.stand(H.pose()); });

  // ---------- a hug, a high five, a dance ----------
  const WORDS = { hug: 'hugged you', five: 'high fived you', wave: 'waved', dance: 'wants to dance', heart: 'sent you a heart' };
  let leftAt = 0;
  function act(k) {
    if (!H) return; const w = whoOf(me), here = U.here[them] > 0;
    if (k === 'sofa' || k === 'bed') { if (H.who[w].a === k) H.stand(); else H.visit(k); return; }
    if (k === 'dance') { const s = H.who[w].a === 'dance' ? 'stand' : 'dance'; if (/^(sofa|bed)$/.test(H.who[w].a)) H.stand(); H.state(w, s); if (s === 'dance') { U.do('dance'); if (!nowPlaying() && !here) O.note('Put a record on too. It plays for both of you.'); } return; }
    if (k === 'wave') { H.act(w, 'wave', 2300); U.do('wave'); return; }
    H.together(w, k); buzz(); if (here) { U.do(k); return; }
    if (k === 'five') return; // Not here: it is left for them, and plays when they come in.
    const L = U.get('left:' + them); if ((L && L.k === k) || Date.now() - leftAt < 4000) { O.note('Your ' + k + ' is waiting for ' + their() + '.'); return; }
    leftAt = Date.now(); U.send({ t: 'h', k }, { tell: 'Left you a ' + k }); U.thing('left:' + them, { k, at: U.now() }).catch(() => {}); O.note('Left for ' + their() + '. It plays when they come in.');
  }
  let missed = '';
  document.addEventListener('visibilitychange', () => { const k = missed; if (!k || document.visibilityState !== 'visible') return; missed = ''; setTimeout(() => { toast(their() + ' ' + WORDS[k], k === 'heart' ? 'heartf' : k); if (!H || !on) return; const w = whoOf(them); if (k === 'heart') H.throwHeart(w); else if (k === 'wave') H.act(w, 'wave', 2300); else { H.together(w, k); buzz(); } }, 700); });
  const buzz = () => { if (navigator.vibrate) try { navigator.vibrate([12, 60, 18]); } catch (e) { /* not here */ } };
  U.on('do', (role, k) => {
    if (role !== them) return; const w = whoOf(them); if (!/^(hug|five|wave|dance|heart)$/.test(k)) return;
    if (document.visibilityState !== 'visible') { if (k !== 'dance') missed = k; return; } // it plays when I look again
    if (!H || !on) { toast(their() + ' ' + WORDS[k], k === 'heart' ? 'heartf' : k === 'dance' ? 'music' : k); return; }
    if (k === 'heart') H.throwHeart(w); else if (k === 'wave') H.act(w, 'wave', 2300); else if (k === 'dance') H.state(w, 'dance'); else { H.together(w, k); buzz(); }
  });
  function heart() { if (O.heart(E.heart)) { if (H) H.throwHeart(whoOf(me)); U.do('heart'); } }
  function welcome() { // what was left while I was away
    if (!H || !on || !U.loaded) { if (H) setTimeout(welcome, 1500); return; }
    const L = U.get('left:' + me); if (!L || document.visibilityState !== 'visible') return;
    H.together(whoOf(them), 'hug', () => buzz()); toast(their() + ' left you a hug, ' + ago(L.at), 'hug'); U.thing('left:' + me, null).catch(() => {});
  }

  // ---------- what is said, over their heads ----------
  const says = {}; // who -> { el, until }
  function speak(role, text, ms, tap) { if (!E.over) return; const w = whoOf(role); hush(w); const el = h('button', { type: 'button', class: 'hs-bub ' + (role === me ? 'mine' : ''), onclick: () => { hush(w); if (tap !== false) O.talk(); } }, h('span', {}, text)); E.over.append(el); says[w] = { el, until: ms ? Date.now() + ms : Infinity }; labels(); }
  const hush = (w) => { if (says[w]) { says[w].el.remove(); delete says[w]; } }, quietBubbles = () => { hush('mo'); hush('semal'); };
  U.on('rows', (ids, fresh) => {
    const r = fresh.filter((q) => q.m && !/^(c|h)$/.test(q.m.t)).pop(); if (!r) return; const x = T.gist(r).slice(0, 130), mine = r.role === me;
    if (on && H) { if (!mine || !r.e) speak(r.role, x, 5000 + x.length * 70); } else if (!mine && !T.isShown()) toast(x, null, () => O.talk());
    if (!mine) ding();
  }).on('typing', (role, v) => { if (role !== them || !on || !H) return; const w = whoOf(them); if (v) { if (!says[w] || says[w].dots) { speak(them, '', 7000); says[w].dots = true; says[w].el.classList.add('dots'); says[w].el.firstChild.append(h('i'), h('i'), h('i')); } } else if (says[w] && says[w].dots) hush(w); });
  // On opening, their last unread words wait over their head.
  function waiting() { if (!on || !H || waiting.done || !U.loaded) return; waiting.done = true; const n = U.unread(), r = [...U.rows].reverse().find((q) => q.role === them && q.m && !q.del && q.m.t !== 'h' && q.m.t !== 'c'); if (n && r && !T.isShown()) speak(them, (n > 1 ? n + ' messages. ' : '') + T.gist(r).slice(0, 110), 0); }
  function put(el, x, y) { const W = E.stage.clientWidth, w = el.offsetWidth / 2 + 8; el.style.transform = 'translate(' + Math.round(Math.max(w, Math.min(W - w, x))) + 'px,' + Math.round(Math.max(96, y)) + 'px) translate(-50%,-100%)'; }
  function labels() {
    if (!H || !on) return; for (const w in says) { if (Date.now() > says[w].until) { hush(w); continue; } put(says[w].el, ...H.at(w)); }
    for (const role of [me, them]) { const w = whoOf(role), s = E['st_' + role]; if (s) { s.hidden = !!says[w]; if (!says[w]) put(s, ...H.at(w)); } }
    if (!H.flat) { for (const t of tagEls) put(t.el, ...H.spot(t.id)); return; }
    let l = 0, q = 0; const W = E.stage.clientWidth, top = innerWidth < 700 ? 132 : 150; for (const t of tagEls) { const [x, y, d] = H.spot(t.id), off = x < 0 || x > W, side = off ? (x < 0 ? 'l' : 'r') : '', hide = H.filming() || (off && !t.hot) || (!off && d > 7.5); if (t.side !== side + hide) { t.side = side + hide; t.el.className = 'hs-tag' + (t.hot ? ' hot' : '') + (side ? ' ' + side : ''); t.el.style.visibility = hide ? 'hidden' : ''; } if (hide) continue; if (off) t.el.style.transform = 'translate(' + (x < 0 ? 10 : W - 10) + 'px,' + (top + 44 * (x < 0 ? l++ : q++)) + 'px)' + (x < 0 ? '' : ' translateX(-100%)'); else put(t.el, x, y); }
  }
  // Every frame in the full flat: the glide after a finger lifts, and what is in front of you.
  let useT = 0, useId = '', busy2 = false; const glide = [0, 0];
  function frame(c) {
    if (!H || !H.flat) return; if (Math.abs(glide[0]) + Math.abs(glide[1]) > .2) { H.nudgeView(glide[0], glide[1]); glide[0] *= .9; glide[1] *= .9; }
    if (Math.abs(c - useT) < .12) return; useT = c; busy2 = T.ui.sheetOpen() || O.sheetOpen(); if (E.playing && busy2 && document.pointerLockElement) { E.paused = true; document.exitPointerLock(); } if (E.playing && E.paused && !busy2 && !E.box.classList.contains('typing')) grab(); const id = busy2 || H.filming() ? null : H.facing(), w = id ? USE(id) : '', k = id + w; if (k === useId) return; useId = k; E.use.hidden = !w; E.dot.classList.toggle('on', !!w); if (w) E.use.lastChild.textContent = w; E.use.dataset.id = id || '';
  }
  const lit = (k) => { const l = U.get('light:' + k); return l ? l.on : true; };
  const USE = (id) => ({ cal: 'Look at the calendar', todo: 'Check the list', chain: 'Look at the countdown', notes: 'Read the notes', ask: 'Answer today’s question', four: 'Play a game', draw: 'Draw together', music: nowPlaying() ? 'Change the record' : 'Put a record on', plant: 'Water the plant', frames: 'Look at the photos', gift: U.list('gift').some((g) => g.by === them) ? 'Open your present' : 'Wrap a present', lamp: H.sky && H.sky.lamp ? 'Lamp off' : 'Lamp on', fire: lit('fire') ? 'Put the fire out' : 'Light the fire', sofa: 'Sit down', bed: 'Lie down', ldn: 'Out to London', la: 'Out to Los Angeles', [whoOf(them)]: 'Hug ' + their() })[id] || '';
  function use() { const id = E.use.dataset.id; if (!H || !id || E.use.hidden) return; if (id === whoOf(them)) return act('hug'); if (/^(sofa|bed|ldn|la)$/.test(id)) return visit(id); if (/^(notes|draw|music)$/.test(id)) H.act(whoOf(me), 'reach', 900); open(id); }
  function viewUi() { if (!E.view) return; const v = !H || !H.flat || H.mode() === 'eyes'; E.view.setAttribute('aria-label', v ? 'See yourself from behind' : 'See through your own eyes'); E.view.replaceChildren(ico(v ? 'person' : 'eye', 22)); E.box.classList.toggle('back', !v); }

  // ---------- the top, the sky, the board's own things ----------
  function top() {
    if (!E.title) return; const r = hs && hs.rooms.find((x) => !x.mine), nm = their(), here = U.here[them] > 0; if (!r) { E.title.textContent = nm; return; }
    E.title.textContent = here ? nm + ' is here with you' : nm + (r.late ? ' is asleep' : ' is awake'); const s = U.get('status:' + them), st = s && s.until > U.now() ? s.x : '';
    E.sub.textContent = r.clock + ' in ' + r.place + (r.wx ? ', ' + r.wx : '') + (st && !here ? '. ' + st : ''); E.ring.lastChild.textContent = 'Ring'; E.ring.setAttribute('aria-label', 'Ring ' + nm); E.say.placeholder = 'Say something to ' + nm; E.root.classList.toggle('here', here);
  }
  let boardSig = '', skyT = 0;
  function board(x) {
    hs = x; top(); if (!H || flat) return; const m = hs.month, R = Object.fromEntries(hs.rooms.map((r) => [r.who, r])), sig = JSON.stringify([m, hs.todos, hs.countdown, (hs.hearts || []).map((q) => q.id)]);
    if (sig !== boardSig) { boardSig = sig; H.calendar({ ...m, first: m.first }); H.todos(hs.todos.slice().reverse(), hs.todos.length - 4); H.chain(hs.countdown && !hs.countdown.past ? (hs.countdown.today ? 1 : hs.countdown.days) : null); H.hearts(hs.hearts || []); }
    H.clocks(R.mo.h + R.mo.mi / 60, R.semal.h + R.semal.mi / 60); const k = [R.mo.kind, R.semal.kind, Math.floor(Date.now() / 300000)].join(); if (k !== skyT) { skyT = k; H.light({ t: Date.now(), wx: { ldn: R.mo.kind, la: R.semal.kind } }); if (!H.flat) skyUi(); }
    if (!U.here[them]) theirs(U.pose[them]);
  }
  function skyUi() { if (!H || !H.sky) return; const { ldn: a, la: b } = H.sky; E.skyA.style.background = 'linear-gradient(' + a.top + ',' + a.low + ')'; E.skyB.style.background = 'linear-gradient(' + b.top + ',' + b.low + ')'; E.stars.style.opacity = Math.max(0, 1 - Math.min(a.day, b.day) * 2.5) * .9; E.box.classList.toggle('starry-a', a.day < .3); E.box.classList.toggle('starry-b', b.day < .3); }

  // ---------- the things ----------
  const seenAt = (k) => +(get('beside.seen.' + k) || 0), sawIt = (k) => { set('beside.seen.' + k, String(U.now())); tags(); };
  function all() { ['light:', 'note:', 'frame:', 'gift:', 'plant', 'music', 'game:four', 'draw', 'status:', 'q:'].forEach((k) => thing(k, true)); tags(); top(); waiting(); }
  U.on('things', (ks, first) => { if (!O) return; [...new Set(ks.map((k) => (/^(light|note|frame|gift|status|q):/.exec(k) || [k])[0]))].forEach((k) => thing(k, first)); tags(); if (sheetFor) sheetFor(ks); }).on('loaded', () => { if (O) { stand(); all(); } });
  const frameSig = ['', '', ''];
  // The other one put a song on: say which, once.
  let heardAt = 0; function heard(first) { const m = tune(), t = U.things.music; if (!m || !t || first || t.by !== them || m.by !== them || m.at === heardAt || U.now() - m.at > 20000) return; if (heardAt !== m.at && m.t) { heardAt = m.at; toast('put on ' + m.t, null, () => records()); } }
  function thing(k, first) {
    if (k === 'status:') statusUi(); if (k === 'music') { music(); heard(first); } if (!H) return;
    if (k === 'light:') { const l = U.get('light:lamp'), f = U.get('light:fairy'); H.light({ lamp: l && U.now() - l.at < 14 * 36e5 ? l.on : null, fairy: f ? f.on : true, fire: lit('fire') }); }
    if (k === 'note:') H.notes(U.list('note').map((n) => ({ id: n.id, x: n.d.x, c: n.d.c, fresh: n.by === them && n.at > seenAt('notes') })));
    if (k === 'gift:') H.gifts(U.list('gift').map((g) => ({ c: g.d.c, mine: g.by === me })));
    if (k === 'plant') { const p = U.get('plant'); H.plant(p ? p.n : 0); }
    if (k === 'game:four') { const g = U.get('game:four'); H.four(g ? g.b : ''); }
    if (k === 'draw') { const d = U.get('draw'); H.drawing(d && d.s); }
    if (k === 'q:') { H.asking = !answers().mine; }
    if (k === 'frame:') [1, 2, 3].forEach((n) => { const f = U.get('frame:' + n), id = f && f.p ? f.p.id : ''; if (frameSig[n - 1] === id) return; frameSig[n - 1] = id; if (!id) return H.frame(n - 1, null); U.url(f.p).then((u) => { const i = new Image(); i.onload = () => { if (frameSig[n - 1] === id && H) H.frame(n - 1, i); }; i.src = u; }).catch(() => { frameSig[n - 1] = ''; }); });
  }
  function statusUi() { if (!E.over) return; for (const role of [me, them]) { const s = U.get('status:' + role), x = s && s.until > U.now() ? s.x : ''; let el = E['st_' + role]; if (!x) { if (el) { el.remove(); E['st_' + role] = null; } continue; } if (!el) { el = E['st_' + role] = h('span', { class: 'hs-stat' }); E.over.append(el); } el.textContent = x; } top(); labels(); }

  // What is new, said beside the thing itself. The rest shows its name when you point at it.
  let tagEls = [], tagSig = '';
  function news() {
    const n = [], nm = their(), g = U.get('game:four'), q = answers(), p = U.get('plant'), d = U.things.draw;
    if (U.list('gift').some((x) => x.by === them)) n.push(['gift', 'A present for you', 1]);
    if (U.list('note').some((x) => x.by === them && x.at > seenAt('notes'))) n.push(['notes', 'A note for you', 1]);
    if (g && !g.w && g.t === me && g.n) n.push(['four', 'Your turn', 1]);
    if (q.theirs && !q.mine) n.push(['ask', nm + ' answered', 1]); else if (!q.mine) n.push(['ask', 'Today’s question', 0]); else if (q.theirs && seenAt('ask') < q.at) n.push(['ask', 'Both answers are in', 1]);
    if (d && d.by === them && d.at > seenAt('draw') && d.d && d.d.s && d.d.s.length) n.push(['draw', nm + ' drew this', 1]);
    if ([1, 2, 3].some((i) => { const f = U.things['frame:' + i]; return f && f.d && f.by === them && f.at > seenAt('frames'); })) n.push(['frames', 'A new photo', 1]);
    if (nowPlaying()) n.push(['music', SONGS[nowPlaying().tr].name, 0]); else if (tune()) n.push(['music', tune().t || 'A song', 0]);
    if (p && p.w && p.w[me] !== today() && p.w[them] === today()) n.push(['plant', 'Water me', 0]);
    return n;
  }
  function tags() { if (!E.tags) return; const n = U.loaded || U.rows.length || Object.keys(U.things).length ? news().slice(0, innerWidth < 700 ? 3 : 6) : [], sig = JSON.stringify(n); if (sig === tagSig) return; tagSig = sig; tagEls = n.map(([id, w, hot]) => ({ id, hot, el: h('button', { type: 'button', class: 'hs-tag' + (hot ? ' hot' : ''), onclick: () => visit(id) }, ico(ICON[id], 16), h('span', {}, w)) })); E.tags.replaceChildren(...tagEls.map((t) => t.el)); labels(); }

  // ---------- going to a thing and using it ----------
  const ICON = { cal: 'calendar', todo: 'list', chain: 'clock', notes: 'note', ask: 'ask', four: 'four', draw: 'draw', music: 'music', plant: 'plant', frames: 'photo', gift: 'gift', lamp: 'lamp', fire: 'fire', sofa: 'sofa', bed: 'bed', ldn: 'cloud', la: 'sun' };
  const NAME = { cal: 'Calendar', todo: 'To do', chain: 'Countdown', notes: 'Notes', ask: 'Today’s question', four: 'Four in a row', draw: 'Easel', music: 'Record player', plant: 'Our plant', frames: 'Photos', gift: 'Presents', lamp: 'Lamp', fire: 'Fire', sofa: 'Sit down', bed: 'Go to bed', ldn: 'London', la: 'Los Angeles' };
  function visit(id) {
    if (id === 'sofa' || id === 'bed') return act(id); if (!H || flat) return open(id); if (H.flat) return void H.visit(id, () => { if (/^(notes|draw|music)$/.test(id)) H.act(whoOf(me), 'reach', 900); setTimeout(() => open(id), 260); });
    let done = false; const go = () => { if (!done) { done = true; open(id); } }; H.visit(id, () => { if (id === 'plant' || id === 'lamp') return go(); go(); }); setTimeout(go, id === 'plant' || id === 'lamp' ? 1600 : 620);
  }
  function open(id) {
    if (id === 'cal') O.cal(); else if (id === 'todo') O.todo(); else if (id === 'chain') O.count(); else if (id === 'notes') notes(); else if (id === 'ask') ask(); else if (id === 'four') four(); else if (id === 'draw') draw(); else if (id === 'music') records(); else if (id === 'plant') plant(); else if (id === 'frames') frames(); else if (id === 'gift') presents();
    else if (id === 'lamp') { const v = !(H && H.sky ? H.sky.lamp : true); if (H) H.act(whoOf(me), 'reach', 900); U.thing('light:lamp', { on: v, at: U.now() }).catch(fail); } else if (id === 'fairy') { const f = U.get('light:fairy'); U.thing('light:fairy', { on: !(f ? f.on : true) }).catch(fail); }
    else if (id === 'fire') { if (H) H.act(whoOf(me), 'reach', 900); U.thing('light:fire', { on: !lit('fire') }).catch(fail); }
    else if (id === 'ldn' || id === 'la') { const r = hs && hs.rooms.find((x) => x.who === (id === 'ldn' ? 'mo' : 'semal')); if (r) O.note(r.place + ', ' + r.clock + (r.wx ? ', ' + r.wx : '')); }
  }
  let sheetFor = null; const put2 = (t, b, o, live) => { const s = sheet(t, b, { ...(o || {}), end: () => { sheetFor = null; if (o && o.end) o.end(); } }); sheetFor = live || null; return s; };

  function around() {
    const w = Object.fromEntries(news().map(([id, x]) => [id, x])), f = U.get('light:fairy'), c = hs && hs.countdown;
    const tile = (id, sub) => h('button', { type: 'button', class: 'ush-tile' + (w[id] && id !== 'music' ? ' hot' : ''), onclick: () => { closeSheet(); visit(id); } }, ico(ICON[id], 26), h('b', {}, NAME[id]), h('small', {}, id === 'ask' && w.ask === 'Today’s question' ? 'Answer it' : w[id] || sub || ''));
    const row = (icon, a, b, fn) => h('button', { type: 'button', class: 'rowbtn', onclick: () => { closeSheet(); fn(); } }, ico(icon, 22), h('span', {}, a), b && h('span', { class: 'rv' }, b), ico('chev', 18));
    put2('Around the house', [h('div', { class: 'ush-tiles' }, tile('ask', w.ask === 'Today’s question' ? '' : 'Answered'), tile('notes', U.list('note').length + ' on the board'), tile('four', 'Play'), tile('music', 'Put a record on'), tile('gift', 'Wrap one'), tile('draw', 'Draw together'), tile('plant', 'Water it'), tile('frames', 'Hang one'), tile('cal', hs && hs.next ? hs.next.title : 'Plans'), tile('todo', hs && hs.todos.length ? hs.todos.length + ' to do' : 'Nothing yet'), tile('chain', c ? (c.today ? 'Today' : c.days + (c.days === 1 ? ' day' : ' days')) : 'Set one'), tile('lamp', 'On or off')),
      h('div', { class: 'card rows' }, row('smile', 'What are you up to?', (U.get('status:' + me) || {}).x || '', status), row('bell', 'Ask ' + their() + ' to come in', '', nudge), row('spark', 'Fairy lights', (f ? f.on : true) ? 'On' : 'Off', () => open('fairy')), H && H.flat ? row('fire', 'The fire', lit('fire') ? 'Lit' : 'Out', () => open('fire')) : null, O.ios ? null : row('speaker', 'Sounds of the house', get('beside.air') === '0' ? 'Off' : 'On', () => { set('beside.air', get('beside.air') === '0' ? '1' : '0'); air(); }), !window.WebGL2RenderingContext ? null : row('house', 'Simpler house', H && H.flat ? 'Off' : 'On', () => { set(MODE, H && H.flat ? 'lite' : ''); set(TRY, '0'); location.reload(); }))], { wide: true });
  }
  async function nudge() { if (U.here[them]) return O.note(their() + ' is already here.'); try { const j = await U.nudge(); O.note(j.again ? 'You just asked. Give them a minute.' : 'Asked. ' + their() + ' will see it on their phone.'); } catch (e) { fail(e); } }

  function status() {
    const now = U.get('status:' + me), x = h('input', { type: 'text', class: 'field-in', maxlength: 40, placeholder: 'Or your own words', 'aria-label': 'Your own words' }), go = (v) => { closeSheet(); U.thing('status:' + me, v ? { x: v, until: U.now() + 5 * 36e5 } : null).catch(fail); };
    put2('What are you up to?', [h('p', { class: 'hint' }, 'It shows over your head for five hours.'), h('div', { class: 'ush-chips' }, ['Studying', 'At work', 'Free to talk', 'On my way home', 'Cooking', 'Out for a bit', 'Need a hug', 'Missing you'].map((v) => h('button', { type: 'button', class: 'ush-chip', 'aria-pressed': String(!!now && now.x === v && now.until > U.now()), onclick: () => go(v) }, v))), h('form', { class: 'ush-line', onsubmit: (e) => { e.preventDefault(); if (x.value.trim()) go(x.value.trim()); } }, x, h('button', { type: 'submit', class: 'btn' }, 'Show it')), now && now.until > U.now() ? h('button', { type: 'button', class: 'btn ghost', onclick: () => go(null) }, 'Take it down') : null]);
  }

  // ---------- notes on the board ----------
  function notes() {
    let c = Math.floor(Math.random() * 5); const x = h('textarea', { class: 'ush-area paper c' + c, rows: 3, maxlength: 280, placeholder: 'Leave ' + their() + ' a note', 'aria-label': 'Your note' }), list = h('div', { class: 'ush-notes' });
    const dots = [0, 1, 2, 3, 4].map((i) => h('button', { type: 'button', class: 'ush-dot c' + i, 'aria-label': ['Yellow', 'Pink', 'Blue', 'Green', 'Purple'][i] + ' paper', 'aria-pressed': String(i === c), onclick: () => { c = i; x.className = 'ush-area paper c' + c; dots.forEach((d, k) => d.setAttribute('aria-pressed', String(k === c))); } }));
    const draw1 = () => { const l = U.list('note').reverse(); list.replaceChildren(...(l.length ? l.map((n) => h('div', { class: 'ush-note c' + (n.d.c || 0) % 5 }, h('p', {}, n.d.x), h('small', {}, (n.by === me ? 'You' : their()) + ', ' + ago(n.at)), btn('ush-off', 'x', 'Take it down', () => U.thing('note:' + n.id, null).catch(fail)))) : [h('p', { class: 'hint' }, 'Nothing on the board yet.')])); };
    const add = h('button', { type: 'button', class: 'btn primary', onclick: () => { const v = x.value.trim(); if (!v) return x.focus(); U.thing('note:' + U.newId(), { x: v, c }, { tell: 'Left you a note on the wall' }).catch(fail); x.value = ''; if (H) H.act(whoOf(me), 'reach', 1100); } }, 'Pin it up');
    draw1(); put2('Notes', [x, h('div', { class: 'ush-line' }, h('div', { class: 'ush-dots' }, dots), add), list], { end: () => sawIt('notes') }, draw1); setTimeout(() => sawIt('notes'), 1500);
  }

  // ---------- the question of the day ----------
  const QS = ['What made you smile today?', 'What’s one small thing I do that you love?', 'If I walked in right now, what would we do first?', 'What song is stuck in your head this week?', 'What’s the best thing you ate this week?', 'Which day with me would you live again?', 'What’s something you’re proud of from this month?', 'Where should we wake up together next?', 'What did you want to be when you were seven?', 'What’s a smell that takes you straight back somewhere?', 'What’s one thing you want us to learn together?', 'What would you put on our kitchen shelf?', 'What’s your favourite photo of us, and why?', 'What’s something nobody asks you about?', 'If today had a colour, what would it be?', 'What’s the kindest thing someone did for you lately?', 'What do you miss most about being in the same room?', 'What’s a tiny habit of mine you’ve picked up?', 'What would our perfect Sunday look like?', 'What’s the last thing that made you laugh out loud?', 'Which film should we watch next?', 'What are you looking forward to this week?', 'What’s a place in your city you want to show me?', 'What’s something you changed your mind about?', 'What was your first thought about me?', 'What’s your comfort food, and who makes it best?', 'If we had a pet, what would we call it?', 'What’s one thing I can do to make tomorrow easier?', 'What’s a story about you I haven’t heard yet?', 'What’s the most beautiful thing you saw this week?', 'Which season feels most like us?', 'What would you cook for me tonight?', 'What’s something you want to be braver about?', 'What do you think about just before you fall asleep?', 'What’s a small win from today?', 'What would the title of our book be?', 'What’s the best advice you’ve been given?', 'What’s one thing you’d never change about us?', 'If we had one free day and no phones, what then?', 'What did you nearly text me today?', 'Which three things would you save from your room?', 'What’s your favourite sound?', 'What should our house smell like?', 'What’s a tradition you want us to have?', 'What are you grateful for today?', 'What’s the silliest thing you believe?', 'When did you last feel completely calm?', 'What do I not know that I’m good at?', 'What would you say to yourself a year ago?', 'Which meal of ours do you still think about?', 'What’s a word you love?', 'What would you like more of in your life?', 'What’s the best thing about where you live?', 'What makes you feel looked after?', 'If you could teleport for one hour, where to?', 'What’s one thing on your list you keep putting off?', 'What’s your favourite way to be hugged?', 'What’s a memory of us that always makes you smile?', 'What would you wear if I took you out tonight?', 'What’s the most you’ve ever laughed with me?', 'What’s something you admire in your family?', 'What do you want our first morning together to be like?', 'What’s a skill you wish you had by magic?', 'What was the hardest part of today?', 'What’s one promise you want us to keep?', 'What’s your favourite thing about yourself lately?', 'Which song is ours?', 'What’s the nicest message I ever sent you?', 'What’s your idea of being home?', 'What would you like me to ask you more often?', 'What’s a food you hated and now love?', 'What’s the next adventure?', 'What’s something small you’d buy me today?', 'What did you dream about last?', 'What’s one thing you’ve learnt from me?', 'When do you feel closest to me?', 'What would you do with a whole week off?', 'What’s your favourite corner of our house here?', 'What’s one thing you want to remember about this year?', 'What are three words for today?', 'Who do you want me to meet?', 'What do you want to be doing in five years?', 'What’s a little luxury you love?', 'What would you like to thank me for?', 'What always makes a bad day better?', 'If we swapped cities for a week, what would you do in mine?', 'What’s your favourite question to be asked?', 'What’s something you’d like us to do every week?', 'What’s the best present you ever got?', 'What’s on your mind right now?'];
  const theQ = () => QS[(dayNo() * 37) % QS.length];
  function answers() { const d = today(), a = U.get('q:' + me), b = U.get('q:' + them); return { mine: a && a.d === d ? a.a : '', theirs: b && b.d === d ? b.a : '', at: Math.max((U.things['q:' + me] || {}).at || 0, (U.things['q:' + them] || {}).at || 0) }; }
  function ask() {
    const box = h('div', { class: 'ush-q' }), x = h('textarea', { class: 'ush-area', rows: 3, maxlength: 500, placeholder: 'Your answer', 'aria-label': 'Your answer', 'data-first': true });
    const save = h('button', { type: 'button', class: 'btn primary wide', onclick: async () => { const v = x.value.trim(); if (!v) return x.focus(); save.disabled = true; const t = answers().theirs; try { await U.thing('q:' + me, { d: today(), a: v }, { tell: t ? 'Answered too. Both answers are in' : 'Answered today’s question' }); const q = answers(); if (q.theirs) { U.send({ t: 'q', d: today(), q: theQ(), a: { [me]: q.mine, [them]: q.theirs } }, { tell: '' }); burst(); } draw1(); } catch (e) { fail(e); } save.disabled = false; } }, 'Answer');
    const draw1 = () => { const a = answers(); box.replaceChildren(h('p', { class: 'ush-ask' }, theQ()), ...(a.mine && a.theirs ? [me, them].map((r) => h('div', { class: 'ush-ans ' + whoOf(r) }, h('b', {}, r === me ? 'You' : their()), h('p', {}, r === me ? a.mine : a.theirs))).concat(h('p', { class: 'hint' }, 'Kept in your messages. A new one comes tomorrow.')) : a.mine ? [h('div', { class: 'ush-ans ' + whoOf(me) }, h('b', {}, 'You'), h('p', {}, a.mine)), h('p', { class: 'hint' }, their() + ' hasn’t answered yet. You’ll both see the answers when they have.')] : [h('p', { class: 'hint' }, a.theirs ? their() + ' has answered. Answer to see it.' : 'You see each other’s answer once you have both answered.'), x, save])); if (a.mine && a.theirs) setTimeout(() => sawIt('ask'), 600); };
    draw1(); put2('Today’s question', box, {}, (ks) => { if (ks.some((k) => k.startsWith('q:'))) draw1(); });
  }
  const burst = () => { if (!H || !on) return; if (!H.flat) return H.burst([7.4, 3, 7.4], 12); const e = H.who[whoOf(me)].headAt, a = H.G.yaw; H.burst([e.x + Math.sin(a) * 1.2, e.y - .25, e.z + Math.cos(a) * 1.2], 12); };

  // ---------- four in a row ----------
  const wins = (b, p) => { const at = (x, y) => (x >= 0 && x < 7 && y >= 0 && y < 6 ? b[x + y * 7] : ''); for (let y = 0; y < 6; y++) for (let x = 0; x < 7; x++) if (at(x, y) === p) for (const [a, c] of [[1, 0], [0, 1], [1, 1], [1, -1]]) if ([1, 2, 3].every((i) => at(x + a * i, y + c * i) === p)) return [0, 1, 2, 3].map((i) => x + a * i + (y + c * i) * 7); return null; };
  const ch = (r) => (r === 'host' ? 'h' : 'g'), empty4 = '.'.repeat(42);
  function four() {
    const box = h('div', { class: 'ush-four' }); let busy = false;
    const move = async (c) => {
      const cur = U.get('game:four') || { b: empty4, t: me, n: 0, s: { host: 0, guest: 0 } }; if (busy || cur.w || cur.t !== me) return; let y = 0; while (y < 6 && cur.b[c + y * 7] !== '.') y++; if (y === 6) return;
      const b = cur.b.slice(0, c + y * 7) + ch(me) + cur.b.slice(c + y * 7 + 1), w = wins(b, ch(me)) ? me : b.includes('.') ? '' : 'draw', g = { b, t: w ? me : them, n: cur.n + 1, last: c + y * 7, w, s: w === me ? { ...cur.s, [me]: (cur.s[me] || 0) + 1 } : cur.s };
      busy = true; try { if (!(await U.thing('game:four', g, { was: (U.things['game:four'] || { e: 0 }).e, tell: w === me ? 'Won at four in a row' : 'Made a move. Your turn' }))) O.note(their() + ' moved first. Have another look.'); if (w === me) burst(); } catch (e) { fail(e); } busy = false; draw1();
    };
    const fresh = () => { const g = U.get('game:four'); U.thing('game:four', { b: empty4, t: g && g.w === me ? them : me, n: 0, s: (g && g.s) || { host: 0, guest: 0 } }, { was: (U.things['game:four'] || { e: 0 }).e }).then(draw1).catch(fail); };
    function draw1() {
      const g = U.get('game:four') || { b: empty4, t: me, n: 0, s: { host: 0, guest: 0 } }, win = g.w && g.w !== 'draw' ? wins(g.b, ch(g.w)) || [] : [], f = document.activeElement && document.activeElement.dataset.c;
      box.replaceChildren(h('p', { class: 'ush-turn' }, g.w ? (g.w === 'draw' ? 'A draw' : g.w === me ? 'You won' : their() + ' won') : g.t === me ? 'Your turn' : their() + '’s turn'), h('div', { class: 'ush-board', role: 'group', 'aria-label': 'Four in a row' }, [0, 1, 2, 3, 4, 5, 6].map((c) => h('button', { type: 'button', 'data-c': c, 'aria-label': 'Column ' + (c + 1), 'aria-disabled': String(!!g.w || g.t !== me), onclick: () => move(c) }, [5, 4, 3, 2, 1, 0].map((y) => { const i = c + y * 7, v = g.b[i]; return h('i', { class: (v === 'h' ? 'h' : v === 'g' ? 'g' : '') + (i === g.last ? ' last' : '') + (win.includes(i) ? ' win' : '') }); })))), h('div', { class: 'ush-line' }, h('p', { class: 'ush-score' }, h('i', { class: ch(me) }), 'You ' + (g.s[me] || 0), h('i', { class: ch(them) }), their() + ' ' + (g.s[them] || 0)), g.w || g.n === 0 ? null : null, g.w ? h('button', { type: 'button', class: 'btn primary', onclick: fresh }, 'Play again') : null));
      if (f != null) { const b = box.querySelector('[data-c="' + f + '"]'); if (b) b.focus({ preventScroll: true }); }
    }
    draw1(); put2('Four in a row', box, {}, (ks) => { if (ks.includes('game:four')) draw1(); });
  }

  // ---------- the easel ----------
  function draw() {
    const W = 1000, HT = 720, c = h('canvas', { class: 'ush-ink', width: W, height: HT, 'aria-label': 'Drawing' }), g = c.getContext('2d'), D = () => U.get('draw') || { s: [], g: 0 }; let mine = [], cur = null, col = '#23262F', w = 8, saveT = 0;
    const line = (s) => { g.lineCap = g.lineJoin = 'round'; g.strokeStyle = s.c; g.lineWidth = s.w; g.beginPath(); g.moveTo(s.p[0], s.p[1]); if (s.p.length === 2) g.lineTo(s.p[0] + .1, s.p[1]); for (let i = 2; i < s.p.length; i += 2) g.lineTo(s.p[i], s.p[i + 1]); g.stroke(); };
    const merged = () => { const d = D(), ids = new Set(d.s.map((s) => s.i)); mine = mine.filter((s) => !ids.has(s.i)); return d.s.concat(mine); };
    const redraw = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, W, HT); merged().forEach(line); if (cur) line(cur); };
    // Both may be drawing at once: what is saved is built on the newest page, and tried again if theirs came first.
    const put1 = async (make, tell) => { for (let i = 0; i < 6; i++) { if (await U.thing('draw', make(), { was: (U.things.draw || { e: 0 }).e, tell })) return redraw(); await new Promise((r) => setTimeout(r, 60 + Math.random() * 160)); } };
    const save = () => { clearTimeout(saveT); saveT = setTimeout(async () => { try { await put1(() => ({ s: merged(), g: D().g || 0 }), U.now() - +(get('beside.drew') || 0) > 36e5 ? 'Is drawing on the easel' : ''); set('beside.drew', String(U.now())); } catch (e) { fail(e); } }, 500); };
    const at = (e) => { const r = c.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * W), Math.round((e.clientY - r.top) / r.height * HT)]; };
    c.onpointerdown = (e) => { e.preventDefault(); if (JSON.stringify(merged()).length > 26000) return O.note('The page is full. Keep it, then start a new one.'); c.setPointerCapture(e.pointerId); cur = { i: U.newId().slice(0, 6), c: col, w, p: at(e) }; line(cur); };
    c.onpointermove = (e) => { if (!cur) return; const [x, y] = at(e), n = cur.p.length; if (Math.hypot(x - cur.p[n - 2], y - cur.p[n - 1]) < 7) return; cur.p.push(x, y); line({ ...cur, p: cur.p.slice(-4) }); };
    c.onpointerup = c.onpointercancel = () => { if (!cur) return; mine.push(cur); cur = null; save(); };
    const cols = ['#23262F', '#D6463A', '#F3B557', '#79A88F', '#3F6EA6', '#B07CC6', '#FFFFFF'].map((v, i) => h('button', { type: 'button', class: 'ush-dot', style: 'background:' + v, 'aria-label': ['Black', 'Red', 'Yellow', 'Green', 'Blue', 'Purple', 'Rubber'][i], 'aria-pressed': String(v === col), onclick: (e) => { col = v; w = v === '#FFFFFF' ? 40 : size1; cols.forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } })); let size1 = 8;
    const thick = h('input', { type: 'range', min: 3, max: 30, value: 8, 'aria-label': 'How thick', oninput: () => { size1 = +thick.value; if (col !== '#FFFFFF') w = size1; } });
    const undo = () => { const s = merged(), i = s.map((q) => !!q).length - 1; if (i < 0) return; const last = s[i]; mine = mine.filter((q) => q !== last); put1(() => ({ s: merged().filter((q) => q.i !== last.i), g: D().g || 0 }), '').catch(fail); };
    const clear = () => { mine = []; put1(() => ({ s: [], g: (D().g || 0) + 1 }), '').catch(fail); };
    const keepIt = () => c.toBlob((b) => { if (!b) return; T.sendPhotos([new File([b], 'drawing.jpg', { type: 'image/jpeg' })], 'From the easel'); closeSheet(); O.note('Kept in your messages.'); }, 'image/jpeg', .9);
    redraw(); put2('Draw together', [c, h('div', { class: 'ush-line' }, h('div', { class: 'ush-dots' }, cols), thick), h('div', { class: 'ush-line' }, h('button', { type: 'button', class: 'btn sm', onclick: undo }, 'Undo'), h('button', { type: 'button', class: 'btn sm', onclick: clear }, 'New page'), h('button', { type: 'button', class: 'btn sm primary', onclick: keepIt }, 'Keep it'))], { wide: true, end: () => sawIt('draw') }, (ks) => { if (ks.includes('draw')) redraw(); });
  }

  // ---------- the plant ----------
  function plant() {
    const p = U.get('plant') || { n: 0, w: {} }, d = today(), had = p.w[me] === d; if (H) H.act(whoOf(me), 'water', 2200);
    if (!had) U.thing('plant', { n: p.n + (p.w[them] === d ? 2 : 1), w: { ...p.w, [me]: d }, since: p.since || d }, { tell: '' }).then(() => { if (p.w[them] === d) burst(); }).catch(fail);
    O.note(had ? 'You have watered it today. It likes you both.' : p.w[them] === d ? 'You both watered it today, so it grew twice as much.' : p.n ? 'Watered. It grows more when ' + their() + ' does it too.' : 'Watered for the first time. Watch it grow.');
  }

  // ---------- photos in frames ----------
  function frames() {
    const box = h('div', { class: 'ush-frames' }), draw1 = () => box.replaceChildren(...[1, 2, 3].map((n) => { const f = U.get('frame:' + n); return h('div', { class: 'ush-frame' }, h('button', { type: 'button', class: 'pic', 'aria-label': f ? 'Look at this photo' : 'Hang a photo here', onclick: () => (f ? T.ui.viewer([f.p], 0) : pick(n)) }, f ? T.ui.photo(f.p) : ico('plus', 28)), h('button', { type: 'button', class: 'btn sm', onclick: () => pick(n) }, f ? 'Change' : 'Hang one')); }));
    async function pick(n) { const [f] = await T.ui.pickPhotos(false); if (!f) return; O.note('Hanging it up.'); try { const [p] = await T.ui.upPhotos([f]); await U.thing('frame:' + n, { p }, { b: [p.id], tell: 'Hung a new photo at home' }); } catch (e) { fail(e); } }
    draw1(); put2('Photos', [h('p', { class: 'hint' }, 'They hang on the wall in both your homes here.'), box], { end: () => sawIt('frames') }, (ks) => { if (ks.some((k) => k.startsWith('frame:'))) draw1(); });
  }
  // A photo from the messages goes in the frame that changed longest ago. It is copied, so deleting the message leaves it.
  async function hang(p) { try { const n = [1, 2, 3].sort((a, b) => ((U.things['frame:' + a] || { at: 0 }).at) - ((U.things['frame:' + b] || { at: 0 }).at))[0], b = await (await fetch(await U.url(p))).arrayBuffer(), r = await U.put(b), q = { ...r, w: p.w, h: p.h, th: p.th }; await U.thing('frame:' + n, { p: q }, { b: [q.id], tell: 'Hung a new photo at home' }); O.note('It is on the wall.'); } catch (e) { fail(e); } }

  // ---------- presents ----------
  function presents() {
    const l = U.list('gift'), mineG = l.filter((g) => g.by === me).length, theirsG = l.filter((g) => g.by === them); if (!theirsG.length) return wrap();
    put2('Presents', [h('div', { class: 'ush-gifts' }, theirsG.map((g) => h('button', { type: 'button', class: 'tk-gift g' + (g.d.c || 0) % 5, onclick: () => { const r = U.rows.find((q) => q.id === g.id); closeSheet(); if (r) unwrap(r); else { U.thing('gift:' + g.id, null).catch(() => {}); O.talk(); } } }, ico('gift', 44), h('b', {}, 'From ' + their()), h('small', {}, 'Tap to open it')))), h('button', { type: 'button', class: 'btn wide', onclick: wrap }, 'Wrap one for ' + their()), mineG ? h('p', { class: 'hint' }, 'Yours is still waiting for them.') : null]);
  }
  function wrap() {
    let c = Math.floor(Math.random() * 5), f = null; const x = h('textarea', { class: 'ush-area', rows: 3, maxlength: 1000, placeholder: 'What’s inside? Write it here', 'aria-label': 'What’s inside', 'data-first': true }), pv = h('div', { class: 'ush-pv' });
    const box = h('div', { class: 'tk-gift g' + c, 'aria-hidden': 'true' }, ico('gift', 48)), dots = [0, 1, 2, 3, 4].map((i) => h('button', { type: 'button', class: 'ush-dot p' + i, 'aria-label': 'Paper ' + (i + 1), 'aria-pressed': String(i === c), onclick: () => { c = i; box.className = 'tk-gift g' + c; dots.forEach((d, k) => d.setAttribute('aria-pressed', String(k === c))); } }));
    const add = h('button', { type: 'button', class: 'btn sm', onclick: async () => { [f] = await T.ui.pickPhotos(false); pv.replaceChildren(...(f ? [h('img', { src: URL.createObjectURL(f), alt: 'Photo inside' })] : [])); } }, 'Put a photo in');
    const go = h('button', { type: 'button', class: 'btn primary wide', onclick: () => { const v = x.value.trim(); if (!v && !f) return x.focus(); const m = { t: 'g', x: v || undefined, c }, one = f; const id = U.send(m, { tell: 'Left you a present', files: one ? [one] : undefined, keep: one ? { k: 'p', x: [one] } : undefined, prep: one ? () => U.preps.p(m, [one]) : undefined }); U.thing('gift:' + id, { c }).catch(() => {}); closeSheet(); O.note('Wrapped, and waiting at home for ' + their() + '.'); } }, 'Leave it for ' + their());
    put2('Wrap a present', [box, x, h('div', { class: 'ush-line' }, h('div', { class: 'ush-dots' }, dots), add), pv, go]);
  }
  function unwrap(r) {
    const m = r.m || {}, inside = h('div', { class: 'ush-in' }, m.p && m.p.length ? T.ui.photo(m.p[0]) : null, m.x && h('p', { class: 'tk-gw' }, m.x), h('small', {}, 'From ' + their())), box = h('div', { class: 'ush-open g' + (m.c || 0) % 5 }, h('div', { class: 'lid', 'aria-hidden': 'true' }), h('div', { class: 'bx', 'aria-hidden': 'true' }), inside);
    put2('A present from ' + their(), box); requestAnimationFrame(() => setTimeout(() => { box.classList.add('go'); buzz(); burst(); }, 450)); U.unwrap(r.id).catch(() => {}); if (U.things['gift:' + r.id]) U.thing('gift:' + r.id, null).catch(() => {});
  }

  // ---------- the record player: the same bar at the same moment in both homes ----------
  // Every note is worked out from the time the record was put on, so both devices play the same thing with nothing sent.
  const SONGS = [
    { name: 'Rain on the window', words: 'Slow and soft', bpm: 72, ch: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 59, 64], [55, 59, 62, 66]], beat: 1, sc: [69, 72, 74, 76, 79, 81] },
    { name: 'Golden hour', words: 'Warm, for a late afternoon', bpm: 84, ch: [[50, 57, 61, 66], [55, 59, 62, 66], [52, 59, 62, 67], [57, 61, 64, 67]], beat: 2, sc: [74, 76, 78, 81, 83, 86] },
    { name: 'Slow dance', words: 'In three, for the two of you', bpm: 88, three: true, ch: [[53, 57, 60, 64], [50, 53, 57, 60], [55, 58, 62, 65], [48, 52, 55, 58]], beat: 0, sc: [72, 74, 77, 79, 81, 84] },
    { name: 'Snow outside', words: 'A music box for winter', bpm: 76, ch: [[48, 55, 60, 64], [57, 60, 64, 69], [53, 57, 60, 65], [55, 59, 62, 67]], beat: 0, box: true, sc: [84, 86, 88, 91, 93, 96] },
  ];
  const nowPlaying = () => { const m = U.get('music'); return m && m.on && SONGS[m.tr] && U.now() - m.at < 3 * 36e5 ? m : null; };
  const tune = () => (N ? N.on() : null); // a song from YouTube (tunes.js); the ones above are made here
  // How loud here: as set, and in the full flat a little quieter the further you are from the record player.
  const loud = () => { if (mutedHere) return 0; const v = +(get('beside.vol') || .7), f = H && H.flat ? H.who[whoOf(me)] : null; if (!f) return v; const d = (f.x - 1.6) ** 2 + (f.z - .6) ** 2; return v * (.5 + .5 / (1 + d / 26)) * (f.x < 0 || f.x > 9 ? .6 : 1); };
  let A = null;
  function music() {
    if (N) N.sync(); air(); const m = nowPlaying(), y = tune(), want = !!m && !O.busy() && document.visibilityState === 'visible' && !mutedHere; if (H) { H.playing = !!(m || y); if (H.spin) H.spin(m ? m.tr : y ? y.y.charCodeAt(4) % SONGS.length : null); for (const w of ['mo', 'semal']) H.who[w].bpm = m ? SONGS[m.tr].bpm : y ? 104 : 84; }
    if (!want) { if (A) { const a = A; A = null; clearInterval(a.t); a.out.gain.setTargetAtTime(0, a.c.currentTime, .15); setTimeout(() => a.c.close().catch(() => {}), 700); } return; }
    if (A && A.at === m.at) return; if (A) { clearInterval(A.t); A.c.close().catch(() => {}); A = null; } const C = window.AudioContext || window.webkitAudioContext; if (!C || !tapped) return;
    let c; try { c = new C(); } catch (e) { return; } const out = c.createGain(), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; out.gain.value = 0; out.gain.setTargetAtTime(+(get('beside.vol') || .7) * .5, c.currentTime, .6); lp.connect(out); out.connect(c.destination);
    const rv = c.createConvolver(), n = c.sampleRate * 2.2, ir = c.createBuffer(2, n, c.sampleRate); for (let q = 0; q < 2; q++) { const d = ir.getChannelData(q); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3; } rv.buffer = ir; const wet = c.createGain(); wet.gain.value = .22; rv.connect(wet); wet.connect(lp);
    const nb = c.createBuffer(1, c.sampleRate, c.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; const s = SONGS[m.tr], per = s.three ? 6 : 8, st = 60000 / s.bpm / 2;
    A = { c, out, at: m.at, next: 0 }; const a = A, f = (k) => 440 * 2 ** ((k - 69) / 12);
    const tone = (k, t, len, v, type, wetToo) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f(k); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + (len > 1.2 ? .25 : .008)); g.gain.exponentialRampToValueAtTime(.0005, t + len); o.connect(g); g.connect(lp); if (wetToo) g.connect(rv); o.start(t); o.stop(t + len + .05); };
    const hiss = (t, len, v, freq) => { const q = c.createBufferSource(), g = c.createGain(), b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = freq; q.buffer = nb; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0004, t + len); q.connect(b); b.connect(g); g.connect(lp); q.start(t, (t * 7) % .8, len + .02); };
    const rnd = (i) => { let x = Math.imul(i + 7 + m.tr * 977, 2654435761) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; return (x >>> 0) / 4294967296; };
    a.t = setInterval(() => {
      if (c.state === 'suspended') c.resume().catch(() => {}); const pos = (U.now() - m.at) / st; if (!a.next || a.next < pos - 1) a.next = Math.max(0, Math.ceil(pos)); while (a.next < pos + 700 / st) {
        const i = a.next++, t = c.currentTime + Math.max(.02, (i - pos) * st / 1000), bar = Math.floor(i / per), k = i % per, chd = s.ch[bar % 4], L = st / 1000, phrase = Math.floor(bar / 4) % 4;
        if (k === 0) { if (!s.box) chd.forEach((q, z) => tone(q + 12, t + z * .012, L * per * .98, .05, 'triangle', true)); tone(chd[0] - 12, t, L * 3, .2, 'sine'); }
        if (s.three && (k === 2 || k === 4)) chd.slice(1).forEach((q) => tone(q + 12, t, L * 1.6, .04, 'triangle', true)); if (!s.three && k === 5) tone(chd[0] - 12, t, L * 2, .13, 'sine');
        if (s.beat) { if (k === 0 || (s.beat > 1 && k === 5)) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + .12); g.gain.setValueAtTime(.32, t); g.gain.exponentialRampToValueAtTime(.001, t + .22); o.connect(g); g.connect(lp); o.start(t); o.stop(t + .25); } if (k === 4) hiss(t, .14, .1, 1700); if (k % 2 === 1 || s.beat > 1) hiss(t + (k % 2 ? L * .14 : 0), .035, .03, 7600); }
        const p = s.box ? .72 : .4; if (phrase !== 3 && rnd(i + phrase * 31 * per) < (k % 2 ? p * .55 : p)) { const q = s.sc[Math.floor(rnd((i % (per * 8)) * 13 + 5) * s.sc.length)]; tone(q, t + (k % 2 && !s.three ? L * .12 : 0), s.box ? 1.6 : .9, s.box ? .06 : .055, 'sine', true); if (s.box) tone(q + 12, t, .5, .018, 'sine', true); }
        if (!s.box && rnd(i * 3) < .3) hiss(t + rnd(i) * L, .012, .02, 3200);
      }
    }, 120);
  }
  // The house's own sounds, on a computer only: the fire, rain on the glass, the city far off, and feet on wood.
  let R = null;
  function air() {
    const want = !O.ios && tapped && on && H && H.flat && !O.busy() && document.visibilityState === 'visible' && get('beside.air') !== '0'; if (!want) { if (R) { const r = R; R = null; clearInterval(r.t); r.out.gain.setTargetAtTime(0, r.c.currentTime, .2); setTimeout(() => r.c.close().catch(() => {}), 900); } return; } if (R) return;
    let c; try { c = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } const out = c.createGain(); out.gain.value = 0; out.gain.setTargetAtTime(.5, c.currentTime, 1.2); out.connect(c.destination); const nb = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), d = nb.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * .97 + w * .03; d[i] = w * .35 + b * 3; }
    const bed = (type, f, q) => { const s = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain(); s.buffer = nb; s.loop = true; l.type = type; l.frequency.value = f; l.Q.value = q || .5; g.gain.value = 0; s.connect(l); l.connect(g); g.connect(out); s.start(0, Math.random() * 3); return g; }, city = bed('lowpass', 170), rain = bed('bandpass', 2600, .4), rain2 = bed('lowpass', 520), burn = bed('bandpass', 420, .7);
    const knock = (f, v, len, pan) => { const s = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + .005; s.buffer = nb; l.type = 'bandpass'; l.frequency.value = f; l.Q.value = 1.6; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0002, t + len); s.connect(l); l.connect(g); if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = Math.max(-.8, Math.min(.8, pan)); g.connect(p); p.connect(out); } else g.connect(out); s.start(t, Math.random() * 3.5, len + .05); };
    const last = { mo: [0, 0], semal: [0, 0] }, gone = { mo: 0, semal: 0 }; R = { c, out }; const r = R; let n = 0;
    r.t = setInterval(() => {
      if (!H || !H.flat) return; if (c.state === 'suspended') c.resume().catch(() => {}); const e = H.who[whoOf(me)], near = (x, z, s) => 1 / (1 + ((e.x - x) ** 2 + (e.z - z) ** 2) / s); if (n++ % 8 === 0) { const k = H.sky || {}, wet = (q) => (q ? { rain: 1, thunder: 1.3, drizzle: .5 }[q.wx] || 0 : 0), set1 = (g, v) => g.gain.setTargetAtTime(v, c.currentTime, .5), outA = e.x < 0 ? 3 : 1, outB = e.x > 9 ? 3 : 1, w = wet(k.ldn) * near(0, 3.6, 7) * outA + wet(k.la) * near(9, 3, 7) * outB; set1(rain, Math.min(.2, .06 * w)); set1(rain2, Math.min(.22, .08 * w)); set1(city, .05 + (e.x < 0 || e.x > 9 ? .16 : 0)); set1(burn, k.fire ? .10 * near(4.5, .3, 3) : 0); }
      if (H.sky && H.sky.fire && Math.random() < .16) knock(1500 + Math.random() * 2600, .16 * near(4.5, .3, 4) * Math.random(), .02 + Math.random() * .03);
      for (const w of ['mo', 'semal']) { const f = H.who[w], p = last[w], m = Math.hypot(f.x - p[0], f.z - p[1]); last[w] = [f.x, f.z]; if (m > .6 || f.a === 'sofa' || f.a === 'bed') continue; gone[w] += m; const len = f.G && f.G.run > .4 ? 1.05 : .66; if (gone[w] > len) { gone[w] = 0; const rug = f.x > 2.9 && f.x < 6.1 && f.z > 1.3 && f.z < 3.7, v = (w === whoOf(me) ? .16 : .3 * near(f.x, f.z, 5)) * (rug ? .45 : 1); knock(rug ? 160 : 210 + Math.random() * 60, v, .09); if (!rug) knock(900 + Math.random() * 300, v * .3, .03); } }
    }, 60);
  }
  // Before a call opens the mic: the record's engine closes for good, as one that is merely open makes an iPhone's call crackle.
  async function quiet() { if (N) N.quiet(); const L = [A, R].filter(Boolean); A = R = null; if (!L.length) return; L.forEach((a) => clearInterval(a.t)); try { await Promise.race([Promise.all(L.map((a) => a.c.close())), new Promise((r) => setTimeout(r, 600))]); } catch (e) { /* gone */ } }
  let tapped = false, mutedHere = false; const tap1 = () => { if (!tapped) { tapped = true; music(); air(); } }; addEventListener('pointerdown', tap1, true); addEventListener('keydown', tap1, true);
  function records() {
    const box = h('div', { class: 'ush-recs' }), vol = h('input', { type: 'range', min: 0, max: 1, step: .05, value: get('beside.vol') || .7, 'aria-label': 'How loud here', oninput: () => { set('beside.vol', vol.value); mutedHere = +vol.value === 0; if (A) A.out.gain.setTargetAtTime(+vol.value * .5, A.c.currentTime, .05); music(); } });
    const draw1 = () => { const m = nowPlaying(); box.replaceChildren(...SONGS.map((s, i) => { const p = !!m && m.tr === i; return h('button', { type: 'button', class: 'ush-rec r' + i, 'aria-pressed': String(p), onclick: () => U.thing('music', p ? { on: false, tr: i, at: m.at } : { on: true, tr: i, at: Math.round(U.now() + 600) }, { tell: p || U.now() - +(get('beside.put') || 0) < 36e5 ? '' : 'Put a record on at home' }).then(() => { if (!p) set('beside.put', String(U.now())); }).catch(fail) }, h('i', { 'aria-hidden': 'true' }), h('span', {}, h('b', {}, s.name), h('small', {}, p ? 'Playing in both homes' : s.words)), ico(p ? 'pause' : 'play', 22)); })); };
    draw1(); const loudRow = O.ios ? null : h('label', { class: 'ush-pick' }, h('span', {}, 'How loud here'), vol), own = N ? h('details', { class: 'tn-own', open: !!nowPlaying() }, h('summary', {}, h('span', {}, 'Quiet music made here'), ico('chev', 18)), box) : box, b = N ? N.sheet(own) : null;
    put2('Records', [h('p', { class: 'hint' }, 'It plays in both homes at the same moment.'), b || own, loudRow], {}, (ks) => { if (ks.includes('music')) draw1(); if (b && ks.some((k) => k === 'music' || k.startsWith('rec:'))) b.paint(); });
  }

  // ---------- a word at the top when something happens elsewhere; a soft sound on a computer ----------
  let toastT = 0; function toast(x, icon, go) { let t = E.toast; if (!t) { t = E.toast = h('button', { type: 'button', class: 'us-toast', hidden: true }); document.body.append(t); } if (O.busy()) return; const f = get('beside.face4.' + whoOf(them)) || get('beside.face3.' + whoOf(them)); t.replaceChildren(icon ? ico(icon, 22) : f ? h('img', { src: f, alt: '' }) : ico('chat', 22), h('span', {}, icon ? null : h('b', {}, their()), x)); t.onclick = () => { t.hidden = true; if (go) go(); }; t.hidden = false; t.classList.remove('in'); void t.offsetWidth; t.classList.add('in'); clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 5000); }
  function ding() { if (O.ios || O.busy() || !tapped || document.visibilityState !== 'visible' || get('beside.quiet') === '1') return; try { const c = new (window.AudioContext || window.webkitAudioContext)(), g = c.createGain(); g.connect(c.destination); [[659, 0], [988, .09]].forEach(([f, d]) => { const o = c.createOscillator(), q = c.createGain(); o.frequency.value = f; q.gain.setValueAtTime(0, c.currentTime + d); q.gain.linearRampToValueAtTime(.07, c.currentTime + d + .01); q.gain.exponentialRampToValueAtTime(.0004, c.currentTime + d + .35); o.connect(q); q.connect(g); o.start(c.currentTime + d); o.stop(c.currentTime + d + .4); }); setTimeout(() => c.close(), 900); } catch (e) { /* no sound */ } }

  // ---------- fingers, mouse and keys ----------
  // The full flat: drag to look, tap to walk or use, left thumb on the stick; on a computer also W A S D and, in Play,
  // the mouse alone. The simpler house keeps its own ways: drag to turn it, tap to walk.
  function pointer(c) {
    const P = new Map(); let moved = 0, x0 = 0, y0 = 0, gap = 0, hoverT = 0, t0 = 0;
    c.addEventListener('pointerdown', (e) => { if (E.playing) { if (E.paused) grab(); else use(); return; } P.set(e.pointerId, [e.clientX, e.clientY]); try { c.setPointerCapture(e.pointerId); } catch (q) { /* gone */ } moved = P.size > 1 ? 99 : 0; x0 = e.clientX; y0 = e.clientY; gap = 0; t0 = e.timeStamp; glide[0] = glide[1] = 0; E.hover.hidden = true; });
    c.addEventListener('pointermove', (e) => {
      if (!H) return; if (E.playing) { if (document.pointerLockElement === c) H.nudgeView(clampM(e.movementX), clampM(e.movementY), .0021); return; }
      const p = P.get(e.pointerId); if (!p) { if (e.pointerType === 'mouse') { const r = c.getBoundingClientRect(); H.lean((e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1); if (Date.now() - hoverT > 60) { hoverT = Date.now(); const k = H.pick(e.clientX - r.left, e.clientY - r.top), n = k && (k.id === whoOf(them) ? 'Hug ' + their() : k.id === whoOf(me) ? 'Wave' : NAME[k.id]); c.style.cursor = k ? 'pointer' : 'grab'; E.hover.hidden = !n; if (n) { E.hover.textContent = n; E.hover.style.transform = 'translate(' + (e.clientX - r.left + 14) + 'px,' + (e.clientY - r.top + 18) + 'px)'; } } } return; }
      const dx = e.clientX - p[0], dy = e.clientY - p[1], dt = Math.max(4, e.timeStamp - t0); t0 = e.timeStamp; P.set(e.pointerId, [e.clientX, e.clientY]); moved = Math.max(moved, Math.hypot(e.clientX - x0, e.clientY - y0)); if (P.size === 2) { const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) H.zoom(d / gap); gap = d; } else if (moved > 8) { H.nudgeView(dx, dy); if (H.flat && e.pointerType === 'touch') { glide[0] = 0; c._v = [dx / dt * 16, dy / dt * 16, e.timeStamp]; } }
    });
    const end = (e) => { const had = P.delete(e.pointerId); if (c._v && e.timeStamp - c._v[2] < 60 && !P.size) { glide[0] = c._v[0] * .8; glide[1] = c._v[1] * .5; } c._v = null; if (!had || e.type === 'pointercancel' || moved > 8 || !H) return; const r = c.getBoundingClientRect(), k = H.pick(e.clientX - r.left, e.clientY - r.top); if (!k) return; if (k.floor) { H.walk(...k.floor); ping(e.clientX - r.left, e.clientY - r.top); } else if (k.id === whoOf(them)) act('hug'); else if (k.id === whoOf(me)) act('wave'); else visit(k.id); };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end); c.addEventListener('pointerleave', () => { E.hover.hidden = true; if (H) H.lean(0, 0); });
    c.addEventListener('wheel', (e) => { if (!H) return; e.preventDefault(); if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) H.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .012 : .0022))); else H.nudgeView((H.flat ? 1 : -1) * e.deltaX * .6, 0); }, { passive: false });
  }
  const clampM = (v) => Math.max(-140, Math.min(140, v || 0)); // a mouse sometimes reports one wild jump
  function thumb(el) { // the left thumb: how far you push is how fast you go
    let id = null, cx = 0, cy = 0; const k = el.firstChild, set1 = (x, y) => { const n = Math.hypot(x, y), m = Math.min(1, n / 42), a = n ? x / n * m : 0, b = n ? y / n * m : 0; k.style.transform = 'translate(' + a * 38 + 'px,' + b * 38 + 'px)'; if (H) H.keys(m > .14 ? [a, -b] : null, n > 60); };
    el.addEventListener('pointerdown', (e) => { if (id != null) return; id = e.pointerId; try { el.setPointerCapture(id); } catch (q) { /* gone */ } const r = el.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; el.classList.add('on'); E.dot.classList.add('see'); set1(e.clientX - cx, e.clientY - cy); e.preventDefault(); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) set1(e.clientX - cx, e.clientY - cy); }); const off = (e) => { if (e.pointerId !== id) return; id = null; el.classList.remove('on'); k.style.transform = ''; if (H) H.keys(null); }; el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('lostpointercapture', off);
  }
  function keyboard() {
    const K = new Set(), MAP = { arrowup: [0, 1], w: [0, 1], arrowdown: [0, -1], s: [0, -1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] }; let run = false; const go = () => { if (!H) return; const v = [0, 0]; K.forEach((k) => { v[0] += MAP[k][0]; v[1] += MAP[k][1]; }); H.keys(v[0] || v[1] ? v : null, run); if (K.size) E.dot.classList.add('see'); };
    const DO = { e: use, h: () => act('hug'), q: () => act('wave'), f: () => act('five'), g: () => act('dance'), v: () => E.view.click(), p: () => play(!E.playing), enter: () => { if (E.playing) quick(); else O.talk(); } };
    addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase(), typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName); if (!on || !H) return; if (k === 'escape' && E.playing && !T.ui.sheetOpen() && !O.sheetOpen()) { if (typing) quick(false); else play(false); return; }
      if (e.key === 'Shift' && !run) { run = true; if (K.size) go(); } if (e.metaKey || e.ctrlKey || e.altKey || typing || T.ui.sheetOpen() || O.sheetOpen()) return; const w = e.target.closest && e.target.closest('.talk,.tabbar,.sheet,button,a'); if (MAP[k]) { if (w && !w.closest('.hs-stage')) return; e.preventDefault(); if (!K.has(k)) { K.add(k); go(); } } else if (H.flat && DO[k] && !e.repeat && !w) { e.preventDefault(); DO[k](); }
    });
    addEventListener('keyup', (e) => { if (e.key === 'Shift') { run = false; if (K.size) go(); } if (K.delete(e.key.toLowerCase())) go(); }); addEventListener('blur', () => { run = false; if (K.size) { K.clear(); go(); } });
    document.addEventListener('pointerlockchange', () => { if (!E.playing || document.pointerLockElement) return; if (E.paused || T.ui.sheetOpen() || O.sheetOpen()) { E.paused = true; return; } play(false); });
  }
  // Play: the whole window is the flat, the mouse looks and the keys walk, until Escape.
  function grab() { E.paused = false; const c = E.canvas; try { const p = c.requestPointerLock && c.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch(() => { try { const q = c.requestPointerLock(); if (q && q.catch) q.catch(() => { E.paused = true; }); } catch (e) { E.paused = true; } }); } catch (e) { E.paused = true; } }
  function play(v) {
    if (!!E.playing === !!v || (v && (!H || !H.flat))) return; E.playing = v; E.paused = false; document.body.classList.toggle('hs-playing', v); O.place(); E.box.classList.remove('typing'); set('beside.coach', '9'); if (E.tip) { E.tip.remove(); E.tip = null; }
    if (v) { E.hover.hidden = true; E.keys.classList.remove('gone'); setTimeout(() => E.keys.classList.add('gone'), 9000); grab(); E.canvas.focus({ preventScroll: true }); } else if (document.pointerLockElement) document.exitPointerLock(); requestAnimationFrame(size);
  }
  function quick(v) { const o = v !== false; E.box.classList.toggle('typing', o); if (o) { if (H) H.keys(null); E.say.focus(); } else { E.say.blur(); E.canvas.focus({ preventScroll: true }); } }
  // How to move, said once or twice and never again.
  function coach() { const n = +(get('beside.coach') || 0); if (n > 1 || !on || !H || !H.flat || E.tip) return; set('beside.coach', String(n + 1)); const touch = window.matchMedia && matchMedia('(hover:none)').matches, t = E.tip = h('button', { type: 'button', class: 'hs-tip', onclick: () => t.remove() }, h('b', {}, 'Have a walk around'), h('span', {}, touch ? 'Left thumb on the circle to walk. Drag anywhere to look. Tap a thing to use it.' : 'W A S D to walk, drag to look, E to use what is in front of you. Press Play for the whole window.')); E.stage.append(t); setTimeout(() => t.classList.add('gone'), 9000); setTimeout(() => t.remove(), 9600); }
  function ping(x, y) { const p = h('i', { class: 'hs-ping', style: 'left:' + x + 'px;top:' + y + 'px' }); E.over.append(p); setTimeout(() => p.remove(), 500); }

  setInterval(() => { if (O && on) { top(); tags(); statusUi(); } }, 30000);
  window.BesideHome = { boot, show, board, playing: () => !!E.playing, isFlat: () => flat, side: () => E.side, unwrap, hang, wrap, draw, open, music, quiet, toast, status, house: () => H, today, theQ };
})();
