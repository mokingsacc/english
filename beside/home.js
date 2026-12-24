/* Home: the front page, and the way into the game. The front page is their little house, whole and still (house3d.js):
   everything in it opens with a tap, and everything they can do together is one tap away. Step inside, and it is a
   first-person flat (flat3d.js, flat-folk.js, flat-life.js), fetched quietly behind the front page beforehand. us.js
   keeps and locks what is in both, talk.js shows the messages; this file joins them: hugs, notes, the record player, the
   plant, presents, the question of the day, games, a drawing, photos in frames, and walking and looking about.
   Mo, 21 Dec 2026: "make the house here like a 3d game please, where we can do things and leave eachother messages".
   Mo, 22 Dec 2026: "i want the landing page to be like of a 3d house like it was before and then when i press it we can
   jump in into the game", "i want the game play to be a feature of the app not the whole thing", and "whatwevr features
   we can access in the game play we should be able to access it outside of the gameplay". */
(() => {
  'use strict';
  if (window.BesideHome) return;
  const U = window.BesideUs, T = window.BesideTalk, N = window.BesideTunes, { h, ico, pic, btn, sheet, closeSheet, clock, ago, Z } = T.ui, L = window.BesideLook;
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  const other = (r) => (r === 'host' ? 'guest' : 'host'), whoOf = (r) => (r === 'host' ? 'mo' : 'semal');
  let O = null, H = null, D = null, F = null, inn = false, E = {}, hs = null, on = false, flat = false, me = 'host', them = 'guest'; // D: the house on the front page. F: the flat. H: the one being looked at. inn: inside, in the game
  // What is being written is kept on this device until it is sent, so closing a window or losing the page loses nothing.
  const draft = (el, k) => { k = 'beside.draft.' + k; const v = get(k); if (v && !el.value) el.value = v; el.addEventListener('input', () => { if (el.value) set(k, el.value); else forget(k); }); return el; };
  const forget = (k) => { try { localStorage.removeItem(k); } catch (e) { /* private mode */ } }, undraft = (k) => forget('beside.draft.' + k);
  const waits = (what) => (r) => { if (r === 'wait') O.note('No connection. ' + what + ' when you’re back online.'); return r; };
  const their = () => O.them(), fail = (e) => O.note(e && e.name === 'TypeError' && /fetch|load|network/i.test(e.message) ? 'No connection. Try again in a moment.' : (e && e.message) || 'That didn’t work. Try again.');
  // One day for both of them, wherever they are: it turns at 4 in the morning in London, 8 in the evening in Los Angeles.
  const today = () => new Date(U.now() - 4 * 36e5).toISOString().slice(0, 10), dayNo = () => Math.floor((U.now() - 4 * 36e5) / 864e5);

  // ---------- starting ----------
  const script = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(src)); document.head.append(s); });
  function can3d() { try { const c = document.createElement('canvas'), g = c.getContext('webgl2') || c.getContext('webgl'); if (!g) return false; const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return true; } catch (e) { return false; } }
  function boot(root, o) {
    O = o; me = o.role; them = other(me); E.root = root; if (N) N.boot({ role: me, them: their, busy: () => O.busy(), fail, note: (x) => O.note(x), volume: loud, sheet: () => records(), music, changed: () => { size(); tags(); } }); build(); T.face(faceOf()); if (can3d()) front(); else picture();
  }
  // No 3D on this device: the picture of the house stays up in its place, and More has everything that is in it.
  function picture() { flat = true; H = D = null; still(); E.still.src = shot(); E.root.classList.remove('ready'); E.root.classList.add('plain'); E.front.hidden = E.canvas.hidden = E.step.hidden = true; E.still.alt = 'Your home. Everything in it is under More.'; E.stage.addEventListener('click', (e) => { if (e.target === E.stage) around(); }); size(true); tags(true); }
  // The flat wants WebGL 2 and a fair graphics chip. On a device that stopped twice while opening it, or that asked for
  // the simpler house, Step inside walks about in the front page's own house; with no 3D at all there is only the picture.
  const MODE = 'beside.flat.mode', TRY = 'beside.flat.try', phone = Math.min(screen.width, screen.height) < 600 || /iPhone|iPad|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) /* an iPad says it is a Mac */, mouse = !!window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches; let lost = 0, lostD = 0, okT = 0, gl2 = null;
  const strong = () => { if (gl2 == null) try { const g = document.createElement('canvas').getContext('webgl2'); gl2 = !!g && !!(g.getExtension('EXT_color_buffer_float') || g.getExtension('EXT_color_buffer_half_float')) && g.getParameter(g.MAX_TEXTURE_SIZE) >= 4096; const x = g && g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } catch (e) { gl2 = false; } return gl2; };
  const fullOk = () => get(MODE) !== 'lite' && +(get(TRY) || 0) < 2 && lost < 2 && !!window.DecompressionStream && strong();
  const fonts = () => (document.fonts && document.fonts.load ? Promise.race([Promise.all(['700 40px Figtree', '500 30px Fraunces'].map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 1500))]).catch(() => {}) : Promise.resolve());
  const pause = (ms) => new Promise((r) => setTimeout(r, ms)), once = {}, js = (src) => once[src] || (once[src] = script(src).catch((e) => { delete once[src]; throw e; }));
  const eyes = (is, o) => ({ me: whoOf(me), onPose: (p) => { if (is() === H) posed(p); }, onFrame: (c) => { if (is() === H) frame(c); }, onDraw: () => { if (is() === H) labels(); }, slow: () => (window.BesideGames && window.BesideGames.isOpen() ? 500 : T.ui.sheetOpen() || O.sheetOpen() ? 100 : 0), ...o });
  const faceOf = () => 'things/' + whoOf(them) + '.webp'; // the round picture of them, the same one everywhere

  // The front page's house: small, so it is there almost at once; until then, the picture of it from last time.
  async function front() {
    still(); top();
    try { await Promise.all([js('vendor/three.r128.min.js'), js('house3d.js?v=4')]); D = window.BesideHouse.make(E.front, eyes(() => D, { onHeart: landed })); } catch (e) { if (navigator.onLine === false || /\.js\b/.test(String(e && e.message))) return againSoon(); console.warn('Beside: the house stays flat.', e); return picture(); }
    clearTimeout(soonT); soonT = soon = 0; E.root.classList.remove('plain');
    E.front.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!D) return; if (inn && (H === D || lostD > 1)) { leave(true); O.place(); } try { D.stop(); } catch (q) { /* gone */ } if (H === D) H = null; D = null; if (++lostD > 2) return picture(); E.root.classList.remove('ready'); E.front = fresh(E.front); setTimeout(back, 900); });
    const d = D, back = () => (document.visibilityState === 'visible' ? front() : document.addEventListener('visibilitychange', back, { once: true })); setTimeout(() => { if (D === d) lostD = 0; }, 60000);
    H = H || D; size(true); D.front(!inn, inset); feed(D); if (H === D) { stand(); H.settle(); } tags(true); runs(); requestAnimationFrame(() => requestAnimationFrame(() => E.root.classList.add('ready'))); if (wanted) { want(false); enter(); }
    fonts().then(() => { if (D) { D.redo(); setTimeout(keepStill, 2500); } }); setTimeout(welcome, 1300); setTimeout(ahead, 1800); pics();
  }
  // Its code didn't arrive: the picture of it stands in, with the counts over the walls, and it is asked for again.
  let soon = 0, soonT = 0;
  function againSoon() { E.root.classList.add('plain'); size(true); walls(); clearTimeout(soonT); soonT = setTimeout(front, Math.min(60000, 5000 * 2 ** soon++)); if (wanted) { want(false); O.note('The house is still on its way. Try again in a moment.'); } }
  addEventListener('online', () => { if (soonT && !D && !flat) { soon = 0; clearTimeout(soonT); front(); } });
  const fresh = (old) => { const c = old.cloneNode(false); old.replaceWith(c); pointer(c); return c; };
  // The picture that stands in for it while it opens: how it looked last time, or the one that comes with the page.
  const STILL = 'beside.still';
  const shot = (phone) => { const h1 = new Date().getUTCHours(); return 'house-' + (h1 > 7 && h1 < 16 ? 'd' : 'n') + (phone ? 'p' : '') + '.webp?v=3'; }; // day or night in London, and from a phone's angle
  function still() { let q = null; try { q = JSON.parse(get(STILL) || 'null'); } catch (e) { /* not kept */ } if (!E.still.src) E.still.src = (q && q.u) || shot(innerWidth < 600); E.at = q && q.u && q.v[0] === innerWidth && q.v[1] === innerHeight ? q.at : null; skyUi(); }
  function keepStill() { if (!D || H !== D || inn || !on || document.visibilityState !== 'visible' || O.busy()) return; try { const p = D.still(), r = E.stage.getBoundingClientRect(); if (p.u) set(STILL, JSON.stringify({ u: p.u, at: [p.at[0] + r.left, p.at[1] + r.top, p.at[2], p.at[3]], v: [innerWidth, innerHeight] })); } catch (e) { /* no room for it */ } }

  // Behind the front page: once it is up and nobody is busy, the flat's files are fetched one after another, and on a
  // computer the flat itself is made ready too, so that stepping in takes a moment and not a wait.
  let making = null, warm = false;
  const idle = (ms) => new Promise((ok) => { const go = () => (window.requestIdleCallback ? requestIdleCallback(() => ok(), { timeout: 4000 }) : setTimeout(ok, 60)); setTimeout(go, ms); });
  const quietNow = () => on && !O.busy() && document.visibilityState === 'visible' && !(navigator.connection && navigator.connection.saveData);
  // The pictures the windows open with, fetched once the house is up, so no window opens half drawn.
  const pics = () => idle(2500).then(() => { if (quietNow()) ['cal', 'todo', 'chain', 'notes', 'ask', 'draw', 'music', 'plant', 'frames', 'gift', 'lamp', 'status', 'all', 'mugs', 'games', 'hug', 'wave', 'five', 'dance', 'sofa', 'bed'].forEach((n) => { new Image().src = 'things/' + n + '.webp?v=1'; }); });
  async function ahead() {
    if (ahead.on || F || flat || !fullOk()) return; ahead.on = true;
    try {
      await idle(0); const calmly = async () => { while (!quietNow() && !inn) await pause(1500); }; await calmly();
      for (const f of FLAT) { await calmly(); await (await fetch(f, { priority: 'low' })).arrayBuffer(); } await idle(200); await scripts(); await window.BesideFlat.ahead(calmly);
      if (phone || inn || F || making) return; let still1 = 0; while (still1 < 3) { await pause(700); still1 = quietNow() && !inn && Date.now() - moved > 1500 && !T.ui.sheetOpen() && !O.sheetOpen() ? still1 + 1 : 0; if (inn || F || making) return; } await idle(0); await flatReady();
    } catch (e) { ahead.on = false; /* no connection: it comes when they step in */ }
  }
  let moved = 0; for (const ev of ['pointermove', 'pointerdown', 'keydown']) addEventListener(ev, () => { moved = Date.now(); if (wanted && ev !== 'pointermove') want(false); }, { passive: true, capture: true });
  const FLAT = ['vendor/three.r180.min.js', 'flat3d.js?v=3', 'flat-folk.js?v=2', 'flat-life.js?v=4'], scripts = async () => { for (const f of FLAT) await js(f); };
  // Makes the flat (once). It stays made on a computer; a phone gives its memory back a minute after leaving.
  function flatReady() { return F ? Promise.resolve(F) : making || (making = make1().finally(() => { making = null; })); }
  async function make1() {
    const n = +(get(TRY) || 0), settled = () => { clearTimeout(okT); set(TRY, '0'); }; set(TRY, String(n + 1)); addEventListener('pagehide', settled, { once: true }); let f = null;
    try { await Promise.all([scripts(), fonts()]); f = await window.BesideFlat.make(E.canvas, eyes(() => F, { onLoad: (k) => { E.bar.style.transform = 'scaleX(' + Math.max(.04, k * .9) + ')'; }, onView: viewUi })); } catch (e) { if (/fetch|load|network|\.(bin|json|avif|webp|js)\b/i.test(String(e && e.message))) set(TRY, String(n)); /* a download cut short says nothing about the device */ E.canvas = fresh(E.canvas); throw e; }
    okT = setTimeout(settled, 12000); F = f; F.wrapHere = true; F.size(innerWidth, innerHeight); feed(F);
    E.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (F !== f) return; lost++; if (inn && H === F) { leave(); O.note('The flat had to close. Step in again in a moment.'); } drop(); });
    warm = true; runs(); await pause(500); warm = false; runs(); if (!inn && F === f && F.tier === 's') { if (O.busy()) drop(); else later(); } return F; // drawn a few times unseen, so the first look has nothing left to prepare
  }
  function drop() { clearTimeout(okT); set(TRY, '0'); if (!F) return; const f = F; F = null; try { f.stop(); } catch (e) { /* gone */ } E.canvas = fresh(E.canvas); }

  // ---------- stepping in, and out again ----------
  let going = 0, dropT = 0, freed = 0, wanted = false;
  const want = (v) => { wanted = v; const s = E.home.querySelector('.hs-step span'); if (s) s.textContent = v ? 'Opening' : 'Step inside'; }; // Step inside, pressed before the house is there: it opens as soon as it is
  const later = () => { if (!F || F.tier !== 's') return; clearTimeout(dropT); dropT = setTimeout(() => { if (!inn) drop(); }, 60000); };
  // Where I stand when I come in: my own place, so that two who come in at once are not in the same one, or the next if somebody is in it.
  const DOORS = [[6.6, 5.0, -2.45], [5.95, 5.02, -2.6], [6.62, 4.42, -2.45], [5.3, 5.0, -2.75]];
  function door(h1) { const o = h1.who[whoOf(them)], L = me === 'host' ? DOORS : [DOORS[1], DOORS[0], DOORS[3], DOORS[2]], [x, z, r] = (/^(sofa|bed)$/.test(o.a) ? null : L.find((p) => Math.hypot(p[0] - o.x, p[1] - o.z) > .6)) || L[0]; return { a: 'stand', v: 2, x, z, r }; }
  const layout = (v) => { const a = E.stage.getBoundingClientRect(); document.body.classList.toggle('hs-in', v); E.root.classList.toggle('in', v); stay = true; O.place(); const b = E.stage.getBoundingClientRect(); size(true); stay = false; if (D) D.shift(b.left + b.width / 2 - a.left - a.width / 2, b.top + b.height / 2 - a.top - a.height / 2); };
  // The way in is one move of the camera: the page lets go of the house, the little one of you gets up and goes to the end
  // of the sofa, and the camera comes down behind them. There the flat takes over with the same figure at the same size,
  // and goes on into their eyes. The way out is the same move backwards, and then you see yourself go back to the sofa.
  const calm = !!window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches, body = document.body.classList, FLY = 900, OUT = 500;
  let ending = null; // what is still to do on the way out
  const inside = (h1) => { h1.size(innerWidth, innerHeight); feed(h1); theirs(U.pose[them], true, h1); h1.put(whoOf(me), door(h1), true); if (h1.mode() !== 'eyes') h1.view('eyes'); }; // the flat made ready for the moment it is seen
  async function enter() {
    if (inn || flat) return; if (!D) return want(true); if (ending) ending(true); T.recEnd(true); inn = true; const n = ++going, full = fullOk(), quick1 = full && !!F; clearTimeout(dropT); quietBubbles(); closeSheet(); E.hover.hidden = true; E.root.classList.remove('real'); E.box.classList.remove('back');
    if (quick1) inside(F); D.front(false); if (full) { D.door(); D.close(quick1 ? .55 : 1.35, quick1 ? FLY : 1200, quick1 ? 'in' : 'both'); } else D.lookAt({ x: 6.4, y: 1.7, z: 6.4, d: 15 });
    body.remove('hs-back'); body.add('hs-go'); setTimeout(() => { body.remove('hs-go'); if (n === going) layout(true); }, 170);
    if (full && mouse) play(true); music(); if (!full) return walkHere(n);
    E.bar.style.transform = ''; const slow = setTimeout(() => { if (n === going) E.root.classList.add('wait'); }, 900);
    try { if (quick1) await pause(FLY * .5); else { await pause(1000); if (n !== going) return; await flatReady(); if (n !== going) return; inside(F); } } catch (e) { console.warn('Beside: the simpler house instead.', e); if (n === going) { play(false); O.note('Couldn’t open the flat just now, so here is the little house.'); walkHere(n); } return; } finally { clearTimeout(slow); if (n === going) E.root.classList.remove('wait'); }
    if (n !== going || !F || !D) return; if (quick1) { warm = true; runs(); await pause(FLY * .2); } else { D.close(.55, 550, 'in'); await pause(190); } warm = false; if (n !== going || !F) return; // the last of the way down, and the flat takes over in the middle of it
    if (D) D.keys(null); H = F; U.stand(F.pose()); runs(); F.intro(1.25); if (E.held) E.held(); viewUi(); statusUi(); tags(true); E.root.classList.add('real', 'just'); setTimeout(() => E.root.classList.remove('just'), 1450); music(); setTimeout(() => { if (H === F) runs(); }, 900); setTimeout(coach, 2600);
  }
  function walkHere(n) { setTimeout(() => { if (n !== going || !inn) return; D.lookAt(null); D.stand(); E.root.classList.add('here2'); tags(true); E.canvas.blur(); setTimeout(coach, 1200); }, 700); } // the simpler house: walk about in this one
  function leave(now) {
    if (!inn) { if (now && ending) ending(true); return; } inn = false; going++; play(false); const held = document.activeElement; let endT = 0;
    if (E.tip) { E.tip.remove(); E.tip = null; } E.root.classList.remove('wait'); quietBubbles(); if (H) H.keys(null); if (D) D.keys(null);
    const f = !now && !calm && D && H === F && F, at = f ? f.pose().a : '', b = f ? f.outro(OUT / 1000) : null; // your eyes let go of you
    H = D; tagEls = []; useId = ''; E.use.hidden = true; U.stand({ a: 'sofa' }); body.add('hs-bye');
    if (D) { feed(D); theirs(U.pose[them], true); if (!b) D.put(whoOf(me), { a: 'sofa' }, true); else { if (at === 'sofa' || at === 'bed') D.put(whoOf(me), { a: at }, true); else D.door(true); D.close((b.from + (b.to - b.from) * .52) / 3.04); } }
    ending = (cut = now) => { // and the little house takes over, at the size you were
      ending = null; clearTimeout(endT); body.remove('hs-bye', 'hs-go'); E.root.classList.remove('real', 'here2'); const a = E.stage.getBoundingClientRect(); if (cut || !D) { body.remove('hs-in'); E.root.classList.remove('in'); if (D) { D.lookAt(null); D.front(true, inset); } }
      else { body.add('hs-back'); setTimeout(() => body.remove('hs-back'), 1100); layout(false); if (b) { const r = E.stage.getBoundingClientRect(), s = E.canvas.style; s.left = a.left - r.left + 'px'; s.top = a.top - r.top + 'px'; s.width = a.width + 'px'; s.height = a.height + 'px'; setTimeout(() => { s.left = s.top = s.width = s.height = ''; }, 400); } D.away(b ? 1200 : 900); }
      if (D && b && at !== 'sofa') cut ? D.put(whoOf(me), { a: 'sofa' }, true) : setTimeout(() => { if (!inn && H === D && D) D.visit('sofa'); }, 700);
      if (held && !inn && (held === E.canvas || held === E.out || held === E.front)) E.step.focus({ preventScroll: true }); // back where you stepped in from
      tags(true); statusUi(); runs(); music(); setTimeout(runs, 700); setTimeout(() => { size(); keepStill(); }, 4000); later();
    };
    runs(); if (b) endT = setTimeout(ending, OUT * .72); else ending();
  }
  // Only what can be seen is drawn: the front page's house, or the flat, and both for the moment one becomes the other.
  let fadeT = 0; const seen = () => on && document.visibilityState === 'visible';
  function runs() { const v = seen(); if (H !== runs.was) { runs.was = H; fadeT = Date.now() + 760; } const both = Date.now() < fadeT; if (D) D.run(v && (H === D || both)); if (F) F.run(v && (H === F || (both && !inn) || warm)); }
  function build() {
    E = { ...E, front: h('canvas', { class: 'hs-canvas hs-front', role: 'img', 'aria-label': 'Your home. Tap a thing to open it, or anywhere else to step inside. Everything in it is also under More.' }), canvas: h('canvas', { class: 'hs-canvas hs-game', tabindex: '-1', role: 'img', 'aria-label': 'Inside your flat. The arrow keys walk, and Escape leaves. Everything in it is also under More.' }), still: document.querySelector('#pre img') || h('img', { alt: '' }), skyA: h('i'), skyB: h('i'), stars: h('i', { class: 'st' }), title: h('h1', {}), sub: h('p', {}), tags: h('div', { class: 'hs-tags' }), over: h('div', { class: 'hs-over', 'aria-live': 'polite' }), hover: h('span', { class: 'hs-hover', hidden: true }), bar: h('i'), dot: h('i', { class: 'hs-dot', 'aria-hidden': 'true' }) };
    E.load = h('div', { class: 'hs-load', role: 'status' }, h('p', {}, 'Opening the door'), h('span', {}, E.bar));
    // the hearts on each wall, counted: the wall in London holds the ones for Mo, the wall in Los Angeles the ones for Semal
    E.wall = {}; for (const [w, n] of [['mo', 'London'], ['semal', 'Los Angeles']]) { const b = h('b', {}, '0'); E.wall[w] = { b, n: 0, el: h('button', { type: 'button', class: 'hs-wall ' + w, onclick: () => O.hearts() }, h('span', {}, n), ' ', ico('heartf', 15), ' ', b) }; }
    E.use = h('button', { type: 'button', class: 'hs-use', hidden: true, onclick: () => use() }, h('kbd', {}, 'E'), h('span', {}));
    E.stick = h('div', { class: 'hs-stick', 'aria-hidden': 'true' }, h('i')); thumb(E.stick);
    E.view = btn('hs-r hs-view', 'eye', 'See yourself from behind', () => { if (H && H.flat) H.view(H.mode() === 'eyes' ? 'back' : 'eyes'); }); E.out = h('button', { type: 'button', class: 'hs-out', onclick: () => leave() }, ico('chevl', 20), h('span', {}, 'Leave'));
    E.keys = h('div', { class: 'hs-keys', 'aria-hidden': 'true' }, [['W A S D', 'walk'], ['Shift', 'run'], ['E', 'use'], ['H', 'hug'], ['Q', 'wave'], ['F', 'high five'], ['G', 'dance'], ['V', 'view'], ['Enter', 'talk'], ['Esc', 'free the mouse']].map(([a, b]) => h('span', {}, a.split(' ').map((x) => h('kbd', {}, x)), b)));
    const A = [['hug', 'Hug'], ['wave', 'Wave'], ['five', 'High five'], ['dance', 'Dance'], ['sofa', 'Sit'], ['bed', 'Sleep'], ['all', 'More']];
    E.acts = h('div', { class: 'hs-acts', role: 'toolbar', 'aria-label': 'Do something' }, A.map(([i, l]) => h('button', { type: 'button', 'aria-label': l, onclick: i === 'all' ? around : () => act(i) }, pic(i, 46, true), h('span', {}, l))));
    E.say = h('input', { type: 'text', maxlength: 1000, 'aria-label': 'Say something', enterkeyhint: 'send', autocomplete: 'off' });
    E.form = h('form', { class: 'hs-say', onsubmit: (e) => { e.preventDefault(); if (T.sendWords(E.say.value)) { E.say.value = ''; sayUi(); } if (E.playing) quick(false); } }, btn('hs-r', 'smile', 'What are you up to?', status), h('label', {}, E.say), E.heart = btn('hs-r hot', 'heart', 'Send a heart', () => heart(E.heart)), E.go = h('button', { type: 'submit', class: 'hs-r go', 'aria-label': 'Send', hidden: true }, ico('send', 20)));
    const sayUi = () => { const v = !!E.say.value.trim(); E.go.hidden = !v; E.heart.hidden = v; }; E.say.addEventListener('input', sayUi);
    E.ring = h('div', { class: 'hs-ring', role: 'group', 'aria-label': 'Call' }, ...[['phone', 'voice', 'Voice call'], ['video', 'video', 'Video call']].map(([i, k, l]) => h('button', { type: 'button', 'data-call': k, 'aria-label': l, title: l, onclick: () => O.ring(k) }, ico(i, 24))));
    // the front page: the way in and what is new, then the things done most, each by its own picture; the rest is under More
    const Q = [['heart', 'Heart', (e) => heart(e.currentTarget), 'Send a heart'], ['hug', 'Hug', () => act('hug')], ['games', 'Games', () => open('four')], ['music', 'Music', () => open('music')], ['notes', 'Notes', () => open('notes')], ['all', 'More', around]];
    E.step = h('button', { type: 'button', class: 'hs-pill hs-step', onclick: () => enter() }, pic('door', 26), h('span', {}, 'Step inside')); E.news = h('div', { class: 'hs-news' }, E.step);
    E.mic = h('button', { type: 'button', class: 'hs-pill hs-mic', 'aria-label': 'Hold to talk, or press to record. It goes as a voice note.' }, ico('mic', 22), h('span', {}, 'Hold to talk')); E.mic.hidden = !T.canRecord(); E.row = h('div', { class: 'hs-row' }, E.news, E.mic); T.holdMic(E.mic, E.row);
    E.home = h('div', { class: 'hs-home' }, E.row, h('div', { class: 'hs-quick', role: 'toolbar', 'aria-label': 'Together' }, Q.map(([i, l, f, say]) => h('button', { type: 'button', 'data-do': i, 'aria-label': say || null, onclick: f }, pic(i, 48), h('span', {}, l)))));
    E.head = h('header', { class: 'hs-top' }, h('div', {}, E.title, E.sub), E.ring, E.days = h('button', { type: 'button', class: 'hs-days', hidden: true, onclick: () => open('chain') }, pic('chain', 22), h('span', {})));
    E.dock = h('div', { class: 'hs-dock' }, h('div', { class: 'hs-pad' }, E.stick, E.use), E.acts, E.home, E.form);
    E.box = h('div', { class: 'hs' }, h('div', { class: 'hs-sky', 'aria-hidden': 'true' }, E.skyA, E.skyB, E.stars), h('div', { class: 'hs-stage' }, E.still, E.front, E.canvas, E.dot, E.tags, E.wall.mo.el, E.wall.semal.el, E.over, E.hover, E.head, h('div', { class: 'hs-tools' }, E.out, h('p', { class: 'hs-free', 'aria-hidden': 'true' }, 'Click to look around. Escape to leave.'), E.view, btn('hs-r', 'phone', 'Voice call', () => O.ring('voice')), btn('hs-r', 'video', 'Video call', () => O.ring('video'))), E.load, E.keys, E.dock), E.side = h('aside', { class: 'hs-side', 'aria-label': 'Messages' }));
    E.still.className = 'hs-still'; E.still.removeAttribute('style'); E.root.prepend(E.box); if (E.pre = document.getElementById('pre')) E.pre.remove(); E.stage = E.box.children[1]; pointer(E.front); pointer(E.canvas); keyboard(); if (window.ResizeObserver) { const o = new ResizeObserver(() => size()); o.observe(E.stage); o.observe(E.dock); o.observe(E.head.firstChild); if (E.cards = document.getElementById('cardStack')) { const q = new ResizeObserver(() => { const n = E.cards.offsetHeight; document.body.style.setProperty('--cards', (n ? n + 10 : 0) + 'px'); size(); }); q.observe(E.cards); } } requestAnimationFrame(() => size());
  }
  // What the house may fill on the front page: under the names and above the buttons, or beside them on a phone held sideways.
  let inset = { t: 0, r: 0, b: 0, l: 0 }, sized = '', midD = 0;
  let stay = false; // the house keeps its place on the screen for now: it flies on from there
  function size(force) {
    if (!E.stage || ending) return; const r = E.stage.getBoundingClientRect(); if (r.width < 40) return; const w = Math.round(r.width), h1 = Math.round(r.height), hd = E.head.getBoundingClientRect(), dk = { l: E.dock.offsetLeft, t: E.dock.offsetTop, w: E.dock.offsetWidth }, typing = document.documentElement.classList.contains('kb-up');
    if (!inn && !typing && hd.height) { const by = innerHeight <= 520 && dk.w < w * .7, free = w - dk.l - dk.w, tn = document.querySelector('body > .tn'), under = Math.max(tn && tn.offsetWidth > 240 ? tn.offsetTop + tn.offsetHeight : 0, E.cards && E.cards.offsetHeight ? E.cards.offsetTop + E.cards.offsetHeight : 0), left = (by ? h1 : dk.t) - under, small = !!under && left < 200; E.root.classList.toggle('small', small); E.root.classList.toggle('none', small && left < 90); inset = { t: Math.round(Math.max((E.days.hidden ? E.head.firstChild : E.days).getBoundingClientRect().bottom, under) - r.top + (small ? 10 : 42)), b: by ? 10 : Math.round(h1 - dk.t + 6), l: !by && dk.l > 100 ? dk.l + 6 : 6, r: by ? w - dk.l + 6 : free > 100 ? free + 6 : 6 }; const fw = w - inset.l - inset.r, fh = h1 - inset.t - inset.b, at = E.at ? [E.at[0] - r.left, E.at[1] - r.top, E.at[2], E.at[3]] : [inset.l + fw * .0175, inset.t + fh * .015, fw * .965, fh * .97]; ['left', 'top', 'width', 'height'].forEach((k, i) => { E.still.style[k] = at[i] + 'px'; });
      if (!D) { const k = Math.min(at[2] / 900, at[3] / 696); for (const [w, x] of [['mo', -225], ['semal', 225]]) { const e = E.wall[w].el, y = 8 + .35 * (225 - e.offsetWidth / 2 / k) - 348; e.style.transform = 'translate(' + Math.round(at[0] + at[2] / 2 + x * k) + 'px,' + Math.round(at[1] + at[3] / 2 + y * k - 6) + 'px) translate(-50%,-100%)'; } } }
    const s1 = [w, h1, inn, JSON.stringify(inset)].join(); if (!force && s1 === sized) return; const glide = !force && sized.startsWith([w, h1, inn, ''].join()); sized = s1; if (D && !typing) { D.size(w, h1); if (!inn) D.front(true, inset, glide || stay); }
    const mid = dk.l + dk.w / 2, by2 = midD - mid; if (glide && !inn && Math.abs(by2) > 20 && E.dock.animate && !matchMedia('(prefers-reduced-motion:reduce)').matches) E.dock.animate([{ transform: 'translateX(' + by2 + 'px)' }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(.22,.8,.24,1)' }); midD = mid; if (F && H === F) F.size(w, h1);
  }
  function show(v) { on = v; if (v) top(); if (!v) { T.recEnd(true); if (wanted) want(false); if (inn || ending) leave(true); quietBubbles(); if (O && O.busy() && F && F.tier === 's') { clearTimeout(dropT); drop(); } /* a phone needs its memory for the call */ } runs(); if (v && H) { size(); stand(); all(); } music(); }
  document.addEventListener('visibilitychange', () => { runs(); music(); });

  // ---------- where the two of them are ----------
  const asleep = (role) => { const r = (hs || early()).rooms.find((x) => x.who === whoOf(role)); return !!r && r.late; };
  let stoodAt = 0, stoodT = 0;
  function posed(p) { clearTimeout(stoodT); const go = () => { stoodAt = Date.now(); U.stand(p); if (U.pose) U.pose[me] = p; }, w = 110 - (Date.now() - stoodAt); if (w <= 0) go(); else stoodT = setTimeout(go, w); }
  // On the front page I am on the sofa; they are where they are. Away and late there, they are in bed.
  function stand() { if (!H) return; if (H === D && !inn && !stand.done) { stand.done = true; D.put(whoOf(me), { a: 'sofa' }, true); } theirs(U.pose[them], true); }
  function theirs(p, now, h1) { const H1 = h1 || H; if (!H1) return; const here = U.here[them] > 0; if (!here && asleep(them)) p = { a: 'bed' }; else if (!p) p = { a: 'sofa' }; else if (!here && p.a === 'bed') p = { a: 'sofa' }; if (!H1.flat && p.v === 2) { if (p.m && Math.hypot(...p.m) > .05) return; p = { ...p, x: p.x / 9 * 14.2, z: p.z / 7.5 * 14.2 }; } H1.put(whoOf(them), p, now); }
  U.on('here', (role, p, first) => { if (role === them && p) theirs(p, !!first); }).on('who', () => { const h1 = U.here[them] > 0; if (h1 !== E.was) { E.was = h1; if (h1) { if ((!on || inn) && !O.sheetOpen() && !T.ui.sheetOpen()) toast(their() + ' is here', 'house'); /* on the front page the title says it */ U.stand(H ? H.pose() : { a: 'sofa' }); } else theirs(U.pose[them]); } top(); }).on('live', () => { if (U.live && H) U.stand(H.pose()); });

  // ---------- a hug, a high five, a dance ----------
  const WORDS = { hug: 'hugged you', five: 'high fived you', wave: 'waved', dance: 'wants to dance', heart: 'sent you a heart' };
  let leftAt = 0;
  function act(k) {
    if (!H && !/^(hug|five|wave)$/.test(k)) return; const w = whoOf(me), here = U.here[them] > 0; // with the house still on its way, a hug goes all the same
    if (k === 'sofa' || k === 'bed') { if (H.who[w].a === k) H.stand(); else H.visit(k); return; }
    if (k === 'dance') { const s = H.who[w].a === 'dance' ? 'stand' : 'dance'; if (/^(sofa|bed)$/.test(H.who[w].a)) H.stand(); H.state(w, s); if (s === 'dance') { U.do('dance'); if (!nowPlaying() && !here) O.note('Put a record on too. It plays for both of you.'); } return; }
    if (k === 'wave') { if (H) H.act(w, 'wave', 2300); U.do('wave'); return; }
    if (H && H.together(w, k) === false) return; buzz(); if (here) { U.do(k); if (!H) O.note('Sent to ' + their() + '.'); return; }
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
  function heart(b) { // from a picture it beats once; from a small button it shows a tick (the app does that)
    const p = b && b.querySelector('.pic'); if (p && b.classList.contains('sent')) return; if (!O.heart(p ? null : b)) return; if (H) H.throwHeart(whoOf(me)); U.do('heart'); if (p) { b.classList.add('sent'); setTimeout(() => b.classList.remove('sent'), 1500); }
  }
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
    if (on && H && (inn || !T.isShown())) { if (!mine || !r.e) speak(r.role, x, 5000 + x.length * 70); } else if (!mine && !T.isShown()) toast(x, null, () => O.talk());
    if (!mine) ding();
  }).on('typing', (role, v) => { if (role !== them || !on || !H || (!inn && T.isShown())) return; const w = whoOf(them); if (v) { if (!says[w] || says[w].dots) { speak(them, '', 7000); says[w].dots = true; says[w].el.classList.add('dots'); says[w].el.firstChild.append(h('i'), h('i'), h('i')); } } else if (says[w] && says[w].dots) hush(w); });
  // On opening, their last unread words wait over their head.
  function waiting() { if (!on || !H || waiting.done || !U.loaded) return; waiting.done = true; const n = U.unread(), r = [...U.rows].reverse().find((q) => q.role === them && q.m && !q.del && q.m.t !== 'h' && q.m.t !== 'c'); if (n && r && !T.isShown()) speak(them, (n > 1 ? n + ' messages. ' : '') + T.gist(r).slice(0, 110), 0); }
  function put(el, x, y, low = 1e5) { const W = E.stage.clientWidth, w = el.offsetWidth / 2 + 8; y = Math.min(y, low); el.style.transform = 'translate(' + Math.round(Math.max(w, Math.min(W - w, x))) + 'px,' + Math.round(Math.max(96, y)) + 'px) translate(-50%,-100%)'; }
  // Two of them over two heads close together: side by side, each on its own person's side, or one above the other when there is no room.
  let mineL = true;
  function apart([a, b]) {
    const W = E.stage.clientWidth, wa = a[0].offsetWidth, wb = b[0].offsetWidth, tall = Math.max(a[0].offsetHeight, b[0].offsetHeight) + 5; if (Math.abs(a[1] - b[1]) >= (wa + wb) / 2 + 6 || Math.abs(a[2] - b[2]) >= tall) return;
    if (wa + wb + 22 > W) { a[2] = Math.max(96 + tall, a[2], b[2]); b[2] = a[2] - tall; return; }
    if (Math.abs(a[1] - b[1]) > 6) mineL = a[1] < b[1]; const [l, r, wl, wr] = mineL ? [a, b, wa, wb] : [b, a, wb, wa], m = Math.max(wl + 11, Math.min(W - wr - 11, (l[1] + r[1]) / 2)); l[1] = m - 3 - wl / 2; r[1] = m + 3 + wr / 2; l[2] = r[2] = Math.min(l[2], r[2]);
  }
  function labels() {
    if (!H || !on) return; const up = []; for (const w in says) if (Date.now() > says[w].until) hush(w);
    for (const role of [me, them]) { const w = whoOf(role), s = E['st_' + role], el = says[w] ? says[w].el : s; if (s) s.hidden = !!says[w]; if (el) up.push([el, ...H.at(w)]); }
    if (up.length === 2) apart(up); const f = inn ? E.dock.offsetTop : 0, low = f > 150 ? f - 8 : 1e5; for (const l of up) put(...l, low); // a label never slides under the bar at the bottom
    if (!H.flat) { if (inn) for (const t of tagEls) put(t.el, ...H.spot(t.id).slice(0, 2), low); else float(up); if (!inn) { const wide = Math.max(E.wall.mo.el.offsetWidth, E.wall.semal.el.offsetWidth) / 2; for (const w of ['mo', 'semal']) { const at = (k) => (w === 'mo' ? H.point(-.35, H.top + .1, k) : H.point(k, H.top + .1, -.35)), u = innerWidth < 700 ? 8.7 : 10.4, [a, b] = at(u), [c, d] = at(u - 2); E.wall[w].el.style.transform = 'translate(' + Math.round(Math.max(wide + 5, Math.min(E.stage.clientWidth - wide - 5, a))) + 'px,' + Math.round(b + (d - b) / Math.abs(c - a) * wide - 6) + 'px) translate(-50%,-100%)'; } } return; } // just clear of the wall's sloping edge
    let l = 0, q = 0; const W = E.stage.clientWidth, top = innerWidth < 700 ? 132 : 150; for (const t of tagEls) { const [x, y, d] = H.spot(t.id), off = x < 0 || x > W, side = off ? (x < 0 ? 'l' : 'r') : '', hide = H.filming() || (off && !t.hot) || (!off && d > 7.5); if (t.side !== side + hide) { t.side = side + hide; t.el.className = 'hs-tag' + (t.hot ? ' hot' : '') + (side ? ' ' + side : ''); t.el.style.visibility = hide ? 'hidden' : ''; } if (hide) continue; if (off) t.el.style.transform = 'translate(' + (x < 0 ? 10 : W - 10) + 'px,' + (top + 44 * (x < 0 ? l++ : q++)) + 'px)' + (x < 0 ? '' : ' translateX(-100%)'); else put(t.el, x, y, low); }
  }
  // Over the front page's house: each beside its own thing, and never on top of another or of what is said over their heads.
  function float(up) {
    const W = E.stage.clientWidth, box = (el, x, y) => { const w = el.offsetWidth / 2 + 8, q = Math.max(w, Math.min(W - w, x)); return [q - w + 5, y - el.offsetHeight, q + w - 5, y]; }, got = up.map(([el, x, y]) => box(el, x, Math.max(96, y)));
    for (const t of tagEls) { let [x, y] = H.spot(t.id); if (/^(ask|four)$/.test(t.id)) y += t.el.offsetHeight + 8; /* in front of the table, so the two on the sofa stay in view */ let b = box(t.el, x, y); for (let i = 0; i < 6; i++) { const o = got.find((g) => b[0] < g[2] && b[2] > g[0] && b[1] < g[3] + 6 && b[3] > g[1] - 6); if (!o) break; y = o[1] - 7; b = box(t.el, x, y); } got.push(b); put(t.el, x, y); }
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
  // Before the board has come: what the clocks alone can say, so the title never waits for the server.
  const early = () => { try { return window.BesideBoard.house() || { rooms: [] }; } catch (e) { return { rooms: [] }; } };
  function top() {
    if (!E.title) return; if (document.documentElement.classList.contains('no-link')) { E.title.textContent = 'Welcome to Beside'; E.sub.textContent = 'You only do this once on each device.'; return; } const r = (hs || early()).rooms.find((x) => x.who === whoOf(them)), nm = their(), here = U.here[them] > 0 && !U.cut;
    if (U.cut) { E.title.textContent = 'No connection'; E.sub.textContent = 'What you write is kept, and goes when it’s back.'; E.root.classList.remove('here'); return; } if (!r) { E.title.textContent = nm; return; }
    E.title.textContent = nm + (here ? ' is here' : r.late ? ' is asleep' : ' is awake'); const s = U.get('status:' + them), st = s && s.until > U.now() ? s.x : '';
    E.sub.replaceChildren(r.clock, h('span', { class: 'at' }, ' in ' + r.place), r.wx ? ', ' + r.wx : '', st && (!here || flat) ? '. ' + st : ''); E.ring.setAttribute('aria-label', 'Call ' + nm); E.say.placeholder = 'Say something to ' + nm; E.root.classList.toggle('here', here); E.root.classList.toggle('late', !!r.late && !here);
    const c = hs && hs.countdown, w = c && !c.past ? (c.left ? c.left + ' until ' : 'Today: ') + c.title : ''; if (E.days.hidden === !!w) { E.days.hidden = !w; size(); } if (E.days.lastChild.textContent !== w) E.days.lastChild.textContent = w;
  }
  const told = new WeakMap(), of = (h1) => { let t = told.get(h1); if (!t) told.set(h1, t = { board: '', sky: '', frame: ['', '', ''] }); return t; };
  function board(x) { hs = x; top(); walls(); if (H) { boardOn(H); if (!U.here[them]) theirs(U.pose[them]); } }
  function boardOn(h1) {
    if (!hs) return; const m = hs.month, R = Object.fromEntries(hs.rooms.map((r) => [r.who, r])), sig = JSON.stringify([m, hs.todos, hs.countdown, (hs.hearts || []).map((q) => q.id)]), t = of(h1);
    if (sig !== t.board) { t.board = sig; h1.calendar({ ...m, first: m.first }); h1.todos(hs.todos.slice().reverse(), hs.todos.length - 4); h1.chain(hs.countdown && !hs.countdown.past ? (hs.countdown.today ? 1 : hs.countdown.days) : null); h1.hearts(hs.hearts || []); }
    h1.clocks(R.mo.h + R.mo.mi / 60, R.semal.h + R.semal.mi / 60); const k = [R.mo.kind, R.semal.kind, Math.floor(Date.now() / 300000)].join(); if (k !== t.sky) { t.sky = k; h1.light({ t: Date.now(), wx: { ldn: R.mo.kind, la: R.semal.kind } }); } skyUi();
  }
  // How many hearts are on each wall. A new one is counted when it lands there, not when it sets off.
  const onWall = (w) => ((hs && hs.hearts) || []).filter((q) => q.who === w).length; let wallT = 0;
  function walls(w) { if (!E.wall) return; for (const k of w ? [w] : ['mo', 'semal']) { const q = E.wall[k], n = onWall(k); if (n === q.n && q.said) continue; if (n > q.n && !w && q.said && D && H === D && !inn && on) { clearTimeout(wallT); wallT = setTimeout(() => { walls('mo'); walls('semal'); }, 2600); continue; } q.said = true; q.b.textContent = n; q.el.setAttribute('aria-label', (k === 'mo' ? 'London' : 'Los Angeles') + ' ' + n + (n === 1 ? ' heart' : ' hearts') + ' for ' + (k === whoOf(me) ? 'you' : their()) + ' today. See them all'); if (n > q.n) { q.el.classList.remove('bump'); void q.el.offsetWidth; q.el.classList.add('bump'); } q.n = n; } }
  const landed = (w) => walls(w);
  // One calm sky: the one outside this window, with the other city's daylight low on its own side of the house.
  function skyUi() {
    if (!E.skyA || !L) return; const mine = hs && hs.rooms.find((r) => r.mine), far = me === 'host' ? 'America/Los_Angeles' : 'Europe/London', k = L.sky(mine && mine.kind, L.sun(L.PLACE[far], Date.now()), me === 'host' ? 'right' : 'left');
    E.skyA.style.background = k.base; E.skyB.style.background = k.glow; const rs = document.documentElement.style; rs.setProperty('--sky', k.base); rs.setProperty('--skyglow', k.glow); E.stars.style.opacity = k.stars; if (D && D.ground) D.ground(k.tone); L.bar(on && !flat && !inn ? k.top : null);
  }
  if (L) L.on(() => { if (O && !flat) skyUi(); });

  // ---------- the things ----------
  const seenAt = (k) => +(get('beside.seen.' + k) || 0), sawIt = (k) => { set('beside.seen.' + k, String(U.now())); tags(); };
  const KEYS = ['light:', 'note:', 'frame:', 'gift:', 'plant', 'game:four', 'draw', 'q:'];
  function feed(h1) { boardOn(h1); KEYS.forEach((k) => into(h1, k)); } // everything there is, into a house that has just been made or come back to
  function all() { [...KEYS, 'music', 'status:'].forEach((k) => thing(k, true)); tags(); top(); waiting(); }
  U.on('things', (ks, first) => { if (!O) return; [...new Set(ks.map((k) => (/^(light|note|frame|gift|status|q):/.exec(k) || [k])[0]))].forEach((k) => thing(k, first)); tags(); if (sheetFor) sheetFor(ks); const m = U.things['q:' + me]; if (get('beside.qwait') && m && !m.wait) { const d = get('beside.qwait'); forget('beside.qwait'); if (d === today()) bothIn(); } }).on('loaded', () => { if (O) { stand(); all(); } });
  // The other one put a song on: say which, once.
  let heardAt = 0; function heard(first) { const m = tune(), t = U.things.music; if (!m || !t || first || t.by !== them || m.by !== them || m.at === heardAt || U.now() - m.at > 20000) return; if (heardAt !== m.at && m.t) { heardAt = m.at; toast('put on ' + m.t, null, () => records()); } }
  function thing(k, first) {
    if (k === 'status:') statusUi(); if (k === 'music') { music(); heard(first); } if (H) into(H, k);
  }
  function into(H, k) {
    if (k === 'light:') { const l = U.get('light:lamp'), f = U.get('light:fairy'); H.light({ lamp: l && U.now() - l.at < 14 * 36e5 ? l.on : null, fairy: f ? f.on : true, fire: lit('fire') }); }
    if (k === 'note:') H.notes(U.list('note').map((n) => ({ id: n.id, x: n.d.x, c: n.d.c, fresh: n.by === them && n.at > seenAt('notes') })));
    if (k === 'gift:') H.gifts(U.list('gift').map((g) => ({ c: g.d.c, mine: g.by === me })));
    if (k === 'plant') { const p = U.get('plant'); H.plant(p ? p.n : 0); }
    if (k === 'game:four') { const g = U.get('game:four'); H.four(g ? g.b : ''); }
    if (k === 'draw') { const d = U.get('draw'); H.drawing(d && d.s); }
    if (k === 'q:') { H.asking = !answers().mine; }
    if (k === 'frame:') { const sig = of(H).frame; [1, 2, 3].forEach((n) => { const f = U.get('frame:' + n), id = f && f.p ? f.p.id : ''; if (sig[n - 1] === id) return; sig[n - 1] = id; if (!id) return H.frame(n - 1, null); U.url(f.p).then((u) => { const i = new Image(); i.onload = () => { if (sig[n - 1] === id && (H === D || H === F)) H.frame(n - 1, i); }; i.src = u; }).catch(() => { sig[n - 1] = ''; }); }); }
  }
  function statusUi() { if (!E.over) return; for (const role of [me, them]) { const s = U.get('status:' + role), x = s && s.until > U.now() ? s.x : ''; let el = E['st_' + role]; if (!x) { if (el) { el.remove(); E['st_' + role] = null; } continue; } if (!el) { el = E['st_' + role] = h('span', { class: 'hs-stat' }); E.over.append(el); } el.textContent = x; } top(); labels(); }

  // What is new, said beside the thing itself. The rest shows its name when you point at it.
  let tagEls = [], tagSig = '';
  function news() {
    const n = [], nm = their(), q = answers(), p = U.get('plant'), d = U.things.draw;
    if (U.list('gift').some((x) => x.by === them)) n.push(['gift', 'A present for you', 1]);
    if (U.list('note').some((x) => x.by === them && x.at > seenAt('notes'))) n.push(['notes', 'A note for you', 1]);
    const gm = window.BesideGames ? window.BesideGames.news().sort((a, b) => b.hot - a.hot) : []; if (gm.length) n.push(['four', gm.length > 1 && gm[1].hot ? gm.filter((x) => x.hot).length + ' games waiting' : gm[0].line, gm[0].hot]);
    if (q.theirs && !q.mine) n.push(['ask', nm + ' answered', 1]); else if (!q.mine) n.push(['ask', 'Today’s question', 0]); else if (q.theirs && seenAt('ask') < q.at) n.push(['ask', 'Both answers are in', 1]);
    if (d && d.by === them && d.at > seenAt('draw') && d.d && d.d.s && d.d.s.length) n.push(['draw', nm + ' drew this', 1]);
    if ([1, 2, 3].some((i) => { const f = U.things['frame:' + i]; return f && f.d && f.by === them && f.at > seenAt('frames'); })) n.push(['frames', 'A new photo', 1]);
    if (nowPlaying()) n.push(['music', SONGS[nowPlaying().tr].name, 0]); else if (tune()) n.push(['music', tune().t || 'A song', 0]);
    if (p && p.w && p.w[me] !== today() && p.w[them] === today()) n.push(['plant', 'Water me', 0]);
    return n;
  }
  // On the front page the first one says it in words, and the rest are their picture.
  function tags(anew) {
    if (!E.tags || (!U.loaded && !U.rows.length && !Object.keys(U.things).length)) return; const l = news(), hot = l.filter((x) => x[2]), most = innerWidth < 700 ? 3 : 4, n = inn ? l.slice(0, innerWidth < 700 ? 3 : 6) : hot.concat(l.filter((x) => x[0] === 'ask' && !x[2])).slice(0, most), over = !inn && !!H && !H.flat, sig = [inn, over] + JSON.stringify(n); if (!anew && sig === tagSig) return; tagSig = sig;
    tagEls = !inn && !over ? [] : n.map(([id, w, hot], i) => ({ id, hot, el: h('button', { type: 'button', class: 'hs-tag' + (hot ? ' hot' : '') + (over && i ? ' o' : ''), 'aria-label': w, onclick: () => visit(id) }, pic(PIC[id], over && i ? 30 : 26), h('span', {}, w)) })); E.tags.replaceChildren(...tagEls.map((t) => t.el));
    E.news.replaceChildren(E.step, ...(inn || over ? [] : n.map(([id, w, hot]) => h('button', { type: 'button', class: 'hs-pill', onclick: () => visit(id) }, pic(PIC[id], 26), h('span', {}, w), hot ? h('i', { class: 'new', 'aria-hidden': 'true' }) : null)))); labels();
  }

  // ---------- going to a thing and using it ----------
  const PIC = { ...Object.fromEntries(['cal', 'todo', 'chain', 'notes', 'ask', 'draw', 'music', 'plant', 'frames', 'gift', 'lamp', 'fire', 'sofa', 'bed'].map((k) => [k, k])), four: 'games' };
  const NAME = { cal: 'Calendar', todo: 'To do', chain: 'Countdown', notes: 'Notes', ask: 'Today’s question', four: 'Games', draw: 'Easel', music: 'Record player', plant: 'Our plant', frames: 'Photos', gift: 'Presents', lamp: 'Lamp', fire: 'Fire', sofa: 'Sit down', bed: 'Go to bed', ldn: 'London', la: 'Los Angeles' };
  function visit(id) {
    if (id === 'sofa' || id === 'bed') return act(id); if (!H || flat || !inn) return open(id); if (H.flat) return void H.visit(id, () => { if (/^(notes|draw|music)$/.test(id)) H.act(whoOf(me), 'reach', 900); setTimeout(() => open(id), 260); });
    let done = false; const go = () => { if (!done) { done = true; open(id); } }; H.visit(id, () => { if (id === 'plant' || id === 'lamp') return go(); go(); }); setTimeout(go, id === 'plant' || id === 'lamp' ? 1600 : 620);
  }
  function open(id) {
    if (id === 'cal') O.cal(); else if (id === 'todo') O.todo(); else if (id === 'chain') O.count(); else if (id === 'notes') notes(); else if (id === 'ask') ask(); else if (id === 'four') { if (window.BesideGames) window.BesideGames.open(); } else if (id === 'draw') draw(); else if (id === 'music') records(); else if (id === 'plant') plant(); else if (id === 'frames') frames(); else if (id === 'gift') presents();
    else if (id === 'lamp') { const v = !(H && H.sky ? H.sky.lamp : true); if (H) H.act(whoOf(me), 'reach', 900); U.thing('light:lamp', { on: v, at: U.now() }).catch(fail); } else if (id === 'fairy') { const f = U.get('light:fairy'); U.thing('light:fairy', { on: !(f ? f.on : true) }).catch(fail); }
    else if (id === 'fire') { if (H) H.act(whoOf(me), 'reach', 900); U.thing('light:fire', { on: !lit('fire') }).catch(fail); }
    else if (id === 'ldn' || id === 'la') { const r = hs && hs.rooms.find((x) => x.who === (id === 'ldn' ? 'mo' : 'semal')); if (r) O.note(r.place + ', ' + r.clock + (r.wx ? ', ' + r.wx : '')); }
  }
  const simple = () => !fullOk();
  let sheetFor = null; const put2 = (t, b, o, live) => { const s = sheet(t, b, { ...(o || {}), end: () => { sheetFor = null; if (o && o.end) o.end(); } }); sheetFor = live || null; return s; };

  function around() {
    const all1 = news(), w = Object.fromEntries(all1.map(([id, x]) => [id, x])), new1 = new Set(all1.filter((x) => x[2]).map((x) => x[0])), f = U.get('light:fairy'), up1 = U.get('status:' + me);
    const TILE = { four: 'Games', music: 'Music', notes: 'Notes', ask: 'Question', gift: 'Presents', draw: 'Draw', plant: 'Plant', frames: 'Photos', cal: 'Calendar', todo: 'To do', chain: 'Countdown', lamp: 'Lamp' };
    const tile = (id) => h('button', { type: 'button', class: 'ush-tile', 'aria-label': TILE[id] + (w[id] ? ', ' + w[id] : ''), onclick: () => { closeSheet(); visit(id); } }, pic(PIC[id], 56), h('b', {}, TILE[id]), new1.has(id) ? h('i', { class: 'new', 'aria-hidden': 'true' }) : null);
    const row = (icon, a, b, fn) => h('button', { type: 'button', class: 'rowbtn', onclick: () => { closeSheet(); fn(); } }, ico(icon, 22), h('span', {}, a), b && h('span', { class: 'rv' }, b), ico('chev', 18));
    const flip = (icon, a, on1, fn) => h('label', { class: 'rowbtn' }, ico(icon, 22), h('span', {}, a), h('input', { type: 'checkbox', class: 'sw', role: 'switch', checked: on1, onchange: fn }));
    const DOES = [['hug', 'Hug'], ['wave', 'Wave'], ['five', 'High five'], ['dance', 'Dance'], ['sofa', 'Sit'], ['bed', 'Sleep']];
    put2('Everything here', [h('div', { class: 'ush-does', role: 'group', 'aria-label': 'Do something together' }, DOES.filter(([k]) => !flat || /^(hug|wave|five)$/.test(k)).map(([k, l]) => h('button', { type: 'button', onclick: () => { closeSheet(); setTimeout(() => act(k), 220); } }, pic(k, 64), h('span', {}, l)))),
      h('div', { class: 'ush-tiles' }, Object.keys(TILE).map(tile)),
      h('div', { class: 'rows group' }, row('smile', 'What are you up to?', up1 && up1.until > U.now() ? up1.x : '', status), row('bell', 'Ask ' + their() + ' to come in', '', nudge),
        h('details', { class: 'ush-more' }, h('summary', { class: 'rowbtn' }, ico('spark', 22), h('span', {}, 'Lights and sounds'), ico('chev', 18)), flip('spark', 'Fairy lights', f ? f.on : true, () => open('fairy')), strong() ? flip('fire', 'The fire', lit('fire'), () => open('fire')) : null, O.ios || !strong() ? null : flip('speaker', 'Sounds inside', get('beside.air') !== '0', () => { set('beside.air', get('beside.air') === '0' ? '1' : '0'); air(); }), !strong() ? null : flip('house', 'Simpler house inside', simple(), () => { const v = !simple(); if (inn) leave(); lost = 0; set(MODE, v ? 'lite' : ''); set(TRY, '0'); if (v) drop(); O.note(v ? 'Step inside now opens the simpler house.' : 'Step inside now opens the full flat.'); ahead.on = false; ahead(); })),
        row('sliders', 'Calls and setup', '', () => O.setup()))], { size: 'm' });
  }
  async function nudge() { if (U.here[them]) return O.note(their() + ' is already here.'); try { const j = await U.nudge(); O.note(j.again ? 'You just asked. Give them a minute.' : 'Asked. ' + their() + ' will see it on their phone.'); } catch (e) { fail(e); } }

  function status() {
    const now = U.get('status:' + me), x = h('input', { type: 'text', class: 'field-in', maxlength: 40, placeholder: 'Or your own words', 'aria-label': 'Your own words' }), go = (v) => { closeSheet(); U.thing('status:' + me, v ? { x: v, until: U.now() + 5 * 36e5 } : null, { keep: true }).then(waits(their() + ' will see it')).catch(fail); };
    put2('What are you up to?', [h('div', { class: 'ush-chips' }, ['Studying', 'At work', 'Free to talk', 'On my way home', 'Cooking', 'Out for a bit', 'Need a hug', 'Missing you'].map((v) => h('button', { type: 'button', class: 'ush-chip', 'aria-pressed': String(!!now && now.x === v && now.until > U.now()), onclick: () => go(v) }, v))), h('form', { class: 'ush-line', onsubmit: (e) => { e.preventDefault(); if (x.value.trim()) go(x.value.trim()); } }, x, h('button', { type: 'submit', class: 'btn' }, 'Show it')), now && now.until > U.now() ? h('button', { type: 'button', class: 'btn ghost', onclick: () => go(null) }, 'Take it down') : null], { pic: 'status', sub: 'It shows over your head for five hours.' });
  }

  // ---------- notes on the board ----------
  function notes() {
    let c = Math.floor(Math.random() * 5); const x = draft(h('textarea', { class: 'ush-area paper c' + c, rows: 3, maxlength: 280, placeholder: 'Leave ' + their() + ' a note', 'aria-label': 'Your note' }), 'note'), list = h('div', { class: 'ush-notes' });
    const dots = [0, 1, 2, 3, 4].map((i) => h('button', { type: 'button', class: 'ush-dot c' + i, 'aria-label': ['Yellow', 'Pink', 'Blue', 'Green', 'Purple'][i] + ' paper', 'aria-pressed': String(i === c), onclick: () => { c = i; x.className = 'ush-area paper c' + c; dots.forEach((d, k) => d.setAttribute('aria-pressed', String(k === c))); } }));
    const draw1 = () => { const l = U.list('note').reverse(); list.replaceChildren(...(l.length ? l.map((n) => h('div', { class: 'ush-note c' + (n.d.c || 0) % 5 }, h('p', {}, n.d.x), h('small', {}, n.wait ? 'Waiting for the internet' : (n.by === me ? 'You' : their()) + ', ' + ago(n.at)), btn('ush-off', 'x', 'Take it down', () => U.thing('note:' + n.id, null, { keep: true }).then(waits('It comes down in both homes')).catch(fail)))) : [h('p', { class: 'ush-none' }, 'Nothing on the board yet.')])); };
    const add = h('button', { type: 'button', class: 'btn primary', onclick: () => { const v = x.value.trim(); if (!v) return x.focus(); U.thing('note:' + U.newId(), { x: v, c }, { keep: true, tell: 'Left you a note on the wall' }).then(waits('It goes up in both homes')).catch(fail); x.value = ''; undraft('note'); if (H) H.act(whoOf(me), 'reach', 1100); } }, 'Pin it up');
    draw1(); put2('Notes', [x, h('div', { class: 'ush-line' }, h('div', { class: 'ush-dots' }, dots), add), list], { end: () => sawIt('notes'), pic: 'notes', size: 'm', sub: 'Pinned to the wall in both homes.' }, draw1); setTimeout(() => sawIt('notes'), 1500);
  }

  // ---------- the question of the day ----------
  const QS = ['What made you smile today?', 'What’s one small thing I do that you love?', 'If I walked in right now, what would we do first?', 'What song is stuck in your head this week?', 'What’s the best thing you ate this week?', 'Which day with me would you live again?', 'What’s something you’re proud of from this month?', 'Where should we wake up together next?', 'What did you want to be when you were seven?', 'What’s a smell that takes you straight back somewhere?', 'What’s one thing you want us to learn together?', 'What would you put on our kitchen shelf?', 'What’s your favourite photo of us, and why?', 'What’s something nobody asks you about?', 'If today had a colour, what would it be?', 'What’s the kindest thing someone did for you lately?', 'What do you miss most about being in the same room?', 'What’s a tiny habit of mine you’ve picked up?', 'What would our perfect Sunday look like?', 'What’s the last thing that made you laugh out loud?', 'Which film should we watch next?', 'What are you looking forward to this week?', 'What’s a place in your city you want to show me?', 'What’s something you changed your mind about?', 'What was your first thought about me?', 'What’s your comfort food, and who makes it best?', 'If we had a pet, what would we call it?', 'What’s one thing I can do to make tomorrow easier?', 'What’s a story about you I haven’t heard yet?', 'What’s the most beautiful thing you saw this week?', 'Which season feels most like us?', 'What would you cook for me tonight?', 'What’s something you want to be braver about?', 'What do you think about just before you fall asleep?', 'What’s a small win from today?', 'What would the title of our book be?', 'What’s the best advice you’ve been given?', 'What’s one thing you’d never change about us?', 'If we had one free day and no phones, what then?', 'What did you nearly text me today?', 'Which three things would you save from your room?', 'What’s your favourite sound?', 'What should our house smell like?', 'What’s a tradition you want us to have?', 'What are you grateful for today?', 'What’s the silliest thing you believe?', 'When did you last feel completely calm?', 'What do I not know that I’m good at?', 'What would you say to yourself a year ago?', 'Which meal of ours do you still think about?', 'What’s a word you love?', 'What would you like more of in your life?', 'What’s the best thing about where you live?', 'What makes you feel looked after?', 'If you could teleport for one hour, where to?', 'What’s one thing on your list you keep putting off?', 'What’s your favourite way to be hugged?', 'What’s a memory of us that always makes you smile?', 'What would you wear if I took you out tonight?', 'What’s the most you’ve ever laughed with me?', 'What’s something you admire in your family?', 'What do you want our first morning together to be like?', 'What’s a skill you wish you had by magic?', 'What was the hardest part of today?', 'What’s one promise you want us to keep?', 'What’s your favourite thing about yourself lately?', 'Which song is ours?', 'What’s the nicest message I ever sent you?', 'What’s your idea of being home?', 'What would you like me to ask you more often?', 'What’s a food you hated and now love?', 'What’s the next adventure?', 'What’s something small you’d buy me today?', 'What did you dream about last?', 'What’s one thing you’ve learnt from me?', 'When do you feel closest to me?', 'What would you do with a whole week off?', 'What’s your favourite corner of our house here?', 'What’s one thing you want to remember about this year?', 'What are three words for today?', 'Who do you want me to meet?', 'What do you want to be doing in five years?', 'What’s a little luxury you love?', 'What would you like to thank me for?', 'What always makes a bad day better?', 'If we swapped cities for a week, what would you do in mine?', 'What’s your favourite question to be asked?', 'What’s something you’d like us to do every week?', 'What’s the best present you ever got?', 'What’s on your mind right now?'];
  const theQ = () => QS[(dayNo() * 37) % QS.length];
  function answers() { const d = today(), a = U.get('q:' + me), b = U.get('q:' + them); return { mine: a && a.d === d ? a.a : '', theirs: b && b.d === d ? b.a : '', at: Math.max((U.things['q:' + me] || {}).at || 0, (U.things['q:' + them] || {}).at || 0) }; }
  function ask() {
    const box = h('div', { class: 'ush-q' }), hint = h('p', { class: 'hint' }), x = draft(h('textarea', { class: 'ush-area', rows: 3, maxlength: 500, placeholder: 'Your answer', 'aria-label': 'Your answer', 'data-first': true }), 'q' + today());
    const save = h('button', { type: 'button', class: 'btn primary wide', onclick: async () => {
      const v = x.value.trim(); if (!v) return x.focus(); save.disabled = true; const t = answers().theirs;
      try { const r = await U.thing('q:' + me, { d: today(), a: v }, { keep: true, tell: t ? 'Answered too. Both answers are in' : 'Answered today’s question' }); undraft('q' + today()); if (r === 'wait') set('beside.qwait', today()); else bothIn(); draw1(); } catch (e) { fail(e); }
      save.disabled = false;
    } }, 'Answer');
    const said = (r, words) => h('div', { class: 'ush-ans ' + whoOf(r) }, h('b', {}, r === me ? 'You' : their()), h('p', {}, words));
    const draw1 = () => {
      const a = answers(), mine = U.things['q:' + me], wait = mine && mine.wait;
      hint.textContent = a.mine ? (wait ? 'Waiting for the internet. It goes by itself when you’re back online.' : a.theirs ? 'Kept in your messages.' : their() + ' hasn’t answered yet. You’ll both see the answers when they have.') : a.theirs ? their() + ' has answered. Answer to see it.' : 'You see each other’s answer once you have both answered.';
      if (!a.mine && x.isConnected) return; // someone is writing here: only the line above changes
      box.replaceChildren(h('p', { class: 'ush-ask' }, theQ()), ...(a.mine ? [said(me, a.mine), a.theirs ? said(them, a.theirs) : null, hint] : [hint, x, save]).filter(Boolean));
      if (a.mine && a.theirs) setTimeout(() => sawIt('ask'), 600);
    };
    draw1(); put2('Today’s question', box, { pic: 'ask', sub: 'A new one every day.' }, (ks) => { if (ks.some((k) => k.startsWith('q:'))) draw1(); });
  }
  // Both answers are in: they go into the messages together, from the device that answered last.
  function bothIn() { const q = answers(); if (!q.theirs || !q.mine) return; U.send({ t: 'q', d: today(), q: theQ(), a: { [me]: q.mine, [them]: q.theirs } }, { tell: '' }); burst(); }
  const burst = () => { if (!H || !on) return; if (!H.flat) return H.burst([7.4, 3.6, 7.4], 12); const e = H.who[whoOf(me)].headAt, a = H.G.yaw; H.burst([e.x + Math.sin(a) * 1.2, e.y - .25, e.z + Math.cos(a) * 1.2], 12); };

  // ---------- the easel ----------
  function draw() {
    const W = 1000, HT = 720, c = h('canvas', { class: 'ush-ink', width: W, height: HT, 'aria-label': 'Drawing' }), g = c.getContext('2d'), D = () => U.get('draw') || { s: [], g: 0 }; let mine = [], cur = null, col = '#23262F', w = 8, saveT = 0;
    const line = (s) => { g.lineCap = g.lineJoin = 'round'; g.strokeStyle = s.c; g.lineWidth = s.w; g.beginPath(); g.moveTo(s.p[0], s.p[1]); if (s.p.length === 2) g.lineTo(s.p[0] + .1, s.p[1]); for (let i = 2; i < s.p.length; i += 2) { const x = s.p[i], y = s.p[i + 1]; if (i + 3 < s.p.length) g.quadraticCurveTo(x, y, (x + s.p[i + 2]) / 2, (y + s.p[i + 3]) / 2); else g.lineTo(x, y); } g.stroke(); };
    // Only the points a line needs are kept (nothing moves by more than a hair), so a page holds five times as much.
    const thin = (p) => { const keep = new Set([0, p.length / 2 - 1]), go = (a, b) => { let far = 0, at = -1; const ax = p[a * 2], ay = p[a * 2 + 1], dx = p[b * 2] - ax, dy = p[b * 2 + 1] - ay, L = Math.hypot(dx, dy); for (let i = a + 1; i < b; i++) { const ex = p[i * 2] - ax, ey = p[i * 2 + 1] - ay, d = L ? Math.abs(ex * dy - ey * dx) / L : Math.hypot(ex, ey); if (d > far) { far = d; at = i; } } if (far > 1.6) { keep.add(at); go(a, at); go(at, b); } }; if (p.length > 6) go(0, p.length / 2 - 1); else return p; return [...keep].sort((a, b) => a - b).flatMap((i) => [p[i * 2], p[i * 2 + 1]]); };
    const merged = () => { const d = D(), ids = new Set(d.s.map((s) => s.i)); mine = mine.filter((s) => !ids.has(s.i)); return d.s.concat(mine); };
    const redraw = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, W, HT); merged().forEach(line); if (cur) line(cur); };
    // Both may be drawing at once: what is saved is built on the newest page, and tried again if theirs came first.
    const put1 = async (make, tell) => { for (let i = 0; i < 6; i++) { if (await U.thing('draw', make(), { was: (U.things.draw || { e: 0 }).e, tell })) return redraw(); await new Promise((r) => setTimeout(r, 60 + Math.random() * 160)); } };
    const save = () => { clearTimeout(saveT); saveT = setTimeout(async () => { try { await put1(() => ({ s: merged(), g: D().g || 0 }), U.now() - +(get('beside.drew') || 0) > 36e5 ? 'Is drawing on the easel' : ''); set('beside.drew', String(U.now())); } catch (e) { fail(e); } }, 500); };
    const at = (e) => { const r = c.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * W), Math.round((e.clientY - r.top) / r.height * HT)]; };
    c.onpointerdown = (e) => { e.preventDefault(); if (JSON.stringify(merged()).length > 26000) return O.note('The page is full. Keep it, then start a new one.'); c.setPointerCapture(e.pointerId); cur = { i: U.newId().slice(0, 6), c: col, w, p: at(e), b: me }; line(cur); };
    c.onpointermove = (e) => { if (!cur) return; const [x, y] = at(e), n = cur.p.length; if (Math.hypot(x - cur.p[n - 2], y - cur.p[n - 1]) < 7) return; cur.p.push(x, y); line({ ...cur, p: cur.p.slice(-4) }); };
    c.onpointerup = c.onpointercancel = () => { if (!cur) return; cur.p = thin(cur.p); mine.push(cur); cur = null; redraw(); save(); };
    const cols = ['#23262F', '#D6463A', '#F3B557', '#79A88F', '#3F6EA6', '#B07CC6', '#FFFFFF'].map((v, i) => h('button', { type: 'button', class: 'ush-dot', style: 'background-color:' + v, 'aria-label': ['Black', 'Red', 'Yellow', 'Green', 'Blue', 'Purple', 'Rubber'][i], 'aria-pressed': String(v === col), onclick: (e) => { col = v; w = v === '#FFFFFF' ? 40 : size1; cols.forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } })); let size1 = 8;
    const thick = h('input', { type: 'range', min: 3, max: 30, value: 8, 'aria-label': 'How thick', oninput: () => { size1 = +thick.value; if (col !== '#FFFFFF') w = size1; } });
    const undo = () => { const last = merged().reverse().find((q) => q.b === me); if (!last) return O.note('Undo takes back your own lines. There are none left.'); mine = mine.filter((q) => q.i !== last.i); put1(() => ({ s: merged().filter((q) => q.i !== last.i), g: D().g || 0 }), '').catch(fail); };
    const clear = () => { const was = merged(); if (!was.length) return; mine = []; put1(() => ({ s: [], g: (D().g || 0) + 1 }), '').then(() => O.note('A new page for both of you.', { label: 'Undo', fn: () => put1(() => ({ s: was.concat(merged()), g: (D().g || 0) + 1 }), '').catch(fail) })).catch(fail); };
    const keepIt = () => c.toBlob((b) => { if (!b) return; T.sendPhotos([new File([b], 'drawing.jpg', { type: 'image/jpeg' })], 'From the easel'); closeSheet(); O.note('Kept in your messages.'); }, 'image/jpeg', .9);
    redraw(); put2('Draw together', [h('div', { class: 'ush-draw' }, c, h('div', { class: 'ush-tools' }, h('div', { class: 'ush-line' }, h('div', { class: 'ush-dots' }, cols), thick), h('div', { class: 'ush-line' }, h('button', { type: 'button', class: 'btn sm', onclick: undo }, 'Undo'), h('button', { type: 'button', class: 'btn sm', onclick: clear }, 'New page'), h('span', { class: 'gap' }), h('button', { type: 'button', class: 'btn sm primary', onclick: keepIt }, 'Keep it'))))], { size: 'l', pic: 'draw', sub: 'One page, both of you.', end: () => sawIt('draw') }, (ks) => { if (ks.includes('draw')) redraw(); });
  }

  // ---------- the plant ----------
  function plant() {
    const p = U.get('plant') || { n: 0, w: {} }, d = today(), had = p.w[me] === d; if (H) H.act(whoOf(me), 'water', 2200);
    if (!had) U.thing('plant', { n: p.n + (p.w[them] === d ? 2 : 1), w: { ...p.w, [me]: d }, since: p.since || d }, { tell: '' }).then(() => { if (p.w[them] === d) burst(); }).catch(fail);
    O.note(had ? 'You have watered it today. It likes you both.' : p.w[them] === d ? 'You both watered it today, so it grew twice as much.' : p.n ? 'Watered. It grows more when ' + their() + ' does it too.' : 'Watered for the first time. Watch it grow.');
  }

  // ---------- photos in frames ----------
  function frames() {
    const box = h('div', { class: 'ush-frames' }), draw1 = () => box.replaceChildren(...[1, 2, 3].map((n) => { const f = U.get('frame:' + n); return h('div', { class: 'ush-frame' }, h('button', { type: 'button', class: 'ush-shot', 'aria-label': f ? 'Look at this photo' : 'Hang a photo here', onclick: () => (f ? T.ui.viewer([f.p], 0) : pick(n)) }, f ? T.ui.photo(f.p) : ico('plus', 26)), f ? h('button', { type: 'button', class: 'ush-down', 'aria-label': 'Take this photo down', title: 'Take this photo down', onclick: () => O.note('Take this photo down?', { label: 'Take it down', fn: () => U.thing('frame:' + n, null).then(draw1).catch(fail) }) }, ico('x', 16)) : null, h('button', { type: 'button', class: 'btn sm', onclick: () => pick(n) }, f ? 'Change' : 'Hang one')); }));
    async function pick(n) { const [f] = await T.ui.pickPhotos(false); if (!f) return; O.note('Hanging it up.'); try { const [p] = await T.ui.upPhotos([f]); await U.thing('frame:' + n, { p }, { b: [p.id], tell: 'Hung a new photo at home' }); } catch (e) { fail(e); } }
    draw1(); put2('Photos', box, { pic: 'frames', size: 'm', sub: 'On the wall in both homes.', end: () => sawIt('frames') }, (ks) => { if (ks.some((k) => k.startsWith('frame:'))) draw1(); });
  }
  // A photo from the messages goes in the frame that changed longest ago. It is copied, so deleting the message leaves it.
  async function hang(p) { try { const n = [1, 2, 3].sort((a, b) => ((U.things['frame:' + a] || { at: 0 }).at) - ((U.things['frame:' + b] || { at: 0 }).at))[0], b = await (await fetch(await U.url(p))).arrayBuffer(), r = await U.put(b), q = { ...r, w: p.w, h: p.h, th: p.th }; await U.thing('frame:' + n, { p: q }, { b: [q.id], tell: 'Hung a new photo at home' }); O.note('It is on the wall.'); } catch (e) { fail(e); } }

  // ---------- presents ----------
  const giftPic = (c, s) => pic('gift' + ((c || 0) % 5 || ''), s);
  function presents() {
    const l = U.list('gift'), mineG = l.filter((g) => g.by === me).length, theirsG = l.filter((g) => g.by === them); if (!theirsG.length) return wrap();
    put2('Presents', [h('div', { class: 'ush-gifts' }, theirsG.map((g) => h('button', { type: 'button', class: 'tk-gift', onclick: () => { const r = U.rows.find((q) => q.id === g.id); closeSheet(); if (r) unwrap(r); else { U.thing('gift:' + g.id, null).catch(() => {}); O.talk(); } } }, giftPic(g.d.c, 104), h('b', {}, 'From ' + their()), h('small', {}, 'Tap to open it')))), h('button', { type: 'button', class: 'btn wide', onclick: wrap }, 'Wrap one for ' + their()), mineG ? h('p', { class: 'hint mid' }, 'Yours is still waiting for them.') : null], { sub: theirsG.length > 1 ? theirsG.length + ' waiting for you.' : 'One is waiting for you.' });
  }
  function wrap() {
    let c = Math.floor(Math.random() * 5), f = null; const x = draft(h('textarea', { class: 'ush-area', rows: 3, maxlength: 1000, placeholder: 'What’s inside? Write it here', 'aria-label': 'What’s inside', 'data-first': true }), 'gift'), pv = h('div', { class: 'ush-pv' });
    const box = h('div', { class: 'ush-wrap', 'aria-hidden': 'true' }, giftPic(c, 132)), dots = [0, 1, 2, 3, 4].map((i) => h('button', { type: 'button', class: 'ush-dot p' + i, 'aria-label': ['Red', 'Blue', 'Gold', 'Green', 'Peach'][i] + ' paper', 'aria-pressed': String(i === c), onclick: () => { c = i; box.replaceChildren(giftPic(c, 132)); dots.forEach((d, k) => d.setAttribute('aria-pressed', String(k === c))); } }));
    const add = h('button', { type: 'button', class: 'btn sm', onclick: async () => { [f] = await T.ui.pickPhotos(false); pv.replaceChildren(...(f ? [h('img', { src: URL.createObjectURL(f), alt: 'Photo inside' })] : [])); } }, 'Put a photo in');
    const go = h('button', { type: 'button', class: 'btn primary wide', onclick: () => { const v = x.value.trim(); if (!v && !f) return x.focus(); const m = { t: 'g', x: v || undefined, c }, one = f; const id = U.send(m, { tell: 'Left you a present', files: one ? [one] : undefined, keep: one ? { k: 'p', x: [one] } : undefined, prep: one ? () => U.preps.p(m, [one]) : undefined }); U.thing('gift:' + id, { c }, { keep: true }).then((r) => O.note(r === 'wait' ? 'No connection. Your present goes when you’re back online.' : 'Wrapped, and waiting at home for ' + their() + '.'), () => {}); undraft('gift'); closeSheet(); } }, 'Leave it for ' + their());
    put2('Wrap a present', [box, x, h('div', { class: 'ush-line' }, h('div', { class: 'ush-dots' }, dots), add), pv, go], { sub: 'It waits on the floor at home until it is opened.' });
  }
  function unwrap(r) {
    const m = r.m || {}, inside = h('div', { class: 'ush-in' }, m.p && m.p.length ? T.ui.photo(m.p[0]) : null, m.x && h('p', { class: 'tk-gw' }, m.x), h('small', {}, 'From ' + their())), box = h('div', { class: 'ush-open' }, h('div', { class: 'bx', 'aria-hidden': 'true' }, giftPic(m.c, 176)), inside);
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
    if (N) { N.sync(); size(); } air(); const m = nowPlaying(), y = tune(), want = !!m && !O.busy() && document.visibilityState === 'visible' && !mutedHere; if (H) { H.playing = !!(m || y); if (H.spin) H.spin(m ? m.tr : y ? y.y.charCodeAt(4) % SONGS.length : null); for (const w of ['mo', 'semal']) H.who[w].bpm = m ? SONGS[m.tr].bpm : y ? 104 : 84; }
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
    put2('Music', [b || own, loudRow], { pic: 'music', size: 'm', sub: 'It plays in both homes at the same moment.' }, (ks) => { if (ks.includes('music')) draw1(); if (b && ks.some((k) => k === 'music' || k.startsWith('rec:'))) b.paint(); });
  }

  // ---------- a word at the top when something happens elsewhere; a soft sound on a computer ----------
  let toastT = 0; function toast(x, icon, go) { let t = E.toast; if (!t) { t = E.toast = h('button', { type: 'button', class: 'us-toast', hidden: true }); document.body.append(t); } if (O.busy()) return; t.replaceChildren(icon ? ico(icon, 22) : h('img', { src: faceOf(), alt: '' }), h('span', {}, icon ? null : h('b', {}, their()), x)); t.onclick = () => { t.hidden = true; if (go) go(); }; t.hidden = false; t.classList.remove('in'); void t.offsetWidth; t.classList.add('in'); clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 5000); }
  function ding() { if (O.ios || O.busy() || !tapped || document.visibilityState !== 'visible' || get('beside.quiet') === '1') return; try { const c = new (window.AudioContext || window.webkitAudioContext)(), g = c.createGain(); g.connect(c.destination); [[659, 0], [988, .09]].forEach(([f, d]) => { const o = c.createOscillator(), q = c.createGain(); o.frequency.value = f; q.gain.setValueAtTime(0, c.currentTime + d); q.gain.linearRampToValueAtTime(.07, c.currentTime + d + .01); q.gain.exponentialRampToValueAtTime(.0004, c.currentTime + d + .35); o.connect(q); q.connect(g); o.start(c.currentTime + d); o.stop(c.currentTime + d + .4); }); setTimeout(() => c.close(), 900); } catch (e) { /* no sound */ } }

  // ---------- fingers, mouse and keys ----------
  // The full flat: drag to look, tap to walk or use, left thumb on the stick; on a computer also W A S D and, in Play,
  // the mouse alone. The simpler house keeps its own ways: drag to turn it, tap to walk.
  function pointer(c) {
    const P = new Map(); let moved = 0, x0 = 0, y0 = 0, gap = 0, hoverT = 0, t0 = 0;
    c.addEventListener('pointerdown', (e) => { if (E.playing) { if (E.paused) grab(); else use(); return; } if (inn && H && H.flat && e.pointerType === 'mouse' && !E.nolock) return play(true); P.set(e.pointerId, [e.clientX, e.clientY]); try { c.setPointerCapture(e.pointerId); } catch (q) { /* gone */ } moved = P.size > 1 ? 99 : 0; x0 = e.clientX; y0 = e.clientY; gap = 0; t0 = e.timeStamp; glide[0] = glide[1] = 0; E.hover.hidden = true; });
    c.addEventListener('pointermove', (e) => {
      if (!H) return; if (E.playing) { if (document.pointerLockElement === c) H.nudgeView(clampM(e.movementX), clampM(e.movementY), .0021); return; }
      const p = P.get(e.pointerId); if (!p) { if (e.pointerType === 'mouse') { const r = c.getBoundingClientRect(); H.lean((e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1); if (Date.now() - hoverT > 60) { hoverT = Date.now(); const k = H.pick(e.clientX - r.left, e.clientY - r.top), n = k && (!inn ? NAME[opens(k)] || 'Step inside' : k.id === whoOf(them) ? 'Hug ' + their() : k.id === whoOf(me) ? 'Wave' : NAME[k.id]); c.style.cursor = k ? 'pointer' : inn ? 'grab' : ''; E.hover.hidden = !n; if (n) { E.hover.textContent = n; E.hover.style.transform = 'translate(' + (e.clientX - r.left + 14) + 'px,' + (e.clientY - r.top + 18) + 'px)'; } } } return; }
      const dx = e.clientX - p[0], dy = e.clientY - p[1], dt = Math.max(4, e.timeStamp - t0); t0 = e.timeStamp; P.set(e.pointerId, [e.clientX, e.clientY]); moved = Math.max(moved, Math.hypot(e.clientX - x0, e.clientY - y0)); if (P.size === 2) { const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap && inn) H.zoom(d / gap); gap = d; } else if (moved > 8) { H.nudgeView(dx, dy); if (H.flat && e.pointerType === 'touch') { glide[0] = 0; c._v = [dx / dt * 16, dy / dt * 16, e.timeStamp]; } }
    });
    const end = (e) => { const had = P.delete(e.pointerId); if (!inn && H === D && D && !P.size) D.settle(); if (c._v && e.timeStamp - c._v[2] < 60 && !P.size) { glide[0] = c._v[0] * .8; glide[1] = c._v[1] * .5; } c._v = null; if (!had || e.type === 'pointercancel' || moved > 8 || !H || !inn) return; const r = c.getBoundingClientRect(), k = H.pick(e.clientX - r.left, e.clientY - r.top); if (!k) return; if (k.floor) { H.walk(...k.floor); ping(e.clientX - r.left, e.clientY - r.top); } else if (k.id === whoOf(them)) act('hug'); else if (k.id === whoOf(me)) act('wave'); else visit(k.id); };
    // On the front page it is the click that counts, so that nothing opens under a finger still on its way up.
    c.addEventListener('click', (e) => { if (inn || !H || moved > 8) return; const r = c.getBoundingClientRect(), k = H.pick(e.clientX - r.left, e.clientY - r.top); if (!k) return; const id = opens(k); if (id) open(id); else enter(); });
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end); c.addEventListener('pointerleave', () => { E.hover.hidden = true; if (H) H.lean(0, 0); });
    c.addEventListener('wheel', (e) => { if (!H || !inn) return; e.preventDefault(); if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) H.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .012 : .0022))); else H.nudgeView((H.flat ? 1 : -1) * e.deltaX * .6, 0); }, { passive: false });
  }
  // On the front page a thing opens; the sofa, the bed, the two of them and the house itself are the way in.
  const opens = (k) => (k.id && NAME[k.id] && !/^(sofa|bed)$/.test(k.id) ? k.id : '');
  const clampM = (v) => Math.max(-140, Math.min(140, v || 0)); // a mouse sometimes reports one wild jump
  function thumb(el) { // the left thumb: how far you push is how fast you go
    let id = null, cx = 0, cy = 0; const k = el.firstChild, set1 = (x, y) => { const n = Math.hypot(x, y), m = Math.min(1, n / 42), a = n ? x / n * m : 0, b = n ? y / n * m : 0; k.style.transform = 'translate(' + a * 38 + 'px,' + b * 38 + 'px)'; if (H) H.keys(m > .14 ? [a, -b] : null, n > 60); };
    el.addEventListener('pointerdown', (e) => { if (id != null) return; id = e.pointerId; try { el.setPointerCapture(id); } catch (q) { /* gone */ } const r = el.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; el.classList.add('on'); E.dot.classList.add('see'); set1(e.clientX - cx, e.clientY - cy); e.preventDefault(); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) set1(e.clientX - cx, e.clientY - cy); }); const off = (e) => { if (e.pointerId !== id) return; id = null; el.classList.remove('on'); k.style.transform = ''; if (H) H.keys(null); }; el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('lostpointercapture', off);
  }
  function keyboard() {
    const K = new Set(), MAP = { arrowup: [0, 1], w: [0, 1], arrowdown: [0, -1], s: [0, -1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] }; let run = false; const go = () => { if (!H) return; const v = [0, 0]; K.forEach((k) => { v[0] += MAP[k][0]; v[1] += MAP[k][1]; }); H.keys(v[0] || v[1] ? v : null, run); if (K.size) E.dot.classList.add('see'); }; E.held = () => { if (K.size) go(); };
    const DO = { e: use, h: () => act('hug'), q: () => act('wave'), f: () => act('five'), g: () => act('dance'), v: () => E.view.click(), enter: () => quick() };
    addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase(), typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName); if (!on || !H || !inn) return; if (k === 'escape' && !T.ui.sheetOpen() && !O.sheetOpen()) { if (typing) { quick(false); return; } if (E.playing) play(false); else if (Date.now() - freed > 350) leave(); return; }
      if (e.key === 'Shift' && !run) { run = true; if (K.size) go(); } if (e.metaKey || e.ctrlKey || e.altKey || typing || T.ui.sheetOpen() || O.sheetOpen()) return; const w = e.target.closest && e.target.closest('.sheet,.hs-stage button'); if (MAP[k]) { if (w && !w.closest('.hs-stage')) return; e.preventDefault(); if (!K.has(k)) { K.add(k); go(); } } else if (H.flat && DO[k] && !e.repeat && !w) { e.preventDefault(); DO[k](); }
    });
    addEventListener('keyup', (e) => { if (e.key === 'Shift') { run = false; if (K.size) go(); } if (K.delete(e.key.toLowerCase())) go(); }); addEventListener('blur', () => { run = false; if (K.size) { K.clear(); go(); } });
    document.addEventListener('pointerlockchange', () => { if (!E.playing || document.pointerLockElement) return; if (E.paused || T.ui.sheetOpen() || O.sheetOpen()) { E.paused = true; return; } play(false); });
  }
  // On a computer the mouse looks and the keys walk, like any game. Escape gives the mouse back, and once more leaves.
  // Where a page may not hold the mouse, dragging looks and a click walks or uses, as with a finger.
  function noHold() { E.nolock = true; if (E.playing) play(false); }
  function grab() { E.paused = false; const c = E.canvas; try { if (!c.requestPointerLock) return noHold(); const p = c.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch((e) => { if (e && e.name === 'NotSupportedError') { const q = c.requestPointerLock(); if (q && q.catch) q.catch(() => { E.paused = true; }); } else E.paused = true; }); } catch (e) { noHold(); } }
  function play(v) {
    if (!!E.playing === !!v || (v && (!inn || E.nolock))) return; E.playing = v; E.paused = false; document.body.classList.toggle('hs-playing', v); E.box.classList.remove('typing');
    if (v) { E.hover.hidden = true; if (!E.keyed) { E.keyed = true; E.keys.classList.remove('gone'); setTimeout(() => E.keys.classList.add('gone'), 12000); } grab(); E.canvas.focus({ preventScroll: true }); } else { freed = Date.now(); if (H) H.keys(null); if (document.pointerLockElement) document.exitPointerLock(); }
  }
  function quick(v) { const o = v !== false; if (o && !E.playing && E.form.offsetParent) return E.say.focus(); E.box.classList.toggle('typing', o); if (o) { if (H) H.keys(null); E.say.focus(); } else { E.say.blur(); E.canvas.focus({ preventScroll: true }); } }
  // How to move, said once or twice and never again.
  function coach() { const n = +(get('beside.coach') || 0); if (n > 1 || !inn || !H || mouse || E.tip) return; set('beside.coach', String(n + 1)); const t = E.tip = h('button', { type: 'button', class: 'hs-tip', onclick: () => t.remove() }, h('b', {}, 'Have a walk around'), h('span', {}, H.flat ? 'Left thumb on the circle to walk. Drag anywhere to look. Tap a thing to use it.' : 'Tap where you want to go, or tap a thing to use it.')); E.stage.append(t); setTimeout(() => t.classList.add('gone'), 9000); setTimeout(() => t.remove(), 9600); }
  function ping(x, y) { const p = h('i', { class: 'hs-ping', style: 'left:' + x + 'px;top:' + y + 'px' }); E.over.append(p); setTimeout(() => p.remove(), 500); }

  setInterval(() => { if (O && on) { top(); tags(); statusUi(); } }, 30000);
  window.BesideHome = { boot, show, board, playing: () => inn, enter, leave, side: () => E.side, unwrap, hang, wrap, draw, open, music, quiet, toast, status, house: () => H, today, theQ };
})();
