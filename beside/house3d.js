/* The house, in 3D: one home with two cities outside it. London is behind the window on the left wall, Los Angeles behind
   the one on the right, each with its own real sky, and the light in the room comes from them. The two figures (the same
   clothes as figures.js, no faces) walk about, sit, sleep, hug and dance.
   Mo, 21 Dec 2026: "make the house here like a 3d game please, where we can do things and leave eachother messages".
   Mo, 22 Dec 2026: "i want the landing page to be like of a 3d house like it was before and then when i press it we can
   jump in into the game". So this is the front page, whole and still (front(true)); the game is flat3d.js. A device that
   can't draw that one walks about in this one instead (front(false)).
   This file only draws and moves things. What is kept, sent and opened is in us.js.
   Use:  const H = BesideHouse.make(canvas, { me: 'mo', onPose(p), onArrive(id) });  (needs THREE, vendor/three.r128.min.js) */
(() => {
  'use strict';
  if (window.BesideHouse) return;

  const mix = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mixHex = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(mix(v, y[i], clamp(t, 0, 1))).toString(16).padStart(2, '0')).join(''); };
  const seeded = (str) => { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; }; };

  // ---------- the skies ----------
  // The sun over each city, worked out for the day, so the light in the room is the light outside.
  const CITY = { ldn: { lat: 51.51, lon: -0.13 }, la: { lat: 34.05, lon: -118.24 } };
  const RAD = Math.PI / 180;
  function sunAt(city, t) { // the sun's height in degrees, and whether it is still rising
    const c = CITY[city], d = t / 864e5 - 10957.5; // days since 2000
    const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD;
    const dec = Math.asin(Math.sin(e) * Math.sin(L)), ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    const gmst = ((18.697374558 + 24.06570982441908 * d) % 24) * 15;
    let ha = (gmst + c.lon) * RAD - ra; ha = Math.atan2(Math.sin(ha), Math.cos(ha));
    return { alt: Math.asin(Math.sin(c.lat * RAD) * Math.sin(dec) + Math.cos(c.lat * RAD) * Math.cos(dec) * Math.cos(ha)) / RAD, rising: ha < 0, ha };
  }
  const SKY = [ // by the sun's height
    [-18, '#080C26', '#1B2150'], [-9, '#141A4A', '#4A4287'], [-4, '#2C2F73', '#B5678F'], [0, '#5A68AE', '#F79A6B'], [5, '#6F9AD6', '#FBCB93'], [14, '#5FA6E8', '#C4E3FA'], [40, '#3F93E4', '#BFE3FB'],
  ];
  function skyOf(alt) {
    if (alt <= SKY[0][0]) return { top: SKY[0][1], low: SKY[0][2] };
    for (let i = 0; i < SKY.length - 1; i++) if (alt < SKY[i + 1][0]) { const k = (alt - SKY[i][0]) / (SKY[i + 1][0] - SKY[i][0]); return { top: mixHex(SKY[i][1], SKY[i + 1][1], k), low: mixHex(SKY[i][2], SKY[i + 1][2], k) }; }
    const z = SKY[SKY.length - 1]; return { top: z[1], low: z[2] };
  }
  const dayOf = (alt) => clamp((alt + 3) / 17, 0, 1);
  const GREY = { cloud: .5, fog: .7, drizzle: .65, rain: .75, thunder: .85, snow: .6, part: .15 };
  function sky(city, t, wx) {
    const s = sunAt(city, t), c = skyOf(s.alt), g = GREY[wx] || 0, d = dayOf(s.alt), gr = mixHex('#1A1F36', '#9FB0C0', d);
    return { ...s, day: d, top: mixHex(c.top, gr, g * .8), low: mixHex(c.low, mixHex('#2A3050', '#D6DEE4', d), g * .8) };
  }

  const SIZE = 14, HT = 7;
  const WL = { a: 3.3, b: 7.1, y0: 1.7, y1: 4.5 }; // London's window, along the left wall
  const WA = { a: 5.5, b: 9.3, y0: 1.7, y1: 4.5 }; // Los Angeles', along the right wall
  // Where each thing is reached from (x, z, and which way you then face), and where its name floats.
  const SPOTS = {
    cal: { at: [1.6, 2.6, -Math.PI / 2], tag: [.2, 4.15, 1.75] },
    todo: { at: [1.7, 2.2, Math.PI], tag: [1.75, 3.75, .8] },
    chain: { at: [1.6, 3.0, -2.3], tag: [.55, 4.7, .55] },
    ldn: { at: [1.75, 5.2, -Math.PI / 2], tag: [.2, 4.65, 5.2] },
    la: { at: [7.4, 1.6, Math.PI], tag: [7.4, 4.65, .2] },
    notes: { at: [1.7, 8.6, -Math.PI / 2], tag: [.2, 4.15, 8.75] },
    bed: { at: [3.4, 9.75, 0], tag: [2.6, 2.1, 11.7] },
    sofa: { at: [7.7, 7.7, Math.PI / 4], tag: [6.0, 2.75, 6.0] },
    plant: { at: [10.1, 1.9, Math.PI], tag: [10.1, 2.6, .9] },
    music: { at: [11.7, 1.9, Math.PI], tag: [11.7, 2.1, .7] },
    frames: { at: [11.7, 2.0, Math.PI], tag: [11.7, 4.6, .1] },
    gift: { at: [12.0, 4.3, 2.4], tag: [13.0, 1.5, 3.4] },
    draw: { at: [12.2, 8.3, 3.0], tag: [12.5, 3.75, 6.6] },
    ask: { at: [9.3, 10.6, -2.4], tag: [8.45, 1.4, 9.4] },
    four: { at: [10.6, 9.3, -2.2], tag: [9.5, 1.75, 8.4] },
    lamp: { at: [1.9, 9.5, 2.4], tag: [.95, 4.45, 9.72] },
  };
  const SEAT = { mo: [-.8, .28], semal: [.8, .28] };
  const BED_Z = { mo: 12.35, semal: 11.0 };

  function make(canvas, opts) {
    const T = window.THREE, o = opts || {};
    const R = new T.WebGLRenderer({ canvas, antialias: true, alpha: true }); R.debug.checkShaderErrors = false; // asking for errors makes the page wait for every shader
    R.outputEncoding = T.sRGBEncoding; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.1;
    R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false;
    const S = new T.Scene(), cam = new T.PerspectiveCamera(24, 1, 2, 140);
    const calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

    // ---------- drawing helpers ----------
    const col = (c) => new T.Color(c).convertSRGBToLinear();
    const mats = new Map();
    const mat = (c, x) => { const k = c + JSON.stringify(x || {}, (q, v) => (v && v.isTexture ? v.uuid : v)); if (!mats.has(k)) mats.set(k, new T.MeshStandardMaterial(Object.assign({ color: col(c), roughness: .82, metalness: 0 }, x || {}))); return mats.get(k); };
    const add = (g, m, x, y, z, p) => { const e = new T.Mesh(g, m); e.position.set(x || 0, y || 0, z || 0); e.castShadow = e.receiveShadow = true; (p || S).add(e); return e; };
    const group = (p, x, y, z, ry) => { const g = new T.Group(); g.position.set(x || 0, y || 0, z || 0); if (ry) g.rotation.y = ry; (p || S).add(g); return g; };
    const boxes = new Map();
    function rbox(w, h, d, r) {
      r = Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001);
      const k = [w, h, d, r].join();
      if (!boxes.has(k)) {
        const s = new T.Shape(), W = w / 2 - r, H = h / 2 - r;
        s.moveTo(-W, -H); s.lineTo(W, -H); s.lineTo(W, H); s.lineTo(-W, H); s.closePath();
        const g = new T.ExtrudeGeometry(s, { depth: Math.max(.001, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: r > .08 ? 5 : 2, curveSegments: 4 });
        g.translate(0, 0, -(d - 2 * r) / 2); boxes.set(k, g);
      }
      return boxes.get(k);
    }
    const lathe = (pts, n) => new T.LatheGeometry(pts.map((p) => new T.Vector2(p[0], p[1])), n || 36);
    const tube = (pts, r, n) => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p))), n || 22, r, 12, false);
    const ball = (r, a, b) => new T.SphereGeometry(r, a || 28, b || 20);
    const cyl = (a, b, h, n) => new T.CylinderGeometry(a, b, h, n || 32);
    function ribs(g, n, amp) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z); if (r < .02) continue; const k = 1 + amp * Math.cos(n * Math.atan2(z, x)) / r; p.setX(i, x * k); p.setZ(i, z * k); } g.computeVertexNormals(); return g; }
    function paint(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 8; t.redo = (...a) => { const g = c.getContext('2d'); g.save(); fn(g, w, h, ...a); g.restore(); t.needsUpdate = true; dirty = 2; }; return t; }
    const FONT = 'Figtree, -apple-system, "Segoe UI", sans-serif', VOICE = 'Fraunces, Georgia, serif';
    // Everything that never moves becomes one mesh for each material: a phone then draws the whole room in a few dozen steps.
    function bake(root) {
      root.updateMatrixWorld(true);
      const inv = new T.Matrix4().copy(root.matrixWorld).invert(), by = new Map(), gone = [];
      (function walk(n) { for (const c of n.children) { if (c.userData.live) continue; if (c.isMesh && !Array.isArray(c.material)) { const k = c.material.uuid + c.castShadow + c.receiveShadow; if (!by.has(k)) by.set(k, []); by.get(k).push(c); } walk(c); } })(root);
      for (const list of by.values()) {
        if (list.length < 2) continue;
        const pos = [], nor = [], uv = [];
        for (const m of list) {
          const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(new T.Matrix4().multiplyMatrices(inv, m.matrixWorld));
          pos.push(g.attributes.position.array); nor.push(g.attributes.normal.array); uv.push(g.attributes.uv ? g.attributes.uv.array : new Float32Array(g.attributes.position.count * 2)); gone.push(m);
        }
        const cat = (a) => { const out = new Float32Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { out.set(x, i); i += x.length; } return out; };
        const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(cat(pos), 3)); g.setAttribute('normal', new T.BufferAttribute(cat(nor), 3)); g.setAttribute('uv', new T.BufferAttribute(cat(uv), 2));
        const e = new T.Mesh(g, list[0].material); e.castShadow = list[0].castShadow; e.receiveShadow = list[0].receiveShadow; e.frustumCulled = false; root.add(e);
      }
      for (const m of gone) m.parent.remove(m);
    }
    const live = (e) => { e.userData.live = true; return e; };
    let dirty = 2;

    const still3d = group(); // the room and its furniture

    // ---------- the floor and the two walls ----------
    const planks = paint(1024, 1024, (g, w, h) => {
      const tones = ['#CFA87C', '#C79E70', '#D6B187', '#C2976A', '#CBA377'], rnd = seeded('floor'), n = 16;
      for (let r = 0; r < n; r++) { let x = -rnd() * 300; while (x < w) { const L = 220 + rnd() * 260; g.fillStyle = tones[Math.floor(rnd() * 5)]; g.fillRect(x, r * h / n, L, h / n); g.fillStyle = 'rgba(90,55,25,.05)'; for (let i = 0; i < 5; i++) g.fillRect(x, r * h / n + rnd() * h / n, L, 1.4); g.fillStyle = 'rgba(70,40,18,.32)'; g.fillRect(x, r * h / n, 1.6, h / n); x += L; } g.fillStyle = 'rgba(70,40,18,.32)'; g.fillRect(0, r * h / n, w, 1.6); }
    });
    planks.redo();
    add(rbox(SIZE + .75, .5, SIZE + .75, .14), mat('#EDE7DD'), SIZE / 2 - .15, -.27, SIZE / 2 - .15, still3d);
    const floor = add(new T.PlaneGeometry(SIZE, SIZE), mat('#FFFFFF', { map: planks, roughness: .5 }), SIZE / 2, .002, SIZE / 2, still3d); floor.rotation.x = -Math.PI / 2; floor.castShadow = false;
    // A wall drawn along u (its length) with a real opening, so sunlight has to come in through the window.
    // side: 1 for Los Angeles (u is x), -1 for London (u is z; the wall is turned a quarter).
    function wall(c, W, side) {
      const g = group(still3d); if (side < 0) g.rotation.y = Math.PI / 2;
      const X = (u) => u * side, L = SIZE;
      const quad = (sh, a, b, y0, y1) => { sh.moveTo(X(a), y0); sh.lineTo(X(b), y0); sh.lineTo(X(b), y1); sh.lineTo(X(a), y1); sh.closePath(); return sh; };
      const hole = () => quad(new T.Path(), W.a, W.b, W.y0, W.y1);
      const s = quad(new T.Shape(), -.35, L, 0, HT); s.holes.push(hole());
      add(new T.ExtrudeGeometry(s, { depth: .35, bevelEnabled: false }), mat(c, { roughness: .95 }), 0, 0, -.35, g);
      // Unseen, only for its shadow: past the wall's edges no sun gets round it.
      const big = quad(new T.Shape(), -40, 44, -8, 44); big.holes.push(hole());
      const b = add(new T.ShapeGeometry(big), new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: T.DoubleSide }), 0, 0, -.18, g); b.receiveShadow = false;
      const wm = mat('#FBF8F3', { roughness: .5 }), w = W.b - W.a, h = W.y1 - W.y0, cx = X((W.a + W.b) / 2), cy = (W.y0 + W.y1) / 2;
      for (const [ww, hh, x, y] of [[w + .32, .17, cx, W.y1 + .02], [w + .32, .17, cx, W.y0 - .02], [.17, h, X(W.a), cy], [.17, h, X(W.b), cy], [.09, h, cx, cy], [w, .09, cx, cy + .3]]) add(rbox(ww, hh, .24, .03), wm, x, y, -.06, g);
      add(rbox(w + .7, .12, .55, .04), wm, cx, W.y0 - .13, .14, g);
      add(rbox(L, .3, .09, .03), wm, X(L / 2), .15, .045, g);
      const top = add(new T.BoxGeometry(L + .35, .03, .36), mat('#F6F2EC'), X(L / 2 - .175), HT + .012, -.175, g); top.castShadow = false;
      // curtains, gathered at each side
      const cloth = mat(side < 0 ? '#F3EDE3' : '#FFF6EA', { roughness: 1 });
      for (const e of [W.a - .28, W.b + .28]) { const p = []; for (let i = 0; i <= 40; i++) p.push([X(e - .42 + i / 40 * .84), Math.sin(i * 1.05) * .06]); const sh = new T.Shape(); p.forEach((q, i) => (i ? sh.lineTo(q[0], q[1]) : sh.moveTo(q[0], q[1]))); for (let i = 40; i >= 0; i--) sh.lineTo(p[i][0], p[i][1] - .05); const cg = new T.ExtrudeGeometry(sh, { depth: 3.75, bevelEnabled: false }); cg.rotateX(-Math.PI / 2); add(cg, cloth, 0, 1.05, .2, g); }
      const rod = add(cyl(.035, .035, w + 1.9, 12), mat('#C79A4B', { metalness: .75, roughness: .32 }), cx, 4.86, .2, g); rod.rotation.z = Math.PI / 2;
      return g;
    }
    wall('#F2B49A', WA, 1);
    wall('#4F6F9F', WL, -1);

    // ---------- what is outside ----------
    function view(city) {
      return paint(896, 660, (g, w, h, t, wx) => {
        const s = sky(city, t, wx), d = s.day, grey = GREY[wx] || 0, G = g.createLinearGradient(0, 0, 0, h * .85); G.addColorStop(0, s.top); G.addColorStop(1, s.low); g.fillStyle = G; g.fillRect(0, 0, w, h);
        if (d < .25 && grey < .4) { const rnd = seeded(city); g.fillStyle = '#fff'; for (let i = 0; i < 70; i++) { g.globalAlpha = (.25 + rnd() * .6) * (1 - d * 4); g.beginPath(); g.arc(rnd() * w, rnd() * h * .58, .8 + rnd() * 1.5, 0, 7); g.fill(); } g.globalAlpha = 1; }
        if (d < .2) { g.save(); g.globalAlpha = 1 - grey * .7; g.fillStyle = '#F7F1DC'; g.shadowColor = '#F7F1DC'; g.shadowBlur = 40; g.beginPath(); g.arc(w * .76, h * .19, 32, 0, 7); g.fill(); g.restore(); }
        else if (grey < .6) { const x = w * (.5 + clamp(s.ha / 1.9, -1, 1) * .4), y = h * (.62 - clamp(s.alt / 60, 0, 1) * .52); g.save(); g.fillStyle = s.alt < 12 ? '#FFE3B0' : '#FFFBEA'; g.shadowColor = s.alt < 12 ? '#FFB45E' : '#FFF6D0'; g.shadowBlur = 90; g.beginPath(); g.arc(x, y, 34, 0, 7); g.fill(); g.fill(); g.restore(); }
        if (wx && wx !== 'clear' && wx !== 'none') { const n = wx === 'part' ? 3 : 8, rnd = seeded('c' + city); g.fillStyle = mixHex('#3A4266', '#FFFFFF', d); for (let i = 0; i < n; i++) { g.globalAlpha = .35 + .4 * d; const x = rnd() * w, y = rnd() * h * .4 + 10, r = .7 + rnd() * .9; g.beginPath(); for (const [a, b, c] of [[0, 0, 34], [36, 8, 28], [-36, 10, 25], [10, 14, 34], [62, 16, 18]]) { g.moveTo(x + a * r + c * r, y + b * r); g.arc(x + a * r, y + b * r, c * r, 0, 7); } g.fill(); } g.globalAlpha = 1; }
        const far = mixHex(mixHex(s.low, '#20264E', .5), '#86A5C2', d * .55), near = mixHex('#11152F', city === 'la' ? '#567B6E' : '#58708F', d * .85), lit = d < .5;
        const lamps = (x, y, W2, H2, n, seed) => { if (!lit) return; const rnd = seeded(seed); for (let i = 0; i < n; i++) { g.fillStyle = rnd() < .8 ? '#FFD98C' : '#FFF1CF'; g.globalAlpha = .55 + rnd() * .45; g.fillRect(x + 6 + Math.floor(rnd() * Math.max(1, (W2 - 12) / 11)) * 11, y + 10 + Math.floor(rnd() * Math.max(1, (H2 - 14) / 16)) * 16, 5, 8); } g.globalAlpha = 1; };
        if (city === 'ldn') {
          g.fillStyle = far; for (let i = 0; i < 20; i++) g.fillRect(i * 48, h * (.66 + ((i * 37) % 17) / 140), 46, h);
          const ex = w * .74, ey = h * .58, er = 112; g.strokeStyle = lit ? mixHex(far, '#E0609A', .55) : far; g.lineWidth = 7; g.beginPath(); g.arc(ex, ey, er, 0, 7); g.stroke(); g.lineWidth = 1.6; for (let a = 0; a < 6.28; a += .393) { g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex + er * Math.cos(a), ey + er * Math.sin(a)); g.stroke(); g.fillStyle = lit ? '#FFC4DC' : far; g.beginPath(); g.arc(ex + er * Math.cos(a), ey + er * Math.sin(a), 6, 0, 7); g.fill(); }
          const row = [[0, .76, 130], [120, .82, 96], [366, .8, 120], [474, .74, 80], [552, .84, 150], [694, .78, 210]]; g.fillStyle = near; for (const [x, y, W2] of row) g.fillRect(x, y * h, W2, h);
          g.fillRect(248, h * .33, 62, h); g.beginPath(); g.moveTo(240, h * .33); g.lineTo(279, h * .17); g.lineTo(318, h * .33); g.fill(); g.fillRect(277, h * .11, 4, 46);
          g.fillStyle = lit ? '#FFE9B8' : '#F4EFE2'; if (lit) { g.shadowColor = '#FFE9B8'; g.shadowBlur = 24; } g.beginPath(); g.arc(279, h * .41, 22, 0, 7); g.fill(); g.shadowBlur = 0; g.strokeStyle = '#1A2040'; g.lineWidth = 3; g.beginPath(); g.moveTo(279, h * .41 - 15); g.lineTo(279, h * .41); g.lineTo(290, h * .41 + 6); g.stroke();
          row.forEach(([x, y, W2], i) => lamps(x, y * h, W2, 130, 16, 'l' + i));
        } else {
          g.fillStyle = far; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * .64); g.quadraticCurveTo(w * .18, h * .46, w * .38, h * .6); g.quadraticCurveTo(w * .6, h * .48, w * .8, h * .61); g.quadraticCurveTo(w * .93, h * .54, w, h * .6); g.lineTo(w, h); g.fill();
          const mid = mixHex(far, near, .5); [[380, .58, 40], [424, .5, 46], [474, .55, 36], [514, .45, 42], [560, .58, 52]].forEach(([x, y, W2], i) => { g.fillStyle = mid; g.fillRect(x, y * h, W2, h); lamps(x, y * h, W2, 150, 16, 'a' + i); });
          g.fillStyle = near; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * .84); g.quadraticCurveTo(w * .4, h * .74, w, h * .86); g.lineTo(w, h); g.fill(); lamps(0, h * .86, w, 90, 40, 'low');
          for (const [x, y, k] of [[150, .28, 1.3], [276, .43, .95], [752, .32, 1.2]]) { g.strokeStyle = near; g.lineWidth = 12 * k; g.beginPath(); g.moveTo(x - 14, h); g.quadraticCurveTo(x - 16, h * .7, x, y * h); g.stroke(); g.fillStyle = near; for (let a = 0; a < 9; a++) { const q = a / 8 * Math.PI * 1.25 - Math.PI * 1.12, L = 96 * k, px = x + Math.cos(q) * L, py = y * h + Math.sin(q) * L * .55 + 26 * k; g.beginPath(); g.moveTo(x, y * h); g.quadraticCurveTo(x + Math.cos(q) * L * .5, y * h + Math.sin(q) * L * .8 - 12 * k, px, py); g.quadraticCurveTo(x + Math.cos(q) * L * .45, y * h + Math.sin(q) * L * .45 + 8 * k, x, y * h + 9 * k); g.fill(); } }
        }
        if (wx === 'fog') { g.globalAlpha = .55; g.fillStyle = mixHex('#3A4266', '#E8EEF2', d); g.fillRect(0, h * .35, w, h); g.globalAlpha = 1; }
      });
    }
    const seen = { ldn: view('ldn'), la: view('la') };
    const rainT = paint(256, 256, (g, w, h, snow) => { g.clearRect(0, 0, w, h); const rnd = seeded('rain'); g.strokeStyle = 'rgba(235,243,255,.75)'; g.fillStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 1.5; for (let i = 0; i < (snow ? 34 : 46); i++) { const x = rnd() * w, y = rnd() * h; if (snow) { g.beginPath(); g.arc(x, y, 1.6 + rnd() * 2, 0, 7); g.fill(); } else { g.beginPath(); g.moveTo(x, y); g.lineTo(x - 3, y + 16 + rnd() * 10); g.stroke(); } } });
    const falls = {};
    for (const [id, W, side] of [['la', WA, 1], ['ldn', WL, -1]]) {
      const w = W.b - W.a + .5, h = W.y1 - W.y0 + .5, u = (W.a + W.b) / 2, y = (W.y0 + W.y1) / 2;
      const p = live(add(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: seen[id], toneMapped: false }), side > 0 ? u : -.34, y, side > 0 ? -.34 : u, still3d)); p.castShadow = p.receiveShadow = false; if (side < 0) p.rotation.y = Math.PI / 2;
      const ft = rainT.clone(); ft.wrapS = ft.wrapT = T.RepeatWrapping; ft.repeat.set(1.6, 1.2); const f = live(add(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: ft, transparent: true, depthWrite: false, toneMapped: false }), side > 0 ? u : -.3, y, side > 0 ? -.3 : u, still3d)); f.castShadow = f.receiveShadow = false; f.visible = false; if (side < 0) f.rotation.y = Math.PI / 2; falls[id] = f;
    }

    // ---------- furniture ----------
    const brass = mat('#C79A4B', { metalness: .75, roughness: .32 }), dark = mat('#1B1C22', { roughness: .7 }), oak = mat('#B07C4E', { roughness: .6 }), cream = mat('#F1ECE4', { roughness: .95 }), white = mat('#FBF8F3', { roughness: .6 }), red = mat('#D6463A', { roughness: .7 }), blue = mat('#3F6EA6', { roughness: .85 }), gold = mat('#F3B557', { roughness: .85 }), green = mat('#79A88F', { roughness: .8 });
    const rugT = paint(512, 512, (g, w) => { g.fillStyle = '#F4EFE8'; g.fillRect(0, 0, w, w); ['#D9574A', '#F4EFE8', '#F3B557', '#F4EFE8', '#3F6EA6', '#F4EFE8'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(w / 2, w / 2, w * (.495 - i * .034), 0, 7); g.fill(); }); }); rugT.redo();
    const rug = add(new T.CircleGeometry(3.7, 72), mat('#FFFFFF', { map: rugT, roughness: 1 }), 7.9, .05, 7.9, still3d); rug.rotation.x = -Math.PI / 2; rug.castShadow = false;
    add(cyl(3.7, 3.72, .05, 72), cream, 7.9, .024, 7.9, still3d);
    const sofa = group(still3d, 6.35, 0, 6.35, Math.PI / 4);
    add(rbox(4.7, .62, 1.85, .2), cream, 0, .62, 0, sofa); add(rbox(4.7, 1.55, .58, .25), cream, 0, 1.2, -.82, sofa);
    for (const x of [-2.3, 2.3]) add(rbox(.64, 1.15, 1.95, .27), cream, x, .82, .02, sofa);
    for (const x of [-.97, .97]) add(rbox(1.88, .34, 1.45, .15), cream, x, 1.0, .18, sofa);
    { const a = add(rbox(.95, .95, .34, .15), gold, -1.72, 1.55, -.36, sofa); a.rotation.set(-.25, .3, .12); const b = add(rbox(.9, .9, .34, .15), blue, 1.76, 1.53, -.36, sofa); b.rotation.set(-.25, -.3, -.1); }
    for (const x of [-2, 2]) for (const z of [-.65, .75]) add(cyl(.06, .045, .34, 12), oak, x, .16, z, sofa);
    // the low table: today's question in its box, a game, two mugs
    const tb = group(still3d, 8.95, 0, 8.95, Math.PI / 4);
    add(rbox(3.0, .12, 1.55, .055), oak, 0, .74, 0, tb); for (const x of [-1.25, 1.25]) for (const z of [-.55, .55]) add(cyl(.05, .04, .7, 12), oak, x, .35, z, tb);
    for (const [c, x, z] of [['#F4F1EA', -.12, -.35], ['#D6463A', .28, -.42]]) { add(lathe([[0, 0], [.12, 0], [.14, .03], [.14, .28], [.115, .28], [.11, .05], [0, .05]], 24), mat(c, { roughness: .4 }), x, .8, z, tb); add(new T.TorusGeometry(.08, .022, 8, 18), mat(c, { roughness: .4 }), x + .16, .95, z, tb); }
    const askBox = live(group(tb, -.92, .8, .15)); add(rbox(.62, .4, .5, .06), blue, 0, .2, 0, askBox); const askLid = live(group(askBox, 0, .4, -.25)); add(rbox(.66, .07, .54, .03), gold, 0, .03, .25, askLid); const askT = paint(256, 256, (g, w) => { g.fillStyle = '#FFF9EE'; g.fillRect(0, 0, w, w); g.fillStyle = '#3F6EA6'; g.font = '700 190px ' + FONT; g.textAlign = 'center'; g.fillText('?', w / 2, 196); }); const askCard = add(new T.PlaneGeometry(.42, .42), mat('#FFFFFF', { map: askT, side: T.DoubleSide }), 0, .5, .02, askBox); askCard.rotation.x = -.25;
    // four in a row, standing up in its frame
    const fourG = live(group(tb, .95, .8, .12, 0)); { const s = new T.Shape(); s.moveTo(-.56, 0); s.lineTo(.56, 0); s.lineTo(.56, .84); s.lineTo(-.56, .84); s.closePath(); for (let x = 0; x < 7; x++) for (let y = 0; y < 6; y++) { const p = new T.Path(); p.absarc(-.45 + x * .15, .1 + y * .13, .05, 0, Math.PI * 2); s.holes.push(p); } add(new T.ExtrudeGeometry(s, { depth: .07, bevelEnabled: false }), mat('#3F6EA6', { roughness: .4 }), 0, .03, -.035, fourG); add(rbox(1.24, .06, .34, .02), dark, 0, .03, 0, fourG); }
    const discs = []; { const dg = cyl(.052, .052, .05, 16); dg.rotateX(Math.PI / 2); for (let i = 0; i < 42; i++) { const d = add(dg, gold, -.45 + (i % 7) * .15, .13 + Math.floor(i / 7) * .13, 0, fourG); d.visible = false; discs.push(d); } }

    // London side: the calendar, the window, the notice board, the bed
    add(rbox(.8, .1, 3.9, .03), oak, .48, 1.14, 5.2, still3d); add(rbox(.8, .1, 3.9, .03), oak, .48, .16, 5.2, still3d); for (const z of [3.27, 5.2, 7.13]) add(rbox(.78, .96, .1, .03), oak, .48, .65, z, still3d);
    { const c = ['#D6463A', '#F4F1EA', '#F3B557', '#2F4F7C', '#79A88F', '#F0A98E', '#1F2A44'], rnd = seeded('books'); let z = 3.42; for (let i = 0; z < 6.95; i++) { if (Math.abs(z - 5.12) < .2) { z = 5.32; continue; } const w = .1 + rnd() * .07, h = .5 + rnd() * .26; add(rbox(.5, h, w, .015), mat(c[i % 7]), .52, .21 + h / 2, z + w / 2, still3d); z += w + .012; if (rnd() < .07) z += .3; } }
    const bed = group(still3d, 0, 0, 11.68);
    add(rbox(4.5, .5, 3.35, .12), oak, 2.45, .42, 0, bed); add(rbox(.32, 2.1, 3.55, .14), oak, .3, 1.05, 0, bed); add(rbox(4.2, .55, 3.15, .22), white, 2.5, .88, 0, bed);
    for (const z of [-.75, .75]) { const p = add(rbox(.95, .34, 1.25, .16), z < 0 ? mat('#FBE3D6', { roughness: 1 }) : mat('#E3E9F4', { roughness: 1 }), 1.0, 1.28, z, bed); p.rotation.z = .16; }
    const duvet = live(group(bed, 2.05, 1.1, 0)); add(rbox(2.9, .52, 3.4, .24), mat('#4B67A0', { roughness: 1 }), 1.32, .12, 0, duvet); add(rbox(.62, .56, 3.42, .24), mat('#F4EFE8', { roughness: 1 }), -.02, .12, 0, duvet);
    // the lamp by the bed
    const lampG = group(still3d, .95, 0, 9.72); add(cyl(.36, .4, .08), dark, 0, .04, 0, lampG); add(cyl(.035, .035, 3.3, 12), brass, 0, 1.7, 0, lampG);
    const shadeM = new T.MeshStandardMaterial({ color: col('#FFF1D6'), side: T.DoubleSide, roughness: 1, emissive: col('#FFB862'), emissiveIntensity: 1 });
    const shade = live(add(new T.CylinderGeometry(.4, .62, .7, 36, 1, true), shadeM, 0, 3.42, 0, lampG)); shade.castShadow = false;
    // notice board: notes they leave each other
    const cork = paint(512, 360, (g, w, h) => { g.fillStyle = '#C99A66'; g.fillRect(0, 0, w, h); const rnd = seeded('cork'); for (let i = 0; i < 2600; i++) { g.fillStyle = rnd() < .5 ? 'rgba(95,58,24,.22)' : 'rgba(255,226,180,.22)'; g.fillRect(rnd() * w, rnd() * h, 2, 2); } }); cork.redo();
    { const f = add(rbox(3.0, 2.15, .1, .04), white, .06, 3.0, 8.75, still3d); f.rotation.y = Math.PI / 2; const c = add(new T.PlaneGeometry(2.78, 1.93), mat('#FFFFFF', { map: cork, roughness: 1 }), .125, 3.0, 8.75, still3d); c.rotation.y = Math.PI / 2; c.castShadow = false; }

    // Los Angeles side: the fridge and a counter, the window, the record player, the photos
    const fr = group(still3d, 1.75, 0, .8); const mint = mat('#CFE6DF', { roughness: .28 });
    add(rbox(1.7, 3.35, 1.3, .2), mint, 0, 1.74, 0, fr); add(rbox(1.6, .02, .06, .008), mat('#8FB3A8'), 0, 2.36, .63, fr); add(rbox(.07, .5, .1, .03), brass, .6, 2.72, .69, fr); add(rbox(.07, .75, .1, .03), brass, .6, 1.8, .69, fr);
    const kit = group(still3d, 3.75, 0, .72); add(rbox(2.0, 1.45, 1.15, .06), green, 0, .78, 0, kit); add(rbox(2.12, .1, 1.25, .04), mat('#F6F1E8', { roughness: .35 }), 0, 1.56, 0, kit); for (const x of [-.5, .5]) { add(rbox(.9, 1.2, .04, .02), mat('#86B49B', { roughness: .7 }), x, .8, .58, kit); add(ball(.045, 12, 10), brass, x + (x < 0 ? .3 : -.3), .95, .62, kit); }
    add(lathe([[0, 0], [.26, 0], [.3, .08], [.27, .3], [.15, .42], [0, .44]], 28), red, -.5, 1.61, -.02, kit); add(ball(.045, 12, 10), dark, -.5, 2.08, -.02, kit); add(tube([[-.26, 1.72, -.02], [-.1, 1.8, -.02], [-.04, 1.95, -.02]], .04, 10), red, 0, 0, 0, kit); add(tube([[-.74, 1.7, -.02], [-.86, 1.95, -.02], [-.62, 2.1, -.02]], .025, 14), dark, 0, 0, 0, kit);
    for (const [x, c] of [[.25, '#F4F1EA'], [.55, '#F3B557']]) add(lathe([[0, 0], [.11, 0], [.13, .26], [.11, .26], [.1, .03], [0, .03]], 20), mat(c, { roughness: .4 }), x, 1.61, .1, kit);
    const side = group(still3d, 11.7, 0, .62); add(rbox(2.7, 1.05, 1.0, .06), oak, 0, .72, 0, side); for (const x of [-1.2, 1.2]) for (const z of [-.35, .35]) add(cyl(.045, .035, .22, 10), dark, x, .1, z, side); for (const x of [-.68, .68]) { add(rbox(1.24, .8, .04, .02), mat('#C08D5D', { roughness: .6 }), x, .72, .5, side); add(ball(.04, 12, 10), brass, x + (x < 0 ? .42 : -.42), .72, .54, side); }
    add(rbox(1.15, .22, .85, .05), red, -.2, 1.36, 0, side); const deck = live(group(side, -.32, 1.48, 0)); add(cyl(.34, .34, .03, 40), dark, 0, 0, 0, deck); add(cyl(.12, .12, .035, 24), gold, 0, .002, 0, deck); add(new T.BoxGeometry(.05, .037, .12), white, .06, .003, 0, deck); const arm = live(group(side, .24, 1.5, -.28)); add(rbox(.03, .03, .5, .012), brass, 0, .03, .24, arm); add(cyl(.05, .05, .08, 14), brass, 0, .02, 0, arm);
    { const rnd = seeded('lp'); for (let i = 0; i < 8; i++) add(rbox(.03, .62, .6, .008), mat(['#D6463A', '#3F6EA6', '#F3B557', '#79A88F', '#1F2A44', '#F0A98E'][i % 6]), .62 + i * .05, 1.56, .02 + rnd() * .04, side).rotation.z = -.05; }

    // clocks: each city's own time
    const clocks = {};
    for (const [id, x, y, z, ry] of [['la', 4.35, 4.35, .02, 0], ['ldn', .02, 4.75, 1.75, Math.PI / 2]]) { const g = group(still3d, x, y, z, ry); add(cyl(.4, .4, .1, 44), dark, 0, 0, .05, g).rotation.x = Math.PI / 2; add(new T.CircleGeometry(.345, 44), mat('#FFFFFF', { roughness: .5 }), 0, 0, .105, g).castShadow = false; const hand = (w, l) => { const e = live(group(g)); add(new T.BoxGeometry(w, l, .015), dark, 0, l / 2 - .03, .12, e).castShadow = false; return e; }; clocks[id] = [hand(.045, .2), hand(.028, .29)]; }

    // the calendar, the to-do note and the paper chain: the board's own words, on the wall
    const calT = paint(560, 640, (g, w, h, m) => { g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, w, h); g.fillStyle = '#D6463A'; g.fillRect(0, 0, w, 118); if (!m) return; g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 58px ' + FONT; g.fillText(m.name, w / 2, 80); g.font = '600 33px ' + FONT; 'MTWTFSS'.split('').forEach((c, i) => { g.fillStyle = '#D6463A'; g.fillText(c, 52 + i * 76, 176); }); for (let i = 1; i <= m.count; i++) { const k = i + m.first - 1, X = 52 + (k % 7) * 76, Y = 244 + Math.floor(k / 7) * 72; if (i === m.today) { g.fillStyle = '#D6463A'; g.beginPath(); g.arc(X, Y - 12, 31, 0, 7); g.fill(); } g.fillStyle = i === m.today ? '#fff' : '#23262F'; g.fillText(i, X, Y); if (m.plans.includes(i)) { g.fillStyle = i === m.today ? '#FFD9A0' : '#3F6EA6'; g.beginPath(); g.arc(X, Y + 13, 6, 0, 7); g.fill(); } } });
    { const b = add(rbox(1.75, 2.0, .06, .02), white, .05, 3.0, 1.75, still3d); b.rotation.y = Math.PI / 2; const f = live(add(new T.PlaneGeometry(1.69, 1.94), mat('#FFFFFF', { map: calT, roughness: .9 }), .09, 3.0, 1.75, still3d)); f.rotation.y = Math.PI / 2; f.castShadow = false; }
    const todoT = paint(360, 420, (g, w, h, list, more) => { g.fillStyle = '#FFF3BF'; g.fillRect(0, 0, w, h); g.fillStyle = '#2A2620'; g.font = '700 46px ' + FONT; g.fillText('To do', 28, 66); g.font = '500 31px ' + FONT; const L = (list || []).slice(0, 4); if (!L.length) { g.globalAlpha = .6; g.fillText('Nothing yet', 28, 130); return; } L.forEach((t, i) => { const y = 132 + i * 62; g.lineWidth = 4; g.strokeStyle = '#2A2620'; g.strokeRect(28, y - 24, 25, 25); let s = t; while (s.length > 2 && g.measureText(s + '…').width > w - 92) s = s.slice(0, -1); g.fillText(s === t ? t : s.trim() + '…', 70, y); }); if (more > 0) { g.globalAlpha = .6; g.fillText('and ' + more + ' more', 28, 132 + 4 * 62 + 6); } });
    { const n = live(add(new T.PlaneGeometry(.98, 1.14), mat('#FFFFFF', { map: todoT, roughness: .9 }), -.2, 1.62, .665, fr)); n.rotation.z = .045; n.castShadow = false; add(ball(.05, 14, 10), red, -.2, 2.14, .69, fr); }
    const chain = live(group(still3d, .62, HT - .1, .62)); const linkG = new T.TorusGeometry(.13, .032, 8, 20); linkG.scale(1, .82, 1.7); const linkM = ['#D6463A', '#F3B557', '#FFFFFF', '#3F6EA6', '#79A88F'].map((c) => mat(c, { roughness: .9, side: T.DoubleSide }));
    function setChain(days) { while (chain.children.length) chain.remove(chain.children[0]); const n = days == null ? 0 : clamp(days, 1, 17); for (let i = 0; i < n; i++) { const l = add(linkG, linkM[i % 5], 0, -.12 - i * .205, 0, chain); l.rotation.y = i % 2 ? Math.PI / 4 + Math.PI / 2 : Math.PI / 4; } shadows(); }

    // fairy lights along the top of both walls
    const fairyM = new T.MeshStandardMaterial({ color: col('#FFE9BF'), emissive: col('#FFC56B'), emissiveIntensity: 2.4, roughness: .4 }), fairy = group(still3d);
    { const g = ball(.055, 10, 8), w = mat('#2A3A33', { roughness: .8 }); for (const s of [0, 1]) for (let k = 0; k < 5; k++) { const a = .25 + k * 2.75, b = a + 2.75, pts = []; for (let i = 0; i <= 10; i++) { const u = mix(a, b, i / 10), y = HT - .28 - Math.sin(i / 10 * Math.PI) * .3; pts.push(s ? [u, y, .1] : [.1, y, u]); if (i < 10 && i % 2 === 0) { const e = add(g, fairyM, s ? u : .13, y - .08, s ? .13 : u, fairy); e.castShadow = false; e.receiveShadow = false; } } add(tube(pts, .012, 20), w, 0, 0, 0, still3d).castShadow = false; } }

    // a palm in the corner
    const corner = group(still3d, 12.75, 0, 2.45);
    {
      add(lathe([[0, 0], [.5, 0], [.62, .8], [.54, .8], [.5, .7], [0, .7]], 40), white, 0, 0, 0, corner); const leaf = new T.Shape(); leaf.moveTo(0, 0); leaf.quadraticCurveTo(.3, .8, 0, 2.3); leaf.quadraticCurveTo(-.3, .8, 0, 0); const g0 = new T.ShapeGeometry(leaf, 16), p = g0.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, y * y * .28); } g0.computeVertexNormals();
      for (let i = 0; i < 13; i++) { const l = add(g0, mat(i % 2 ? '#3E8A5E' : '#59A874', { side: T.DoubleSide, roughness: .55 }), 0, .7, 0, corner); l.rotation.order = 'YXZ'; l.rotation.set(.1 + (i % 4) * .15, i * 2.4, 0); l.scale.setScalar(.9 + (i % 3) * .2); }
    }

    // the easel
    const easel = group(still3d, 12.5, 0, 6.6, .12); { const L = (a, b) => add(tube([a, b], .045, 2), oak, 0, 0, 0, easel); L([-.75, 0, .25], [-.2, 3.5, -.12]); L([.75, 0, .25], [.2, 3.5, -.12]); L([0, 0, -.95], [0, 3.3, -.16]); add(rbox(2.0, .08, .24, .03), oak, 0, 1.36, .2, easel); }
    const drawT = paint(720, 520, (g, w, h, strokes) => { g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, w, h); g.lineCap = g.lineJoin = 'round'; if (!strokes || !strokes.length) { g.fillStyle = 'rgba(35,38,47,.35)'; g.font = 'italic 400 44px ' + VOICE; g.textAlign = 'center'; g.fillText('Draw something', w / 2, h / 2 + 12); return; } for (const s of strokes) line(g, s, w, h); });
    function line(g, s, w, h) { const p = s.p; g.strokeStyle = s.c; g.lineWidth = s.w * w / 720; g.beginPath(); g.moveTo(p[0] * w / 1000, p[1] * h / 720); if (p.length === 2) g.lineTo(p[0] * w / 1000 + .1, p[1] * h / 720); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * w / 1000, p[i + 1] * h / 720); g.stroke(); }
    { const e = group(easel, 0, 2.2, .14); e.rotation.x = -.1; add(rbox(2.12, 1.58, .07, .02), white, 0, 0, 0, e); const f = live(add(new T.PlaneGeometry(2.02, 1.46), mat('#FFFFFF', { map: drawT, roughness: .8 }), 0, 0, .04, e)); f.castShadow = false; }

    // the plant they both water: it grows a little each day someone does
    const plantG = live(group(still3d, 10.1, 0, .95));
    function setPlant(points) {
      while (plantG.children.length) plantG.remove(plantG.children[0]);
      add(lathe([[0, 0], [.36, 0], [.46, .62], [.4, .62], [.36, .54], [0, .54]], 36), mat('#C9694C', { roughness: .8 }), 0, 0, 0, plantG); add(cyl(.38, .38, .03), mat('#4A3527'), 0, .55, 0, plantG);
      const p = clamp(points || 0, 0, 60), h = .35 + Math.min(p, 40) * .05, stem = mat('#4F8F5B', { roughness: .7 }), leafM = mat('#67B173', { side: T.DoubleSide, roughness: .55 }), n = clamp(2 + Math.floor(p * .55), 2, 22);
      add(tube([[0, .5, 0], [.05, .5 + h * .5, .03], [-.02, .5 + h, 0]], .035, 14), stem, 0, 0, 0, plantG);
      const lf = new T.Shape(); lf.moveTo(0, 0); lf.quadraticCurveTo(.17, .2, 0, .5); lf.quadraticCurveTo(-.17, .2, 0, 0); const lg = new T.ShapeGeometry(lf, 8), q = lg.attributes.position; for (let i = 0; i < q.count; i++) { const y = q.getY(i); q.setZ(i, y * y * .6); } lg.computeVertexNormals();
      for (let i = 0; i < n; i++) { const l = add(lg, leafM, .02, .55 + h * (i + 1) / n, 0, plantG); l.rotation.order = 'YXZ'; l.rotation.set(.75, i * 2.4, 0); l.scale.setScalar(.7 + .5 * (1 - i / n)); }
      const flowers = p >= 8 ? clamp(Math.floor((p - 4) / 4), 1, 9) : 0, pg = ball(.075, 10, 8); pg.scale(1, .55, 1);
      for (let i = 0; i < flowers; i++) { const a = i * 2.4 + .6, r = i ? .2 + (i % 3) * .09 : 0, y = .6 + h * (i ? .62 + (i % 4) * .12 : 1.06), f = group(plantG, Math.cos(a) * r, y, Math.sin(a) * r); f.rotation.set(.5, a, 0); for (let k = 0; k < 6; k++) add(pg, mat(i % 2 ? '#F6A6B2' : '#FF7F6E', { roughness: .7 }), Math.cos(k * 1.047) * .1, 0, Math.sin(k * 1.047) * .1, f); add(ball(.06, 10, 8), gold, 0, .03, 0, f); }
      bake(plantG); shadows();
    }

    // presents waiting to be opened, on the floor by the palm
    const giftsG = live(group(still3d)), GIFT = [['#D6463A', '#FBF8F3'], ['#3F6EA6', '#F3B557'], ['#F3B557', '#D6463A'], ['#79A88F', '#FBF8F3'], ['#F0A98E', '#3F6EA6']], giftAt = [[12.1, 4.0], [13.0, 4.5], [11.3, 3.6], [13.1, 5.4], [12.2, 4.9]]; let gifts = [];
    function setGifts(list) { while (giftsG.children.length) giftsG.remove(giftsG.children[0]); gifts = list.slice(0, 5).map((it, i) => { const [a, b] = GIFT[(it.c || 0) % 5], s = .62 + (i % 3) * .1, g = group(giftsG, giftAt[i][0], 0, giftAt[i][1], .4 + i); add(rbox(s, s * .85, s, .03), mat(a), 0, s * .425, 0, g); add(rbox(s + .02, s * .87, .13, .02), mat(b), 0, s * .43, 0, g); add(rbox(.13, s * .87, s + .02, .02), mat(b), 0, s * .43, 0, g); for (const r of [-1, 1]) { const w = add(new T.TorusGeometry(.12, .035, 8, 18), mat(b), r * .11, s * .85 + .1, 0, g); w.rotation.set(0, 0, r * .5); w.scale.set(1.15, .8, 1); } g.userData.mine = it.mine; return g; }); bakeKids(giftsG); shadows(); }
    const bakeKids = (g) => g.children.forEach(bake);

    // notes on the board: their own words, readable up close
    const notesG = live(group(still3d)), NOTE = ['#FFF0A8', '#FFD3C7', '#CFE6F7', '#D6EED2', '#EBDCF8'];
    function setNotes(list) {
      notesG.children.forEach((m) => { if (m.material.map) { m.material.map.dispose(); m.material.dispose(); } }); while (notesG.children.length) notesG.remove(notesG.children[0]);
      list.slice(-8).forEach((n, i) => {
        const t = paint(256, 256, (g, w, h) => { g.fillStyle = NOTE[(n.c || 0) % 5]; g.fillRect(0, 0, w, h); g.fillStyle = '#2A2620'; let s = 46; const W = (n.x || '').split(/\s+/); let L; for (;;) { g.font = '500 ' + s + 'px ' + VOICE; L = ['']; for (const q of W) { const c = L[L.length - 1]; if (!c) L[L.length - 1] = q; else if (g.measureText(c + ' ' + q).width < w - 36) L[L.length - 1] = c + ' ' + q; else L.push(q); } if (s <= 20 || (L.length * s * 1.16 < h - 46 && L.every((q) => g.measureText(q).width < w - 30))) break; s -= 3; } L.slice(0, Math.floor((h - 30) / (s * 1.16))).forEach((q, k) => g.fillText(q, 18, 26 + s * .8 + k * s * 1.16)); });
        t.redo(); const m = add(new T.PlaneGeometry(.62, .62), new T.MeshStandardMaterial({ map: t, roughness: .95, emissive: col('#FFFFFF'), emissiveMap: t, emissiveIntensity: n.fresh ? .55 : .06 }), .15 + (i % 2) * .008, 3.5 - Math.floor(i / 4) * .92, 7.75 + (3 - (i % 4)) * .665 + .0, notesG); m.rotation.order = 'YXZ'; m.rotation.y = Math.PI / 2; const r = seeded(n.id); m.rotation.z = (r() - .5) * .16; m.castShadow = false; add(ball(.035, 10, 8), n.fresh ? red : blue, .19, m.position.y + .27, m.position.z, notesG).castShadow = false;
      });
      dirty = 2;
    }
    // photos in frames, over the record player
    const framesG = live(group(still3d)), FRAME = [[10.85, 3.35, 1.25, 1.55], [12.15, 3.75, 1.1, .95], [12.2, 2.62, 1.25, 1.0]], photos = [null, null, null];
    const pic = FRAME.map(([x, y, w, h], i) => { add(rbox(w, h, .09, .03), i === 1 ? brass : white, x, y, .05, framesG); const f = add(new T.PlaneGeometry(w - .16, h - .16), new T.MeshStandardMaterial({ color: col('#DDD5C8'), roughness: .6 }), x, y, .1, framesG); f.castShadow = false; return f; });
    function setFrame(i, img) { const m = pic[i].material, [, , w, h] = FRAME[i]; if (m.map) { m.map.dispose(); m.map = null; } photos[i] = img || null; if (img) { const t = new T.Texture(img); t.encoding = T.sRGBEncoding; const a = img.width / img.height, b = (w - .16) / (h - .16); if (a > b) { t.repeat.set(b / a, 1); t.offset.set((1 - b / a) / 2, 0); } else { t.repeat.set(1, a / b); t.offset.set(0, (1 - a / b) / 2); } t.needsUpdate = true; m.map = t; m.color.set(0xffffff); } else m.color.copy(col('#DDD5C8')); m.needsUpdate = true; dirty = 2; }

    // The heart wall: each heart of the last day is on the wall of the one it was sent to, London's or Los Angeles', in the
    // place its id picks, only ever on bare wall. A new one flies over from the one who sent it and pops on where it lands.
    // Mo, 22 Dec 2026: "i also want the heart counter, the original heart animations on the different walls ect ok".
    const heartS = new T.Shape(); heartS.moveTo(0, -.2); heartS.bezierCurveTo(-.42, .06, -.24, .34, 0, .15); heartS.bezierCurveTo(.24, .34, .42, .06, 0, -.2);
    const heartG = new T.ExtrudeGeometry(heartS, { depth: .05, bevelEnabled: true, bevelSize: .025, bevelThickness: .03, bevelSegments: 3, curveSegments: 12 }), heartM = mat('#E5483C', { roughness: .5, emissive: col('#E5483C'), emissiveIntensity: .22 }), wallH = live(group(still3d));
    const BARE = (() => { const out = { mo: [], semal: [] }, keep = { mo: [[.8, 1.9, 2.7, 5.3], [2.3, 1.4, 8.1, 5.05], [7.1, 1.8, 10.4, 4.25], [10, 0, 14, 2.3]], semal: [[0, 0, 2.75, 3.6], [3.8, 3.85, 4.9, 4.85], [2.6, 0, 4.9, 2.4], [4.5, 1.4, 10.3, 5.05], [9.3, 0, 14, 4.5]] }; for (const w in out) for (let y = 5.6, r = 0; y > 2.2; y -= .8, r++) for (let u = 1.35 + (r % 2) * .5; u < 13.2; u += .98) if (!keep[w].some((b) => u + .42 > b[0] && u - .42 < b[2] && y + .4 > b[1] && y - .4 < b[3])) out[w].push([u, y]); return out; })();
    const heartKnown = new Set(), heartAt = new Map(); let heartsIn = false, landing = 0;
    const pose1 = (m, who, u, y, r, s) => { m.position.set(who === 'semal' ? u : .03, y, who === 'semal' ? .03 : u); m.rotation.set(0, who === 'mo' ? Math.PI / 2 : 0, 0); m.rotateZ(r); m.scale.setScalar(Math.max(.001, s)); };
    function setHearts(list) {
      const L = Object.keys(BARE).flatMap((w) => list.filter((h) => h.who === w).slice(-BARE[w].length)), ids = new Set(L.map((h) => h.id)); for (const [id, q] of heartAt) if (!ids.has(id)) { wallH.remove(q.m); heartAt.delete(id); }
      for (const h of L) {
        if (heartAt.has(h.id)) continue; const P = BARE[h.who], used = new Set([...heartAt.values()].filter((q) => q.who === h.who).map((q) => q.i)), r = seeded(h.id);
        let i = Math.floor(r() * P.length); while (used.has(i)) i = (i + 1) % P.length; const tilt = (r() - .5) * .5, s = 1.38 + r() * .2, m = add(heartG, heartM, 0, 0, 0, wallH), q = { m, i, who: h.who, tilt, s, t: 9, from: null }; m.castShadow = false; const [u, y] = [P[i][0] + (r() - .5) * .12, P[i][1] + (r() - .5) * (P[i][1] > 5.3 ? .34 : .12)]; q.u = u; q.y = y; heartAt.set(h.id, q); pose1(m, h.who, u, y, tilt, s);
        if (heartsIn && !heartKnown.has(h.id) && !calm) { const a = headAt(who[h.who === 'mo' ? 'semal' : 'mo']); q.t = 0; q.from = [a.x, a.y + .4, a.z]; m.scale.setScalar(.001); landing = clock; }
        heartKnown.add(h.id);
      }
      L.forEach((h) => heartKnown.add(h.id)); heartsIn = true; dirty = 2;
    }
    const FLY = 1.25, POP = .7, spring = (k) => 1 + Math.sin(k * 9.4) * Math.exp(-k * 4.2) * .55 - Math.exp(-k * 9); // out past its size, then back to it
    function heartsMove(dt) { // true while one is on its way
      let on = false; for (const q of heartAt.values()) { if (q.t > FLY + POP) continue; on = true; q.t += dt; const w = q.who, m = q.m, to = w === 'semal' ? [q.u, q.y, .03] : [.03, q.y, q.u];
        if (q.t < FLY) { const k = q.t / FLY, e = k * k * (3 - 2 * k), out = Math.sin(k * Math.PI) * 1.5; m.position.set(mix(q.from[0], to[0], e) + (w === 'mo' ? out * .5 : 0), mix(q.from[1], to[1], e) + out * .8, mix(q.from[2], to[2], e) + (w === 'semal' ? out * .5 : 0)); m.rotation.set(0, mix(Math.PI / 4, w === 'mo' ? Math.PI / 2 : 0, e), Math.sin(k * 7) * .22); m.scale.setScalar(Math.min(1, k * 7) * q.s * .95); }
        else { const k = clamp((q.t - FLY) / POP, 0, 1); if (!q.hit) { q.hit = true; burst([to[0] + (w === 'mo' ? .5 : 0), to[1], to[2] + (w === 'semal' ? .5 : 0)], 5); if (o.onHeart) o.onHeart(w); } pose1(m, w, q.u, q.y, q.tilt, q.s * (k >= 1 ? 1 : .55 + .45 * spring(k))); } }
      return on;
    }

    bake(still3d);
    // The soft dark where things meet the floor and the walls, worked out once in Blender (house-src/things/shade.py): the
    // sofa, the bed and the shelves then stand on the floor instead of floating over it.
    { const im = new Image(); im.onload = () => { for (const [x, y, z, h, rx, ry, u, v, r, k] of [[SIZE / 2, .058, SIZE / 2, SIZE, -Math.PI / 2, 0, 0, 0, 1, .62], [.012, HT / 2, SIZE / 2, HT, 0, Math.PI / 2, .5, .5, .5, .46], [SIZE / 2, HT / 2, .012, HT, 0, 0, .5, 0, .5, .46]]) { const t = new T.Texture(im); t.repeat.set(.5, r); t.offset.set(u, v); t.needsUpdate = true; const e = live(add(new T.PlaneGeometry(SIZE, h), new T.MeshBasicMaterial({ color: col('#2A130C'), alphaMap: t, opacity: k, transparent: true, depthWrite: false, toneMapped: false }), x, y, z, still3d)); e.rotation.set(rx, ry, 0); e.castShadow = e.receiveShadow = false; } dirty = 2; }; im.src = 'house-shade.webp?v=1'; }

    // ---------- the two of them ----------
    const skin = { mo: mat('#DDA680', { roughness: .7 }), semal: mat('#E5B08B', { roughness: .7 }) };
    const checkT = paint(64, 64, (g) => { g.fillStyle = '#FBF6EE'; g.fillRect(0, 0, 64, 64); g.fillStyle = 'rgba(208,58,46,.62)'; g.fillRect(0, 0, 32, 64); g.fillRect(0, 0, 64, 32); }); checkT.wrapS = checkT.wrapT = T.RepeatWrapping; checkT.redo();
    const check = (a, b) => { const t = checkT.clone(); t.needsUpdate = true; t.repeat.set(a, b); return new T.MeshStandardMaterial({ map: t, roughness: 1 }); };
    const beanie = (p, c1, c2, r) => { const g = group(p), P = []; for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI / 2; P.push([r * Math.cos(a) + .0001, r * 1.16 * Math.sin(a)]); } add(ribs(lathe(P, 120), 30, .011), mat(c1, { roughness: 1 }), 0, 0, 0, g); add(ribs(lathe([[r * .96, -.13], [r * 1.07, -.12], [r * 1.1, 0], [r * 1.07, .11], [r * .95, .13]], 120), 30, .013), mat(c2, { roughness: 1 }), 0, .02, 0, g); g.position.y = .1; g.rotation.x = -.12; return g; };
    const HIP = 1.0;
    function person(who) {
      const M = who === 'mo', root = live(group(S)), lie = group(root), body = group(lie), P = { who, root, lie, body, j: {}, x: 0, z: 0, r: 0, y: 0, a: 'stand', path: null, act: null, t0: Math.random() * 9 };
      const cloth = M ? mat('#1B1C22', { roughness: .42 }) : mat('#191A20', { roughness: .62 }), leg = M ? mat('#C6A172', { roughness: .95 }) : mat('#2C4066', { roughness: .95 }), sk = skin[who], shoe = mat('#17181C', { roughness: .5 });
      const hips = group(body, 0, HIP, 0), chest = group(hips); P.j.chest = chest; P.j.hips = hips;
      for (const s of [1, -1]) { const k = s > 0 ? 'L' : 'R', w = M ? 1 : .88, th = group(hips, s * .2 * w, 0, 0); add(tube([[0, .04, 0], [0, -.24, .01], [0, -.5, 0]], .165 * w, 8), leg, 0, 0, 0, th); add(ball(.165 * w, 14, 10), leg, 0, -.5, 0, th); const sh = group(th, 0, -.5, 0); add(tube([[0, 0, 0], [0, -.2, 0], [0, -.4, 0]], .155 * w, 8), leg, 0, 0, 0, sh); const f = add(ball(.19, 18, 12), shoe, 0, -.4, .08, sh); f.scale.set(.85, .55, 1.35); P.j['l' + k] = th; P.j['k' + k] = sh; bakeJoint(sh); }
      if (M) { const q = [[0, -.1], [.4, -.1]]; for (let i = 0; i <= 44; i++) { const t = i / 44; q.push([mix(.53, .4, t * t) + .055 * Math.abs(Math.sin(t * Math.PI * 5)), -.08 + t * 1.12]); } q.push([.27, 1.14], [.24, 1.2], [0, 1.2]); add(lathe(q, 40), cloth, 0, 0, 0, chest).scale.z = .82; }
      else { P.j.skirt = group(chest); add(lathe([[0, -.36], [.62, -.36], [.6, -.2], [.52, .12], [.46, .4], [0, .4]], 40), cloth, 0, 0, 0, P.j.skirt).scale.z = .82; add(lathe([[0, .1], [.5, .1], [.44, .5], [.37, .95], [.26, 1.12], [0, 1.14]], 40), cloth, 0, 0, 0, chest).scale.z = .82; for (const y of [.34, .6]) add(ball(.03, 10, 8), mat('#4A4C58'), 0, y, .405 - (y - .34) * .2, chest); }
      for (const s of [1, -1]) { const k = s > 0 ? 'L' : 'R', a = group(chest, s * (M ? .43 : .36), .92, 0); if (M) for (let i = 0; i < 4; i++) add(ball(.18, 16, 12), cloth, s * .02, -.02 - i * .13, 0, a).scale.set(1, .72, 1); else add(tube([[0, .02, 0], [s * .02, -.2, 0], [s * .02, -.42, 0]], .125, 8), cloth, 0, 0, 0, a); if (!M) add(ball(.13, 14, 10), cloth, 0, 0, 0, a); const f = group(a, s * .02, -.42, 0); if (M) for (let i = 0; i < 3; i++) add(ball(.165, 16, 12), cloth, 0, -.02 - i * .12, 0, f).scale.set(1, .72, 1); else { add(ball(.125, 14, 10), cloth, 0, 0, 0, f); add(tube([[0, 0, 0], [0, -.14, 0], [0, -.3, 0]], .118, 8), cloth, 0, 0, 0, f); } add(ball(M ? .115 : .105, 16, 12), sk, 0, M ? -.4 : -.38, 0, f); P.j['a' + k] = a; P.j['f' + k] = f; if (s < 0) { P.phone = live(add(rbox(.2, .36, .03, .012), dark, .02, -.5, .1, f)); P.phone.rotation.x = -.5; P.phone.visible = false; P.can = live(group(f, 0, -.46, .06)); add(lathe([[0, 0], [.17, 0], [.15, .28], [0, .28]], 20), red, 0, -.14, .1, P.can); add(tube([[0, 0, .24], [0, .08, .42], [0, .2, .55]], .03, 8), red, 0, 0, 0, P.can); P.can.visible = false; } bakeJoint(f); bakeJoint(a, f); }
      const neck = group(chest, 0, 1.16, 0), H = group(neck, 0, .36, .02); P.j.head = neck; P.headAt = H;
      if (M) { add(ball(.4), sk, 0, 0, 0, H).scale.set(1, 1.04, .98); const hr = mat('#2A1D18', { roughness: .8 }); add(ball(.385), hr, 0, -.03, -.075, H).scale.set(.99, .8, .9); add(rbox(.03, 1.0, .03, .01), mat('#5A5D68', { roughness: .4, metalness: .5 }), 0, .5, .44, chest); beanie(H, '#F6F3EC', '#E9E4D9', .415); }
      else {
        const hair = mat('#33231C', { roughness: .6 }); add(ball(.375), sk, 0, 0, 0, H).scale.set(1, 1.05, .98); add(ball(.42), hair, 0, -.1, -.12, H).scale.set(1.03, 1.12, .84); add(ball(.36), hair, 0, -.56, -.2, H).scale.set(1.08, 1.2, .6);
        for (const s of [-1, 1]) for (const k of [0, 1]) add(tube([[s * .33, .1, .16 - k * .16], [s * (.41 + k * .02), -.24, .2 - k * .14], [s * .35, -.5, .24 - k * .12], [s * (.41 + k * .03), -.76, .26 - k * .12], [s * .36, -.96, .27 - k * .12]], .086, 24), hair, 0, 0, 0, H);
        beanie(H, '#CE3B2F', '#B22F25', .425); const sc = add(new T.TorusGeometry(.26, .12, 14, 36), check(14, 4), 0, 1.1, .02, chest); sc.rotation.x = Math.PI / 2; sc.scale.set(1.08, .95, 1.1); const tl = add(rbox(.23, .68, .08, .035), check(4, 4), .15, .76, .4, chest); tl.rotation.set(-.16, 0, .1);
      }
      bakeJoint(neck); if (P.j.skirt) bakeJoint(P.j.skirt); bakeJoint(chest, neck, P.j.aL, P.j.aR, P.j.skirt); return P;
    }
    // One joint's own pieces become a mesh or two; the joints under it (keep) stay separate so they can bend.
    function bakeJoint(g, ...keep) { const was = keep.filter(Boolean).map((k) => [k, k.userData.live]); was.forEach(([k]) => { k.userData.live = true; }); bake(g); was.forEach(([k, v]) => { k.userData.live = v; }); }
    const who = { mo: person('mo'), semal: person('semal') }, me = () => who[o.me], them = () => who[o.me === 'mo' ? 'semal' : 'mo'];

    // How a body stands: every joint for one pose at one moment. Forward is minus on x; out to the side is plus for the left arm.
    const A0 = { y: 0, rx: 0, rz: 0, ry: 0, hx: 0, hy: 0, hz: 0, aLx: .04, aLz: .16, aRx: .04, aRz: -.16, fL: -.22, fR: -.22, lL: 0, lR: 0, kL: 0, kR: 0, lie: 0, sk: 1, bx: 0 };
    const SITS = { y: .2, lL: -1.5, lR: -1.5, kL: 1.42, kR: 1.42, sk: .42, aLx: -.42, aRx: -.42, fL: -.75, fR: -.75, aLz: .1, aRz: -.1 };
    function poseOf(P, t) {
      const b = Math.sin(t * 1.7 + P.t0), p = { ...A0, y: b * .008, hx: b * .02 }, s = P.who === 'mo' ? 1 : -1, act = P.act && P.act.k;
      const sit = P.a === 'sofa', bed = P.a === 'bed';
      if (P.path) { const w = Math.sin(t * 10.5 * P.pace), k = clamp(.55 * P.pace, .4, .95); Object.assign(p, { lL: w * k, lR: -w * k, kL: Math.max(0, -w) * .9 * k + .05, kR: Math.max(0, w) * .9 * k + .05, aLx: -w * k * .9, aRx: w * k * .9, fL: -.4, fR: -.4, y: Math.abs(Math.cos(t * 10.5 * P.pace)) * .07, rx: .05, rz: w * .03 }); return p; }
      if (sit) { Object.assign(p, SITS, { y: .2 + b * .008 }); if (P.near) { p.hz = -s * .24; p.rz = -s * .06; p.bx = s * .24; } }
      if (bed) Object.assign(p, { lie: 1, y: 0, hx: .12 + b * .015, aLx: -.1, aRx: -.1, aLz: .12, aRz: -.12 });
      if (P.a === 'phone' || (act === 'phone')) Object.assign(p, { aRx: -.62, fR: -1.45, aRz: .12, hx: .42, aLx: -.5, fL: -1.3, aLz: -.12 });
      if (bed) return p;
      if (act === 'wave') Object.assign(p, { aRz: -2.75 + Math.sin(t * 11) * .28, aRx: 0, fR: -.15, hz: -.1 });
      if (act === 'hug') { Object.assign(p, sit ? { hz: -s * .17, rz: -s * .07, bx: s * .1, aLx: -.8, aRx: -.8 } : { aLx: -1.32, aRx: -1.32, aLz: -.3, aRz: .3, fL: -.75, fR: -.75, rx: .1, hz: .2, bx: .09, rz: Math.sin(t * 1.6) * .035 }); }
      if (act === 'five') { const k = Math.min(1, (t - P.act.t) * 2.2); Object.assign(p, { aRx: -2.55 * k, aRz: 0, fR: -.1, y: k > .9 ? Math.max(0, Math.sin((t - P.act.t) * 7)) * .14 : 0 }); }
      if (act === 'dance' || P.a === 'dance') { const q = t * Math.PI * 2 * (P.bpm || 84) / 60, a = Math.sin(q), d = Math.sin(q / 2); Object.assign(p, { y: Math.abs(Math.sin(q)) * .1, rz: d * .1, ry: d * .42, hz: -d * .14, lL: Math.max(0, d) * -.35, kL: Math.max(0, d) * .7, lR: Math.max(0, -d) * -.35, kR: Math.max(0, -d) * .7, aLx: -.5 - .3 * a, aRx: -.5 + .3 * a, aLz: 1.1 + .85 * d, aRz: -1.1 + .85 * d, fL: -.7, fR: -.7 }); }
      if (act === 'water') Object.assign(p, { aRx: -1.05, fR: -.35, aRz: 0, rx: .1, hx: .22 });
      if (act === 'reach') Object.assign(p, { aRx: -1.9, fR: -.3, aRz: .05, hx: -.12 });
      if (act === 'jump') Object.assign(p, { y: Math.abs(Math.sin((t - P.act.t) * 6.5)) * .42, aLz: 2.5, aRz: -2.5, aLx: 0, aRx: 0, fL: 0, fR: 0 });
      return p;
    }
    function rig(P, t, e) {
      const want = poseOf(P, t), c = P.cur || (P.cur = { ...want }), j = P.j; for (const k in want) c[k] = mix(c[k], want[k], e);
      const f = P.off, q = f ? clamp(1 - (t - f.t) / .34, 0, 1) : 0, s = q * q * (3 - 2 * q); if (f && !q) P.off = null; P.root.position.set(P.x + (f ? f.x * s : 0), P.y + (f ? f.y * s : 0), P.z + (f ? f.z * s : 0)); P.root.rotation.y = P.r;
      P.lie.rotation.x = -Math.PI / 2 * c.lie; P.lie.position.set(0, mix(0, .3, c.lie), 0); P.body.position.set(c.bx, c.y * (1 - c.lie), 0); P.body.rotation.set(c.rx, c.ry, c.rz);
      j.head.rotation.set(c.hx, c.hy, c.hz); j.aL.rotation.set(c.aLx, 0, c.aLz); j.aR.rotation.set(c.aRx, 0, c.aRz); j.fL.rotation.x = c.fL; j.fR.rotation.x = c.fR; j.lL.rotation.x = c.lL; j.lR.rotation.x = c.lR; j.kL.rotation.x = c.kL; j.kR.rotation.x = c.kR; if (j.skirt) { j.skirt.scale.y = c.sk; j.skirt.position.y = (1 - c.sk) * .3; }
      P.phone.visible = P.a === 'phone' || (!!P.act && P.act.k === 'phone'); P.can.visible = !!P.act && P.act.k === 'water';
    }

    // ---------- where feet can go ----------
    const CELL = .4, N = Math.floor(SIZE / CELL), solid = new Uint8Array(N * N);
    const hitR = (x, z) => x < .75 || z < .75 || x > SIZE - .45 || z > SIZE - .45
      || (x < 1.25 && z > 2.9 && z < 7.6) || (x < 5.1 && z < 1.75) || (z < 1.55 && x > 9.4) || (Math.hypot(x - 12.75, z - 2.45) < 1.55) || (x < 5.1 && z > 9.75) || (Math.hypot(x - .95, z - 9.72) < .75)
      || (Math.hypot(x - 12.6, z - 6.6) < 1.1) || turned(x, z, 6.35, 6.35, 2.95, 1.25) || turned(x, z, 8.95, 8.95, 1.85, 1.15) || gifts.some((g) => Math.hypot(x - g.position.x, z - g.position.z) < .5);
    const turned = (x, z, cx, cz, hw, hd) => { const dx = x - cx, dz = z - cz, k = Math.SQRT1_2; return Math.abs((dx - dz) * k) < hw && Math.abs((dx + dz) * k) < hd; };
    const map = () => { for (let i = 0; i < N * N; i++) solid[i] = hitR((i % N + .5) * CELL, (Math.floor(i / N) + .5) * CELL) ? 1 : 0; };
    const cellOf = (x, z) => clamp(Math.floor(x / CELL), 0, N - 1) + clamp(Math.floor(z / CELL), 0, N - 1) * N, mid = (i) => [(i % N + .5) * CELL, (Math.floor(i / N) + .5) * CELL];
    function free(i) { if (!solid[i]) return i; let best = i, d = 1e9; const [x, z] = mid(i); for (let k = 0; k < N * N; k++) if (!solid[k]) { const [a, b] = mid(k), q = (a - x) ** 2 + (b - z) ** 2; if (q < d) { d = q; best = k; } } return best; }
    const clear = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .15); for (let i = 0; i <= n; i++) if (solid[cellOf(mix(a[0], b[0], i / n), mix(a[1], b[1], i / n))]) return false; return true; };
    // The shortest way round the furniture, then the corners it doesn't need taken out.
    function route(x0, z0, x1, z1) {
      map(); const a = free(cellOf(x0, z0)), b = free(cellOf(x1, z1)), end = solid[cellOf(x1, z1)] ? mid(b) : [x1, z1];
      const cost = new Float32Array(N * N).fill(1e9), from = new Int32Array(N * N).fill(-1), open = [a]; cost[a] = 0; const [bx, bz] = mid(b);
      while (open.length) { let k = 0, f = 1e9; for (let i = 0; i < open.length; i++) { const [x, z] = mid(open[i]), q = cost[open[i]] + Math.hypot(x - bx, z - bz); if (q < f) { f = q; k = i; } } const c = open.splice(k, 1)[0]; if (c === b) break; const cx = c % N, cz = Math.floor(c / N); for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { if (!dx && !dz) continue; const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue; const n = nx + nz * N; if (solid[n] || (dx && dz && (solid[cx + dx + cz * N] || solid[cx + nz * N]))) continue; const q = cost[c] + Math.hypot(dx, dz) * CELL; if (q < cost[n] - 1e-4) { cost[n] = q; from[n] = c; if (!open.includes(n)) open.push(n); } } }
      const p = []; for (let c = b; c >= 0; c = from[c]) { p.push(mid(c)); if (c === a) break; } p.reverse(); if (!p.length || cost[b] > 1e8) return [end]; p[p.length - 1] = end; const out = []; let i = 0, at = [x0, z0]; while (i < p.length) { let k = p.length - 1; while (k > i && !clear(at, p[k])) k--; out.push(p[k]); at = p[k]; i = k + 1; } return out;
    }

    // ---------- going somewhere, and doing things ----------
    const seatAt = (w) => { const [sx, sz] = SEAT[w], k = Math.SQRT1_2; return [6.35 + (sx + sz) * k, 6.35 + (sz - sx) * k]; };
    const from = (P, x, y, z) => { if (!calm) P.off = { x: x - P.x, y: y - P.y, z: z - P.z, t: clock }; }; // it was there a moment ago: the body glides from it, not jumps
    function up(P) { // standing up from the sofa or the bed: step off it first
      const x0 = P.x, y0 = P.y, z0 = P.z, was = P.a;
      if (P.a === 'sofa') { const k = Math.SQRT1_2, [sx] = SEAT[P.who]; P.x = 6.35 + (sx + 1.35) * k; P.z = 6.35 + (1.35 - sx) * k; }
      if (P.a === 'bed') { P.x = 5.35; P.z = BED_Z[P.who] - .6; }
      if (P.a === 'sofa' || P.a === 'bed') { P.y = 0; P.a = 'stand'; } if (P.a !== was) from(P, x0, y0, z0);
    }
    function go(P, x, z, then, r) {
      up(P); const p = route(P.x, P.z, clamp(x, .9, SIZE - .6), clamp(z, .9, SIZE - .6)); let L = 0, a = [P.x, P.z]; for (const q of p) { L += Math.hypot(q[0] - a[0], q[1] - a[1]); a = q; }
      P.a = 'stand'; P.act = null; P.path = p; P.pace = clamp(L / 5.5, .9, 1.9); P.then = then || null; P.face = r; if (calm) { P.x = a[0]; P.z = a[1]; P.path = null; arrive(P); }
    }
    function arrive(P) { if (P.face != null) P.want = P.face; const f = P.then; P.then = null; if (f) f(); if (P === me() && !P.hush) tellPose(); P.hush = false; }
    function sit(P, quiet) { const s = seatAt(P.who), settle = () => { const x0 = P.x, y0 = P.y, z0 = P.z; P.path = null; P.a = 'sofa'; P.x = s[0]; P.z = s[1]; P.y = 0; P.want = Math.PI / 4; if (quiet) P.r = P.want; else from(P, x0, y0, z0); close(); if (P === me() && !quiet) tellPose(); }; if (quiet) return settle(); const k = Math.SQRT1_2, sx = SEAT[P.who][0]; go(P, 6.35 + (sx + 1.35) * k, 6.35 + (1.35 - sx) * k, settle); }
    function sleep(P, quiet) { const settle = () => { P.path = null; P.a = 'bed'; P.x = 3.5; P.z = BED_Z[P.who]; P.y = 1.04; P.r = P.want = Math.PI / 2; if (P === me() && !quiet) tellPose(); }; if (quiet) return settle(); go(P, 5.35, BED_Z[P.who] - .5, settle); }
    const close = () => { const t = me().a === 'sofa' && them().a === 'sofa'; me().near = them().near = t; };
    function act(P, k, ms) { P.act = { k, t: clock, until: clock + (ms || 2200) / 1000 }; }
    // A hug or a high five: one walks up to the other, they turn to each other, and it happens.
    function together(from, k, done) {
      const A = who[from], B = who[from === 'mo' ? 'semal' : 'mo'], ms = k === 'five' ? 1500 : 4200; A.hold = B.hold = clock + 9; // where they say they are now waits until it is over
      const both = () => { A.hold = B.hold = clock + ms / 1000; act(A, k, ms); act(B, k, ms); soon(k === 'five' ? .5 : .7, () => burst(mid2(A, B), k === 'five' ? 3 : 9)); if (done) done(); };
      if (B.a === 'sofa') { if (A.a === 'sofa') return both(); return sit2(A, both); }
      if (B.a === 'bed') { if (A.a === 'bed') return both(); return go(A, 5.35, B.z, () => { A.want = -Math.PI / 2; A.hold = B.hold = clock + ms / 1000; act(A, k === 'five' ? 'wave' : 'hug', ms); burst([B.x - 2, 2.2, B.z], 7); if (done) done(); }); }
      if (B.path) { const q = B.path[B.path.length - 1]; B.x = q[0]; B.z = q[1]; B.path = null; }
      const gap = k === 'five' ? 1.3 : .92; let dx = A.x - B.x, dz = A.z - B.z, d = Math.hypot(dx, dz); up(A); if (d < .2) { dx = 1; dz = 0; d = 1; }
      let x = B.x + dx / d * gap, z = B.z + dz / d * gap; map(); if (solid[cellOf(x, z)]) for (let i = 0; i < 12; i++) { const a = i * .5236; if (!solid[cellOf(B.x + Math.cos(a) * gap, B.z + Math.sin(a) * gap)]) { x = B.x + Math.cos(a) * gap; z = B.z + Math.sin(a) * gap; break; } }
      go(A, x, z, () => { A.x = x; A.z = z; A.want = Math.atan2(B.x - A.x, B.z - A.z); B.want = Math.atan2(A.x - B.x, A.z - B.z); B.a = 'stand'; soon(.26, both); });
    }
    const sit2 = (P, then) => { sit(P); const t = P.then; P.then = () => { if (t) t(); soon(.35, then); }; if (!P.path) { P.then = null; then(); } };
    const mid2 = (A, B) => [(A.x + B.x) / 2, (A.a === 'sofa' ? 2.9 : 2.75), (A.z + B.z) / 2];

    // hearts in the air
    const flyM = new T.MeshStandardMaterial({ color: col('#F0564A'), emissive: col('#E5483C'), emissiveIntensity: .45, roughness: .5 }), air = [];
    for (let i = 0; i < 26; i++) { const m = live(add(heartG, flyM, 0, -9, 0)); m.castShadow = false; m.visible = false; air.push({ m, t: 9 }); }
    function burst([x, y, z], n) { for (let i = 0; i < (calm ? 1 : n); i++) { const h = air.find((q) => q.t >= q.life || q.t === 9); if (!h) return; Object.assign(h, { t: -i * .13, life: 2.1, a: [x + (Math.random() - .5) * .8, y, z + (Math.random() - .5) * .8], b: null, s: .55 + Math.random() * .5, w: Math.random() * 6 }); } }
    function throwHeart(from) { const A = who[from], B = who[from === 'mo' ? 'semal' : 'mo'], h = air.find((q) => q.t >= q.life || q.t === 9), a = headAt(A), b = headAt(B); if (!h) return; Object.assign(h, { t: 0, life: 1.5, a: [a.x, a.y + .3, a.z], b: [b.x, b.y + .1, b.z], s: 1.7, w: 0 }); soon(1.45, () => burst([b.x, b.y + .4, b.z], 7)); }
    const V = new T.Vector3(), headAt = (P) => { const v = new T.Vector3(); P.headAt.getWorldPosition(v); return v; };

    // ---------- light ----------
    const hemi = new T.HemisphereLight(0xffffff, 0xffffff, .5), fill = new T.DirectionalLight(0xffffff, .25); fill.position.set(26, 20, 26); S.add(hemi, fill);
    const sun = new T.DirectionalLight(0xffffff, 0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); { const c = sun.shadow.camera; c.left = c.bottom = -15; c.right = c.top = 15; c.near = 1; c.far = 70; } sun.shadow.bias = -.0007; sun.shadow.normalBias = .035; sun.shadow.radius = 3; sun.target.position.set(6.5, 1, 6.5); S.add(sun, sun.target);
    const lamp = new T.SpotLight(0xffc27a, 1, 30, 1.32, .9, 1.35); lamp.position.set(2.2, 5.0, 9.0); lamp.target.position.set(6.6, 0, 7.2); lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.bias = -.002; lamp.shadow.normalBias = .04; lamp.shadow.radius = 5; S.add(lamp, lamp.target);
    const glow = new T.PointLight(0xffb566, .6, 10, 1.7); glow.position.set(1.3, 3.4, 9.4); const twinkle = new T.PointLight(0xffc98c, 0, 22, 1.5); twinkle.position.set(8.6, 6, 2.6); S.add(glow, twinkle);
    // a soft shadow under the whole house, which floats in the sky
    const shT = paint(256, 256, (g, w, h, tone) => { const G = g.createRadialGradient(128, 128, 0, 128, 128, 127), c = tone === 'light' ? 'rgba(46,66,112,' : 'rgba(2,3,16,', k = tone === 'light' ? .4 : .62; for (let i = 0; i <= 8; i++) { const t = i / 8; G.addColorStop(t, c + (k * Math.pow(Math.cos(t * Math.PI / 2), 2.2)).toFixed(3) + ')'); } g.clearRect(0, 0, 256, 256); g.fillStyle = G; g.fillRect(0, 0, 256, 256); }); shT.redo();
    const under = live(add(new T.PlaneGeometry(23.5, 23.5), new T.MeshBasicMaterial({ map: shT, transparent: true, depthWrite: false, toneMapped: false }), 7.6, -2.2, 7.6)); under.rotation.x = -Math.PI / 2; under.castShadow = under.receiveShadow = false; under.renderOrder = -1;
    const lit = { lamp: null, fairy: true, t: Date.now(), wx: {} };
    function shadows() { R.shadowMap.needsUpdate = true; dirty = 2; }
    function light(n) {
      Object.assign(lit, n || {}); const L = sky('ldn', lit.t, lit.wx.ldn), A = sky('la', lit.t, lit.wx.la), side = A.day >= L.day ? 1 : -1, s = side > 0 ? A : L, dim = 1 - (GREY[side > 0 ? lit.wx.la : lit.wx.ldn] || 0) * .55, day = Math.max(L.day * .9, A.day);
      const el = clamp(s.alt * RAD, .2, .95), q = clamp(s.ha / 1.6, -1, 1) * .45, d = side > 0 ? new T.Vector3(-.1 - q, -Math.tan(clamp(el, .3, .72)), 1) : new T.Vector3(1, -Math.tan(clamp(el, .3, .72)), -.1 - q);
      sun.position.copy(sun.target.position).addScaledVector(d.normalize(), -34); sun.color.copy(col(mixHex('#FF9550', '#FFF3DD', clamp(s.alt / 22, 0, 1)))); sun.intensity = s.alt > -2 ? (1.0 + 2.5 * s.day) * dim : 0;
      hemi.color.copy(col(mixHex('#7585D6', '#EDF4FF', day))); hemi.groundColor.copy(col(mixHex('#43324A', '#EBCBA9', day))); hemi.intensity = mix(.46, .86, day * dim); fill.intensity = mix(.2, .7, day); R.toneMappingExposure = mix(1.1, 1.2, day); fill.color.copy(col(mixHex('#A9B8FF', '#FFFFFF', day)));
      const want = lit.lamp == null ? L.day < .45 : lit.lamp, on = want ? 1 : 0, k = mix(1, .35, day); lamp.intensity = 2.5 * on * k; glow.intensity = 1.2 * on * mix(1, .5, day); shadeM.emissiveIntensity = .1 + 1.2 * on; const f = lit.fairy ? 1 : 0; fairyM.emissiveIntensity = .15 + 2.3 * f; twinkle.intensity = (1.15 * mix(1, .3, day)) * f;
      for (const id of ['ldn', 'la']) { seen[id].redo(lit.t, lit.wx[id]); const w = lit.wx[id], fall = /^(rain|drizzle|thunder|snow)$/.test(w || ''); falls[id].visible = fall; falls[id].userData.snow = w === 'snow'; }
      api.sky = { ldn: L, la: A, lamp: !!want }; shadows();
    }
    function setClocks(ldn, la) { for (const [k, h] of [['ldn', ldn], ['la', la]]) { clocks[k][0].rotation.z = -h / 12 * Math.PI * 2; clocks[k][1].rotation.z = -(h % 1) * Math.PI * 2; } dirty = 2; }

    // ---------- the camera ----------
    let W0 = 0, H0 = 0, px = 0, py = 0, zoom = 1, first = true, fly = null /* on its way somewhere in a set time */, held = false /* to stay just where it is until it is sent on */; const TAN = Math.tan(12 * RAD), eye = { az: Math.PI / 4, el: .5, x: 6.4, y: 1.5, z: 6.4, d: 60, ox: 0, oy: 0 }, want = { az: Math.PI / 4, el: .5 }; let look = null, front = false, inset = { t: 0, r: 0, b: 0, l: 0 }, fit = null;
    // The whole house, as large as the free part of the page allows, in the middle of it.
    const EDGE = [[-.53, -.5, -.53], [14.23, -.5, -.53], [-.53, -.5, 14.23], [14.23, -.5, 14.23], [-.35, HT + .05, -.35], [14, HT + .05, -.35], [-.35, HT + .05, 14]];
    function fitAll() {
      const w = Math.max(80, W0 - inset.l - inset.r), h = Math.max(80, H0 - inset.t - inset.b), el = clamp(mix(.34, .56, clamp((1.5 - w / h) / .8, 0, 1)), .34, .56), f = { x: 6.85, y: 2.9, z: 6.85, d: 60, az: Math.PI / 4, el, ox: 0, oy: 0 }, c2 = cam.clone(); c2.clearViewOffset(); c2.aspect = W0 / H0; let b;
      for (let i = 0; i < 6; i++) { const c = Math.cos(el); c2.position.set(f.x + f.d * c * Math.sin(f.az), f.y + f.d * Math.sin(el), f.z + f.d * c * Math.cos(f.az)); c2.lookAt(f.x, f.y, f.z); c2.near = 1; c2.far = 400; c2.updateProjectionMatrix(); c2.updateMatrixWorld(); b = [1e9, -1e9, 1e9, -1e9]; for (const e of EDGE) { const v = new T.Vector3(...e).project(c2), x = (v.x + 1) / 2 * W0, y = (1 - v.y) / 2 * H0; b = [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], y), Math.max(b[3], y)]; } if (i < 5) f.d /= Math.min(w * .965 / (b[1] - b[0]), h * .97 / (b[3] - b[2])); }
      f.ox = (b[0] + b[1]) / 2 - (inset.l + w / 2); f.oy = (b[2] + b[3]) / 2 - (inset.t + h / 2); return f;
    }
    function aim() {
      if (front) { fit = fit || fitAll(); return { x: fit.x, y: fit.y, z: fit.z, d: fit.d, ox: fit.ox, oy: fit.oy, az: fit.az + px * .07 + (want.az - Math.PI / 4) * .6, el: fit.el + py * .03 }; }
      const a = W0 / Math.max(1, H0), whole = Math.max(6.9 / TAN, 10.6 / (TAN * a)); // far enough to see the whole room
      // A narrow screen comes closer and follows you; a wide one shows it all and leans your way.
      const near = clamp((1 - a) / .45, 0, 1), P = me(), d0 = mix(whole, Math.max(5.4 / TAN, 4.9 / (TAN * a)), near), z = clamp(zoom, .8, 3), f = clamp(near * .8 + (z - 1) * .7, .06, 1);
      if (look && look.me) return { x: P.x, y: look.y, z: P.z, d: look.d, ox: 0, oy: 0, az: Math.PI / 4, el: look.el };
      const g = look || { x: mix(6.6, P.x, f), y: mix(1.55, 1.75, f), z: mix(6.6, P.z, f), d: d0 / z }; if (!look) { g.x = clamp(g.x, 3.2, 10.8); g.z = clamp(g.z, 3.2, 10.8); }
      return { ...g, ox: 0, oy: 0, az: want.az + px * .09, el: want.el + py * .05 };
    }
    // How a flight goes: off slowly and arriving at full speed, away at full speed and coming to rest, or gently at both ends.
    const EASE = { in: (k) => k * k * (1.6 - .6 * k), out: (k) => 1 - (1 - k) ** 3, both: (k) => k * k * (3 - 2 * k) };
    function flyTo(ms, ease) { held = false; fly = calm ? null : { t: 0, d: ms / 1000, s: 0, from: { ...eye }, ease }; dirty = 2; }
    // Where a flight is, s of the way from a to g. What is near the camera at one end keeps going straight across the
    // screen as it grows or shrinks, instead of swinging out to the side: the place looked at moves with the distance.
    function fare(a, g, s) {
      for (const q of ['az', 'el', 'ox', 'oy']) eye[q] = mix(a[q], g[q], s); const d = eye.d = Math.exp(mix(Math.log(a.d), Math.log(g.d), s));
      const [n, f, k] = g.d < a.d ? [g, a, d / a.d * (1 - s)] : [a, g, d / g.d * s]; for (const q of ['x', 'y', 'z']) eye[q] = n[q] + (f[q] - n[q]) * k;
    }
    // Just behind me, as large on the screen as the flat shows me from 3 metres (k 1), nearer or further. home.js cuts from one to the other there.
    const behind = (k) => ({ me: true, y: 2.33, d: 17.4 * k, el: .33 }), DOOR = { mo: [4.37, 9.18], semal: [9.18, 4.37] };
    function place() { const c = Math.cos(eye.el); cam.position.set(eye.x + eye.d * c * Math.sin(eye.az), eye.y + eye.d * Math.sin(eye.el), eye.z + eye.d * c * Math.cos(eye.az)); cam.lookAt(eye.x, eye.y, eye.z); cam.near = Math.max(1, eye.d - 26); cam.far = eye.d + 60; if (Math.abs(eye.ox) + Math.abs(eye.oy) > .5) cam.setViewOffset(W0, H0, eye.ox, eye.oy, W0, H0); else cam.clearViewOffset(); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); }
    function size(w, h) { if (!w || !h) return; W0 = w; H0 = h; R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); R.setSize(w, h, false); cam.aspect = w / h; fit = null; if (front && !fly && !held) Object.assign(eye, aim()); if (first) { Object.assign(eye, aim()); first = false; } dirty = 2; }

    // ---------- time passes ----------
    let clock = 0, last = 0, drawn = 0, on = true, raf = 0, spin = 0, due = []; const soon = (s, f) => due.push([clock + s, f]);
    function tick(ms) {
      raf = requestAnimationFrame(tick); if (!on || !W0) return;
      // A frame can carry a time from before the last look at the clock, and time must never go backwards.
      let left = clamp((ms - last) / 1000 || 0, 0, .3), moving = false; last = ms; do { moving = move(Math.min(.1, left)) || moving; left -= .1; } while (left > .001); // a slow device shows fewer pictures of it, not a slower house
      if (o.onFrame) o.onFrame(clock);
      // Breathing alone is drawn at half the pace, and shadows only when somebody moved: kinder to a phone.
      if (!moving && dirty <= 0 && ms - drawn < 30) return; if (moving === 2) R.shadowMap.needsUpdate = true;
      drawn = ms; dirty--; place(); R.render(S, cam); if (o.onDraw) o.onDraw();
    }
    function move(dt) {
      clock += dt; let moving = false; if (due.length) { const now = due.filter((q) => q[0] <= clock); if (now.length) { due = due.filter((q) => q[0] > clock); now.forEach((q) => q[1]()); } }
      for (const P of [who.mo, who.semal]) {
        if (P.act && clock > P.act.until) P.act = null;
        if (P.path) {
          moving = true; let step = 4.3 * P.pace * dt; while (P.path && step > 0) { const [x, z] = P.path[0], dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz); if (d > .02) P.want = Math.atan2(dx, dz); if (d <= step) { P.x = x; P.z = z; step -= d; P.path.shift(); if (!P.path.length) { P.path = null; arrive(P); } } else { P.x += dx / d * step; P.z += dz / d * step; step = 0; } }
        } else if (P.key) { const [kx, kz] = P.key, x = P.x + kx * 4.4 * dt, z = P.z + kz * 4.4 * dt; moving = true; if (!hitR(x, z)) { P.x = x; P.z = z; } else if (!hitR(x, P.z)) P.x = x; else if (!hitR(P.x, z)) P.z = z; P.want = Math.atan2(kx, kz); }
        if (P.want != null) { let d = P.want - P.r; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) > .005) { P.r += d * (1 - Math.exp(-dt * 13)); moving = true; } }
        const had = P.path; if (P.key && !P.path) P.path = [[P.x, P.z]], P.pace = 1; rig(P, clock, calm ? 1 : 1 - Math.exp(-dt * 11)); P.path = had; if (P.act) moving = true;
      }
      const lay = Math.max(who.mo.cur.lie, who.semal.cur.lie); duvet.scale.y = 1 + lay * 1.05; /* as high as the sleeper under it, in the same frame */
      for (const h of air) { if (h.t === 9 || h.t >= h.life) { if (h.m.visible) h.m.visible = false; continue; } h.t += dt; if (h.t < 0) continue; moving = true; const k = clamp(h.t / h.life, 0, 1), s = h.s * Math.min(1, h.t * 5) * (h.b ? 1 : Math.min(1, (1 - k) * 2.5)); h.m.visible = true; if (h.b) h.m.position.set(mix(h.a[0], h.b[0], k), mix(h.a[1], h.b[1], k) + Math.sin(k * Math.PI) * 1.5, mix(h.a[2], h.b[2], k)); else h.m.position.set(h.a[0] + Math.sin(h.w + h.t * 2) * .18, h.a[1] + h.t * .95, h.a[2] + Math.cos(h.w + h.t * 2) * .18); h.m.rotation.y = eye.az + Math.sin(h.t * 3 + h.w) * .35; h.m.scale.setScalar(Math.max(.001, s)); }
      if (moving) moving = 2; if (heartsMove(dt)) moving = moving || true; if (api.playing) { spin += dt; deck.rotation.y = -spin * 3.5; moving = moving || true; } arm.rotation.y = mix(arm.rotation.y, api.playing ? -.62 : .1, .08);
      askLid.rotation.x = mix(askLid.rotation.x, api.asking ? -.75 : 0, .1);
      for (const id of ['ldn', 'la']) if (falls[id].visible) { const f = falls[id]; f.material.map.offset.y += dt * (f.userData.snow ? .16 : 1.5); if (f.userData.snow) f.material.map.offset.x = Math.sin(clock * .5) * .05; }
      gifts.forEach((g, i) => { if (!g.userData.mine) { const q = (clock + i * .7) % 4; g.rotation.z = q < .7 ? Math.sin(q * 26) * .05 * (1 - q / .7) : 0; } });
      const g = aim(), e = calm ? 1 : 1 - Math.exp(-dt * 4.4); if (fly) { fly.t += dt; const k = clamp(fly.t / fly.d, 0, 1); fly.s = EASE[fly.ease](k); fare(fly.from, g, fly.s); moving = moving || true; if (k >= 1) fly = null; } else for (const k in g) { const d = g[k] - eye[k]; if (Math.abs(d) > (k === 'ox' || k === 'oy' ? .05 : .0015)) { eye[k] += d * e; moving = moving || true; } }
      return moving;
    }

    // ---------- taps ----------
    const ray = new T.Raycaster(), ground = new T.Plane(new T.Vector3(0, 1, 0), 0);
    const HIT = { cal: [[.2, 3, 1.75], [.5, 2.1, 1.9]], todo: [[1.75, 1.75, .8], [1.8, 3.5, 1.5]], ldn: [[.0, 3.1, 5.2], [.6, 2.8, 3.8]], la: [[7.4, 3.1, 0], [3.8, 2.8, .6]], notes: [[.1, 3, 8.75], [.5, 2.2, 3.1]], bed: [[2.45, .9, 11.68], [4.6, 1.8, 3.5]], sofa: [[6.35, 1, 6.35], [4.9, 2, 2], Math.PI / 4], plant: [[10.1, 1.2, .95], [1.1, 2.4, 1.1]], music: [[11.6, 1.1, .62], [2.8, 1.6, 1.2]], frames: [[11.6, 3.25, .1], [2.8, 2.3, .5]], draw: [[12.5, 2, 6.6], [2.2, 3.4, 1], .12], ask: [[8.3, 1.05, 9.6], [.9, .9, .9], Math.PI / 4], four: [[9.7, 1.2, 8.35], [1.3, 1.1, .8], Math.PI / 4], lamp: [[.95, 2.3, 9.72], [1.1, 4, .9]], chain: [[.6, 5.7, .6], [.7, 2.6, .7]] };
    const hits = Object.entries(HIT).map(([id, [p, s, r]]) => { const m = new T.Mesh(new T.BoxGeometry(...s), new T.MeshBasicMaterial()); m.position.set(...p); if (r) m.rotation.y = r; m.updateMatrixWorld(); m.userData.id = id; return m; });
    const bodies = ['mo', 'semal'].map((w) => { const m = new T.Mesh(new T.CylinderGeometry(.62, .62, 3, 10), new T.MeshBasicMaterial()); m.userData.id = w; return m; });
    const giftHit = () => gifts.map((g) => { const m = new T.Mesh(new T.BoxGeometry(.95, 1.1, .95), new T.MeshBasicMaterial()); m.position.set(g.position.x, .5, g.position.z); m.updateMatrixWorld(); m.userData.id = 'gift'; return m; });
    function pick(x, y) {
      ray.setFromCamera({ x: x / W0 * 2 - 1, y: -(y / H0) * 2 + 1 }, cam); bodies.forEach((m) => { const P = who[m.userData.id]; m.position.set(P.x - (P.a === 'bed' ? 1.6 : 0), P.a === 'bed' ? 1.6 : 1.6, P.z); m.rotation.z = P.a === 'bed' ? Math.PI / 2 : 0; m.updateMatrixWorld(); });
      const f = ray.intersectObjects(hits.concat(bodies, giftHit()))[0], p = ray.ray.intersectPlane(ground, V), onFloor = p && p.x > 0 && p.z > 0 && p.x < SIZE && p.z < SIZE;
      if (f && f.object.userData.id !== o.me) return { id: f.object.userData.id }; if (f) return { id: o.me }; if (onFloor) return { floor: [p.x, p.z] }; if (!front) return null; const O = ray.ray.origin, D = ray.ray.direction; for (const [a, b] of [['x', 'z'], ['z', 'x']]) { const t = -O[a] / D[a], y = O.y + D.y * t, u = O[b] + D[b] * t; if (t > 0 && y > 0 && y < HT && u > 0 && u < SIZE) return { wall: a === 'x' ? 'mo' : 'semal' }; } return null;
    }
    const spot = (x, y, z) => { V.set(x, y, z).project(cam); return [(V.x + 1) / 2 * W0, (1 - V.y) / 2 * H0]; };

    // ---------- what the page uses ----------
    const round = (v) => Math.round(v * 100) / 100;
    function poseNow(P) { P = P || me(); const e = P.path ? P.path[P.path.length - 1] : [P.x, P.z]; return { x: round(e[0]), z: round(e[1]), r: round(P.want != null ? P.want : P.r), a: P.a }; }
    let poseT = 0; function tellPose() { clearTimeout(poseT); poseT = setTimeout(() => { if (o.onPose) o.onPose(poseNow()); }, 30); }
    const api = {
      SPOTS, sky: null, playing: false, asking: false, who, route, solidAt: (x, z) => { map(); return !!solid[cellOf(x, z)]; },
      size, light, clocks: setClocks, wave() {}, pick, burst, throwHeart: (from) => soon(.7, () => { if (clock - landing > 1.6) throwHeart(from); }), // it lands on the wall as soon as the board has it
      redo() { [askT, calT, todoT, drawT].forEach((t) => t.args && t.redo(...t.args)); },
      calendar(m) { calT.args = [m]; calT.redo(m); }, todos(list, more) { todoT.args = [list, more]; todoT.redo(list, more); }, chain: setChain, plant: setPlant, gifts: setGifts, notes: setNotes, frame: setFrame, hearts: setHearts,
      drawing(s) { drawT.args = [s]; drawT.redo(s); }, strokes: line,
      four(cells) { for (let i = 0; i < 42; i++) { const c = cells ? cells[i] : 0; discs[i].visible = !!c && c !== '.'; if (discs[i].visible) discs[i].material = c === 'h' ? gold : red; } dirty = 2; },
      // I walk: to a point, or to a thing (then onArrive says which)
      walk(x, z) { go(me(), x, z); if (o.onPose) o.onPose(poseNow()); },
      visit(id, then) { const s = SPOTS[id]; if (id === 'sofa' || id === 'bed') { (id === 'bed' ? sleep : sit)(me()); if (o.onPose) o.onPose({ ...poseNow(), a: id }); /* told on setting off, so both screens show the walk at once */ return; } go(me(), s.at[0], s.at[1], then, s.at[2]); if (o.onPose) o.onPose(poseNow()); },
      stand() { up(me()); close(); tellPose(); },
      keys(k) { const P = me(); if (k && !P.key) { up(P); P.path = null; close(); } const had = !!P.key; P.key = k ? turn(k) : null; if (had !== !!k || k) tellPose(); },
      // the other one moved: on their own screen, or before this page opened (now)
      put(w, p, now) { const P = who[w]; if (!p) return; if (now) { P.hold = 0; P.late = null; P.hush = false; if (P.a !== p.a) P.cur = null; /* there already: no lying down first */ } else if (P.hold > clock) { if (!P.late) soon(P.hold - clock + .05, () => { const q = P.late; P.late = null; if (q) api.put(w, q); }); P.late = p; return; } const x = clamp(+p.x || 7, .8, 13.4), z = clamp(+p.z || 10, .8, 13.4); if (p.a === 'sofa') { if (P.a !== 'sofa') now ? sit(P, true) : sit(P); } else if (p.a === 'bed') { if (P.a !== 'bed') now ? sleep(P, true) : sleep(P); } else if (now) { P.path = null; P.a = 'stand'; P.y = 0; P.x = x; P.z = z; P.r = P.want = +p.r || 0; } else if (P.a !== 'stand' || Math.hypot(P.x - x, P.z - z) > .15) go(P, x, z, null, +p.r || 0); else P.want = +p.r || 0; if (p.a === 'dance' || p.a === 'phone') P.then = P.path ? () => { P.a = p.a; } : (P.a = p.a, null); close(); dirty = 2; },
      act(w, k, ms) { act(who[w], k, ms); }, state(w, a) { const P = who[w]; if (P.a === 'stand' || P.a === 'dance' || P.a === 'phone') P.a = a; if (w === o.me) tellPose(); }, together, pose: () => poseNow(),
      at: (w) => { const v = headAt(who[w]); return spot(v.x, v.y + .75, v.z); }, spot: (id) => spot(...SPOTS[id].tag), near: (id) => { const P = me(), s = SPOTS[id].at; return Math.hypot(P.x - s[0], P.z - s[1]); },
      apart: () => Math.hypot(who.mo.x - who.semal.x, who.mo.z - who.semal.z),
      nudgeView(dx, dy) { want.az = clamp(want.az - dx * .005, Math.PI / 4 - .62, Math.PI / 4 + .62); want.el = clamp(want.el + dy * .004, .24, .95); }, lean(x, y) { px = x; py = y; }, zoom(k, set) { zoom = clamp(set ? k : zoom * k, .8, 3); return zoom; }, lookAt(l) { look = l; held = false; },
      run(v) { on = v; if (v) { last = performance.now(); dirty = 2; } },
      // front(true, { t, r, b, l }): the front page, the house whole in what is left free; front(false): follow me about in it.
      front(v, i, glide) { front = !!v; if (i) inset = i; fit = null; zoom = 1; want.az = Math.PI / 4; if (!front) held = false; if (W0 && front && !glide) { fly = null; held = false; Object.assign(eye, aim()); } dirty = 2; },
      // The way in and out. door(): I go to my end of the sofa and stand with my back to you (now: I am there). close(k, ms):
      // the camera flies to just behind me; with no time given it is there. away(ms): from wherever it is to the whole house.
      door(now) { const P = me(), [x, z] = DOOR[o.me], r = -Math.PI * .75; if (now) { P.path = P.act = P.off = P.cur = null; P.a = 'stand'; P.y = 0; P.x = x; P.z = z; P.r = P.want = r; close(); dirty = 2; } else { P.hush = true; go(P, x, z, null, r); P.pace = 1.75; } },
      close(k, ms, ease) { front = false; look = behind(k); if (ms) flyTo(ms, ease || 'in'); else { fly = null; Object.assign(eye, aim()); held = true; dirty = 2; } },
      away(ms) { look = null; flyTo(ms, 'out'); },
      ground(tone) { if (tone !== shT.tone) { shT.tone = tone; shT.redo(tone); } }, // the shadow under it, on a light sky or a dark one
      settle() { want.az = Math.PI / 4; }, // turned by a finger, it swings back
      shift(x, y) { eye.ox += x; eye.oy += y; if (fly) { const q = 1 / Math.max(.05, 1 - fly.s); fly.from.ox += x * q; fly.from.oy += y * q; } dirty = 2; }, // the page moved under it: it stays where it was, and glides on from there
      point: (x, y, z) => spot(x, y, z), top: HT,
      // A picture of the house alone, cut to its edges, for the moment before the next time it opens.
      still() { place(); let b = [1e9, -1e9, 1e9, -1e9]; for (const e of EDGE) { const [x, y] = spot(...e); b = [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], y), Math.max(b[3], y)]; } const w = b[1] - b[0], h = b[3] - b[2], c = document.createElement('canvas'), q = canvas.width / W0, shot = (type, most) => { const k = Math.min(q, most / w); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(canvas, b[0] * q, b[2] * q, w * q, h * q, 0, 0, c.width, c.height); const u = c.toDataURL(type, .82); return u.startsWith('data:' + type) && u.length < 1.1e6 ? u : ''; }; under.visible = false; R.render(S, cam); under.visible = true; dirty = 2; return { u: shot('image/webp', 900) || shot('image/png', 640) /* an iPhone can't write the first kind */, at: [b[0], b[2], w, h].map(Math.round) }; },
      setMe(w) { o.me = w; },
    };
    const turn = ([x, y]) => { const a = eye.az, n = Math.hypot(x, y) || 1; const fx = -Math.sin(a), fz = -Math.cos(a), rx = Math.cos(a), rz = -Math.sin(a); return [(fx * y + rx * x) / n, (fz * y + rz * x) / n]; };
    calT.redo(null); todoT.redo([], 0); drawT.redo(null); askT.args = []; askT.redo(); setPlant(0); setChain(null);
    sit(who.mo, true); sit(who.semal, true); light({ t: Date.now(), wx: {} }); raf = requestAnimationFrame(tick);
    return api;
  }

  window.BesideHouse = { make, sky, sunAt, mixHex };
})();
