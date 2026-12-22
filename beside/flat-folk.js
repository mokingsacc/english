/* The two of them: smooth faceless figures in their own clothes, that walk, sit, lie down, wave, dance and hug.
   Mo, 11 Nov 2026: "i like the faceless figures, keep them". Their shapes come ready made (flat/folk.bin); here they get
   bones and every movement is worked out as it happens, so a hand can really land on a back and a foot stays on the floor. */
(() => {
  'use strict';
  const T = window.THREE3, F = window.BesideFlat; if (!F || F.folk) return;
  const { mix, clamp, step } = F, PI = Math.PI, TAU = PI * 2, sin = Math.sin, cos = Math.cos, UA = .25, FA = .228, TH = .41, SH = .39;
  // Where the numbers of a pose are: hips, chest, head, then each arm (hand, elbow side, turn, bend) and leg (ankle, knee side, toes, turn).
  const HP = 0, HR = 3, CR = 6, NR = 9, ARM = [12, 20], LEG = [28, 36], N = 44, side = [1, -1];
  const V = (x, y, z) => new T.Vector3(x, y, z), t1 = V(), t2 = V(), t3 = V(), t4 = V(), q1 = new T.Quaternion(), e1 = new T.Euler(0, 0, 0, 'YXZ'), m1 = new T.Matrix4();
  const SKIN = { mo: '#DDA680', semal: '#E5B08B' }, CLOTH = {
    mo: { skin: [SKIN.mo, .52, { fuzz: .35 }], shoe: ['#1B1C1F', .38, {}], legs: ['#BE9A67', .85, { cloth: 'linen', scale: 5, grain: .7, bump: .8, fuzz: .25 }], coat: ['#1B1D22', .52, { cloth: 'linen', scale: 9, grain: .25, bump: .25, fuzz: .25 }], hair: ['#1A1411', .62, { fuzz: .3 }], hat: ['#F1ECE0', .95, { cloth: 'jersey', scale: 9, grain: .45, bump: .8, fuzz: .55 }] },
    semal: { skin: [SKIN.semal, .52, { fuzz: .35 }], shoe: ['#1A1614', .36, {}], legs: ['#2A3F66', .88, { cloth: 'linen', scale: 7, grain: .9, bump: .7, fuzz: .2 }], coat: ['#1D1B1F', .86, { cloth: 'jersey', scale: 6, grain: .7, bump: .8, fuzz: .7 }], hair: ['#38241A', .60, { fuzz: .35 }], scarf: ['#FFFFFF', .95, { cloth: 'jersey', scale: 9, grain: .5, bump: .9, fuzz: .5 }], hat: ['#C8352A', .95, { cloth: 'jersey', scale: 9, grain: .5, bump: .9, fuzz: .5 }] } };

  function unpack(buf, info) { // the shapes, stored as how much each corner differs from the last
    const B = new Uint8Array(buf); let at = 0; const out = {};
    for (const w of ['mo', 'semal']) out[w] = info[w].parts.map((p) => {
      const n = p.v, pos = new Float32Array(n * 3), i8 = (c, signed) => { const a = new Uint8Array(n * c); for (let k = 0; k < c; k++) { let s = 0; for (let i = 0; i < n; i++) { s = (s + B[at + i]) & 255; a[i * c + k] = s; } at += n; } return signed ? new Int8Array(a.buffer) : a; };
      for (let c = 0; c < 3; c++) { let s = 0; for (let i = 0; i < n; i++) { s = (s + (B[at + i] | (B[at + n + i] << 8))) & 65535; pos[i * 3 + c] = (s > 32767 ? s - 65536 : s) / 32767 * 2; } at += n * 2; }
      const nor3 = i8(3, true), nor = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) nor[i * 4 + c] = nor3[i * 3 + c]; const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 4, true)); g.setAttribute('si', new T.BufferAttribute(i8(4), 4)); g.setAttribute('sw', new T.BufferAttribute(i8(4), 4, true)); g.setAttribute('tone', new T.BufferAttribute(i8(4), 4, true));
      const M = p.i, I = new Uint16Array(M); let s = 0; for (let i = 0; i < M; i++) { const z = B[at + i] | (B[at + M + i] << 8) | (B[at + 2 * M + i] << 16); s += (z >>> 1) ^ -(z & 1); I[i] = s; } at += M * 3; g.setIndex(new T.BufferAttribute(I, 1)); return { n: p.n, g };
    });
    return out;
  }

  // A small hand on a clock: a bump that rises, stays and falls.
  const env = (t, a, b, c) => clamp(t / a, 0, 1) * clamp((b + c - t) / c, 0, 1), ease = (x) => x * x * (3 - 2 * x), noise = (t, s) => sin(t * .71 + s) * .5 + sin(t * 1.33 + s * 2.1) * .3 + sin(t * 2.17 + s * 3.7) * .2;

  F.folkData = () => Promise.all([F.bytes('folk.bin', true), F.bytes('folk.json')]);
  F.folk = async (st, got) => {
    const [buf, info] = await (got || F.folkData()), J = JSON.parse(new TextDecoder().decode(info)), parts = unpack(buf, J);
    const make = (w) => {
      const me = J[w], k = me.k, j = {}; for (const n in me.joints) j[n] = V(...me.joints[n]); const bones = J.bones, B = bones.map(() => new T.Matrix4()), root = new T.Matrix4(), fig = { who: w, k, B, meshes: [], root, t: Math.random() * 9 };
      // the resting frame of each limb, to be undone before the new one is put on
      const frame = (o, u, f, out) => { const x = t3.crossVectors(u, f); return out.set(u.x, f.x, x.x, o.x, u.y, f.y, x.y, o.y, u.z, f.z, x.z, o.z, 0, 0, 0, 1); }, rest = {};
      side.forEach((s, i) => { const e = 'LR'[i], d = V(s * sin(38 * PI / 180), -cos(38 * PI / 180), 0), f = V(0, 0, 1); for (const b of ['ua', 'fa', 'ha']) rest[b + e] = frame(j[b + e], d, f, new T.Matrix4()).invert(); for (const [b, c] of [['th', 'sh'], ['sh', 'ft']]) { const u = j[c + e].clone().sub(j[b + e]).normalize(), g = V(0, 0, 1).addScaledVector(u, -u.z).normalize(); rest[b + e] = frame(j[b + e], u, g, new T.Matrix4()).invert(); } rest['ft' + e] = new T.Matrix4().makeTranslation(-j['ft' + e].x, -j['ft' + e].y, -j['ft' + e].z); });
      const shoulder = side.map((s, i) => j['ua' + 'LR'[i]]), hipJ = side.map((s, i) => j['th' + 'LR'[i]]);
      const dark = st.dark(B, bones.length); for (const p of parts[w]) { const c = CLOTH[w][p.n], o = new T.Mesh(p.g, st.paint(c[0], c[1], { ...c[2], skin: bones.length, bones: B })); o.frustumCulled = false; o.matrixAutoUpdate = false; o.userData.part = p.n; o.userData.dark = dark; if (/^(hair|hat|scarf)$/.test(p.n) || (p.n === 'skin' && !fig.meshes.some((q) => q.userData.part === 'skin'))) { o.layers.set(1); o.userData.head = true; } st.S.add(o); fig.meshes.push(o); st.casters.push(o); }
      const light = st.probe(4.5, 1, 3.5); fig.light = light; fig.meshes.forEach((m) => st.wear(m, light));

      // ---------- the poses ----------
      const P0 = new Float32Array(N), P1 = new Float32Array(N), P = fig.P = new Float32Array(N), eq = new T.Quaternion(), ec = new T.Quaternion(), hipM = new T.Matrix4(), cheM = new T.Matrix4(), S = V(), u = V(), f = V(), v = V(), o3 = V();
      const eul = (p, i, q) => q.setFromEuler(e1.set(p[i], p[i + 1], p[i + 2], 'YXZ'));
      // An arm by its angles: how far forward, how far out, how bent, how far the bend turns in.
      const arm = (p, i, fwd, out, bend, inw, turn, flex) => {
        const s = side[i], a = ARM[i]; eul(p, HR, eq); ec.copy(eq).multiply(eul(p, CR, q1)); S.copy(shoulder[i]).sub(j.chest).applyQuaternion(ec).add(o3.copy(j.chest).sub(j.hips).applyQuaternion(eq)).add(j.hips).divideScalar(k); S.x += p[HP]; S.y += p[HP + 1]; S.z += p[HP + 2];
        u.set(s * sin(out), -cos(out) * cos(fwd), cos(out) * sin(fwd)); f.set(-s * (inw || 0), sin(fwd), cos(fwd)); f.addScaledVector(u, -f.dot(u)).normalize(); v.copy(u).multiplyScalar(cos(bend)).addScaledVector(f, sin(bend)); u.applyQuaternion(ec); v.applyQuaternion(ec); f.applyQuaternion(ec);
        S.addScaledVector(u, UA).addScaledVector(v, FA); p[a] = S.x; p[a + 1] = S.y; p[a + 2] = S.z; p[a + 3] = -f.x; p[a + 4] = -f.y; p[a + 5] = -f.z; p[a + 6] = turn || 0; p[a + 7] = flex || 0;
      };
      const hand = (p, i, x, y, z, px, py, pz, turn, flex) => { const a = ARM[i]; p[a] = x; p[a + 1] = y; p[a + 2] = z; p[a + 3] = px; p[a + 4] = py; p[a + 5] = pz; p[a + 6] = turn || 0; p[a + 7] = flex || 0; };
      const leg = (p, i, x, y, z, kx, kz, toe, turn) => { const a = LEG[i]; p[a] = x; p[a + 1] = y; p[a + 2] = z; p[a + 3] = kx; p[a + 4] = .0; p[a + 5] = kz; p[a + 6] = toe || 0; p[a + 7] = turn || 0; };
      const set3 = (p, i, x, y, z) => { p[i] = x; p[i + 1] = y; p[i + 2] = z; };

      function walk(p, t, G) { // standing, walking and running are one movement
        const a = G.a, r = G.run, ph = G.ph * TAU, idle = 1 - a, sw = noise(t * .45, fig.t), br = sin(t * 1.7); p.fill(0); const dip = -.012 - a * (.022 + .02 * r) + a * (.018 + .03 * r) * cos(ph * 2 + .5);
        set3(p, HP, idle * sw * .022 + a * -.018 * sin(ph), dip - .004 * idle, a * r * .02); set3(p, HR, a * (.03 + r * .16) * G.dz, a * .10 * cos(ph), a * .035 * sin(ph) + idle * sw * .025); set3(p, CR, .02 + idle * br * .008 - a * .02, -a * (.20 + .1 * r) * cos(ph), -a * .03 * sin(ph) - idle * sw * .04); set3(p, NR, -a * (.02 + r * .10) * G.dz, a * .10 * cos(ph) + idle * noise(t * .3, fig.t + 5) * .16, idle * noise(t * .26, fig.t + 9) * .03);
        const T0 = mix(.62, .40, r), half = G.step * T0 / 2; for (let i = 0; i < 2; i++) {
          const q = (G.ph + i * .5) % 1; let l, up, toe; if (q < T0) { const h = q / T0; l = mix(half, -half, h); const h2 = step(.62, 1, h); up = h2 * .075; toe = h2 * .62 - (1 - step(0, .16, h)) * .26; } else { const h = (q - T0) / (1 - T0), h1 = ease(h); l = mix(-half, half, h1); up = mix(.075, 0, step(0, .55, h)) + sin(h * PI) * mix(.055, .20, r); toe = mix(.62 + r * .5, -.26, step(.05, .8, h)); }
          const w = i ? -.100 : .100; leg(p, i, w * mix(1, .72, a) + a * l * G.dx + idle * (i ? -.012 : .012), .085 + a * up, a * l * G.dz + idle * (i ? .02 : -.02) - .012, side[i] * .16, 1, a * toe, side[i] * mix(.16, .06, a));
          const c = cos(ph + (i ? 0 : PI)), fw = a * c * mix(.42, .72, r); arm(p, i, fw + .02 + idle * .03 * noise(t * .5, i * 4) + r * .1, mix(.20, .17, a), mix(.24, .26 + .22 * Math.max(0, c), a) + r * a * 1.05, .22 + r * .2, .25, .12);
        }
      }
      function sit(p, t, o) { // on the sofa, or closer when both are
        const br = sin(t * 1.5) * .008, s = w === 'mo' ? 1 : -1, c = o.close; p.fill(0); set3(p, HP, 0, .615 - .92 * 1, -.02); p[HP + 1] = (.615 / k) - .92; set3(p, HR, -.20, 0, 0); set3(p, CR, .02 + br, c * s * (w === 'semal' ? .22 : .10), c * s * (w === 'semal' ? .16 : .02)); set3(p, NR, .12 + c * (w === 'semal' ? .06 : .10), noise(t * .25, fig.t) * .18 * (1 - c) + c * s * .28, c * s * (w === 'semal' ? .26 : .18));
        leg(p, 0, .13, .085, .46 / k, .10, 1, 0, .12); leg(p, 1, -.13, .085, .43 / k, -.10, 1, 0, -.12); 
        arm(p, 0, .52, .20, .92, .55, .9, .1); arm(p, 1, .50, .20, .95, .55, .9, .1);
        if (c > .01) { if (w === 'mo') hand(P1, 1, -.47, 1.03, -.10, -.4, -.3, -1, .2, .35); else hand(P1, 0, .30, .72, .26, .6, -.2, -1, .7, .2); const i = w === 'mo' ? 1 : 0; for (let q = 0; q < 8; q++) p[ARM[i] + q] = mix(p[ARM[i] + q], P1[ARM[i] + q], c); }
      }
      function lie(p, t, o) { // on their back; the second one in turns to the first
        const br = sin(t * 1.1) * .004, c = o.cuddle; p.fill(0); set3(p, HP, 0, 0, 0); set3(p, CR, -.02, 0, 0); set3(p, NR, .22 - br, w === 'mo' ? -.25 - .35 * c : .25 + .5 * c, 0); leg(p, 0, .12, .10, .02, .3, 1, .5, .35); leg(p, 1, -.11, .11, .01, -.3, 1, .5, -.35);
        arm(p, 0, .10, .30, .35, .4, .3, .1); arm(p, 1, .10, .30, .35, .4, .3, .1); hand(P1, 1, -.02, 1.06, .19 + br, -1, -.3, 0, 1.2, .1); hand(P1, 0, .02, 1.12, .19 + br, 1, -.3, 0, 1.2, .1); const i = w === 'mo' ? 0 : 1; for (let q = 0; q < 8; q++) p[ARM[i] + q] = P1[ARM[i] + q];
      }
      function dance(p, t, o) {
        const b = t * (o.bpm || 84) / 60 * PI, a = sin(b), c = cos(b), d = Math.abs(a), v3 = Math.floor(b / (TAU * 4)) % 3, s0 = w === 'mo' ? 1 : -1; p.fill(0); set3(p, HP, a * .055, -.045 - .035 * (1 - d), 0); set3(p, HR, .03, a * .16, -a * .07); set3(p, CR, .04, -a * .22, a * .10); set3(p, NR, .05 * cos(b * 2), a * .12, -a * .08);
        leg(p, 0, .13 + a * .02, .085 + Math.max(0, -a) * .055, .03, .25, 1, Math.max(0, -a) * .35, .25); leg(p, 1, -.13 + a * .02, .085 + Math.max(0, a) * .055, -.02, -.25, 1, Math.max(0, a) * .35, -.25);
        for (let i = 0; i < 2; i++) { const s = i ? -1 : 1, z = s * a; if (v3 === 0) arm(p, i, .55 + z * .25, .42, 1.45 + z * .25, .35, .6, .1); else if (v3 === 1) arm(p, i, 1.9 + z * .35, .75 + c * .1, .9 + z * .3, .3, 1.1, .1); else arm(p, i, (s === s0 ? 2.5 : .4) + z * .2, .5, s === s0 ? .5 : 1.3, .3, .9, .1); }
      }

      // ---------- what they do on top of that: wave, reach, pour, hug ----------
      const over = { // each says how much of it there is, and puts its own arms and lean in P1
        wave(p, t, ms) { const w1 = ease(env(t, .28, ms - .3, .3)); arm(p, 1, 1.25, 1.12, 1.62 + .30 * sin(t * 10.5), -.15, .1, .12 * cos(t * 10.5)); p[NR + 2] -= .06 * w1; return [w1, 0, w1, .25]; },
        reach(p, t, ms) { const w1 = ease(env(t, .3, ms - .35, .35)); arm(p, 1, 1.35, .05, .28, .1, .5, 0); p[CR] += .10; return [w1, 0, w1, 1]; },
        point(p, t, ms) { return over.reach(p, t, ms); },
        water(p, t, ms) { const w1 = ease(env(t, .35, ms - .4, .4)); arm(p, 1, 1.05, .12, .75, .1, .25 + .5 * step(.4, .9, t) * step(ms, ms - .5, t), 0); p[CR] += .12; p[NR] += .12; return [w1, 0, w1, 1]; },
        phone(p, t) { const w1 = ease(clamp(t / .35, 0, 1)); arm(p, 1, .95, .02, 1.75, .35, .25, .1); arm(p, 0, .45, .16, 1.0, .5, .8, .1); p[NR] += .22; return [w1, .5 * w1, w1, .6]; },
        five(p, t, ms) { const w1 = ease(env(t, .30, ms - .35, .35)), hit = env(t - .32, .10, .10, .25); hand(p, 1, -.09, 1.57 / k, .235 / k + hit * .055, -1, -.7, 0, .1, -.12); p[HP + 2] += hit * .03; p[CR + 1] += .25 * hit; return [w1, 0, w1, 1]; },
        heart(p, t, ms) { const w1 = ease(env(t, .25, ms - .4, .4)), q = step(.35, .6, t); arm(p, 1, mix(1.35, 1.55, q), .15, mix(2.25, .35, q), .5, 1.2, 0); return [w1, 0, w1, .6]; },
        hug(p, t, ms) { // arms round the other: one round the waist, one round the neck, and a slow sway
          const w1 = ease(env(t, .55, ms - .7, .7)), sw = sin(t * 1.5) * .02, M = w === 'mo'; p[HP] = .05 + sw; p[HP + 1] = -.012; p[HP + 2] = .015; set3(p, HR, .03, sw * 1.5, -sw); set3(p, CR, .08, 0, -.17); set3(p, NR, M ? .16 : .06, -.42, -.10); const rub = sin(t * 2.6) * .025;
          if (M) { hand(p, 0, .055, 1.20 + rub, .375, 1, -.45, 0, -1.2, 1.15); hand(p, 1, -.045, 1.02, .355, -1, -.5, 0, -1.2, 1.15); } else { hand(p, 0, .075, 1.41 + rub * .6, .39, 1, -.05, 0, -1.3, 1.1); hand(p, 1, -.06, 1.27, .40, -1, -.35, 0, -1.2, 1.15); } return [w1, w1, w1, 1, w1]; },
        rest(p, t, ms) { const w1 = ease(env(t, .6, ms - .6, .6)); p[NR + 2] += (w === 'mo' ? .12 : -.2); return [0, 0, w1, 1]; },
      };

      // ---------- from a pose to bones ----------
      function limb(i, isLeg, p, base, at, joint) {
        const a = (isLeg ? LEG : ARM)[i], La = (isLeg ? TH : UA) * k, Lb = (isLeg ? SH : FA) * k, e = 'LR'[i], names = isLeg ? ['th', 'sh', 'ft'] : ['ua', 'fa', 'ha']; S.copy(joint).applyMatrix4(base); t1.set(p[a], p[a + 1], p[a + 2]).multiplyScalar(k).sub(S); let d = t1.length(); const D = (La + Lb) * .9985; if (d < 1e-4) { t1.set(0, -1, 0); d = 1e-4; } t1.divideScalar(d); d = clamp(d, Math.abs(La - Lb) + .02, D);
        t2.set(p[a + 3], p[a + 4], p[a + 5]); t2.addScaledVector(t1, -t2.dot(t1)); if (t2.lengthSq() < 1e-6) t2.set(0, 0, 1); t2.normalize(); const ca = clamp((La * La + d * d - Lb * Lb) / (2 * La * d), -1, 1), sa = Math.sqrt(1 - ca * ca), E = o3.copy(S).addScaledVector(t1, La * ca).addScaledVector(t2, La * sa), K = t4.crossVectors(t1, t2), sg = isLeg ? 1 : -1;
        const H = v.copy(S).addScaledVector(t1, d), U1 = u.copy(E).sub(S).normalize(), f1 = f.crossVectors(K, U1).multiplyScalar(sg); at[names[0] + e].multiplyMatrices(frame(S, U1, f1, m1), rest[names[0] + e]); const U2 = u.copy(H).sub(E).normalize(); f.crossVectors(K, U2).multiplyScalar(sg);
        if (isLeg) { at['sh' + e].multiplyMatrices(frame(E, U2, f, m1), rest['sh' + e]); q1.setFromEuler(e1.set(p[a + 6], p[a + 7], 0, 'YXZ')); at['ft' + e].makeRotationFromQuaternion(q1).setPosition(H).multiply(rest['ft' + e]); fig['foot' + e].copy(H); }
        else { const tw = p[a + 6] * side[i]; q1.setFromAxisAngle(U2, tw * .5); t2.copy(f).applyQuaternion(q1); at['fa' + e].multiplyMatrices(frame(E, U2, t2, m1), rest['fa' + e]); t2.applyQuaternion(q1); const fl = p[a + 7]; if (fl) { t3.crossVectors(U2, t2).multiplyScalar(side[i]); u.multiplyScalar(cos(fl)).addScaledVector(t3, sin(fl)); } at['ha' + e].multiplyMatrices(frame(H, u, t2, m1), rest['ha' + e]); }
      }
      const at = {}; bones.forEach((b, i) => { at[b] = B[i]; }); fig.footL = V(); fig.footR = V(); fig.headAt = V(); fig.chestAt = V(); fig.eye = V(); fig.at = at; const lay = new T.Matrix4(), spin = new T.Matrix4();
      function solve(p) {
        eul(p, HR, eq); hipM.makeRotationFromQuaternion(eq); hipM.setPosition(j.hips.x + p[HP] * k, j.hips.y + p[HP + 1] * k, j.hips.z + p[HP + 2] * k); m1.makeTranslation(-j.hips.x, -j.hips.y, -j.hips.z); at.hips.multiplyMatrices(hipM, m1);
        const turn = (b, par, i, out) => { t1.copy(j[b]).applyMatrix4(at[par]); q1.setFromRotationMatrix(at[par]).multiply(eul(p, i, ec)); out.makeRotationFromQuaternion(q1).setPosition(t1); m1.makeTranslation(-j[b].x, -j[b].y, -j[b].z); out.multiply(m1); }; turn('chest', 'hips', CR, at.chest); turn('head', 'chest', NR, at.head);
        for (let i = 0; i < 2; i++) { limb(i, true, p, at.hips, at, hipJ[i]); limb(i, false, p, at.chest, at, shoulder[i]); } for (const b of B) b.premultiply(root);
        fig.headAt.set(0, me.top, 0).applyMatrix4(at.head); fig.eye.set(0, me.top + .012, .10).applyMatrix4(at.head); fig.chestAt.set(0, 1.25 * k, 0).applyMatrix4(at.chest); fig.footL.applyMatrix4(root); fig.footR.applyMatrix4(root);
      }

      // ---------- each moment ----------
      const G = { a: 0, run: 0, ph: Math.random(), step: 1, dx: 0, dz: 1 }, W = { sofa: 0, bed: 0, dance: 0 }, blend = (a, b, w0, from, to) => { if (w0 > .0005) for (let i = from || 0; i < (to || N); i++) a[i] = mix(a[i], b[i], w0); };
      fig.act = null; fig.G = G; fig.W = W; fig.x = 4.5; fig.z = 3.2; fig.y = 0; fig.r = 0; fig.a = 'stand'; fig.vx = fig.vz = 0; fig.look = { yaw: 0, pitch: 0 }; fig.bpm = 84; let dt0 = 0;
      fig.do = (k1, ms) => { fig.act = { k: k1, t: 0, ms: (ms || 2200) / 1000 }; };
      fig.tick = (dt, o) => { // o: { close, cuddle } when both are on the sofa or in bed
        o = o || {}; fig.t += dt; const t = fig.t, e = (r) => 1 - Math.exp(-dt * r), sp = Math.hypot(fig.vx, fig.vz), c = cos(fig.r), s = sin(fig.r); G.a = mix(G.a, clamp(sp / 1.1, 0, 1), e(9)); G.run = mix(G.run, step(1.9, 3.1, sp), e(6)); if (sp > .05) { const lx = (fig.vx * c - fig.vz * s) / sp, lz = (fig.vx * s + fig.vz * c) / sp; G.dx = mix(G.dx, lx, e(10)); G.dz = mix(G.dz, lz, e(10)); } G.step = clamp(.62 + sp * .48, .7, 2.3); G.ph = (G.ph + sp / G.step * dt + (sp < .05 && G.a > .03 ? dt * .6 : 0)) % 1;
        for (const n in W) W[n] = fig.a === n ? Math.min(1, W[n] + dt / (n === 'bed' ? 1.1 : .55)) : Math.max(0, W[n] - dt / (n === 'bed' ? .9 : .5)); // once there it rests at 1: going down and up again each frame shook the whole body
        fig.close = mix(fig.close || 0, o.close ? 1 : 0, e(3)); fig.cud = mix(fig.cud || 0, o.cuddle ? 1 : 0, e(2.5));
        walk(P, t, G); if (W.dance > 0) { dance(P0, t, { bpm: fig.bpm }); blend(P, P0, ease(W.dance)); } if (W.sofa > 0) { sit(P0, t, { close: fig.close }); blend(P, P0, ease(W.sofa)); } if (W.bed > 0) { lie(P0, t, { cuddle: fig.cud }); blend(P, P0, ease(W.bed)); }
        const L = fig.look, up = 1 - W.bed * .7; P[NR + 1] += clamp(L.yaw, -1.15, 1.15) * .72 * up; P[CR + 1] += clamp(L.yaw, -1.2, 1.2) * .25 * (1 - W.bed); /* in bed only the head turns, so the blanket lies still */ P[NR] += clamp(L.pitch, -.7, .8) * .8 * up; fig.busy = 0;
        if (fig.a === 'phone' && !(fig.act && fig.act.k !== 'phone')) { if (!fig.act) fig.act = { k: 'phone', t: 0, ms: 1e9 }; } else if (fig.a !== 'phone' && fig.act && fig.act.k === 'phone' && fig.act.ms > 1e6) fig.act = null;
        if (fig.act) { const A = fig.act; A.t += dt; if (A.t > A.ms) fig.act = null; else { P0.set(P); if (!over[A.k]) A.k = 'wave'; const [w1, wl, wr, wb, hips] = over[A.k](P0, A.t, A.ms), seat = W.sofa; fig.busy = A.k === 'hug' ? w1 : 0; if (A.k !== 'hug' || seat < .5) { blend(P, P0, (A.k === 'hug' ? w1 : wl), ARM[0], ARM[0] + 8); blend(P, P0, wr, ARM[1], ARM[1] + 8); blend(P, P0, w1 * wb, CR, ARM[0]); if (hips) blend(P, P0, hips, HP, CR); } else { P[NR + 2] += (w === 'mo' ? -.10 : .12) * w1; P[CR + 2] += (w === 'mo' ? -.06 : .08) * w1; } } }
        // lying down is standing up tipped over, feet at the foot of the bed
        const b = ease(W.bed), roll = fig.cud * b * (w === 'semal' ? .55 : 0); root.makeRotationY(fig.r); if (b > 0) { lay.makeRotationX(-PI / 2 * b); root.multiply(lay); if (roll) root.multiply(spin.makeRotationY(roll)); } root.setPosition(fig.x, fig.y, fig.z); solve(P); fig.lie = b; dt0 = dt;
      };
      fig.show = (v1) => { fig.visible = v1; fig.meshes.forEach((m) => { m.visible = v1; }); }; fig.visible = true;
      fig.hand = (i, out) => out.copy(j['ha' + 'LR'[i]]).applyMatrix4(at['ha' + 'LR'[i]]); fig.j = j; return fig;
    };
    return { mo: make('mo'), semal: make('semal') };
  };
})();
