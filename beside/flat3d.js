/* The flat, in 3D, seen through your own eyes: one home with London outside one wall and Los Angeles outside the other.
   Mo, 21 Dec 2026: "make it wayyy better graphics, and the 3d house needs to be like a first person game".
   The room was built and lit once, away from here (beside/flat/ holds what came out): for every lamp, window, fire and
   string of lights there is a picture of what it alone does to the room. This file adds those pictures up with each
   light's strength right now, so the sun over each city, a lamp and the fire are all live and still quick on a phone.
   flat-folk.js draws the two figures, flat-life.js the things in the room and what moves; this file loads and draws. */
(() => {
  'use strict';
  if (window.BesideFlat) return;
  const T = window.THREE3, F = window.BesideFlat = {}, mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  Object.assign(F, { mix, clamp, step });
  const V = '1', NEWER = { 'flat.bin': '2', 'flat.json': '2' }, HERE = 'flat/';
  // London is behind the west wall (x 0), Los Angeles behind the east one (x 9); the fire is on the north wall (z 0).
  const ROOM = F.ROOM = { x: 9, y: 3.1, z: 7.5 };
  const GROUPS = ['laSky', 'laSun', 'ldnSky', 'ldnSun', 'lamps', 'fairy', 'fire', 'night'];
  const FROM = [[10.2, 1.7, 3.0], [60, 26, -14], [-1.2, 1.7, 3.7], [-60, 18, -10], [6.62, 1.5, 3.35], [5.2, 2.6, 3.2], [4.5, .4, .5], [4.5, 2.5, 3.5]]; // where each group's light comes from, near enough

  // ---------- what every surface has in common ----------
  const LIGHT = `
precision highp float; precision highp sampler2D;
uniform vec3 gc[8]; uniform vec3 gp[8]; uniform samplerCube uEnv; uniform float uMips, uSee; uniform vec3 uEnvAt; uniform vec2 uWet; uniform float uTime;
const vec3 L = vec3(.2126, .7152, .0722);
float sq(float x){ return x * x; }
void gather(vec4 a, vec4 b, vec3 P, out vec3 E, out vec4 D){
  a *= a; b *= b; vec3 c[8]; c[0] = gc[0] * a.x; c[1] = gc[1] * a.y; c[2] = gc[2] * a.z; c[3] = gc[3] * a.w; c[4] = gc[4] * b.x; c[5] = gc[5] * b.y; c[6] = gc[6] * b.z; c[7] = gc[7] * b.w;
  E = vec3(0.); vec3 d = vec3(0.); float w = 1e-6; for (int i = 0; i < 8; i++) { E += c[i]; float l = dot(c[i], L); w += l; d += normalize(gp[i] - P) * l; }
  D = vec4(d / w, w);
}`;
  const SHADE = `
uniform sampler2D uSh; uniform mat4 uShM; uniform vec4 uBall[6]; uniform float uFigures;
vec3 boxed(vec3 P, vec3 r){ // the room's own reflection, as seen from here and not from its middle
  if (P.x < -.02 || P.x > 9.02 || P.z < -.02 || P.z > 7.52 || P.y < -.05) return r;
  vec3 a = (vec3(9., 3.1, 7.5) - P) / r, b = -P / r, m = max(a, b); return P + r * min(min(m.x, m.y), m.z) - uEnvAt; }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float figures(vec3 P, vec3 n, vec4 D){ // the two of them block a little light, and cast a soft shadow
  if (uFigures < .5) return 1.;
  float o = 1.; for (int i = 0; i < 6; i++) { vec3 d = uBall[i].xyz - P; float r = uBall[i].w, q = dot(d, d); o *= 1. - .85 * clamp(max(dot(n, d) / sqrt(q), 0.) * r * r / max(q, r * r), 0., 1.); }
  vec4 q = uShM * vec4(P + n * .03, 1.); vec3 c = q.xyz * .5 + .5; if (c.x < .01 || c.y < .01 || c.x > .99 || c.y > .99 || c.z > 1.) return o;
  float s = 0., a0 = hash(gl_FragCoord.xy + fract(uTime)) * 6.283, t = 1. / 1024., near = 0., nb = 0.;
  for (int i = 0; i < 5; i++) { float a = a0 + float(i) * 2.4, r = (float(i) + .5) * 2.6; float z = texture(uSh, c.xy + vec2(cos(a), sin(a)) * r * t).r; if (z < c.z - .002) { near += c.z - z; nb += 1.; } }
  if (nb < .5) return o; float rad = clamp(near / nb * 90., 1.5, 13.);
  for (int i = 0; i < TAPS; i++) { float a = a0 + float(i) * 2.4, r = sqrt((float(i) + .5) / float(TAPS)) * rad; s += step(c.z - .002, texture(uSh, c.xy + vec2(cos(a), sin(a)) * r * t).r); }
  float edge = min(min(c.x, 1. - c.x), min(c.y, 1. - c.y)); return o * mix(1., mix(1., s / float(TAPS), .72 * clamp(length(D.xyz) * 1.3, 0., 1.)), smoothstep(.01, .08, edge));
}
vec3 bump(vec3 n, vec3 P, vec2 uv, vec2 b){ // the small shape of a surface, from its picture
  vec3 q0 = dFdx(P), q1 = dFdy(P); vec2 s0 = dFdx(uv), s1 = dFdy(uv); vec3 q1p = cross(q1, n), q0p = cross(n, q0); vec3 t = q1p * s0.x + q0p * s1.x, bt = q1p * s0.y + q0p * s1.y; float m = max(dot(t, t), dot(bt, bt)); if (m < 1e-14) return n; m = inversesqrt(m);
  return normalize(t * m * b.x - bt * m * b.y + n * sqrt(max(0., 1. - dot(b, b))));
}
vec3 surface(vec3 P, vec3 ng, vec3 n, vec3 alb, float rough, float metal, vec3 E, vec4 D, vec4 mirror){
  vec3 v = normalize(cameraPosition - P); float nv = clamp(abs(dot(n, v)), .02, 1.); vec3 l = D.xyz / max(length(D.xyz), 1e-4); float way = clamp(length(D.xyz), 0., 1.);
  float lift = (max(dot(n, l), 0.) + .45) / (max(dot(ng, l), 0.) + .45); E *= mix(1., clamp(lift, .35, 1.9), way);
  E *= figures(P, ng, D);
  vec3 f0 = mix(vec3(.04), alb, metal), r = reflect(-v, n); if (dot(r, ng) < 0.) r = reflect(r, ng);
  vec4 c0 = vec4(-1., -.0275, -.572, .022), c1 = vec4(1., .0425, 1.04, -.04); vec4 q = rough * c0 + c1; float a4 = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y; vec2 ab = vec2(-1.04, 1.04) * a4 + q.zw;
  vec3 env = textureLod(uEnv, boxed(P, r), sqrt(rough) * uMips * .82).rgb; float dark = clamp(D.w / (uSee * .5), 0.06, 1.); env *= mix(dark, 1., .15); env = mix(env, mirror.rgb, mirror.a);
  vec3 h = normalize(v + l); float a = rough * rough, a2 = a * a + .002, nh = max(dot(n, h), 0.), dd = a2 / (3.1416 * sq(nh * nh * (a2 - 1.) + 1.)); vec3 key = min(dd, 12.) * .22 * E * way * (f0 + (1. - f0) * pow(clamp(1. - dot(h, v), 0., 1.), 5.));
  return max(vec3(0.), min(alb * (1. - metal) * E + env * (f0 * ab.x + ab.y) + key * mix(.6, 1., metal), vec3(500.))); // one broken pixel would whiten the whole picture: it ends here
}`;

  const still = { // the parts of the flat that never move
    v: `
uniform vec3 uLo, uSpan; uniform vec4 uUV; out vec3 vP, vN; out vec4 vC; out vec2 vT;
#ifdef CORNER
in vec4 ga, gb; in vec3 vt; out vec3 vE; out vec4 vD;
#else
in vec2 lm; out vec2 vL;
#endif
in vec4 col;
void main(){ vP = uLo + position * uSpan; vN = normal; vC = col; vT = uUV.xy + uv * uUV.zw;
#ifdef CORNER
  gather(ga, gb, vP, vE, vD); vE *= vt * 2.;
#else
  vL = lm;
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
    f: `
in vec3 vP, vN; in vec4 vC; in vec2 vT; out vec4 o; uniform sampler2D tD, tN; uniform vec3 uK; uniform float uGlow;
#ifdef CORNER
in vec3 vE; in vec4 vD;
#else
in vec2 vL; uniform sampler2D tLA, tLB, tTint;
#endif
#ifdef MIRROR
uniform sampler2D uMir; uniform mat4 uMirM; uniform float uMirOn;
#endif
void main(){
  vec3 ng = normalize(vN);
#ifdef LEAF
  if (!gl_FrontFacing) ng = -ng;
#endif
  vec3 c = vC.rgb * vC.rgb, alb = c; float rough = .55, metal = 0.; vec3 n = ng;
#if defined(PLAIN)
  metal = step(.75, vC.a); float gls = step(.25, vC.a) * (1. - metal); rough = mix(mix(.52, .3, metal), .08, gls);
#else
  vec4 t = texture(tD, vT); vec3 s = texture(tN, vT).rgb; rough = clamp(s.b * uK.z, .06, 1.); n = bump(ng, vP, vT, (s.xy * 2. - 1.) * BUMP);
  #ifdef SHEET
    #ifdef LEAF
      if (t.a < .45) discard;
    #else
      metal = clamp((1. - t.a) * 2. - .02, 0., 1.);
    #endif
    alb = t.rgb;
  #elif defined(GRAIN)
    alb = c * mix(1., dot(t.rgb, L) / uK.x, uK.y);
  #else
    alb = t.rgb * c;
  #endif
#endif
#ifdef DECK
  float w = (vP.x < 4.5 ? uWet.x : uWet.y) * step(vP.y, .1); alb *= mix(1., .5, w); rough = mix(rough, .12, w); n = normalize(mix(n, ng, w * .85));
#endif
  vec3 E; vec4 D;
#ifdef CORNER
  E = vE; D = vD;
#else
  float j = (hash(gl_FragCoord.xy) - .5) / 255.; gather(max(texture(tLA, vL) + j, 0.), max(texture(tLB, vL) + j, 0.), vP, E, D); E *= texture(tTint, vL).rgb * 2.;
#endif
#ifdef LEAF
  E *= 1.12;
#endif
  vec4 m = vec4(0.);
#ifdef MIRROR
  vec4 q = uMirM * vec4(vP, 1.); vec2 u = q.xy / q.w + (n.xz - ng.xz) * .05; float far = length(cameraPosition - vP); float lod = clamp(.7 + rough * 4.2 - .1 * far, 0., 5.);
  vec2 px = exp2(lod) / vec2(textureSize(uMir, 0)); m.rgb = (textureLod(uMir, u + px * vec2(.4, .3), lod).rgb + textureLod(uMir, u + px * vec2(-.3, .4), lod).rgb + textureLod(uMir, u + px * vec2(-.4, -.3), lod).rgb + textureLod(uMir, u + px * vec2(.3, -.4), lod).rgb) * .25; m.a = uMirOn;
#endif
  o = vec4(surface(vP, ng, n, alb, rough, metal, E, D, m), 1.);
#ifdef LEAF
  o.rgb += alb * vec3(.9, 1.1, .5) * E * .12;
#endif
}` };

  // ---------- the two cities ----------
  // Each is a wide picture on a curved wall far outside, in three lights (day, sunset, night) that line up exactly.
  const CITYFN = `
uniform sampler2D vD, vS, vN; uniform vec4 uMix; uniform vec4 uGrey; uniform float uHor;
vec3 pic(sampler2D s, vec2 u, float b){ return textureLod(s, u, b).rgb; }
vec3 city(vec2 u, float b){
  float up = clamp(-u.y * 3., 0., 1.), dn = clamp((u.y - 1.) * 3., 0., 1.); b = max(b, max(up, dn) * 9.); vec2 q = vec2(u.x, clamp(u.y, .004, .996));
  vec3 c = vec3(0.); if (uMix.x > .003) c += pic(vD, q, b) * uMix.x; if (uMix.y > .003) c += pic(vS, q, b) * uMix.y; if (uMix.z > .003) { vec3 n = pic(vN, q, b); c += (n + n * n * 2.2) * uMix.z; }
  float sky = smoothstep(uHor + .02, uHor - .16, u.y), l = dot(c, vec3(.2126, .7152, .0722)); c = mix(c, vec3(l) * uGrey.rgb * mix(1.05, .8, sky), uGrey.a * mix(.45, .92, sky)); float fog = uGrey.a * smoothstep(.28, 0., abs(u.y - uHor)); c = mix(c, uGrey.rgb * (uMix.w * .32), fog * .55);
  return c * mix(1., .82, up); }
vec2 cityUV(vec3 P){ vec3 d = P - vec3(4.5, 1.62, 3.75); float a = atan(d.z, SIDE * d.x); float t = clamp(d.y / max(length(d.xz), .5), -6., 3.), l = -(1. - uHor) * 1.122; if (t < -.45) t = -.45 - .36 * (1. - exp((t + .45) / .36)); if (t < l) t = 2. * l - t; return vec2(.5 + SIDE * a / 2.618, uHor - t / 1.122); }`;
  const cityMat = (side, U) => new T.ShaderMaterial({ glslVersion: T.GLSL3, side: T.DoubleSide, depthWrite: false, defines: { SIDE: side > 0 ? '1.' : '-1.' }, uniforms: U, vertexShader: 'out vec3 vP; void main(){ vP = position; vec4 p = projectionMatrix * viewMatrix * vec4(position, 1.); gl_Position = p; }', fragmentShader: 'precision highp float; in vec3 vP; out vec4 o;' + CITYFN + 'void main(){ vec3 d = vP - vec3(4.5, 1.62, 3.75); float s = smoothstep(.55, 1.7, -d.y / max(length(d.xz), .5)); o = vec4(city(cityUV(vP), s * 5.) * mix(1., .16, s), 1.); }' });
  // A pane of glass: the room reflected in it, stronger after dark, and drops running down it when it rains there.
  const paneMat = (side, U) => new T.ShaderMaterial({ glslVersion: T.GLSL3, side: T.DoubleSide, transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, defines: { SIDE: side > 0 ? '1.' : '-1.', TAPS: 1 }, uniforms: U,
    vertexShader: 'out vec3 vP; void main(){ vP = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }',
    fragmentShader: `precision highp float; in vec3 vP; out vec4 o; uniform samplerCube uEnv; uniform vec3 uEnvAt; uniform float uRain, uTime;` + CITYFN + `
vec3 h3(float p){ vec3 q = fract(vec3(p) * vec3(.1031, .11369, .13787)); q += dot(q, q.yzx + 19.19); return fract(vec3((q.x + q.y) * q.z, (q.x + q.z) * q.y, (q.y + q.z) * q.x)); }
float saw(float b, float t){ return smoothstep(0., b, t) * smoothstep(1., b, t); }
vec2 run(vec2 uv, float t){ vec2 U0 = uv; uv.y += t * .75; vec2 a = vec2(6., 1.), g = a * 2., id = floor(uv * g); uv.y += h3(id.x * 7.3).x; id = floor(uv * g); vec3 n = h3(id.x * 35.2 + id.y * 2376.1); vec2 s = fract(uv * g) - vec2(.5, 0.); float x = n.x - .5, y = U0.y * 20., w = sin(y + sin(y)); x += w * (.5 - abs(x)) * (n.z - .5); x *= .7; float ti = fract(t + n.z); y = (saw(.85, ti) - .5) * .9 + .5; vec2 p = vec2(x, y); float d = length((s - p) * a.yx), m = smoothstep(.4, 0., d), r = sqrt(smoothstep(1., y, s.y)), cd = abs(s.x - x), tr = smoothstep(.23 * r, .15 * r * r, cd) * smoothstep(-.02, .02, s.y - y) * r * r; y = fract(U0.y * 10.) + (s.y - .5); float dd = length(s - vec2(x, y)), dr = max(0., (sin(U0.y * (1. - U0.y) * 120.) - s.y)) * tr; return vec2(m + smoothstep(.3, 0., dd) * dr * n.z, tr); }
float stays(vec2 uv, float t){ uv *= 34.; vec2 id = floor(uv); uv = fract(uv) - .5; vec3 n = h3(id.x * 107.45 + id.y * 3543.654); return smoothstep(.3, 0., length(uv - (n.xy - .5) * .7)) * fract(n.z * 10.) * saw(.025, fract(t + n.z)); }
float drops(vec2 uv, float t){ float r = smoothstep(.25, .9, run(uv, t).x) + smoothstep(.3, .9, run(uv * 1.85, t).x) * .7 + stays(uv, t) * 1.2; return smoothstep(.3, 1., r); }
void main(){ vec3 v = normalize(cameraPosition - vP), n = vec3(sign(v.x), 0., 0.); float c = abs(v.x), f = .045 + .955 * pow(max(1. - c, 0.), 5.); bool inside = SIDE * (cameraPosition.x - vP.x) < 0.; vec3 r = reflect(-v, n), e;
  if (inside) { vec3 a = (vec3(9., 3.1, 7.5) - vP) / r, b = -vP / r, m = max(a, b); e = textureLod(uEnv, vP + r * min(min(m.x, m.y), m.z) - uEnvAt, .6).rgb; } else e = city(cityUV(vP + r * 40.), 3.) * .7;
  o = vec4(e * f, f);
  if (uRain > .01) { vec2 uv = vec2(vP.z, -vP.y) * .62; uv.y = -uv.y; float t = uTime * .16, d = drops(uv, t); if (d > .02) { vec2 q = vec2(.0016, 0.); vec2 g = vec2(drops(uv + q, t) - d, drops(uv + q.yx, t) - d) * 1.; vec3 dir = -v; vec3 P2 = vP + dir * (58. / max(.2, abs(dir.x))); vec3 k = city(cityUV(P2) + g * vec2(.10, .16), 2.5); o = mix(o, vec4(k * 1.05 + e * .03, 1.), d * uRain * .85); } } }` });

  // ---------- loading ----------
  const unzip = async (b) => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  function get(url, tick, size) { // with how far along it is
    return fetch(HERE + url + '?v=' + (NEWER[url] || V)).then(async (r) => { if (!r.ok) throw new Error(url + ' ' + r.status); if (!r.body || !tick) return r.arrayBuffer(); const g = r.body.getReader(), all = []; let n = 0; for (;;) { const { done, value } = await g.read(); if (done) break; all.push(value); n += value.length; tick(Math.min(1, n / size) * size); } tick(size); const o = new Uint8Array(n); let k = 0; for (const c of all) { o.set(c, k); k += c.length; } return o.buffer; });
  }
  async function picture(url, o, tick, size) {
    const b = await get(url, tick, size), type = url.endsWith('webp') ? 'image/webp' : url.endsWith('avif') ? 'image/avif' : 'image/jpeg', blob = new Blob([b], { type }); let im;
    try { im = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } catch (e) { im = new Image(); im.src = URL.createObjectURL(blob); await im.decode(); URL.revokeObjectURL(im.src); }
    const t = new T.Texture(im); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = o.srgb ? T.SRGBColorSpace : T.NoColorSpace; t.wrapS = o.wx || T.RepeatWrapping; t.wrapT = o.wy || T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.anisotropy = o.an || 1; t.needsUpdate = true; t.onUpdate = () => { t.onUpdate = null; if (im.close) im.close(); }; return t;
  }
  F.picture = picture; F.bytes = async (u, zip) => { const b = await get(u); return zip ? unzip(b) : b; };
  function shapes(buf, info) {
    const B = new Uint8Array(buf); let at = 0; const parts = info.draws.map((d) => {
      const g = new T.BufferGeometry(); for (const [name, n, w] of d.at) {
        const m = n === 3 ? 4 : n, N = d.v; let a; if (w === 2) { a = new Uint16Array(N * m); for (let c = 0; c < n; c++) { let p = 0; const lo = at, hi = at + N; for (let i = 0; i < N; i++) { p = (p + (B[lo + i] | (B[hi + i] << 8))) & 65535; a[i * m + c] = p; } at += N * 2; } } else { a = new Uint8Array(N * m); for (let c = 0; c < n; c++) { let p = 0; for (let i = 0; i < N; i++) { p = (p + B[at + i]) & 255; a[i * m + c] = p; } at += N; } }
        g.setAttribute(name, new T.BufferAttribute(name === 'normal' ? new Int8Array(a.buffer) : a, m, true));
      }
      const I = new Uint32Array(d.i); let p = 0; const M = d.i; for (let i = 0; i < M; i++) { const z = B[at + i] | (B[at + M + i] << 8) | (B[at + 2 * M + i] << 16); p += (z >>> 1) ^ -(z & 1); I[i] = p; } at += M * 3; g.setIndex(new T.BufferAttribute(d.v < 65536 ? new Uint16Array(I) : I, 1)); return g;
    });
    return { parts, probe: B.slice(at) };
  }

  F.load = async (tier, tick) => { // everything the room needs before it is shown; the clothes of the surfaces follow
    const d = tier + '/', info = JSON.parse(new TextDecoder().decode(await get('flat.json'))), S = info.size[tier], got = {}, total = Object.values(S).reduce((a, b) => a + b, 0) + info.size.bin, t = (k) => (n) => { got[k] = n; if (tick) tick(Object.values(got).reduce((a, b) => a + b, 0) / total); }, an = tier === 'l' ? 8 : 4;
    const P = (n, o) => picture(d + n, o, t(n), S[n] || 1), wrap = { an }, edge = { wx: T.ClampToEdgeWrapping, wy: T.ClampToEdgeWrapping }, tex = {};
    const names = Object.keys(info.cloth), jobs = [get('flat.bin', t('bin'), info.size.bin).then(unzip).then((b) => shapes(b, info)), Promise.all(GROUPS.map((g, i) => P('light' + i + '.avif', edge))), P('tint.avif', edge), P('things.webp', { srgb: true, an, ...edge }), P('things_n.avif', { an, ...edge })];
    names.forEach((n) => { jobs.push(P(n + '.webp', { ...wrap, srgb: true }).then((x) => { (tex[n] = tex[n] || {}).d = x; }), P(n + '_n.avif', wrap).then((x) => { (tex[n] = tex[n] || {}).n = x; })); });
    const [g, light, tint, sheet, sheetN] = await Promise.all(jobs); tex.things = { d: sheet, n: sheetN }; return { info, ...g, light, tint, tex, tier };
  };
  // The files alone, one after another and at the back of the queue, so that opening it later finds them on the device.
  F.tierFor = () => (Math.min(screen.width, screen.height) < 600 || /iPhone|iPad|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || navigator.deviceMemory < 8 ? 's' : 'l');
  F.ahead = async (wait) => {
    const d = F.tierFor() + '/', take = async (u) => { if (wait) await wait(); const r = await fetch(HERE + u + '?v=' + (NEWER[u] || V), { priority: 'low' }); if (!r.ok) throw new Error(u + ' ' + r.status); return r.arrayBuffer(); }, info = JSON.parse(new TextDecoder().decode(await take('flat.json')));
    const L = ['flat.bin', 'folk.json', 'folk.bin', 'way.bin', ...GROUPS.map((g, i) => d + 'light' + i + '.avif'), d + 'tint.avif', d + 'things.webp', d + 'things_n.avif', ...Object.keys(info.cloth).flatMap((n) => [d + n + '.webp', d + n + '_n.avif']), ...['ldn', 'la'].flatMap((c) => ['d', 's', 'n'].map((k) => d + c + '_' + k + '.avif'))];
    await Promise.all([0, 1, 2].map(async (k) => { for (let i = k; i < L.length; i += 3) await take(L[i]); }));
  };
  F.view = (tier, city, k) => picture(tier + '/' + city + '_' + k + '.avif', { srgb: true, wx: T.MirroredRepeatWrapping, wy: T.ClampToEdgeWrapping, an: 4 });

  // ---------- the stage ----------
  F.stage = (canvas, data, opt) => {
    const phone = data.tier === 's', info = data.info, R = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false, preserveDrawingBuffer: !!opt.keep }), S = new T.Scene(), cam = new T.PerspectiveCamera(62, 1, .06, 140), st = { phone, R, S, cam, time: 0, W: 0, H: 0 }; R.debug.checkShaderErrors = false; // asking for errors makes the page wait for every shader
    R.autoClear = false; R.outputColorSpace = T.LinearSRGBColorSpace; R.toneMapping = T.NoToneMapping; R.info.autoReset = false; S.matrixWorldAutoUpdate = true;
    const TAPS = phone ? 6 : 12, half = { type: T.HalfFloatType, depthBuffer: false, magFilter: T.LinearFilter, minFilter: T.LinearFilter };
    const env = new T.WebGLCubeRenderTarget(phone ? 128 : 256, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }), envCam = new T.Object3D(), AT = new T.Vector3(4.5, 1.5, 3.6);
    // eight grey pictures become two with four parts each, once
    const full = new T.Mesh(new T.PlaneGeometry(2, 2)), flatCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); full.frustumCulled = false; const quad = (m, to) => { full.material = m; R.setRenderTarget(to || null); R.render(full, flatCam); };
    const pass = (u, f, x) => new T.ShaderMaterial({ glslVersion: T.GLSL3, depthTest: false, depthWrite: false, uniforms: u, vertexShader: 'out vec2 u; void main(){ u = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'precision highp float; in vec2 u; out vec4 o;' + f, ...x });
    const four = pass({ a: { value: null }, b: { value: null }, c: { value: null }, d: { value: null } }, 'uniform sampler2D a, b, c, d; void main(){ vec2 v = u; o = vec4(texture(a, v).r, texture(b, v).r, texture(c, v).r, texture(d, v).r); }'), LM = [0, 4].map((k) => { const s = Math.max(...data.light.slice(k, k + 4).map((t) => t.image.width)), t = new T.WebGLRenderTarget(s, s, { depthBuffer: false, generateMipmaps: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter }); ['a', 'b', 'c', 'd'].forEach((c, i) => { four.uniforms[c].value = data.light[k + i]; }); quad(four, t); data.light.slice(k, k + 4).forEach((x) => x.dispose()); return t.texture; });
    const shadow = new T.WebGLRenderTarget(1024, 1024, { depthTexture: new T.DepthTexture(1024, 1024, T.UnsignedIntType), minFilter: T.NearestFilter, magFilter: T.NearestFilter });
    const mir = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter });

    const U = st.U = { gc: { value: GROUPS.map(() => new T.Vector3()) }, gp: { value: FROM.map((p) => new T.Vector3(...p)) }, uEnv: { value: env.texture }, uMips: { value: Math.log2(env.width) }, uSee: { value: .4 }, uEnvAt: { value: AT }, uWet: { value: new T.Vector2() }, uTime: { value: 0 }, uSh: { value: shadow.depthTexture }, uShM: { value: new T.Matrix4() }, uBall: { value: Array.from({ length: 6 }, () => new T.Vector4(0, -50, 0, .1)) }, uFigures: { value: 0 }, uMir: { value: mir.texture }, uMirM: { value: new T.Matrix4() }, uMirOn: { value: 0 } };
    const own = (o) => { const u = { ...U }; for (const k in o) u[k] = { value: o[k] }; return u; };
    const lo = new T.Vector3(...info.lo), span = new T.Vector3(...info.hi).sub(lo), ROUGH = { floor: 1, wall: 1, brick: 1, tile: .55 }, BUMP = { floor: .7, wall: .5, boucle: 1.1, brick: 1.2, deck: 1 };
    data.parts.forEach((g, i) => {
      const d = info.draws[i], t = data.tex[d.m], c = info.cloth[d.m], D = { TAPS }; if (d.k === 'V') D.CORNER = 1; if (d.leaf) D.LEAF = 1; if (d.m === 'plain') D.PLAIN = 1; if (d.m === 'things') D.SHEET = 1; if (c && c.grey) D.GRAIN = 1; if (d.m === 'floor') D.MIRROR = 1; if (d.m === 'deck') D.DECK = 1; D.BUMP = (BUMP[d.m] || .9).toFixed(2);
      const m = new T.ShaderMaterial({ glslVersion: T.GLSL3, defines: D, side: d.leaf ? T.DoubleSide : T.FrontSide, uniforms: own({ uLo: lo, uSpan: span, uUV: new T.Vector4(...d.uv), tD: t && t.d, tN: t && t.n, tLA: LM[0], tLB: LM[1], tTint: data.tint, uK: new T.Vector3(c ? c.grey || 1 : 1, c ? c.soft : 1, ROUGH[d.m] || 1) }), vertexShader: LIGHT + still.v, fragmentShader: LIGHT + SHADE + still.f });
      const o = new T.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.name = d.m; o.userData.still = true; if (d.m === 'floor') st.floor = o; S.add(o);
    });

    // things that move or change are lit from the points in the air nearest them
    const PR = info.probe, top = GROUPS.map((g) => info.groups[g]), pn = PR.n, AX = [[1, 0, 0], [-1, 0, 0], [0, 0, -1], [0, 0, 1], [0, 1, 0], [0, -1, 0]];
    st.weights = GROUPS.map(() => [0, 0, 0]);
    st.probe = (x, y, z, out) => { // light arriving from six sides at a place, and mostly from where
      out = out || { cube: Array.from({ length: 6 }, () => new T.Vector3()), dir: new T.Vector4() }; let ky = 0; while (ky < pn[1] - 2 && y > PR.ys[ky + 1]) ky++; const fy = clamp((y - PR.ys[ky]) / (PR.ys[ky + 1] - PR.ys[ky]), 0, 1), gx = clamp((x - PR.at[0]) / PR.step, 0, pn[0] - 1.001), gz = clamp((z - PR.at[2]) / PR.step, 0, pn[2] - 1.001), ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz, e = new Float32Array(48); let W = 0; const inX = x > 0 && x < 9;
      for (let a = 0; a < 8; a++) { const dx = a & 1, dy = (a >> 1) & 1, dz = a >> 2, px = PR.at[0] + (ix + dx) * PR.step, k = ((ky + dy) * pn[2] + iz + dz) * pn[0] + ix + dx; let w = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz); if ((px > -.1 && px < 9.1) !== inX) w *= .02; let s = 0; for (let q = 0; q < 48; q++) s += data.probe[k * 48 + q]; if (s < 60) w *= .02; W += w; for (let q = 0; q < 48; q++) { const v = data.probe[k * 48 + q] / 255; e[q] += v * v * w; } }
      const d = [0, 0, 0]; let tot = 1e-6; out.cube.forEach((v, f) => { let r = 0, g = 0, b = 0; for (let i = 0; i < 8; i++) { const c = st.weights[i], q = e[f * 8 + i] / W; r += c[0] * q; g += c[1] * q; b += c[2] * q; } v.set(r, g, b); const l = r * .2126 + g * .7152 + b * .0722; tot += l; AX[f].forEach((n, i) => { d[i] += n * l; }); }); const n = Math.hypot(...d) || 1e-6; out.dir.set(d[0] / n, d[1] / n, d[2] / n, clamp(n / tot * 1.5, 0, 1)); return out;
    };
    const DYN = { v: `
uniform vec3 uCube[6]; uniform vec4 uDir; out vec3 vP, vN, vC, vR; out vec2 vT;
#ifdef SKIN
uniform mat4 uB[BONES]; in vec4 si, sw, tone; out float vA;
#endif
#ifdef TINTED
in vec3 color;
#endif
void main(){ vec3 p = position, n = normal; vR = position; vT = uv; vC = vec3(1.);
#ifdef TINTED
  vC = color;
#endif
#ifdef SKIN
  vC = tone.rgb * tone.rgb; vA = tone.a;
#endif
#ifdef USE_INSTANCING
  p = (instanceMatrix * vec4(p, 1.)).xyz; n = mat3(instanceMatrix) * n;
#endif
#ifdef SKIN
  mat4 m = uB[int(si.x + .5)] * sw.x + uB[int(si.y + .5)] * sw.y + uB[int(si.z + .5)] * sw.z + uB[int(si.w + .5)] * sw.w; vec4 q = m * vec4(p, 1.); p = q.xyz / max(q.w, 1e-4); n = mat3(m) * n; vP = p; vN = n;
#else
  vP = (modelMatrix * vec4(p, 1.)).xyz; vN = mat3(modelMatrix) * n;
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`, f: `
in vec3 vP, vN, vC, vR; in vec2 vT; out vec4 o;
#ifdef SKIN
in float vA;
#endif
uniform vec3 uCube[6]; uniform vec4 uDir; uniform vec3 uCol, uGlow; uniform float uRough, uMetal, uFuzz, uScale; uniform sampler2D tD, tN;
void main(){ vec3 ng = normalize(vN); if (!gl_FrontFacing) ng = -ng; vec3 n = ng, alb = uCol * vC; float rough = uRough, ao = 1.;
#ifdef MAPPED
  alb *= texture(tD, vT).rgb;
#endif
#ifdef CLOTH
  vec3 w = pow(abs(normalize(vN)), vec3(4.)); vec3 q = vR * uScale; vec2 a, b, c; w = pow(abs(cross(dFdx(vR), dFdy(vR))), vec3(3.)); w /= w.x + w.y + w.z + 1e-20; vec3 t = texture(tD, q.zy).rgb * w.x + texture(tD, q.xz).rgb * w.y + texture(tD, q.xy).rgb * w.z; float g = dot(t, L) / uK2.x; alb *= mix(1., g, uK2.y);
  vec2 s = (texture(tN, q.zy).rg * w.x + texture(tN, q.xz).rg * w.y + texture(tN, q.xy).rg * w.z) * 2. - 1.; vec2 uv = w.x > w.y && w.x > w.z ? q.zy : w.y > w.z ? q.xz : q.xy; n = bump(ng, vP, uv, s * uK2.z);
#endif
  vec3 k = ng * ng, E = k.x * (ng.x > 0. ? uCube[0] : uCube[1]) + k.y * (ng.y > 0. ? uCube[4] : uCube[5]) + k.z * (ng.z < 0. ? uCube[2] : uCube[3]);
  vec4 D = vec4(uDir.xyz * uDir.w, dot(E, L)); 
#ifdef SKIN
  float hemi = .5 + .5 * ng.y; E *= mix(.72, 1.06, hemi) * mix(vA, 1., .12);
#endif
  vec3 c0 = surface(vP, ng, n, alb, rough, uMetal, E, D, vec4(0.));
  float nv = 1. - clamp(dot(n, normalize(cameraPosition - vP)), 0., 1.); c0 += alb * E * uFuzz * pow(nv, 2.5) * 1.6; o = vec4(c0 + uGlow, 1.); }`.replace('uniform sampler2D tD, tN;', 'uniform sampler2D tD, tN; uniform vec3 uK2;') };
    // paint(colour, rough, { metal, map, cloth, scale, fuzz, glow, skin, tinted }): a surface for anything that is not part of the room itself
    st.paint = (col, rough, x) => { x = x || {}; const D = { TAPS }, c = x.cloth && info.cloth[x.cloth]; if (x.map) D.MAPPED = 1; if (x.cloth) D.CLOTH = 1; if (x.skin) { D.SKIN = 1; D.BONES = x.skin; } if (x.tinted) D.TINTED = 1; const lin = new T.Color(col), m = new T.ShaderMaterial({ glslVersion: T.GLSL3, defines: D, side: x.side || (x.skin ? T.DoubleSide : T.FrontSide), uniforms: own({ uCube: null, uDir: null, uCol: new T.Vector3(lin.r, lin.g, lin.b), uGlow: new T.Vector3(...(x.glow || [0, 0, 0])), uRough: rough, uMetal: x.metal || 0, uFuzz: x.fuzz || 0, uScale: x.scale || 3, tD: x.map || (c ? data.tex[x.cloth].d : null), tN: c ? data.tex[x.cloth].n : null, uK2: new T.Vector3(c ? c.grey || .5 : 1, x.grain == null ? .8 : x.grain, x.bump || 1), uB: x.bones || null }), vertexShader: LIGHT + DYN.v, fragmentShader: LIGHT + SHADE + DYN.f }); return m; };
    // lit(object, x, y, z): it and what is in it take their light from that place
    const lits = []; st.unlit = (o) => { for (let i = lits.length - 1; i >= 0; i--) if (lits[i].o === o) lits.splice(i, 1); }; st.lit = (o, x, y, z) => { const l = st.probe(x, y, z); l.at = [x, y, z]; l.o = o; lits.push(l); st.wear(o, l); return l; };
    st.wear = (o, l) => o.traverse((c) => { if (c.isMesh && c.material.uniforms && c.material.uniforms.uCube) c.onBeforeRender = () => { const u = c.material.uniforms; if (!u.uCube) return; u.uCube.value = l.cube; u.uDir.value = l.dir; c.material.uniformsNeedUpdate = true; }; });
    st.glow = (col, k, x) => new T.ShaderMaterial({ glslVersion: T.GLSL3, uniforms: { c: { value: new T.Color(col) }, k: { value: k } }, vertexShader: 'void main(){ vec4 p = vec4(position, 1.);\n#ifdef USE_INSTANCING\np = instanceMatrix * p;\n#endif\ngl_Position = projectionMatrix * modelViewMatrix * p; }', fragmentShader: 'precision highp float; uniform vec3 c; uniform float k; out vec4 o; void main(){ o = vec4(c * k, 1.); }', ...x });

    // the cities, the glass, the rain
    const views = st.views = {}; for (const [k, side, hor] of [['ldn', -1, .355], ['la', 1, .55]]) {
      const u = { vD: { value: null }, vS: { value: null }, vN: { value: null }, uMix: { value: new T.Vector4() }, uGrey: { value: new T.Vector4(1, 1, 1, 0) }, uHor: { value: hor } }, g = new T.SphereGeometry(60, 48, 32, side > 0 ? Math.PI / 2 : -Math.PI / 2, Math.PI); g.translate(4.5, 1.62, 3.75); const m = new T.Mesh(g, cityMat(side, u)); m.frustumCulled = false; m.renderOrder = -5; S.add(m);
      const pu = { ...u, uEnv: U.uEnv, uEnvAt: U.uEnvAt, uRain: { value: 0 }, uTime: U.uTime }, pm = paneMat(side, pu), panes = info.glass[side > 0 ? 'glassE' : 'glassW'];
      for (const [x, a, b, z0, z1] of panes) { const p = new T.Mesh(new T.PlaneGeometry(b - a, z1 - z0), pm); p.rotation.y = Math.PI / 2; p.position.set(x, (z0 + z1) / 2, -(a + b) / 2); p.renderOrder = 5; S.add(p); p.userData.pane = true; }
      const D = info.glass[side > 0 ? 'doorE' : 'doorW'], slid = new T.Mesh(new T.PlaneGeometry(D[1] - D[0] - .14, 2), pm), next = panes.find((q) => Math.abs(q[2] - D[0]) < .02); slid.rotation.y = Math.PI / 2; slid.position.set(side > 0 ? 9.03 : -.03, 1.12, -(next[1] + next[2]) / 2); slid.renderOrder = 6; S.add(slid);
      const [front, ends] = info.glass[side > 0 ? 'balE' : 'balW'], rail = pm; for (const [x, a, b, z0, z1] of front) { const p = new T.Mesh(new T.PlaneGeometry(b - a, z1 - z0), rail); p.rotation.y = Math.PI / 2; p.position.set(x, (z0 + z1) / 2, -(a + b) / 2); p.renderOrder = 4; S.add(p); }
      views[k] = { u, pu, side, tex: {}, m };
    }
    // falling: rain or snow outside, on one side
    st.falls = {}; for (const k of ['ldn', 'la']) { const side = views[k].side, N = phone ? 260 : 700, g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new Float32Array(N * 4); for (let i = 0; i < N * 4; i++) a[i] = Math.random(); g.setAttribute('s', new T.InstancedBufferAttribute(a, 4)); g.instanceCount = N;
      const u = { uTime: U.uTime, uSnow: { value: 0 }, uLit: { value: new T.Vector3(.5, .55, .6) } }, m = new T.Mesh(g, new T.ShaderMaterial({ glslVersion: T.GLSL3, transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: u, vertexShader: `in vec4 s; uniform float uTime, uSnow; out vec2 q; out float f; void main(){ float v = mix(7.5 + s.w * 2.5, .7 + s.w * .5, uSnow), y = 5.5 - mod(s.y * 7.5 + uTime * v, 7.5); vec3 c = vec3(${side > 0 ? '9.45' : '-.45'} + ${side > 0 ? '' : '-'}s.x * s.x * 9., y, -1.5 + s.z * 10.5); c.xz += uSnow * vec2(sin(uTime * .8 + s.w * 40.), cos(uTime * .6 + s.x * 40.)) * .25; vec3 r = normalize(cross(vec3(0., 1., 0.), cameraPosition - c)); float w = mix(.0035, .022, uSnow), h = mix(.34, .022, uSnow); vec3 p = c + r * position.x * w * 2. + vec3(0., position.y * h, 0.); q = vec2(position.x * 2., position.y * 2. - 1.); f = smoothstep(.2, 1.2, distance(c, cameraPosition)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`, fragmentShader: 'precision highp float; in vec2 q; in float f; out vec4 o; uniform float uSnow; uniform vec3 uLit; void main(){ float a = mix((1. - abs(q.x)) * (1. - abs(q.y)) * .42, smoothstep(1., .3, length(q)) * .9, uSnow); o = vec4(uLit, a * f); }' })); m.frustumCulled = false; m.renderOrder = 3; m.visible = false; S.add(m); st.falls[k] = m; }

    // ---------- after the picture: glow round bright things, eyes getting used to the light, film colour ----------
    const chain = []; let hdr = null, hdrW = 0; const eyes = [0, 1].map(() => new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter })); let eye = 0;
    const down = pass({ t: { value: null }, p: { value: new T.Vector2() }, k: { value: 0 } }, 'uniform sampler2D t; uniform vec2 p; uniform float k; void main(){ vec3 c = texture(t, u).rgb * 4. + texture(t, u + p).rgb + texture(t, u - p).rgb + texture(t, u + vec2(p.x, -p.y)).rgb + texture(t, u - vec2(p.x, -p.y)).rgb; c /= 8.; if (k > .5) { float l = max(c.r, max(c.g, c.b)); c /= 1. + l * .05; } o = vec4(min(max(vec3(0.), c), vec3(40.)), 1.); }');
    const up = pass({ t: { value: null }, p: { value: new T.Vector2() }, k: { value: .6 } }, 'uniform sampler2D t; uniform vec2 p; uniform float k; void main(){ vec3 c = (texture(t, u + vec2(-p.x * 2., 0.)).rgb + texture(t, u + vec2(0., p.y * 2.)).rgb + texture(t, u + vec2(p.x * 2., 0.)).rgb + texture(t, u + vec2(0., -p.y * 2.)).rgb + (texture(t, u + vec2(-p.x, p.y)).rgb + texture(t, u + p).rgb + texture(t, u + vec2(p.x, -p.y)).rgb + texture(t, u - p).rgb) * 2.) / 12.; o = vec4(c * k, 1.); }', { blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor, transparent: true });
    const adapt = pass({ t: { value: null }, was: { value: null }, k: { value: 1 }, aim: { value: .17 } }, 'uniform sampler2D t, was; uniform float k, aim; void main(){ float s = 0., w = 0.; vec3 a = vec3(0.); for (int y = 0; y < 6; y++) for (int x = 0; x < 6; x++) { vec2 q = (vec2(x, y) + .5) / 6.; float g = exp(-3. * dot(q - .5, q - .5)); vec3 c = texture(t, q).rgb; s += log2(max(dot(c, vec3(.2126, .7152, .0722)), .004)) * g; w += g; a += c / (.02 + dot(c, vec3(.3333))) * g; } vec3 e = vec3(clamp(aim / exp2(s / w), .42, 6.5), clamp(pow(a.g / max(a.r, .01), .46), .72, 1.12), clamp(pow(a.g / max(a.b, .01), .46), .86, 1.38)), p = texture(was, vec2(.5)).rgb; if (!(p.r > 0.)) p = e; o = vec4(mix(p, e, k), 1.); }');
    const film = pass({ t: { value: null }, b: { value: null }, e: { value: null }, ev: { value: 1 }, time: U.uTime, fade: { value: 0 }, fuzz: { value: .55 }, px: { value: new T.Vector2() }, sharp: { value: phone ? .12 : .16 } }, `uniform sampler2D t, b, e; uniform float ev, time, fade, fuzz, sharp; uniform vec2 px;
vec3 agx(vec3 c){ const mat3 A = mat3(.6274, .0691, .0164, .3293, .9195, .0880, .0433, .0113, .8956), Z = mat3(1.6605, -.1246, -.0182, -.5876, 1.1329, -.1006, -.0728, -.0083, 1.1187), I = mat3(.856627153315983, .137318972929847, .11189821299995, .0951212405381588, .761241990602591, .0767994186031903, .0482516061458583, .101439036467562, .811302368396859), O = mat3(1.1271005818144368, -.1413297634984383, -.14132976349843826, -.11060664309660323, 1.157823702216272, -.11060664309660294, -.016493938717834573, -.016493938717834257, 1.2519364065950405);
  c = I * (A * c); c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0., 1.); vec3 x2 = c * c, x4 = x2 * x2; c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232;
  float l = dot(c, vec3(.2126, .7152, .0722)); c = pow(max(c, 0.), vec3(1.12)); c = l + (c - l) * 1.06; c = O * c; return clamp(Z * pow(max(c, 0.), vec3(2.2)), 0., 1.); }
void main(){ vec3 c = texture(t, u).rgb, q = (texture(t, u + vec2(px.x, 0.)).rgb + texture(t, u - vec2(px.x, 0.)).rgb + texture(t, u + vec2(0., px.y)).rgb + texture(t, u - vec2(0., px.y)).rgb) * .25; vec3 d = c - q; c = max(c + d * sharp / (1. + dot(abs(d), vec3(2.))) * 2., 0.); c = mix(c, texture(b, u).rgb, .045) + texture(b, u).rgb * .012; vec3 see = texture(e, vec2(.5)).rgb; c *= see.r * ev * vec3(see.g, 1., see.b); // eyes get used to the light, and in part to its colour
  vec2 v = u - .5; c *= 1. - dot(v, v) * fuzz; c = agx(c); c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c)); float g = fract(sin(dot(gl_FragCoord.xy + fract(time) * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5; c += g * (.012 + 1. / 255.); o = vec4(mix(c, vec3(.02, .02, .03), fade), 1.); }`);
    st.film = film.uniforms;
    st.tone = (rt, m) => { const f = pass({ t: { value: rt.texture } }, 'uniform sampler2D t; void main(){ vec4 q = texture(t, u); vec3 c = q.rgb / max(q.a, .001) * .95; c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14); c = pow(clamp(c, 0., 1.), vec3(1. / 2.2)); o = vec4(c, q.a); }'), r8 = new T.WebGLRenderTarget(m, m, { depthBuffer: false }), px = new Uint8Array(m * m * 4); quad(f, r8); R.readRenderTargetPixels(r8, 0, 0, m, m, px); r8.dispose(); f.dispose(); R.setRenderTarget(null); return px; };
    let ratio = 1; st.quality = { ratio: phone ? 1.5 : 1.5, mirror: true, samples: 4 };
    st.size = (w, h) => { st.W = w; st.H = h; const Q = st.quality; ratio = Math.min(window.devicePixelRatio || 1, 2) >= Q.ratio ? Q.ratio : Math.max(1, window.devicePixelRatio || 1); if (opt.ratio) ratio = opt.ratio; if (Q.ratio < 1) ratio = Q.ratio; const W = Math.round(w * ratio), H = Math.round(h * ratio); R.setPixelRatio(1); R.setSize(W, H, false); if (hdr) hdr.dispose(); hdr = new T.WebGLRenderTarget(W, H, { ...half, depthBuffer: true, samples: Q.samples }); chain.splice(0).forEach((c) => c.dispose()); let a = W >> 1, b = H >> 1; for (let i = 0; i < 6 && b > 6; i++) { chain.push(new T.WebGLRenderTarget(a, b, half)); a >>= 1; b >>= 1; } const m = phone ? .5 : .6; mir.setSize(Math.max(8, Math.round(W * m)), Math.max(8, Math.round(H * m))); film.uniforms.px.value.set(1 / W, 1 / H); cam.aspect = w / h; st.wide(); hdrW = W; };
    st.fov = 0; st.wide = () => { const a = cam.aspect, want = st.fov || (a < 1 ? 74 : 60); if (Math.abs(cam.fov - want) > .01 || cam.userData.a !== a) { cam.fov = want; cam.userData.a = a; cam.updateProjectionMatrix(); } };

    // shadows of the two figures, from wherever most of the light is
    const shCam = new T.OrthographicCamera(-3, 3, 3, -3, .1, 14), depthM = {}, sv = new T.Vector3(); st.casters = []; shCam.layers.enable(1);
    st.dark = (bones, n) => new T.ShaderMaterial({ glslVersion: T.GLSL3, defines: { BONES: n }, side: T.DoubleSide, uniforms: { uB: { value: bones } }, vertexShader: 'uniform mat4 uB[BONES]; in vec4 si, sw; void main(){ mat4 m = uB[int(si.x + .5)] * sw.x + uB[int(si.y + .5)] * sw.y + uB[int(si.z + .5)] * sw.z + uB[int(si.w + .5)] * sw.w; gl_Position = projectionMatrix * viewMatrix * vec4((m * vec4(position, 1.)).xyz, 1.); }', fragmentShader: 'precision lowp float; out vec4 o; void main(){ o = vec4(1.); }' });
    st.shadow = (at, dir) => { sv.set(dir.x, Math.max(dir.y, .42), dir.z).normalize(); shCam.position.copy(at).addScaledVector(sv, 6); shCam.up.set(0, 1, 0); if (Math.abs(sv.y) > .97) shCam.up.set(1, 0, 0); shCam.lookAt(at); shCam.updateMatrixWorld(); U.uShM.value.multiplyMatrices(shCam.projectionMatrix, shCam.matrixWorldInverse); R.setRenderTarget(shadow); R.clear(); for (const c of st.casters) if (c.visible) { const m = c.material; if (c.userData.dark) c.material = c.userData.dark; R.render(c, shCam); c.material = m; } };
    // what is reflected in things: the room from its middle, one side of six at a time
    const FACE = [[[1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [0, 0, -1]], [[0, -1, 0], [0, 0, 1]], [[0, 0, 1], [0, 1, 0]], [[0, 0, -1], [0, 1, 0]]].map(([l, u]) => { const c = new T.PerspectiveCamera(-90, 1, .05, 130); c.up.set(...u); c.position.copy(AT); c.lookAt(AT.x + l[0], AT.y + l[1], AT.z + l[2]); c.updateMatrixWorld(); return c; }); let face = 6; st.envDirty = () => { face = 0; };
    const envStep = (all) => { while (face < 6) { const hide = (st.noEnv || []).filter((o) => o.visible); hide.forEach((o) => { o.visible = false; }); const mo = U.uMirOn.value, sf = U.uFigures.value; U.uMirOn.value = 0; U.uFigures.value = 0; env.texture.generateMipmaps = face === 5; const e = U.uEnv.value; U.uEnv.value = blank.texture; R.setRenderTarget(env, face); R.clear(); R.render(S, FACE[face]); U.uEnv.value = e; U.uMirOn.value = mo; U.uFigures.value = sf; hide.forEach((o) => { o.visible = true; }); face++; if (!all) break; } }; const blank = new T.WebGLCubeRenderTarget(4); st.envNow = () => { face = 0; envStep(true); };
    const mCam = new T.PerspectiveCamera(), S1 = new T.Matrix4().makeScale(1, -1, 1), X1 = new T.Matrix4().makeScale(-1, 1, 1), half1 = new T.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1), pl = new T.Plane(), cp = new T.Vector4(), q4 = new T.Vector4(); mCam.matrixAutoUpdate = mCam.matrixWorldAutoUpdate = false; mCam.layers.enable(1);
    function mirror() {
      mCam.matrixWorld.copy(S1).multiply(cam.matrixWorld).multiply(X1); mCam.matrixWorldInverse.copy(X1).multiply(cam.matrixWorldInverse).multiply(S1); mCam.projectionMatrix.copy(cam.projectionMatrix); U.uMirM.value.copy(half1).multiply(mCam.projectionMatrix).multiply(mCam.matrixWorldInverse);
      pl.set(new T.Vector3(0, 1, 0), -.012).applyMatrix4(mCam.matrixWorldInverse); cp.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant); const e = mCam.projectionMatrix.elements; q4.set((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); cp.multiplyScalar(2 / cp.dot(q4)); e[2] = cp.x; e[6] = cp.y; e[10] = cp.z + 1; e[14] = cp.w; mCam.projectionMatrixInverse.copy(mCam.projectionMatrix).invert();
      st.floor.visible = false; const v = cam.position; R.setRenderTarget(mir); R.clear(); R.render(S, mCam); st.floor.visible = true;
    }
    st.refresh = () => { for (const l of lits) st.probe(...l.at, l); };
    st.draw = (dt, o) => {
      R.info.reset(); U.uTime.value = st.time % 1000; st.wide(); cam.updateMatrixWorld(); S.updateMatrixWorld(); envStep(); const inRoom = cam.position.y > 0, on = st.quality.mirror && inRoom && cam.position.x > -2 && cam.position.x < 11; U.uMirOn.value = 0; if (on) { mirror(); U.uMirOn.value = 1; }
      R.setRenderTarget(hdr); R.clear(); R.render(S, cam);
      let src = hdr.texture, w = hdr.width, h = hdr.height; chain.forEach((c, i) => { down.uniforms.t.value = src; down.uniforms.p.value.set(1 / w, 1 / h); down.uniforms.k.value = i ? 0 : 1; quad(down, c); src = c.texture; w = c.width; h = c.height; });
      adapt.uniforms.t.value = src; adapt.uniforms.was.value = eyes[eye].texture; adapt.uniforms.k.value = st.blink ? 1 : 1 - Math.exp(-dt * 1.6); eye = 1 - eye; quad(adapt, eyes[eye]); st.blink = false;
      for (let i = chain.length - 1; i > 0; i--) { up.uniforms.t.value = chain[i].texture; up.uniforms.p.value.set(1 / chain[i].width, 1 / chain[i].height); up.uniforms.k.value = .85; quad(up, chain[i - 1]); }
      film.uniforms.t.value = hdr.texture; film.uniforms.b.value = chain[0].texture; film.uniforms.e.value = eyes[eye].texture; quad(film, null);
    };
    st.blink = true; st.top = top; st.groups = GROUPS; st.dispose = () => { // the renderer last, and the chip's memory handed back whatever happens before it
      const bin = (f) => { try { f(); } catch (e) { /* already gone */ } }; [hdr, mir, shadow, env, ...chain, ...eyes].forEach((x) => x && bin(() => x.dispose())); S.traverse((o) => { if (o.geometry) bin(() => o.geometry.dispose()); }); bin(() => R.dispose()); bin(() => R.forceContextLoss());
    };
    return st;
  };
})();
