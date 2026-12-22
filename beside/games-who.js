/* Who is it: twenty-four little people drawn in Beside's own hand, with no faces, told apart by what they wear, their
   hair and their pets. Each of the two holds one of them; the other asks, turns down everyone it can't be, and guesses.
   games.js opens this file the first time the game is wanted. What is kept (game:who):
   { v, id, a: who began, t: who is to do something, p: who holds which person, l: [by, question, answer] in order,
     q: a typed question that waits, x: questions in a row still owed after a wrong guess, f: who each has turned down, w } */
(() => {
  'use strict';
  const A = window.BesideGames && window.BesideGames._; if (!A || A.G.who.act) return;
  const { G, h, fill, svgEl, other, seat, big, face, num, clamp, calm, buzz, store } = A;

  // ---------- the people ----------
  // name | skin | hair: s short, c curly, l long, b in a bun, n none, w wrapped away | its colour: d dark, f fair, r red, g grey
  // | hat: b beanie, c cap, s sun hat, w headscarf, and its colour: r red, y yellow, u blue | the rest: g glasses, b beard, e earrings,
  // h headphones, s scarf, t stripy top, c cat, d dog, p parrot | clothes
  const FOLK = `Ada|2|l|d|by|gs|#2F4A6B
Ben|1|s|f||bt|#2E7D6B
Cleo|5|c|d||et|#C5533D
Dev|4|s|d|cu|b|#4B5563
Elsa|1|b|g||ge|#7A4E8C
Finn|1|s|r|br|bs|#33533F
Gia|3|l|r|sy|e|#2C7A86
Hugo|2|n|||gh|#8A3B46
Ines|3|l|d||c|#D08A2E
Jack|2|c|f|cr|td|#2D5B8F
Kofi|6|s|d||ht|#E0A53A
Lena|1|l|f|bu|g|#A9435A
Max|2|c|r||gb|#3E5A46
Nia|4|w||wu|g|#C9789A
Omar|4|s|g||bs|#2B3A55
Pia|3|s|d|sr|et|#43688F
Quinn|1|c|r||h|#5B4B8A
Rosa|4|b|d||sp|#B8453A
Sam|2|s|g|cy|t|#37604E
Tess|1|l|f||hd|#7B3F5C
Uma|5|w||wy|t|#2E6E77
Vic|6|c|g|su|b|#A65A2E
Wes|6|n|||ec|#3D5F8C
Yuki|2|b|d||tc|#D7685A`.split('\n').map((l) => { const [name, skin, hair, hue, hat, more, cloth] = l.split('|'); return { name, skin: +skin, hair, hue, hat: hat[0] || '', tint: hat[1] || '', more, cloth }; });
  const SKIN = ['', '#F7D6BC', '#EDBC96', '#D79E72', '#B67A4E', '#8E5938', '#6B4430'], SHADE = ['', '#EBC1A2', '#DDA67E', '#C2875B', '#9E653D', '#77482C', '#563423'];
  const HAIR = { d: ['#33251F', '#54402F'], f: ['#E3B04B', '#C48F2C'], r: ['#C65A28', '#A2441A'], g: ['#D3D6DC', '#AEB3BD'] }, HAT = { r: ['#D0402F', '#A92E20'], y: ['#EDB332', '#C98F16'], u: ['#3E74BE', '#2C5896'] }, BACK = ['#F8E2C0', '#CDE2EC', '#E4D9F1', '#D6E9CF', '#F6D3CB', '#EFE6D2'];

  // What can be asked, by its place in the tray: the short word on its button, the thing it is about, the whole question,
  // how a yes and a no read afterwards, and who it fits. The answer comes by itself.
  const has = (k) => (p) => p.more.includes(k), hat = (k) => (p) => p.hat === k, hair = (k) => (p) => p.hair === k, hue = (k) => (p) => p.hue === k, tint = (k) => (p) => p.tint === k;
  const ASK = {
    hat: ['Any at all', 'a hat', 'Is your person wearing a hat or a headscarf?', 'Has a hat or headscarf', 'No hat, no headscarf', (p) => !!p.hat],
    hb: ['Beanie', 'a beanie', 'Is your person wearing a beanie?', 'Wears a beanie', 'No beanie', hat('b')],
    hc: ['Cap', 'a cap', 'Is your person wearing a cap?', 'Wears a cap', 'No cap', hat('c')],
    hs: ['Sun hat', 'a sun hat', 'Is your person wearing a sun hat?', 'Wears a sun hat', 'No sun hat', hat('s')],
    hw: ['Headscarf', 'a headscarf', 'Is your person wearing a headscarf?', 'Wears a headscarf', 'No headscarf', hat('w')],
    tr: ['Red', 'red on the head', 'Is the hat or headscarf red?', 'Red on the head', 'Nothing red on the head', tint('r')],
    ty: ['Yellow', 'yellow on the head', 'Is the hat or headscarf yellow?', 'Yellow on the head', 'Nothing yellow on the head', tint('y')],
    tu: ['Blue', 'blue on the head', 'Is the hat or headscarf blue?', 'Blue on the head', 'Nothing blue on the head', tint('u')],
    ll: ['Long', 'long hair', 'Does your person have long hair?', 'Long hair', 'No long hair', hair('l')],
    lc: ['Curly', 'curly hair', 'Does your person have curly hair?', 'Curly hair', 'No curls', hair('c')],
    lb: ['In a bun', 'a bun', 'Is your person’s hair in a bun?', 'Hair in a bun', 'No bun', hair('b')],
    ln: ['None', 'no hair at all', 'Does your person have no hair at all?', 'No hair at all', 'There is hair', hair('n')],
    ud: ['Dark', 'dark hair', 'Does your person have dark hair?', 'Dark hair', 'No dark hair', hue('d')],
    uf: ['Fair', 'fair hair', 'Does your person have fair hair?', 'Fair hair', 'No fair hair', hue('f')],
    ur: ['Red', 'red hair', 'Does your person have red hair?', 'Red hair', 'No red hair', hue('r')],
    ug: ['Grey', 'grey hair', 'Does your person have grey hair?', 'Grey hair', 'No grey hair', hue('g')],
    fg: ['Glasses', 'glasses', 'Does your person wear glasses?', 'Wears glasses', 'No glasses', has('g')],
    fb: ['Beard', 'a beard', 'Does your person have a beard?', 'Has a beard', 'No beard', has('b')],
    fe: ['Earrings', 'earrings', 'Does your person wear earrings?', 'Wears earrings', 'No earrings', has('e')],
    fh: ['Headphones', 'headphones', 'Is your person wearing headphones?', 'Wears headphones', 'No headphones', has('h')],
    cs: ['Scarf', 'a scarf', 'Is your person wearing a scarf at the neck?', 'Wears a scarf', 'No scarf', has('s')],
    ct: ['Stripes', 'stripes', 'Is your person wearing a stripy top?', 'Wears stripes', 'No stripes', has('t')],
    pp: ['Any pet', 'a pet', 'Does your person have a pet with them?', 'Has a pet', 'No pet', (p) => /[cdp]/.test(p.more)],
    pc: ['Cat', 'a cat', 'Does your person have a cat with them?', 'Has a cat', 'No cat', has('c')],
    pd: ['Dog', 'a dog', 'Does your person have a dog with them?', 'Has a dog', 'No dog', has('d')],
  };
  const TABS = [['Hat', 'hat hb hc hs hw tr ty tu'], ['Hair', 'll lc lb ln ud uf ur ug'], ['Face', 'fg fb fe fh'], ['Other', 'cs ct pp pc pd']].map(([t, l]) => [t, l.split(' ')]);
  const fits = (i, k) => (ASK[k][5](FOLK[i]) ? 1 : 0);
  // A person in words, for a closer look and for a screen reader.
  const HAIRS = { s: 'short', c: 'curly', l: 'long', b: 'in a bun' }, HATS = { b: 'beanie', c: 'cap', s: 'sun hat', w: 'headscarf' }, HUES = { d: 'dark', f: 'fair', r: 'red', g: 'grey' }, TINTS = { r: 'red', y: 'yellow', u: 'blue' }, MORE = { g: 'glasses', b: 'a beard', e: 'earrings', h: 'headphones', s: 'a scarf', t: 'a stripy top', c: 'a cat', d: 'a dog', p: 'a parrot' };
  const looks = (i) => { const p = FOLK[i], w = [p.hair === 'w' ? '' : p.hair === 'n' ? 'no hair' : p.hair === 'b' ? HUES[p.hue] + ' hair in a bun' : HAIRS[p.hair] + ' ' + HUES[p.hue] + ' hair', p.hat ? 'a ' + TINTS[p.tint] + ' ' + HATS[p.hat] : '', ...[...p.more].map((k) => MORE[k])].filter(Boolean); return A.cap(w.length > 1 ? w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1] : w[0]); };
  // For a question about a colour the word stands under each face, so it never hangs on the colour alone.
  const inWords = { u: (p) => (p.hue ? HUES[p.hue] : 'none'), t: (p) => (p.tint ? TINTS[p.tint] : 'none') };

  const n1 = (v) => Math.round(v * 10) / 10;
  function draw(i) {
    const p = FOLK[i], on = (k) => p.more.includes(k), sk = SKIN[p.skin], sd = SHADE[p.skin], [hc, hd] = HAIR[p.hue] || ['', ''], [tc, td] = HAT[p.tint] || ['', ''], o = [];
    const E = (s) => o.push(s), P = (d, f, x) => E(`<path d="${d}" fill="${f}"${x || ''}/>`), L = (d, s, w, x) => E(`<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${x || ''}/>`), C = (x, y, r, f, m) => E(`<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"${m || ''}/>`);
    // behind the head
    if (p.hair === 'l') { P('M25 44C22 12 78 12 75 44C75 58 79 70 81 84C75 92 66 91 61 86H39C34 91 25 92 19 84C21 70 25 58 25 44Z', hc); }
    if (p.hair === 'c') { const n = 11; for (let k = 0; k <= n; k++) { const a = Math.PI * (.86 + 1.28 * k / n); C(n1(50 + Math.cos(a) * 23), n1(43 + Math.sin(a) * 23), k % 2 ? 9 : 8, hc); } C(50, 28, 15, hc); }
    if (p.hair === 'b' && !p.hat) { C(50, 14, 10.5, hc); L('M43 17Q50 21 57 17', hd, 1.8); }
    // shoulders and neck
    P('M43 58h14v18a7 7 0 0 1-14 0z', sd); P('M12 101C12 82 27 74 40 73Q50 83 60 73C73 74 88 82 88 101Z', p.cloth);
    if (on('t')) { L('M22 84Q31 79.500 40 80.500M60 80.500Q69 79.500 78 84', '#FFF8EA', 3.8); L('M16.500 92Q33 86 50 88.500Q67 86 83.500 92', '#FFF8EA', 3.8); L('M14.500 100Q33 94.500 50 97Q67 94.500 85.500 100', '#FFF8EA', 3.8); }
    else L('M40 73.500Q50 83.500 60 73.500', 'rgba(255,255,255,.35)', 2);
    if (p.hat === 'w') { P('M21 47C19 10 81 10 79 47C80 64 82 76 72 85C62 92 38 92 28 85C18 76 20 64 21 47Z', tc); E(`<ellipse cx="50" cy="46" rx="17" ry="20" fill="${sk}"/>`); L('M33 46C33 24 67 24 67 46', td, 1.8, ' opacity=".8"'); L('M30 70C40 79 58 80 71 66M27 79C40 89 60 88 73 77', td, 2, ' opacity=".85"'); }
    else {
      C(50, 44, 22, sk);
      if (p.hair === 's' || p.hair === 'b') P(i % 2 ? 'M27.500 47C23 19 40 15 51 15.500C64 16 77 21 72.500 47C71.500 38 68 32.500 61 30C52 35 38 35 32 32C29.500 36 28.500 41 27.500 47Z' : 'M27.500 47C23 19 38 15 50 15.500C64 15 77 21 72.500 47C71.500 38 70 34 66 31C56 34 46 32 40 28C36 33 28.500 37 27.500 47Z', hc);
      if (p.hair === 'l') { P('M27.500 46C25 22 40 18 50 18C60 18 75 22 72.500 46C70 36 61 32 54 25C47 33 32 34 27.500 46Z', hc); P('M27 42C21 56 25 70 19 84C25 91 33 88 34 80C34 66 29 56 30 44Z', hc); P('M73 42C79 56 75 70 81 84C75 91 67 88 66 80C66 66 71 56 70 44Z', hc); L('M25 58C24.500 68 25 76 24.500 83M75 58C75.500 68 75 76 75.500 83', hd, 1.6); }
      if (p.hair === 'c') { for (const [x, y, r] of [[33, 31, 7.5], [42, 26, 7.5], [52, 25, 7.5], [61, 27, 7], [68, 33, 6.5]]) C(x, y, r, hc); L('M35 24q4-4 8-1M50 20q5-2 8 2M62 27q4 0 5 4', hd, 1.7); }
      if (p.hair === 'n') L('M37 28Q44 22.500 52 23.500', '#fff', 3, ' opacity=".35"');
      if (on('b')) { P('M28.200 45C28 62 38 72.500 50 72.500C62 72.500 72 62 71.800 45C69 54 61 55.500 50 55.500C39 55.500 31 54 28.200 45Z', hc); L('M41 64v3M50 66v3M59 64v3', hd, 1.8); }
      if (p.hat === 'b') { P('M26 34C24 3 76 3 74 34Z', tc); L('M38 12.500C35 18 35 23 35 28M50 10.500V28M62 12.500C65 18 65 23 65 28', td, 1.8); E(`<rect x="23" y="26" width="54" height="13" rx="6.500" fill="${td}"/>`); L('M32 29.500v6M41 29.500v6M50 29.500v6M59 29.500v6M68 29.500v6', tc, 2); C(50, 10, 6, '#FFF8EA'); }
      if (p.hat === 'c') { P('M27 35C26 8 74 8 73 35Z', tc); L('M50 14.500V34M38 17C34 23 33.500 29 33.500 34', td, 1.8); P('M44 31H73C88 31 95 36 95 40.500C82 42.500 62 41.500 44 38Z', td); C(50, 14.500, 2.6, td); }
      if (p.hat === 's') { P('M31 32C29 6 71 6 69 32Z', tc); P('M30 25.500C40 29 60 29 70 25.500L69.500 33H30.500Z', '#FFF8EA'); E(`<ellipse cx="50" cy="34" rx="40" ry="7.500" fill="${td}"/>`); E(`<ellipse cx="50" cy="32.500" rx="39" ry="6" fill="${tc}"/>`); P('M31 31.500C40 34 60 34 69 31.500L68.500 27C58 30 42 30 31.500 27Z', '#FFF8EA'); }
    }
    if (on('g')) { const y = 47, x = p.hat === 'w' ? 8.2 : 9.3, r = p.hat === 'w' ? 6.6 : 7.6; for (const s of [-1, 1]) E(i % 2 ? `<rect x="${n1(50 + s * x - r)}" y="${n1(y - r * .85)}" width="${r * 2}" height="${n1(r * 1.7)}" rx="3.500" fill="#fff" fill-opacity=".55" stroke="#23262F" stroke-width="2.800"/>` : `<circle cx="${50 + s * x}" cy="${y}" r="${r}" fill="#fff" fill-opacity=".55" stroke="#23262F" stroke-width="2.800"/>`); if (p.hat !== 'w') L('M33 45.500L28.500 43.500M67 45.500L71.500 43.500', '#23262F', 2.4); }
    if (on('e')) { for (const x of [27, 73]) { if (p.hat === 'w') continue; C(x, 53, 2.2, '#FFE08A'); E(`<path d="M${x} 55l4.600 7a4.800 4.800 0 1 1-9.200 0z" fill="${p.hue === 'f' ? '#2C7A86' : '#F2C230'}" stroke="#7A5200" stroke-width="1.200" stroke-linejoin="round"/>`); } }
    if (on('h')) { const c = '#23262F'; L('M25 44C22 8 78 8 75 44', c, 5.5); for (const x of [17.5, 70.5]) E(`<rect x="${x}" y="34" width="12" height="22" rx="6" fill="${c}"/><rect x="${x + 3.4}" y="38.500" width="5" height="13" rx="2.500" fill="#fff" opacity=".45"/>`); }
    if (on('s')) { const c = p.tint === 'r' ? '#2E8B6F' : p.tint ? '#C8382D' : i % 2 ? '#3E74BE' : '#E0A53A'; E(`<rect x="28" y="66" width="44" height="14" rx="7" fill="${c}"/><rect x="57" y="72" width="13" height="28" rx="4" fill="${c}"/>`); L('M36 67.500v11M44 67v12M52 67v12M60 67v9', '#FFF8EA', 2.6); L('M58.500 84h10M58.500 91h10', '#FFF8EA', 2.6); }
    // a pet at the shoulder, with a light edge round it so it stands clear of the clothes
    const edge = ' stroke="#FFF8EA" stroke-width="2.400" stroke-linejoin="round"';
    if (on('c')) E(`<g transform="translate(77 79)">${`<path d="M-13 24C-15 8-13 0-13-5L-13.500-17L-5-10.500H5L13.500-17L13-5C13 0 15 8 13 24Z" fill="#4A4E5C"${edge}/><path d="M-5-3h-13M-5 0l-12 4M5-3h13M5 0l12 4" stroke="#FFF8EA" stroke-width="1.300" stroke-linecap="round"/><path d="M-4 8h8M-4.500 13h9" stroke="#343743" stroke-width="2.200" stroke-linecap="round"/>`}</g>`);
    if (on('d')) E(`<g transform="translate(77 79)"><path d="M-10 24C-12 10-12 2-12-3C-12-13-6-15 0-15C6-15 12-13 12-3C12 2 12 10 10 24Z" fill="#C98A4B"${edge}/><path d="M-9-12C-18-13-19 1-15.500 7C-12.500 8-10 4-9-3ZM9-12C18-13 19 1 15.500 7C12.500 8 10 4 9-3Z" fill="#8A5528"/><ellipse cx="0" cy="3" rx="6.500" ry="5" fill="#F2D6B0"/><circle cx="0" cy="1" r="2.400" fill="#33251F"/><path d="M-9 13h18" stroke="#D0402F" stroke-width="3.600"/><circle cx="0" cy="16" r="2.600" fill="#F2C230"/></g>`);
    if (on('p')) E(`<g transform="translate(80 66)"><path d="M-4 16L2 34L8 16Z" fill="#2C5896"${edge}/><path d="M-9 4C-9-10-3-15 3-15C10-15 13-8 12 4C11 16 6 21 1 21C-5 21-9 14-9 4Z" fill="#3E9A5C"${edge}/><path d="M3-1C11-1 12 6 10 13C7 18 3 16 1 11Z" fill="#2C7345"/><path d="M-8-8C-16-8-17-1-13 2C-11 0-9-1-7-1Z" fill="#F2C230"/></g>`);
    return `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false"><rect x="-60" y="-60" width="220" height="220" fill="${BACK[i % 6]}"/>${o.join('')}</svg>`;
  }

  // ---------- the rules ----------
  const asked = (d, r) => d.l.filter((q) => q[0] === r).length; // a step carries how many are in already, so a double tap counts once
  const pass = (d, r) => (d.x[r] ? { t: r, x: { ...d.x, [r]: d.x[r] - 1 } } : { t: other(r) }); // r has had a question: the other's go, unless r is owed one
  G.who.first = () => { const a = Math.floor(Math.random() * 24), b = (a + 1 + Math.floor(Math.random() * 23)) % 24; return { p: { host: a, guest: b } }; };
  G.who.act = (d, o) => {
    const r = o.by, u = other(r), put = (...q) => d.l.concat([q]).slice(-200);
    if (o.k === 'new') return (d ? d.id : '') === o.from && A.each(o.p, (i) => A.whole(i, 0, 23)) ? { v: 1, id: o.id, a: o.first, t: o.first, p: o.p, l: [], q: null, x: { host: 0, guest: 0 }, f: { host: 0, guest: 0 }, w: '' } : null;
    if (!d || d.w || o.id !== d.id) return null;
    if (o.k === 'f') return A.whole(o.m, 0, 0xffffff) && d.f[r] !== o.m ? { ...d, f: { ...d.f, [r]: o.m } } : null;
    if (o.k === 'quit') return { ...d, w: u, quit: r };
    if (o.k === 'ans') return d.q && d.q.b === u && o.n === asked(d, u) ? { ...d, l: d.l.concat([[u, '~' + d.q.x, o.a ? 1 : 0]]), q: null, ...pass(d, u) } : null;
    if (o.n !== asked(d, r)) return null;
    if (o.k === 'ask') {
      if (d.t !== r || d.q || typeof o.q !== 'string') return null; if (o.q === '*') return { ...d, l: put(r, '*', 2), ...pass(d, r) };
      if (o.q[0] === '~') { const x = o.q.slice(1, 91).trim(); return x ? { ...d, q: { x, b: r }, t: u } : null; }
      return ASK[o.q] ? { ...d, l: put(r, o.q, fits(d.p[u], o.q)), ...pass(d, r) } : null;
    }
    if (o.k !== 'say' || !A.whole(o.c, 0, 23)) return null; const hit = d.p[u] === o.c, l = put(r, '=' + o.c, hit ? 1 : 0); if (hit) return { ...d, l, w: r };
    return { ...d, l, x: { ...d.x, [u]: Math.min(99, d.x[u] + 1) }, t: d.t === r && !d.q ? u : d.t }; // a wrong guess: the other has two questions in a row
  };

  // ---------- the table ----------
  A.views.who = () => {
    const F = seat('who'), { me, them } = A.who(), nm = A.them, room = 'beside.play.who.' + A.room() + '.' + me, now = () => A.now('who'), grid = h('div', { class: 'gw', role: 'group', 'aria-label': 'The people' });
    let gid = '', down = 0, mode = '', tab = 0, sel = '', said = '', saveT = 0, holdT = 0, held = false, focus = 0, over = null, len = 0, trayIs = '';
    const cards = FOLK.map((p, i) => {
      const leaf = h('span', { class: 'gw-leaf' }, h('span', { class: 'gw-pic', html: draw(i) }), h('b', {}, h('span', {}, p.name), h('i', { class: 'u' }, inWords.u(p)), h('i', { class: 't' }, inWords.t(p))));
      const el = h('button', { type: 'button', class: 'gw-card', tabindex: i ? '-1' : '0', onclick: () => press(i), onfocus: () => { focus = i; cards.forEach((c, k) => { c.el.tabIndex = k === i ? 0 : -1; }); } }, h('span', { class: 'gw-slot', 'aria-hidden': 'true' }, p.name), leaf);
      // hold a face to see it close
      el.addEventListener('pointerdown', (e) => { held = false; clearTimeout(holdT); if (e.button) return; const x = e.clientX, y = e.clientY; el.onpointermove = (m) => { if (Math.hypot(m.clientX - x, m.clientY - y) > 9) clearTimeout(holdT); }; holdT = setTimeout(() => { held = true; buzz(12); close1(i, p.name, looks(i)); }, 460); });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => { clearTimeout(holdT); el.onpointermove = null; });
      return { el, leaf };
    });
    fill(grid, cards.map((c) => c.el)); F.board.append(grid);
    const mine = h('button', { type: 'button', class: 'gw-mine', onclick: () => { const d = now(); if (d) close1(d.p[me], FOLK[d.p[me]].name, 'Your person. ' + nm() + ' has to find out who it is.', [big('So far', () => sofar(), 'ghost'), big('Close', () => shut())]); } }), list = h('button', { type: 'button', class: 'gm-ic gw-list', 'aria-label': 'So far', title: 'So far', onclick: () => sofar() }, svgEl('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M9 7h10M9 12h10M9 17h7M5 7h.01M5 12h.01M5 17h.01" /></svg>'));
    F.foot.prepend(mine); F.foot.insertBefore(list, F.foot.lastElementChild);

    // ----- turning faces down, by hand -----
    const isDown = (i) => !!(down >> i & 1), left = (m) => { let n = 0; for (let i = 0; i < 24; i++) n += m >> i & 1 ? 0 : 1; return n; };
    const keep = (seen) => { const was = store.get(room) || {}, d = now(); store.set(room, { id: gid, m: down, was: d ? d.f[me] : 0, seen: seen || (was.id === gid && was.seen) ? 1 : 0 }); };
    const save = () => { clearTimeout(saveT); saveT = 0; const d = now(); if (d && !d.w && d.id === gid && d.f[me] !== down) { A.send('who', { k: 'f', id: gid, m: down }); keep(); } };
    function paint(i, moves) {
      const c = cards[i], off = isDown(i), d = now(); c.el.classList.toggle('down', off); c.el.setAttribute('aria-pressed', String(off)); c.el.setAttribute('aria-label', FOLK[i].name + '. ' + looks(i) + (off ? '. Turned down' : ''));
      if (!moves || calm() || !c.leaf.animate) return; c.leaf.getAnimations().forEach((a) => a.cancel()); const T = (a, o, s, e) => ({ transform: 'rotateX(' + a + 'deg) scale(' + (s || 1) + ')', offset: o, easing: e || 'ease-in-out' });
      c.leaf.animate(off ? [T(0, 0, 1, 'cubic-bezier(.3,0,.7,.4)'), T(-7, .14, 1.03, 'cubic-bezier(.5,0,.95,.5)'), T(88, .58, 1, 'cubic-bezier(.1,.6,.4,1)'), T(70, .74, 1, 'cubic-bezier(.6,0,.9,.4)'), T(88, .87, 1, 'cubic-bezier(.1,.6,.4,1)'), T(81, .94, 1, 'ease-in'), T(88, 1)] : [T(88, 0, 1, 'cubic-bezier(.2,.7,.3,1)'), T(-12, .55, 1.04), T(5, .8, 1.01), T(0, 1)], { duration: off ? 520 : 460 });
      if (d) F.who(turnOf(d), extra(d));
    }
    function press(i) {
      if (held) { held = false; return; } const d = now(); if (!d || d.w) return;
      if (mode === 'guess') { if (isDown(i)) return; close1(i, 'Is it ' + FOLK[i].name + '?', 'A wrong guess gives ' + nm() + ' two questions in a row.', [big('Yes, ' + FOLK[i].name, () => { shut(); const e = now(); mode = ''; if (!e || e.w) return; save(); const hit = e.p[them] === i; buzz(hit ? [30, 60, 60] : 60); said = hit ? '' : 'Not ' + FOLK[i].name; A.send('who', { k: 'say', id: e.id, n: asked(e, me), c: i }, hit ? 'Guessed your person. The game is over' : 'Guessed wrong. You have two questions in a row'); }), big('Not yet', () => shut(), 'ghost')]); return; }
      down ^= 1 << i; buzz(isDown(i) ? [6, 170, 9] : 8); paint(i, true); keep(); clearTimeout(saveT); saveT = setTimeout(save, 1600);
    }

    // ----- a closer look, and what has been asked -----
    const shut = () => { if (!over) return false; const e = over; over = null; e.el.remove(); if (e.back && e.back.isConnected) e.back.focus({ preventScroll: true }); return true; };
    function lay(cls, label, ...kids) { const back = over ? over.back : document.activeElement; if (over) over.el.remove(); const el = h('div', { class: 'gw-over ' + cls, role: 'dialog', 'aria-label': label, onclick: (e) => { if (e.target === el) shut(); } }, h('div', { class: 'gw-sheet' }, kids)); over = { el, back }; F.el.append(el); const b = el.querySelector('button'); if (b) b.focus({ preventScroll: true }); }
    function close1(i, title, words, acts) { lay('one', title, h('div', { class: 'gw-big', html: draw(i) }), h('h3', {}, title), h('p', {}, words), h('div', { class: 'gw-acts' }, acts || big('Close', () => shut(), 'ghost'))); }
    const reads = (q) => (ASK[q[1]] ? ASK[q[1]][q[2] ? 3 : 4] : q[1] === '*' ? 'Asked out loud' : q[1][0] === '=' ? (q[2] ? 'It was ' : 'Not ') + FOLK[+q[1].slice(1)].name : '“' + q[1].slice(1) + '” ' + (q[2] ? 'Yes' : 'No'));
    function sofar() {
      const d = now(); if (!d) return; const side = (r) => { const l = d.l.filter((q) => q[0] === r).reverse(); return h('div', { class: 'gw-side ' + r }, h('h4', {}, face(r), r === me ? 'You know' : nm() + ' knows'), l.length ? h('ul', {}, l.map((q) => h('li', { class: q[2] === 1 ? 'yes' : '' }, h('i', { 'aria-hidden': 'true' }), reads(q)))) : h('p', {}, 'Nothing yet')); };
      lay('all', 'So far', h('h3', {}, 'So far'), h('div', { class: 'gw-two' }, side(me), side(them)), h('div', { class: 'gw-acts' }, big('Close', () => shut(), 'ghost'), !d.w && d.l.length ? A.sure('Give up', 'Give up? Tap again', () => { shut(); const e = now(); if (e && !e.w) A.send('who', { k: 'quit', id: e.id }, 'Gave up. You won at Who is it'); }) : null));
    }

    // ----- asking -----
    function ask(q) { const d = now(); if (!d || d.w || d.t !== me || d.q) return; save(); mode = ''; sel = ''; said = ''; const k = ASK[q]; buzz(10); A.send('who', { k: 'ask', id: d.id, n: asked(d, me), q }, k ? 'Asked about ' + k[1] + '. Your turn' : q === '*' ? 'Your turn at Who is it' : 'Asked about your person. Yes or no?'); if (k && !calm() && F.foot.animate) F.foot.querySelector('.gm-words b').animate([{ transform: 'scale(.8)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: .6 }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.3,1)' }); }
    const field = h('input', { type: 'text', maxlength: '90', placeholder: 'Would your person sing in the car?', 'aria-label': 'Your own question', autocomplete: 'off', enterkeyhint: 'send', oninput: () => { go1.disabled = !field.value.trim(); } }), go1 = h('button', { type: 'submit', class: 'btn sm primary', disabled: true }, 'Ask'), own = h('form', { class: 'gw-own', onsubmit: (e) => { e.preventDefault(); const x = field.value.trim(); if (!x) return; field.value = ''; go1.disabled = true; field.blur(); ask('~' + x); } }, field, go1);
    function tray(d) {
      const on = mode === 'ask' && !d.w && d.t === me && !d.q; if (!on) { mode = mode === 'ask' ? '' : mode; if (trayIs) { trayIs = ''; F.tray.replaceChildren(); } return; }
      const known = Object.fromEntries(d.l.filter((q) => q[0] === me).map((q) => [q[1], q[2]])), out = A.inCall() && A.here(), sig = JSON.stringify([tab, sel, known, out]); if (trayIs === sig) return; const had = F.tray.contains(document.activeElement) && document.activeElement.dataset.k; trayIs = sig;
      fill(F.tray, h('div', { class: 'gw-tabs', role: 'group', 'aria-label': 'Ask about' }, TABS.map(([t], i) => h('button', { type: 'button', 'data-k': 't' + i, 'aria-pressed': String(tab === i), onclick: () => { tab = i; sel = ''; up(); } }, t)).concat(h('button', { type: 'button', 'data-k': 't4', 'aria-pressed': String(tab === 4), onclick: () => { tab = 4; sel = ''; up(); field.focus({ preventScroll: true }); } }, 'Your own'))),
        tab === 4 ? h('div', { class: 'gw-mineq' }, own, out ? big('Asked out loud', () => ask('*'), 'ghost') : null) : h('div', { class: 'gw-chips', role: 'group', 'aria-label': TABS[tab][0] }, TABS[tab][1].map((k) => { const t = { tr: 'r', ty: 'y', tu: 'u' }[k], got = k in known; return h('button', { type: 'button', 'data-k': k, class: got ? 'got' : '', disabled: got || null, 'aria-pressed': String(sel === k), onclick: () => { sel = sel === k ? '' : k; buzz(6); up(); } }, t ? h('i', { class: 'dot', style: 'background:' + HAT[t][0] }) : null, ASK[k][0] + (got ? (known[k] ? ': yes' : ': no') : '')); })));
      if (had) { const b = F.tray.querySelector('[data-k="' + had + '"]'); if (b) b.focus({ preventScroll: true }); }
    }

    // ----- everything as it stands -----
    const turnOf = (d) => (d.w ? '' : d.t), extra = (d) => ({ [me]: left(down) + ' left', [them]: left(d.f[them]) + ' left' });
    function up() {
      const d = now(); if (F.start(d)) { gid = ''; mode = ''; F.tray.replaceChildren(); trayIs = ''; mine.hidden = list.hidden = true; grid.classList.add('none'); return; }
      mine.hidden = list.hidden = false; grid.classList.remove('none');
      if (gid !== d.id) {
        shut(); gid = d.id; mode = ''; sel = ''; said = ''; len = d.l.length; const r = store.get(room); down = r && r.id === gid && r.was === d.f[me] ? r.m : d.f[me]; cards.forEach((c, i) => paint(i)); mine.innerHTML = draw(d.p[me]); mine.setAttribute('aria-label', 'Your person: ' + FOLK[d.p[me]].name);
        if (!d.l.length && !d.w && !calm() && grid.animate) cards.forEach((c, i) => c.leaf.animate([{ transform: 'rotateX(88deg)' }, { transform: 'rotateX(-9deg)', offset: .7 }, { transform: 'none' }], { duration: 480, delay: 60 + (i % 6) * 45 + Math.floor(i / 6) * 60, fill: 'backwards', easing: 'cubic-bezier(.2,.7,.3,1)' }));
        if (!d.w && !(r && r.id === gid && r.seen)) { close1(d.p[me], 'You have ' + FOLK[d.p[me]].name, nm() + ' has to find out who it is. Ask, turn down everyone it can’t be, and guess.', big('Got it', () => shut())); keep(1); }
      } else if (d.f[me] !== (store.get(room) || {}).was && !saveT) { down = d.f[me]; cards.forEach((c, i) => paint(i)); keep(); }
      if (len < d.l.length) { const q = d.l[d.l.length - 1]; if (q[0] === them) said = ''; len = d.l.length; }
      const my = d.l.filter((q) => q[0] === me), last = my[my.length - 1], theirs = d.l.filter((q) => q[0] === them).pop(), lastIs = d.l.length && d.l[d.l.length - 1][0] === me;
      if (d.t !== me || d.q || d.w) sel = ''; if (d.w) mode = ''; if (mode === 'guess') sel = '';
      const about = sel || (last && ASK[last[1]] ? last[1] : ''); grid.classList.toggle('say-u', !d.w && about[0] === 'u'); grid.classList.toggle('say-t', !d.w && about[0] === 't'); grid.classList.toggle('pick', mode === 'guess');
      F.who(turnOf(d), extra(d)); tray(d); F.el.dataset.mode = mode;
      if (d.w) {
        F.cover('end' + d.id, () => h('div', { class: 'gw-end' }, [them, me].map((r) => h('figure', { class: r }, h('span', { html: draw(d.p[r]) }), h('figcaption', {}, h('b', {}, FOLK[d.p[r]].name), r === me ? 'was yours' : 'was ' + nm() + '’s')))));
        const q = d.l[d.l.length - 1]; F.end(d, d.quit ? (d.quit === me ? 'You gave up' : nm() + ' gave up') : '', d.quit ? '' : (d.w === me ? 'You found ' : nm() + ' found ') + FOLK[+q[1].slice(1)].name + ' with ' + (asked(d, d.w) === 2 ? 'one question' : num(asked(d, d.w) - 1) + ' questions')); return;
      }
      F.cover(''); const act = (k, ...b) => F.acts(k + d.t + (d.q ? 'q' : ''), () => b.map((f) => f())), guess = () => big('Guess', () => { mode = 'guess'; up(); }, 'ghost'), back = () => big('Back', () => { mode = ''; sel = ''; up(); }, 'ghost');
      if (mode === 'guess') { F.say('Who is it?', 'Tap the face.'); act('guess', back); return; }
      if (d.q && d.t === me) { const say = (a) => () => { const e = now(); if (!e.q) return; buzz(10); A.send('who', { k: 'ans', id: e.id, n: asked(e, them), a }, e.x[them] ? 'Said ' + (a ? 'yes' : 'no') + '. Your turn at Who is it' : ''); }; F.say('“' + d.q.x + '”', nm() + ' asks about ' + FOLK[d.p[me]].name); act('ans', () => big('Yes', say(1)), () => big('No', say(0))); return; }
      if (d.q) { F.say('Waiting for ' + nm(), '“' + d.q.x + '”'); act('wait', guess); return; }
      if (d.t === me) {
        if (mode === 'ask') { F.say(sel ? ASK[sel][2] : tab === 4 ? 'Your own question' : 'Ask about ' + ['a hat', 'their hair', 'their face', 'the rest'][tab], sel ? '' : tab === 4 ? nm() + ' answers yes or no.' : 'Pick one, the answer comes at once.'); F.acts('ask' + sel, () => [sel ? big('Ask', () => ask(sel)) : null, back()]); return; }
        const more = d.x[me] ? 'You have two questions' : 'Your turn', told = theirs && !lastIs ? (theirs[1][0] === '=' ? nm() + ' guessed ' + FOLK[+theirs[1].slice(1)].name + '. Wrong.' : theirs[1] === '*' ? nm() + ' asked out loud.' : ASK[theirs[1]] ? nm() + ' asked about ' + ASK[theirs[1]][1] + ': ' + (theirs[2] ? 'yes.' : 'no.') : 'You said ' + (theirs[2] ? 'yes.' : 'no.')) : lastIs && last ? reads(last) + '.' : 'Ask something, or hold a face to see it close.';
        F.say(more, told); act('go', () => big('Ask', () => { mode = 'ask'; up(); }), guess); return;
      }
      F.say(said || (last && lastIs ? reads(last) : nm() + '’s turn'), said ? nm() + ' has two questions in a row.' : last && lastIs && last[1] !== '*' ? 'Turn down everyone it can’t be. ' + nm() + ' is next.' : d.l.length || d.a === me ? '' : nm() + ' begins. Hold a face to see it close.'); act('no', guess);
    }
    // The faces as large as the room allows, in whole rows.
    function size() {
      const W = F.board.clientWidth, H = F.board.clientHeight; if (!W || !H) return; let b = null;
      for (const c of [3, 4, 6, 8, 12]) { const g = Math.min(W, H) < 420 ? 6 : 10, n = 24 / c, hh = (H - g * (n - 1)) / n, nh = hh < 74 ? 14 : hh < 112 ? 19 : 24, w = Math.min((W - g * (c - 1)) / c, (hh - nh) * 1.16), s = Math.min(w, (hh - nh) * 1.1); if (!b || s > b.s) b = { s, c, g, nh, w, h: Math.min(hh, w * 1.12 + nh) }; }
      for (const [k, v] of [['--cols', b.c], ['--g', b.g + 'px'], ['--w', Math.floor(b.w) + 'px'], ['--h', Math.floor(b.h) + 'px'], ['--n', b.nh + 'px']]) grid.style.setProperty(k, v);
    }
    const ro = window.ResizeObserver ? new ResizeObserver(size) : null; if (ro) ro.observe(F.board);
    return { el: F.el, up, size, met: up, wake: (on) => { if (!on) save(); }, close() { save(); clearTimeout(saveT); clearTimeout(holdT); if (ro) ro.disconnect(); }, key(e) {
      if (e.key === 'Escape') { if (shut()) return true; if (mode) { mode = ''; sel = ''; up(); return true; } return false; }
      const m = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!m || over || !grid.contains(document.activeElement)) return false; const c = +getComputedStyle(grid).getPropertyValue('--cols') || 6; cards[clamp(focus + (/Up|Down/.test(e.key) ? m * c : m), 0, 23)].el.focus({ preventScroll: true }); return true;
    } };
  };
})();
