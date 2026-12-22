/* Games: the ten they play together, at home and while they are on a call. us.js keeps and locks every game, so each
   one is still there a day later, on every device; this file holds the rules, draws the boards and keeps the scores.
   Asked for on 21 Dec 2026: "give us the ability to play games like this and other together ... whilst we're on call like
   snapchat games, make sure everything has memory". No sound anywhere in here: it would crackle in a call on an iPhone.

   How a move travels. A game is one saved value ("game:chess"). A move is a small step ({ k, by, at, ... }); each game's
   act(value, step) gives the next value, or null when the step no longer fits (played already, or the other was quicker).
   A step shows at once, waits in a line on this device until it is saved, and is built again on the newest value each
   time it is tried, so a dropped line, a double tap or two people at once never lose or bend a game. */
(() => {
  'use strict';
  if (window.BesideGames) return;
  const U = window.BesideUs, T = window.BesideTalk;
  if (!U || !T) return;
  const { h, sheet, closeSheet } = T.ui;
  const ROLES = ['host', 'guest'], other = (r) => (r === 'host' ? 'guest' : 'host'), isRole = (r) => r === 'host' || r === 'guest';
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), isObj = (d) => !!d && typeof d === 'object' && !Array.isArray(d), isNum = (v) => typeof v === 'number' && isFinite(v);
  const G = {}; // the games, by id: { name, how, ok(d), act(d, step), over(d), turn(d), news(d), view(c) }

  // ---------- four in a row (the value is the one the house already keeps and draws) ----------
  const Four = {
    wins(b, p) { const at = (x, y) => (x >= 0 && x < 7 && y >= 0 && y < 6 ? b[x + y * 7] : ''); for (let y = 0; y < 6; y++) for (let x = 0; x < 7; x++) if (at(x, y) === p) for (const [a, c] of [[1, 0], [0, 1], [1, 1], [1, -1]]) if ([1, 2, 3].every((i) => at(x + a * i, y + c * i) === p)) return [0, 1, 2, 3].map((i) => x + a * i + (y + c * i) * 7); return null; },
    ch: (r) => (r === 'host' ? 'h' : 'g'), empty: '.'.repeat(42),
    drop(b, c) { let y = 0; while (y < 6 && b[c + y * 7] !== '.') y++; return y; },
  };
  const hash = (s) => { let x = 5381; for (let i = 0; i < s.length; i++) x = ((x * 33) ^ s.charCodeAt(i)) >>> 0; return x.toString(36); };
  G.four = {
    name: 'Four in a row', how: 'Drop your discs. Four in a line wins: across, up or on a slant.',
    ok: (d) => isObj(d) && typeof d.b === 'string' && /^[.hg]{42}$/.test(d.b) && isRole(d.t) && isNum(d.n) && (!d.w || isRole(d.w) || d.w === 'draw'),
    id: (d) => d.id || 'f' + hash(d.b + JSON.stringify(d.s || 0)),
    act(d, o) {
      const s = { host: 0, guest: 0, ...((d && d.s) || {}) };
      if (o.k === 'new') { if ((d ? this.id(d) : '') !== o.from) return null; return { b: Four.empty, t: o.first, n: 0, s, id: o.id }; }
      if (!d || d.w || o.id !== this.id(d) || d.t !== o.by) return null;
      if (o.k === 'quit') { const w = other(o.by); return { ...d, w, quit: 1, s: { ...s, [w]: (s[w] || 0) + 1 } }; }
      if (o.k !== 'go' || o.n !== d.n || !(o.c >= 0 && o.c < 7)) return null;
      const y = Four.drop(d.b, o.c); if (y === 6) return null;
      const i = o.c + y * 7, b = d.b.slice(0, i) + Four.ch(o.by) + d.b.slice(i + 1), w = Four.wins(b, Four.ch(o.by)) ? o.by : b.includes('.') ? '' : 'draw';
      return { b, t: w ? o.by : other(o.by), n: d.n + 1, last: i, w, s: w === o.by ? { ...s, [w]: (s[w] || 0) + 1 } : s, id: o.id };
    },
    over: (d) => (d.w ? { w: d.w } : null), turn: (d) => (d.w ? '' : d.t), began: (d) => d.n > 0,
  };

  // ---------- chess: every rule, on a plain board of 64 (a8 is 0, h1 is 63) ----------
  const Chess = (() => {
    const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';
    const N = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]], B = [[1, 1], [1, -1], [-1, 1], [-1, -1]], RK = [[1, 0], [-1, 0], [0, 1], [0, -1]], K = B.concat(RK);
    const col = (p) => (p ? (p < 'a' ? 'w' : 'b') : ''), sq = (i) => 'abcdefgh'[i % 8] + (8 - (i >> 3)), un = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
    function from(fen) {
      const [rows, t, c, e, half] = fen.split(' '), b = [];
      for (const ch of rows) if (/\d/.test(ch)) for (let i = 0; i < +ch; i++) b.push(''); else if (ch !== '/') b.push(ch);
      return { b, t: t || 'w', c: c === '-' || !c ? '' : c, e: e && e !== '-' ? un(e) : -1, half: +half || 0 };
    }
    function hit(b, i, by) { // is square i attacked by that side
      const x = i % 8, y = i >> 3, at = (a, c) => (a >= 0 && a < 8 && c >= 0 && c < 8 ? b[a + c * 8] : ''), P = (l) => (by === 'w' ? l.toUpperCase() : l);
      const d = by === 'w' ? 1 : -1; if (at(x - 1, y + d) === P('p') || at(x + 1, y + d) === P('p')) return true;
      for (const [a, c] of N) if (at(x + a, y + c) === P('n')) return true;
      for (const [a, c] of K) if (at(x + a, y + c) === P('k')) return true;
      for (const [set, l] of [[B, 'b'], [RK, 'r']]) for (const [a, c] of set) for (let k = 1; k < 8; k++) { const X = x + a * k, Y = y + c * k; if (X < 0 || X > 7 || Y < 0 || Y > 7) break; const p = b[X + Y * 8]; if (!p) continue; if (p === P(l) || p === P('q')) return true; break; }
      return false;
    }
    const king = (s, t) => s.b.indexOf(t === 'w' ? 'K' : 'k'), check = (s, t) => hit(s.b, king(s, t || s.t), (t || s.t) === 'w' ? 'b' : 'w');
    function step(s, m) { // the position after a move
      const b = s.b.slice(), p = b[m.f], w = s.t === 'w', low = p.toLowerCase(); let c = s.c, e = -1;
      if (low === 'p' && m.t === s.e) b[m.t + (w ? 8 : -8)] = '';
      if (low === 'p' && Math.abs(m.t - m.f) === 16) e = (m.t + m.f) / 2;
      if (low === 'k') { if (m.t - m.f === 2) { b[m.f + 1] = b[m.f + 3]; b[m.f + 3] = ''; } if (m.f - m.t === 2) { b[m.f - 1] = b[m.f - 4]; b[m.f - 4] = ''; } c = c.replace(w ? /[KQ]/g : /[kq]/g, ''); }
      for (const [i, r] of [[63, 'K'], [56, 'Q'], [7, 'k'], [0, 'q']]) if (m.f === i || m.t === i) c = c.replace(r, '');
      const half = low === 'p' || s.b[m.t] ? 0 : s.half + 1;
      b[m.t] = m.p ? (w ? m.p.toUpperCase() : m.p) : p; b[m.f] = '';
      return { b, t: w ? 'b' : 'w', c, e, half };
    }
    function moves(s) { // the legal ones
      const out = [], { b, t } = s, w = t === 'w', foe = w ? 'b' : 'w';
      const add = (f, to) => { const p = b[f].toLowerCase(), last = to < 8 || to > 55; for (const q of p === 'p' && last ? ['q', 'r', 'b', 'n'] : ['']) out.push(q ? { f, t: to, p: q } : { f, t: to }); };
      for (let i = 0; i < 64; i++) {
        const p = b[i]; if (!p || col(p) !== t) continue; const x = i % 8, y = i >> 3, low = p.toLowerCase();
        if (low === 'p') {
          const d = w ? -8 : 8, home = w ? 6 : 1;
          if (!b[i + d]) { add(i, i + d); if (y === home && !b[i + d * 2]) add(i, i + d * 2); }
          for (const a of [-1, 1]) { const X = x + a, to = i + d + a; if (X < 0 || X > 7) continue; if ((b[to] && col(b[to]) === foe) || to === s.e) add(i, to); }
        } else {
          const set = low === 'n' ? N : low === 'b' ? B : low === 'r' ? RK : K, far = low === 'n' || low === 'k' ? 1 : 7;
          for (const [a, c] of set) for (let k = 1; k <= far; k++) { const X = x + a * k, Y = y + c * k; if (X < 0 || X > 7 || Y < 0 || Y > 7) break; const to = X + Y * 8; if (!b[to]) { add(i, to); continue; } if (col(b[to]) === foe) add(i, to); break; }
          if (low === 'k' && i === (w ? 60 : 4) && !hit(b, i, foe)) {
            if (s.c.includes(w ? 'K' : 'k') && !b[i + 1] && !b[i + 2] && b[i + 3] === (w ? 'R' : 'r') && !hit(b, i + 1, foe)) add(i, i + 2);
            if (s.c.includes(w ? 'Q' : 'q') && !b[i - 1] && !b[i - 2] && !b[i - 3] && b[i - 4] === (w ? 'R' : 'r') && !hit(b, i - 1, foe)) add(i, i - 2);
          }
        }
      }
      return out.filter((m) => !check(step(s, m), t));
    }
    const say = (m) => sq(m.f) + sq(m.t) + (m.p || '');
    // The same position for the three-times rule: who moves, what may castle, and a pawn only if it can really be taken.
    const key = (s, ms) => s.b.map((p) => p || '.').join('') + s.t + s.c + (s.e >= 0 && ms.some((m) => m.t === s.e && s.b[m.f].toLowerCase() === 'p') ? s.e : '');
    function thin(b) { // too little left for anyone to win
      const men = b.map((p, i) => [p, i]).filter(([p]) => p && p.toLowerCase() !== 'k'); if (!men.length) return true; if (men.some(([p]) => /[pqr]/i.test(p))) return false;
      if (men.length === 1) return true; return men.every(([p]) => /b/i.test(p)) && new Set(men.map(([, i]) => (i % 8 + (i >> 3)) % 2)).size === 1;
    }
    const memo = new Map();
    function play(list) { // "e2e4 e7e5": where it stands now, or null when a move in it isn't legal
      if (memo.has(list)) return memo.get(list);
      let s = from(START), ms = moves(s), last = null, done = null; const seen = {}, gone = []; seen[key(s, ms)] = 1;
      const all = list ? list.split(' ') : [];
      for (let n = 0; n < all.length; n++) {
        const m = !done && ms.find((q) => say(q) === all[n]); if (!m) { memo.set(list, null); return null; }
        const took = s.b[m.t] || (s.b[m.f].toLowerCase() === 'p' && m.t === s.e ? (s.t === 'w' ? 'p' : 'P') : ''); if (took) gone.push(took);
        last = m; s = step(s, m); ms = moves(s); const k = key(s, ms); seen[k] = (seen[k] || 0) + 1;
        done = !ms.length ? (check(s) ? 'mate' : 'stale') : seen[k] >= 3 ? 'three' : s.half >= 100 ? 'fifty' : thin(s.b) ? 'thin' : null;
      }
      const out = { s, moves: ms, last, done, gone, n: all.length, check: check(s) };
      if (memo.size > 60) memo.clear(); memo.set(list, out); return out;
    }
    const perft = (s, d) => (d ? moves(s).reduce((n, m) => n + perft(step(s, m), d - 1), 0) : 1);
    return { from, step, moves, say, play, perft, col, sq, un, check, king, START };
  })();
  const DRAWN = { stale: 'No legal move left', three: 'The same position three times', fifty: 'Fifty moves with nothing taken', thin: 'Too few pieces left to win' };
  G.chess = {
    name: 'Chess', how: 'All the usual rules. Tap a piece to see where it can go.',
    ok: (d) => isObj(d) && typeof d.id === 'string' && isRole(d.white) && typeof d.m === 'string' && d.m.length < 20000 && (!d.w || isRole(d.w) || d.w === 'draw') && !!Chess.play(d.m),
    turn(d) { return d.w ? '' : Chess.play(d.m).s.t === 'w' ? d.white : other(d.white); },
    act(d, o) {
      if (o.k === 'new') return (d ? d.id : '') === o.from ? { v: 1, id: o.id, white: o.first, m: '', w: '' } : null;
      if (!d || d.w || o.id !== d.id) return null;
      if (o.k === 'quit') return { ...d, w: other(o.by), quit: 1 };
      const p = Chess.play(d.m); if (o.k !== 'go' || o.n !== p.n || this.turn(d) !== o.by) return null;
      const m = (d.m ? d.m + ' ' : '') + o.m, q = Chess.play(m); if (!q) return null;
      return { ...d, m, w: q.done === 'mate' ? o.by : q.done ? 'draw' : '' };
    },
    over: (d) => (d.w ? { w: d.w } : null), began: (d) => !!d.m,
  };

  // ---------- pool: the table (100 by 200, seen from above), the balls and how they roll ----------
  // Only plus, minus, times, divide and square roots, in steps of a fixed length: every phone and computer works out
  // the very same shot, so what the other one watches is what was played. The saved table still has the last word.
  const Pool = (() => {
    const W = 100, L = 200, r = 2.7, D = r * 2, H = 1 / 480, SLIDE = 150, ROLL = 11, DRAG = .16, BALL = .955, RAIL = .76, GRIP = .86;
    const C = 8.3, M = 6.7, J = 4.6, pockets = [[-1.9, -1.9, 6], [W + 1.9, -1.9, 6], [-4.7, L / 2, 5.5], [W + 4.7, L / 2, 5.5], [-1.9, L + 1.9, 6], [W + 1.9, L + 1.9, 6]];
    // The cushions: six straight ones, each with its two cut ends that lead into the pockets.
    const rails = [
      [[C - 3.5, -J], [C, 0], [W - C, 0], [W - C + 3.5, -J]], [[C - 3.5, L + J], [C, L], [W - C, L], [W - C + 3.5, L + J]],
      [[-J, C - 3.5], [0, C], [0, L / 2 - M], [-J, L / 2 - M + 1.7]], [[-J, L / 2 + M - 1.7], [0, L / 2 + M], [0, L - C], [-J, L - C + 3.5]],
      [[W + J, C - 3.5], [W, C], [W, L / 2 - M], [W + J, L / 2 - M + 1.7]], [[W + J, L / 2 + M - 1.7], [W, L / 2 + M], [W, L - C], [W + J, L - C + 3.5]],
    ];
    const walls = []; rails.forEach((q) => { for (let i = 0; i < 3; i++) { const [a, b] = [q[i], q[i + 1]], x = b[0] - a[0], y = b[1] - a[1]; walls.push([a[0], a[1], x, y, x * x + y * y]); } });
    const sq = Math.sqrt, r3 = (v) => Math.round(v * 1000) / 1000;
    const copy = (b) => b.map((q) => (q ? [q[0], q[1]] : 0));
    function rack(rnd) { // the cue ball, then the fifteen: the black in the middle, one of each kind at the back corners
      const a = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      const s = a.splice(a.findIndex((n) => n < 8), 1)[0], t = a.splice(a.findIndex((n) => n > 8), 1)[0], b = Array(16).fill(0); let k = 0; b[0] = [W / 2, 150];
      for (let row = 0; row < 5; row++) for (let c = 0; c <= row; c++) { const n = row === 2 && c === 1 ? 8 : row === 4 && c === 0 ? s : row === 4 && c === 4 ? t : a[k++]; b[n] = [r3(W / 2 + (c - row / 2) * (D + .05) + (rnd() - .5) * .03), r3(50 - row * (D + .05) * .8661 + (rnd() - .5) * .03)]; }
      return b;
    }
    // One shot being played. step() moves it on by H seconds; the table comes to rest when still is true.
    function shot(b, d, speed) {
      const n = b.length, x = new Float64Array(n), y = new Float64Array(n), u = new Float64Array(n), v = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n), on = [], S = { x, y, on, first: 0, potted: [], falls: [], rails: 0, t: 0, still: false, knocks: 0 };
      for (let i = 0; i < n; i++) { on[i] = !!b[i]; if (b[i]) { x[i] = b[i][0]; y[i] = b[i][1]; } }
      u[0] = d[0] * speed; v[0] = d[1] * speed; // struck in the middle: it slides, then rolls (p and q: how fast it is turning)
      const drop = (i, k) => { on[i] = false; S.potted.push(i); S.falls.push({ i, k, t: S.t }); u[i] = v[i] = p[i] = q[i] = 0; };
      S.energy = () => { let e = 0; for (let i = 0; i < n; i++) if (on[i]) e += (u[i] * u[i] + v[i] * v[i]) / 2 + (p[i] * p[i] + q[i] * q[i]) / 5; return e; };
      S.speed = (i) => sq(u[i] * u[i] + v[i] * v[i]);
      S.step = () => {
        if (S.still) return; S.t += H; let moving = false;
        for (let i = 0; i < n; i++) {
          if (!on[i]) continue; let a = u[i] - p[i], c = v[i] - q[i]; const slip = sq(a * a + c * c), sp = sq(u[i] * u[i] + v[i] * v[i]); if (!sp && !slip) continue;
          if (slip > SLIDE * H * 3.5) { const k = SLIDE * H / slip; u[i] -= a * k; v[i] -= c * k; p[i] += 2.5 * a * k; q[i] += 2.5 * c * k; }
          else { if (slip) { u[i] = (5 * u[i] + 2 * p[i]) / 7; v[i] = (5 * v[i] + 2 * q[i]) / 7; } const w = sq(u[i] * u[i] + v[i] * v[i]), k = w > 0 ? 1 - (ROLL + DRAG * w) * H / w : 0; if (k <= 0 || w < .7) u[i] = v[i] = 0; else { u[i] *= k; v[i] *= k; } p[i] = u[i]; q[i] = v[i]; }
          if (u[i] || v[i] || p[i] || q[i]) { moving = true; x[i] += u[i] * H; y[i] += v[i] * H; }
        }
        for (let i = 0; i < n; i++) if (on[i]) for (let j = i + 1; j < n; j++) {
          if (!on[j]) continue; let a = x[j] - x[i]; if (a > D || a < -D) continue; let c = y[j] - y[i]; if (c > D || c < -D) continue; const dd = a * a + c * c; if (dd >= D * D || !dd) continue;
          const du = u[j] - u[i], dv = v[j] - v[i], dot = a * du + c * dv;
          if (dot < 0) { // back to the moment they touched, knock, and on again
            const ss = du * du + dv * dv; let t = (dot + sq(Math.max(0, dot * dot - ss * (dd - D * D)))) / ss; t = t < 0 ? 0 : t > H ? H : t;
            x[i] -= u[i] * t; y[i] -= v[i] * t; x[j] -= u[j] * t; y[j] -= v[j] * t; a = x[j] - x[i]; c = y[j] - y[i]; const m = sq(a * a + c * c), nx = a / m, ny = c / m, k = (du * nx + dv * ny) * (1 + BALL) / 2;
            u[i] += k * nx; v[i] += k * ny; u[j] -= k * nx; v[j] -= k * ny; x[i] += u[i] * t; y[i] += v[i] * t; x[j] += u[j] * t; y[j] += v[j] * t; S.knocks++; moving = true;
            if (i === 0 && !S.first) S.first = j;
          } else { const m = sq(dd), k = (D - m) / 2 / m; x[i] -= a * k; y[i] -= c * k; x[j] += a * k; y[j] += c * k; }
        }
        for (let i = 0; i < n; i++) {
          if (!on[i] || (x[i] > D && x[i] < W - D && y[i] > D && y[i] < L - D)) continue;
          let gone = false; for (let k = 0; k < 6; k++) { const a = x[i] - pockets[k][0], c = y[i] - pockets[k][1]; if (a * a + c * c < pockets[k][2] * pockets[k][2]) { drop(i, k); gone = true; break; } } if (gone) continue;
          for (const s of walls) {
            const a = x[i] - s[0], c = y[i] - s[1]; let t = (a * s[2] + c * s[3]) / s[4]; t = t < 0 ? 0 : t > 1 ? 1 : t; const nx = a - s[2] * t, ny = c - s[3] * t, m2 = nx * nx + ny * ny; if (m2 >= r * r || !m2) continue;
            const m = sq(m2), ax = nx / m, ay = ny / m, vn = u[i] * ax + v[i] * ay; x[i] += ax * (r - m); y[i] += ay * (r - m); if (vn >= 0) continue;
            const tx = u[i] - vn * ax, ty = v[i] - vn * ay; u[i] = tx * GRIP - vn * RAIL * ax; v[i] = ty * GRIP - vn * RAIL * ay; p[i] = u[i]; q[i] = v[i]; if (S.first) S.rails++;
          }
          if (x[i] < -9 || x[i] > W + 9 || y[i] < -9 || y[i] > L + 9) { let k = 0, best = 1e9; pockets.forEach((o, z) => { const m = (o[0] - x[i]) ** 2 + (o[1] - y[i]) ** 2; if (m < best) { best = m; k = z; } }); drop(i, k); }
        }
        if (!moving || S.t > 40) S.still = true;
      };
      S.table = () => on.map((o, i) => (o ? [r3(x[i]), r3(y[i])] : 0));
      return S;
    }
    const speedOf = (pw) => 26 + 640 * pw * sq(pw) + 60 * pw; // how far the cue is pulled back (0 to 1)
    const memo = new Map();
    function run(b, d, pw) { const k = JSON.stringify([b, d, pw]); if (memo.has(k)) return memo.get(k); const s = shot(b, d, speedOf(pw)); while (!s.still) s.step(); const out = { b: s.table(), first: s.first, potted: s.potted, t: s.t, rails: s.rails }; if (memo.size > 30) memo.clear(); memo.set(k, out); return out; }
    const free = (b, x, y, but) => x >= r && x <= W - r && y >= r && y <= L - r && b.every((q, i) => !q || i === but || (q[0] - x) ** 2 + (q[1] - y) ** 2 >= D * D - .02);
    function spot(b, x, y, but) { for (let k = 0; k < 400; k++) { const a = k * 2.4, m = Math.sqrt(k) * 1.4, X = r3(clamp(x + Math.cos(a) * m, r, W - r)), Y = r3(clamp(y + Math.sin(a) * m, r, L - r)); if (free(b, X, Y, but)) return [X, Y]; } return [x, y]; } // the nearest free place
    function sight(b, d) { // where the cue ball goes first: the ball it meets, or a cushion
      const [x, y] = b[0]; let t = 1e9, hit = 0;
      for (let i = 1; i < 16; i++) if (b[i]) { const a = b[i][0] - x, c = b[i][1] - y, along = a * d[0] + c * d[1], off = a * a + c * c - along * along; if (along <= 0 || off >= D * D) continue; const k = along - sq(D * D - off); if (k < t) { t = Math.max(0, k); hit = i; } }
      const wall = Math.min(d[0] > 0 ? (W - r - x) / d[0] : d[0] < 0 ? (r - x) / d[0] : 1e9, d[1] > 0 ? (L - r - y) / d[1] : d[1] < 0 ? (r - y) / d[1] : 1e9);
      if (wall < t) return { x: x + d[0] * wall, y: y + d[1] * wall, hit: 0 };
      const gx = x + d[0] * t, gy = y + d[1] * t, nx = (b[hit][0] - gx) / D, ny = (b[hit][1] - gy) / D, k = d[0] * nx + d[1] * ny; return { x: gx, y: gy, hit, n: [nx, ny], full: k, off: [d[0] - k * nx, d[1] - k * ny] };
    }
    const kind = (n) => (n > 0 && n < 8 ? 's' : n > 8 ? 't' : ''), left = (b, k) => b.reduce((n, q, i) => n + (q && kind(i) === k ? 1 : 0), 0);
    return { W, L, r, H, pockets, rails, rack, shot, run, speedOf, free, spot, sight, kind, left, copy, r3 };
  })();
  const KIND = { s: 'solids', t: 'stripes' };
  G.pool = {
    name: 'Pool', how: 'Pot all your solids or stripes, then the black. Drag to aim, pull the cue back, let go.',
    ok: (d) => isObj(d) && typeof d.id === 'string' && isRole(d.t) && isNum(d.n) && isObj(d.g) && ROLES.every((r) => /^[st]?$/.test(d.g[r])) && Array.isArray(d.b) && d.b.length === 16 && d.b.every((q, i) => (q ? Array.isArray(q) && q.length === 2 && q.every(isNum) && Math.abs(q[0]) < 120 && Math.abs(q[1]) < 220 : i > 0 || d.hand || d.w)) && (!d.w || isRole(d.w)) && Array.isArray(d.h),
    turn: (d) => (d.w ? '' : d.t), over: (d) => (d.w ? { w: d.w } : null), began: (d) => d.n > 0,
    aims(d, by) { const k = d.g[by]; return !k ? '' : Pool.left(d.b, k) ? k : '8'; }, // what that one has to hit first
    act(d, o) {
      if (o.k === 'new') return (d ? d.id : '') === o.from ? { v: 1, id: o.id, t: o.first, b: o.b, g: { host: '', guest: '' }, hand: 1, brk: 1, n: 0, w: '', h: [] } : null;
      if (!d || d.w || o.id !== d.id) return null; const by = o.by, foe = other(by);
      if (o.k === 'quit') return { ...d, w: foe, how: 'quit' };
      if (o.k !== 'go' || d.t !== by || o.n !== d.n) return null;
      const b = Pool.copy(d.b); if (d.hand && o.c) { if (!Pool.free(b, o.c[0], o.c[1], 0) || (d.brk && o.c[1] < 150)) return null; b[0] = o.c; } if (!b[0]) return null;
      const m = Pool.run(b, o.d, o.p), out = Pool.copy(m.b), balls = m.potted.filter((i) => i), aim = this.aims(d, by), g = { ...d.g };
      const foul = m.potted.includes(0) ? 'in' : !m.first ? 'none' : (aim === '8' ? m.first !== 8 : aim ? Pool.kind(m.first) !== aim : m.first === 8 && !d.brk) ? 'wrong' : '';
      let w = '', how = '', set = 0; if (!out[8]) { if (d.brk) out[8] = Pool.spot(out, 50, 50, 8); else { how = foul === 'in' ? 'white' : foul || aim !== '8' ? 'early' : 'black'; w = how === 'black' ? by : foe; } }
      if (!w && !g.host && !d.brk && !foul && balls.some((i) => i !== 8)) { const k = Pool.kind(balls.find((i) => i !== 8)); g[by] = k; g[foe] = k === 's' ? 't' : 's'; set = 1; }
      const stay = !foul && balls.some((i) => (g[by] ? Pool.kind(i) === g[by] : i !== 8)), h = d.h.filter((q) => isObj(q) && q.n > d.n - 11).concat({ n: d.n + 1, by, b, d: o.d, p: o.p }).slice(-9);
      return { ...d, b: out, g, t: w ? by : stay ? by : foe, hand: foul ? 1 : 0, brk: 0, n: d.n + 1, w, how, foul, by, set, stay: stay ? 1 : 0, got: balls, h };
    },
  };

  // ---------- draw and guess: four drawings, two each; a right guess is a point ----------
  const THINGS = 'apple,anchor,aeroplane,ant,backpack,balloon,banana,bath,beach,bear,bed,bee,bell,bicycle,bird,birthday cake,boat,book,boot,bottle,bow tie,bowl,box,bread,bridge,broom,bucket,bus,butterfly,button,cactus,camera,campfire,candle,car,carrot,castle,cat,caterpillar,chair,cheese,cherries,chicken,chimney,clock,cloud,coat,coffee,compass,cookie,cow,crab,crown,cup,curtains,dinosaur,diving,dog,dolphin,door,dragon,dragonfly,dress,drum,duck,ear,earring,egg,elephant,envelope,eye,feather,fence,fire engine,fireworks,fish,fishing,flag,flower,football,fork,fox,fridge,frog,garden,ghost,giraffe,glasses,glove,goat,grapes,guitar,hair dryer,hamburger,hammer,hammock,hand,hat,headphones,heart,hedgehog,helicopter,honey,horse,hot dog,house,ice cream,igloo,island,jam,jellyfish,juggling,kangaroo,kettle,key,kite,knee,ladder,ladybird,lamp,laptop,leaf,lemon,lighthouse,lightning,lion,lipstick,lobster,magnet,map,mermaid,mirror,monkey,moon,mountain,mouse,mushroom,necklace,nest,nose,octopus,onion,orange,owl,palm tree,pancakes,panda,parachute,parrot,peach,pear,pencil,penguin,piano,picnic,pig,pillow,pineapple,pirate,pizza,plane ticket,plant,popcorn,present,pumpkin,puzzle,queen,rabbit,rain,rainbow,ring,river,robot,rocket,roller skate,rose,sandcastle,sandwich,scarf,scissors,seal,shark,sheep,shell,shoe,shower,skateboard,skeleton,sleeping,slide,snail,snake,snowman,sock,sofa,spider,spoon,squirrel,stairs,star,strawberry,submarine,suitcase,sun,sunglasses,surfing,swan,swing,sword,teapot,teddy bear,telescope,television,tent,tiger,toast,toaster,tomato,toothbrush,tornado,tractor,traffic light,train,treasure,tree,trophy,trumpet,turtle,umbrella,unicorn,vase,volcano,waffle,wand,watch,watering can,waterfall,watermelon,wedding,whale,wheel,windmill,window,wizard,yoga,zebra,zip'.split(',');
  const bare = (s) => String(s || '').toLowerCase().normalize('NFKD').trim().replace(/^(a|an|the)\s+/, '').replace(/[^a-z]/g, '');
  function near(a, b) { // one letter out, or two swapped
    if (Math.abs(a.length - b.length) > 1 || a.length < 4) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; let j = 0; while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    const x = a.length - i - j, y = b.length - i - j; return (x <= 1 && y <= 1) || (x === 2 && y === 2 && a[i] === b[i + 1] && a[i + 1] === b[i]);
  }
  const Draw = {
    ROUNDS: 4, SECS: 80, MAX: 6200, things: THINGS,
    by: (d, n) => (n % 2 ? other(d.a) : d.a),
    right: (x, word) => { const a = bare(x), b = bare(word); return a === b || a === b + 's' || a + 's' === b || (b.length > 5 && a === b.replace(/y$/, 'ies')); },
    close: (x, word) => near(bare(x), bare(word)),
    pick3(used, rnd) { const u = new Set(used), l = THINGS.map((w, i) => i).filter((i) => !u.has(i)), out = []; while (out.length < 3 && l.length) out.push(l.splice(Math.floor(rnd() * l.length), 1)[0]); return out; },
    points(d) { const p = { host: 0, guest: 0 }, ms = { host: 0, guest: 0 }; d.r.forEach((q, n) => { if (q.done && q.ok) { const g = other(Draw.by(d, n)); p[g]++; ms[g] += q.ms || 0; } }); return { p, ms }; },
  };
  G.draw = {
    name: 'Draw and guess', how: 'One draws, the other guesses. 80 seconds each time, two drawings each.',
    ok: (d) => isObj(d) && typeof d.id === 'string' && isRole(d.a) && Array.isArray(d.u) && Array.isArray(d.r) && d.r.length <= Draw.ROUNDS && d.r.every((q) => isObj(q) && typeof q.x === 'string' && isNum(q.at) && (q.s == null || typeof q.s === 'string')),
    // where it stands: the round being played, who draws, and what it waits for: pick, draw or guess
    at(d) { const n = d.r.length && !d.r[d.r.length - 1].done ? d.r.length - 1 : d.r.length, q = d.r[n]; return { n, by: Draw.by(d, n), st: !q ? 'pick' : q.s == null ? 'draw' : 'guess', q }; },
    turn(d) { if (d.w) return ''; const a = this.at(d); return a.st === 'guess' ? other(a.by) : a.by; },
    act(d, o) {
      if (o.k === 'new') return (d ? d.id : '') === o.from ? { v: 1, id: o.id, a: o.first, r: [], u: ((d && d.u) || []).slice(-150), w: '' } : null;
      if (!d || o.id !== d.id) return null;
      if (o.k === 'drawn') { const q = d.r[o.n]; if (!q || q.s != null || Draw.by(d, o.n) !== o.by) return null; return { ...d, r: d.r.map((x, i) => (i === o.n ? { ...x, s: String(o.s).slice(0, Draw.MAX) } : x)) }; }
      if (d.w) return null; const a = this.at(d); if (o.n !== a.n) return null;
      if (o.k === 'again') return a.st === 'draw' && a.by === o.by && isNum(o.at) && o.at > a.q.at ? { ...d, r: d.r.map((x, i) => (i === o.n ? { ...x, at: o.at } : x)) } : null;
      if (o.k === 'pick') return a.st === 'pick' && a.by === o.by && THINGS[o.x] ? { ...d, u: d.u.concat(o.u || o.x), r: d.r.concat({ x: THINGS[o.x], at: o.at }) } : null;
      if (o.k !== 'got' && o.k !== 'miss') return null; if (!a.q || a.by === o.by) return null;
      const r = d.r.map((x, i) => (i === o.n ? { ...x, done: 1, ok: o.k === 'got' ? 1 : 0, ms: o.ms || 0, c: o.c || 0 } : x)), e = { ...d, r };
      if (r.length < Draw.ROUNDS) return e; const { p, ms } = Draw.points(e);
      e.w = p.host !== p.guest ? (p.host > p.guest ? 'host' : 'guest') : p.host && ms.host !== ms.guest ? (ms.host < ms.guest ? 'host' : 'guest') : 'draw'; return e;
    },
    over: (d) => (d.w ? { w: d.w } : null), began: (d) => d.r.length > 0,
  };

  // ---------- secret word: five letters for the other, six tries, both at the same time ----------
  const FIVES = 'apple,beach,berry,bloom,bread,brush,candy,chair,charm,cheer,chess,cloud,coast,cocoa,cream,crisp,crown,dance,diner,dough,dream,dress,eager,earth,elbow,fairy,feast,field,flame,float,flour,fresh,frost,fruit,giant,glass,globe,glove,grape,grass,green,happy,heart,honey,horse,hotel,house,jelly,juice,kayak,kitty,laugh,lemon,light,lunch,magic,mango,maple,melon,merry,mocha,money,month,music,night,noble,ocean,olive,onion,orbit,panda,paper,party,pasta,peach,pearl,piano,pilot,pizza,plant,plate,pluck,polka,quilt,quick,radio,river,robin,royal,salad,salsa,scarf,shine,shirt,skate,sleep,smile,snack,snowy,solar,spice,spoon,squid,stage,stamp,storm,story,sugar,sunny,sweet,swirl,table,tango,teddy,tiger,toast,torch,tower,train,treat,tulip,vivid,waltz,water,whale,wheat,witty,world,yacht,young,zebra'.split(',');
  const Word = {
    TRIES: 6, fives: FIVES, good: (x) => /^[a-z]{5}$/.test(x),
    mark(g, word) { const out = Array(5).fill('-'), rest = []; for (let i = 0; i < 5; i++) if (g[i] === word[i]) out[i] = 'g'; else rest.push(word[i]); for (let i = 0; i < 5; i++) if (out[i] === '-') { const k = rest.indexOf(g[i]); if (k >= 0) { out[i] = 'a'; rest.splice(k, 1); } } return out.join(''); },
    solved: (d, r) => d.g[r].includes(d.x[other(r)]) && !!d.x[other(r)], done: (d, r) => Word.solved(d, r) || d.g[r].length >= 6,
  };
  G.word = {
    name: 'Secret word', how: 'Set a five letter word for each other. Six tries to find it. Fewest tries wins.',
    ok: (d) => isObj(d) && typeof d.id === 'string' && isObj(d.x) && isObj(d.g) && ROLES.every((r) => (d.x[r] === '' || Word.good(d.x[r])) && Array.isArray(d.g[r]) && d.g[r].length <= 6 && d.g[r].every(Word.good)),
    act(d, o) {
      if (o.k === 'new') return (d ? d.id : '') === o.from ? { v: 1, id: o.id, x: { host: '', guest: '' }, g: { host: [], guest: [] }, w: '' } : null;
      if (!d || d.w || o.id !== d.id) return null; const by = o.by, foe = other(by);
      if (o.k === 'set') return !d.x[by] && Word.good(o.x) ? { ...d, x: { ...d.x, [by]: o.x } } : null;
      if (o.k !== 'try' || !d.x[by] || !d.x[foe] || !Word.good(o.x) || Word.done(d, by) || o.n !== d.g[by].length) return null;
      const e = { ...d, g: { ...d.g, [by]: d.g[by].concat(o.x) } }; if (!Word.done(e, by) || !Word.done(e, foe)) return e;
      const s = (r) => (Word.solved(e, r) ? e.g[r].length : 9), a = s('host'), b = s('guest'); e.w = a === b ? 'draw' : a < b ? 'host' : 'guest'; return e;
    },
    waits(d, r) { return d.w ? '' : !d.x[r] ? 'set' : !d.x[other(r)] || Word.done(d, r) ? 'them' : 'guess'; },
    over: (d) => (d.w ? { w: d.w } : null), began: (d) => !!(d.x.host || d.x.guest),
  };

  // ---------- same mind: ten questions, answered apart, then compared ----------
  // @h and @g are the two names, so both of them read the very same answers.
  const ASKS = `A free Sunday|Stay in bed late|Out before nine
First thing in the morning|Tea|Coffee|Just water
The best way to wake up|Sunlight|Music|Breakfast smells
Toast needs|Butter|Jam|Avocado|Nothing else
Eggs|Fried|Scrambled|Boiled
A rainy evening|A film and a blanket|A walk in it
The best seat on a plane|Window|Aisle
Holiday mornings|Up for the sunrise|Asleep until ten
Pack a suitcase|The week before|The hour before
On holiday|A plan for every day|See what happens
The next trip|Beach|Mountains|A big city|A quiet village
Getting there|By train|By plane|By car
A long drive needs|Snacks|The right songs|Good talk
Who is in charge of the map|@h|@g
Who would get lost with a map|@h|@g
Who packs too much|@h|@g
Who falls asleep first in a film|@h|@g
Who says sorry first|@h|@g
Who tells the better story|@h|@g
Who laughs at their own jokes|@h|@g
Who would win a cooking show|@h|@g
Who burns the toast|@h|@g
Who steals the chips|@h|@g
Who takes longer to get ready|@h|@g
Who is more likely to adopt a stray cat|@h|@g
Who cries first at a wedding|@h|@g
Who would last longer with no phone|@h|@g
Who is the better dancer|@h|@g
Who sings louder in the car|@h|@g
Who keeps a secret better|@h|@g
Who ruins a surprise|@h|@g
Who would survive on a desert island|@h|@g
Who picks the film|@h|@g
Who falls for a trick first|@h|@g
Who is more stubborn|@h|@g
Who gets cold first|@h|@g
Who takes the bigger half of the blanket|@h|@g
Who is the better driver|@h|@g
Who would talk to a stranger on a train|@h|@g
Who remembers dates better|@h|@g
Who sends more messages in a day|@h|@g
Who would eat the last slice without asking|@h|@g
Who would befriend the neighbours first|@h|@g
Who gives the better hug|@h|@g|A tie
Pizza topping|Just cheese|Mushrooms|Pepperoni|Pineapple
Pineapple on a pizza|Yes please|Never
Chips with|Ketchup|Mayonnaise|Salt and vinegar|Curry sauce
Pasta shape|Spaghetti|Penne|Something silly
Spice level|Mild|Medium|Make me cry
Dinner tonight|Cook together|Order in|Go out
Sweet or salty|Sweet|Salty|Both at once
Popcorn|Sweet|Salted|Half and half
Ice cream|In a cone|In a tub
The best flavour|Chocolate|Vanilla|Pistachio|Strawberry
Pudding at a restaurant|One each|One to share, two spoons
Cake|The icing|The sponge
Cheese night|Yes, with everything|Just a little
The best breakfast|Pancakes|A full fry up|Fruit and yoghurt
Late night snack|Cereal|Toast|Leftovers|Chocolate
Washing up|Straight away|In the morning
The washing up falls to|@h|@g|Whoever didn’t cook
Making the bed|Every day|When guests come
Clothes at bedtime|Folded|The chair
The room at night|Window open|Window shut
Sleeping|Total dark|A little light
Pillows|One|Two|All of them
Blankets|One big one|One each
Alarm|One and up|Five, ten minutes apart
Shower|Morning|Night
Bath or shower|Bath|Shower
Our first pet|A dog|A cat|Something unusual
A dog called|A human name|A food name
The house needs|A big kitchen|A big sofa|A big garden
Home would have|Lots of plants|Lots of books|Lots of lamps
Walls|White|Colour
Living by|The sea|The city|The woods
The best room|Kitchen|Living room|Bedroom
Sofa side|Left|Right|The middle
Fairy lights|All year|Only in December
Tidy or cosy|Tidy|Cosy
A party|First to arrive|Last to leave
At a party|Dance|Talk in the kitchen
A quiet night or a loud one|Quiet|Loud
Birthdays|A big party|A small dinner|Pretend it isn’t happening
Presents|One big one|Lots of little ones
A present should be|Useful|Silly|Handmade
Cards|Long and soppy|Short and funny
Surprises|Love them|Warn me first
Film night|Comedy|Thriller|Romance|Animation
Scary films|Yes|From behind a cushion|No thank you
Subtitles|Always on|Off
Watching a series|One a week|All in one weekend
Books|Paper|On a screen|Read to me
A song for the kitchen|Something old|Something loud|Something slow
At a concert|Right at the front|A seat, please
Karaoke|Sing alone|A duet|Hold the coats
Dancing|Fast|Slow
A board game|Play to win|Play for fun
Losing a game|Laugh|Ask for a rematch
Sport together|Tennis|Swimming|Watching it
A walk|With a destination|With no plan
Weather|Hot sun|Crisp and cold|A good storm
Season|Spring|Summer|Autumn|Winter
Snow day|Snowball fight|Hot chocolate by the window
Sunrise or sunset|Sunrise|Sunset
Stars or city lights|Stars|City lights
At the beach|In the sea|Under the umbrella
The pool|Jump in|One toe at a time
A museum|Read every sign|Straight to the café
Photos|Pose|Catch us laughing
Photo of us|On the wall|On the phone
A call|Camera on|Just voices
Long message|Type it|Voice note
Good news|Ring at once|Save it for tonight
Bad day cure|A hug|Food|A long talk|Quiet
When one of us is ill|Soup|Films|Sleep
Making up after a row|A joke|A long talk|Tea
Feeling shy|Hide it|Say so
Holding hands|Fingers crossed over|Palm in palm
Hugs|Long and quiet|Quick and often
The best seat on the sofa|The corner|The middle|Any, if you are in it
The airport hello|Run|Walk slowly and smile
First thing to do when we meet|Eat|Sleep|Just sit together
A day together|Out all day|In all day
Dressing up|Any excuse|Only if I must
Socks|Matching|Whatever is clean
Winter must|A big scarf|Warm gloves|A silly hat
Shoes at home|Off at the door|Slippers|Barefoot
A superpower|Fly|Stop time|Be in two places
Time travel|The past|The future
One wish|More time|More travel|More sleep
Win a holiday|Go tomorrow|Wait for the perfect week
Found some money in a coat|Save it|Dinner for two
Learn together|A language|An instrument|To cook something hard
A class together|Pottery|Dancing|Painting
Plants|They thrive|They try
Shopping|A list|See what looks good
A menu|Decide in a second|Read it twice
Ordering food|The usual|Something new
Who tries a strange new food first|@h|@g|Both at once
A queue|Join it|Come back later
Running late|Send a message|Run faster
Lift or stairs|Lift|Stairs
Tea goes|Milk in first|Milk in last|No milk
Biscuit with tea|Dunk it|Never dunk
The last biscuit|Split it|Leave it for the other
Crusts|Best part|Leave them
Our song should be|Slow|Happy|Older than us
A tattoo|Yes, tiny|No, never
The front seat|Choose the songs|Fall asleep
A robot for the house|Cooks|Cleans|Folds the washing
A year from now|More plants|More trips|More Sundays
The best sound|Rain on a window|A laugh in the next room|The kettle
The best smell|Fresh bread|Rain|Clean sheets
A perfect date|Dinner|A long walk|Something new
Say it with|Words|Food|Flowers
Growing old|By the sea|Near our families|Somewhere with good bread`.split('\n').map((l) => l.split('|'));
  const Same = {
    asks: ASKS, N: 10,
    pick10(used, rnd) { let u = new Set(used), l = ASKS.map((q, i) => i).filter((i) => !u.has(i)); if (l.length < 10) { l = ASKS.map((q, i) => i); used = []; } const names = (i) => ASKS[i][1] === '@h', out = []; let who = 0; for (let g = 0; out.length < 10 && l.length && g < 2000; g++) { const i = l.splice(Math.floor(rnd() * l.length), 1)[0]; if (names(i) && who >= 3) { if (l.some((x) => !names(x))) { l.push(i); continue; } } if (names(i)) who++; out.push(i); } return { q: out, u: used.concat(out) }; }, // at most three about who does what
    hits: (d) => d.q.reduce((n, q, i) => n + (d.a.host[i] === d.a.guest[i] ? 1 : 0), 0),
  };
  G.same = {
    name: 'Same mind', how: 'Ten quick questions each, answered in private. Then see how often you match.',
    ok: (d) => isObj(d) && typeof d.id === 'string' && Array.isArray(d.q) && d.q.length === 10 && d.q.every((i) => ASKS[i]) && isObj(d.a) && ROLES.every((r) => /^[0-3]{0,10}$/.test(d.a[r])) && Array.isArray(d.u),
    act(d, o) {
      if (o.k === 'new') return (d ? d.id : '') === o.from ? { v: 1, id: o.id, q: o.q, u: o.u, a: { host: '', guest: '' } } : null;
      if (!d || o.id !== d.id || o.k !== 'ans' || d.a[o.by].length !== o.n || !(o.x >= 0 && o.x < ASKS[d.q[o.n]].length - 1)) return null;
      return { ...d, a: { ...d.a, [o.by]: d.a[o.by] + o.x } };
    },
    over: (d) => (d.a.host.length === 10 && d.a.guest.length === 10 ? { w: '', p: Same.hits(d) * 10 } : null),
    began: (d) => !!(d.a.host || d.a.guest),
  };

  // ---------- table tennis: both there at once, first to seven; each point is saved, so the score waits for them ----------
  G.tennis = {
    name: 'Table tennis', how: 'Slide your bat to meet the ball. Swipe as you hit to aim. First to seven.', live: true,
    ok: (d) => isObj(d) && typeof d.id === 'string' && isRole(d.a) && isObj(d.s) && ROLES.every((r) => Number.isInteger(d.s[r]) && d.s[r] >= 0 && d.s[r] < 8),
    n: (d) => d.s.host + d.s.guest, serves(d) { return (this.n(d) >> 1) % 2 ? other(d.a) : d.a; },
    act(d, o) {
      if (o.k === 'new') return (d ? d.id : '') === o.from ? { v: 1, id: o.id, a: o.first, s: { host: 0, guest: 0 }, w: '' } : null;
      if (!d || d.w || o.id !== d.id) return null; if (o.k !== 'pt' || o.n !== this.n(d) || !isRole(o.to)) return null;
      const s = { ...d.s, [o.to]: d.s[o.to] + 1 }; return { ...d, s, w: s[o.to] >= 7 ? o.to : '' };
    },
    over: (d) => (d.w ? { w: d.w } : null), began(d) { return this.n(d) > 0; }, turn: () => '',
  };

  // ---------- the bigger games: only what the cards, the news and the scores need; the rest is in a file of its own ----------
  // file: opened the first time the game is wanted (need). It adds act, the board (views) and, if it likes, first(d): what a new game starts with.
  const whole = (v, a, b) => Number.isInteger(v) && v >= a && v <= b, each = (o, f) => isObj(o) && ROLES.every((r) => f(o[r])), light = { over: (d) => (d.w ? { w: d.w } : null), turn: (d) => (d.w ? '' : d.t) };
  G.quiz = {
    ...light, file: 'quiz', name: 'Six windows', how: 'A right answer lights a window of your house. Light all six, then one last question opens the door.',
    ok: (d) => isObj(d) && typeof d.id === 'string' && isRole(d.t) && isRole(d.a) && whole(d.n, 0, 1e6) && ['roll', 'pick', 'ask', 'last'].includes(d.s) && each(d.p, (i) => whole(i, 0, 19)) && each(d.l, (i) => whole(i, 0, 63)) && each(d.c, Array.isArray) && Array.isArray(d.h) && d.h.every(Array.isArray) && typeof d.u === 'string' && (d.s === 'ask' ? isObj(d.q) && whole(d.q.i, 0, 1e5) && whole(d.q.s, 0, 5) && whole(d.q.z, 0, 23) : true) && (!d.w || isRole(d.w)),
    began: (d) => d.n > 0, words: (d) => (d.t === me && d.s === 'ask' ? 'A question waits' : ''),
  };
  G.who = {
    ...light, file: 'who', name: 'Who is it', how: 'Ask about the other one’s person, turn down everyone it can’t be, and guess who is left.',
    ok: (d) => isObj(d) && typeof d.id === 'string' && isRole(d.t) && isRole(d.a) && each(d.p, (i) => whole(i, 0, 23)) && each(d.x, (i) => whole(i, 0, 99)) && each(d.f, (i) => whole(i, 0, 0xffffff)) && Array.isArray(d.l) && d.l.every(Array.isArray) && (!d.q || (isObj(d.q) && typeof d.q.x === 'string' && isRole(d.q.b))) && (!d.w || isRole(d.w)),
    began: (d) => !!(d.l.length || d.q), words: (d) => (d.q && d.t === me ? 'Yes or no?' : ''),
  };

  G.town = {
    ...light, file: 'town', name: 'Two cities', how: 'Buy places in London and Los Angeles, build them up and collect the rent. The richest one wins.',
    ok: (d) => isObj(d) && typeof d.id === 'string' && [d.t, d.a, d.g].every(isRole) && whole(d.n, 0, 1e6) && whole(d.len, 0, 99) && whole(d.rn, 1, 1e5) && ['roll', 'buy', 'bid', 'fly', 'owe'].includes(d.s) && each(d.p, (i) => whole(i, 0, 31)) && each(d.c, (i) => whole(i, 0, 1e7)) && each(d.j, (i) => whole(i, 0, 2)) && each(d.k, (i) => whole(i, 0, 99)) && /^[.hg]{32}$/.test(d.o) && /^[0-4m]{32}$/.test(d.b) && Array.isArray(d.r) && whole(d.db, 0, 3) && whole(d.u, 0, 2 ** 30) && whole(d.e, 0, 1e7) && Array.isArray(d.h) && d.h.every(Array.isArray)
      && (d.s === 'bid' ? isObj(d.q) && whole(d.q.x, 0, 1e7) : d.s === 'owe' ? isObj(d.q) && whole(d.q.m, 1, 1e7) : true) && (!d.of || (isObj(d.of) && isRole(d.of.b) && typeof d.of.i === 'string' && [d.of.g, d.of.t].every((l) => Array.isArray(l) && l.every((i) => whole(i, 0, 31))) && Number.isInteger(d.of.x))) && (!d.w || isRole(d.w) || d.w === 'draw'),
    began: (d) => d.e > 0, asks: (d, r) => !d.w && !!d.of && d.of.b !== r, // asks: something waits for r even when it is not their go
    words(d) { return this.asks(d, me) ? 'An offer waits' : d.t !== me ? '' : d.s === 'bid' ? 'Name your price' : d.s === 'owe' ? 'Money to find' : ''; },
  };

  // ---------- our games: every result, the running scores ----------
  const IDS = ['four', 'pool', 'chess', 'draw', 'word', 'same', 'tennis', 'who', 'quiz', 'town'], KEEP = 60;
  const zero = () => ({ host: 0, guest: 0, draw: 0, n: 0, best: 0, last: 0 });
  G.log = {
    ok: (d) => isObj(d) && Array.isArray(d.r) && isObj(d.s) && isObj(d.l),
    act(d, o) { // { g, i: which game, w, p }
      if (o.k !== 'add') return null; d = d || { v: 1, r: [], s: {}, l: {} };
      if (d.l[o.g] === o.i || d.r.some((q) => isObj(q) && q.i === o.i && q.g === o.g)) return null;
      const s = { ...zero(), ...(d.s[o.g] || {}) }; s.n++; if (o.w) s[o.w] = (s[o.w] || 0) + 1; if (o.p != null) { s.last = o.p; s.best = Math.max(s.best, o.p); }
      return { ...d, r: [{ g: o.g, i: o.i, w: o.w || '', at: o.at, ...(o.p != null ? { p: o.p } : {}) }].concat(d.r).slice(0, KEEP), s: { ...d.s, [o.g]: s }, l: { ...d.l, [o.g]: o.i } };
    },
  };
  function runOf(list) { // how many the same one has won in a row, newest first
    let w = '', n = 0; for (const q of list) { if (!isRole(q.w)) continue; if (!w) w = q.w; if (q.w !== w) break; n++; } return { w, n };
  }

  // ---------- keeping: what is saved, what is still on its way, and the line between the two ----------
  let O = null, me = 'host', them = 'guest', V = null; // V: what is open now
  const store = { get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
  const key = (id) => 'game:' + id, raw = (id) => U.things[key(id)], known = new WeakMap(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  function saved(id) { const d = raw(id) && raw(id).d; if (!isObj(d)) return null; if (!known.has(d)) { let ok = false; try { ok = !!G[id].ok(d); } catch (e) { /* not a game this page knows: it counts as none */ } known.set(d, ok); } return known.get(d) ? d : null; }
  const idOf = (id, d) => (!d ? '' : G[id].id ? G[id].id(d) : d.id), over = (id, d) => (d ? G[id].over(d) : null);
  let line = {}; const busy = {}, again = {}, held = {}; // steps waiting to be saved, by game
  const lineAt = () => 'beside.play.' + O.room() + '.' + me, keepLine = () => store.set(lineAt(), line);
  const apply = (id, d, o) => { if (!G[id].act) return null; try { return G[id].act(d, o); } catch (e) { console.error(e); return null; } };
  // A bigger game's own file and its looks, fetched once; asked for again after a failure.
  const from = document.currentScript ? document.currentScript.src : '', coming = {};
  function need(id) {
    if (!G[id].file || G[id].act) return Promise.resolve(); if (coming[id]) return coming[id];
    const get = (tag, end) => new Promise((ok, no) => { const el = document.createElement(tag), u = from.replace(/games\.js/, 'games-' + G[id].file + end); if (tag === 'link') { el.rel = 'stylesheet'; el.href = u; } else el.src = u; el.onload = ok; el.onerror = () => { el.remove(); no(new Error('not here')); }; document.head.append(el); });
    return (coming[id] = Promise.all([get('link', '.css'), get('script', '.js')]).then(() => G[id].ready).then(() => { if (!G[id].act) throw new Error('not whole'); changed(id); }).catch((e) => { coming[id] = null; throw e; }));
  }
  function now(id) { let d = saved(id); for (const o of line[id] || []) d = apply(id, d, o) || d; return d; } // as this screen shows it
  function send(id, o, tell) { // one step, by me
    const step = { ...o, by: me, at: U.now() }; if (id !== 'log' && !apply(id, now(id), step)) return false;
    if (tell) step.tell = tell; (line[id] = line[id] || []).push(step); keepLine(); if (o.k === 'new' && V && V.id === id && !withMe(id)) iAm(1); changed(id); flush(id); return true;
  }
  async function flush(id) {
    if (busy[id] || !O || !(line[id] || []).length) return; busy[id] = true; clearTimeout(again[id]); let slow = 0;
    try {
      await need(id);
      for (let o; (o = (line[id] || [])[0]);) {
        const t = raw(id); if (t && t.shut) throw new Error('locked');
        const { tell, ...step } = o, next = apply(id, saved(id), step), done = () => { line[id].shift(); keepLine(); };
        if (!next) { done(); changed(id); continue; } // it is in already, or the other was quicker
        if (await U.thing(key(id), next, { was: t ? t.e : 0, tell: tell && !O.inCall() && !withMe(id) ? tell : '' })) { held[id] = false; done(); changed(id); slow = 0; }
        else { if (++slow > 6) { U.look(); throw new Error('late'); } await wait(40 + Math.random() * 140 * slow); }
      }
    } catch (e) {
      if (e && e.status && e.status !== 429 && e.status !== 403 && e.status < 500) { line[id].shift(); keepLine(); O.note(e.message); changed(id); } // the server will never take it
      held[id] = true; again[id] = setTimeout(() => flush(id), e && e.status === 429 ? 9000 : 3500); if (V && V.view && V.view.up) V.view.up();
    } finally { busy[id] = false; }
  }
  const stuck = (id) => !!(line[id] || []).length && (!U.live || !!held[id]);
  // Every finished game goes into Our games once, whoever's device sees it first (the one who ended it goes first).
  let settleT = 0;
  function settle() { clearTimeout(settleT); if (!O || !U.loaded) return; let later = false; for (const id of IDS) { const d = saved(id), e = over(id, d); if (!e) continue; const i = idOf(id, d), L = saved('log'); if ((L && L.l[id] === i) || (line.log || []).some((o) => o.g === id && o.i === i)) continue; const t = raw(id); if (t.by !== me && U.now() - t.at < 6000) { later = true; continue; } send('log', { k: 'add', g: id, i, w: e.w, p: e.p }); } if (later) settleT = setTimeout(settle, 6200); }
  function score(id) { const L = now('log'), s = { ...zero(), ...((L && L.s[id]) || {}) }, d = id === 'four' && now('four'), e = over(id, now(id)); // four in a row has always kept its own
    if (e && e.w && L && L.l[id] !== idOf(id, now(id))) { s[e.w]++; } else if (e && e.w && !L) s[e.w]++; if (d && d.s) for (const r of ROLES) s[r] = Math.max(s[r], d.s[r] || 0); return s; }
  const seenAt = () => 'beside.play.seen.' + O.room() + '.' + me; let seen = {};
  const sawEnd = (id, d) => { const i = idOf(id, d); if (seen[id] === i) return false; seen[id] = i; store.set(seenAt(), seen); O.changed(); return true; };

  // ---------- who is here, and at which game ----------
  const dev = U.newId().slice(0, 6); let theirs = { g: null, at: 0 }, hereT = 0, askT = 0, askedAt = 0; const asked = {};
  let tail = Promise.resolve(), deaf = 0; const live = (o) => (tail = tail.then(() => U.do('play', o)).catch(() => false)), withMe = (id) => !!U.here[them] && U.here[them] > 0 && theirs.g === id && U.now() - theirs.at < 50000;
  let askSoon = 0;
  function iAm(why, q) { clearInterval(hereT); if (why === 1) askedAt = U.now(); live({ t: 'at', g: V ? V.id : null, n: why === 1 || (why === 2 && V && U.now() - askedAt < 15000) ? 1 : 0, q: q ? 1 : 0, v: dev }); if (V) hereT = setInterval(() => { if (document.visibilityState === 'visible') live({ t: 'at', g: V && V.id, v: dev }); }, 20000); }
  U.on('do', (role, k, d) => {
    if (!O || role !== them || k !== 'play') return; if (!isObj(d)) { if (U.now() - deaf > 3000) { deaf = U.now(); U.look(); setTimeout(() => live({ t: 'at', g: V && V.id, q: 1, v: dev }), 900); } return; } // locked with a key that is still on its way: fetch it, then ask again
    if (d.t === 'at') {
      const was = theirs.g; theirs = { g: typeof d.g === 'string' ? d.g : null, at: U.now() }; if (d.q) iAm(2);
      if (d.n && G[d.g] && d.g !== 'log') { if (V && V.id === d.g) iAm(); else ask(d.g); } else if (askEl && theirs.g !== askEl.id) unask();
      if (V && was !== theirs.g && V.view && V.view.met) V.view.met();
    } else if (V && V.view && V.view.hear) V.view.hear(d);
  }).on('who', () => { if (!U.here[them]) { theirs = { g: null, at: 0 }; unask(); } if (V && V.view && V.view.met) V.view.met(); })
    .on('live', () => { if (!O || !U.live) return; IDS.concat('log').forEach(flush); if (V) live({ t: 'at', g: V.id, q: 1, v: dev }); })
    .on('things', (ks) => { if (!O) return; const mine = [...new Set(ks.filter((k) => k.startsWith('game:')).map((k) => k.slice(5)))].filter((k) => G[k]); if (!mine.length) return; mine.forEach(changed); settle(); })
    .on('loaded', () => { if (!O) return; IDS.concat('log').forEach(flush); settle(); O.changed(); if (V && V.view.up) V.view.up(); });
  document.addEventListener('visibilitychange', () => { if (V && document.visibilityState === 'visible') live({ t: 'at', g: V.id, q: 1, v: dev }); if (V && V.view && V.view.wake) V.view.wake(document.visibilityState === 'visible'); });

  // "Someone wants to play Pool", and one tap to join.
  let askEl = null; function unask() { clearTimeout(askT); if (!askEl) return; const e = askEl.el; askEl = null; e.classList.add('going'); setTimeout(() => e.remove(), 200); }
  function ask(id) {
    if (document.visibilityState !== 'visible' || (V && V.id === id) || U.now() - (asked[id] || 0) < 20000) return; asked[id] = U.now(); unask(); const call = O.inCall();
    const el = h('div', { class: 'gm-ask' + (call ? ' dark' : ''), role: 'alert' }, h('span', { class: 'gm-ask-art', html: art(id) }), h('p', {}, h('b', {}, O.them()), ' wants to play ', h('b', {}, G[id].name)), h('button', { type: 'button', class: 'btn sm primary', onclick: () => { unask(); open(id); } }, 'Join'), h('button', { type: 'button', class: 'gm-x', 'aria-label': 'Not now', onclick: unask }, ic('x', 18)));
    if (document.pointerLockElement) document.exitPointerLock(); (call && O.stage() ? O.stage() : document.body).append(el); askEl = { el, id }; buzz(20); askT = setTimeout(unask, call ? 30000 : 14000);
  }

  // ---------- small pieces the boards share ----------
  const P = { // drawn for the games in the app's own hand: 24 grid, round ends
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>', back: '<path d="M14.5 6l-6 6 6 6"/>', cup: '<path d="M8 4.5h8v5.2a4 4 0 0 1-8 0zM8 6H5.2v1.4A2.8 2.8 0 0 0 8 10.2M16 6h2.8v1.4a2.8 2.8 0 0 1-2.8 2.8M12 13.7v3.4M8.8 19.5h6.4M10 17.1h4"/>', undo: '<path d="M8.5 5.5 4.5 9.5l4 4M4.5 9.5h9a5 5 0 0 1 0 10H9"/>', bin: '<path d="M4.8 7h14.4M9.5 7V5.4A1.4 1.4 0 0 1 10.9 4h2.2a1.4 1.4 0 0 1 1.4 1.4V7M6.6 7l.8 11a2 2 0 0 0 2 1.9h5.2a2 2 0 0 0 2-1.9l.8-11"/>', rub: '<path d="M9 19.5h10.5M5 14.6l8.3-8.4a2 2 0 0 1 2.8 0l2.9 2.9a2 2 0 0 1 0 2.8L11.4 19.5H8.6L5 15.9a1 1 0 0 1 0-1.3zM9.3 10.3l5.6 5.6"/>', del: '<path d="M9 6h9.5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5.5-6zM11.5 9.8l4.4 4.4M15.9 9.8l-4.4 4.4"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', list: '<path d="M9 7h10M9 12h10M9 17h7M5 7h.01M5 12h.01M5 17h.01"/>', dice: '<rect x="4.5" y="4.5" width="15" height="15" rx="4"/><circle cx="9" cy="9" r="1.1" fill="currentColor"/><circle cx="15" cy="15" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/>',
  };
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((x) => x != null && x !== false));
  const svgEl = (s) => { const t = document.createElement('template'); t.innerHTML = s; return t.content.firstElementChild; };
  const ic = (n, s) => svgEl('<svg width="' + (s || 22) + '" height="' + (s || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + P[n] + '</svg>');
  const calm = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches);
  const buzz = (p) => { if (navigator.vibrate) try { navigator.vibrate(p); } catch (e) { /* not here */ } };
  const name = (r) => (r === me ? 'You' : O.them()), whose = (r) => (r === me ? 'Your turn' : O.them() + '’s turn'), num = (n) => ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] || String(n), cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const face = (r) => h('span', { class: 'gm-face', 'aria-hidden': 'true', html: window.BesideFigures ? window.BesideFigures.figure(r === 'host' ? 'mo' : 'semal', { pose: 'head', label: '' }) : '' });
  const big = (label, fn, cls) => h('button', { type: 'button', class: 'btn sm ' + (cls || 'primary'), onclick: fn }, label);
  // A button that asks once more before it does something that can't be taken back.
  function sure(label, asks, fn) { let t = 0; const b = h('button', { type: 'button', class: 'btn sm ghost gm-quiet', onclick: () => { if (t) { clearTimeout(t); t = 0; b.textContent = label; b.classList.remove('sure'); return fn(); } b.textContent = asks; b.classList.add('sure'); t = setTimeout(() => { t = 0; b.textContent = label; b.classList.remove('sure'); }, 3500); } }, label); return b; }
  // Paper bits in the winner's colour. It stops by itself and never plays when motion is turned down.
  const TINT = { host: ['#D9A033', '#F6C96A', '#FFE7B5'], guest: ['#C0392B', '#EE7F70', '#FFD3CB'], draw: ['#D9A033', '#C0392B', '#8FA6E8'] };
  function confetti(w, n) {
    if (calm() || !V || document.visibilityState !== 'visible') return; const c = h('canvas', { class: 'gm-bits', 'aria-hidden': 'true' }), k = Math.min(2, devicePixelRatio || 1), R = V.root, W = R.clientWidth, H = R.clientHeight; c.width = W * k; c.height = H * k; R.append(c);
    const g = c.getContext('2d'); if (!g) return c.remove(); g.scale(k, k); const col = TINT[w] || TINT.draw, b = Array.from({ length: n || 90 }, (_, i) => ({ x: W * (i % 2 ? .12 : .88), y: H * .62, u: (i % 2 ? 1 : -1) * (60 + Math.random() * W * .75), v: -H * (.7 + Math.random() * .75), s: 5 + Math.random() * 6, a: Math.random() * 6, w: (Math.random() - .5) * 9, f: Math.random() * 6, c: col[i % col.length] })), t0 = performance.now(); let was = t0;
    const tick = (t) => { const dt = Math.min(.04, (t - was) / 1000), age = (t - t0) / 1000; was = t; g.clearRect(0, 0, W, H); for (const p of b) { p.v += H * 1.55 * dt; p.u *= 1 - 1.1 * dt; p.v *= 1 - .7 * dt; p.x += p.u * dt; p.y += p.v * dt; p.a += p.w * dt; g.save(); g.globalAlpha = clamp(2.9 - age, 0, 1); g.translate(p.x, p.y); g.rotate(p.a); g.scale(1, Math.cos(p.f + age * 7)); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * .66); g.restore(); } if (age < 2.9 && c.isConnected) requestAnimationFrame(tick); else c.remove(); };
    requestAnimationFrame(tick);
  }
  // Drawing by frame, only while something moves and only while it can be seen.
  function mover(draw) { let id = 0, was = 0; const go = (t) => { id = 0; const dt = was ? Math.min(.05, (t - was) / 1000) : 1 / 60; was = t; if (draw(dt, t) !== false && document.visibilityState === 'visible') id = id || requestAnimationFrame(go); else if (!id) was = 0; }; return { wake() { if (!id && document.visibilityState === 'visible') id = requestAnimationFrame(go); }, stop() { if (id) cancelAnimationFrame(id); id = 0; was = 0; } }; }

  // A sheet of paper over a board: one at a time, a tap beside it or Escape puts it away.
  function layer(el) {
    let on = null; const shut = () => { if (!on) return false; const o = on; on = null; o.el.remove(); if (o.end) o.end(); if (o.back && o.back.isConnected) o.back.focus({ preventScroll: true }); return true; };
    return { on: () => (on ? on.cls || 'on' : ''), shut, open(cls, label, kids, end) {
      const back = on ? on.back : document.activeElement; if (on) on.el.remove(); const q = h('div', { class: 'gm-lay ' + cls, role: 'dialog', 'aria-label': label, onclick: (e) => { if (e.target === q) shut(); } }, h('div', { class: 'gm-lay-in' }, kids)); on = { el: q, back, end, cls }; el.append(q); const b = q.querySelector('button'); if (b) b.focus({ preventScroll: true });
    } };
  }
  // A die that really tumbles: six faces on a cube. roll(v) ends on v.
  function die() {
    const PIPS = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }, TURN = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
    const cube = h('span', { class: 'gm-die-in' }, [1, 2, 3, 4, 5, 6].map((v) => h('i', { class: 'f' + v }, Array.from({ length: 9 }, (_, i) => h('b', { class: PIPS[v].includes(i) ? 'on' : '' }))))), el = h('span', { class: 'gm-die', role: 'img', 'aria-label': 'A die' }, cube); let at = 1;
    const to = (v, x, y) => 'rotateX(' + (-16 + x) + 'deg) rotateY(' + (18 + y) + 'deg) rotateX(' + TURN[v][0] + 'deg) rotateY(' + TURN[v][1] + 'deg)', set = (v) => { at = v; cube.style.transform = to(v, 0, 0); el.setAttribute('aria-label', 'The die shows ' + num(v)); }; set(1);
    return { el, set, roll(v, wait2) { const was = at; set(v); if (calm() || !cube.animate) return Promise.resolve(); const t = 1050 + (wait2 || 0); buzz([10, 90, 8, 110, 7, 150, 12]); el.animate([{ transform: 'none' }, { transform: 'translateY(-46%) scale(1.12)', offset: .28, easing: 'ease-in' }, { transform: 'translateY(0) scale(1)', offset: .58, easing: 'ease-out' }, { transform: 'translateY(-14%)', offset: .74, easing: 'ease-in' }, { transform: 'none' }], { duration: t, easing: 'ease-out' }); const a = cube.animate([{ transform: to(was, 0, 0) }, { transform: to(v, 720 + 360 * Math.round(Math.random()), 360 + 360 * Math.round(Math.random())), offset: 0 }, { transform: to(v, 0, 0) }], { duration: t, easing: 'cubic-bezier(.12,.6,.3,1)' }); return Promise.race([a.finished.catch(() => {}), wait(t + 200)]); } };
  }

  // The frame around every board: the two of them with the score, the board, a line of words and what can be pressed.
  function seat(id) {
    const N = {}, who = h('div', { class: 'gm-who' }, [me, them].map((r) => { const s = h('strong', {}), x = h('span', { class: 'gm-x1' }), b = h('b', {}, name(r)); N[r] = { s, x, b, el: h('div', { class: 'gm-p ' + r }, face(r), h('span', { class: 'gm-n' }, b, x), s) }; return N[r].el; }));
    const a = h('b', { role: 'status', 'aria-live': 'polite' }), b = h('small', {}), acts = h('div', { class: 'gm-acts' }), board = h('div', { class: 'gm-board' }), tray = h('div', { class: 'gm-tray' }), foot = h('div', { class: 'gm-foot' }, h('div', { class: 'gm-words' }, a, b), acts), el = h('div', { class: 'gm-game', 'data-game': id }, who, board, tray, foot); let cover = null, sig = '';
    const F = {
      el, board, tray, foot, N,
      who(turn, extra, s) { const c = s || score(id); for (const r of ROLES) { N[r].el.classList.toggle('on', turn === r); N[r].b.textContent = name(r); N[r].s.textContent = c[r]; N[r].s.setAttribute('aria-label', num(c[r])); const e = extra && extra[r]; N[r].x.replaceChildren(...(e == null ? [] : [].concat(e))); } },
      say(x, y) { if (a.textContent !== x) a.textContent = x; b.textContent = stuck(id) ? 'No connection. Your move is kept and goes as soon as it can.' : y || ''; b.hidden = !b.textContent; },
      acts(k, make) { if (sig === k) return; sig = k; const had = acts.contains(document.activeElement); acts.replaceChildren(...[].concat(make ? make() : []).filter(Boolean)); if (had) { const n = acts.querySelector('button') || V.back; if (n) n.focus({ preventScroll: true }); } },
      cover(k, make) { if (cover && cover.k === k) return; if (cover) cover.el.remove(); cover = null; if (k) { cover = { k, el: h('div', { class: 'gm-cover' }, h('div', { class: 'gm-note' }, make())) }; board.append(cover.el); } },
      // Before the first move, and while nothing can be shown yet. True when there is no game to draw.
      start(d, extra) {
        const t = raw(id), first = () => { if (send(id, fresh(id, d))) V.view.up(); };
        if (t && t.shut) { F.cover('shut', () => h('p', {}, 'This device is still getting its key. Try again in a moment.')); F.say('One moment'); F.acts(''); return true; }
        if (!d && !U.loaded) { F.cover('load', () => h('p', {}, 'One moment')); F.say(''); F.acts(''); return true; }
        if (!d) { F.cover('new', () => [h('span', { class: 'gm-note-art', html: art(id) }), h('p', {}, G[id].how), h('button', { type: 'button', class: 'btn primary', 'data-first': true, onclick: first }, 'Start'), extra && extra()]); F.say('A new game'); F.acts(''); F.who(''); return true; }
        if (!cover || !/^end/.test(cover.k)) F.cover(''); return false;
      },
      // When it is over: who won, once with paper bits, and another go.
      end(d, words, sub) {
        const e = over(id, d); if (!e) return false; F.say(words || (e.w === 'draw' ? 'A draw' : e.w === me ? 'You won' : O.them() + ' won'), sub); F.acts('end' + idOf(id, d), () => h('button', { type: 'button', class: 'btn sm primary', onclick: () => send(id, fresh(id, d), 'Wants to play again') }, 'Play again'));
        if (sawEnd(id, d)) { buzz(e.w === me ? [30, 60, 30, 60, 60] : 30); confetti(e.w || 'draw', e.w === me || !e.w ? 110 : 60); } return true;
      },
    };
    return F;
  }
  // The first step of a new game: who starts takes turns, or the one who lost.
  function fresh(id, d) {
    const last = d && (id === 'chess' ? d.white : id === 'draw' ? d.a : isRole(d.w) ? d.w : ''), o = { k: 'new', id: U.newId(), from: idOf(id, d), first: last ? other(last) : me };
    if (id === 'pool') o.b = Pool.rack(Math.random); if (id === 'same') Object.assign(o, (({ q, u }) => ({ q, u }))(Same.pick10((d && d.u) || [], Math.random))); return Object.assign(o, G[id].first && G[id].first(d));
  }

  // ---------- the pictures on the cards ----------
  let artN = 0;
  function art(id) {
    const ball = (x, y, r, c, n, stripe) => `<g transform="translate(${x} ${y})"><ellipse cx="2" cy="${r * .5}" rx="${r}" ry="${r * .9}" fill="#04211C" opacity=".35"/><circle r="${r}" fill="${stripe ? '#FBF7EC' : c}"/>${stripe ? `<path d="M${-r * .94} ${-r * .38}A${r} ${r} 0 0 1 ${r * .94} ${-r * .38}L${r * .94} ${r * .38}A${r} ${r} 0 0 1 ${-r * .94} ${r * .38}z" fill="${c}"/>` : ''}${n ? `<circle r="${r * .46}" fill="#FBF7EC"/><text y="${r * .24}" text-anchor="middle" font-size="${r * .66}" font-weight="700" fill="#17181C" font-family="Figtree,sans-serif">${n}</text>` : ''}<ellipse cx="${-r * .34}" cy="${-r * .45}" rx="${r * .3}" ry="${r * .18}" fill="#fff" opacity=".75" transform="rotate(-28)"/></g>`;
    const disc = (x, y, c) => `<circle cx="${x}" cy="${y}" r="10" fill="${c === 'h' ? '#E4AC40' : c === 'g' ? '#C9473A' : '#1D3A66'}"/>${c ? `<circle cx="${x}" cy="${y}" r="6.6" fill="none" stroke="${c === 'h' ? '#F9D88F' : '#EE8A7E'}" stroke-width="1.6" opacity=".8"/>` : ''}`;
    const tile = (x, y, l, c) => `<g transform="translate(${x} ${y})"><rect width="23.500" height="23.500" rx="6" fill="${c}"/><text x="11.750" y="17" text-anchor="middle" font-size="15" font-weight="700" fill="${c === '#fff' ? '#23262F' : '#fff'}" font-family="Figtree,sans-serif">${l}</text></g>`;
    const A = {
      four: () => ['#6E93CC', '#3F69A8', `<rect x="21" y="12" width="118" height="84" rx="14" fill="#2F5A96"/><rect x="21" y="12" width="118" height="80" rx="14" fill="#4470AC"/>` + ['....', '.g..', 'hgh.', 'ghhg'].slice(1).flatMap((row, y) => [...row].map((c, x) => disc(38 + x * 28, 27 + y * 25, c === '.' ? '' : c))).join('')],
      pool: () => ['#2C8A72', '#17604F', `<path d="M-6 88 L70 54" stroke="#5A3517" stroke-width="7" stroke-linecap="round"/><path d="M-6 88 L70 54" stroke="#D9A566" stroke-width="4" stroke-linecap="round"/><path d="M66 56 l5 -2.2" stroke="#EAF3F7" stroke-width="4.4"/><path d="M96 43 L137 22" stroke="#fff" stroke-width="1.6" stroke-dasharray="1 5" stroke-linecap="round" opacity=".7"/>` + ball(84, 49, 11, '#FBF7EC') + ball(136, 24, 11, '#D4322C', 3) + ball(121, 74, 11, '#1F5FBF', 10, 1) + ball(38, 24, 11, '#17181C', 8)],
      chess: () => ['#EBDCC3', '#D8BF9A', `<g opacity=".55">` + [0, 1, 2, 3].flatMap((y) => [0, 1, 2, 3, 4, 5].map((x) => ((x + y) % 2 ? `<rect x="${-4 + x * 28}" y="${-6 + y * 28}" width="28" height="28" fill="#B08968"/>` : ''))).join('') + `</g><g transform="translate(13 11) scale(.8)">${men.N}</g><g transform="translate(67 11) scale(.8)">${men.q}</g>`],
      draw: () => ['#F7D9A8', '#EFBE78', `<g transform="rotate(-4 80 50)"><rect x="30" y="12" width="100" height="76" rx="7" fill="#fff"/><path d="M44 74V48l17-15 17 15v26z" fill="none" stroke="#23262F" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><path d="M56 74V60h10v14" fill="none" stroke="#C9473A" stroke-width="3" stroke-linejoin="round"/><circle cx="104" cy="33" r="8" fill="none" stroke="#E4AC40" stroke-width="3"/><path d="M104 17v3M104 46v3M88 33h3M117 33h3M93 22l2 2M113 42l2 2M115 22l-2 2" stroke="#E4AC40" stroke-width="3" stroke-linecap="round"/><path d="M90 74c5-9 9-9 12-2 3-8 8-9 13 0" fill="none" stroke="#4E9A6B" stroke-width="3" stroke-linecap="round"/></g><g transform="translate(112 60) rotate(40)"><rect x="-5" y="-2" width="10" height="38" rx="2" fill="#3F6EA6"/><path d="M-5 -2 L0 -13 L5 -2z" fill="#F5D7AE"/><path d="M-2 -8.500 L0 -13 L2 -8.500z" fill="#23262F"/></g>`],
      word: () => ['#CFE0DA', '#9FC3B6', [['S', '#fff'], ['M', '#fff'], ['A', '#D59A2C'], ['R', '#fff'], ['T', '#fff']].map(([l, c], i) => tile(16.5 + i * 25.5, 24, l, c)).join('') + [...'HEART'].map((l, i) => tile(16.5 + i * 25.5, 51, l, '#3E8E62')).join('')],
      same: () => ['#E3C9EC', '#BE93D0', `<circle cx="62" cy="50" r="32" fill="#E4AC40" opacity=".94"/><circle cx="98" cy="50" r="32" fill="#C9473A" opacity=".88"/><path d="M80 23.500a32 32 0 0 1 0 53a32 32 0 0 1 0-53z" fill="#7A2B52"/><path d="M80 60s-9-5.600-9-12.200a5 5 0 0 1 9-3.200 5 5 0 0 1 9 3.200C89 54.400 80 60 80 60z" fill="#fff"/>`],
      quiz: () => ['#26335F', '#4C5F98', `<path d="M-5 100V84Q40 72 80 80Q122 88 165 74V100z" fill="#2F6B55"/><circle cx="24" cy="22" r="9" fill="#FCEFC7"/><circle cx="29" cy="19" r="8" fill="#2D3B69"/>` + [[52, 14], [128, 18], [144, 40], [12, 52], [102, 10]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.300" fill="#fff" opacity=".8"/>`).join('') + `<path d="M36 46L80 14L124 46z" fill="#C9473A" stroke="#C9473A" stroke-width="6" stroke-linejoin="round"/><rect x="44" y="44" width="72" height="46" rx="3" fill="#F6E6CD"/><rect x="73" y="64" width="14" height="26" rx="3" fill="#8A5A34"/><circle cx="84" cy="78" r="1.300" fill="#F2C230"/>` + ['#5B9BE6', '#F0AE3C', '#5BC183', '#E873AC', '#A98BE6', '#3A4663'].map((c, i) => `<rect x="${i % 2 ? 94 : 50}" y="${48 + Math.floor(i / 2) * 13.500}" width="16" height="10.500" rx="2" fill="${c}"/>${i < 5 ? `<rect x="${i % 2 ? 94 : 50}" y="${48 + Math.floor(i / 2) * 13.500}" width="16" height="10.500" rx="2" fill="#fff" opacity=".28"/>` : ''}`).join('')],
      who: () => ['#F5CDBF', '#E39A86', [[26, -7, 0, '#F8E2C0'], [80, 0, 1, '#CDE2EC'], [134, 7, 2, '#D6E9CF']].map(([x, a, k, c]) => `<g transform="translate(${x} 54) rotate(${a})"><rect x="-23" y="-31" width="46" height="66" rx="9" fill="#7A3527" opacity=".25" transform="translate(2 4)"/><rect x="-23" y="-31" width="46" height="66" rx="9" fill="${c}"/>` + ['<path d="M-18 35C-18 20-10 16 0 16C10 16 18 20 18 35z" fill="#2E7D6B"/><circle cy="0" r="15" fill="#EDBC96"/><path d="M-16-5C-17-26 17-26 16-5z" fill="#EDB332"/><rect x="-18" y="-10" width="36" height="8.500" rx="4.200" fill="#C98F16"/><circle cy="-23" r="4" fill="#FFF8EA"/>', '<text y="17" text-anchor="middle" font-size="42" font-weight="700" fill="#2C5896" font-family="Figtree,sans-serif">?</text>', '<path d="M-17-2C-19-26 19-26 17-2C17 10 20 18 21 26C16 32 10 30 8 27H-8C-10 30-16 32-21 26C-20 18-17 10-17-2z" fill="#33251F"/><path d="M-18 35C-18 20-10 17 0 17C10 17 18 20 18 35z" fill="#D7685A"/><circle cy="0" r="14.500" fill="#B67A4E"/><path d="M-15 1C-16-14-8-18 0-18C8-18 16-14 15 1C13-6 7-9 2-13C-3-8-12-7-15 1z" fill="#33251F"/><circle cx="-6" cy="2" r="5" fill="#fff" fill-opacity=".5" stroke="#23262F" stroke-width="2"/><circle cx="6" cy="2" r="5" fill="#fff" fill-opacity=".5" stroke="#23262F" stroke-width="2"/>'][k] + '</g>').join('')],
      town: () => ['#8FC7DE', '#4F97BD', `<path d="M10 60q5-4 10 0t10 0M126 88q5-4 10 0t10 0M70 12q5-4 10 0t10 0" stroke="#fff" stroke-width="1.500" fill="none" opacity=".6"/>` + [[16, 0, [['#8E72C4', 0, 0], ['#3E8FD6', 1, 0], ['#3B8F5F', 0, 1], ['#2B4491', 1, 1]]], [88, 0, [['#E8824A', 0, 0], ['#DB5490', 1, 0], ['#7A9A2B', 0, 1], ['#13868C', 1, 1]]]].map(([x, y, l], n) => `<g transform="translate(${x} ${n ? 26 : 18})"><rect x="-4" y="-1" width="64" height="66" rx="12" fill="${n ? '#CFAE72' : '#76A874'}"/><rect x="-4" y="-4" width="64" height="64" rx="12" fill="${n ? '#F3DEAC' : '#A8D19B'}"/>` + l.map(([c, a, b], i) => `<g transform="translate(${2 + a * 27} ${2 + b * 27})"><rect y="2" width="25" height="25" rx="5" fill="#CFC4AC"/><rect width="25" height="25" rx="5" fill="#FFFAF0"/><path d="M0 5a5 5 0 0 1 5-5h15a5 5 0 0 1 5 5v2.500H0z" fill="${c}"/>` + [['<path d="M9 24V11h6v13z" fill="#D9B77E"/><path d="M9 11l3-4 3 4z" fill="#5B7488"/><circle cx="12" cy="14" r="1.700" fill="#fff"/>', '<circle cx="12.500" cy="16" r="6" fill="none" stroke="#5E7BA8" stroke-width="1.500"/><path d="M12.500 16L9 24M12.500 16L16 24M6.500 16h12M12.500 10v12" stroke="#5E7BA8"/>', '<path d="M3 24c4-7 9-9 19-3v3z" fill="#7FB77E"/><circle cx="10" cy="14" r="4" fill="#3B8F5F"/>', '<path d="M5 24V13h7v11zM13 24V10h7v14z" fill="#F2B6C1"/><path d="M7 16h3v3H7zM15 13h3v3h-3zM15 18h3v3h-3z" fill="#fff"/>'], ['<circle cx="17" cy="13" r="3" fill="#F6C96A"/><path d="M10 24c1-6 1-8 0-12" stroke="#8A6142" stroke-width="2" fill="none"/><path d="M10 12c-4-3-7-1-7 2 3-2 5-2 7-2zM10 12c4-3 7-1 7 2-3-2-5-2-7-2z" fill="#3B8F5F"/>', '<path d="M4 21c5-3 9-3 17 0v3H4z" fill="#6DB6DA"/><path d="M8 21c1 3 9 3 11-1-4 1-5-2-8 1-1-3 0-7-3-7" fill="#fff" stroke="#9CB6C6" stroke-width=".7"/>', '<path d="M4 16h17a8 7 0 0 1-17 0z" fill="#C0392B"/><path d="M14 15l6-6M12 15l5-7" stroke="#8A5A3C" stroke-width="1.300"/>', '<path d="M3 24V17c5 0 8-7 13-5 5 1 5 7 1 7-2-1-1-3-1-3-3 0-2 5 5 5v3z" fill="#3E8FD6"/>']][n][i] + '</g>').join('') + '</g>').join('') + `<path d="M46 14Q80-4 116 20" stroke="#fff" stroke-width="2" stroke-dasharray="1 5" stroke-linecap="round" fill="none"/><g transform="translate(82 6) rotate(8) scale(.95)"><path d="M21 12c0 .9-1.300 1.500-2.900 1.500h-4.300l-4.200 6.300H7.400l2-6.300H6l-1.700 2.200H2.700L3.700 12l-1-3.700h1.600L6 10.500h3.400l-2-6.300h2.200l4.200 6.300h4.300c1.600 0 2.900.6 2.900 1.500z" fill="#fff" stroke="#41639C" stroke-width="1.200" transform="translate(-12 -8)"/></g><circle cx="36" cy="58" r="7.500" fill="#D9A033" stroke="#fff" stroke-width="2.500"/><circle cx="118" cy="52" r="7.500" fill="#C0392B" stroke="#fff" stroke-width="2.500"/>`],
      tennis: () => ['#7FB6D9', '#3F7FAE', `<path d="M14 100 L46 34 H114 L146 100z" fill="#24508A"/><path d="M80 34V100M14 100 L46 34 H114 L146 100" stroke="#fff" stroke-width="2" fill="none" opacity=".85"/><path d="M34 58h92v-9H34z" fill="#fff" opacity=".5"/><path d="M34 49h92" stroke="#fff" stroke-width="2.400"/><g transform="translate(56 76) rotate(-24)"><rect x="-4" y="12" width="8" height="20" rx="3" fill="#C99A63"/><circle r="17" fill="#8E241A"/><circle r="15.500" fill="#C9473A"/></g><circle cx="92" cy="38" r="6" fill="#fff"/><ellipse cx="93" cy="66" rx="6" ry="2" fill="#0B2240" opacity=".35"/>`],
    };
    const [a, b, s] = A[id](), g = 'gmA' + (++artN); return `<svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="160" height="100" fill="url(#${g})"/>${s}</svg>`;
  }

  // The chess pieces, drawn for Beside on a 100 grid: one turned foot for all, then each one's own head.
  const men = (() => {
    const foot = 'M23 90.500C23 84 29 82.500 32.500 79.500H67.500C71 82.500 77 84 77 90.500C77 92.500 75.500 94 73.500 94H26.500C24.500 94 23 92.500 23 90.500Z';
    const neck = (w, y, k) => `M${50 - w} ${y}C${50 - w} ${y + k} ${50 - w - 6} 74 32.500 80H67.500C${50 + w + 6} 74 ${50 + w} ${y + k} ${50 + w} ${y}Z`, ring = (w, y, t) => `<rect x="${50 - w}" y="${y}" width="${w * 2}" height="${t || 6}" rx="${(t || 6) / 2}"/>`;
    const body = {
      p: `<path d="${neck(7.500, 48, 14)}"/>${ring(14, 44)}<circle cx="50" cy="31" r="14"/>`,
      r: `<path d="${neck(12.500, 42, 18)}"/><path d="M29 18.500H38V25.500H45.500V18.500H54.500V25.500H62V18.500H71V35.500C71 40 67.500 42.500 64.500 44H35.500C32.500 42.500 29 40 29 35.500Z"/>`,
      b: `<path d="${neck(8, 55, 11)}"/>${ring(16, 51)}<path d="M50 14.500C60.500 23 67 32 65 41.500C63.700 47.500 58.500 51 50 51C41.500 51 36.300 47.500 35 41.500C33 32 39.500 23 50 14.500Z"/><circle cx="50" cy="12" r="4.600"/>`,
      q: `<path d="${neck(9, 56, 10)}"/>${ring(17, 52)}<path d="M36 53L25.500 25L38.500 37.500L43 19.500L50 36L57 19.500L61.500 37.500L74.500 25L64 53Z"/><circle cx="25" cy="22.500" r="4.300"/><circle cx="43" cy="16.500" r="4.300"/><circle cx="57" cy="16.500" r="4.300"/><circle cx="75" cy="22.500" r="4.300"/>`,
      k: `<path d="${neck(9, 56, 10)}"/>${ring(17, 52)}<path d="M36 53C27 45 26.500 32 38 30C44 29 48 31.500 50 36C52 31.500 56 29 62 30C73.500 32 73 45 64 53Z"/><path d="M47.300 34V21.500H40.500V16H47.300V9H52.700V16H59.500V21.500H52.700V34Z"/>`,
      n: `<path d="M34 80C34.500 69 43 65 47.500 57.500C49 55 49.500 53 49.300 50.500C45 55 40 56 36.500 58.500C34.500 60 33.500 63 30 63.500C25 64 20.500 59.500 21.500 54.500C22.500 50 27 45.500 29.500 40.500C31.500 36.500 32.500 31.500 37 27.500L36.500 16.500L46 22.500C62 22.500 73.500 36 73 56C72.800 65 69.500 72 67.500 80Z"/>`,
    };
    const more = { // the finer lines on top
      r: '<path d="M35.500 44H64.500M37.500 70H62.500"/>', b: '<path d="M55.500 26L48.500 38"/>', q: '<path d="M36.500 47.500H63.500"/>', k: '<path d="M36.500 46.500C44 43.500 56 43.500 63.500 46.500"/>', p: '<path d="M39 74.500H61"/>',
      n: '<path d="M52 27.500C62 32 66.500 44 65.500 60M25.500 57.500L28.500 56"/><circle cx="41.500" cy="36.500" r="2.400" class="f"/>',
    };
    const out = {}; let n = 0; const lit = [['#FFFEFA', '#E3D3B8', '#6A4F35', '#8D7355'], ['#5D6382', '#23263A', '#10121D', '#8C93B5']];
    for (const k in body) for (const c of [0, 1]) { const [a, b, s, l] = lit[c], id = 'gmM' + (++n); out[c ? k : k.toUpperCase()] = `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" overflow="visible"><defs><linearGradient id="${id}" x1=".2" y1="0" x2=".8" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><g fill="url(#${id})" stroke="${s}" stroke-width="3.200" stroke-linejoin="round" stroke-linecap="round">${body[k]}<path d="${foot}"/></g><g fill="none" stroke="${l}" stroke-width="2.400" stroke-linecap="round">${(more[k] || '').replace('class="f"', `fill="${l}" stroke="none"`)}</g></svg>`; }
    return out;
  })();
  const MAN = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

  // ---------- the place they open in: the app's own sheet at home, a panel beside the faces in a call ----------
  function open(id) {
    if (!O) return; id = id && (G[id] || id === '') ? id : ''; unask(); const call = O.inCall() && O.stage(); if (V && V.where !== (call ? 'call' : 'sheet')) close();
    if (!V) {
      const root = h('div', { class: 'gm' }), back = h('button', { type: 'button', class: 'gm-ic', 'aria-label': 'All games', onclick: () => show('') }, ic('back')), cup = h('button', { type: 'button', class: 'gm-ic', 'aria-label': 'Our games', title: 'Our games', onclick: () => show('log') }, ic('cup'));
      if (call) {
        const title = h('h2', {}), x = h('button', { type: 'button', class: 'close', 'aria-label': 'Close games', onclick: () => close() }, ic('x', 20)), el = h('aside', { class: 'gm-panel', 'aria-label': 'Games' }, h('header', {}, back, title, cup, x), root);
        V = { where: 'call', el, root, title, back, cup, id: '' }; O.stage().append(el); O.panel(true);
      } else {
        const s = sheet('Games', root, { wide: true, end: gone }), head = s.el.querySelector('header'), title = head.querySelector('h2'); s.el.classList.add('gm-sheet'); head.prepend(back); head.insertBefore(cup, head.lastElementChild); V = { where: 'sheet', el: s.el, root, title, back, cup, s, id: '' };
      }
    }
    show(id, true);
  }
  function gone() { const v = V; if (!v) return; V = null; clearInterval(hereT); clearTimeout(askSoon); if (v.view && v.view.close) v.view.close(); live({ t: 'at', g: null, v: dev }); }
  function close() { const v = V; if (!v) return; if (v.where === 'sheet') { closeSheet(); return; } const f = v.el.contains(document.activeElement); gone(); v.el.remove(); O.panel(false, f); }
  function show(id, first) {
    if (V.view && V.view.close) V.view.close(); V.id = id; V.view = null; const v = id === '' ? picker() : id === 'log' ? scores() : (views[id] || soon)(id); V.view = v;
    const t = id === '' ? 'Games' : id === 'log' ? 'Our games' : G[id].name; V.title.textContent = t; if (V.where === 'sheet') { V.s.title = t; V.el.firstElementChild.setAttribute('aria-label', t); } V.back.hidden = id === ''; V.cup.hidden = id !== '';
    V.root.replaceChildren(v.el); if (v.size) v.size(); v.up(); if (!first || V.where === 'call') (id === '' ? V.root.querySelector('button') || V.cup : V.back).focus({ preventScroll: true }); iAm(0, 1); clearTimeout(askSoon); if (G[id] && id !== 'log') askSoon = setTimeout(() => { if (V && V.id === id && !withMe(id) && !over(id, now(id))) iAm(1); }, 1200); O.changed(); // a quick look round asks nobody
  }
  // While a bigger game's file is on its way, and when it could not come.
  function soon(id) {
    const F = seat(id); let bad = false;
    const get = () => { bad = false; need(id).then(() => { if (V && V.id === id && V.view === v) show(id, true); }, () => { bad = true; if (V && V.view === v) v.up(); }); };
    const v = { el: F.el, up() { F.who(''); F.say(bad ? 'No connection' : 'One moment'); F.cover(bad ? 'bad' : 'soon', () => (bad ? [h('p', {}, 'This game could not be opened. Check the connection and try again.'), h('button', { type: 'button', class: 'btn primary', onclick: () => { get(); v.up(); } }, 'Try again')] : [h('span', { class: 'gm-note-art', html: art(id) }), h('p', {}, 'One moment')])); } };
    get(); return v;
  }
  function changed(id) { if (!V || !V.view) { O.changed(); return; } if (V.id === id || V.id === '' || V.id === 'log' || id === 'log') V.view.up(id); O.changed(); }
  addEventListener('keydown', (e) => { if (!V || !V.view || !V.view.key || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return; if (V.where === 'call' && !V.el.contains(document.activeElement) && document.activeElement !== document.body) return; if (V.view.key(e)) { e.preventDefault(); e.stopPropagation(); } }, true);

  // One line on each game: whose turn, or what waits. hot: it is mine to do.
  function state(id) {
    const d = now(id), e = over(id, d), nm = O.them(); if (!d) return { x: 'New game', on: 0 };
    if (e) { const news = seen[id] !== idOf(id, d); if (id === 'same') return { x: news ? 'See how you match' : num2(e.p), hot: news, end: 1, news }; return { x: e.w === 'draw' ? 'A draw' : e.w === me ? 'You won' : nm + ' won', end: 1, news: news && e.w !== me }; }
    if (id === 'word') { const w = G.word.waits(d, me), o = G.word.waits(d, them); return w === 'set' ? { x: d.x[them] ? 'A word waits for you' : 'Set a word', hot: 1, on: 1 } : w === 'guess' ? { x: 'Guess the word', hot: 1, on: 1 } : { x: o === 'set' ? nm + ' sets a word' : nm + ' is guessing', on: 1 }; }
    if (id === 'same') { const a = d.a[me].length, b = d.a[them].length; return a < 10 && (b === 10 || a) ? { x: b === 10 ? 'Your ten questions' : 'Carry on', hot: 1, on: 1 } : a === 10 ? { x: 'Waiting for ' + nm, on: 1 } : { x: 'New questions', on: b ? 1 : 0 }; }
    if (id === 'tennis') return { x: G.tennis.began(d) ? cap(num(d.s[me])) + ' to ' + num(d.s[them]) + ' so far' : 'Needs you both', on: G.tennis.began(d) ? 1 : 0 };
    const own = G[id].words && G[id].words(d, O.them()); if (own) return { x: own, hot: G[id].turn(d) === me || (G[id].asks && G[id].asks(d, me)) ? 1 : 0, on: 1 };
    const t = G[id].turn(d), a = id === 'draw' ? G.draw.at(d) : null; if (!G[id].began(d) && t !== me) return { x: nm + ' starts', on: 1 };
    return { x: a && a.st === 'guess' && t === me ? 'Your guess' : a && a.st === 'draw' && t === them ? nm + ' is drawing' : whose(t), hot: t === me ? 1 : 0, on: 1 };
  }
  const num2 = (p) => p + ' out of 100 alike';
  function news() { if (!O) return []; const out = []; for (const id of IDS) { const s = state(id); if (s.hot || s.news) out.push({ id, name: G[id].name, words: s.x, line: G[id].name + ', ' + (s.x.startsWith(O.them()) ? s.x : s.x.charAt(0).toLowerCase() + s.x.slice(1)), hot: s.hot ? 1 : 0 }); } return out.sort((a, b) => b.hot - a.hot); } // line: "Pool, your turn"
  const dots = (id) => { const s = score(id); return h('span', { class: 'gm-dots', 'aria-label': 'Score: you ' + s[me] + ', ' + O.them() + ' ' + s[them] }, [me, them].map((r) => h('i', { class: r }, String(s[r])))); };

  function picker() {
    const el = h('div', { class: 'gm-pick' }); let sig = '';
    return { el, up() {
      const L = now('log'), all = IDS.map((id, i) => ({ id, i, s: state(id), at: (raw(id) || {}).at || 0 })), rank = (q) => (q.s.hot ? 0 : q.s.on ? 1 : 2); all.sort((a, b) => rank(a) - rank(b) || (rank(a) < 2 ? b.at - a.at : 0) || a.i - b.i);
      const s = JSON.stringify([all.map((q) => [q.id, q.s]), L && L.r.length, L && L.s, now('four') && now('four').s]); if (s === sig) return; const f = el.contains(document.activeElement) && document.activeElement.dataset.id; sig = s;
      const n = IDS.reduce((x, id) => x + score(id).n, 0), run = runOf((L && L.r) || []);
      fill(el, h('div', { class: 'gm-cards' }, all.map((q, i) => h('button', { type: 'button', class: 'gm-card' + (q.s.hot ? ' hot' : '') + (i ? '' : ' first'), 'data-id': q.id, onclick: () => show(q.id) }, h('span', { class: 'gm-art', html: art(q.id) }), h('span', { class: 'gm-cap' }, h('b', {}, G[q.id].name), i && !q.s.on && !q.s.hot && !q.s.news ? null : h('small', {}, q.s.x)), q.id === 'same' || !(score(q.id).host + score(q.id).guest) ? null : dots(q.id))),
        n ? h('button', { type: 'button', class: 'gm-all', onclick: () => show('log') }, ic('cup'), h('span', {}, h('b', {}, 'Our games'), h('small', {}, (n === 1 ? 'One game played' : n + ' games played') + (run.n > 1 ? '. ' + (run.w === me ? 'You have' : O.them() + ' has') + ' won ' + num(run.n) + ' in a row' : ''))), h('i', { class: 'gm-chev' }, ic('back', 18))) : null));
      if (f) { const b = el.querySelector('[data-id="' + f + '"]'); if (b) b.focus({ preventScroll: true }); }
    } };
  }
  const dayWords = (t) => { const z = T.ui.Z[me === 'host' ? 'mo' : 'semal'], k = (x) => T.ui.dayKey(x, z), a = k(t); return a === k(U.now()) ? 'Today' : a === k(U.now() - 864e5) ? 'Yesterday' : new Intl.DateTimeFormat('en-GB', { timeZone: z, day: 'numeric', month: 'long' }).format(t); };
  function scores() {
    const el = h('div', { class: 'gm-log' }); let more = false;
    const v = { el, up() {
      const L = now('log'), list = ((L && L.r) || []).filter((q) => isObj(q) && G[q.g] && isNum(q.at)), run = runOf(list), won = { host: 0, guest: 0 }; IDS.forEach((id) => { const s = score(id); won.host += s.host; won.guest += s.guest; });
      const played = IDS.filter((id) => score(id).n || score(id).host || score(id).guest); if (!played.length) return fill(el, h('div', { class: 'gm-empty' }, h('span', { class: 'gm-note-art', html: art('four') }), h('b', {}, 'Nothing here yet'), h('p', {}, 'Finish a game and the score is kept here, for both of you.'), big('Pick a game', () => show(''))));
      fill(el, h('div', { class: 'gm-sum' }, [me, them].map((r) => h('div', { class: 'gm-p ' + r }, face(r), h('span', { class: 'gm-n' }, h('b', {}, name(r)), h('span', { class: 'gm-x1' }, won[r] === 1 ? 'game won' : 'games won')), h('strong', {}, String(won[r]))))),
        run.n > 1 ? h('p', { class: 'gm-run' }, h('i', { class: run.w }), (run.w === me ? 'You have' : O.them() + ' has') + ' won ' + num(run.n) + ' in a row') : null,
        h('div', { class: 'gm-rows' }, played.map((id) => { const s = score(id); return h('button', { type: 'button', class: 'gm-row', onclick: () => show(id) }, h('span', { class: 'gm-art', html: art(id) }), h('b', {}, G[id].name), id === 'same' ? h('small', {}, 'Best ' + s.best + ', last ' + s.last) : dots(id)); })),
        list.length ? h('h3', {}, 'Lately') : null, h('ul', { class: 'gm-late' }, list.slice(0, more ? KEEP : 6).map((q) => h('li', {}, h('i', { class: q.w || 'both' }), h('span', {}, G[q.g].name), h('b', {}, q.g === 'same' ? num2(q.p || 0) : q.w === 'draw' ? 'A draw' : (q.w === me ? 'You' : O.them()) + ' won'), h('time', {}, dayWords(q.at))))),
        list.length > 6 && !more ? h('button', { type: 'button', class: 'btn sm ghost', onclick: () => { more = true; v.up(); } }, 'Show more') : null);
    } }; return v;
  }

  const views = {};
  // ---------- four in a row ----------
  views.four = () => {
    const F = seat('four'), discs = new Map(), lay = h('div', { class: 'gm-f-discs', 'aria-hidden': 'true' }), ghost = h('i', { class: 'gm-disc ghost' }); let shown = '', col = -1, focus = 3;
    const cols = [0, 1, 2, 3, 4, 5, 6].map((c) => h('button', { type: 'button', 'data-c': c, tabindex: c === 3 ? '0' : '-1', onclick: () => go(c), onpointerenter: (e) => { if (e.pointerType === 'mouse') hover(c); }, onpointerleave: () => hover(-1), onfocus: () => { focus = c; cols.forEach((b, i) => { b.tabIndex = i === c ? 0 : -1; }); if (document.documentElement.matches(':focus-within') && cols[c].matches(':focus-visible')) hover(c); }, onblur: () => hover(-1) }));
    F.board.append(h('div', { class: 'gm-four' }, h('div', { class: 'gm-f-lane' }, ghost), h('div', { class: 'gm-f-back' }), lay, h('div', { class: 'gm-f-front' }), h('div', { class: 'gm-f-cols', role: 'group', 'aria-label': 'Columns' }, cols)));
    const hover = (c) => { col = c; const d = now('four'), y = d && c >= 0 ? Four.drop(d.b, c) : 6; ghost.className = 'gm-disc ghost ' + Four.ch(me) + (d && !d.w && d.t === me && y < 6 ? ' on' : ''); if (c >= 0) ghost.style.setProperty('--c', c); };
    function go(c) { const d = now('four'); if (!d || d.w || d.t !== me || Four.drop(d.b, c) === 6) return; const o = { k: 'go', id: idOf('four', d), n: d.n, c }, e = G.four.act(d, { ...o, by: me }); if (e && send('four', o, e.w === me ? 'Won at four in a row' : e.w ? 'Four in a row ended in a draw' : 'Dropped a disc in four in a row. Your turn')) { buzz(12); hover(-1); } }
    function fall(el, y) { if (calm() || !el.animate) return; const rows = 6 - y, t = 210 * Math.sqrt(rows); el.animate([{ transform: 'translateY(' + -rows * 100 + '%)', easing: 'cubic-bezier(.4,0,.9,.6)' }, { transform: 'none', offset: .72, easing: 'cubic-bezier(.1,.6,.4,1)' }, { transform: 'translateY(-' + (5 + rows * 2) + '%)', offset: .85, easing: 'cubic-bezier(.6,0,.9,.4)' }, { transform: 'none' }], { duration: t / .72 }); }
    return { el: F.el, up() {
      const d = now('four'); if (F.start(d)) { lay.replaceChildren(); discs.clear(); shown = ''; return; }
      const fresh1 = shown && [...d.b].filter((v, i) => v !== '.' && shown[i] === '.').length === 1; if (shown && [...shown].some((v, i) => v !== '.' && v !== d.b[i])) { lay.replaceChildren(); discs.clear(); }
      for (let i = 0; i < 42; i++) { const v = d.b[i]; if (v === '.') { if (discs.has(i)) { discs.get(i).remove(); discs.delete(i); } continue; } if (discs.has(i)) continue; const el = h('i', { class: 'gm-disc ' + v, style: '--c:' + i % 7 + ';--y:' + Math.floor(i / 7) }); lay.append(el); discs.set(i, el); if (fresh1) { fall(el, Math.floor(i / 7)); if (d.t === me) buzz(12); } }
      shown = d.b; const win = d.w && d.w !== 'draw' ? Four.wins(d.b, Four.ch(d.w)) || [] : []; discs.forEach((el, i) => { el.classList.toggle('last', i === d.last && !d.w); el.classList.toggle('win', win.includes(i)); }); lay.classList.toggle('won', win.length > 0);
      cols.forEach((b, c) => { const full = Four.drop(d.b, c) === 6, top = [5, 4, 3, 2, 1, 0].map((y) => d.b[c + y * 7]).find((v) => v !== '.'); b.setAttribute('aria-label', 'Column ' + (c + 1) + (full ? ', full' : top ? ', ' + (top === Four.ch(me) ? 'your' : O.them() + '’s') + ' disc on top' : ', empty')); b.setAttribute('aria-disabled', String(!!d.w || d.t !== me || full)); });
      F.who(d.w ? '' : d.t); F.board.classList.toggle('mine', !d.w && d.t === me); hover(col);
      if (F.end(d, d.quit ? (d.w === me ? O.them() + ' gave up' : 'You gave up') : '')) return; F.say(whose(d.t), d.n ? '' : d.t === me ? 'Pick a column' : ''); F.acts('go' + (d.n && d.t === me), () => (d.n && d.t === me ? sure('Give up', 'Give up? Tap again', () => send('four', { k: 'quit', id: idOf('four', now('four')) }, 'Gave up at four in a row')) : null));
    }, key(e) { if (/^[1-7]$/.test(e.key)) { go(+e.key - 1); return true; } if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { cols[clamp(focus + (e.key === 'ArrowLeft' ? -1 : 1), 0, 6)].focus({ preventScroll: true }); return true; } return false; } };
  };

  // ---------- chess ----------
  views.chess = () => {
    const F = seat('chess'), grid = h('div', { class: 'gm-c-sq', role: 'grid', 'aria-label': 'Chess board' }), lay = h('div', { class: 'gm-c-men', 'aria-hidden': 'true' }), box = h('div', { class: 'gm-chess' }, grid, lay); F.board.append(box);
    let list = null, on = [], pick = -1, flip = false, drag = null, promo = null, cur = 52; const sqs = [];
    const at = (i) => (flip ? 63 - i : i), place = (el, i) => { const j = at(i); el.style.transform = 'translate(' + (j % 8) * 100 + '%,' + (j >> 3) * 100 + '%)'; };
    for (let j = 0; j < 64; j++) { const b = h('button', { type: 'button', class: ((j + (j >> 3)) % 2 ? 'd' : 'l'), tabindex: '-1', onclick: (e) => { if (e.detail === 0) tap(at(j)); }, onfocus: () => { cur = j; sqs.forEach((q, k) => { q.tabIndex = k === j ? 0 : -1; }); } }); sqs.push(b); grid.append(b); } sqs[cur].tabIndex = 0;
    const P0 = () => { const d = now('chess'); return d ? { d, p: Chess.play(d.m) } : null; }, mine = (d) => !d.w && G.chess.turn(d) === me, myCol = (d) => (d.white === me ? 'w' : 'b');
    function choose(i) { pick = i; paint(); }
    function tap(i) { const q = P0(); if (!q || !mine(q.d) || promo) return; const ms = pick >= 0 ? q.p.moves.filter((m) => m.f === pick && m.t === i) : []; if (ms.length) return go(ms); choose(i !== pick && Chess.col(q.p.s.b[i]) === myCol(q.d) ? i : -1); }
    function go(ms) {
      if (ms.length > 1) { promo = { ms }; pick = -1; const c = Chess.col(P0().p.s.b[ms[0].f]); F.cover('promo', () => [h('b', {}, 'Your pawn becomes a'), h('div', { class: 'gm-promo' }, ms.map((m) => h('button', { type: 'button', 'aria-label': cap(MAN[m.p]), html: men[c === 'w' ? m.p.toUpperCase() : m.p], onclick: () => { promo = null; F.cover(''); play(m); } })))]); paint(); const b = F.board.querySelector('.gm-promo button'); if (b) b.focus({ preventScroll: true }); return; }
      play(ms[0]);
    }
    function play(m) { const q = P0(); pick = -1; if (!q) return; const o = { k: 'go', id: q.d.id, n: q.p.n, m: Chess.say(m) }, e = G.chess.act(q.d, { ...o, by: me }); if (!e) return paint(); buzz(10); send('chess', o, e.w === me ? 'Checkmate. Won at chess' : e.w ? 'Chess ended in a draw' : Chess.play(e.m).check ? 'Check. Your turn at chess' : 'Moved a piece in chess. Your turn'); }
    // The pieces: when one move was added it glides there, else the board is set up afresh.
    function set(p, m) {
      const b = p.s.b, step = list != null && (m === list ? 0 : m.startsWith(list ? list + ' ' : '') && m.length - list.length <= 6 && m !== list ? 1 : -1), l = p.last;
      if (step === 1 && l && on[l.f]) {
        const el = on[l.f], hit = on[l.t], low = el.dataset.p.toLowerCase(); let gone1 = hit; if (low === 'p' && !hit && (l.t - l.f) % 8) { const k = l.t + (el.dataset.p === 'P' ? 8 : -8); gone1 = on[k]; on[k] = null; }
        if (gone1) { gone1.classList.add('off'); setTimeout(() => gone1.remove(), 220); } on[l.f] = null; on[l.t] = el; el.classList.add('up'); place(el, l.t); setTimeout(() => el.classList.remove('up'), 260);
        if (low === 'k' && Math.abs(l.t - l.f) === 2) { const a = l.t > l.f ? l.f + 3 : l.f - 4, c = (l.t + l.f) / 2, rk = on[a]; if (rk) { on[a] = null; on[c] = rk; place(rk, c); } }
        if (el.dataset.p !== b[l.t]) { el.dataset.p = b[l.t]; setTimeout(() => { if (el.dataset.p) el.innerHTML = men[el.dataset.p]; }, calm() ? 0 : 200); } if (mineNow(p)) buzz(10);
      }
      if (step !== 1 && step !== 0 || on.some((el, i) => (el ? el.dataset.p : '') !== b[i]) || on.length < 64) { on = b.map((q, i) => { if (!q) return null; const el = h('i', { 'data-p': q, html: men[q] }); el.style.transition = 'none'; place(el, i); return el; }); lay.replaceChildren(...on.filter(Boolean)); setTimeout(() => on.forEach((el) => { if (el) el.style.transition = ''; }), 30); }
      list = m;
    }
    const mineNow = () => { const q = P0(); return q && mine(q.d); };
    function paint() {
      const q = P0(); if (!q) return; const { p, d } = q, can = pick >= 0 ? p.moves.filter((m) => m.f === pick) : [], b = p.s.b, my = mine(d), kg = p.check ? Chess.king(p.s, p.s.t) : -1;
      for (let j = 0; j < 64; j++) { const i = at(j), e = sqs[j], m = can.find((x) => x.t === i), c = (((j + (j >> 3)) % 2) ? 'd' : 'l') + (p.last && (p.last.f === i || p.last.t === i) ? ' was' : '') + (i === pick ? ' pick' : '') + (m ? (b[i] || (i === p.s.e && b[pick].toLowerCase() === 'p') ? ' take' : ' can') : '') + (i === kg ? ' chk' : ''); if (e.className !== c) e.className = c; e.setAttribute('aria-label', Chess.sq(i) + (b[i] ? ', ' + (Chess.col(b[i]) === 'w' ? 'white ' : 'black ') + MAN[b[i].toLowerCase()] : ', empty') + (m ? ', can go here' : '') + (i === pick ? ', chosen' : '')); }
      box.classList.toggle('mine', my); on.forEach((el, i) => { if (el) el.classList.toggle('sel', i === pick); });
    }
    // A finger or the mouse: tap a piece then a square, or drag the piece there.
    const sqAt = (e) => { const r = box.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * 8), y = Math.floor((e.clientY - r.top) / r.height * 8); return x < 0 || y < 0 || x > 7 || y > 7 ? -1 : at(x + y * 8); };
    box.addEventListener('pointerdown', (e) => { if (e.button || promo) return; const i = sqAt(e), q = P0(); if (i < 0 || !q || !mine(q.d)) return; const own = Chess.col(q.p.s.b[i]) === myCol(q.d); if (!own) return void tap(i); e.preventDefault(); const el = on[i]; drag = { i, el, x: e.clientX, y: e.clientY, was: pick === i, id: e.pointerId, moved: false }; try { box.setPointerCapture(e.pointerId); } catch (x) { /* gone already */ } choose(i); });
    box.addEventListener('pointermove', (e) => { if (!drag || e.pointerId !== drag.id || !drag.el) return; if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return; drag.moved = true; const r = box.getBoundingClientRect(), k = r.width / 8; drag.el.classList.add('drag'); drag.el.style.transform = 'translate(' + (e.clientX - r.left - k / 2) + 'px,' + (e.clientY - r.top - k / 2 - (e.pointerType === 'mouse' ? 0 : k * .55)) + 'px) scale(1.18)'; const i = sqAt({ clientX: e.clientX, clientY: e.clientY - (e.pointerType === 'mouse' ? 0 : k * .4) }); drag.to = i; sqs.forEach((b, j) => b.classList.toggle('over', at(j) === i && b.className.match(/can|take/) !== null)); });
    const up = (e) => { const g = drag; if (!g || e.pointerId !== g.id) return; drag = null; sqs.forEach((b) => b.classList.remove('over')); if (!g.moved) { if (g.was) choose(-1); return; } if (g.el) { g.el.classList.remove('drag'); } const q = P0(), ms = q && e.type === 'pointerup' ? q.p.moves.filter((m) => m.f === g.i && m.t === g.to) : []; if (g.el) place(g.el, ms.length ? g.to : g.i); if (ms.length) go(ms); };
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    const ORDER = 'qrbnp', lost = (p, c) => { const a = p.gone.filter((q) => Chess.col(q) === c).sort((x, y) => ORDER.indexOf(x.toLowerCase()) - ORDER.indexOf(y.toLowerCase())); return a.length ? h('span', { class: 'gm-gone', role: 'img', 'aria-label': 'Has taken ' + a.length, html: a.map((q) => men[q]).join('') }) : null; };
    return { el: F.el, up() {
      const d = now('chess'); if (F.start(d)) { list = null; on = []; lay.replaceChildren(...START_MEN()); return; } const p = Chess.play(d.m), f = d.white !== me; if (f !== flip) { flip = f; list = null; } if (promo && !mine(d)) { promo = null; } if (!promo) F.cover(''); else F.cover('promo', () => []);
      if (pick >= 0 && (!mine(d) || Chess.col(p.s.b[pick]) !== myCol(d))) pick = -1; if (drag && drag.moved && list !== d.m) drag = null; set(p, d.m); paint(); const t = G.chess.turn(d), wc = (r) => (d.white === r ? 'w' : 'b');
      F.who(t, { [me]: lost(p, wc(them)) || (wc(me) === 'w' ? 'White' : 'Black'), [them]: lost(p, wc(me)) || (wc(them) === 'w' ? 'White' : 'Black') });
      if (F.end(d, d.quit ? (d.w === me ? O.them() + ' gave up' : 'You gave up') : '', d.w === 'draw' ? DRAWN[p.done] : d.quit ? '' : 'Checkmate')) return;
      F.say(p.check ? (t === me ? 'Check. Your turn' : 'Check') : whose(t), p.n ? '' : t === me ? 'You play ' + (wc(me) === 'w' ? 'white' : 'black') : ''); F.acts('go' + (p.n > 1 && t === me), () => (p.n > 1 && t === me ? sure('Give up', 'Give up? Tap again', () => send('chess', { k: 'quit', id: d.id }, 'Gave up at chess')) : null));
    }, key(e) {
      if (e.key === 'Escape' && pick >= 0) { choose(-1); return true; } const k = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key]; if (!k || promo) return false;
      const n = cur + k; if (n < 0 || n > 63 || (Math.abs(k) === 1 && n >> 3 !== cur >> 3)) return true; sqs[n].focus({ preventScroll: true }); return true;
    } };
  };
  const START_MEN = () => Chess.from(Chess.START).b.map((q, i) => { if (!q) return null; const el = h('i', { html: men[q] }); el.style.transform = 'translate(' + (i % 8) * 100 + '%,' + (i >> 3) * 100 + '%)'; return el; }).filter(Boolean);

  // ---------- pool ----------
  // The balls are real little spheres: each pixel looks up which bit of the turning ball it shows.
  const HUE = [[250, 246, 234], [240, 182, 20], [32, 92, 190], [212, 48, 42], [104, 60, 156], [238, 122, 28], [30, 134, 78], [138, 40, 46], [26, 27, 32]], hue = (n) => HUE[n > 8 ? n - 8 : n], css = (c) => 'rgb(' + c.join(',') + ')';
  const Ball = (() => {
    let marks = null, D = 0, map = null, img = null; const norm = (a) => { const m = Math.hypot(...a); return a.map((v) => v / m); }, LT = norm([-.42, -.58, .92]), HV = norm([LT[0], LT[1], LT[2] + 1]);
    const digits = () => { if (marks) return marks; const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); c.width = 40 * 16; c.height = 40; g.font = '700 26px Figtree, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; for (let n = 1; n < 16; n++) { g.save(); g.translate(n * 40 + 20, 21.5); if (n > 9) g.scale(.84, 1); g.fillText(n, 0, 0); g.restore(); } const d = g.getImageData(0, 0, c.width, 40).data; marks = (n, u, v) => { const x = (u * 20 + 20) | 0, y = (v * 20 + 20) | 0; return x < 0 || y < 0 || x > 39 || y > 39 ? 0 : d[((y * 640) + n * 40 + x) * 4 + 3] / 255; }; return marks; };
    function size(px) { if (px === D) return; D = px; map = []; const r = px / 2; for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) { const x = (i + .5 - r) / r, y = (j + .5 - r) / r, m = Math.hypot(x, y), a = clamp((1 - m) * r + .5, 0, 1); if (!a) continue; const k = m > .999 ? .999 / m : 1, X = x * k, Y = y * k, z = Math.sqrt(1 - X * X - Y * Y), df = Math.max(0, X * LT[0] + Y * LT[1] + z * LT[2]), sp = Math.max(0, X * HV[0] + Y * HV[1] + z * HV[2]); map.push([(j * px + i) * 4, X, Y, z, a * 255, .4 + .68 * df - (1 - z) * (1 - z) * .25, Math.pow(sp, 70) * 215 + Math.pow(sp, 14) * 22]); } }
    // ax, ay, az: which way the ball's own three axes point, as seen on the screen
    function paint(c, n, ax, ay, az) {
      const g = c.getContext('2d'); if (c.width !== D) { c.width = c.height = D; } if (!img || img.width !== D) img = g.createImageData(D, D); const o = img.data, mk = digits(), col = hue(n), iv = HUE[0], st = n > 8, r = D / 2;
      for (const [k, x, y, z, a, li, sp] of map) {
        const lz = x * az[0] + y * az[1] + z * az[2], ly = x * ay[0] + y * ay[1] + z * ay[2], alz = lz < 0 ? -lz : lz; let w = 0, ink = 0;
        if (!n) ink = clamp((alz - .978) * r * 2 + .5, 0, 1) * .8; else { w = clamp((alz - .845) * r * 1.6 + .5, 0, 1); if (st) w = Math.max(w, clamp(((ly < 0 ? -ly : ly) - .6) * r * 1.1 + .5, 0, 1)); if (alz > .86) { const lx = (x * ax[0] + y * ax[1] + z * ax[2]) * (lz < 0 ? -1 : 1); ink = mk(n, lx / .46, ly / .46); } }
        const R = n ? col[0] + (iv[0] - col[0]) * w : iv[0] + (205 - iv[0]) * ink, G1 = n ? col[1] + (iv[1] - col[1]) * w : iv[1] + (50 - iv[1]) * ink, B = n ? col[2] + (iv[2] - col[2]) * w : iv[2] + (44 - iv[2]) * ink, d = n ? 1 - ink * .88 : 1;
        o[k] = R * li * d + sp; o[k + 1] = G1 * li * d + sp; o[k + 2] = B * li * d + sp; o[k + 3] = a;
      }
      g.putImageData(img, 0, 0);
    }
    return { size, paint };
  })();
  const chip = (n) => { const c = css(hue(n)); return '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9.500" fill="' + (n > 8 ? '#F6F1E3' : c) + '" stroke="rgba(0,0,0,.25)"/>' + (n > 8 ? '<path d="M1.200 6.700h17.600v6.600H1.200a9.500 9.500 0 0 1 0-6.600z" fill="' + c + '"/>' : '') + '<ellipse cx="7" cy="5" rx="3" ry="1.800" fill="#fff" opacity=".55" transform="rotate(-28 7 5)"/></svg>'; };
  views.pool = () => {
    const F = seat('pool'), c = h('canvas', { class: 'gm-pool-c', tabindex: '0', role: 'application', 'aria-label': 'Pool table. Left and right arrows aim, up and down set the power, Enter plays.' }), g = c.getContext('2d'), stick = h('i', { class: 'gm-cue' }), pull = h('div', { class: 'gm-pull', role: 'slider', tabindex: '0', 'aria-label': 'Power', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, h('i', { class: 'gm-heat' }), stick, h('span', {}, 'Pull')), box = h('div', { class: 'gm-pool' }, c, pull); F.board.append(box);
    const { W, L, r, H, pockets, rails } = Pool, EDGE = 8.6, unit = (x, y) => { const m = Math.hypot(x, y) || 1; return [Math.round(x / m * 1e6) / 1e6, Math.round(y / m * 1e6) / 1e6]; };
    let k = 1, wide = false, dpr = 1, bed = null, b = null, dir = [0, -1], pw = 0, hold = null, sim = null, left = 0, plays = [], done = null, falls = [], theirsAim = null, show1 = null, settled = '', wake = 0, sentAt = 0, struck = 0, slide = null, cueFade = 0; const spin = [], sprites = Array.from({ length: 16 }, () => document.createElement('canvas')), dirty = Array(16).fill(true);
    for (let i = 0; i < 16; i++) { const a = Math.sin(i * 5.3) * .5, e = Math.cos(i * 3.1) * .42; spin[i] = [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1]]; turn(i, 1, 0, a); turn(i, 0, 1, e); }
    function turn(i, x, y, t) { const s = Math.sin(t), q = Math.cos(t); for (const v of spin[i]) { const a = v[0] * x + v[1] * y, z = v[2], a1 = a * q + z * s; v[0] += (a1 - a) * x; v[1] += (a1 - a) * y; v[2] = z * q - a * s; } dirty[i] = true; }
    const px = (x, y) => (wide ? [(L - y + EDGE) * k, (x + EDGE) * k] : [(x + EDGE) * k, (y + EDGE) * k]), un = (X, Y) => (wide ? [Y / k - EDGE, L - (X / k - EDGE)] : [X / k - EDGE, Y / k - EDGE]), scr = (v) => (wide ? [-v[1], v[0], v[2]] : v);
    const D0 = () => show1 || now('pool'), my = () => { const d = now('pool'); return !!d && !d.w && d.t === me && !sim && !plays.length && !slide; };
    // The table fits the room: standing up or lying down, whichever gives the bigger balls, with the cue beside or under it.
    function size() {
      const R = F.board.getBoundingClientRect(), w = R.width, q = R.height; if (w < 60 || q < 60) return; const A = W + EDGE * 2, B = L + EDGE * 2, P = 62, o = [[Math.min((w - P) / A, q / B), false, 'v'], [Math.min((w - P) / B, q / A), true, 'v'], [Math.min(w / B, (q - P) / A), true, 'h']].sort((x, y) => y[0] - x[0])[0], d = Math.min(3, window.devicePixelRatio || 1);
      if (Math.abs(o[0] - k) < .002 && o[1] === wide && d === dpr && bed) return; [k, wide] = o; dpr = d; box.dataset.lay = o[2]; const cw = Math.round((wide ? B : A) * k), chh = Math.round((wide ? A : B) * k); c.width = cw * dpr; c.height = chh * dpr; c.style.width = cw + 'px'; c.style.height = chh + 'px'; box.style.setProperty('--tw', cw + 'px'); box.style.setProperty('--th', chh + 'px');
      Ball.size(Math.max(8, Math.round(r * 2 * k * dpr))); dirty.fill(true); bed = lay(); draw();
    }
    const base = (x) => { if (wide) x.setTransform(0, k * dpr, -k * dpr, 0, (L + EDGE) * k * dpr, EDGE * k * dpr); else x.setTransform(k * dpr, 0, 0, k * dpr, EDGE * k * dpr, EDGE * k * dpr); };
    function lay() { // the table itself, drawn once for each size
      const s = document.createElement('canvas'), x = s.getContext('2d'); s.width = c.width; s.height = c.height; const w = s.width, q = s.height, u = k * dpr, rr = (X, Y, a, z, m) => { x.beginPath(); if (x.roundRect) x.roundRect(X, Y, a, z, m); else x.rect(X, Y, a, z); };
      let gr = x.createLinearGradient(0, 0, w * .4, q); gr.addColorStop(0, '#8A5A34'); gr.addColorStop(.5, '#6E4425'); gr.addColorStop(1, '#57341B'); rr(0, 0, w, q, 7 * u); x.fillStyle = gr; x.fill(); x.save(); x.clip(); x.globalAlpha = .1; x.strokeStyle = '#2A1405'; x.lineWidth = u * .35; for (let i = 0; i < 26; i++) { const y = (i / 26) * q + Math.sin(i * 7) * u * 2; x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(w * .3, y + Math.sin(i) * u * 3, w * .6, y - Math.cos(i * 2) * u * 3, w, y + u); x.stroke(); } x.restore();
      rr(u * .5, u * .5, w - u, q - u, 6.6 * u); x.strokeStyle = 'rgba(255,226,180,.26)'; x.lineWidth = u * .7; x.stroke();
      base(x); const cloth = '#1F7A64', bx = (a) => { x.beginPath(); a.forEach(([X, Y], i) => (i ? x.lineTo(X, Y) : x.moveTo(X, Y))); x.closePath(); };
      x.fillStyle = '#134F41'; x.fillRect(-4.6, -4.6, W + 9.2, L + 9.2); gr = x.createRadialGradient(W / 2, L * .45, 10, W / 2, L / 2, 128); gr.addColorStop(0, '#2B927A'); gr.addColorStop(.62, cloth); gr.addColorStop(1, '#175F4E'); x.fillStyle = gr; x.fillRect(0, 0, W, L);
      x.strokeStyle = 'rgba(255,255,255,.17)'; x.lineWidth = .45; x.beginPath(); x.moveTo(0, 150); x.lineTo(W, 150); x.stroke(); x.fillStyle = 'rgba(255,255,255,.3)'; x.beginPath(); x.arc(W / 2, 50, .8, 0, 7); x.fill();
      for (const q1 of rails) { x.save(); x.shadowColor = 'rgba(3,24,18,.55)'; x.shadowBlur = 2.6 * u; x.fillStyle = '#23836C'; bx(q1); x.fill(); x.restore(); gr = x.createLinearGradient(...q1[0], ...(Math.abs(q1[1][1] - q1[2][1]) < 1 ? [q1[0][0], q1[1][1]] : [q1[1][0], q1[0][1]])); gr.addColorStop(0, '#176150'); gr.addColorStop(1, '#2F9D83'); x.fillStyle = gr; bx(q1); x.fill(); x.strokeStyle = 'rgba(190,245,226,.4)'; x.lineWidth = .4; x.beginPath(); x.moveTo(...q1[1]); x.lineTo(...q1[2]); x.stroke(); }
      for (const [X, Y, R] of pockets) { const m = R > 5.8 ? 5.7 : 5.1; x.fillStyle = '#2B1A10'; x.beginPath(); x.arc(X, Y, m + 1.3, 0, 7); x.fill(); gr = x.createRadialGradient(X, Y, 0, X, Y, m); gr.addColorStop(0, '#020303'); gr.addColorStop(.8, '#0A0D0C'); gr.addColorStop(1, '#1C211F'); x.fillStyle = gr; x.beginPath(); x.arc(X, Y, m, 0, 7); x.fill(); }
      x.fillStyle = 'rgba(255,238,206,.75)'; for (const [X, Y] of [[25, 0], [50, 0], [75, 0], [25, L], [50, L], [75, L]].map(([X, Y]) => [X, Y ? L + 6.7 : -6.7]).concat([25, 50, 75, 125, 150, 175].flatMap((Y) => [[-6.7, Y], [W + 6.7, Y]]))) { x.beginPath(); x.arc(X, Y, .62, 0, 7); x.fill(); }
      return s;
    }
    function draw() {
      if (!bed) return; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(bed, 0, 0); if (!b) return; const d = D0(), mine = my(), now1 = performance.now();
      const at = (i) => (sim ? (sim.on[i] ? [sim.x[i], sim.y[i]] : 0) : b[i]), aim = mine ? { d: dir, p: pw } : !sim && theirsAim && d && d.t === them ? theirsAim : slide || null;
      if (mine && d.hand) { base(g); const [x, y] = b[0], pu = hold && hold.k === 'ball' ? 1 : .5 + .5 * Math.sin(now1 / 260); if (d.brk) { g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(0, 150, W, L - 150); } g.strokeStyle = 'rgba(255,255,255,' + (.35 + .4 * pu) + ')'; g.lineWidth = .7; g.beginPath(); g.arc(x, y, r + 2.2 + pu * 1.2, 0, 7); g.stroke(); }
      if (aim && b[0] && mine) { // where it goes: the line, the ghost ball, and which way both balls leave
        const z = Pool.sight(b, dir), [x, y] = b[0], want = G.pool.aims(d, me), bad = z.hit && (want === '8' ? z.hit !== 8 : want ? Pool.kind(z.hit) !== want : z.hit === 8 && !d.brk); base(g); g.lineCap = 'round'; g.strokeStyle = 'rgba(255,255,255,.78)'; g.lineWidth = .62; g.beginPath(); g.moveTo(x + dir[0] * (r + .6), y + dir[1] * (r + .6)); g.lineTo(z.x - dir[0] * (z.hit ? r : 0), z.y - dir[1] * (z.hit ? r : 0)); g.stroke();
        g.lineWidth = .55; g.strokeStyle = bad ? 'rgba(255,120,104,.95)' : 'rgba(255,255,255,.9)'; g.fillStyle = 'rgba(255,255,255,.13)'; g.beginPath(); g.arc(z.x, z.y, r, 0, 7); g.fill(); g.stroke();
        if (bad) { const m = r * .45; g.beginPath(); g.moveTo(z.x - m, z.y - m); g.lineTo(z.x + m, z.y + m); g.moveTo(z.x + m, z.y - m); g.lineTo(z.x - m, z.y + m); g.stroke(); }
        else if (z.hit) { const [X, Y] = b[z.hit], q = 7 + 17 * z.full; g.lineWidth = .75; g.strokeStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.moveTo(X + z.n[0] * r, Y + z.n[1] * r); g.lineTo(X + z.n[0] * (r + q), Y + z.n[1] * (r + q)); g.stroke(); const m = Math.hypot(...z.off); if (m > .06) { g.lineWidth = .5; g.strokeStyle = 'rgba(255,255,255,.45)'; g.beginPath(); g.moveTo(z.x + z.off[0] / m * r, z.y + z.off[1] / m * r); g.lineTo(z.x + z.off[0] / m * (r + 12 * m), z.y + z.off[1] / m * (r + 12 * m)); g.stroke(); } }
      }
      const R = r * k * dpr, sh = (X, Y, m, al) => { g.globalAlpha = al; const q = g.createRadialGradient(X + R * .3, Y + R * .42, R * .3, X + R * .3, Y + R * .42, R * 1.25 * m); q.addColorStop(0, 'rgba(2,22,16,.62)'); q.addColorStop(1, 'rgba(2,22,16,0)'); g.fillStyle = q; g.fillRect(X - R * 1.4, Y - R * 1.4, R * 3.4, R * 3.4); g.globalAlpha = 1; };
      g.setTransform(1, 0, 0, 1, 0, 0); const see = []; for (let i = 0; i < 16; i++) { const q = at(i); if (q) { const [X, Y] = px(q[0], q[1]); see.push([i, X * dpr, Y * dpr]); } } see.forEach(([, X, Y]) => sh(X, Y, 1, 1));
      const ball = (i, X, Y, m) => { if (dirty[i]) { Ball.paint(sprites[i], i, scr(spin[i][0]), scr(spin[i][1]), scr(spin[i][2])); dirty[i] = false; } const z = sprites[i].width * m; if (m === 1) g.drawImage(sprites[i], Math.round(X - z / 2), Math.round(Y - z / 2)); else g.drawImage(sprites[i], X - z / 2, Y - z / 2, z, z); };
      for (const f of falls) { const t = clamp(f.t / .22, 0, 1), P1 = pockets[f.k], [X, Y] = px(f.x + (P1[0] - f.x) * t, f.y + (P1[1] - f.y) * t); g.globalAlpha = 1 - t * t; ball(f.i, X * dpr, Y * dpr, 1 - t * .4); g.globalAlpha = 1; } see.forEach(([i, X, Y]) => ball(i, X, Y, 1));
      if (aim && b[0] && (!sim || cueFade > 0)) { // the cue behind the white ball
        const from = sim ? slide && slide.at : at(0); if (from) { base(g); const [x, y] = from, a = Math.atan2(aim.d[1], aim.d[0]), back = r + 1.4 + (aim.p || 0) * 26, len = 128; g.save(); g.globalAlpha = sim ? cueFade : 1; g.translate(x, y); g.rotate(a); const q = g.createLinearGradient(0, -1.6, 0, 1.6); q.addColorStop(0, '#F1CD95'); q.addColorStop(.5, '#C98F4C'); q.addColorStop(1, '#7E4F22'); g.shadowColor = 'rgba(0,20,14,.45)'; g.shadowBlur = 5 * dpr; g.shadowOffsetX = 2 * dpr; g.shadowOffsetY = 4 * dpr; const bar = (m, n, w1, w2, f) => { g.fillStyle = f; g.beginPath(); g.moveTo(-m, -w1); g.lineTo(-n, -w2); g.lineTo(-n, w2); g.lineTo(-m, w1); g.closePath(); g.fill(); }; bar(back, back + len, .75, 1.75, q); g.shadowColor = 'transparent'; bar(back, back + 1.1, .75, .76, '#5E8FB5'); bar(back + 1.1, back + 3.6, .76, .79, '#F7F2E6'); bar(back + 78, back + len, 1.36, 1.75, '#2A1B18'); bar(back + 78, back + 80, 1.36, 1.38, '#E9D9B8'); bar(back + 100, back + 103, 1.53, 1.56, css(d && d.t === 'guest' ? [192, 57, 43] : [217, 160, 51])); g.restore(); }
      }
    }
    const ease = (t) => 1 - (1 - t) * (1 - t);
    const run = mover((dt) => {
      let more = false;
      if (slide && slide.q) { // before a shot I am only watching: the cue lines up, draws back and strikes
        slide.t += dt; const t = slide.t, T0 = slide.quick ? 0 : .75; slide.p = t < T0 ? ease(clamp((t - .15) / (T0 - .15), 0, 1)) * slide.q.p : slide.q.p * (1 - clamp((t - T0) / .07, 0, 1)); if (t >= T0 + .07) { const q = slide.q; slide = { d: q.d, p: 0, at: q.b[0] }; begin(q); } more = true;
      }
      if (sim) {
        left += dt; cueFade = Math.max(0, cueFade - dt * 4); const was = sim.potted.length, kn = sim.knocks;
        while (left >= H && !sim.still) { left -= H; const X = Float64Array.from(sim.x), Y = Float64Array.from(sim.y); sim.step(); for (let i = 0; i < 16; i++) if (sim.on[i]) { const x = sim.x[i] - X[i], y = sim.y[i] - Y[i], m = Math.hypot(x, y); if (m > 1e-6) turn(i, x / m, y / m, m / r); } for (const f of sim.falls.slice(was + falls.fresh)) { falls.push({ ...f, t: 0, x: X[f.i], y: Y[f.i] }); falls.fresh++; } }
        falls.fresh = 0; if (!struck && sim.knocks > kn) { struck = 1; buzz(8); } if (sim.potted.length > was) buzz(16); falls = falls.filter((f) => (f.t += dt) < .22); falls.fresh = 0;
        if (sim.still && !falls.length) { sim = null; slide = null; next(); } more = true;
      }
      const d = now('pool'); if (theirsAim && theirsAim.to && !sim) { const a = theirsAim, m = Math.min(1, dt * 12); a.d = unit(a.d[0] + (a.to[0] - a.d[0]) * m, a.d[1] + (a.to[1] - a.d[1]) * m); a.p += (a.tp - a.p) * m; if (Math.hypot(a.d[0] - a.to[0], a.d[1] - a.to[1]) > .0006 || Math.abs(a.p - a.tp) > .004) more = true; }
      draw(); if (d && d.hand && my()) more = true; return more;
    });
    function begin(q) { b = Pool.copy(q.b); sim = Pool.shot(b, q.d, Pool.speedOf(q.p)); left = 0; falls = []; falls.fresh = 0; struck = 0; cueFade = 1; buzz(10); }
    function next() { // the next shot to show, or the table as it is saved
      const q = plays.shift(); if (q) { b = Pool.copy(q.b); slide = { q, d: q.d, p: q.now ? q.p : 0, t: 0, quick: q.now }; theirsAim = null; run.wake(); return; }
      const d = now('pool'); show1 = null; if (d) { b = Pool.copy(d.b); keep(d); if (!b[0]) b[0] = d.hand && !d.w ? Pool.spot(b, 50, d.brk ? 160 : 150, 0) : 0; if (d.t === me && !d.w) guess(d); } words(); draw(); if (d && d.hand) run.wake();
    }
    const keep = (d) => store.set('beside.play.shot.' + O.room() + '.' + me, { id: d.id, n: d.n }), kept = () => store.get('beside.play.shot.' + O.room() + '.' + me) || {};
    function guess(d) { // start by pointing at something sensible
      const want = G.pool.aims(d, me); let best = null; for (let i = 1; i < 16; i++) if (b[i] && (want === '8' ? i === 8 : want ? Pool.kind(i) === want : i !== 8)) { const m = (b[i][0] - b[0][0]) ** 2 + (b[i][1] - b[0][1]) ** 2; if (!best || m < best.m) best = { m, i }; } if (d.brk) best = { i: 0 }; const t = best && best.i ? b[best.i] : [50, 50]; dir = unit(t[0] - b[0][0], t[1] - b[0][1]);
    }
    function setPower(v) { pw = clamp(v, 0, 1); pull.style.setProperty('--p', pw); pull.setAttribute('aria-valuenow', Math.round(pw * 100)); draw(); tell(); }
    function tell(end) { const t = performance.now(); if (!withMe('pool') || (!end && t - sentAt < 140)) { clearTimeout(wake); if (withMe('pool')) wake = setTimeout(() => tell(1), 160); return; } clearTimeout(wake); sentAt = t; const d = now('pool'); if (d && my()) live({ t: 'aim', n: d.n, d: dir, p: Math.round(pw * 100) / 100, c: d.hand ? b[0].map(Pool.r3) : 0 }); }
    function shoot() {
      const d = now('pool'), p = Math.round(pw * 1000) / 1000; setPower(0); if (!my() || p < .03 || !b[0]) return; const o = { k: 'go', id: d.id, n: d.n, d: dir, p, c: d.hand ? b[0].map(Pool.r3) : null }, e = G.pool.act(d, { ...o, by: me }); if (!e) return O.note('The white ball needs a free spot.'); clearTimeout(wake);
      show1 = d; send('pool', o, e.w ? (e.w === me ? 'Won at pool' : 'Lost at pool. You won') : e.t === them ? 'Played pool. Your turn' + (e.foul ? ', with the white ball in hand' : '') : '');
    }
    // Fingers and the mouse on the table: drag round the white ball to turn the aim, tap a spot to point at it.
    const spotOf = (e) => { const R = c.getBoundingClientRect(); return un(e.clientX - R.left, e.clientY - R.top); };
    c.addEventListener('pointerdown', (e) => { if (e.button || !my()) return; e.preventDefault(); c.focus({ preventScroll: true }); const p = spotOf(e), d = now('pool'), near1 = Math.hypot(p[0] - b[0][0], p[1] - b[0][1]); try { c.setPointerCapture(e.pointerId); } catch (x) { /* gone already */ } hold = { k: d.hand && near1 < Math.max(9, 26 / k) ? 'ball' : 'aim', id: e.pointerId, p, x: e.clientX, y: e.clientY, t: performance.now(), off: [b[0][0] - p[0], b[0][1] - p[1]], brk: d.brk }; });
    c.addEventListener('pointermove', (e) => {
      if (!hold || hold.id !== e.pointerId || !my()) return; const p = spotOf(e); if (!hold.moved && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 5) return; const first = !hold.moved; hold.moved = true;
      if (hold.k === 'ball') { const x = clamp(p[0] + hold.off[0], r, W - r), y = clamp(p[1] + hold.off[1], hold.brk ? 150 : r, L - r); if (Pool.free(b, x, y, 0)) b[0] = [x, y]; else { const q = Pool.spot(b, x, y, 0); if (!hold.brk || q[1] >= 150) b[0] = q; } }
      else { const a = [hold.p[0] - b[0][0], hold.p[1] - b[0][1]], q = [p[0] - b[0][0], p[1] - b[0][1]], m = Math.hypot(...a), n = Math.hypot(...q); if (first && hold.p[0] === p[0]) return; if (m > 4 && n > 4) { const t = performance.now(), v = Math.hypot(p[0] - hold.p[0], p[1] - hold.p[1]) * k / Math.max(4, t - hold.t); hold.t = t; let s = Math.atan2(a[0] * q[1] - a[1] * q[0], a[0] * q[0] + a[1] * q[1]); s *= clamp(.35 + v * 1.6, .35, 1); const C = Math.cos(s), S = Math.sin(s); dir = unit(dir[0] * C - dir[1] * S, dir[0] * S + dir[1] * C); } }
      hold.p = p; draw(); tell();
    });
    const off = (e) => { const q = hold; if (!q || q.id !== e.pointerId) return; hold = null; if (e.type === 'pointerup' && !q.moved && q.k === 'aim' && my()) { const x = q.p[0] - b[0][0], y = q.p[1] - b[0][1]; if (Math.hypot(x, y) > r) dir = unit(x, y); } draw(); tell(1); };
    c.addEventListener('pointerup', off); c.addEventListener('pointercancel', off);
    c.addEventListener('wheel', (e) => { if (!my()) return; e.preventDefault(); nudge(clamp(e.deltaY, -40, 40) * .00012); }, { passive: false });
    function nudge(s) { const C = Math.cos(s), S = Math.sin(s); dir = unit(dir[0] * C - dir[1] * S, dir[0] * S + dir[1] * C); draw(); tell(); }
    // The cue at the side: pull it back, let go.
    let drag = null; pull.addEventListener('pointerdown', (e) => { if (e.button || !my()) return; e.preventDefault(); try { pull.setPointerCapture(e.pointerId); } catch (x) { /* gone already */ } drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; pull.classList.add('on'); });
    pull.addEventListener('pointermove', (e) => { if (!drag || drag.id !== e.pointerId) return; const R = pull.getBoundingClientRect(), v = box.dataset.lay === 'h' ? (drag.x - e.clientX) / (R.width * .62) : (e.clientY - drag.y) / (R.height * .62); setPower(v); });
    const let1 = (e) => { if (!drag || drag.id !== e.pointerId) return; drag = null; pull.classList.remove('on'); if (e.type === 'pointerup') shoot(); else setPower(0); }; pull.addEventListener('pointerup', let1); pull.addEventListener('pointercancel', let1);
    const why = (d) => { if (!d.n || !d.by) return ''; const u = d.by === me; return d.foul === 'in' ? 'The white ball went in' : d.foul === 'none' ? (u ? 'You' : O.them()) + ' missed every ball' : d.foul === 'wrong' ? (u ? 'You' : O.them()) + ' hit the wrong ball first' : d.set ? name(d.by) + (u ? ' have ' : ' has ') + KIND[d.g[d.by]] : ''; };
    function words() {
      const d = now('pool'); if (F.start(d)) { b = null; draw(); return; } const s = show1 || d, k1 = JSON.stringify([s.n, s.t, !!show1, s.w]); if (settled === k1 && show1) return; settled = k1;
      const row = (q) => { const g1 = d.g[q], list = !g1 ? [] : [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15].filter((i) => s.b[i] && Pool.kind(i) === g1), all = g1 && !list.length ? [8] : list; return all.length ? h('span', { class: 'gm-balls', role: 'img', 'aria-label': (g1 && !list.length ? 'Only the black left' : list.length + ' ' + KIND[g1] + ' left'), html: all.map(chip).join('') }) : null; };
      const sc = score('pool'); if (show1 && d.w && sc[d.w]) sc[d.w]--; F.who(s.w ? '' : s.t, { [me]: row(me), [them]: row(them) }, sc); const on = my(); box.classList.toggle('mine', on);
      if (show1) { F.say(d.by === me ? 'Your shot' : O.them() + '’s shot'); F.acts('watch'); return; }
      const END = { black: 'The black went in last', early: 'The black went in too soon', white: 'The white followed the black in', in: 'The white followed the black in', none: 'The black went in too soon', wrong: 'The black went in too soon', quit: '' };
      if (F.end(d, d.how === 'quit' ? (d.w === me ? O.them() + ' gave up' : 'You gave up') : '', END[d.how])) return; const mine = d.t === me, note = why(d);
      F.say(mine ? (d.brk ? 'You break' : d.stay && d.by === me ? 'Well done. Go again' : 'Your turn') : d.stay && d.by === them ? O.them() + ' goes again' : whose(them), (note ? note + '. ' : '') + (!mine ? (d.brk ? O.them() + ' breaks' : '') : d.hand ? (d.brk ? 'Drag the white ball along the line, then aim.' : 'Put the white ball anywhere.') : !d.n ? '' : G.pool.aims(d, me) === '8' ? 'Only the black is left.' : note ? '' : d.g[me] ? 'You have ' + KIND[d.g[me]] + '.' : 'Pot any ball but the black.'));
      F.acts('go' + (d.n > 1 && mine), () => (d.n > 1 && mine ? sure('Give up', 'Give up? Tap again', () => send('pool', { k: 'quit', id: d.id }, 'Gave up at pool')) : null));
    }
    const ro = window.ResizeObserver ? new ResizeObserver(() => size()) : null; if (ro) ro.observe(F.board);
    return { el: F.el, size, up() {
      const d = now('pool'); if (!d || !G.pool.ok(d)) { b = null; sim = null; plays = []; slide = null; show1 = null; done = null; words(); draw(); return; }
      if (!done || done.id !== d.id) { const q = kept(), from = done || q.id !== d.id ? (done ? 0 : d.n) : q.n; done = { id: d.id, n: done ? 0 : clamp(from, 0, d.n) }; sim = null; slide = null; plays = []; const old = d.h.filter((x) => x.n > done.n && x.by === them).slice(-4); if (old.length && old[0].n <= done.n + 1 + (d.n - old.length)) done.n = old[0].n - 1; }
      if (d.n > done.n) { const add = d.h.filter((x) => x.n > done.n); done.n = d.n; if (add.length) { add.forEach((x) => plays.push({ ...x, now: x.by === me })); if (!show1) show1 = { ...d, b: add[0].b, t: add[0].by, w: '', n: add[0].n - 1 }; words(); if (!sim && !slide) next(); return; } }
      if (sim || slide || plays.length) return words(); next();
    }, hear(m) { if (m.t !== 'aim' || !Array.isArray(m.d) || !m.d.every(isNum) || m.d.length !== 2) return; const d = now('pool'); if (!d || d.t !== them || d.n !== m.n || sim || slide) return; if (Array.isArray(m.c) && d.hand && Pool.free(b, m.c[0], m.c[1], 0)) b[0] = m.c; if (!theirsAim) theirsAim = { d: m.d, p: 0 }; theirsAim.to = m.d; theirsAim.tp = clamp(+m.p || 0, 0, 1); run.wake(); },
    wake(v) { if (v) { draw(); run.wake(); } }, close() { run.stop(); clearTimeout(wake); if (ro) ro.disconnect(); }, key(e) {
      if (!my() || (document.activeElement !== c && document.activeElement !== pull)) return false; const q = e.shiftKey ? .0009 : .009; if (e.key === 'ArrowLeft') nudge(-q); else if (e.key === 'ArrowRight') nudge(q); else if (e.key === 'ArrowUp') setPower(pw + .05); else if (e.key === 'ArrowDown') setPower(pw - .05); else if (e.key === 'Enter' || e.key === ' ') shoot(); else return false; return true;
    }, test: { aim: (d) => { dir = unit(...d); draw(); }, state: () => ({ sim: !!sim, slide: !!slide, plays: plays.length, b, dir, mine: my(), k, wide }) } };
  };
  // ---------- letters: the keys on the screen, for a word or a guess; a real keyboard works too ----------
  function letters(press, enter) {
    const el = h('div', { class: 'gm-keys', role: 'group', 'aria-label': 'Letters' }), by = {}, key1 = (k, label, inner, cls) => { const b = h('button', { type: 'button', class: cls || '', 'aria-label': label, onpointerdown: (e) => { if (e.button) return; e.preventDefault(); press(k); }, onclick: (e) => { if (!e.detail) press(k); } }, inner); by[k] = b; return b; };
    ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].forEach((row, i) => el.append(h('div', {}, i === 2 && enter ? key1('enter', enter, enter, 'wide') : null, [...row].map((c) => key1(c, c, c)), i === 2 ? key1('del', 'Delete', ic('del', 22), 'wide') : null)));
    return { el, on(v) { el.classList.toggle('off', !v); for (const k in by) by[k].disabled = !v; }, tint(m) { for (const k in by) if (k.length === 1) { const c = m[k] || ''; by[k].dataset.c = c; by[k].setAttribute('aria-label', k + (c ? ', ' + { g: 'right place', a: 'in the word', '-': 'not in the word' }[c] : '')); } }, by };
  }
  const letterOf = (e) => (/^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.key === 'Backspace' ? 'del' : e.key === 'Enter' && !(document.activeElement && document.activeElement.closest('button:not(.gm-keys button)')) ? 'enter' : '');

  // ---------- secret word ----------
  views.word = () => {
    const F = seat('word'), K = letters(press, 'Enter'), mine = h('div', { class: 'gm-w-grid', role: 'group', tabindex: '-1', 'aria-label': 'Your tries' }), theirs = h('div', { class: 'gm-w-grid small', role: 'group' }), side = h('div', { class: 'gm-w-side' }, h('small', {}), theirs), box = h('div', { class: 'gm-word' }, mine, side); F.board.append(box); F.tray.append(K.el); let typed = '', gid = '', drawn = -1, seenT = -1, hold = 0;
    const row = (word, marks, cls) => h('div', { class: 'gm-w-row ' + (cls || ''), 'aria-label': word ? [...word].map((c, i) => c + (marks ? ', ' + { g: 'right place', a: 'in the word', '-': 'not in the word' }[marks[i]] : '')).join('. ') : 'Empty' }, [0, 1, 2, 3, 4].map((i) => h('i', { 'aria-hidden': 'true', class: (word[i] ? 'full ' : '') + (marks ? { g: 'g', a: 'a', '-': 'n' }[marks[i]] : ''), style: '--i:' + i }, word[i] || '')));
    const shake = (el) => { if (el && el.animate && !calm()) el.animate([0, -7, 6, -4, 2, 0].map((x) => ({ transform: 'translateX(' + x + 'px)' })), { duration: 320 }); buzz(30); };
    function press(k) {
      const d = now('word'), w = d ? G.word.waits(d, me) : ''; if ((w !== 'set' && w !== 'guess') || performance.now() < hold) return;
      if (k === 'del') typed = typed.slice(0, -1); else if (k === 'enter') return go(); else if (typed.length < 5) { typed += k; } else return; paint();
    }
    function go() {
      const d = now('word'), w = d ? G.word.waits(d, me) : ''; if (typed.length < 5) { shake(mine.querySelector('.now') || mine.firstElementChild); F.say(typed ? 'Five letters, please' : w === 'set' ? 'Type a word first' : 'Type a word first'); return; }
      const x = typed, id = d.id; if (w === 'set') { typed = ''; if (send('word', { k: 'set', id, x }, 'Set you a secret word')) buzz(16); }
      else if (w === 'guess') { typed = ''; const e = G.word.act(d, { k: 'try', id, n: d.g[me].length, x, by: me }), done = e && Word.done(e, me); hold = performance.now() + (calm() ? 0 : 900); if (e) send('word', { k: 'try', id, n: d.g[me].length, x }, e.w ? 'Finished your word. See who won' : done ? (d.g[them].length ? '' : 'Finished your word. Your turn') : ''); }
    }
    function paint() {
      const d = now('word'); if (!d) return; const w = G.word.waits(d, me), set = w === 'set', g = d.g[me], foe = d.x[them], turned = !set && drawn >= 0 && g.length === drawn + 1, lone = !set && !foe; box.dataset.st = set || lone ? 'set' : 'play';
      fill(mine, set ? row(typed, '', 'now') : lone ? row(d.x[me], '', 'kept') : [0, 1, 2, 3, 4, 5].map((i) => (g[i] ? row(g[i], Word.mark(g[i], foe), turned && i === drawn ? 'turn' : '') : row(i === g.length && w === 'guess' ? typed : '', '', i === g.length && w === 'guess' ? 'now' : '')))); if (!set && !lone) drawn = g.length;
      const tint = {}; if (!set) for (const x of g) [...Word.mark(x, foe)].forEach((m, i) => { const c = x[i]; if (!tint[c] || m === 'g' || (m === 'a' && tint[c] === '-')) tint[c] = m; }); if (turned && !calm()) setTimeout(() => K.tint(tint), 850); else K.tint(tint); K.on(set || w === 'guess'); F.tray.hidden = !(set || w === 'guess');
      side.hidden = set || lone; if (!side.hidden) { const t = d.g[them], fresh1 = seenT >= 0 && t.length === seenT + 1; theirs.setAttribute('aria-label', O.them() + '’s tries'); side.firstElementChild.textContent = O.them() + (d.x[me] && t.length ? '' : ' has not started'); fill(theirs, [0, 1, 2, 3, 4, 5].map((i) => (t[i] ? row(t[i], Word.mark(t[i], d.x[me]), fresh1 && i === seenT ? 'turn' : '') : row('', '')))); seenT = t.length; }
    }
    return { el: F.el, up() {
      const d = now('word'); if (F.start(d)) { F.tray.hidden = true; box.hidden = true; return; } box.hidden = false; if (gid !== d.id) { gid = d.id; typed = ''; drawn = -1; seenT = -1; } paint();
      const w = G.word.waits(d, me), nm = O.them(), tries = (r) => (Word.solved(d, r) ? 'Found in ' + num(d.g[r].length) : d.g[r].length >= 6 ? 'Not found' : d.g[r].length ? (6 - d.g[r].length === 1 ? 'One try left' : cap(num(6 - d.g[r].length)) + ' tries left') : d.x[r] ? 'Word set' : ''); F.who(d.w ? '' : w === 'them' ? them : me, { [me]: tries(me), [them]: tries(them) });
      const show1 = () => { if (F.end(d, '', nm + '’s word was ' + d.x[them] + '. Yours was ' + d.x[me] + '.')) return; }; if (d.w) { if (drawn >= 0 && !calm() && performance.now() < hold + 500 && seen.word !== d.id) { F.say(' '); F.acts('wait'); setTimeout(() => { if (V && V.id === 'word' && now('word') && now('word').id === d.id) show1(); }, 1000); } else show1(); return; }
      if (w === 'set') { F.say('A word for ' + nm + ' to find', d.x[them] ? nm + ' has set yours. Type five letters.' : 'Type five letters.'); F.acts('set', () => h('button', { type: 'button', class: 'btn sm ghost', onclick: () => { let x; do x = FIVES[Math.floor(Math.random() * FIVES.length)]; while (x === typed); typed = x; paint(); } }, ic('dice', 20), 'Pick one for me')); return; }
      F.acts(''); if (w === 'guess') return F.say(d.g[me].length ? 'Your turn' : 'Find ' + nm + '’s word', !d.g[me].length ? 'Type any five letters to start.' : d.g[me].length < 3 ? 'Green is right. Amber is in the wrong place.' : '');
      const done = Word.done(d, me); F.say(done ? (Word.solved(d, me) ? 'You found it' : 'It was ' + d.x[them]) : 'Your word is set', !d.x[them] ? nm + ' sets a word for you next.' : nm + ' is still looking.');
    }, key(e) { const k = letterOf(e); if (!k || F.tray.hidden) return false; if (k !== 'enter' || typed) mine.focus({ preventScroll: true }); press(k); return true; } };
  };

  // ---------- same mind ----------
  views.same = () => {
    const F = seat('same'), pane = h('div', { class: 'gm-same' }); F.board.append(pane); let gid = '', sig = '', step = -1, t = 0, lock = 0, playing = false; const nm = () => O.them();
    const words = (q) => (/^(Who|What) /.test(q) ? q + '?' : q), label = (x) => (x === '@h' ? name('host') : x === '@g' ? name('guest') : x), dotsOf = (d, k) => h('div', { class: 'gm-s-dots', 'aria-hidden': 'true' }, d.q.map((_, i) => h('i', { class: k(i) })));
    function pick(n, x, b) { const d = now('same'); if (!d || performance.now() < lock || d.a[me].length !== n) return; lock = performance.now() + (calm() ? 60 : 260); buzz(10); b.classList.add('on'); setTimeout(() => { const last = n === 9, both = d.a[them].length === 10; send('same', { k: 'ans', id: d.id, n, x }, last ? (both ? 'Answered too. See how you match' : 'Answered ten questions. Your turn') : ''); }, calm() ? 0 : 230); }
    function put(k, make, go) { if (sig === k) return; sig = k; const had = pane.contains(document.activeElement); fill(pane, make()); pane.classList.remove('in'); void pane.offsetWidth; pane.classList.add('in'); if (had) { const b = pane.querySelector('button'); if (b) b.focus({ preventScroll: true }); } if (go) go(); }
    const pair = (d, i) => [me, them].map((r) => h('div', { class: 'gm-s-ans ' + r }, face(r), h('b', {}, label(Same.asks[d.q[i]][+d.a[r][i] + 1])))), hit = (d, i) => d.a.host[i] === d.a.guest[i];
    function reveal(d) { // one at a time, by itself; a tap goes on
      clearTimeout(t); if (step >= 10) return result(d); const i = step, same = hit(d, i);
      put('rev' + d.id + i, () => [dotsOf(d, (j) => (j < i ? (hit(d, j) ? 'yes' : 'no') : j === i ? 'at' : '')), h('h3', {}, words(Same.asks[d.q[i]][0])), h('div', { class: 'gm-s-pair' + (same ? ' yes' : '') }, pair(d, i)), h('p', { class: 'gm-s-tag' + (same ? ' yes' : ''), role: 'status' }, same ? 'The same' : 'Not this time')]); if (same) setTimeout(() => { if (step === i && V && V.id === 'same') buzz(14); }, 700);
      F.say('Your answers', cap(num(i + 1)) + ' of ten'); F.acts('rev', () => [big('Next', () => { step++; reveal(d); }), h('button', { type: 'button', class: 'btn sm ghost gm-quiet', onclick: () => { step = 10; reveal(d); } }, 'Skip')]); t = setTimeout(() => { step++; reveal(d); }, 3200);
    }
    function result(d) {
      playing = false; const p = Same.hits(d) * 10, line1 = p === 100 ? 'One and the same mind' : p >= 80 ? 'Very nearly one mind' : p >= 60 ? 'Close, with a few surprises' : p >= 40 ? 'Half and half' : p ? 'Lots left to find out' : 'Not one the same. Impressive';
      put('res' + d.id, () => [h('div', { class: 'gm-s-ring', role: 'img', 'aria-label': p + ' out of 100', style: '--v:' + p }, h('strong', {}, String(p)), h('small', {}, 'out of 100')), h('ul', { class: 'gm-s-list' }, d.q.map((q, i) => h('li', { class: hit(d, i) ? 'yes' : '' }, h('span', {}, words(Same.asks[q][0])), h('b', {}, hit(d, i) ? label(Same.asks[q][+d.a[me][i] + 1]) : [label(Same.asks[q][+d.a[me][i] + 1]), h('small', {}, nm() + ': ' + label(Same.asks[q][+d.a[them][i] + 1]))]))))]);
      const L = now('log'), best = L && L.s.same ? L.s.same.best : 0; F.end(d, line1, Same.hits(d) === 10 ? 'All ten the same.' : cap(num(Same.hits(d))) + ' of ten the same.' + (best > p ? ' Your best is ' + best + '.' : ''));
    }
    return { el: F.el, up() {
      const d = now('same'); if (F.start(d)) { sig = ''; pane.replaceChildren(); return; } if (gid !== d.id) { gid = d.id; step = -1; playing = false; clearTimeout(t); }
      const a = d.a[me].length, b = d.a[them].length, e = over('same', d), at = (n) => (n === 10 ? 'All ten done' : n ? cap(num(n)) + ' done' : ''); F.who(e ? '' : a < 10 ? me : them, { [me]: at(a), [them]: at(b) }, { [me]: a, [them]: b });
      if (e) { if (playing) return; if (seen.same === d.id || calm()) return result(d); playing = true; step = 0; return reveal(d); }
      if (a < 10) { const q = Same.asks[d.q[a]]; put('ask' + d.id + a, () => [dotsOf(d, (j) => (j < a ? 'done' : j === a ? 'at' : '')), h('h3', {}, words(q[0])), h('div', { class: 'gm-s-opts', role: 'group', 'aria-label': words(q[0]) }, q.slice(1).map((x, i) => h('button', { type: 'button', onclick: (ev) => pick(a, i, ev.currentTarget) }, x[0] === '@' ? face(x === '@h' ? 'host' : 'guest') : null, h('span', {}, label(x)))))]); F.say('Question ' + num(a + 1) + ' of ten', nm() + ' sees your answers only at the end.'); F.acts(''); return; }
      put('wait' + d.id, () => [h('span', { class: 'gm-note-art', html: art('same') }), h('h3', {}, 'Your answers are in')]); F.say(b ? nm() + ' has ' + num(10 - b) + ' to go' : 'Waiting for ' + nm(), 'You see how you match when ' + nm() + ' is done.'); F.acts('');
    }, close() { clearTimeout(t); }, key(e) { const n = +e.key; if (!(n >= 1 && n <= 4)) return false; const b = pane.querySelectorAll('.gm-s-opts button')[n - 1]; if (!b) return false; b.click(); return true; } };
  };

  // ---------- draw and guess ----------
  // A drawing is text: for each line its ink, its nib, then the points as small steps from the one before (0 to 1000 across, 750 down).
  const INKS = ['#23262F', '#8B9099', '#8A5A34', '#D4463A', '#EE8B2D', '#F2C230', '#3E9A5C', '#2F72C9', '#7A52B3', '#EE8FB0'], INK = ['Black', 'Grey', 'Brown', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink'], RUB = 10, PAPER = '#FFFDF8', NIB = [7, 15, 32], C64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const Ink = {
    put(p, i, j) { let s = '', X = 0, Y = 0; for (let k = i; k < j; k++) { const x = p[k * 2], y = p[k * 2 + 1], a = x - X, b = y - Y; s += k === i || Math.abs(a) > 31 || Math.abs(b) > 31 ? (k === i ? '' : '_') + C64[x >> 6] + C64[x & 63] + C64[y >> 6] + C64[y & 63] : C64[a + 31] + C64[b + 31]; X = x; Y = y; } return s; },
    get(s) { const p = [], v = (i) => { const n = C64.indexOf(s[i]); return n < 0 ? 0 : n; }, far = (i) => { x = v(i) * 64 + v(i + 1); y = v(i + 2) * 64 + v(i + 3); }; let x = 0, y = 0, i = 0; while (i < s.length) { if (!i) { far(0); i = 4; } else if (s[i] === '_') { far(i + 1); i += 5; } else { x += v(i) - 31; y += v(i + 1) - 31; i += 2; } p.push(clamp(x, 0, 1000), clamp(y, 0, 750)); } return p; },
    text: (l) => l.map((s) => C64[s.c] + C64[s.w] + Ink.put(s.p, 0, s.p.length / 2)).join(' '),
    read: (t) => String(t || '').split(' ').filter((s) => s.length > 5).map((s) => ({ c: clamp(C64.indexOf(s[0]), 0, RUB), w: clamp(C64.indexOf(s[1]), 0, 2), p: Ink.get(s.slice(2)) })),
    thin(p, e) { const n = p.length / 2; if (n < 3) return p; const keep = new Uint8Array(n), todo = [[0, n - 1]]; keep[0] = keep[n - 1] = 1; while (todo.length) { const [a, b] = todo.pop(), ax = p[a * 2], ay = p[a * 2 + 1], dx = p[b * 2] - ax, dy = p[b * 2 + 1] - ay, m = Math.hypot(dx, dy); let far = e, at = 0; for (let i = a + 1; i < b; i++) { const x = p[i * 2] - ax, y = p[i * 2 + 1] - ay, d = m ? Math.abs(x * dy - y * dx) / m : Math.hypot(x, y); if (d > far) { far = d; at = i; } } if (at) { keep[at] = 1; todo.push([a, at], [at, b]); } } const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(p[i * 2], p[i * 2 + 1]); return o; },
    fit(l) { let t = Ink.text(l); for (const e of [1.5, 2.5, 4, 6, 9, 14]) { if (t.length <= Draw.MAX) break; t = Ink.text(l.map((s) => ({ ...s, p: Ink.thin(s.p, e) }))); } while (t.length > Draw.MAX) t = t.slice(0, Math.max(0, t.lastIndexOf(' '))); return t; },
    line(g, s, n) { const p = s.p, m = n == null ? p.length : Math.min(p.length, n * 2); if (m < 2) return; g.strokeStyle = g.fillStyle = s.c === RUB ? PAPER : INKS[s.c]; g.lineWidth = NIB[s.w] * (s.c === RUB ? 2.2 : 1); g.lineCap = g.lineJoin = 'round'; g.beginPath(); if (m === 2) { g.arc(p[0], p[1], g.lineWidth / 2, 0, 7); g.fill(); return; } g.moveTo(p[0], p[1]); for (let i = 2; i < m - 2; i += 2) g.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2); g.lineTo(p[m - 2], p[m - 1]); g.stroke(); },
    picture(t, cls) { const c = h('canvas', { class: cls || '', width: '480', height: '360', 'aria-hidden': 'true' }), g = c.getContext('2d'); if (g) { g.fillStyle = PAPER; g.fillRect(0, 0, 480, 360); g.scale(.48, .48); Ink.read(t).forEach((s) => Ink.line(g, s)); } return c; },
  };
  views.draw = () => {
    const F = seat('draw'), c = h('canvas', { class: 'gm-ink' }), g = c.getContext('2d'), base = document.createElement('canvas'), bg = base.getContext('2d'), clock = h('div', { class: 'gm-clock', role: 'timer' }, h('b', {})), told = h('div', { class: 'gm-told', 'aria-live': 'polite' }), paper = h('div', { class: 'gm-paper' }, c, clock, told), pane = h('div', { class: 'gm-d-pane' }), tiles = h('div', { class: 'gm-d-tiles', role: 'status' }), K = letters(press), box = h('div', { class: 'gm-draw' }, paper, pane); F.board.append(box);
    let lines = [], fixed = 0, ink = 0, nib = 1, pen = null, mode = '', gid = '', tick = 0, typed = '', watch = null, play = null, sentAt = 0, sendT = 0, sent = {}, hold = 0, ended = '', toldT = 0, hinted = false;
    const kdraw = () => 'beside.play.draw.' + O.room() + '.' + me, kguess = () => 'beside.play.guess.' + O.room() + '.' + me, D = () => now('draw'), at = () => { const d = D(); return d && !d.w ? G.draw.at(d) : null; }, keepInk = () => { const d = D(), a = at(); if (d && a && mode === 'pen') store.set(kdraw(), { id: d.id, n: a.n, s: Ink.fit(lines) }); };

    // The paper. Finished lines sit on their own sheet, so a frame only has to draw the one still growing.
    function size() { const R = paper.getBoundingClientRect(), k = Math.min(3, window.devicePixelRatio || 1), w = Math.round(R.width * k); if (!w || w === c.width) return; c.width = base.width = w; c.height = base.height = Math.round(w * .75); fixed = 0; draw(); }
    function draw() { if (!c.width) return; const s = c.width / 1000, live1 = pen || (play && !play.done) || (mode === 'watch' && lines.length) ? lines.length - 1 : lines.length; if (!fixed || fixed > Math.max(0, live1) + 1) { bg.setTransform(1, 0, 0, 1, 0, 0); bg.fillStyle = PAPER; bg.fillRect(0, 0, base.width, base.height); fixed = 1; } bg.setTransform(s, 0, 0, s, 0, 0); const upto = play && !play.done ? play.i : live1; while (fixed - 1 < upto) Ink.line(bg, lines[fixed++ - 1]); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(base, 0, 0); g.setTransform(s, 0, 0, s, 0, 0); if (play && !play.done) { if (lines[play.i]) Ink.line(g, lines[play.i], play.k); } else for (let i = Math.max(0, fixed - 1); i < lines.length; i++) Ink.line(g, lines[i]); }
    const run = mover((dt) => { if (play && !play.done) { play.left += dt * play.v; while (play.left >= 1 && !play.done) { const l = lines[play.i]; if (!l) { play.done = true; break; } const p = l.p, k = play.k; if (k * 2 >= p.length) { play.i++; play.k = 0; play.left -= 26; continue; } play.left -= k ? Math.max(1, Math.hypot(p[k * 2] - p[k * 2 - 2], p[k * 2 + 1] - p[k * 2 - 1])) : 1; play.k++; } } draw(); return !!(play && !play.done); });

    // Drawing: every line goes over live in small pieces, each saying where in the line it belongs.
    const spot = (e) => { const R = c.getBoundingClientRect(); return [clamp(Math.round((e.clientX - R.left) / R.width * 1000), 0, 1000), clamp(Math.round((e.clientY - R.top) / R.width * 1000), 0, 750)]; };
    function add(e) { const l = lines[lines.length - 1], p = l.p, [x, y] = spot(e), n = p.length; if (!n || Math.hypot(x - p[n - 2], y - p[n - 1]) >= 5) p.push(x, y); }
    function piece(i, o, end) { const a = at(), l = lines[i], n = l.p.length / 2, m = Math.min(n, o + 420); if (a && n > o) live({ t: 'ln', n: a.n, i, c: l.c, w: l.w, o, p: Ink.put(l.p, o, m) }); return m < n ? piece(i, m, end) : n; }
    function stream(end) { clearTimeout(sendT); if (!withMe('draw')) { sent = { all: 1 }; return; } const t = performance.now(); if (!end && t - sentAt < 95) { sendT = setTimeout(() => stream(1), 100); return; } sentAt = t; const i = lines.length - 1; if (i < 0) return; if (sent.all) return again1(); sent.k = piece(i, sent.i === i ? sent.k : 0, end); sent.i = i; }
    function again1() { const a = at(); sent = { i: lines.length - 1, k: 0 }; if (!a) return; live({ t: 'cut', n: a.n, k: 0 }); lines.forEach((l, i) => setTimeout(() => { if (mode === 'pen' && lines[i] === l) { const k = piece(i, 0, 1); if (i === sent.i) sent.k = Math.max(sent.k, k); } }, i * 25)); }
    c.addEventListener('pointerdown', (e) => { if (e.button || mode !== 'pen' || pen) return; e.preventDefault(); try { c.setPointerCapture(e.pointerId); } catch (x) { /* gone already */ } pen = { id: e.pointerId }; lines.push({ c: ink, w: nib, p: [] }); add(e); run.wake(); stream(); });
    c.addEventListener('pointermove', (e) => { if (!pen || pen.id !== e.pointerId) return; const l = e.getCoalescedEvents ? e.getCoalescedEvents() : []; (l.length ? l : [e]).forEach(add); run.wake(); stream(); });
    const up1 = (e) => { if (!pen || pen.id !== e.pointerId) return; pen = null; stream(1); run.wake(); keepInk(); tools(); }; c.addEventListener('pointerup', up1); c.addEventListener('pointercancel', up1);
    c.addEventListener('touchstart', (e) => { if (mode === 'pen') e.preventDefault(); }, { passive: false });
    function cut(k) { if (mode !== 'pen' || k < 0 || k >= lines.length) return; pen = null; lines.length = k; fixed = 0; const a = at(); if (a && withMe('draw')) live({ t: 'cut', n: a.n, k }); sent = sent.all ? sent : { i: k - 1, k: k ? lines[k - 1].p.length / 2 : 0 }; run.wake(); keepInk(); tools(); }
    const T1 = {}, bar = h('div', { class: 'gm-inks', role: 'group', 'aria-label': 'Pens' }, INKS.map((col, i) => (T1[i] = h('button', { type: 'button', class: 'gm-pot', style: '--k:' + col, 'aria-label': INK[i], onclick: () => { ink = i; tools(); } }, h('i', {})))), T1[RUB] = h('button', { type: 'button', 'aria-label': 'Rubber', title: 'Rubber', onclick: () => { ink = RUB; tools(); } }, ic('rub', 24)), T1.nib = h('button', { type: 'button', onclick: () => { nib = (nib + 1) % 3; tools(); } }, h('i', { class: 'gm-nib' })), T1.undo = h('button', { type: 'button', 'aria-label': 'Undo', title: 'Undo', onclick: () => cut(lines.length - 1) }, ic('undo', 24)), T1.bin = h('button', { type: 'button', 'aria-label': 'Start the paper again', title: 'Start the paper again', onclick: () => cut(0) }, ic('bin', 24)));
    function tools() { for (let i = 0; i <= RUB; i++) T1[i].setAttribute('aria-pressed', String(ink === i)); T1.nib.setAttribute('aria-label', 'Pen size: ' + ['thin', 'medium', 'thick'][nib]); T1.nib.title = 'Pen size'; T1.nib.dataset.n = nib; T1.nib.style.setProperty('--k', ink === RUB ? 'var(--ink)' : INKS[ink]); T1.undo.disabled = T1.bin.disabled = !lines.length; }

    // Guessing: the word's own shape waits to be filled, and a full row checks itself.
    const target = () => { const a = at(); return a && a.q ? a.q.x.toLowerCase() : ''; }, plain = (s) => s.replace(/[^a-z]/g, '');
    function shape(cls) { const w = target(), hint = left() < 30 ? 1 : 0; let i = 0; tiles.className = 'gm-d-tiles ' + (cls || ''); tiles.setAttribute('aria-label', plain(w).length + ' letters. ' + (typed ? 'You have typed ' + typed : '')); fill(tiles, w.split(' ').map((p) => h('span', {}, [...p].filter((q) => /[a-z]/.test(q)).map((q) => { const k = i++, v = typed[k]; return h('i', { 'aria-hidden': 'true', class: v ? 'full' : (k === typed.length ? 'now ' : '') + (!k && hint ? 'hint' : '') }, v || (!k && hint ? q : '')); })))); }
    function press(k) {
      if ((mode !== 'watch' && mode !== 'guess') || performance.now() < hold || !target()) return; const w = plain(target()); if (k === 'del') typed = typed.slice(0, -1); else if (/^[a-z]$/.test(k) && typed.length < w.length) typed += k; else return; shape(); if (typed.length < w.length) return;
      const d = D(), a = at(), x = typed; if (x === w || Draw.right(x, target())) { const ms = Math.round(clamp(80 - left(), .5, 80) * 1000); shape('yes'); buzz([20, 40, 40]); hold = performance.now() + 700; const live1 = mode === 'watch' || (watch && watch.n === a.n && watch.on); setTimeout(() => { const q = { k: 'got', id: d.id, n: a.n, ms, c: live1 ? 1 : 0 }, e = G.draw.act(D(), { ...q, by: me }); if (e) { store.set(kguess(), null); send('draw', q, e.w ? 'Guessed your last drawing. See who won' : ''); } }, calm() ? 0 : 620); return; }
      if (withMe('draw')) live({ t: 'gs', n: a.n, x }); const close1 = Draw.close(x, target()); say1(close1 ? 'Very close' : 'Not ' + x); shape('no'); buzz(30); hold = performance.now() + 420; setTimeout(() => { typed = ''; hold = 0; if (mode === 'watch' || mode === 'guess') shape(); }, 420);
    }
    function say1(x) { clearTimeout(toldT); told.replaceChildren(h('span', {}, x)); toldT = setTimeout(() => told.replaceChildren(), 2600); }

    // The clock is the same for both while they play together; a drawing guessed later gets its own.
    let own = null; const left = () => { const a = at(); if (!a || !a.q) return 80; if (mode === 'guess' && own) return clamp(80 - (own.used + (own.from ? U.now() - own.from : 0)) / 1000, 0, 80); return clamp(80 - (U.now() - a.q.at) / 1000, 0, 80); };
    function beat() {
      const a = at(), s = Math.ceil(left()), b = clock.firstElementChild; if (b.textContent !== String(s)) { b.textContent = s; clock.style.setProperty('--v', s / 80); clock.classList.toggle('low', s <= 10); if (s <= 30 && !hinted && (mode === 'watch' || mode === 'guess')) { hinted = true; shape(); } if (s > 30) hinted = false; if (mode === 'guess' && own && own.from) store.set(kguess(), { ...own, used: own.used + U.now() - own.from, from: 0 }); }
      if (!a || s > 0) return; if (mode === 'pen') return done1();
      if (mode === 'guess' || (mode === 'watch' && a.q.s != null)) { if (performance.now() < hold) return; const d = D(), q = { k: 'miss', id: d.id, n: a.n }, e = G.draw.act(d, { ...q, by: me }); store.set(kguess(), null); own = null; if (e) send('draw', q, e.w ? 'Finished your last drawing. See who won' : ''); }
      else if (mode === 'watch' && U.now() - a.q.at > 90000) F.say('Waiting for the drawing', O.them() + ' may have lost the line.');
    }
    function ticking(v) { if (v && !tick) { tick = setInterval(beat, 250); beat(); } if (!v && tick) { clearInterval(tick); tick = 0; } clock.hidden = !v; }
    function done1() { const d = D(), a = at(); if (!d || !a || mode !== 'pen') return; pen = null; if (!lines.length) { if (left() > 0) return; return up(); } store.set(kdraw(), null); const s = Ink.fit(lines); mode = ''; send('draw', { k: 'drawn', id: d.id, n: a.n, s }, 'Drew something for you to guess'); }

    // What is on the screen: a choice of words, the paper, or the four drawings at the end.
    const how1 = (d, n) => { const q = d.r[n], who = other(Draw.by(d, n)); return q.ok ? name(who) + ' got it in ' + ((q.ms || 0) < 1500 ? 'one second' : Math.round(q.ms / 1000) + ' seconds') : name(who) + ' didn’t get it'; };
    const lastOne = (d, n) => { const q = d.r[n - 1]; return q ? h('div', { class: 'gm-d-last' }, q.s || lines.length ? Ink.picture(q.s != null ? q.s : Ink.text(lines), 'gm-d-pic') : null, h('div', {}, h('b', {}, cap(q.x)), h('small', {}, how1(d, n - 1)))) : null; };
    function to(m, paper1, tray) { if (mode !== m) { mode = m; told.replaceChildren(); } paper.hidden = !paper1; pane.hidden = !!paper1; F.tray.hidden = !tray; if (tray && !tray.isConnected) F.tray.replaceChildren(...(tray === K.el ? [tiles, K.el] : [tray])); c.classList.toggle('pen', m === 'pen'); if (paper1) size(); }
    function up() {
      const d = D(); if (F.start(d)) { to('none', 0, 0); fill(pane); ticking(false); return; } if (gid !== d.id) { gid = d.id; lines = []; fixed = 0; watch = null; own = null; play = null; typed = ''; }
      const { p } = Draw.points(d), tally = (r) => (p[r] ? cap(num(p[r])) + ' guessed' : ''), nm = O.them(); F.who(d.w ? '' : G.draw.turn(d), { [me]: tally(me), [them]: tally(them) });
      for (let n = 0; n < d.r.length; n++) if (d.r[n].done && d.r[n].s == null && Draw.by(d, n) === me) { const q = store.get(kdraw()), s = q && q.id === d.id && q.n === n ? q.s : lines.length && mode === 'pen' ? Ink.fit(lines) : ''; store.set(kdraw(), null); if (mode === 'pen') mode = ''; send('draw', { k: 'drawn', id: d.id, n, s }); return; } // guessed before I was done: the drawing is still kept
      if (d.w) { ticking(false); to('end', 0, 0); if (ended !== d.id + d.r.map((q) => (q.s == null ? 0 : 1))) { ended = d.id + d.r.map((q) => (q.s == null ? 0 : 1)); fill(pane, h('div', { class: 'gm-d-all' }, d.r.map((q, n) => h('figure', {}, Ink.picture(q.s, 'gm-d-pic'), h('figcaption', {}, h('b', {}, cap(q.x)), h('small', {}, how1(d, n))))))); } F.end(d, '', p.host === p.guest && d.w !== 'draw' ? 'Level on guesses, so the quicker one wins.' : ''); return; }
      const a = G.draw.at(d), mine = a.by === me, key1 = d.id + a.n;
      if (a.st === 'pick') {
        ticking(false); const was = mode; to('pick', 0, 0); const k = store.get(kdraw() + '.w') || {}, w = k.id === key1 && Array.isArray(k.w) && k.w.every((x) => THINGS[x]) ? k.w : Draw.pick3(d.u, Math.random); if (mine && k.id !== key1) store.set(kdraw() + '.w', { id: key1, w });
        if (was !== 'pick' || pane.dataset.k !== key1 + mine + !!d.r.length) { pane.dataset.k = key1 + mine + !!d.r.length; fill(pane, lastOne(d, a.n), mine ? h('div', { class: 'gm-d-pick' }, h('h3', {}, 'Pick one to draw'), w.map((x) => h('button', { type: 'button', onclick: () => { const q = { k: 'pick', id: d.id, n: a.n, x, at: U.now() }; lines = []; fixed = 0; sent = {}; store.set(kdraw() + '.w', null); if (send('draw', q)) buzz(10); } }, cap(THINGS[x])))) : a.n ? null : h('span', { class: 'gm-note-art', html: art('draw') })); lines = []; fixed = 0; watch = null; own = null; play = null; typed = ''; }
        F.acts(''); if (mine) F.say(a.n ? 'Your turn to draw' : 'You draw first', withMe('draw') ? nm + ' guesses as you draw.' : nm + ' can guess it later.'); else F.say(withMe('draw') ? nm + ' is picking a word' : nm + ' draws next', withMe('draw') ? 'Get ready to guess.' : 'You guess as soon as it is there.'); return;
      }
      if (a.st === 'draw' && mine) {
        if (mode !== 'pen') { const q = store.get(kdraw()); if (!lines.length && q && q.id === d.id && q.n === a.n) { lines = Ink.read(q.s); fixed = 0; } sent = { all: 1 }; }
        if (left() <= 0) { if (lines.length) { mode = 'pen'; return done1(); } ticking(false); to('idle', 0, 0); pane.dataset.k = ''; fill(pane, h('div', { class: 'gm-d-pick' }, h('h3', {}, cap(a.q.x)), big('Start drawing', () => { send('draw', { k: 'again', id: d.id, n: a.n, at: U.now() }); }))); F.say('Your drawing is waiting', 'You get the full 80 seconds.'); F.acts(''); return; }
        to('pen', 1, bar); tools(); ticking(true); run.wake(); if (sent.all && withMe('draw')) again1(); F.say('Draw: ' + a.q.x, withMe('draw') ? nm + ' is guessing.' : nm + ' guesses it later.'); F.acts('pen', () => big('Done', done1)); return;
      }
      if (mine) { ticking(false); if (mode !== 'mine') { lines = Ink.read(a.q.s); fixed = 0; } to('mine', 1, 0); run.wake(); F.say(withMe('draw') ? nm + ' is still guessing' : nm + ' guesses next', 'You drew ' + a.q.x + '.'); F.acts(''); return; }
      if (a.st === 'draw') {
        if (!watch || watch.n !== a.n) { watch = { n: a.n, on: U.now() - a.q.at < 12000 }; lines = []; fixed = 0; typed = ''; if (withMe('draw')) live({ t: 'need', n: a.n }); }
        to('watch', 1, K.el); K.on(true); ticking(left() > 0 || withMe('draw')); shape(); run.wake(); F.say(withMe('draw') ? nm + ' is drawing' : nm + ' has not finished drawing', withMe('draw') ? 'Type your guess.' : 'It waits here for you.'); F.acts(''); return;
      }
      // the drawing is finished: go on with the same clock if I was there from the start, or begin when I am ready
      if (watch && watch.n === a.n && watch.on && left() > 0 && mode !== 'guess') { if (!watch.full) { watch.full = true; lines = Ink.read(a.q.s); fixed = 0; } to('watch', 1, K.el); K.on(true); ticking(true); shape(); run.wake(); F.say('The drawing is done', 'Type your guess.'); F.acts(''); return; }
      if (watch && watch.n === a.n && watch.on && mode === 'watch') { ticking(true); return; }
      if (!own || own.id !== key1) { const q = store.get(kguess()); own = q && q.id === key1 ? { ...q, from: 0, used: Math.min(q.used || 0, 70000) } : { id: key1, used: 0, from: 0 }; }
      if (!own.from) { ticking(false); lines = Ink.read(a.q.s); fixed = 0; to('ready', 0, 0); pane.dataset.k = ''; fill(pane, lastOne(d, a.n), h('div', { class: 'gm-d-pick' }, h('span', { class: 'gm-note-art', html: art('draw') }), h('h3', {}, nm + ' drew something'), big(own.used ? 'Carry on' : 'Start guessing', () => { own.from = U.now(); typed = ''; const len = lines.reduce((n, l) => { for (let i = 2; i < l.p.length; i += 2) n += Math.hypot(l.p[i] - l.p[i - 2], l.p[i + 1] - l.p[i - 1]); return n + 26; }, 0); play = own.used || calm() ? null : { i: 0, k: 0, left: 0, v: len / clamp(len / 900, 3, 16), done: false }; up(); }))); F.say('Your turn to guess', 'You have ' + Math.round(80 - own.used / 1000) + ' seconds.'); F.acts(''); return; }
      to('guess', 1, K.el); K.on(true); ticking(true); shape(); run.wake(); F.say('What is it?', 'Type your guess.'); F.acts('');
    }
    const ro = window.ResizeObserver ? new ResizeObserver(size) : null; if (ro) ro.observe(F.board);
    return { el: F.el, up, size, met() { const a = at(); if (a && mode === 'watch' && withMe('draw') && a.st === 'draw') live({ t: 'need', n: a.n }); up(); },
      hear(m) {
        const a = at(); if (!a || m.n !== a.n) return; if (m.t === 'gs' && typeof m.x === 'string') { if (a.by === me) say1(O.them() + ' says ' + m.x.slice(0, 24)); return; } if (m.t === 'need') { if (mode === 'pen' && lines.length) again1(); return; } if (mode !== 'watch' || (watch && watch.full)) return;
        if (m.t === 'cut') { lines.length = Math.min(lines.length, clamp(m.k | 0, 0, 999)); fixed = 0; run.wake(); }
        else if (m.t === 'ln' && typeof m.p === 'string' && Number.isInteger(m.i) && m.i >= 0 && m.o >= 0) { if (m.i > lines.length || (lines[m.i] ? lines[m.i].p.length / 2 : 0) < m.o) { if (!watch.ask || U.now() - watch.ask > 1500) { watch.ask = U.now(); live({ t: 'need', n: a.n }); } return; } const l = lines[m.i] || (lines[m.i] = { c: clamp(m.c | 0, 0, RUB), w: clamp(m.w | 0, 0, 2), p: [] }); if (!m.o) { l.c = clamp(m.c | 0, 0, RUB); l.w = clamp(m.w | 0, 0, 2); } l.p.length = m.o * 2; l.p.push(...Ink.get(m.p)); if (m.i < fixed - 1) fixed = 0; run.wake(); }
      },
      wake(v) { if (v) { fixed = 0; run.wake(); if (tick) beat(); } }, close() { if (mode === 'pen') { stream(1); keepInk(); } if (own && own.from) store.set(kguess(), { ...own, used: own.used + U.now() - own.from, from: 0 }); run.stop(); ticking(false); clearTimeout(sendT); clearTimeout(toldT); if (ro) ro.disconnect(); },
      key(e) { if (mode !== 'watch' && mode !== 'guess') { if (mode === 'pen' && e.key === 'Backspace') { cut(lines.length - 1); return true; } return false; } const k = letterOf(e); if (!k || k === 'enter') return false; press(k); return true; }, test: { st: () => ({ mode, n: lines.length, left: left(), pts: lines.reduce((n, l) => n + l.p.length / 2, 0), text: Ink.text(lines) }) } };
  };

  // ---------- table tennis ----------
  // Whoever the ball comes to always sees its whole flight, and only that side says if it was met. The one who hit it sees
  // it fly a little longer, by the time the line takes there and back, so the answer comes as it lands.
  // Across the table x runs from -1 to 1, y from my end (0) to theirs (1), heights in the same unit as x.
  views.tennis = () => {
    const F = seat('tennis'), c = h('canvas', { class: 'gm-tt', tabindex: '0', role: 'application', 'aria-label': 'Table tennis. Left and right arrows move your bat, space serves.' }), g = c.getContext('2d'), head = h('div', { class: 'gm-tt-face' }, face(them)), call1 = h('div', { class: 'gm-tt-call', 'aria-hidden': 'true' }), box = h('div', { class: 'gm-tennis' }, c, head, call1); F.board.append(box);
    const REACH = .25, EARLY = 60, LATE = 120, REST = 1500, ms = () => performance.now();
    let W = 0, H = 0, k = 1, cx = 0, hn = 1, Yn = 0, Yf = 0, s = .5, bed = null, net = null, phase = 'none', ball = null, rid = '', hits = 0, gid = '', n = -1, rtt = 220, trips = [], pingT = 0, bat = { x: 0, y: 0 }, past = [], foe = { x: 0, to: 0 }, keyX = 0, keyT = 0, sentX = 9, sentAt = 0, from = null, rings = [], flash = [0, 0], pointT = 0, seenAt1 = 0, serveOk = false, late = null, since = 0;
    const w1 = (y) => 1 + y * (1 / s - 1), X = (x, y) => cx + x * hn / w1(y), Y = (y, z) => Yn - (Yn - Yf) * (1 - 1 / w1(y)) / (1 - s) - (z || 0) * hn / w1(y);
    function size() {
      const R = box.getBoundingClientRect(); if (R.width < 40 || R.height < 40 || (R.width === W && R.height === H)) return; W = R.width; H = R.height; k = Math.min(3, window.devicePixelRatio || 1); c.width = Math.round(W * k); c.height = Math.round(H * k); cx = W / 2; s = W > H ? .56 : .5; hn = Math.min(W * .43, H * .62); Yn = H * .84; Yf = Yn - Math.min(H * .56, hn * (W > H ? 1.25 : 1.75)); Yf = Math.max(Yf, H * .24, Math.min(64, hn * .34) + hn * s * .42 + 8); bed = scene(); net = mesh(); draw();
    }
    const sheet1 = () => { const q = document.createElement('canvas'), x = q.getContext('2d'); q.width = c.width; q.height = c.height; x.scale(k, k); return [q, x]; }, quad = (x, a) => { x.beginPath(); a.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); x.closePath(); };
    function scene() {
      const [q, x] = sheet1(); let gr = x.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#35506B'); gr.addColorStop(.5, '#24384F'); gr.addColorStop(1, '#16243A'); x.fillStyle = gr; x.fillRect(0, 0, W, H); gr = x.createRadialGradient(cx, Yf, 10, cx, Yf, Math.max(W, H) * .7); gr.addColorStop(0, 'rgba(255,226,170,.24)'); gr.addColorStop(1, 'rgba(255,226,170,0)'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
      const fl = Yf + (Yn - Yf) * .3; gr = x.createLinearGradient(0, fl, 0, H); gr.addColorStop(0, 'rgba(10,18,32,.0)'); gr.addColorStop(.2, 'rgba(10,18,32,.34)'); gr.addColorStop(1, 'rgba(10,18,32,.55)'); x.fillStyle = gr; x.fillRect(0, fl, W, H - fl);
      x.save(); x.shadowColor = 'rgba(6,12,24,.55)'; x.shadowBlur = hn * .16 * k; x.shadowOffsetX = 9000; x.translate(-9000 / k, 0); x.fillStyle = '#000'; quad(x, [[X(-1.02, 0), Y(0) + hn * .36], [X(-1, 1), Y(1) + hn * .16], [X(1, 1), Y(1) + hn * .16], [X(1.02, 0), Y(0) + hn * .36]]); x.fill(); x.restore(); // only the soft shadow of it lands on the floor
      const leg = (a, b, u) => { x.fillStyle = '#0E1828'; x.fillRect(X(a, b) - u / 2, Y(b), u, hn * .42 / w1(b)); }; leg(-.8, 1, hn * .035); leg(.8, 1, hn * .035); leg(-.82, .02, hn * .06); leg(.82, .02, hn * .06); quad(x, [[X(-1, 0), Y(0)], [X(1, 0), Y(0)], [X(1, 0), Y(0) + hn * .055], [X(-1, 0), Y(0) + hn * .055]]); x.fillStyle = '#132C52'; x.fill();
      const top = [[X(-1, 0), Y(0)], [X(-1, 1), Y(1)], [X(1, 1), Y(1)], [X(1, 0), Y(0)]]; gr = x.createLinearGradient(0, Yf, 0, Yn); gr.addColorStop(0, '#3E78BE'); gr.addColorStop(1, '#25579A'); quad(x, top); x.fillStyle = gr; x.fill(); x.save(); x.clip(); gr = x.createRadialGradient(cx - hn * .3, Yf, 4, cx, Yf + (Yn - Yf) * .4, hn * 1.3); gr.addColorStop(0, 'rgba(255,255,255,.2)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, W, H); x.restore();
      x.fillStyle = 'rgba(255,255,255,.92)'; const e = .028; for (const [a, b] of [[-1, -1 + e], [1 - e, 1], [-e / 4, e / 4]]) { quad(x, [[X(a, 0), Y(0)], [X(a, 1), Y(1)], [X(b, 1), Y(1)], [X(b, 0), Y(0)]]); x.fill(); } for (const [a, b] of [[0, .014], [.982, 1]]) { quad(x, [[X(-1, a), Y(a)], [X(-1, b), Y(b)], [X(1, b), Y(b)], [X(1, a), Y(a)]]); x.fill(); } return q;
    }
    function mesh() { const [q, x] = sheet1(), a = X(-1.1, .5), b = X(1.1, .5), lo = Y(.5), hi = Y(.5, .2), n1 = 30; x.fillStyle = 'rgba(12,28,54,.34)'; x.fillRect(a, hi, b - a, lo - hi); x.strokeStyle = 'rgba(255,255,255,.3)'; x.lineWidth = .8; x.beginPath(); for (let i = 1; i < n1; i++) { const u = a + (b - a) * i / n1; x.moveTo(u, hi); x.lineTo(u, lo); } for (let i = 1; i < 4; i++) { const u = hi + (lo - hi) * i / 4; x.moveTo(a, u); x.lineTo(b, u); } x.stroke(); x.fillStyle = '#fff'; x.fillRect(a, hi - 1, b - a, Math.max(2.500, hn * .022)); x.fillStyle = '#0E1828'; x.fillRect(a - 3, hi - 2, 4, lo - hi + 6); x.fillRect(b - 1, hi - 2, 4, lo - hi + 6); return q; }
    // Where the ball is, u of the way from the one who hit it: a hop, a bounce, a smaller hop.
    function where(b, u) { const x = b.x0 + (b.x1 - b.x0) * u + b.c * Math.sin(Math.PI * clamp(u, 0, 1)) * .5, hop = (a, z, e, top, q) => { const t = (u - a) / (e - a); return z * (1 - t) + q * t + 4 * top * t * (1 - t); }; const z = b.serve ? (u < .2 ? hop(0, .24, .2, .02, 0) : u < .76 ? hop(.2, 0, .76, .34, 0) : hop(.76, 0, 1.24, .26, 0)) : u < .76 ? hop(0, .22, .76, .3, 0) : hop(.76, 0, 1.24, .27, 0); return { x, y: b.mine ? u : 1 - u, z: u > 1.24 ? -(u - 1.24) * 3 : z }; }
    const paddle = (x, y, z, r, col, tilt, fl) => { const px = X(x, y), py = Y(y, z), R = r * hn / w1(y); g.save(); g.translate(px, py); g.rotate(tilt); g.shadowColor = 'rgba(4,10,22,.45)'; g.shadowBlur = 10 * k; g.shadowOffsetY = 4 * k; g.fillStyle = '#D6A46A'; const hw = R * .24; g.beginPath(); if (g.roundRect) g.roundRect(-hw, R * .75, hw * 2, R * 1.05, hw * .6); else g.rect(-hw, R * .75, hw * 2, R * 1.05); g.fill(); g.fillStyle = '#E9C492'; g.beginPath(); g.arc(0, 0, R * 1.07, 0, 7); g.fill(); g.shadowColor = 'transparent'; const q = g.createRadialGradient(-R * .3, -R * .4, R * .1, 0, 0, R); q.addColorStop(0, col[1]); q.addColorStop(1, col[0]); g.fillStyle = q; g.beginPath(); g.arc(0, 0, R * .97, 0, 7); g.fill(); if (fl > 0) { g.globalAlpha = fl; g.strokeStyle = '#fff'; g.lineWidth = R * .14; g.beginPath(); g.arc(0, 0, R * (1.12 + (1 - fl) * .35), 0, 7); g.stroke(); } g.restore(); };
    function draw() {
      if (!bed) return; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(bed, 0, 0); g.setTransform(k, 0, 0, k, 0, 0); const p = ball && ball.at, show = p && ball.a > 0, d = now('tennis'), mineServe = phase === 'serve' && d && G.tennis.serves(d) === me, theirServe = phase === 'serve' && d && !mineServe;
      const shade = () => { if (!show || Math.abs(p.x) > 1.02 || p.y > 1.01 || p.y < -.01) return; const R = .05 * hn / w1(p.y); g.fillStyle = 'rgba(6,16,36,' + .42 * ball.a / (1 + p.z * 1.5) + ')'; g.beginPath(); g.ellipse(X(p.x, p.y), Y(p.y), R * (1.1 + p.z * .5), R * .42, 0, 0, 7); g.fill(); };
      const orb = (x, y, z, a) => { const R = .052 * hn / w1(y), q = g.createRadialGradient(X(x, y) - R * .35, Y(y, z) - R * .4, R * .1, X(x, y), Y(y, z), R); q.addColorStop(0, '#fff'); q.addColorStop(1, '#D9DEE8'); g.globalAlpha = a; g.fillStyle = q; g.beginPath(); g.arc(X(x, y), Y(y, z), R, 0, 7); g.fill(); g.globalAlpha = 1; }, tailOf = () => { if (!ball.tail) return; ball.tail.forEach((q, i) => orb(q.x, q.y, q.z, ball.a * .05 * (i + 1))); };
      for (const r of rings) { g.strokeStyle = 'rgba(255,255,255,' + .6 * (1 - r.t) + ')'; g.lineWidth = 2; g.beginPath(); g.ellipse(X(r.x, r.y), Y(r.y), hn / w1(r.y) * (.05 + r.t * .13), hn / w1(r.y) * (.02 + r.t * .05), 0, 0, 7); g.stroke(); }
      shade(); paddle(foe.x, 1.03, .16, .17, TINT[them], .16 - foe.x * .25, flash[1]); if (theirServe) orb(foe.x + .02, 1, .3, 1); if (show && p.y > .5) { tailOf(); orb(p.x, p.y, p.z, ball.a); } g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(net, 0, 0); g.setTransform(k, 0, 0, k, 0, 0);
      if (show && p.y <= .5 && p.y > .02) { tailOf(); orb(p.x, p.y, p.z, ball.a); } paddle(bat.x, bat.y, .1, .175, TINT[me], -.16 + bat.x * .22, flash[0]); if (mineServe) orb(bat.x, bat.y, .14 + .05 * Math.abs(Math.sin(ms() / 420)), 1); if (show && p.y <= .02) orb(p.x, p.y, p.z, ball.a);
      const f = Math.min(64, hn * .34); head.style.width = head.style.height = f + 'px'; head.style.transform = 'translate(' + (X(foe.x * .8, 1.1) - f / 2).toFixed(1) + 'px,' + (Y(1.05, .42) - f).toFixed(1) + 'px)';
    }
    const run = mover((dt) => {
      const t0 = ms(); let more = false; if (keyX) { swing(clamp(bat.x + keyX * 2.7 * dt, -1.3, 1.3), 0); more = true; if (t0 > keyT) keyX = 0; }
      const gap = foe.to - foe.x; if (Math.abs(gap) > .004) { foe.x += gap * Math.min(1, dt * 14); more = true; } flash = flash.map((v) => Math.max(0, v - dt * 4.5)); rings = rings.filter((r) => (r.t += dt * 2.6) < 1); if (flash[0] || flash[1] || rings.length) more = true;
      if (ball && ball.t0) {
        const t = t0 - ball.t0, slow = ball.mine ? ball.T + rttOf() : ball.T, was = ball.u; let u = t / slow; if (ball.mine && !ball.gone && u > 1) u = 1 + (1 - Math.exp(-(t - slow) / 260)) * .06; ball.u = u; const p = where(ball, u); if (from) { const m = clamp(t / 150, 0, 1); p.x = from.x + (p.x - from.x) * m; p.y = from.y + (p.y - from.y) * m; p.z = from.z + (p.z - from.z) * m; if (m === 1) from = null; } ball.tail.push(ball.at || p); if (ball.tail.length > 5) ball.tail.shift(); ball.at = p; for (const b of ball.serve ? [.2, .76] : [.76]) if (was < b && u >= b) rings.push({ x: p.x, y: p.y, t: 0 });
        if (phase === 'in') { if (t >= ball.T - EARLY && t <= ball.T + LATE && Math.abs(p.x - bat.x) < REACH) hit(p); else if (t > ball.T + LATE) { if (t0 - seenAt1 > 400) { live({ t: 'let', n, r: rid }); again1('That one got lost'); } else missed(); } }
        else if (phase === 'out' && t > slow + 2800) again1('The line dropped');
        if (phase === 'point' || ball.gone) { ball.a = clamp(1.6 - (u - 1) * 3, 0, 1); if (!ball.a) ball = null; } more = true;
      }
      seenAt1 = t0; if (phase === 'serve') { const d = now('tennis'); if (d && G.tennis.serves(d) === me && !calm() && t0 - since < 6000) more = true; } else since = t0; draw(); return more;
    });
    const rttOf = () => clamp(rtt, 40, 520), pace = (i) => Math.max(420, 1080 - i * 56);
    function fly(b) { ball = { u: 0, a: 1, tail: [], gone: false, ...b, t0: ms() }; run.wake(); }
    // My bat: where it is and how fast it moves, which is what aims the ball.
    function swing(x, y) { const t = ms(); bat.x = x; bat.y = y; past.push([t, x, y]); while (past.length > 2 && t - past[0][0] > 110) past.shift(); if (withMe('tennis') && t - sentAt > 120 && Math.abs(x - sentX) > .03) { sentAt = t; sentX = x; live({ t: 'bat', x: Math.round(x * 100) / 100 }); } run.wake(); }
    const speed = () => { const a = past[0], b = past[past.length - 1], t = ms(); if (!a || a === b || t - b[0] > 130) return [0, 0]; const q = Math.max(16, b[0] - a[0]) / 1000; return [(b[1] - a[1]) / q, (b[2] - a[2]) / q]; };
    function strike(x, i) { const [vx, vy] = speed(), power = clamp(vy * .5, 0, 1), x1 = clamp((x - bat.x) / REACH * .62 + vx * .2 + x * -.1 + (Math.random() - .5) * .18, -.86, .86), T = Math.round(pace(i) * (1 - .16 * power)), c1 = clamp(vx * .09, -.5, .5), R = (v) => Math.round(v * 1000) / 1000; hits = i; flash[0] = 1; buzz(10); live({ t: 'hit', n, r: rid, k: i, x: R(x), x1: R(x1), T, c: R(c1) }); return { x0: x, x1, T, c: c1, mine: true, serve: !i }; }
    function hit(p) { from = null; fly(strike(clamp(p.x, -1.2, 1.2), hits + 1)); phase = 'out'; words(); }
    function serve() { const d = now('tennis'); if (phase !== 'serve' || !d || d.w || G.tennis.serves(d) !== me || !withMe('tennis')) return; rid = U.newId().slice(0, 6); from = null; fly(strike(clamp(bat.x, -.9, .9), 0)); phase = 'out'; words(); }
    function missed() { ball.gone = true; const d = now('tennis'); live({ t: 'out', n, r: rid }); buzz(40); if (d) send('tennis', { k: 'pt', id: d.id, n, to: them }); }
    function again1(x) { phase = 'serve'; ball = null; from = null; rid = ''; shout(x); words(); run.wake(); }
    function shout(x) { call1.replaceChildren(h('b', {}, x)); }
    function heard(m) { // their ball is on its way to me
      foe.to = clamp(-m.x, -1.3, 1.3); foe.x += (foe.to - foe.x) * .7; flash[1] = 1; from = ball && ball.at && !ball.gone ? { ...ball.at } : null; hits = m.k; rid = m.r; clearTimeout(pointT); call1.replaceChildren(); fly({ x0: clamp(-m.x, -1.2, 1.2), x1: clamp(-m.x1, -.95, .95), T: clamp(m.T, 420, 1500), c: clamp(-m.c || 0, -.6, .6), mine: false, serve: !m.k }); phase = 'in'; words();
    }
    function words() {
      const d = now('tennis'); if (!d) return; const sv = G.tennis.serves(d); F.who(d.w ? '' : phase === 'serve' ? sv : '', { [me]: !d.w && sv === me ? 'Serves' : '', [them]: !d.w && sv === them ? 'Serves' : '' }, d.s); if (d.w) return;
      if (phase === 'in' || phase === 'out') F.say('Rally', hits > 1 ? cap(num(hits)) + ' hits' : ''); else if (phase === 'serve') F.say(sv === me ? 'Your serve' : O.them() + ' serves', sv === me ? 'Move your bat, then tap.' : 'Get ready.'); else if (phase === 'point') F.say(late === me ? 'Your point' : O.them() + '’s point'); F.acts('');
    }
    function up() {
      const d = now('tennis'); if (F.start(d)) { phase = 'none'; ball = null; draw(); return; } const m = G.tennis.n(d); box.classList.toggle('live', withMe('tennis') && !d.w);
      if (gid !== d.id) { gid = d.id; n = m; ball = null; phase = 'serve'; clearTimeout(pointT); call1.replaceChildren(); }
      if (d.w) { n = m; phase = 'end'; if (ball) ball.gone = true; F.cover(''); call1.replaceChildren(); words(); F.end(d, '', cap(num(d.s[d.w])) + ' to ' + num(d.s[other(d.w)]) + '.'); run.wake(); return; }
      if (!withMe('tennis')) { phase = 'wait'; ball = null; const here = U.here[them] > 0; F.cover('wait' + here, () => { const b = big('Ask ' + O.them(), async () => { b.disabled = true; try { if (U.here[them]) iAm(1); else await U.nudge(); b.textContent = 'Asked'; } catch (e) { O.note(e.message); } setTimeout(() => { b.disabled = false; b.textContent = 'Ask ' + O.them(); }, 21000); }); return [h('span', { class: 'gm-note-art', html: art('tennis') }), h('p', {}, 'This one needs you both. It starts as soon as ' + O.them() + ' opens it.'), b]; }); F.say('Waiting for ' + O.them()); F.who('', null, d.s); F.acts(''); draw(); return; }
      F.cover(''); if (phase === 'wait' || phase === 'none') { phase = 'serve'; n = m; }
      if (m !== n) { late = m > n && lastS && d.s[me] > lastS[me] ? me : them; n = m; phase = 'point'; if (ball) ball.gone = true; shout(late === me ? 'Your point' : O.them() + '’s point'); if (late === me) buzz(16); clearTimeout(pointT); pointT = setTimeout(() => { if (phase === 'point') { phase = 'serve'; ball = null; call1.replaceChildren(); words(); run.wake(); if (early && early.n === n) { const q = early; early = null; heard(q); } } }, REST); }
      lastS = { ...d.s }; words(); run.wake();
    }
    let lastS = null, early = null;
    const move = (e) => { const R = c.getBoundingClientRect(), touch = e.pointerType !== 'mouse', y = e.clientY - R.top - (touch ? 54 : 0); swing(clamp((e.clientX - R.left - cx) / hn, -1.3, 1.3), clamp((Yn - y) / Math.max(60, Yn - Yf) * .3, -.1, .16)); };
    c.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); c.focus({ preventScroll: true }); try { c.setPointerCapture(e.pointerId); } catch (x) { /* gone already */ } serveOk = phase === 'serve'; move(e); }); c.addEventListener('pointermove', move); c.addEventListener('pointerup', (e) => { if (serveOk) { move(e); serve(); } serveOk = false; }); c.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    const keyUp = (e) => { if ((e.key === 'ArrowLeft' && keyX < 0) || (e.key === 'ArrowRight' && keyX > 0)) keyX = 0; }; addEventListener('keyup', keyUp);
    const ping = () => { if (V && V.id === 'tennis' && withMe('tennis') && document.visibilityState === 'visible') live({ t: 'pi', a: Math.round(ms()) }); }; pingT = setInterval(ping, 2500); setTimeout(ping, 300);
    const ro = window.ResizeObserver ? new ResizeObserver(size) : null; if (ro) ro.observe(box);
    return { el: F.el, up, size, met() { ping(); up(); },
      hear(m) {
        if (m.t === 'pi') return void live({ t: 'po', a: m.a }); if (m.t === 'po') { const q = ms() - m.a; if (q > 0 && q < 4000) { trips.push(q); if (trips.length > 6) trips.shift(); rtt = [...trips].sort((a, b) => a - b)[Math.floor((trips.length - 1) / 2)]; } return; }
        if (m.t === 'bat' && isNum(m.x)) { foe.to = clamp(-m.x, -1.3, 1.3); run.wake(); return; } const d = now('tennis'); if (!d || d.w) return;
        if (m.t === 'hit' && [m.x, m.x1, m.T, m.k].every(isNum) && typeof m.r === 'string') { if (!m.k) { if (m.n === n && G.tennis.serves(d) === them && phase !== 'in') { if (phase === 'wait') { theirs = { g: 'tennis', at: U.now() }; up(); } heard(m); } else if (m.n > n || phase === 'point') early = m; } else if (m.n === n && m.r === rid && phase === 'out' && m.k === hits + 1) heard(m); }
        else if (m.t === 'out' && m.n === n && m.r === rid && ball && phase === 'out') { ball.gone = true; ball.t0 += Math.max(0, ms() - ball.t0 - ball.T - rttOf()); run.wake(); } else if (m.t === 'let' && m.r === rid && (phase === 'out' || phase === 'in')) again1('Same point again');
      },
      wake(v) { if (v) { seenAt1 = 0; draw(); run.wake(); } }, close() { run.stop(); clearInterval(pingT); clearTimeout(pointT); removeEventListener('keyup', keyUp); if (ro) ro.disconnect(); },
      key(e) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { keyX = e.key === 'ArrowLeft' ? -1 : 1; keyT = ms() + 700; run.wake(); return true; } if ((e.key === ' ' || e.key === 'Enter') && phase === 'serve' && !(document.activeElement && document.activeElement.closest('button'))) { if (!e.repeat) serve(); return true; } return false; },
      test: { swing, serve, st: () => ({ phase, hits, n, rtt: Math.round(rtt), ball: ball && { ...ball.at, u: ball.u, mine: ball.mine, x1: ball.x1, T: ball.T }, bat: bat.x }) } };
  };

  // What the bigger games' own files work with.
  const _ = { G, Four, Chess, Pool, Draw, Word, Same, Ink, runOf, now, send, live: () => V, views, h, ic, P, svgEl, fill, seat, big, sure, face, name, whose, num, cap, other, clamp, isObj, isRole, whole, each, ROLES, calm, buzz, confetti, mover, layer, die, wait, from, store, stuck, withMe, tell: live, over, art, close: () => close(), room: () => O.room(), them: () => O.them(), who: () => ({ me, them }), inCall: () => O.inCall(), here: () => !!(U.here[them] > 0) };

  // ---------- the way in ----------
  // o: { role, them(), room(), note(words), inCall(), stage(): where the panel goes in a call, panel(on, focus), changed() }
  function mount(o) {
    O = { stage: () => null, panel() {}, changed() {}, inCall: () => false, ...o }; me = o.role; them = other(me); seen = store.get(seenAt()) || {}; const l = store.get(lineAt()); line = {}; if (isObj(l)) for (const id in l) if (G[id] && Array.isArray(l[id])) line[id] = l[id].filter(isObj);
    if (U.loaded) { IDS.concat('log').forEach(flush); settle(); }
  }
  window.BesideGames = { mount, open, close, news, isOpen: () => (V ? V.id || 'all' : ''), _ };
})();
