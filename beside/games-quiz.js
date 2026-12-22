/* Six windows: a question game on a ring of twenty stones. A right answer lights the window for that subject; six lit
   windows, then one last question, and the door opens. games.js opens this file the first time the game is wanted, and
   this file fetches the questions (games-quiz.txt: who wrote them and under which licence stands at its top).
   What is kept (game:quiz): { v, id, bv: which set of questions, a: who began, t: whose go, n: steps so far,
     s: roll, pick, ask or last, p: where each stands, r and m: the last roll and which way, q: the question that is open,
     k: right answers in this go, l: lit windows, c: [right, asked], h: the last questions [by, question, answer, step], u: asked before, w } */
(() => {
  'use strict';
  const A = window.BesideGames && window.BesideGames._; if (!A || A.G.quiz.act) return;
  const { G, h, fill, svgEl, other, seat, big, face, num, cap, calm, buzz, whole } = A;
  const SUBJ = ['Places', 'History', 'Nature', 'Film and music', 'Books and art', 'Food and sport', 'Your pick'], COLOR = ['#3B79C6', '#C98416', '#368F58', '#C2498A', '#7857BC', '#D2583A', '#F4E9D3'], GLOW = ['#8CC1FF', '#FFCB66', '#86E0A6', '#FF9FCF', '#C9B0FF', '#FFA487'];
  const SIGN = ['<circle cx="12" cy="12" r="8.500"/><ellipse cx="12" cy="12" rx="3.800" ry="8.500"/><path d="M3.500 12h17"/>', '<path d="M4 9.500l8-5 8 5zM6.500 9.500V17M12 9.500V17M17.500 9.500V17M4 19.500h16"/>', '<path d="M5 19C4 10 10 4.500 19.500 4.500 20 14 14 20 5 19zM5 19l8.500-8.500"/>', '<path d="M9 17.500V6.500l10-2.200v11"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.300" r="2.500"/>', '<path d="M12 6.800C10 5.200 7 4.700 4 5.200v12.600c3-.5 6 0 8 1.600 2-1.600 5-2.100 8-1.600V5.200c-3-.5-6 0-8 1.600zM12 6.800v12.600"/>', '<path d="M5.500 4v4a2.700 2.700 0 0 0 5.400 0V4M8.200 4v16"/><circle cx="16.800" cy="14.500" r="4"/><path d="M14 11.700c1.800 1.600 3.800 3.600 5.600 5.600"/>', '<path d="M12 3.800l2.500 5.300 5.800.7-4.300 4 1.100 5.700-5.100-2.800-5.100 2.800L8 13.800l-4.300-4 5.800-.7z"/>'];
  const sign = (k, s, w) => '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.9) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + SIGN[k] + '</svg>';
  const RING = [6, 0, 1, 2, 3, 4, 5, 0, 1, 2, 6, 3, 4, 5, 0, 1, 2, 3, 4, 5], ALL = 63, LEVEL = ['Easy', 'Medium', 'Hard'];
  const lit = (l) => { let n = 0; for (let i = 0; i < 6; i++) n += l >> i & 1; return n; }, step = (p, m, r) => (p + m * r + 40) % 20;

  // ---------- the questions ----------
  let Q = [], BV = ''; // Q[i]: { s: subject, l: level 0 to 2, q, a: [the right one, three wrong ones], x: a line about it }
  const read = (t) => { const out = []; for (const row of t.split('\n')) { if (row[0] === '#') { const m = /^# set (\S+)/.exec(row); if (m) BV = m[1]; continue; } const c = row.split('|'); if (c.length < 6) continue; out.push({ s: +c[0][0], l: +c[0][1], q: c[1], a: c.slice(2, 6), x: c[6] || '' }); } return out; };
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'; // which have been asked, six to a letter
  const isUsed = (u, i) => !!((B64.indexOf(u[Math.floor(i / 6)] || 'A') >> i % 6) & 1), mark = (u, i, on) => { const k = Math.floor(i / 6), c = u.padEnd(k + 1, 'A'), v = B64.indexOf(c[k]); return c.slice(0, k) + B64[on ? v | 1 << i % 6 : v & ~(1 << i % 6)] + c.slice(k + 1); };
  // A question nobody has had yet: the level asked for first, then the nearest. When a subject has run out, all of it is new again.
  function draw(u, s, l) { const free = (f) => Q.map((q, i) => i).filter((i) => Q[i].s === s && !isUsed(u, i) && f(Q[i])); for (const near of [0, 1, 2]) { const c = free((q) => Math.abs(q.l - l) === near); if (c.length) return { q: c[Math.floor(Math.random() * c.length)] }; } const all = Q.map((q, i) => i).filter((i) => Q[i].s === s && Q[i].l === l); return { q: all[Math.floor(Math.random() * all.length)], again: 1 }; }
  // Where the four answers stand: one of twenty-four orders, the same on both screens.
  const order = (z) => { const from = [0, 1, 2, 3], out = []; for (const f of [6, 2, 1, 1]) { out.push(from.splice(Math.floor(z / f), 1)[0]); z %= f; } return out; };

  // ---------- the rules ----------
  const levelOf = (l) => Math.min(2, lit(l) >> 1);
  function act(d, o) {
    if (o.k === 'new') return (d ? d.id : '') === o.from ? { v: 1, id: o.id, bv: o.bv, a: o.first, t: o.first, n: 0, s: 'roll', p: { host: 0, guest: 10 }, r: 0, m: 1, q: null, k: 0, l: { host: 0, guest: 0 }, c: { host: [0, 0], guest: [0, 0] }, h: [], u: o.u || '', w: '' } : null;
    if (!d || d.w || o.id !== d.id) return null; const r = o.by, next = { ...d, n: d.n + 1 };
    if (o.k === 'quit') return { ...next, w: other(r), quit: r };
    if (d.t !== r || o.n !== d.n) return null;
    const ask = (s, f) => { const q = Q[o.q]; if (!q || q.s !== s || !whole(o.z, 0, 23)) return null; let u = d.u; if (o.again) Q.forEach((x, i) => { if (x.s === s) u = mark(u, i, false); }); return { ...next, s: 'ask', q: { i: o.q, s, z: o.z, ...(f ? { f: 1 } : {}) }, u: mark(u, o.q, true) }; };
    if (o.k === 'roll') return d.s === 'roll' && whole(o.v, 1, 6) ? { ...next, s: 'pick', r: o.v } : null;
    if (o.k === 'go') { if (d.s !== 'pick' || (o.m !== 1 && o.m !== -1)) return null; const p = step(d.p[r], o.m, d.r), s = RING[p] === 6 ? o.c : RING[p], e = whole(s, 0, 5) && ask(s); return e ? { ...e, p: { ...d.p, [r]: p }, m: o.m } : null; }
    if (o.k === 'last') return d.s === 'last' && whole(o.c, 0, 5) ? ask(o.c, 1) : null;
    if (o.k !== 'ans' || d.s !== 'ask' || !whole(o.x, 0, 3)) return null;
    const yes = o.x === 0, e = { ...next, q: null, h: d.h.concat([[r, d.q.i, o.x, next.n]]).slice(-10), c: { ...d.c, [r]: [d.c[r][0] + (yes ? 1 : 0), d.c[r][1] + 1] } }, start = (w) => ({ t: w, k: 0, s: e.l[w] === ALL ? 'last' : 'roll' });
    if (!yes) return { ...e, ...start(other(r)) }; if (d.q.f) return { ...e, s: 'roll', w: r };
    e.l = { ...d.l, [r]: d.l[r] | 1 << d.q.s }; e.k = d.k + 1; if (e.l[r] === ALL) return { ...e, s: 'last' };
    return e.k >= 3 ? { ...e, ...start(other(r)) } : { ...e, s: 'roll' }; // three right in a row, then it is the other's go
  }
  G.quiz.first = (d) => ({ bv: BV, u: d && d.bv === BV ? d.u : '' });
  G.quiz.ready = fetch(new URL(A.from.replace(/games\.js/, 'games-quiz.txt'), location.href)).then((r) => { if (!r.ok) throw new Error('no questions'); return r.text(); }).then((t) => { Q = read(t); if (Q.length < 100) throw new Error('no questions'); G.quiz.act = act; });

  // ---------- a house: six windows in its own subjects' light, and a door ----------
  let houseN = 0;
  function house(r, l, open, fresh, g) { // g: how much taller each floor is
    const id = 'gqh' + (++houseN), roof = r === 'host' ? ['#E5AC3F', '#C98B1D'] : ['#D04A3B', '#A92F22'], win = [0, 1, 2, 3, 4, 5].map((i) => { const x = i % 2 ? 60 : 17, y = 53 + Math.floor(i / 2) * (25 + g), H = 18 + g * .75, on = l >> i & 1; return `<g class="gq-win${on ? ' on' : ''}${fresh === i ? ' new' : ''}">${on ? `<rect x="${x - 7}" y="${y - 7}" width="37" height="${H + 14}" rx="12" fill="${GLOW[i]}" opacity=".28"/>` : ''}<rect x="${x - 1.500}" y="${y - 1.500}" width="26" height="${H + 3}" rx="4" fill="#fff" opacity="${on ? 1 : .75}"/><rect x="${x}" y="${y}" width="23" height="${H}" rx="2.800" fill="${on ? GLOW[i] : '#34405F'}"/><g transform="translate(${x + 4.500} ${y + H / 2 - 7}) scale(.583)" fill="none" stroke="${on ? '#2A2140' : '#8E9BBE'}" stroke-width="${on ? 2.500 : 2}" stroke-linecap="round" stroke-linejoin="round" opacity="${on ? 1 : .8}">${SIGN[i]}</g></g>`; }).join(''), D = g * 3;
    return `<svg viewBox="-4 0 108 ${136 + D}" role="img" aria-label="${lit(l)} of six windows lit"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${roof[0]}"/><stop offset="1" stop-color="${roof[1]}"/></linearGradient></defs><ellipse cx="50" cy="${131 + D}" rx="52" ry="5" fill="#0C2A22" opacity=".45"/><rect x="72" y="14" width="11" height="22" rx="2" fill="#B98C74"/><rect x="70" y="12" width="15" height="5" rx="2" fill="#94694F"/><rect x="8" y="40" width="84" height="${91 + D}" rx="4" fill="#F7E9D2"/><path d="M8 48h84v5H8z" fill="#D9C4A2" opacity=".6"/><path d="M3 45L50 9L97 45z" fill="url(#${id})" stroke="url(#${id})" stroke-width="8" stroke-linejoin="round"/><circle cx="50" cy="33" r="8.500" fill="#fff"/><circle cx="50" cy="33" r="6.500" fill="${l ? '#FFE3A1' : '#34405F'}"/><path d="M50 26.500v13M43.500 33h13" stroke="#fff" stroke-width="1.600"/>${win}<g transform="translate(0 ${D})">${open ? '<path d="M42 131V104a8 8 0 0 1 16 0v27l9 5H33z" fill="#FFE9A8"/><path class="gq-light" d="M42 131L22 150H78L58 131z" fill="#FFE9A8" opacity=".5"/>' : ''}<g class="gq-door${open ? ' open' : ''}"><path d="M41 131V104a9 9 0 0 1 18 0v27z" fill="${roof[1]}"/><path d="M44.500 118v-14a5.500 5.500 0 0 1 11 0v14z" fill="#000" opacity=".16"/><circle cx="55.500" cy="121" r="1.500" fill="#FFE9A8"/></g></g></svg>`;
  }

  // ---------- the board ----------
  A.views.quiz = () => {
    const F = seat('quiz'), { me, them } = A.who(), nm = A.them, now = () => A.now('quiz'), L = A.layer(F.el), die = A.die(), wait = A.wait;
    const stones = RING.map((s, i) => h('button', { type: 'button', class: 'gq-stone', style: '--k:' + COLOR[s], onclick: () => tap(i), html: sign(s, 24) })), men = { host: h('span', { class: 'gq-man host' }, face('host')), guest: h('span', { class: 'gq-man guest' }, face('guest')) };
    const homes = { host: h('div', { class: 'gq-house' }), guest: h('div', { class: 'gq-house' }) }, dieBox = h('button', { type: 'button', class: 'gq-die', 'aria-label': 'Roll', onclick: () => { const d = now(); if (d && mine(d) && d.s === 'roll') roll(); } }, die.el), yard = h('div', { class: 'gq-yard' }, homes[me], dieBox, homes[them]), card = h('div', { class: 'gq-card', hidden: true }), ring = h('div', { class: 'gq' }, yard, stones, men[them], men[me]);
    F.board.append(ring, card); const list = h('button', { type: 'button', class: 'gm-ic gq-list', 'aria-label': 'The last questions', title: 'The last questions', onclick: () => sofar() }, A.ic('list')); F.foot.insertBefore(list, F.foot.lastElementChild);
    let shown = null, anim = false, alive = true, res = null, resT = 0, pickAt = 0, cell = 60, shape = [6, 6], tall = 0, litWas = { host: -1, guest: -1 }, cardIs = '';
    const mine = (d) => !d.w && d.t === me, at = (d) => d.id + ':' + d.n, go = (o, tell) => A.send('quiz', { ...o, id: now().id, n: now().n }, tell);
    // Twenty stones round the edge, clockwise from the top left.
    const spot = (i) => { const [c, r] = shape; return i < c ? [i, 0] : i < c + r - 1 ? [c - 1, i - c + 1] : i < 2 * c + r - 2 ? [2 * c + r - 3 - i, r - 1] : [0, 20 - i]; };
    const stand = (r, i, d) => { const [x, y] = spot(i), both = d.p.host === d.p.guest, o = both ? (r === me ? -.16 : .16) : 0; return 'translate(' + (x + o) * cell + 'px,' + (y - .06) * cell + 'px)'; };

    // ----- what I can do -----
    function roll() { buzz(12); go({ k: 'roll', v: 1 + Math.floor(Math.random() * 6) }); }
    function pick(m, c) { const d = now(); if (!d || !mine(d) || d.s !== 'pick' || anim) return; const p = step(d.p[me], m, d.r); if (RING[p] === 6 && c == null) { pickAt = m; render(d); return; } pickAt = 0; const s = RING[p] === 6 ? c : RING[p]; buzz(10); go({ k: 'go', m, ...(RING[p] === 6 ? { c } : {}), ...draw(d.u, s, levelOf(d.l[me])), z: Math.floor(Math.random() * 24) }); }
    function last() { const d = now(); if (!d || !mine(d) || d.s !== 'last') return; const c = Math.floor(Math.random() * 6); go({ k: 'last', c, ...draw(d.u, c, 2), z: Math.floor(Math.random() * 24) }); }
    function tap(i) { const d = now(); if (!d || !mine(d) || d.s !== 'pick') return; for (const m of [1, -1]) if (step(d.p[me], m, d.r) === i) { pick(m); return; } }
    function answer(x) { // x: 0 is the right one
      const d = now(); if (!d || !mine(d) || d.s !== 'ask' || res || anim) return; const e = act(d, { k: 'ans', id: d.id, n: d.n, x, by: me }); if (!e) return; const got = e.k || d.k + (x === 0 ? 1 : 0); buzz(x === 0 ? [20, 60, 30] : 60);
      go({ k: 'ans', x }, e.w ? 'Home first at Six windows' : e.t === me ? '' : (got ? cap(num(got)) + ' right' : 'Missed one') + '. Your turn at Six windows');
    }

    // ----- moving: the die, then the walk from stone to stone, then the question -----
    async function walk(r, from, m, n, d) {
      const man = men[r]; if (calm() || !man.animate) return; const f = []; for (let k = 0; k <= n; k++) { const [x, y] = spot(step(from, m, k)); if (k) { const [a, b] = spot(step(from, m, k - 1)); f.push({ transform: 'translate(' + (x + a) / 2 * cell + 'px,' + ((y + b) / 2 - .34) * cell + 'px) scale(1.1)', easing: 'ease-in' }); } f.push({ transform: 'translate(' + x * cell + 'px,' + (y - .06) * cell + 'px)', easing: 'ease-out' }); }
      const a = man.animate(f, { duration: 260 * n + 60 }); for (let k = 1; k <= n; k++) setTimeout(() => alive && buzz(6), 260 * k); await Promise.race([a.finished.catch(() => {}), wait(260 * n + 300)]); await wait(160);
    }
    async function run() {
      if (anim) return; anim = true;
      try {
        for (let d; alive && (d = now()) && (!shown || at(shown) !== at(d) || shown.w !== d.w);) {
          const was = shown; shown = d; const one = was && was.id === d.id && d.n === was.n + 1;
          if (one && was.s === 'ask' && !d.quit) { res = { q: was.q, h: d.h[d.h.length - 1], d }; clearTimeout(resT); if (res.h[0] !== me) resT = setTimeout(() => done(), 7000); } else if (one && res && d.s !== 'ask') { /* it may stay until it is closed */ if (res.h[0] !== me && d.s === 'pick') res = null; } else res = null;
          if (one && d.s === 'pick') { render(d, true); await die.roll(d.r); } else if (d.r) die.set(d.r);
          if (one && d.s === 'ask' && !d.q.f) { render(d, true); await walk(d.t, was.p[d.t], d.m, was.r, d); }
          if (alive) render(d);
        }
      } finally { anim = false; }
    }
    function done() { clearTimeout(resT); if (!res) return; res = null; const d = now(); if (d && alive) render(d); }

    // ----- the question, and how it went -----
    function sheetOf(q, r, x, ans) { // x: what was picked, or null while it is open
      const it = Q[q.i]; if (!it) return [h('p', {}, 'This question is not in this version. Close Beside and open it again.')]; const my = r === me, over = x != null, ord = order(q.z);
      return [h('div', { class: 'gq-top' }, h('span', { class: 'gq-sign', html: sign(q.s, 22) }), h('b', {}, q.f ? 'The last question' : SUBJ[q.s]), h('small', {}, my ? (over ? (x === 0 ? 'Right' : 'Not this time') : LEVEL[it.l]) : over ? (x === 0 ? nm() + ' was right' : nm() + ' missed it') : nm() + ' is thinking')), h('h3', {}, it.q),
        h('div', { class: 'gq-opts', role: 'group', 'aria-label': 'Answers' }, ord.map((k) => h('button', { type: 'button', class: over ? (k === 0 ? 'yes' : k === x ? 'no' : 'dim') : '', disabled: over || !my || null, onclick: (e) => { e.currentTarget.classList.add('on'); answer(k); } }, h('span', {}, it.a[k]), over && k === 0 ? A.ic('check', 20) : over && k === x ? A.ic('x', 20) : null))), over && it.x ? h('p', { class: 'gq-note' }, it.x) : null, ans || null];
    }
    function cardUp(d) {
      const open = res || (d.s === 'ask' && !d.w ? { q: d.q } : null), sig = open ? open.q.i + (res ? 'r' + res.h[2] + d.t + d.s + d.w : 'o') : ''; if (sig === cardIs) return; const grow = !cardIs, had = card.contains(document.activeElement); cardIs = sig; card.hidden = !open; F.el.dataset.card = open ? '1' : ''; if (!open) { if (had) { const b = F.foot.querySelector('.gm-acts button'); if (b) b.focus({ preventScroll: true }); } return; }
      const by = res ? res.h[0] : d.t; card.style.setProperty('--k', COLOR[open.q.s]); card.className = 'gq-card' + (res ? (res.h[2] === 0 ? ' right' : ' wrong') : '') + (by === me ? ' mine' : '');
      const label = by !== me ? 'Close' : d.w ? 'Open the door' : d.t !== me ? (res && res.h[2] === 0 ? 'Three in a row. Pass it on' : 'Pass it on') : d.s === 'last' ? 'On to the last one' : 'Go on';
      fill(card, h('div', { class: 'gq-in', 'data-scroll': '1' }, sheetOf(open.q, by, res ? res.h[2] : null, res ? h('div', { class: 'gq-go' }, big(label, () => done(), by === me ? 'primary' : 'ghost')) : null)));
      if (grow && !calm() && card.animate) { const [x, y] = spot(d.p[by]), [c, r] = shape; card.animate([{ transformOrigin: ((x + .5) / c * 100) + '% ' + ((y + .5) / r * 100) + '%', transform: 'scale(.12)', opacity: 0 }, { transformOrigin: ((x + .5) / c * 100) + '% ' + ((y + .5) / r * 100) + '%', transform: 'none', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(.2,.8,.25,1)' }); }
      if (had || (res && by === me)) { const b = card.querySelector('.gq-go button,.gq-opts button'); if (b) b.focus({ preventScroll: true }); }
    }
    function sofar() {
      const d = now(); if (!d) return; const rows = d.h.slice().reverse(), line = (r) => (r === me ? 'You' : nm()) + ' ' + d.c[r][0] + ' of ' + d.c[r][1] + ' right';
      L.open('all', 'The last questions', [h('h3', {}, 'The last questions'), d.h.length ? h('p', {}, line(me) + '. ' + line(them) + '.') : null, rows.length ? h('ul', { class: 'gq-past' }, rows.filter((q) => Q[q[1]]).map((q) => h('li', { class: (q[2] === 0 ? 'yes ' : '') + q[0] }, face(q[0]), h('span', {}, Q[q[1]].q, h('b', {}, Q[q[1]].a[0]), q[2] ? h('small', {}, (q[0] === me ? 'You' : nm()) + ' said ' + Q[q[1]].a[q[2]]) : null)))) : h('p', {}, 'Nothing asked yet.'), credit(), h('div', { class: 'gm-lay-acts' }, big('Close', () => L.shut(), 'ghost'), !d.w && d.n ? A.sure('Give up', 'Give up? Tap again', () => { L.shut(); const e = now(); if (e && !e.w) A.send('quiz', { k: 'quit', id: e.id }, 'Gave up. You won at Six windows'); }) : null)]);
    }
    const credit = () => h('small', { class: 'gq-by' }, 'Most questions are from The Trivia API, the-trivia-api.com, under CC BY-NC 4.0, some of them shortened or reworded. The rest are our own.');

    // ----- everything as it stands -----
    function render(d, moving) {
      const my = mine(d), can = my && d.s === 'pick' && !moving, ends = can ? [1, -1].map((m) => step(d.p[me], m, d.r)) : [];
      stones.forEach((b, i) => { const on = ends.includes(i); b.classList.toggle('can', on); b.tabIndex = on ? 0 : -1; b.setAttribute('aria-label', SUBJ[RING[i]] + (on ? ', ' + num(d.r) + ' stones away' : '')); b.setAttribute('aria-disabled', String(!on)); }); ring.classList.toggle('choose', can);
      if (!(moving && d.s === 'ask')) for (const r of ['host', 'guest']) men[r].style.transform = stand(r, d.p[r], d); for (const r of ['host', 'guest']) men[r].classList.toggle('on', !d.w && d.t === r);
      if (!res) for (const r of ['host', 'guest']) { const open = d.w === r && !d.quit ? 64 : 0, was = litWas[r], v = d.l[r] | open; if (v !== was) { const add = was >= 0 ? (d.l[r] & ~was) : 0, i = add ? Math.log2(add & -add) : -1; homes[r].innerHTML = house(r, d.l[r], !!open, calm() ? -1 : i, tall); litWas[r] = v; if (add) buzz(18); } }
      dieBox.classList.toggle('ask', my && d.s === 'roll' && !res); dieBox.tabIndex = my && d.s === 'roll' ? 0 : -1;
      F.who(d.w ? '' : d.t, { [me]: lit(d.l[me]) + ' of 6 lit', [them]: lit(d.l[them]) + ' of 6 lit' }); if (moving) { F.acts(''); if (d.s === 'pick') { F.say(my ? 'Rolling' : nm() + ' rolls'); pickAt = 0; } tray(null); return; }
      cardUp(d); tray(can && pickAt ? d : null);
      if (d.w && !res) { F.end(d, d.quit ? (d.quit === me ? 'You gave up' : nm() + ' gave up') : d.w === me ? 'You are home' : nm() + ' is home first', d.quit ? '' : 'You ' + d.c[me][0] + ' of ' + d.c[me][1] + ' right, ' + nm() + ' ' + d.c[them][0] + ' of ' + d.c[them][1] + '.'); return; }
      if (res || d.w) { F.say(res && res.h[2] === 0 ? 'A right answer' : 'A miss', d.w || d.t === me ? '' : nm() + ' is next.'); F.acts(''); return; }
      if (d.s === 'ask') { F.say(my ? 'Your question' : nm() + '’s question', my ? (d.q.f ? 'Get it right and the door opens.' : lit(d.l[me]) < 5 ? '' : 'The last window.') : 'You can see it too.'); F.acts(''); return; }
      if (!my) { const t = d.h.length && d.h[d.h.length - 1][0] === me; F.say(d.s === 'pick' ? nm() + ' rolled ' + num(d.r) : nm() + '’s turn', d.s === 'last' ? 'All six lit. Only the last question is left.' : t ? goOf(d, me) : d.n ? '' : nm() + ' begins.'); F.acts(''); return; }
      if (d.s === 'last') { F.say('All six windows are lit', 'One last question opens your door.'); F.acts('last', () => big('Ask me', last)); return; }
      if (d.s === 'roll') { F.say(d.k ? cap(num(d.k)) + ' right. Roll again' : 'Your turn', d.k ? 'Up to three in one go.' : d.n > 1 && d.h.length && d.h[d.h.length - 1][0] === them ? goOf(d, them) : 'Roll, then pick which way to walk.'); F.acts('roll', () => big('Roll', roll)); return; }
      if (pickAt) { F.say('Your pick', 'Any subject you like.'); F.acts('back', () => big('Back', () => { pickAt = 0; render(now()); }, 'ghost')); return; }
      F.say('You rolled ' + num(d.r), 'Which way?'); F.acts('pick' + d.n, () => [-1, 1].map((m) => { const s = RING[step(d.p[me], m, d.r)]; return h('button', { type: 'button', class: 'gq-way', style: '--k:' + COLOR[s] + ';--t:' + (s === 6 ? '#2A2140' : '#fff'), onclick: () => pick(m) }, svgEl(sign(s, 20)), h('span', {}, SUBJ[s]), s < 6 && d.l[me] >> s & 1 ? h('i', { role: 'img', 'aria-label': 'lit already' }, A.ic('check', 16)) : null); }));
    }
    const goOf = (d, who) => { let n = 0, y = 0; for (let i = d.h.length - 1; i >= 0 && d.h[i][0] === who; i--) { n++; y += d.h[i][2] === 0 ? 1 : 0; } return (who === me ? 'You' : nm()) + ' had ' + (y ? num(y) + ' right' : 'a miss') + (y && n > y ? ', then a miss' : '') + '.'; };
    let trayIs = ''; function tray(d) { const sig = d ? 'p' + d.n : ''; if (trayIs === sig) return; trayIs = sig; fill(F.tray, d ? h('div', { class: 'gq-six', role: 'group', 'aria-label': 'Subjects' }, [0, 1, 2, 3, 4, 5].map((s) => h('button', { type: 'button', style: '--k:' + COLOR[s], onclick: () => pick(pickAt, s) }, svgEl(sign(s, 20)), h('span', {}, SUBJ[s]), d.l[me] >> s & 1 ? h('i', { role: 'img', 'aria-label': 'lit already' }, A.ic('check', 16)) : null))) : null); }
    function up() {
      const d = now(), none = F.start(d, credit); ring.classList.toggle('none', none); list.hidden = none; if (none) { shown = null; res = null; cardIs = ''; card.hidden = true; F.el.dataset.card = ''; tray(null); return; }
      if (shown && at(shown) === at(d) && shown.w === d.w) { if (!anim) render(d); return; } run();
    }
    function size() {
      const W = F.board.clientWidth, H = F.board.clientHeight; if (!W || !H) return; const best = [[5, 7], [6, 6], [7, 5]].map((s) => [Math.min(W / s[0], H / s[1]), s]).sort((a, b) => b[0] - a[0])[0]; cell = Math.floor(Math.min(best[0], 104)); shape = best[1]; const [c, r] = shape;
      for (const [k, v] of [['--cell', cell + 'px'], ['--cols', c], ['--rows', r]]) ring.style.setProperty(k, v); stones.forEach((b, i) => { const [x, y] = spot(i); b.style.gridArea = (y + 1) + '/' + (x + 1); }); yard.style.gridArea = '2/2/' + r + '/' + c; ring.classList.toggle('wide', c === 7); ring.classList.toggle('tall', c === 5); const g = c === 5 && cell * (r - 2) > 300 ? 15 : 0; if (g !== tall) { tall = g; litWas = { host: -1, guest: -1 }; } const d = now(); if (d && shown) for (const q of ['host', 'guest']) if (litWas[q] < 0) { litWas[q] = d.l[q] | (d.w === q && !d.quit ? 64 : 0); homes[q].innerHTML = house(q, d.l[q], litWas[q] > 63, -1, tall); } if (d) for (const q of ['host', 'guest']) men[q].style.transform = stand(q, d.p[q], d);
    }
    const ro = window.ResizeObserver ? new ResizeObserver(size) : null; if (ro) ro.observe(F.board);
    return { el: F.el, up, size, met: up, close() { alive = false; clearTimeout(resT); if (ro) ro.disconnect(); }, key(e) {
      if (e.key === 'Escape') return L.shut(); const n = +e.key; if (n >= 1 && n <= 4 && !card.hidden && !res) { const b = card.querySelectorAll('.gq-opts button')[n - 1]; if (b && !b.disabled) { b.click(); return true; } } return false;
    } };
  };
})();
