/* Two cities: a board of London and Los Angeles with a flight each way. Buy places, collect rent, build them up; the
   richest wins, after a set number of rounds or when one of the two has nothing left.
   games.js opens this file the first time the game is wanted. What is kept (game:town):
   { v, id, a: who began, g: whose go it is, t: who is to do something, n: steps so far, s: what they are to do,
     len: how many rounds (0: until someone is broke), rn: this round, p: where each stands, c: cash, j: tries in bed,
     k: flasks of coffee, o: who owns each place, b: floors on each (m: borrowed on), r: the last roll, db: doubles in a row,
     q: a price or a bill that waits, of: an offer that waits, u: postcards seen, h: what happened, e: how many things have, w } */
(() => {
  'use strict';
  const A = window.BesideGames && window.BesideGames._; if (!A || A.G.town.act) return;
  const { G, h, ic, fill, other, seat, big, face, num, clamp, calm, buzz, store, whole, svgEl } = A;

  // ---------- the board: 32 places, London 31 to 14 and Los Angeles 15 to 30 ----------
  // name | what: g payday, h a place, a an airport, p a postcard, t a bill, b the bed, d a day off, r the red-eye | set | price
  const SPOT = `Payday|g
Brick Lane|h|0|60
Postcard|p
Columbia Road|h|0|60
Bed|b
Greenwich|h|1|100
Phone bill|t||100
South Bank|h|1|120
Day off|d
Hampstead Heath|h|2|160
Postcard|p
Primrose Hill|h|2|180
Covent Garden|h|3|220
Notting Hill|h|3|240
Heathrow|a||200
LAX|a||200
Venice Beach|h|4|140
Postcard|p
Santa Monica|h|4|140
Echo Park|h|5|200
Silver Lake|h|5|220
Red-eye flight|r
Koreatown|h|6|260
Little Tokyo|h|6|260
Parking ticket|t||120
Grand Central Market|h|6|280
Postcard|p
Griffith Park|h|7|300
Mulholland Drive|h|7|320
Malibu|h|7|360
Burbank|a||200
Gatwick|a||200`.split('\n').map((l) => { const [name, k, set, price] = l.split('|'); return { name, k, set: set ? +set : -1, price: +price || 0 }; });
  const SETS = [0, 1, 2, 3, 4, 5, 6, 7].map((s) => SPOT.map((q, i) => (q.k === 'h' && q.set === s ? i : -1)).filter((i) => i >= 0)), AIR = [14, 15, 30, 31], FLOOR = [50, 60, 90, 120, 80, 110, 140, 170];
  const PAY = 200, START = 1200, COFFEE = 50, BED = 4, TOP = 4, five = (v) => Math.round(v / 5) * 5;
  const RENT = SPOT.map((q) => (q.k !== 'h' ? null : [five(q.price * .13), five(q.price * .6), five(q.price * 1.6), five(q.price * 2.9), five(q.price * 4.1)]));

  // The postcards. m: money in or out, y: from (or to) the other one, f: so much for every floor, k: a flask to keep, z: to bed,
  // a: on to the next airport, n: back so many, to: go there.
  const CARDS = [
    ['Your photo wins a prize.', { m: 100 }], ['There is money in an old coat pocket.', { m: 40 }], ['A tax refund, for once.', { m: 80 }], ['Someone buys your old sofa.', { m: 60 }], ['The late train pays you back.', { m: 30 }], ['Your plant wins best in show.', { m: 50 }],
    ['You win a bet. Lunch is not on you.', { y: 30 }], ['You lose a bet about the weather. Dinner is on you.', { y: -40 }],
    ['The boiler stops working.', { m: -70 }], ['A cracked phone screen, again.', { m: -60 }], ['The lights were on all month.', { m: -40 }], ['One bag too many at the airport.', { m: -50 }], ['Concert tickets. Worth it.', { m: -80 }], ['New glasses.', { m: -45 }],
    ['The roofs need work: 25 for each of your floors.', { f: 25 }], ['A flask of coffee. Keep it: it gets you out of bed.', { k: 1 }], ['A free coffee on your card. Keep it: it gets you out of bed.', { k: 1 }],
    ['You sleep through three alarms. Back to bed.', { z: 1 }], ['A cheap flight. Go to the next airport.', { a: 1 }], ['You forgot your keys. Go back three.', { n: 3 }],
    ['The sun is out in Santa Monica. Go there.', { to: 18 }], ['Tea in Notting Hill. Go there.', { to: 13 }], ['Straight to payday.', { to: 0 }], ['A long walk on Hampstead Heath. Go there.', { to: 9 }], ['Sunset at Griffith Park. Go there.', { to: 27 }],
  ];

  // ---------- the rules ----------
  const ch = (r) => (r === 'host' ? 'h' : 'g'), own = (d, i) => (d.o[i] === 'h' ? 'host' : d.o[i] === 'g' ? 'guest' : ''), pawned = (d, i) => d.b[i] === 'm', floors = (d, i) => (d.b[i] === 'm' ? 0 : +d.b[i]);
  const put = (s, i, c) => s.slice(0, i) + c + s.slice(i + 1), sale = (i) => SPOT[i].price > 0 && SPOT[i].k !== 't', mates = (i) => (SPOT[i].k === 'a' ? AIR : SETS[SPOT[i].set]), ports = (d, r) => AIR.filter((i) => own(d, i) === r);
  const full = (d, i, r) => SPOT[i].k === 'h' && mates(i).every((j) => own(d, j) === r), bare = (d, i) => mates(i).every((j) => !floors(d, j)), loan = (i) => SPOT[i].price / 2, back = (i) => Math.ceil(SPOT[i].price * .55);
  const rent = (d, i) => { const r = own(d, i); if (!r || pawned(d, i)) return 0; if (SPOT[i].k === 'a') return 25 << (ports(d, r).length - 1); const f = floors(d, i); return f ? RENT[i][f] : RENT[i][0] * (full(d, i, r) ? 2 : 1); };
  const worth = (d, r) => { let v = d.c[r]; for (let i = 0; i < 32; i++) if (own(d, i) === r) v += pawned(d, i) ? loan(i) : SPOT[i].price + floors(d, i) * (FLOOR[SPOT[i].set] || 0); return v; };
  const canUp = (d, i, r) => full(d, i, r) && mates(i).every((j) => !pawned(d, j)) && floors(d, i) < TOP && floors(d, i) === Math.min(...mates(i).map((j) => floors(d, j))) && d.c[r] >= FLOOR[SPOT[i].set] && !(d.s === 'owe' && d.t === r);
  const canDown = (d, i, r) => own(d, i) === r && floors(d, i) > 0 && floors(d, i) === Math.max(...mates(i).map((j) => floors(d, j)));
  const canLoan = (d, i, r) => own(d, i) === r && sale(i) && !pawned(d, i) && bare(d, i), canLift = (d, i, r) => own(d, i) === r && pawned(d, i) && d.c[r] >= back(i) && !(d.s === 'owe' && d.t === r);
  const spare = (d, r) => { let v = 0; for (let i = 0; i < 32; i++) if (own(d, i) === r && !pawned(d, i)) v += loan(i) + floors(d, i) * ((FLOOR[SPOT[i].set] || 0) / 2); return v; }; // what selling and borrowing could still bring
  // An offer: who asks (b), what they give (g), what they want (t), and money on top (x: from the asker, below nothing: to them).
  const whole1 = (d, f) => { const o = other(f.b), okd = (l, r) => l.every((i) => own(d, i) === r && (SPOT[i].k === 'a' || bare(d, i))); return okd(f.g, f.b) && okd(f.t, o); };
  const canPay = (d, f) => (f.x >= 0 ? d.c[f.b] >= f.x : d.c[other(f.b)] >= -f.x);

  function act(d, o) {
    if (o.k === 'new') return (d ? d.id : '') === o.from ? { v: 1, id: o.id, a: o.first, g: o.first, t: o.first, w: '', n: 0, s: 'roll', len: whole(o.len, 0, 99) ? o.len : 20, rn: 1, p: { host: 0, guest: 0 }, c: { host: START, guest: START }, j: { host: 0, guest: 0 }, k: { host: 0, guest: 0 }, o: '.'.repeat(32), b: '0'.repeat(32), r: [], db: 0, q: null, of: null, u: 0, h: [], e: 0 } : null;
    if (!d || d.w || o.id !== d.id) return null; const r = o.by, z = other(r), x = { ...d, p: { ...d.p }, c: { ...d.c }, j: { ...d.j }, k: { ...d.k }, h: d.h.slice() };
    const ev = (...a) => { x.h.push(a); if (x.h.length > 36) x.h.shift(); x.e++; }, done = () => { if (x.of && !whole1(x, x.of)) x.of = null; return x; }, end = (w) => { x.w = w; x.s = 'roll'; x.q = null; x.of = null; return x; };
    const next = () => { x.db = 0; x.q = null; x.g = x.t = other(x.g); x.s = 'roll'; if (x.g === x.a) { if (x.len && x.rn >= x.len) { const a = worth(x, 'host'), b = worth(x, 'guest'); end(a > b ? 'host' : b > a ? 'guest' : 'draw'); } else x.rn++; } };
    const over = () => { x.q = null; if (x.db && !x.j[x.g]) { x.s = 'roll'; x.t = x.g; } else next(); }; // a landing is settled: a double rolls again
    const sleep = () => { ev('z', r); x.p[r] = BED; x.j[r] = 1; next(); };
    const bill = (to, m, ...e) => { if (!m) return over(); if (x.c[r] < m) { ev('w', r, m, x.p[r]); x.s = 'owe'; x.t = r; x.q = { to, m }; return; } x.c[r] -= m; if (to) x.c[to] += m; ev(...e); over(); };
    const walk = (to, on) => { const pay = on && (to < x.p[r] || to === 0) ? PAY : 0; x.p[r] = to; x.c[r] += pay; return pay; };
    const land = () => {
      const i = x.p[r], q = SPOT[i], w = own(x, i);
      if (sale(i) && !w) { x.s = 'buy'; x.t = r; return; } if (q.k === 'a' && w === r && ports(x, r).length > 1) { x.s = 'fly'; x.t = r; return; }
      if (w && w !== r) { const m = rent(x, i); return bill(w, m, 'x', r, i, m); } if (q.k === 't') return bill('', q.price, 't', r, i, q.price); if (q.k === 'r') return sleep();
      if (q.k !== 'p') return over();
      let left = CARDS.map((_, k) => k).filter((k) => !(x.u >> k & 1)); if (!left.length) { x.u = 0; left = CARDS.map((_, k) => k); } const k = left[o.z % left.length], c = CARDS[k][1]; x.u |= 1 << k; const from = x.p[r];
      if (c.m > 0) { x.c[r] += c.m; ev('c', r, k, c.m); return over(); } if (c.m) { ev('c', r, k, 0); return bill('', -c.m, 'y', r, -c.m, ''); }
      if (c.y) { const m = c.y > 0 ? Math.min(c.y, x.c[z]) : 0; x.c[r] += m; x.c[z] -= m; ev('c', r, k, m); return c.y > 0 ? over() : bill(z, -c.y, 'y', r, -c.y, ch(z)); }
      if (c.f) { let n = 0; for (let j = 0; j < 32; j++) if (own(x, j) === r) n += floors(x, j); ev('c', r, k, 0); return bill('', n * c.f, 'y', r, n * c.f, ''); }
      if (c.k) { x.k[r]++; ev('c', r, k, 0); return over(); } ev('c', r, k, 0); if (c.z) return sleep();
      const to = c.n ? (from + 32 - c.n) % 32 : c.a ? AIR.find((a) => a > from) || 14 : c.to, pay = walk(to, !c.n); ev('m', r, from, to, pay); land();
    };
    // ----- things the two can do at any time -----
    const i = o.i, mine = whole(i, 0, 31) && own(d, i) === r;
    if (o.k === 'quit') { ev('g', r); return end(z); }
    if (o.k === 'up') { if (!mine || o.f !== floors(d, i) || !canUp(d, i, r)) return null; x.c[r] -= FLOOR[SPOT[i].set]; x.b = put(x.b, i, String(o.f + 1)); ev('u', r, i, o.f + 1); return done(); }
    if (o.k === 'down') { if (!mine || o.f !== floors(d, i) || !canDown(d, i, r)) return null; x.c[r] += FLOOR[SPOT[i].set] / 2; x.b = put(x.b, i, String(o.f - 1)); ev('d', r, i, o.f - 1); return done(); }
    if (o.k === 'loan') { if (!mine || !canLoan(d, i, r)) return null; x.c[r] += loan(i); x.b = put(x.b, i, 'm'); ev('l', r, i, loan(i)); return done(); }
    if (o.k === 'lift') { if (!mine || !canLift(d, i, r)) return null; x.c[r] -= back(i); x.b = put(x.b, i, '0'); ev('k', r, i, back(i)); return done(); }
    if (o.k === 'offer') { const f = o.f; if (!f || typeof f.i !== 'string' || (d.of && d.of.i === f.i) || (o.on || '') !== (d.of ? d.of.i : '') || ![f.g, f.t].every((l) => Array.isArray(l) && l.length < 27 && l.every((j) => whole(j, 0, 31) && sale(j))) || !Number.isInteger(f.x)) return null; const v = { i: f.i, b: r, g: f.g, t: f.t, x: f.x }; if (!(v.g.length || v.x > 0) || !(v.t.length || v.x < 0) || !whole1(d, v) || !canPay(d, v)) return null; x.of = v; return x; }
    if (o.k === 'no') { if (!d.of || d.of.i !== o.i) return null; if (d.of.b !== r) ev('i', r); x.of = null; return x; }
    if (o.k === 'take') { const f = d.of; if (!f || f.i !== o.i || f.b === r || !whole1(d, f) || !canPay(d, f)) return null; for (const j of f.g) x.o = put(x.o, j, ch(r)); for (const j of f.t) x.o = put(x.o, j, ch(f.b)); x.c[f.b] -= f.x; x.c[r] += f.x; ev('s', f.b, f.g, f.t, f.x); x.of = null; return x; }
    // ----- the go itself -----
    if (o.n !== d.n || d.t !== r) return null; x.n++;
    if (o.k === 'roll') {
      const [a, b] = Array.isArray(o.r) ? o.r : []; if (d.s !== 'roll' || !whole(a, 1, 6) || !whole(b, 1, 6) || !whole(o.z, 0, 1e9)) return null; x.r = [a, b]; const two = a === b, from = d.p[r];
      if (d.j[r]) { if (!two && d.j[r] < 2) { ev('n', r, a, b); x.j[r]++; next(); return done(); } x.j[r] = 0; x.db = 0; } else { x.db = two ? d.db + 1 : 0; if (x.db === 3) { ev('3', r, a, b); sleep(); return done(); } }
      const to = (from + a + b) % 32, pay = walk(to, true); ev('r', r, a, b, from, to, pay); land(); return done();
    }
    if (o.k === 'coffee') { if (d.s !== 'roll' || !d.j[r]) return null; if (o.c) { if (!d.k[r]) return null; x.k[r]--; ev('q', r, 0); } else { if (d.c[r] < COFFEE) return null; x.c[r] -= COFFEE; ev('q', r, COFFEE); } x.j[r] = 0; return done(); }
    if (o.k === 'buy') { const j = d.p[r]; if (d.s !== 'buy' || d.c[r] < SPOT[j].price) return null; x.c[r] -= SPOT[j].price; x.o = put(x.o, j, ch(r)); ev('b', r, j, SPOT[j].price); over(); return done(); }
    const bids = (a, b, j) => { a = Math.min(a, x.c[x.g]); const g = x.g, w = !a && !b ? '' : a >= b ? g : other(g), m = Math.max(a, b); if (w) { x.c[w] -= m; x.o = put(x.o, j, ch(w)); } ev('a', w, j, a, b, g); x.t = g; over(); };
    if (o.k === 'pass') { if (d.s !== 'buy' || !whole(o.x, 0, d.c[r])) return null; if (d.c[z] < 1) bids(o.x, 0, d.p[r]); else { x.s = 'bid'; x.t = z; x.q = { x: o.x }; } return done(); }
    if (o.k === 'bid') { if (d.s !== 'bid' || !whole(o.x, 0, d.c[r])) return null; bids(d.q.x, o.x, d.p[d.g]); return done(); }
    if (o.k === 'fly') { if (d.s !== 'fly') return null; if (o.to !== -1) { if (!whole(o.to, 0, 31) || o.to === d.p[r] || !ports(d, r).includes(o.to)) return null; ev('f', r, d.p[r], o.to); x.p[r] = o.to; } over(); return done(); }
    if (d.s !== 'owe') return null; const settle = () => { x.c[r] -= d.q.m; if (d.q.to) x.c[d.q.to] += d.q.m; ev('y', r, d.q.m, d.q.to ? ch(d.q.to) : ''); over(); return done(); };
    if (o.k === 'pay') return d.c[r] >= d.q.m ? settle() : null;
    if (o.k === 'broke') { if (d.c[r] + spare(d, r) >= d.q.m) return null; ev('g', r); return end(z); }
    if (o.k === 'raise') { // sell and borrow just enough, the least missed first, then pay
      if (d.c[r] + spare(d, r) < d.q.m) return null;
      for (let g = 0; x.c[r] < d.q.m && g < 200; g++) {
        const all = [...Array(32).keys()].filter((j) => own(x, j) === r && !pawned(x, j)), lone = all.filter((j) => canLoan(x, j, r)).sort((a, b) => full(x, a, r) - full(x, b, r) || SPOT[a].price - SPOT[b].price)[0], fl = all.filter((j) => canDown(x, j, r)).sort((a, b) => SPOT[a].price - SPOT[b].price)[0];
        if (lone != null && (!full(x, lone, r) || fl == null)) { x.c[r] += loan(lone); x.b = put(x.b, lone, 'm'); ev('l', r, lone, loan(lone)); } else if (fl != null) { const f = floors(x, fl) - 1; x.c[r] += FLOOR[SPOT[fl].set] / 2; x.b = put(x.b, fl, String(f)); ev('d', r, fl, f); } else return null;
      } return settle();
    }
    return null;
  }
  // What one thing that happened did to the money of each.
  function money(e) {
    const m = { host: 0, guest: 0 }, r = e[1], z = other(r), add = (a, v) => { m[a] += v; };
    switch (e[0]) {
      case 'r': add(r, e[6]); break; case 'm': add(r, e[4]); break; case 'x': add(r, -e[3]); add(z, e[3]); break; case 't': case 'b': add(r, -e[3]); break; case 'c': add(r, e[3]); if (CARDS[e[2]][1].y > 0) add(z, -e[3]); break;
      case 'y': add(r, -e[2]); if (e[3]) add(z, e[2]); break; case 'q': add(r, -e[2]); break; case 'a': if (r) add(r, -Math.max(e[3], e[4])); break; case 'u': add(r, -FLOOR[SPOT[e[2]].set]); break; case 'd': add(r, FLOOR[SPOT[e[2]].set] / 2); break;
      case 'l': add(r, e[3]); break; case 'k': add(r, -e[3]); break; case 's': add(r, -e[4]); add(z, e[4]); break; default:
    } return m;
  }

  // ---------- how it looks ----------
  // Every set has a colour and a sign of its own, so no one needs the colour to tell them apart.
  const TINT = ['#8E72C4', '#3E8FD6', '#3B8F5F', '#2B4491', '#E8824A', '#DB5490', '#7A9A2B', '#13868C'], GREY = '#5E6B85', OWNER = { host: ['#D9A033', '#2A1B00'], guest: ['#C0392B', '#fff'] };
  const SYM = ['M12 5a7 7 0 1 0 0 14a7 7 0 0 0 0-14z', 'M6 6h12v12H6z', 'M12 4.500l8 14.500H4z', 'M12 3.500l7.500 8.500-7.500 8.500L4.500 12z', 'M12 3.500l2.500 5.600 6.100.6-4.600 4.100 1.300 6L12 16.700 6.700 19.800l1.300-6L3.400 9.700l6.100-.6z', 'M12 19.500S4 15 4 9.300A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.300C20 15 12 19.500 12 19.500z', 'M19.500 4.500C9 4.500 4.500 9 4.500 15.500c0 2 .8 4 .8 4S7 11.500 14 10c-5 3-6.500 7-6.500 7S19.500 19 19.500 4.500z', 'M3.500 15.500c2.800 0 2.800-3 5.700-3s2.800 3 5.600 3 2.900-3 5.700-3v6.500H3.500zM3.500 8.500c2.800 0 2.800-3 5.700-3s2.800 3 5.600 3 2.900-3 5.700-3v3.700c-2.800 0-2.800 3-5.700 3s-2.800-3-5.600-3-2.900 3-5.700 3z'];
  const PLANE = 'M21 12c0 .9-1.300 1.500-2.900 1.500h-4.300l-4.200 6.300H7.400l2-6.300H6l-1.700 2.200H2.700L3.700 12l-1-3.700h1.600L6 10.500h3.400l-2-6.300h2.200l4.200 6.300h4.300c1.600 0 2.900.6 2.900 1.500z';
  const paths = new Map(), P2 = (d) => { let p = paths.get(d); if (!p) paths.set(d, p = new Path2D(d)); return p; };
  const colour = (i) => (SPOT[i].k === 'h' ? TINT[SPOT[i].set] : GREY), sign = (i, s) => svgEl('<svg width="' + (s || 18) + '" height="' + (s || 18) + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="' + (SPOT[i].k === 'a' ? PLANE : SYM[SPOT[i].set]) + '"/></svg>');
  const cash = (v) => String(v).replace(/\B(?=(\d{3})+$)/g, ','), shift = (c, k) => { const n = parseInt(c.slice(1), 16), f = (v) => clamp(Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k), 0, 255); return 'rgb(' + f(n >> 16) + ',' + f(n >> 8 & 255) + ',' + f(n & 255) + ')'; };

  // The little pictures, each in a box of 64 by 44 with the ground at 40: [colour, path] or [colour, path, line width].
  const hill = (c) => [c, 'M0 44V33C14 24 26 22 38 26S56 30 64 27V44z'], flat = (c) => [c, 'M0 38h64v6H0z'], sea = ['#6DB6DA', 'M0 33c5-3 8-3 12 0s8 3 12 0 8-3 12 0 8 3 12 0 8-3 16 0v11H0z'];
  const palm = (x, y) => [['#8A6142', `M${x} ${y}c2-9 2-15 0-22l2.500-.5c3 7 3 14 2 22.500z`], ['#3B8F5F', `M${x + 1} ${y - 22}c-6-6-12-4-14 1 5-2 9-1 14 0zM${x + 1} ${y - 22}c5-6 12-5 14 0-5-1-9 0-14 0zM${x + 1} ${y - 22}c-5-1-10 3-10 8 4-4 7-5 10-7zM${x + 1} ${y - 22}c6 0 10 4 10 8-4-4-7-5-10-7zM${x + 1} ${y - 22}c-3-6 0-10 4-11-1 4-1 7-3 11z`]];
  const tree = (x, y, c) => [['#7A5B40', `M${x - 1} ${y}v-9h2.500v9z`], [c || '#3B8F5F', `M${x} ${y - 25}a8.500 8.500 0 0 1 7 13.500 7.500 7.500 0 0 1-14 0 8.500 8.500 0 0 1 7-13.500z`]];
  const PIC = {
    0: [['#B97F16', 'M12 34a10 4 0 0 0 20 0v-6H12z'], ['#F0B93A', 'M12 28a10 4 0 0 0 20 0 10 4 0 0 0-20 0z'], ['#B97F16', 'M12 26a10 4 0 0 0 20 0v-6H12z'], ['#F0B93A', 'M12 20a10 4 0 0 0 20 0 10 4 0 0 0-20 0z'], ['#B97F16', 'M44 10a13 13 0 1 0 .1 0z'], ['#F0B93A', 'M42 9a13 13 0 1 0 .1 0z'], ['#FFF3CE', 'M42 13a9 9 0 1 0 .1 0z', 1.6], ['#B97F16', 'M42 16.500v11M39 19h6M39 25h6', 2]],
    1: [flat('#C9B79B'), ['#A9472F', 'M12 10h40v29H12z'], ['#C96A4F', 'M14 13h7M24 13h7M34 13h7M44 13h6M14 33h5M45 33h6M14 23h3M47 23h4', 1.4], ['#33415F', 'M18 17h7v8h-7zM39 17h7v8h-7z'], ['#FFD98A', 'M28.500 17h7v8h-7z'], ['#2F6B55', 'M27 28h10v11H27z'], ['#F3E3C2', 'M16 28h9v11h-9zM39 28h9v11h-9z'], ['#E0A53A', 'M14 27h13l-2 4H16zM37 27h13l-2 4H39z']],
    3: [flat('#C9B79B'), ['#B0603F', 'M21 27h22l-3 13H24z'], ['#8D4A2F', 'M19 25h26v4H19z'], ['#3B8F5F', 'M32 26V12M24 26c0-6-2-9-5-11M40 26c0-6 2-9 5-11', 2.200], ['#DB5490', 'M32 3a6 6 0 1 0 .1 0z'], ['#F0B93A', 'M32 7a2.300 2.300 0 1 0 .1 0zM18 9a5 5 0 1 0 .1 0z'], ['#E8824A', 'M46 9a5 5 0 1 0 .1 0z'], ['#fff', 'M18 12.500a1.800 1.800 0 1 0 .1 0zM46 12.500a1.800 1.800 0 1 0 .1 0z']],
    4: [['#7B5236', 'M6 14h5v26H6zM53 22h5v18h-5z'], ['#F6EFE3', 'M11 24h42v9H11z'], ['#5877B8', 'M25 21h28v13H25z'], ['#7D99D4', 'M25 21h28v4H25z'], ['#fff', 'M12.500 18h11a2 2 0 0 1 2 2v4h-13z'], ['#8E72C4', 'M36 9h6l-6 6.500h6M46 3h5l-5 5.500h5', 2]],
    5: [hill('#7FB77E'), ['#8A5A3C', 'M20 20h24v14H20z'], ['#F3E3C2', 'M23 23h4v7h-4zM30 23h4v7h-4zM37 23h4v7h-4z'], ['#6D8CA8', 'M22 20a10 10 0 0 1 20 0z'], ['#46607A', 'M32 10V20', 1.500], ['#46607A', 'M32 2v9', 1.500], ['#D0402F', 'M32 2.500a3 3 0 1 0 .1 0z']],
    6: [['#27324A', 'M21 3h22a4 4 0 0 1 4 4v32a4 4 0 0 1-4 4H21a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4z'], ['#EAF1FA', 'M20 8h24v28H20z'], ['#C9473A', 'M24 13h16v5H24z'], ['#8FA0B8', 'M24 22h16M24 26h12M24 30h14', 1.800], ['#fff', 'M32 38a1.500 1.500 0 1 0 .1 0z']],
    7: [sea, ['#8FA0B8', 'M31 20L22 38M33 20l9 18', 2.400], ['#5E7BA8', 'M32 3a17 17 0 1 0 .1 0z', 2.200], ['#9DB2D2', 'M32 3v34M15 20h34M20 8l24 24M44 8L20 32', 1], ['#D0402F', 'M32 1.500a2.400 2.400 0 1 0 .1 0zM49 17.600a2.400 2.400 0 1 0 .1 0zM15 17.600a2.400 2.400 0 1 0 .1 0zM44 5.500a2.400 2.400 0 1 0 .1 0zM20 5.500a2.400 2.400 0 1 0 .1 0zM44 29.600a2.400 2.400 0 1 0 .1 0zM20 29.600a2.400 2.400 0 1 0 .1 0z']],
    8: [flat('#A9CF9C'), ...tree(8, 39), ...tree(56, 39), ['#E8824A', 'M10 21c8 14 36 14 44 0-6 16-38 16-44 0z'], ['#F6C96A', 'M14 25c10 10 26 10 36 0', 1.600], ['#F0B93A', 'M32 3a5 5 0 1 0 .1 0z']],
    9: [hill('#7FB77E'), ...tree(15, 33), ...tree(25, 30, '#5CA46C'), ['#D0402F', 'M46 4l7 7-7 9-7-9z'], ['#F0B93A', 'M46 4v16M39 11h14', 1.200], ['#8A94A8', 'M46 20c4 4-3 6 1 9', 1.200]],
    11: [['#F6C96A', 'M46 6a7 7 0 1 0 .1 0z'], ['#8CC57F', 'M0 44V32C12 16 34 10 46 24c6 6 12 8 18 8v12z'], ['#8A5A3C', 'M23 21h14v2H23zM23 25h14v2H23zM24.500 21h2v9h-2zM33.500 21h2v9h-2z'], ['#FFE27A', 'M10 34a2 2 0 1 0 .1 0zM18 38a2 2 0 1 0 .1 0zM42 34a2 2 0 1 0 .1 0zM52 38a2 2 0 1 0 .1 0zM30 36a2 2 0 1 0 .1 0z']],
    12: [flat('#C9B79B'), ['#3F6A63', 'M8 20a24 17 0 0 1 48 0z'], ['#BFE1DC', 'M12 20a20 13 0 0 1 40 0z'], ['#3F6A63', 'M32 6v14M22 9v11M42 9v11M14 14h36', 1.300], ['#F3E3C2', 'M8 20h48v4H8zM10 24h4v15h-4zM21 24h4v15h-4zM39 24h4v15h-4zM50 24h4v15h-4z'], ['#8A5A3C', 'M26 30h12v9H26z'], ['#D0402F', 'M29 27.500a2.500 2.500 0 1 0 .1 0z'], ['#F0B93A', 'M34.500 27.500a2.500 2.500 0 1 0 .1 0z']],
    13: [flat('#C9B79B'), ['#F2B6C1', 'M7 13h16v26H7z'], ['#A8D3E8', 'M24 9h16v30H24z'], ['#F8DE93', 'M41 13h16v26H41z'], ['#fff', 'M6 11h18v3H6zM23 7h18v3H23zM40 11h18v3H40zM10 17h4v6h-4zM17 17h4v6h-4zM27 13h4v6h-4zM34 13h4v6h-4zM44 17h4v6h-4zM51 17h4v6h-4zM27 22h4v6h-4zM34 22h4v6h-4z'], ['#2B4491', 'M10 28h6v11h-6z'], ['#D0402F', 'M29 31h6v8h-6z'], ['#2F6B55', 'M48 28h6v11h-6z']],
    16: [['#F6C96A', 'M50 5a6.500 6.500 0 1 0 .1 0z'], ['#F0DDB4', 'M0 34h64v10H0z'], ...palm(16, 38), ...palm(30, 40), ['#D0402F', 'M42 34c5 2 11 2 16 0l1 1.500c-6 3-12 3-18 0z'], ['#33415F', 'M45.500 37.500a1.800 1.800 0 1 0 .1 0zM55 37.500a1.800 1.800 0 1 0 .1 0z']],
    18: [sea, ['#F0DDB4', 'M0 38C16 32 44 32 64 39v5H0z'], ['#8A94A8', 'M32 12v26', 2], ['#D0402F', 'M12 20a20 15 0 0 1 40 0z'], ['#fff', 'M22 20c0-7 3-13 10-15 7 2 10 8 10 15h-6c0-6-1-11-4-15-3 4-4 9-4 15z'], ['#13868C', 'M40 36h16v3H40z']],
    19: [sea, ['#fff', 'M16 31c2 7 28 8 34-4-7 3-9-2-15-2-7 0-9 6-13 3-3-2 4-9 1-15-2-5-9-4-10 1l4-1c1 6-3 11-1 18z'], ['#E8824A', 'M13.500 13.500l-5 2 5 1.500z'], ['#33415F', 'M17 12.500a1 1 0 1 0 .1 0z'], ['#3B8F5F', 'M55 33c0-6 1-10 4-13M58 33c0-4 1-7 4-9', 1.800]],
    20: [['#A9BE8A', 'M0 44V24c10-10 20-10 28-3s22 5 36-7v30z'], ['#6DB6DA', 'M8 34a24 6.500 0 0 1 48 0 24 6.500 0 0 1-48 0z'], ['#D9EFF8', 'M18 33h14M34 36h12', 1.500], ['#F6EFE3', 'M9 14h9v7H9zM46 11h10v7H46z'], ['#D0402F', 'M7 14l6.500-5 6.500 5zM44 11l7-5 7 5z'], ['#F6C96A', 'M32 3a4 4 0 1 0 .1 0z']],
    21: [['#26335F', 'M4 2h56a4 4 0 0 1 4 4v32a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z'], ['#FCEFC7', 'M50 7a8 8 0 1 0 5 13 9 9 0 0 1-5-13z'], ['#fff', 'M10 10h1.500v1.500H10zM30 7h1.500v1.500H30zM20 32h1.500v1.500H20zM40 34h1.500v1.500H40zM56 30h1.500v1.500H56z'], ['#fff', 'M45 21c0 1.400-2 2.300-4.500 2.300h-7L27 33h-3.500l3.200-9.700H21l-2.600 3.400h-2.600L17.400 21l-1.600-5.700h2.600l2.600 3.400h5.700L23.500 9H27l6.500 9.700h7c2.500 0 4.500.9 4.500 2.300z']],
    22: [flat('#C9B79B'), ['#C0392B', 'M12 22h40a20 15 0 0 1-12 15H24a20 15 0 0 1-12-15z'], ['#8E2A1E', 'M24 37h16v3H24z'], ['#F8E2C0', 'M14 22a18 7 0 0 1 36 0z'], ['#3B8F5F', 'M24 17a2.500 2.500 0 1 0 .1 0z'], ['#E8824A', 'M33 15.500a2.500 2.500 0 1 0 .1 0z'], ['#8A5A3C', 'M36 18L54 4M39 20L58 8', 1.800], ['#A9B4C8', 'M20 11c-3-3 2-5 0-8M28 9c-3-3 2-4 0-7', 1.500]],
    23: [['#8A5A3C', 'M10 5h44v3H10zM31 8h2v5h-2z'], ['#D0402F', 'M20 15h24a16 12 0 0 1 0 20H20a16 12 0 0 1 0-20z'], ['#F6775F', 'M27 15c-6 6-6 14 0 20M37 15c6 6 6 14 0 20', 1.500], ['#33241C', 'M23 12h18v3.500H23zM23 34.500h18V38H23z'], ['#FFE6A8', 'M29 21h6v8h-6z']],
    24: [flat('#8E97A8'), ['#3E8FD6', 'M8 27l5-9a4 4 0 0 1 3.500-2h17a5 5 0 0 1 4 2l6 9 8 2a4 4 0 0 1 3 4v5H6v-7a4 4 0 0 1 2-4z'], ['#D9EFF8', 'M14 26l3.500-7H25v7zM28 19h6l5 7H28z'], ['#27324A', 'M17 32.500a5 5 0 1 0 .1 0zM45 32.500a5 5 0 1 0 .1 0z'], ['#F0B93A', 'M42 5h14v12H42z'], ['#8A5A12', 'M45 9h8M45 13h5', 1.700]],
    25: [flat('#C9B79B'), ['#8A5A3C', 'M10 18h3v21h-3zM51 18h3v21h-3z'], ['#C9905A', 'M10 28h44v11H10z'], ['#D0402F', 'M7 8h50l3 10H4z'], ['#fff', 'M15 8h7l-1 10h-9zM29 8h7l1 10h-9zM43 8h7l3 10h-9z'], ['#E8824A', 'M18 23a3.500 3.500 0 1 0 .1 0zM25 23a3.500 3.500 0 1 0 .1 0z'], ['#7A9A2B', 'M34 23a3.500 3.500 0 1 0 .1 0zM41 23a3.500 3.500 0 1 0 .1 0z'], ['#F0B93A', 'M47 23a3.500 3.500 0 1 0 .1 0z']],
    27: [['#A9BE8A', 'M0 44V34C16 22 48 22 64 34v10z'], ['#F6EFE3', 'M10 22h44v10H10z'], ['#D9C9AC', 'M10 30h44v2H10zM15 25h3v5h-3zM46 25h3v5h-3z'], ['#4F7F77', 'M23 22a9 9 0 0 1 18 0zM9 22a5 5 0 0 1 10 0zM45 22a5 5 0 0 1 10 0z'], ['#8A5A3C', 'M29.500 25h5v7h-5z'], ['#4F7F77', 'M32 9v5', 1.600]],
    28: [['#C7B583', 'M0 44V20c12-12 22-10 30-4s22 4 34-8v36z'], ['#A9BE8A', 'M0 44V32c14-8 26-4 36-2s20 0 28-6v20z'], ['#5A6478', 'M26 44c-2-8 20-8 14-14S22 26 34 17', 6], ['#FFE27A', 'M26 44c-2-8 20-8 14-14S22 26 34 17', 1], ['#D0402F', 'M36 26.500h7v3.500h-7z']],
    29: [['#F6C96A', 'M12 5a6 6 0 1 0 .1 0z'], ['#3E8FD6', 'M0 44V30c8 0 12-6 20-14 8-7 22-8 30 1 5 6 2 13-4 12-4-1-4-6 0-7-6-4-14 0-14 7 0 6 6 9 14 9h18v6z'], ['#fff', 'M20 16C28 9 42 8 50 17c5 6 2 13-4 12', 2.200], ['#F0B93A', 'M55 6c4 6 4 14 0 22-4-8-4-16 0-22z'], ['#D0402F', 'M55 6v22', 1]],
  };
  const mail = [['#B9CBD6', 'M7 6h52a3 3 0 0 1 3 3v29a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z'], ['#fff', 'M6 5h52a3 3 0 0 1 3 3v28a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z'], ['#D8CDB8', 'M33 9v26M37 24h20M37 29h20M37 34h13', 1.300], ['#6DB6DA', 'M7 9h22v26H7z'], ['#F6C96A', 'M22 12a3.500 3.500 0 1 0 .1 0z'], ['#3B8F5F', 'M7 35V27c7-6 15-5 22 0v8z'], ['#D0402F', 'M47 9h10v11H47z'], ['#fff', 'M50 12h4v5h-4z']], port = [['#8E97A8', 'M0 37h64v7H0z'], ['#fff', 'M4 40h8M20 40h8M36 40h8M52 40h8', 1.500], ['#C9D5E4', 'M8 18h6v19H8z'], ['#33415F', 'M5 11h12l-2 8H7z'], ['#4C7DC0', 'M58 22c0 2-3 3.200-6.500 3.200H42L33 36h-5l4.500-10.800h-8L21 29.500h-3.500l2-7.500-2-7.500H21l3.500 4.300h8L28 8h5l9 10.800h9.500C55 18.800 58 20 58 22z'], ['#DCE8F8', 'M25 20.500h26M55 22h0', 1.4], ['#D0402F', 'M55 20.300a4 2.500 0 0 1 3 1.700h-4zM17.500 14.500H21l2.500 3-4.500 1z']];
  for (const i of [2, 10, 17, 26]) PIC[i] = mail; for (const i of AIR) PIC[i] = port;
  function picture(g, i) { for (const [c, d, w] of PIC[i]) { if (w) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.stroke(P2(d)); } else { g.fillStyle = c; g.fill(P2(d)); } } }
  function pic(i, w) { const c = h('canvas', { class: 'gt-pic', 'aria-hidden': 'true' }), k = Math.min(3, devicePixelRatio || 1); c.width = w * k; c.height = w * 44 / 64 * k; c.style.width = w + 'px'; c.style.height = w * 44 / 64 + 'px'; const g = c.getContext('2d'); if (g) { g.scale(w * k / 64, w * k / 64); picture(g, i); } return c; }

  // ---------- the two cities in the middle of their rings: 312 by 312, by the light it is there now ----------
  const hourIn = (zone) => { try { return +new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: zone }).format(new Date()); } catch (e) { return 12; } }, lightAt = (n) => { const t = hourIn(n ? 'America/Los_Angeles' : 'Europe/London'); return t >= 8 && t < 17 ? 0 : (t >= 6 && t < 8) || (t >= 17 && t < 20) ? 1 : 2; };
  const lit = (g, list) => { for (const [c, d, w] of list) { if (w) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.stroke(P2(d)); } else { g.fillStyle = c; g.fill(P2(d)); } } };
  const grad = (g, y0, y1, ...c) => { const q = g.createLinearGradient(0, y0, 0, y1); c.forEach((v, i) => q.addColorStop(i / (c.length - 1), v)); return q; }, dots = (g, c, r, ...at) => { g.fillStyle = c; for (let i = 0; i < at.length; i += 2) { g.beginPath(); g.arc(at[i], at[i + 1], r, 0, 7); g.fill(); } }, bars = (g, c, ...b) => { g.fillStyle = c; for (let i = 0; i < b.length; i += 4) g.fillRect(b[i], b[i + 1], b[i + 2], b[i + 3]); };
  const windows = (g, c, x, y, cols, rows, dx, dy, w, hh, skip) => { g.fillStyle = c; for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) if ((r * 7 + k * 5) % (skip || 99) !== 1) g.fillRect(x + k * dx, y + r * dy, w, hh); };
  const cloud = (g, x, y, s, c) => { g.fillStyle = c; g.beginPath(); for (const [a, b, r] of [[0, 0, 11], [13, -6, 13], [28, -1, 11], [40, 3, 7], [-10, 3, 7]]) { g.moveTo(x + (a + r) * s, y + b * s); g.arc(x + a * s, y + b * s, r * s, 0, 7); } g.rect(x - 10 * s, y + 2 * s, 50 * s, 8 * s); g.fill(); };
  const palmAt = (g, x, y, hgt, lean, c, t) => { const X = x + lean, Y = y - hgt; g.strokeStyle = t; g.lineWidth = 4.5; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + lean * .2, y - hgt * .6, X, Y); g.stroke(); g.fillStyle = c; for (const [a, b, l] of [[-1, -.55, 25], [1, -.55, 25], [-1, .05, 27], [1, .05, 27], [-.55, .6, 20], [.6, .6, 20], [.1, -1, 18]]) { const ex = X + a * l, ey = Y + b * l * .6 + 7, nx = -b * 5, ny = a * 5; g.beginPath(); g.moveTo(X, Y); g.quadraticCurveTo(X + a * l * .5 + nx * .4, Y + b * l * .4 - 9, ex, ey); g.quadraticCurveTo(X + a * l * .45, Y + b * l * .4 + Math.abs(ny) * .4, X, Y); g.fill(); } };
  function london(g, t) {
    const N = t === 2, wall = ['#E8CF9E', '#D9A877', '#5F5A86'][t], shade = ['#CBAF7C', '#B98A63', '#48446E'][t], far = ['#B4CDDD', '#C08EA0', '#2C376B'][t], near = ['#8FB1C6', '#94708F', '#25305F'][t], glow = N ? '#FFD98A' : t ? '#FFE9B8' : '#6C86A0';
    g.fillStyle = grad(g, 0, 200, ...[['#8EC4E8', '#CFE7F1', '#F3F1E2'], ['#5566A8', '#C58AA6', '#FBC79A'], ['#111A44', '#27346E', '#4A568F']][t]); g.fillRect(0, 0, 312, 312);
    if (N) { dots(g, '#FDF3CF', 14, 58, 46); dots(g, '#1A2452', 12, 65, 41); dots(g, 'rgba(255,255,255,.8)', 1.1, 20, 30, 110, 22, 150, 50, 196, 18, 286, 30, 262, 62, 98, 70, 24, 86, 178, 78, 300, 92); } else dots(g, t ? '#FFE3B0' : '#FFF6D8', 15, 58, t ? 108 : 46);
    const cl = ['rgba(255,255,255,.9)', 'rgba(255,226,214,.6)', 'rgba(120,135,190,.28)'][t]; cloud(g, 120, 44, 1, cl); cloud(g, 226, 74, .8, cl); cloud(g, 24, 92, .7, cl);
    bars(g, shade, 0, 200, 312, 7); lit(g, [[far, 'M0 206V160h18v-10h14v14h16v-22h12v18h20v-8h16v14h22v-26h12v20h18v-10h20v16h14v-30h10v24h22v-12h18v14h20v-20h14v16h22v-8h24v50z']]);
    lit(g, [[near, 'M150 206L163 78l3-8 3 8 13 128z'], [N ? '#3B4A86' : 'rgba(255,255,255,.35)', 'M158 206l7-120 1 120z'], [near, 'M118 206c-3-24-2-52 10-68 12 16 13 44 10 68z']]); g.strokeStyle = N ? '#4C5B98' : 'rgba(255,255,255,.4)'; g.lineWidth = 1.2; g.beginPath(); for (const y of [158, 172, 186]) { g.moveTo(117, y + 8); g.lineTo(139, y - 6); g.moveTo(117, y - 6); g.lineTo(139, y + 8); } g.stroke();
    // the dome
    lit(g, [[wall, 'M186 206v-26h44v26z'], [shade, 'M190 180a18 20 0 0 1 36 0z'], [wall, 'M202 162h12v6h-12zM205 154h6v10h-6z'], [wall, 'M208 144v12', 2], [shade, 'M184 178h48v4h-48z']]); bars(g, shade, 191, 186, 3, 18, 199, 186, 3, 18, 207, 186, 3, 18, 215, 186, 3, 18, 223, 186, 3, 18);
    // the big wheel
    const W = N ? '#C9D6FF' : t ? '#FFF1E4' : '#F7FBFF'; g.strokeStyle = W; g.lineWidth = 1; g.beginPath(); for (let a = 0; a < 12; a++) { g.moveTo(262, 146); g.lineTo(262 + 42 * Math.cos(a * Math.PI / 6), 146 + 42 * Math.sin(a * Math.PI / 6)); } g.stroke(); g.lineWidth = 3; g.beginPath(); g.arc(262, 146, 42, 0, 7); g.stroke(); lit(g, [[W, 'M261 146l-17 60M263 146l17 60', 4]]); for (let a = 0; a < 12; a++) dots(g, a % 3 ? (N ? '#9CB2FF' : '#7FA6C9') : '#E5574A', 3.6, 262 + 45 * Math.cos(a * Math.PI / 6 + .26), 146 + 45 * Math.sin(a * Math.PI / 6 + .26));
    // the clock tower and its long house
    lit(g, [[wall, 'M58 206v-34h62v34z'], [shade, 'M58 172h62v4H58zM64 172v-8l3-6 3 6v8zM80 172v-8l3-6 3 6v8zM96 172v-8l3-6 3 6v8zM111 172v-8l3-6 3 6v8z']]); windows(g, glow, 63, 181, 9, 2, 6.3, 12, 3, 8, N ? 5 : 99);
    lit(g, [[wall, 'M30 206V108h28v98z'], [shade, 'M50 206V108h8v98zM27 104h34v6H27z'], [wall, 'M29 74h30v30H29z'], [shade, 'M27 70h34v5H27z'], ['#6E7F74', 'M30 70l5-16h18l5 16z'], [wall, 'M36 47h16v8H36z'], ['#6E7F74', 'M36 47l8-22 8 22z'], ['#E7C25A', 'M44 25v-8', 2]]); dots(g, N ? '#FFF0C0' : '#FFFDF4', 11.5, 44, 89); lit(g, [['#C79A3B', 'M44 77.5a11.500 11.500 0 1 0 .1 0z', 1.6], ['#2B3047', 'M44 89v-8M44 89l5 4', 1.8]]); windows(g, glow, 35, 118, 3, 7, 6, 12, 2.4, 8);
    // the river, and the bridge with two towers
    g.fillStyle = grad(g, 206, 270, ...[['#7FB9D6', '#4F97BD'], ['#C98DA0', '#6F74A8'], ['#2A3B78', '#1B2856']][t]); g.fillRect(0, 206, 312, 76); g.strokeStyle = N ? 'rgba(255,217,138,.5)' : 'rgba(255,255,255,.5)'; g.lineWidth = 1.6; g.beginPath(); for (const [x, y, w] of [[8, 216, 20], [40, 226, 14], [66, 252, 24], [150, 218, 16], [146, 256, 26], [222, 216, 18], [250, 256, 22], [286, 244, 18], [14, 260, 18], [198, 262, 14]]) { g.moveTo(x, y); g.lineTo(x + w, y); } g.stroke();
    lit(g, [['#79AFD4', 'M0 236C40 234 78 214 98 186M214 186c20 28 58 48 98 50', 3.4]]); g.strokeStyle = '#79AFD4'; g.lineWidth = 1.3; g.beginPath(); for (const x of [18, 34, 50, 64, 78]) { const y = 236 - (x / 98) ** 2 * 50; g.moveTo(x, y); g.lineTo(x, 240); g.moveTo(312 - x, y); g.lineTo(312 - x, 240); } g.stroke();
    lit(g, [['#E9EFF4', 'M108 182h96v5h-96zM108 192h96v4h-96z']]); for (const x of [98, 188]) { lit(g, [[wall, `M${x} 262V164h26v98z`], [shade, `M${x + 18} 262V164h8v98zM${x - 4} 252h34v14h-34z`], ['#5B7488', `M${x - 1} 164l4-10h20l4 10zM${x + 5} 154l8-24 8 24z`], [wall, `M${x - 1} 166v-16l3-8 3 8v16zM${x + 21} 166v-16l3-8 3 8v16z`], ['#E7C25A', `M${x + 13} 130v-7`, 1.6]]); windows(g, glow, x + 5, 172, 2, 4, 9, 13, 5, 8); }
    lit(g, [['#54728C', 'M0 238h312v7H0z'], ['#EAF1F6', 'M0 238h312', 1.6]]); lit(g, [['#D5392E', 'M138 214h40a3 3 0 0 1 3 3v18h-46v-18a3 3 0 0 1 3-3z'], ['#A9261E', 'M135 224h46v2h-46z'], [N ? '#FFE39A' : '#E6F3FA', 'M138 217h7v5h-7zM147 217h7v5h-7zM156 217h7v5h-7zM165 217h7v5h-7zM138 227h7v5h-7zM147 227h7v5h-7zM156 227h7v5h-7z'], ['#fff', 'M166 227h6v8h-6z']]); dots(g, '#20222E', 3.6, 145, 236, 171, 236);
    // the park
    g.fillStyle = grad(g, 262, 312, ...[['#8CC07A', '#5E9C63'], ['#8F9A6B', '#5C7A5C'], ['#2F5A56', '#22443F']][t]); g.beginPath(); g.moveTo(0, 274); g.bezierCurveTo(80, 262, 220, 264, 312, 272); g.lineTo(312, 312); g.lineTo(0, 312); g.fill();
    const leaf = ['#4E9760', '#6B7F54', '#24504A'][t], leaf2 = ['#6BB071', '#8B9560', '#2F645B'][t]; for (const [x, y, r] of [[16, 270, 15], [290, 268, 17], [262, 276, 12], [44, 278, 11]]) { bars(g, '#6D4E38', x - 1.5, y + r * .6, 3, r * .9); dots(g, leaf, r, x, y); dots(g, leaf2, r * .55, x - r * .25, y - r * .25); }
    for (const x of [92, 224]) { bars(g, '#2B3047', x - 1, 268, 2.400, 28); dots(g, N ? '#FFE9A8' : '#FFF6DA', 4, x, 267); if (N) dots(g, 'rgba(255,225,140,.22)', 13, x, 267); }
  }
  function angels(g, t) {
    const N = t === 2;
    g.fillStyle = grad(g, 0, 210, ...[['#69BEEA', '#BCE3EE', '#FDEFC9'], ['#6B4FA3', '#F0819A', '#FFC98A'], ['#161B4C', '#33306F', '#74508E']][t]); g.fillRect(0, 0, 312, 312);
    if (N) { dots(g, '#FDF3CF', 14, 232, 44); dots(g, '#1E2255', 12, 239, 39); dots(g, 'rgba(255,255,255,.8)', 1.1, 18, 22, 60, 40, 104, 20, 146, 48, 184, 24, 276, 20, 294, 60, 30, 70, 206, 82, 120, 74); } else { dots(g, t ? 'rgba(255,226,170,.4)' : 'rgba(255,250,220,.5)', 44, 168, t ? 128 : 60); dots(g, t ? '#FFE2A6' : '#FFF4C4', 28, 168, t ? 128 : 60); }
    if (!N) { cloud(g, 40, 44, .8, ['rgba(255,255,255,.85)', 'rgba(255,190,190,.5)'][t]); cloud(g, 236, 62, .7, ['rgba(255,255,255,.85)', 'rgba(255,190,190,.5)'][t]); }
    lit(g, [[['#9DB9CC', '#B4739B', '#3A3372'][t], 'M0 190v-38l26-18 22 12 34-30 30 24 26-16 34 26 30-20 34 22 28-24 48 30v44z']]);
    // downtown
    const tw = ['#7C95B4', '#83568F', '#2B2A63'][t], tw2 = ['#97AFC9', '#9A6A9E', '#363474'][t], glow = N ? '#FFD98A' : t ? '#FFE0A8' : 'rgba(255,255,255,.55)'; lit(g, [[tw, 'M200 210v-78h18v78zM240 210V104h6l4-8 4 8h8v106zM286 210v-66h16v66z'], [tw2, 'M216 210v-60h20v60zM258 210v-90a11 8 0 0 1 22 0v90z'], [tw2, 'M250 96v-10', 1.6]]); windows(g, glow, 203, 138, 3, 9, 5, 7, 2.6, 3.6, N ? 4 : 5); windows(g, glow, 243, 110, 3, 13, 6, 7, 3, 3.6, N ? 3 : 5); windows(g, glow, 220, 156, 3, 7, 5, 7, 2.6, 3.6, 4); windows(g, glow, 262, 124, 3, 11, 5.500, 7, 2.6, 3.6, N ? 3 : 4); windows(g, glow, 289, 150, 2, 7, 6, 7, 3, 3.6, 4);
    // the hill with its domes, and the road down
    const hillA = ['#8DAE6B', '#8A6A7A', '#2C3A63'][t], hillB = ['#6F9A5B', '#6E5270', '#243056'][t], wall = ['#FBF5E8', '#FFE4CF', '#8C86B8'][t], dome = ['#4F8F86', '#5E6C8E', '#3C5C86'][t];
    lit(g, [[hillA, 'M0 224V136c26-20 74-30 108-10 30 16 48 48 96 60 40 8 72 6 108 2v36z'], [hillB, 'M0 224v-42c40-8 70 2 104 14 60 20 140 14 208 6v22z']]);
    lit(g, [[wall, 'M36 124h72v-14H36z'], [['#DDD2BB', '#E6BFA9', '#6C6798'][t], 'M34 122h76v5H34z'], [wall, 'M60 110V96h24v14z'], [dome, 'M57 97a15 16 0 0 1 30 0zM36 110a8 9 0 0 1 16 0zM92 110a8 9 0 0 1 16 0z'], [dome, 'M72 81v-7', 2]]); windows(g, N ? '#FFD98A' : '#A99C84', 41, 113, 3, 1, 6, 1, 3, 7); windows(g, N ? '#FFD98A' : '#A99C84', 88, 113, 3, 1, 6, 1, 3, 7); bars(g, '#7A5B40', 69, 100, 6, 10);
    lit(g, [['#5C6478', 'M78 128c30 8-26 18-4 28s60 2 40 18-60 12-46 30', 6.5], ['#FFE7A0', 'M78 128c30 8-26 18-4 28s60 2 40 18-60 12-46 30', 1]]); lit(g, [['#D5392E', 'M99 160h11l3 4v4H96v-5z']]);
    for (const [x, y, c] of [[136, 178, '#F6D9B8'], [156, 190, '#F2B8A4'], [20, 160, '#F6E3B8'], [178, 194, '#CFE3DD']]) { bars(g, N ? shift(c, -.45) : c, x, y, 17, 10); lit(g, [[N ? '#6C4A5E' : '#C0694F', `M${x - 2} ${y}l10-7 11 7z`]]); bars(g, N ? '#FFD98A' : '#6C86A0', x + 3, y + 3, 4, 4, x + 10, y + 3, 4, 4); }
    // sea, pier and beach
    g.fillStyle = grad(g, 212, 262, ...[['#3FA3C6', '#8AD3DC'], ['#8C5C9C', '#F2A08E'], ['#202A66', '#3B4C8C']][t]); g.fillRect(0, 214, 312, 60); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.700; g.beginPath(); for (const [x, y, w] of [[10, 222, 18], [60, 230, 26], [118, 222, 18], [30, 240, 16], [96, 242, 24], [150, 234, 16], [216, 248, 20], [270, 252, 26]]) { g.moveTo(x, y); g.lineTo(x + w, y); } g.stroke();
    lit(g, [['#6B4A35', 'M196 224v26M214 224v28M232 224v30M250 224v32M268 224v34M286 224v36M304 224v38', 3], ['#A9774F', 'M186 219h126v7H186z']]); g.strokeStyle = N ? '#FFD98A' : '#fff'; g.lineWidth = 1; g.beginPath(); for (let a = 0; a < 8; a++) { g.moveTo(248, 194); g.lineTo(248 + 20 * Math.cos(a * Math.PI / 4), 194 + 20 * Math.sin(a * Math.PI / 4)); } g.stroke(); g.lineWidth = 2.400; g.beginPath(); g.arc(248, 194, 20, 0, 7); g.stroke(); for (let a = 0; a < 8; a++) dots(g, ['#E5574A', '#F0B93A', '#4FB39A', '#8E72C4'][a % 4], 3, 248 + 22 * Math.cos(a * Math.PI / 4 + .4), 194 + 22 * Math.sin(a * Math.PI / 4 + .4)); lit(g, [['#8A5A3C', 'M248 194l-9 26M248 194l9 26', 2.400], ['#E5574A', 'M194 219v-13h20v13z'], ['#FFF1D8', 'M191 207l13-8 13 8z']]);
    g.fillStyle = grad(g, 254, 312, ...[['#F8E3B2', '#E9C98C'], ['#F0B08E', '#C98A78'], ['#6A5E8C', '#4D466F']][t]); g.beginPath(); g.moveTo(0, 262); g.bezierCurveTo(70, 246, 150, 270, 312, 264); g.lineTo(312, 312); g.lineTo(0, 312); g.fill(); lit(g, [['rgba(255,255,255,.7)', 'M0 262C70 246 150 270 312 264', 2.6]]);
    const k = N ? -.35 : 0; lit(g, [['#8C6B4E', 'M196 300l4-22M222 300l-4-22M200 288h18', 2.6], [shift('#6FC2C9', k), 'M196 278v-16h26v16z'], [shift('#E5574A', k), 'M192 263l17-9 17 9z'], [shift('#3A4663', k), 'M201 266h16v7h-16z']]);
    lit(g, [['#8C6B4E', 'M96 300V274', 2.400], [shift('#E5574A', k), 'M70 280a26 20 0 0 1 52 0z'], [shift('#FFF6E4', k), 'M86 280c0-9 4-16 10-20 6 4 10 11 10 20z'], [shift('#4FA3C7', k), 'M104 296h26v4h-26z'], [shift('#F0B93A', k), 'M252 306c-3-14 0-28 5-34 5 6 8 20 5 34z'], [shift('#FFF6E4', k), 'M257 276v28', 1.600]]);
    const pc = ['#3C8F5E', '#4B4A6B', '#1F3A5B'][t], pt = ['#8A6142', '#5B4360', '#33305E'][t]; palmAt(g, 34, 304, 98, 8, pc, pt); palmAt(g, 152, 306, 70, -8, pc, pt); palmAt(g, 288, 308, 112, 9, pc, pt);
  }

  // ---------- where things are: two rings of sixteen, side by side on a wide screen, one above the other on a tall one ----------
  const T = 100, PIT = 106, RING = PIT * 5 - 6, SEA = 150, NEAR = 1.14;
  const WALK = '42 43 44 34 24 14 04 03 02 01 00 10 20 30 40 41', LA = '01 00 10 20 30 40 41 42 43 44 34 24 14 04 03 02', CELL = Array(32); WALK.split(' ').forEach((c, k) => { CELL[(31 + k) % 32] = [0, +c[0], +c[1]]; }); LA.split(' ').forEach((c, k) => { CELL[15 + k] = [1, +c[0], +c[1]]; });
  const ringOf = (i) => CELL[i][0], origin = (n, tall) => (tall ? [0, n * (RING + SEA)] : [n * (RING + SEA), 0]), corner = (i, tall) => { const [n, x, y] = CELL[i], [a, b] = origin(n, tall); return tall ? [a + (4 - y) * PIT, b + x * PIT] : [a + x * PIT, b + y * PIT]; };
  const round = (g, x, y, w, k, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + k, r); g.arcTo(x + w, y + k, x, y + k, r); g.arcTo(x, y + k, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  const FACE = { h: '#FFFAF0', a: '#EEF3F9', g: '#FFEFC2', p: '#DFEDF4', t: '#FBE3DC', b: '#E7E1F6', d: '#DFF0D6', r: '#2C386A' }, SIDE = 9;
  let FONT = 'Figtree, sans-serif';
  // One place, 100 by 100 and a little edge below. far: seen from high up, so no words, only what can be told at that size.
  function tile(g, i, s, far) {
    const q = SPOT[i], k = q.k, can = sale(i), w = own(s, i), low = pawned(s, i), n = floors(s, i), dark = k === 'r', rim = w ? shift(OWNER[w][0], -.32) : dark ? '#1A2248' : shift(FACE[k], -.2), text = dark ? '#fff' : '#262A38'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    round(g, 0, 5, T, T, 15); g.fillStyle = rim; g.fill(); round(g, 0, 0, T, T, 15); g.fillStyle = FACE[k]; g.fill(); g.save(); g.clip(); const top = far ? 34 : 23;
    if (can) { g.fillStyle = colour(i); g.fillRect(0, 0, T, top); g.fillStyle = 'rgba(20,24,50,.14)'; g.fillRect(0, top - 2, T, 2); }
    g.save(); if (low) g.globalAlpha = .3; if (far) { g.translate(can ? 10 : 2, can ? 36 : 17); g.scale(can ? 1.25 : 1.5, can ? 1.25 : 1.5); } else { g.translate(can ? 18 : 14, can ? 25 : 9); if (!can) g.scale(1.125, 1.125); } picture(g, i); g.restore();
    if (w && far) { g.fillStyle = OWNER[w][0]; g.fillRect(0, T - 20, T, 20); } g.restore();
    if (n) { const W = far ? 26 : 19, H = far ? 11 : 8, x = far ? 68 : 77, y = far ? 80 : 69; g.fillStyle = '#fff'; round(g, x - 2, y - n * H - 2, W + 4, n * H + 2, 3); g.fill(); for (let f = 0; f < n; f++) { g.fillStyle = f % 2 ? '#F2DDB6' : '#FBEBCB'; g.fillRect(x, y - (f + 1) * H, W, H); g.fillStyle = '#4A5B86'; for (let c = 0; c < 3; c++) g.fillRect(x + W * (.13 + c * .29), y - (f + 1) * H + H * .25, W * .17, H * .5); } g.fillStyle = OWNER[w][0]; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 3, y - n * H); g.lineTo(x + W / 2, y - n * H - H * 1.1); g.lineTo(x + W + 3, y - n * H); g.closePath(); g.fill(); g.stroke(); }
    if (can) { g.save(); g.fillStyle = '#fff'; g.translate(far ? 4 : 5, far ? 3 : 3.500); g.scale(far ? 1.16 : .68, far ? 1.16 : .68); g.fill(P2(k === 'a' ? PLANE : SYM[q.set])); g.restore(); }
    if (can && !far) { const v = w ? (low ? 'No rent' : cash(rent(s, i))) : cash(q.price); g.font = '700 ' + (low ? 11 : 13.500) + 'px ' + FONT; if (w) { const W = g.measureText(v).width + 15; round(g, T - W - 4, 3, W, 17, 8.5); g.fillStyle = OWNER[w][0]; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.500; g.stroke(); g.fillStyle = OWNER[w][1]; g.fillText(v, T - W / 2 - 4, 16); } else { g.textAlign = 'right'; g.fillStyle = '#fff'; g.fillText(v, T - 9, 16.500); g.textAlign = 'center'; } }
    if (!far) { g.fillStyle = text; const sub = k === 'g' ? '200 for you' : k === 't' ? cash(q.price) + ' to pay' : ''; let z = 13.500; g.font = '600 ' + z + 'px ' + FONT; const W = T - 9; if (g.measureText(q.name).width <= W) { g.fillText(q.name, 50, sub ? 80 : can ? 87 : 84); } else { const c = q.name.split(' '), best = c.slice(1).map((_, j) => [c.slice(0, j + 1).join(' '), c.slice(j + 1).join(' ')]).sort((a, b) => Math.max(a[0].length, a[1].length) - Math.max(b[0].length, b[1].length))[0] || [q.name, '']; z = 12; g.font = '600 ' + z + 'px ' + FONT; const m = Math.max(...best.map((x) => g.measureText(x).width)); if (m > W) { z *= W / m; g.font = '600 ' + z + 'px ' + FONT; } g.fillText(best[0], 50, 81); g.fillText(best[1], 50, 94); } if (sub) { g.font = '500 11px ' + FONT; g.fillStyle = 'rgba(38,42,56,.72)'; g.fillText(sub, 50, 93.500); } }
    if (w) { round(g, 1.75, 1.75, T - 3.5, T - 3.5, 13.5); g.strokeStyle = OWNER[w][0]; g.lineWidth = far ? 5 : 3.500; g.stroke(); } else { round(g, .5, .5, T - 1, T - 1, 14.5); g.strokeStyle = 'rgba(30,34,60,.12)'; g.lineWidth = 1; g.stroke(); }
  }

  // ---------- what happened, in words: [the thing, a little more] ----------
  const bundle = (l, m) => { const n = l.map((i) => SPOT[i].name), all = (n.length > 3 ? n.slice(0, 2).concat(n.length - 2 + ' more places') : n).concat(m > 0 ? cash(m) : []); return all.length > 1 ? all.slice(0, -1).join(', ') + ' and ' + all[all.length - 1] : all[0] || 'nothing'; };
  function tale(e, me) {
    const nm = A.them(), r = e[1], my = r === me, N = my ? 'You' : nm, at = (i) => SPOT[i].name, pay = (v, i) => (!v ? '' : (i === 0 ? 'Payday' : 'Past payday') + ': ' + v + ' for ' + (my ? 'you' : nm) + '.');
    switch (e[0]) {
      case 'r': return [N + ' rolled ' + num(e[2] + e[3]), pay(e[6], e[5])]; case '3': return [N + ' rolled a third double', 'That is one too many.']; case 'z': return [my ? 'You go to bed' : nm + ' goes to bed', '']; case 'n': return [N + ' rolled no double', 'Still in bed.']; case 'm': return [(my ? 'You go' : nm + ' goes') + ' to ' + at(e[3]), pay(e[4], e[3])];
      case 'x': return [my ? 'You pay ' + nm + ' ' + cash(e[3]) : nm + ' pays you ' + cash(e[3]), 'Rent at ' + at(e[2]) + '.']; case 't': return [N + (my ? ' pay ' : ' pays ') + e[3], at(e[2]) + '.']; case 'c': return [my ? 'A postcard for you' : 'A postcard for ' + nm, CARDS[e[2]][0]]; case 'y': return [N + (my ? ' pay ' : ' pays ') + (e[3] && !my ? 'you ' : e[3] ? nm + ' ' : '') + cash(e[2]), ''];
      case 'w': return [N + (my ? ' need ' : ' needs ') + cash(e[2]), 'For ' + (SPOT[e[3]].name === 'Postcard' ? 'a postcard' : at(e[3])) + '.']; case 'b': return [N + ' bought ' + at(e[2]), 'For ' + cash(e[3]) + '.']; case 'a': { const g = e[5] === me, a = g ? e[3] : e[4], b = g ? e[4] : e[3]; return e[1] ? [at(e[2]) + ' goes to ' + (my ? 'you' : nm), 'You said ' + (a || 'nothing') + ', ' + nm + ' said ' + (b || 'nothing') + '.'] : ['Nobody wanted ' + at(e[2]), '']; }
      case 'f': return [N + (my ? ' fly' : ' flies') + ' to ' + at(e[3]), '']; case 'q': return [my ? 'You are up again' : nm + ' is up again', e[2] ? 'Coffee, ' + e[2] + '.' : 'The flask of coffee did it.']; case 'u': return [N + ' built at ' + at(e[2]), e[3] > 1 ? 'It has ' + num(e[3]) + ' floors now.' : 'The first floor.']; case 'd': return [N + ' sold a floor at ' + at(e[2]), '']; case 'l': return [N + ' borrowed ' + e[3], 'On ' + at(e[2]) + '.']; case 'k': return [N + ' paid back ' + e[3], at(e[2]) + ' earns again.'];
      case 's': return ['A swap', (my ? 'You get ' : nm + ' gets ') + bundle(e[3], -e[4]) + ', ' + (my ? nm + ' gets ' : 'you get ') + bundle(e[2], e[4]) + '.']; case 'i': return [N + ' said no to the swap', '']; default: return [N + ' gave up', ''];
    }
  }
  // What the other one's phone says when a step makes it their go.
  function tellOf(d, x, me) {
    const it = ' at Two cities', o = other(me), after = d.w || !x ? '' : x.w ? (x.w === 'draw' ? 'A draw' : x.w === o ? 'You won' : 'Won') + it : x.t !== o || d.t === o ? '' : x.s === 'bid' ? SPOT[x.p[x.g]].name + ' is up for sale. Name your price' + it : 'Your turn' + it; if (!after) return ''; if (x.w || x.s === 'bid') return after;
    const at = (i) => SPOT[i].name, say = { x: (e) => (e[1] === me ? 'Paid you ' + cash(e[3]) + ' at ' + at(e[2]) : ''), a: (e) => (e[1] === o ? 'You got ' + at(e[2]) + ' for ' + cash(Math.max(e[3], e[4])) : e[1] ? 'Got ' + at(e[2]) + ' for ' + cash(Math.max(e[3], e[4])) : ''), b: (e) => 'Bought ' + at(e[2]), y: (e) => (e[3] ? 'Paid you ' + cash(e[2]) : ''), z: () => 'Went to bed', n: () => 'Still in bed', t: (e) => 'Paid for the ' + at(e[2]).toLowerCase(), f: (e) => 'Flew to ' + at(e[3]), r: (e) => 'Rolled ' + num(e[2] + e[3]) };
    const news = x.h.slice(-Math.min(x.e - d.e, x.h.length)); for (const k in say) for (const e of news) if (e[0] === k) { const w = say[k](e); if (w) return w + '. ' + after; } return after;
  }

  // ---------- the board ----------
  let lenPick = 20; G.town.first = () => ({ len: lenPick }); G.town.act = act;
  const MAP = { whole: 'M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3', near: 'M10.500 5a5.500 5.500 0 1 0 0 11a5.500 5.500 0 0 0 0-11zM14.500 14.500L19 19M8.300 10.500h4.400M10.500 8.300v4.400', deeds: 'M5 5.500h9a1.500 1.500 0 0 1 1.500 1.500v11H6.500A1.500 1.500 0 0 1 5 16.500zM5 9h10.500M18.500 8v11.500a1.500 1.500 0 0 1-1.500 1.500H8M8 12.500h4.500M8 15h3', less: 'M6 12h12', more: 'M6 12h12M12 6v12' };
  const icon = (n, s) => svgEl('<svg width="' + (s || 22) + '" height="' + (s || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' + MAP[n] + '"/></svg>');
  const BLANK = { id: '', e: 0, p: { host: 0, guest: 0 }, c: { host: START, guest: START }, o: '.'.repeat(32), b: '0'.repeat(32), j: { host: 0, guest: 0 } }, ROLES = A.ROLES;
  A.views.town = () => {
    const F = seat('town'), { me, them } = A.who(), nm = A.them, now = () => A.now('town'), L = A.layer(F.el), dice = [A.die(), A.die()], KEY = 'beside.play.town.' + A.room() + '.' + me;
    const cv = h('canvas', { class: 'gt-map', tabindex: '0', role: 'button', 'aria-label': 'The board' }), g = cv.getContext('2d'), men = { host: h('span', { class: 'gt-man host' }, face('host')), guest: h('span', { class: 'gt-man guest' }, face('guest')) }, spot = h('i', { class: 'gt-spot', 'aria-hidden': 'true' }), here = h('i', { class: 'gt-cur', 'aria-hidden': 'true' });
    const dBox = h('button', { type: 'button', class: 'gt-dice', 'aria-label': 'Roll', hidden: true, onclick: () => { if (anim) return hurry(); const d = now(); if (d && !d.w && d.t === me && d.s === 'roll') roll(); } }, dice[0].el, dice[1].el), card = h('div', { class: 'gt-card', hidden: true }), box = h('div', { class: 'gt' }, cv, spot, here, men[them], men[me], dBox, card); F.board.append(box);
    const zoom = h('button', { type: 'button', class: 'gm-ic', onclick: () => { far = !far; free = false; aim(); tools(); } }), deeds = h('button', { type: 'button', class: 'gm-ic', 'aria-label': 'All places', title: 'All places', onclick: () => places() }, icon('deeds')), bar = h('div', { class: 'gt-tools' }, deeds, zoom); F.foot.insertBefore(bar, F.foot.lastElementChild);
    let S = BLANK, turnIs = '', W = 0, H = 0, k = 1, tall = false, far = null, free = false, cam = null, to = { x: 0, y: 0, z: 1 }, res = 1, sea = ['#BFE0EA', '#fff'], alive = true, anim = false, fast = false, naming = false, price = 0, cur = 0, seenOffer = '', turnTo = '', diceOn = false, lights = [0, 0], lightAt0 = 0;
    const look = { n: 0, x: 0, y: 0 }, pt = { host: { x: 0, y: 0, h: 0, a: null }, guest: { x: 0, y: 0, h: 0, a: null } }, pop = {}, tweens = [], naps = new Set(), cache = {};

    // ----- the eye over the board -----
    const world = () => (tall ? [RING, RING * 2 + SEA] : [RING * 2 + SEA, RING]), fit = () => { const [w, v] = world(); return Math.min(W / (w + 44), H / (v + 50)); }, near = () => { const ring = Math.min(W, H) / (RING + 40); return Math.max(fit(), ring >= .9 ? Math.min(ring, 1.6) : H < 290 ? .92 : NEAR); }, axis = (v, lo, hi, half) => (hi - lo <= half * 2 ? (lo + hi) / 2 : clamp(v, lo + half, hi - half));
    function aim(jump) {
      if (!W) return; if (!free) { if (far) { const [w, v] = world(); to = { x: w / 2, y: v / 2 + 3, z: fit() }; } else { const z = near(), [a, b] = origin(look.n, tall), P = 18; to = { z, x: axis(look.x, a - P, a + RING + P, W / 2 / z), y: axis(look.y, b - P, b + RING + P + 6, H / 2 / z) }; } res = to.z * k; }
      if (jump || calm() || !cam) cam = { ...to }; fx.wake();
    }
    const mid = (i) => { const [x, y] = corner(i, tall); return [x + 50, y + 44]; }, lookAt = (i, jump) => { const [x, y] = mid(i); Object.assign(look, { n: ringOf(i), x, y }); free = false; aim(jump); };
    const spotOf = (r, i, both) => { const [x, y] = mid(i); return [x + (both ? (r === me ? 21 : -21) : 0), y]; }, settle = () => { for (const r of ROLES) { const [x, y] = spotOf(r, S.p[r], S.p.host === S.p.guest); Object.assign(pt[r], { x, y, h: 0, a: null }); } };

    // ----- moving things: each takes its time, a tap on the board hurries all of them -----
    const tw = (ms, f) => new Promise((ok) => { if (calm() || fast || !alive) { f(1); fx.wake(); return ok(); } const t = { at: 0, ms, f, done() { clearTimeout(t.late); const i = tweens.indexOf(t); if (i >= 0) tweens.splice(i, 1); ok(); } }; t.late = setTimeout(() => { f(1); t.done(); }, ms + 700); tweens.push(t); fx.wake(); });
    const nap = (ms) => new Promise((ok) => { if (fast || !alive) return ok(); const end = () => { clearTimeout(t); naps.delete(end); ok(); }, t = setTimeout(end, ms); naps.add(end); }), hurry = () => { if (!anim) return; fast = true; for (const f of [...naps]) f(); };
    const ease = (t) => (t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
    const fx = A.mover((dt) => {
      if (!cam || !alive) return false; let go = false; for (const t of tweens.slice()) { t.at += dt * 1000 * (fast ? 60 : 1); const u = Math.min(1, t.at / t.ms); t.f(u); if (u >= 1) t.done(); go = true; }
      const q = 1 - Math.exp(-dt * (hand.size ? 40 : 5.5)), dx = to.x - cam.x, dy = to.y - cam.y, dz = Math.log(to.z / cam.z); if (Math.abs(dx * cam.z) < .4 && Math.abs(dy * cam.z) < .4 && Math.abs(dz) < .002) cam = { ...to }; else { cam.x += dx * q; cam.y += dy * q; cam.z *= Math.exp(dz * q); go = true; }
      if (paint(!go)) go = true; place(); return go;
    });
    function sprite(id, sig, w, pad, draw) { // drawn once at the size it is wanted, then only copied; a new size comes a few at a time
      const c = cache[id], want = Math.min(res, w > T ? 2.6 : 4); if (c && c.sig === sig && (c.res === want || sprite.left <= 0)) { if (c.res !== want) sprite.more = true; return c; } if (c && c.sig === sig) sprite.left -= w > T ? 4 : 1; const e = c ? c.c : document.createElement('canvas'), n = Math.ceil((w + pad * 2) * want); e.width = n; e.height = n; const q = e.getContext('2d'); q.setTransform(want, 0, 0, want, pad * want, pad * want); draw(q); return (cache[id] = { c: e, sig, res: want, pad, w: n / want });
    }
    const WAVES = Array.from({ length: 130 }, (_, i) => [((i * 389) % 1700) - 260, ((i * 617) % 1800) - 260, 14 + (i * 7) % 16]);
    function paint(still) {
      const z = cam.z, ox = W / 2 - cam.x * z, oy = H / 2 - cam.y * z, px = (v) => (still ? Math.round(v * k) / k : v), X = (v) => ox + v * z, Y = (v) => oy + v * z, small = res / k < .56, on = (x, y, w, v) => X(x + w) > -8 && X(x) < W + 8 && Y(y + v) > -8 && Y(y) < H + 8; sprite.left = 4; sprite.more = false;
      g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = sea[0]; g.fillRect(0, 0, W, H); g.save(); g.translate(ox, oy); g.scale(z, z); g.strokeStyle = sea[1]; g.lineWidth = 2.400; g.lineCap = 'round'; g.beginPath(); for (const [x, y, w] of WAVES) if (on(x, y, w * 2, 8)) { g.moveTo(x, y); g.quadraticCurveTo(x + w / 2, y - 6, x + w, y); g.quadraticCurveTo(x + w * 1.5, y - 6, x + w * 2, y); } g.stroke();
      for (const n of [0, 1]) { const [a, b] = origin(n, tall), P = 15; for (const [d, c, q] of [[11, sea[2], P + 5], [9, n ? '#CFAE72' : '#76A874', P], [0, n ? '#F3DEAC' : '#A8D19B', P]]) { round(g, a - q, b - q + d, RING + q * 2, RING + q * 2, 28 + q - P); g.fillStyle = c; g.fill(); } }
      // the flights between the two, and a boat
      for (const [a, b] of [[14, 15], [31, 30]]) { const [ax, ay] = mid(a), [bx, by] = mid(b), bend = 14, cx = (ax + bx) / 2 + (tall ? bend * (a === 14 ? 1 : -1) : 0), cy = (ay + by) / 2 + (tall ? 0 : bend * (a === 14 ? -1 : 1)); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 3; g.setLineDash([2, 9]); g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(cx, cy, bx, by); g.stroke(); g.setLineDash([]); plane((ax + bx) / 2 / 2 + cx / 2, (ay + by) / 2 / 2 + cy / 2, a === 14 ? Math.atan2(by - ay, bx - ax) : Math.atan2(ay - by, ax - bx), 1.15); }
      { const [w, v] = world(), x = tall ? 84 : w / 2, y = tall ? v / 2 + 6 : 74; lit(g, [['#fff', `M${x - 20} ${y}h40l-7 11h-26z`], ['#C9473A', `M${x - 20} ${y}h40l-2 3.500h-36z`], ['#8A5A3C', `M${x} ${y - 1}v-32`, 2], ['#FFF8EA', `M${x + 3} ${y - 32}c14 8 16 20 15 28h-15z`], ['#E4AC40', `M${x - 3} ${y - 26}c-10 6-13 14-13 22h13z`]]); } g.restore();
      const put1 = (c, x, y) => { const e = c.w * z; g.drawImage(c.c, px(X(x - c.pad)), px(Y(y - c.pad)), still && c.res === z * k ? c.c.width / k : e, still && c.res === z * k ? c.c.height / k : e); };
      for (const n of [0, 1]) { const [a, b] = origin(n, tall); if (on(a + PIT, b + PIT, 312, 312)) put1(sprite('city' + n, 'l' + lights[n], 312, 2, (q) => { q.save(); round(q, 0, 0, 312, 312, 24); q.clip(); (n ? angels : london)(q, lights[n]); q.restore(); round(q, .75, .75, 310.5, 310.5, 23); q.strokeStyle = 'rgba(255,255,255,.75)'; q.lineWidth = 2.5; q.stroke(); }), a + PIT, b + PIT); }
      for (let i = 0; i < 32; i++) { const [x, y] = corner(i, tall); if (!on(x - 6, y - 6, 112, 118)) continue; const c = sprite(i, S.o[i] + S.b[i] + rent(S, i) + (small ? 's' : '') + FONT, T, 7, (q) => tile(q, i, S, small)), e = pop[i]; if (e) { g.save(); g.translate(X(x + 50), Y(y + 50)); g.scale(e, e); g.translate(-X(x + 50), -Y(y + 50)); put1(c, x, y); g.restore(); } else put1(c, x, y); }
      for (const r of ROLES) if (pt[r].a != null) { g.save(); g.translate(ox, oy); g.scale(z, z); plane(pt[r].x, pt[r].y - pt[r].h, pt[r].a, 5.2); g.restore(); }
      return sprite.more;
    }
    function plane(x, y, a, s) { g.save(); g.translate(x, y); g.rotate(a); if (Math.cos(a) < -.01) g.scale(1, -1); g.scale(s, s); g.translate(-12, -12); g.fillStyle = '#fff'; g.strokeStyle = '#41639C'; g.lineWidth = 3 / s + .2; g.fill(P2(PLANE)); g.stroke(P2(PLANE)); g.restore(); }
    function place() { // what lies on the picture: the two of them, the dice, the frame round a place
      const z = cam.z, X = (v) => W / 2 + (v - cam.x) * z, Y = (v) => H / 2 + (v - cam.y) * z, m = clamp(42 * z, 24, 58);
      for (const r of ROLES) { const p = pt[r]; men[r].style.transform = 'translate(' + (X(p.x) - 29).toFixed(1) + 'px,' + (Y(p.y - p.h) - 29).toFixed(1) + 'px) scale(' + (m / 58 * (1 + p.h / 500)).toFixed(3) + ')'; }
      const at = (el, i) => { const [x, y] = corner(i, tall); el.style.transform = 'translate(' + X(x).toFixed(1) + 'px,' + Y(y).toFixed(1) + 'px)'; el.style.width = el.style.height = (T * z).toFixed(1) + 'px'; el.style.borderRadius = 15 * z + 'px'; }; if (spot.at != null) at(spot, spot.at); at(here, cur);
      if (diceOn) { const [a, b] = origin(look.n, tall), lo = Math.max(8, X(a + PIT)), hi = Math.min(W - 8, X(a + PIT + 312)), up = Math.max(8, Y(b + PIT)), dn = Math.min(H - 8, Y(b + PIT + 312)); dBox.style.setProperty('--d', clamp(Math.min((hi - lo) / 3.2, (dn - up) / 2.2), 30, 58) + 'px'); dBox.style.transform = 'translate(' + ((lo + hi) / 2).toFixed(1) + 'px,' + ((up + dn) / 2).toFixed(1) + 'px) translate(-50%,-50%)'; }
    }
    function light() { const t = Date.now(); if (t - lightAt0 > 240000) { lightAt0 = t; lights = [lightAt(0), lightAt(1)]; } const s = getComputedStyle(box), v = (n) => s.getPropertyValue(n).trim(); sea = [v('--sea') || '#BFE0EA', v('--wave') || '#fff', v('--deep') || 'rgba(20,60,90,.2)']; FONT = s.fontFamily || FONT; }
    function size() {
      const w = F.board.clientWidth, v = F.board.clientHeight; if (!w || !v) return; const first = !W, turned = tall; W = w; H = v; k = Math.min(3, devicePixelRatio || 1, Math.sqrt(5e6 / (w * v))); cv.width = Math.round(w * k); cv.height = Math.round(v * k); k = cv.width / w; tall = Math.min(w / RING, v / (RING * 2 + SEA)) > Math.min(w / (RING * 2 + SEA), v / RING); light();
      if (first || turned !== tall) { if (first) far = fit() >= .8; settle(); const p = pt[turnTo || me]; Object.assign(look, { n: ringOf(S.p[turnTo || me]), x: p.x, y: p.y }); free = false; } tools(); aim(true);
    }
    const tools = () => { const can = near() / (fit() || 1) > 1.2, l = far ? 'Come closer' : 'See the whole board'; zoom.hidden = !can; if (zoom.title !== l) { zoom.title = l; zoom.setAttribute('aria-label', l); fill(zoom, icon(far ? 'near' : 'whole')); } };

    // ----- a finger, two fingers, a mouse and its wheel, the keys -----
    const hand = new Map(); let grip = null, tapAt = null;
    const at = (e) => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }, hold = () => { const [w, v] = world(), z = to.z; to.x = clamp(to.x, Math.min(w / 2, W / 2 / z - 40), Math.max(w / 2, w + 40 - W / 2 / z)); to.y = clamp(to.y, Math.min(v / 2, H / 2 / z - 40), Math.max(v / 2, v + 40 - H / 2 / z)); }, zoomBy = (f, x, y) => { const z = clamp(to.z * f, Math.min(fit(), .8), 2.4), a = to.x + (x - W / 2) / to.z, b = to.y + (y - H / 2) / to.z; to = { z, x: a - (x - W / 2) / z, y: b - (y - H / 2) / z }; free = true; hold(); }, sharp = () => { res = to.z * k; fx.wake(); };
    const grab = () => { const p = [...hand.values()]; grip = p.length ? { x: p.reduce((a, q) => a + q[0], 0) / p.length, y: p.reduce((a, q) => a + q[1], 0) / p.length, d: p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 } : null; };
    cv.addEventListener('pointerdown', (e) => { if (e.button) return; try { cv.setPointerCapture(e.pointerId); } catch (x) { /* gone already */ } hand.set(e.pointerId, at(e)); tapAt = hand.size === 1 ? [...at(e), Date.now()] : null; grab(); });
    cv.addEventListener('pointermove', (e) => { if (!hand.has(e.pointerId)) return; hand.set(e.pointerId, at(e)); const o = grip; if (tapAt && Math.hypot(at(e)[0] - tapAt[0], at(e)[1] - tapAt[1]) > 9) tapAt = null; if (tapAt || anim || !cam) return; grab(); to = { x: to.x - (grip.x - o.x) / to.z, y: to.y - (grip.y - o.y) / to.z, z: to.z }; free = true; if (o.d && grip.d) zoomBy(grip.d / o.d, grip.x, grip.y); hold(); fx.wake(); });
    const let1 = (e) => { if (!hand.delete(e.pointerId)) return; grab(); if (!hand.size) sharp(); if (e.type === 'pointerup' && tapAt && Date.now() - tapAt[2] < 600) { const i = under(tapAt[0], tapAt[1]); tapAt = null; if (anim) hurry(); else if (i >= 0) { cur = i; deed(i); } } }; for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) cv.addEventListener(t, let1);
    let wheelT = 0; cv.addEventListener('wheel', (e) => { e.preventDefault(); if (anim || !cam) return; const [x, y] = at(e), u = e.deltaMode ? 16 : 1; if (e.ctrlKey || e.metaKey) zoomBy(Math.exp(-e.deltaY * u * (e.ctrlKey ? .01 : .003)), x, y); else { to = { ...to, x: to.x + e.deltaX * u / to.z, y: to.y + e.deltaY * u / to.z }; free = true; hold(); } clearTimeout(wheelT); wheelT = setTimeout(sharp, 180); fx.wake(); }, { passive: false });
    const under = (x, y) => { const wx = cam.x + (x - W / 2) / cam.z, wy = cam.y + (y - H / 2) / cam.z; for (let i = 0; i < 32; i++) { const [a, b] = corner(i, tall); if (wx >= a - 3 && wx <= a + 103 && wy >= b - 3 && wy <= b + 107) return i; } return -1; };
    const name1 = (i) => { const q = SPOT[i], w = own(S, i), n = floors(S, i); return q.name + (sale(i) ? ', ' + (w ? (w === me ? 'yours' : nm() + '’s') + (pawned(S, i) ? ', borrowed on' : ', rent ' + rent(S, i)) + (n ? ', ' + num(n) + (n > 1 ? ' floors' : ' floor') : '') : 'for ' + q.price) : '') + ROLES.map((r) => (S.p[r] === i ? (r === me ? ', you are here' : ', ' + nm() + ' is here') : '')).join(''); };
    const point = () => { cv.setAttribute('aria-label', name1(cur)); };
    cv.addEventListener('focus', () => { cur = S.p[me]; point(); here.hidden = !cv.matches(':focus-visible'); fx.wake(); }); cv.addEventListener('blur', () => { here.hidden = true; }); here.hidden = true;
    function arrow(dx, dy) { const [x, y] = mid(cur); let best = -1, b = 1e9; for (let i = 0; i < 32; i++) { if (i === cur) continue; const [a, c] = mid(i), u = (a - x) * dx + (c - y) * dy, v = Math.abs((a - x) * dy) + Math.abs((c - y) * dx); if (u > 10 && u + v * 3 < b) { b = u + v * 3; best = i; } } if (best < 0) return; cur = best; here.hidden = false; point(); const n = free, f = far; if (!f) lookAt(cur); else { free = n; fx.wake(); } }

    // ----- what I can do -----
    const step = (o) => { const d = now(); if (!d) return false; const x = act(d, { ...o, id: d.id, by: me }), tell = o.k === 'offer' ? 'Offers you a swap at Two cities' : o.k === 'take' ? 'Took your swap at Two cities' : o.k === 'no' && d.of && d.of.b !== me ? 'Said no to your swap at Two cities' : o.k === 'quit' ? 'Gave up. You won at Two cities' : tellOf(d, x, me); return A.send('town', { ...o, id: d.id }, tell); };
    const go = (o) => { const d = now(); if (!d || d.w || d.t !== me || anim) return; naming = false; step({ ...o, n: d.n }); }, any = () => Math.floor(Math.random() * 1e9), roll = () => { buzz(12); go({ k: 'roll', r: [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)], z: any() }); };

    // ----- the money on the cards above, and coins on their way -----
    const purse = (d, turn) => { F.who(turn, { host: 'Worth ' + cash(worth(S, 'host')), guest: 'Worth ' + cash(worth(S, 'guest')) }, { host: cash(S.c.host), guest: cash(S.c.guest) }); hands(); };
    // On a wide screen the places each has bought stand under their name, set by set. Pressing them opens all the places.
    const rack = {}; for (const r of ROLES) { rack[r] = h('button', { type: 'button', class: 'gt-hand', hidden: true, onclick: () => places() }); F.N[r].el.after(rack[r]); }
    function hands() {
      for (const r of ROLES) {
        const e = rack[r], l = [...SETS, AIR].map((s) => s.filter((i) => own(S, i) === r)).filter((s) => s.length), n = l.flat().length, k = l.flat().map((i) => i + S.b[i]).join(); if (e.k === k) continue; const was = e.l; e.k = k; e.l = l.flat(); e.hidden = !n;
        e.setAttribute('aria-label', (r === me ? 'Your ' : nm() + '’s ') + num(n) + (n === 1 ? ' place' : ' places')); fill(e, ...l.map((s) => h('span', { class: s.length === mates(s[0]).length ? 'all' : '', style: '--k:' + colour(s[0]) }, s.map((i) => h('i', { class: 'gt-sg' + (pawned(S, i) ? ' low' : '') + (was && !was.includes(i) ? ' got' : '') }, sign(i, 14))))));
      }
    }
    function coins(a, b, n) {
      if (calm() || fast || !F.el.animate) return; const R = F.el.getBoundingClientRect(), c = (e) => { const q = e.getBoundingClientRect(); return [q.left + q.width / 2 - R.left, q.top + q.height / 2 - R.top]; }, [ax, ay] = c(a), [bx, by] = c(b);
      for (let i = 0; i < n; i++) { const e = h('i', { class: 'gt-coin fly', 'aria-hidden': 'true' }), jx = (Math.random() - .5) * 34, jy = (Math.random() - .5) * 26; F.el.append(e); const m = e.animate([{ transform: `translate(${ax}px,${ay}px) scale(.4)`, opacity: 0 }, { transform: `translate(${ax + jx}px,${ay + jy - 18}px) scale(1)`, opacity: 1, offset: .25 }, { transform: `translate(${(ax + bx) / 2 + jx}px,${(ay + by) / 2 + jy - 30}px) scale(1)`, opacity: 1, offset: .65 }, { transform: `translate(${bx}px,${by}px) scale(.5)`, opacity: .2 }], { duration: 640, delay: i * 55, easing: 'ease-in-out', fill: 'both' }), end = () => e.remove(); m.finished.then(end, end); setTimeout(end, 1600); }
    }
    async function pay(m) { // m: what each one gains or loses
      const was = { ...S.c }, up = ROLES.find((r) => m[r] > 0), dn = ROLES.find((r) => m[r] < 0); if (!up && !dn) return; coins(dn ? F.N[dn].el.firstElementChild : men[up], up ? F.N[up].el.firstElementChild : men[dn], Math.min(7, 2 + Math.round(Math.abs(m[up || dn]) / 60))); for (const r of ROLES) S.c[r] += m[r]; buzz(up === me ? [8, 40, 8] : 10);
      await tw(620, (t) => { for (const r of ROLES) if (m[r]) F.N[r].s.textContent = cash(Math.round(was[r] + (S.c[r] - was[r]) * ease(clamp(t * 1.4 - .4, 0, 1)))); });
    }

    // ----- playing what happened, one thing after the other -----
    const seen = (i) => tw(420, (t) => { pop[i] = 1 + Math.sin(t * Math.PI) * .16; if (t >= 1) delete pop[i]; });
    async function hop(r, a, b, ms, high, fly) { // from one place to another, straight over
      const [x0, y0] = spotOf(r, a), [x1, y1] = spotOf(r, b), p = pt[r]; if (fly) p.a = Math.atan2(y1 - y0, x1 - x0); await tw(ms, (t) => { const u = fly ? ease(t) : t; p.x = x0 + (x1 - x0) * u; p.y = y0 + (y1 - y0) * u; p.h = Math.sin(Math.PI * u) * high; if (!far) { Object.assign(look, { x: p.x, y: p.y, n: ringOf(t < .5 ? a : b) }); aim(); if (fly && !free) { const z = to.z; to.x = clamp(p.x, Math.min(W / 2 / z - 20, world()[0] / 2), Math.max(world()[0] - W / 2 / z + 20, world()[0] / 2)); to.y = clamp(p.y, Math.min(H / 2 / z - 20, world()[1] / 2), Math.max(world()[1] - H / 2 / z + 20, world()[1] / 2)); } } }); p.a = null; p.h = 0; S.p[r] = b;
    }
    async function walk(r, from, to2, payday, back) {
      const n = back ? (from - to2 + 32) % 32 : (to2 - from + 32) % 32; free = false; for (let j = 1, at0 = from; j <= n && alive; j++) { const b = (at0 + (back ? 31 : 1)) % 32, over = ringOf(at0) !== ringOf(b); await hop(r, at0, b, over ? 900 : n > 8 ? 150 : 185, over ? 30 : 24, over); if (!fast) buzz(6); if (b === 0 && payday) await pay({ host: 0, guest: 0, [r]: payday }); at0 = b; }
      settle(); lookAt(S.p[r]);
    }
    async function throwDice(a, b) { diceOn = true; dBox.hidden = false; dBox.classList.remove('ask'); fx.wake(); await nap(calm() ? 0 : 60); await Promise.race([Promise.all([dice[0].roll(a), dice[1].roll(b, 140)]), new Promise((ok) => { if (fast) ok(); else naps.add(ok); })]); await nap(calm() ? 700 : 320); }
    const hideDice = () => { diceOn = false; dBox.hidden = true; };
    async function show(e) { // a postcard, as it would lie on the mat
      const [title, text] = tale(e, me), m = CARDS[e[2]][1], v = e[3] || (m.m ? Math.abs(m.m) : m.y ? Math.abs(m.y) : 0); fill(card, h('div', { class: 'gt-post ' + e[1] }, pic(2, 64), h('b', {}, title), h('p', {}, text), v ? h('small', {}, h('i', { class: 'gt-coin' }), cash(v)) : null)); card.hidden = false; await nap(1500 + text.length * 32); card.hidden = true;
    }
    async function play(e) {
      const r = e[1], m = money(e), t = tale(e, me), i = e[2]; F.say(t[0], t[1]); purse(null, r || me); if (r && !L.on() && 'rxzntcmwqf3'.includes(e[0])) lookAt(S.p[r]);
      switch (e[0]) {
        case 'r': await throwDice(e[2], e[3]); hideDice(); await walk(r, e[4], e[5], e[6]); if (S.p[r] !== BED) S.j[r] = 0; await nap(260); return;
        case '3': await throwDice(e[2], e[3]); hideDice(); await nap(700); return;
        case 'n': await throwDice(e[2], e[3]); hideDice(); S.j[r]++; await nap(700); return;
        case 'z': await hop(r, S.p[r], BED, 900, 90); S.j[r] = 1; settle(); lookAt(BED); await nap(700); return;
        case 'm': { const f = (e[3] - e[2] + 32) % 32; await nap(300); if (f <= 12 || f === 29) await walk(r, e[2], e[3], e[4], f === 29); else { await hop(r, e[2], e[3], 1100, 60, true); settle(); lookAt(e[3]); if (e[4]) await pay(m); } await nap(300); return; }
        case 'f': await hop(r, i, e[3], 1300, 40, true); settle(); lookAt(e[3]); await nap(500); return;
        case 'c': await show(e); await pay(m); return;
        case 'x': seen(i); await pay(m); await nap(700); return;
        case 'b': S.o = put(S.o, i, ch(r)); await Promise.all([seen(i), pay(m)]); await nap(500); return;
        case 'a': lookAt(i); await nap(900); if (r) { S.o = put(S.o, i, ch(r)); await Promise.all([seen(i), pay(m)]); } await nap(1300); return;
        case 'u': case 'd': case 'l': case 'k': { const quick = L.on() || r === me; if (!quick) lookAt(i); S.b = put(S.b, i, e[0] === 'l' ? 'm' : e[0] === 'k' ? '0' : String(e[3])); const w = Promise.all([seen(i), pay(m)]); if (quick) return; await w; await nap(700); return; }
        case 's': if (!far) { free = false; } for (const j of e[2]) S.o = put(S.o, j, ch(other(r))); for (const j of e[3]) S.o = put(S.o, j, ch(r)); await Promise.all([...e[2], ...e[3]].map(seen).concat(pay(m))); await nap(1600); return;
        case 'q': S.j[r] = 0; await pay(m); await nap(500); return;
        default: await pay(m); await nap(e[0] === 'g' || e[0] === 'w' ? 1000 : 600);
      }
    }
    const keep = () => store.set(KEY, S), snap = (d) => ({ id: d.id, e: d.e, p: { ...d.p }, c: { ...d.c }, o: d.o, b: d.b, j: { ...d.j } });
    async function run() {
      if (anim) return; anim = true;
      try {
        for (let d; alive && (d = now()) && !(S.id === d.id && S.e === d.e);) {
          const miss = d.e - S.e; if (S.id !== d.id || miss < 1 || miss > Math.min(20, d.h.length)) { S = snap(d); break; }
          if (!F.el.classList.contains('busy')) { F.el.classList.add('busy'); F.acts(''); tray(null); spot.hidden = true; } S.e++; await play(d.h[d.h.length - miss]); keep();
        }
      } catch (e) { console.error(e); }
      finally { anim = false; fast = false; hideDice(); card.hidden = true; F.el.classList.remove('busy'); if (alive) { const d = now(); if (d) { S = snap(d); keep(); settle(); render(d, true); } } }
    }

    // ----- the words and the buttons under the board -----
    // The most telling thing the other one did since I last did something.
    function brief(d) { const out = []; for (let j = d.h.length - 1; j >= 0 && out.length < 14; j--) { const e = d.h[j], by = e[0] === 'a' ? e[5] : e[1]; if (by !== them && e[0] !== 'a') break; out.push(e); } for (const k of 'xsabzytcnfur') { const e = out.find((q) => q[0] === k); if (e) { const [a, b] = tale(e, me); return k === 'x' ? nm() + ' paid you ' + cash(e[3]) + ' rent at ' + SPOT[e[2]].name + '.' : k === 'c' ? nm() + ' had a postcard.' : k === 's' ? b : a + '.'; } } return ''; }
    const rounds = (d) => (d.len ? (d.rn >= d.len ? 'The last round.' : 'Round ' + d.rn + ' of ' + d.len + '.') : 'Round ' + d.rn + '.'), grows = (d) => { for (let i = 0; i < 32; i++) if (canUp(d, i, me)) return true; return false; };
    let trayIs = ''; function tray(sig, make) { if ((sig || '') === trayIs) return; trayIs = sig || ''; fill(F.tray, sig ? make() : null); }
    function slide(lo, hi, v, by, label, words, on) { // a price: slide it, or a little more and a little less
      const out = h('output', {}), bar2 = h('input', { type: 'range', min: lo, max: hi, step: 1, 'aria-label': label }), set = (x, quiet) => { v = clamp(Math.round(x), lo, hi); bar2.value = v; const pc = (y) => (hi > lo ? (y - lo) / (hi - lo) * 100 : 0) + '%'; bar2.style.setProperty('--a', pc(Math.min(v, Math.max(0, lo)))); bar2.style.setProperty('--b', pc(Math.max(v, 0))); const w = words(v); fill(out, w); bar2.setAttribute('aria-valuetext', w); if (!quiet) on(v); }, near5 = (x) => (x >= hi || x <= lo ? x : Math.round(x / by) * by);
      bar2.addEventListener('input', () => set(near5(+bar2.value))); const b = (n, l, s) => { let t = 0; const one = () => set(s > 0 ? Math.floor(v / by) * by + by : Math.ceil(v / by) * by - by), end = () => { clearInterval(t); clearTimeout(t); t = 0; }; const q = h('button', { type: 'button', class: 'gm-ic', 'aria-label': l, onclick: one }, icon(n)); q.addEventListener('pointerdown', () => { end(); t = setTimeout(() => { t = setInterval(one, 70); }, 420); }); for (const e of ['pointerup', 'pointerleave', 'pointercancel']) q.addEventListener(e, end); return q; };
      set(v, true); return h('div', { class: 'gt-slide' }, out, h('div', {}, b('less', 'Less', -1), bar2, b('more', 'More', 1)));
    }
    const knock = (d) => { const f = d.of; if (f && f.b !== me && !d.w && d.t !== me && !L.on() && seenOffer !== f.i) { seenOffer = f.i; offers(); } }; // an offer opens by itself, once, and never under a finger that is about to play
    function render(d, fresh) {
      if (d.id + d.t !== turnIs) { turnIs = d.id + d.t; naming = false; fresh = true; } const my = !d.w && d.t === me, i = d.p[d.g], q = SPOT[i], c = d.c[me], offer = !d.w && d.of, forMe = offer && offer.b !== me; purse(d, d.w ? '' : d.t); turnTo = d.w ? me : d.t;
      spot.hidden = d.w || !['buy', 'bid', 'fly'].includes(d.s); if (!spot.hidden) spot.at = i; if (fresh && !free) lookAt(d.s === 'bid' ? i : S.p[turnTo]); fx.wake(); sheetUp(); knock(d);
      const ask = my && d.s === 'roll'; diceOn = ask; dBox.hidden = !ask; dBox.classList.toggle('ask', ask); if (ask && d.r.length) { dice[0].set(d.r[0]); dice[1].set(d.r[1]); } dBox.setAttribute('aria-label', 'Roll');
      if (d.w) { lenPick = d.len; tray('len', lens); const [a, b] = [worth(d, me), worth(d, them)], e = d.h[d.h.length - 1], gave = e && e[0] === 'g' ? e[1] : '', broke = gave && d.h.length > 1 && d.h[d.h.length - 2][0] === 'w' && d.h[d.h.length - 2][1] === gave; F.end(d, gave ? (gave === me ? (broke ? 'You are broke' : 'You gave up') : nm() + (broke ? ' is broke' : ' gave up')) : d.w === 'draw' ? 'Equally rich' : d.w === me ? 'You are the richest' : nm() + ' is the richest', broke ? 'Nothing left to pay with.' : 'You ' + cash(a) + ', ' + nm() + ' ' + cash(b) + '.'); return; }
      const see = forMe ? big('See the offer', () => offers(), my ? 'ghost gt-dot' : 'primary') : null, bid = my && (d.s === 'bid' || (d.s === 'buy' && naming)), key = d.id + d.n + d.s + d.t + (naming ? 'n' : '') + (offer ? offer.i : '') + d.o + d.b + c;
      if (bid) {
        const top = Math.max(0, Math.min(c, Math.max(q.price * 2, 100))), say = (v) => (d.s === 'bid' && !v ? 'I don’t want it' : 'Seal ' + (v ? cash(v) : 'nothing')); if (trayIs !== 'bid' + d.n) price = Math.min(top, Math.round(q.price * .8 / 5) * 5); price = Math.min(price, top); let b = null;
        tray('bid' + d.n, () => slide(0, top, price, 5, 'Your highest price', (v) => (v ? cash(v) : 'Nothing'), (v) => { price = v; const n = F.foot.querySelector('.gt-seal'); if (n) n.textContent = say(v); }));
        F.say('Your highest price', 'For ' + q.name + '. ' + nm() + (d.s === 'bid' ? ' has sealed one. The higher takes it.' : ' names one too, unseen. The higher takes it.')); F.acts('bid' + key, () => [d.s === 'buy' ? big('Back', () => { naming = false; render(now()); }, 'ghost') : null, (b = big(say(price), () => { const e = now(); if (e.s === 'bid') go({ k: 'bid', x: price }); else go({ k: 'pass', x: price }); }, 'primary gt-seal'))]); return;
      }
      tray(null);
      if (!my) { F.say(d.s === 'roll' ? nm() + '’s turn' : d.s === 'buy' ? nm() + ' is looking at ' + q.name : d.s === 'bid' ? nm() + ' names a price' : d.s === 'fly' ? nm() + ' may fly on' : nm() + ' has to find ' + cash(d.q.m), forMe ? nm() + ' offers you a swap.' : offer ? 'Your offer waits for an answer.' : d.s === 'bid' ? 'For ' + q.name + '. Yours is sealed.' : rounds(d)); F.acts('w' + key, () => see || (offer ? big('Your offer', () => offers(), 'ghost') : [])); return; }
      if (d.s === 'roll') {
        const j = d.j[me], news = brief(d); if (j) F.say('You’re in bed', j === 1 ? 'A double gets you up. So does coffee.' : 'This time any roll gets you up.'); else F.say(d.db ? 'A double. Roll again' : 'Your turn', d.db ? '' : news ? news + ' ' + rounds(d) : d.e ? rounds(d) : 'Every place you land on can be yours.');
        F.acts('r' + key, () => [big('Roll', roll), j === 1 && d.k[me] ? big('Use your flask', () => go({ k: 'coffee', c: 1 }), 'ghost') : j === 1 && c >= COFFEE ? big('Coffee for ' + COFFEE, () => go({ k: 'coffee' }), 'ghost') : null, see || (!j && !d.db && grows(d) ? big('Build', () => places(), 'ghost') : null)]); return;
      }
      if (d.s === 'buy') {
        const can = c >= q.price, w = mates(i).filter((x) => x !== i), mine = w.filter((x) => own(d, x) === me).length, taken = w.filter((x) => own(d, x) === them).length; F.say('Buy ' + q.name + '?', !can ? 'It costs ' + q.price + '. You have ' + cash(c) + '.' : mine === w.length ? (q.k === 'a' ? 'You would have all four airports.' : 'It makes the set yours.') : taken === w.length && w.length ? 'It keeps ' + nm() + ' from the whole set.' : mine ? 'You have ' + num(mine) + ' of ' + num(w.length + 1) + ' already.' : 'Rent starts at ' + (q.k === 'a' ? 25 : RENT[i][0]) + '.');
        F.acts('b' + key, () => [can ? big('Buy for ' + q.price, () => go({ k: 'buy' })) : null, big('Name a price', () => { naming = true; render(now()); }, can ? 'ghost' : 'primary')]); return;
      }
      if (d.s === 'fly') { F.say('Fly on?', 'Your own airports, so the flight is free.'); F.acts('f' + key, () => ports(d, me).filter((x) => x !== i).map((x) => big('To ' + SPOT[x].name, () => go({ k: 'fly', to: x }))).concat(big('Stay', () => go({ k: 'fly', to: -1 }), 'ghost'))); return; }
      const more = spare(d, me), m = d.q.m; if (c >= m) { F.say('You have enough now', 'Pay ' + cash(m) + (d.q.to ? ' to ' + nm() : '') + '.'); F.acts('p' + key, () => big('Pay ' + cash(m), () => go({ k: 'pay' }))); return; }
      F.say('Find ' + cash(m) + (d.q.to ? ' for ' + nm() : ''), c + more >= m ? 'You have ' + cash(c) + '. Sell floors or borrow on your places.' : 'You have ' + cash(c) + '. Selling everything would only bring ' + cash(more) + ' more.'); F.acts('o' + key, () => (c + more >= m ? [big('Raise it for me', () => go({ k: 'raise' })), big('My places', () => places(), 'ghost')] : [A.sure('Go broke', 'Sure? Tap again', () => go({ k: 'broke' })), big('Ask for a swap', () => swap(), 'ghost')]));
    }
    // ----- the sheets -----
    let build = null, sigWas = ''; const sigOf = (d) => [d.o, d.b, d.c.host, d.c.guest, d.of ? d.of.i : '', d.s, d.t, d.w, d.g].join();
    // A sheet: what make() gives, and again when the game moves on. The last thing in it stays in reach while the rest scrolls.
    function sheet(cls, label, make) { const inner = h('div', { class: 'gt-in', 'data-scroll': '1' }), host = h('div', { class: 'gt-sheet' }), lay = (kids) => { const y = inner.scrollTop; fill(inner, ...kids.slice(0, -1)); fill(host, inner, kids[kids.length - 1]); inner.scrollTop = y; }, one = () => { const kids = make(now()); if (!kids) return L.shut(); const a = host.contains(document.activeElement) ? [...host.querySelectorAll('button,input')].indexOf(document.activeElement) : -1; lay(kids); if (a >= 0) { const l = host.querySelectorAll('button,input'), n = l[Math.min(a, l.length - 1)]; if (n) n.focus({ preventScroll: true }); } }; build = null; const kids = make(now()); if (!kids) return; lay(kids); L.open('gt-lay ' + cls, label, [host], () => { build = null; }); build = one; sigWas = sigOf(now()); }
    function sheetUp() { const d = now(); if (!build || !d) return; const s = sigOf(d); if (s === sigWas) return; sigWas = s; build(); }
    const close1 = (l) => big(l || 'Close', () => L.shut(), 'ghost'), dot = (r) => h('i', { class: 'gt-own ' + (r || 'none') }), head = (i, sub) => h('div', { class: 'gt-dh', style: '--k:' + colour(i) }, sale(i) ? sign(i, 26) : null, h('span', {}, h('b', {}, SPOT[i].name), h('small', {}, sub)));
    const chip = (i, d, fn, on, more) => { const n = floors(d, i), low = pawned(d, i), kids = [h('i', { class: 'gt-sg' }, on ? A.ic('check', 18) : sign(i, 16)), h('span', {}, h('b', {}, SPOT[i].name), more ? h('small', { class: 'up' }, more) : n || low ? h('small', {}, low ? 'Borrowed on' : num(n) + (n > 1 ? ' floors' : ' floor')) : null)]; return h(fn ? 'button' : 'span', { class: 'gt-chip', style: '--k:' + colour(i), ...(fn ? { type: 'button', onclick: fn } : {}), ...(on != null ? { 'aria-pressed': String(on) } : {}) }, kids); };
    const WHAT = { g: 'Everyone who passes here, or lands on it, gets 200.', p: 'Take a postcard. It may be good news.', d: 'Nothing to pay and nothing to do. Enjoy it.', r: 'Nobody sleeps on this one, so it is straight to bed.', b: 'Only a visit, unless you were sent here. Then you stay until you roll a double, have a coffee for 50, or try a second time.' };
    function deed(i) {
      sheet('gt-deed', SPOT[i].name, (d) => {
        if (!d) return null; const q = SPOT[i], city = i >= 15 && i <= 30 ? 'Los Angeles' : 'London'; if (!sale(i)) return [head(i, city), pic(i, 128), h('p', {}, WHAT[q.k] || 'Costs ' + q.price + ', every time.'), h('div', { class: 'gm-lay-acts' }, close1())];
        const w = own(d, i), n = floors(d, i), low = pawned(d, i), all = w && full(d, i, w), cost = FLOOR[q.set], mineIt = w === me && !d.w, air = q.k === 'a', np = w ? ports(d, w).length : 0, rows = air ? [['One airport', 25, np === 1], ['Two', 50, np === 2], ['Three', 100, np === 3], ['All four', 200, np === 4]] : [['Rent', RENT[i][0], w && !all], ['With the whole set', RENT[i][0] * 2, all && !n], ...[1, 2, 3, 4].map((f) => [cap1(num(f)) + (f > 1 ? ' floors' : ' floor'), RENT[i][f], n === f])];
        const acts = []; let why = ''; if (mineIt) {
          if (canUp(d, i, me)) acts.push(big('Build for ' + cost, () => step({ k: 'up', i, f: n }))); if (canDown(d, i, me)) acts.push(big('Sell a floor for ' + cost / 2, () => step({ k: 'down', i, f: n }), 'ghost')); if (canLift(d, i, me)) acts.push(big('Pay back ' + back(i), () => step({ k: 'lift', i }))); if (canLoan(d, i, me)) acts.push(big('Borrow ' + loan(i), () => step({ k: 'loan', i }), 'ghost'));
          if (!air && !canUp(d, i, me)) { const m2 = mates(i), lowest = m2.find((x) => floors(d, x) < n); why = low ? 'No rent until you pay back ' + back(i) + '.' : !all ? 'You can build here once the whole set is yours.' : n === TOP ? 'As tall as it gets.' : m2.some((x) => pawned(d, x)) ? 'Pay back what you borrowed on this set first.' : lowest != null ? 'Build at ' + SPOT[lowest].name + ' first, so the set grows evenly.' : d.c[me] < cost ? 'The next floor costs ' + cost + '.' : ''; } else if (low) why = 'No rent until you pay back ' + back(i) + '.';
        }
        if (w && !d.w && (air || bare(d, i))) acts.push(big(w === me ? 'Offer a swap' : 'Ask for it', () => swap(w === me ? { g: [i], t: [], x: 0 } : { g: [], t: [i], x: 0 }), 'ghost'));
        return [head(i, city + (w ? '. ' + (w === me ? 'Yours' : nm() + '’s') : '. ' + q.price + ' to buy')), h('div', { class: 'gt-two' }, h('div', {}, pic(i, 112), h('ul', { class: 'gt-mates', 'aria-label': air ? 'Airports' : 'The set' }, mates(i).map((x) => h('li', { class: x === i ? 'on' : '' }, dot(own(d, x)), SPOT[x].name, h('span', { class: 'gt-sr' }, own(d, x) ? (own(d, x) === me ? ', yours' : ', ' + nm() + '’s') : ', free'))))), h('dl', { class: 'gt-rent' + (low ? ' low' : '') }, rows.map(([a, b, on]) => h('div', { class: on ? 'on' : '' }, h('dt', {}, a), h('dd', {}, cash(b)))))), why ? h('p', {}, why) : low && w !== me ? h('p', {}, 'Borrowed on, so no rent for now.') : !air && !w ? h('p', {}, 'A floor costs ' + cost + '.') : null, h('div', { class: 'gm-lay-acts' }, acts, close1())];
      });
    }
    const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    function places() {
      sheet('gt-all', 'All places', (d) => {
        if (!d) return null; const side = (r) => { const l = [...Array(32).keys()].filter((i) => own(d, i) === r).sort((a, b) => (SPOT[a].k === 'a') - (SPOT[b].k === 'a') || a - b); return h('section', { class: r }, h('div', { class: 'gt-who' }, face(r), h('b', {}, r === me ? 'You' : nm()), h('small', {}, l.length ? num(l.length) + (l.length > 1 ? ' places' : ' place') : 'no places yet', ', worth ' + cash(worth(d, r)), d.k[r] ? ', ' + (d.k[r] > 1 ? num(d.k[r]) + ' flasks' : 'a flask') + ' of coffee' : '')), l.length ? h('div', { class: 'gt-chips' }, l.map((i) => { const n = floors(d, i); return chip(i, d, () => deed(i), null, r === me && !d.w && canUp(d, i, me) ? (n ? 'Room for more' : 'Ready to build') : ''); })) : null); };
        return [h('h3', {}, 'All places'), h('p', {}, (d.w ? 'The game is over.' : rounds(d)) + ' ' + cap1(num([...Array(32).keys()].filter((i) => sale(i) && !own(d, i)).length)) + ' still free.'), side(me), side(them), h('div', { class: 'gm-lay-acts' }, !d.w && tradable(d, me).length + tradable(d, them).length ? big('Offer a swap', () => swap()) : null, d.h.length ? big('What happened', () => past(), 'ghost') : null, close1(), !d.w && d.e ? A.sure('Give up', 'Give up? Tap again', () => { L.shut(); const e = now(); if (e && !e.w) step({ k: 'quit' }); }) : null)];
      });
    }
    function past() { sheet('gt-past', 'What happened', (d) => (!d ? null : [h('h3', {}, 'What happened'), h('ul', {}, d.h.slice().reverse().map((e) => { const [a, b] = tale(e, me), r = e[1] || e[5]; return h('li', { class: r }, face(r), h('span', {}, h('b', {}, a), b ? h('small', {}, b) : null)); })), h('div', { class: 'gm-lay-acts' }, big('Back', () => places(), 'ghost'), close1())])); }

    // ----- swaps -----
    const tradable = (d, r) => [...Array(32).keys()].filter((i) => own(d, i) === r && (SPOT[i].k === 'a' || bare(d, i))), sets = (d, r) => SETS.filter((l) => l.every((i) => own(d, i) === r)).length;
    function swap(start) {
      const f = start || { g: [], t: [], x: 0 }; let send1 = null, line = null; sheet('gt-swap', 'Offer a swap', (d) => {
        if (!d || d.w) return null; const col = (r, l, t) => { const all = tradable(d, r); f[l] = f[l].filter((i) => all.includes(i)); return h('section', { class: r }, h('h4', {}, face(r), t), all.length ? h('div', { class: 'gt-chips' }, all.map((i) => { const c = chip(i, d, () => { f[l] = f[l].includes(i) ? f[l].filter((j) => j !== i) : f[l].concat(i); build(); }, f[l].includes(i)); return c; })) : h('p', {}, 'Nothing to swap.')); };
        f.x = clamp(f.x, -d.c[them], d.c[me]); line = h('p', { class: 'gt-sum', 'aria-live': 'polite' }); send1 = big('Send the offer', () => { const e = now(), ok = step({ k: 'offer', on: e.of ? e.of.i : '', f: { i: window.BesideUs.newId(), g: f.g, t: f.t, x: f.x } }); if (ok) { buzz(15); L.shut(); } else build(); }); const out = [h('h3', {}, 'Offer a swap'), h('div', { class: 'gt-cols' }, col(me, 'g', 'You give'), col(them, 't', 'You get')), h('div', { class: 'gt-low' }, slide(-d.c[them], d.c[me], f.x, 10, 'Money on top', (v) => (v ? (v > 0 ? 'You add ' : nm() + ' adds ') + cash(Math.abs(v)) : 'No money'), (v) => { f.x = v; sums(d); }), line, h('div', { class: 'gm-lay-acts' }, close1('Not now'), send1))]; sums(d); return out;
      });
      function sums(d) { const v = (l) => l.reduce((a, i) => a + (pawned(d, i) ? loan(i) : SPOT[i].price), 0), a = v(f.g) + Math.max(0, f.x), b = v(f.t) + Math.max(0, -f.x), ok = (f.g.length || f.x > 0) && (f.t.length || f.x < 0); send1.disabled = !ok; line.textContent = ok ? 'You give ' + cash(a) + ' worth and get ' + cash(b) + '.' : 'Pick what you give and what you get.'; }
    }
    function offers() {
      sheet('gt-offer', 'A swap', (d) => {
        const f = d && !d.w && d.of; if (!f) return null; const mineIt = f.b === me, get = mineIt ? f.t : f.g, give = mineIt ? f.g : f.t, gx = mineIt ? -f.x : f.x, can = canPay(d, f), x = act(d, { k: 'take', i: f.i, by: other(f.b), id: d.id }) || d, a = sets(x, me) - sets(d, me), b = sets(x, them) - sets(d, them);
        const pile = (r, t, l, m) => h('section', { class: r }, h('h4', {}, t), h('div', { class: 'gt-chips' }, l.map((i) => chip(i, d, () => peek(i))), m > 0 ? h('span', { class: 'gt-chip gt-cash' }, h('i', { class: 'gt-coin' }), h('span', {}, h('b', {}, cash(m)))) : null, !l.length && !(m > 0) ? h('p', {}, 'Nothing') : null)); const peek = (i) => deed(i);
        return [h('h3', {}, mineIt ? 'Your offer' : nm() + ' offers a swap'), h('div', { class: 'gt-cols' }, pile(me, 'You get', get, gx), pile(them, 'You give', give, -gx)), h('p', {}, [a > 0 ? 'You would have a whole set.' : a < 0 ? 'You would break up a set.' : '', b > 0 ? nm() + ' would have a whole set.' : '', !can ? (f.x > 0) === mineIt ? 'You don’t have the money for it now.' : nm() + ' doesn’t have the money for it now.' : ''].filter(Boolean).join(' ') || (mineIt ? 'Waiting for an answer.' : 'Take it, or say what you would like instead.')),
          h('div', { class: 'gm-lay-acts' }, mineIt ? [close1(), big('Take it back', () => { L.shut(); step({ k: 'no', i: f.i }); }, 'ghost')] : [can ? big('Take it', () => { L.shut(); step({ k: 'take', i: f.i }); }) : null, big('Change it', () => swap({ g: f.t.slice(), t: f.g.slice(), x: -f.x }), 'ghost'), big('No thanks', () => { L.shut(); step({ k: 'no', i: f.i }); }, 'ghost')])];
      });
    }

    // ----- a new game: how long it goes on -----
    const LEN = [[12, '12 rounds'], [20, '20 rounds'], [0, 'To the end']]; function lens() { const w = h('div', { class: 'gt-len', role: 'group', 'aria-label': 'How long' }); const p = () => fill(w, ...LEN.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(v === lenPick), onclick: (e) => { lenPick = v; const i = [...w.children].indexOf(e.currentTarget); p(); w.children[i].focus({ preventScroll: true }); } }, l))); p(); return w; }
    const intro = () => h('div', { class: 'gt-intro' }, lens(), h('small', { class: 'gt-hint' }, 'To the end: until one of you is broke.'));
    function up() {
      const d = now(), none = F.start(d, intro); bar.hidden = none; F.el.classList.toggle('fresh', none); if (none) { if (S !== BLANK) { S = BLANK; settle(); } hideDice(); spot.hidden = true; tray(null); L.shut(); fx.wake(); return; }
      if (anim) return; if (S === BLANK || S.id !== d.id) { const s = store.get(KEY); S = s && s.id === d.id && s.e <= d.e && s.p && s.c && s.j && typeof s.o === 'string' && typeof s.b === 'string' ? s : d.e <= 1 && !d.w && S.id !== d.id ? { ...BLANK, id: d.id, p: { host: 0, guest: 0 }, c: { host: START, guest: START }, j: { host: 0, guest: 0 } } : snap(d); settle(); turnTo = d.w ? me : d.t; if (W) lookAt(S.p[turnTo], true); }
      if (S.e === d.e && S.o === d.o && S.b === d.b) render(d); else run();
    }
    const ro = window.ResizeObserver ? new ResizeObserver(size) : null; if (ro) ro.observe(F.board); const shade = () => { if (alive) { light(); fx.wake(); } }; const off = window.BesideLook && window.BesideLook.on(shade); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!alive) return; for (const i in cache) cache[i].sig = null; fx.wake(); });
    return { el: F.el, up, size, met: up, wake(on) { if (on && alive) { light(); fx.wake(); } }, close() { alive = false; for (const f of [...naps]) f(); for (const t of tweens.slice()) { clearTimeout(t.late); t.done(); } fx.stop(); if (ro) ro.disconnect(); if (off) off(); }, key(e) {
      if (e.key === 'Escape') return L.shut(); if (L.on() || document.activeElement !== cv) return false; const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (m) { arrow(...m); return true; } if (e.key === 'Enter' || e.key === ' ') { if (anim) hurry(); else deed(cur); return true; } return false;
    } };
  };
})();
