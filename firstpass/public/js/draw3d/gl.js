// The 3D view drawn with WebGL2: createView3(canvas, opts) -> { resize, request, draw(scene, camera), stats, destroy,
// kind: 'gl' }, or null when the browser has no WebGL2 (index.js then uses wire.js). The scene's typed arrays
// (scene3.js) are uploaded to the graphics card once per scene; a frame sends only the camera's two matrices (and the
// one or two grips under the cursor). Surfaces are shaded triangles with a depth buffer, a fixed sun from the north-west
// and the level tint; lines are drawn as thin screen-space strips (so their width is true on any screen), pulled a hair
// toward the eye with the surfaces pushed back (polygon offset), so contours and curbs on a surface stay visible. Points
// and grips are small squares (a crowded set of grips is left out: scene3.js gripSetsShown). Sized for the screen's
// pixel ratio; draws only when request() is called, inside requestAnimationFrame. A lost graphics context (the card was
// reset) stops drawing and calls onLost; when the browser gives it back everything is uploaded again.
// A scene may carry scene.extra, a second small scene drawn in the same frame with the same depth buffer (the page's
// grip drag: the drawing stays uploaded and only the moving piece is built and sent each frame).
// setStyle(name) picks a visual style (styles.js): the faces drawn, left out or see-through, the triangle edges on or off.
//   opts: { onFrame(now), maxDpr, overlay (a 2D canvas laid over this one for point labels), style, antialias ('auto':
//   smoothed edges unless the drawing is done in software), onLost, onRestored }

import { COLORS3, WIRE_COLORS, LINE_GROUPS, rgba, gripSetsShown } from './scene3.js';
import { STYLES, FIRST_STYLE } from './styles.js';
import { paintLabels } from './wire.js';

const SUN = norm3([-0.5, 0.5, 0.8]);   // toward the sun: north-west and high
const NO_TINT = [0, 0, 0, 0];
const PULL_LINE = 0.0015, PULL_MARK = 0.008;   // fraction of the depth lines and markers are drawn toward the eye

const SURF_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec4 aCol;
uniform mat4 uMV, uP;
uniform float uZ;
uniform vec3 uSun, uEye;
out vec3 vCol;
void main() {
  vec3 n = normalize(vec3(aNrm.xy, aNrm.z / uZ));
  float l = 0.46 + 0.44 * max(dot(n, uSun), 0.0) + 0.16 * abs(dot(n, uEye));
  vCol = aCol.rgb * min(l, 1.1);
  gl_Position = uP * uMV * vec4(aPos, 1.0);
}`;
const SURF_FS = `#version 300 es
precision mediump float;
in vec3 vCol;
uniform float uAlpha;
out vec4 o;
void main() { o = vec4(vCol, uAlpha); }`;

// Lines and markers are drawn a hair nearer the eye than they are: along the ray by a share of the depth, or, in a
// parallel picture (uFlat above 0), straight back by uFlat feet, so they stay where they are on the screen.
const PULL_VS = `uniform float uPull, uFlat;
vec4 pulled(vec4 p) { return uFlat > 0.0 ? vec4(p.xy, p.z + uFlat, 1.0) : vec4(p.xyz * (1.0 - uPull), 1.0); }`;

const LINE_VS = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aA;
layout(location=2) in vec3 aB;
layout(location=3) in vec4 aCol;
layout(location=4) in float aW;
uniform mat4 uMV, uP;
uniform vec2 uHalf;
uniform float uNear, uDpr, uGain;
uniform vec4 uTint;
${PULL_VS}
out vec4 vCol;
void main() {
  vec4 a = uMV * vec4(aA, 1.0), b = uMV * vec4(aB, 1.0);
  float lim = -uNear;
  vCol = uTint.a > 0.0 ? uTint : aCol;
  vCol.a = min(vCol.a * uGain, 1.0);
  if (a.z > lim && b.z > lim) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (a.z > lim) a = mix(a, b, (a.z - lim) / (a.z - b.z));
  else if (b.z > lim) b = mix(b, a, (b.z - lim) / (b.z - a.z));
  a = pulled(a); b = pulled(b);
  vec4 ca = uP * a, cb = uP * b;
  vec2 sa = ca.xy / ca.w * uHalf, sb = cb.xy / cb.w * uHalf;
  vec2 d = sb - sa;
  float len = length(d);
  d = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);
  float hw = 0.5 * max(aW * uDpr, 1.0);
  vec4 c = aCorner.x < 0.5 ? ca : cb;
  vec2 off = n * aCorner.y * hw + d * (aCorner.x * 2.0 - 1.0) * hw;
  c.xy += off / uHalf * c.w;
  gl_Position = c;
}`;
const FLAT_FS = `#version 300 es
precision mediump float;
in vec4 vCol;
out vec4 o;
void main() { o = vCol; }`;

const MARK_VS = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aPos;
layout(location=2) in vec4 aCol;
layout(location=3) in float aSize;
uniform mat4 uMV, uP;
uniform vec2 uHalf;
uniform float uNear, uDpr;
${PULL_VS}
out vec2 vUv;
out vec4 vCol;
out float vPx;
void main() {
  vec4 p = uMV * vec4(aPos, 1.0);
  vCol = aCol; vUv = aCorner; vPx = aSize * uDpr;
  if (p.z > -uNear) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 c = uP * pulled(p);
  c.xy += aCorner * (0.5 * aSize * uDpr) / uHalf * c.w;
  gl_Position = c;
}`;
const MARK_FS = `#version 300 es
precision mediump float;
in vec2 vUv;
in vec4 vCol;
in float vPx;
uniform vec4 uEdge;
out vec4 o;
void main() {
  float e = max(abs(vUv.x), abs(vUv.y));
  o = e > 1.0 - 2.4 / max(vPx, 3.0) ? uEdge : vCol;
}`;

const LINE_CORNERS = [0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1];
const MARK_CORNERS = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];

// Lines and markers are uploaded as plain triangles, six corners each, every corner carrying its piece's numbers. One
// draw call per group, no instancing: a software drawer (no graphics card) pays heavily per instance, and a real card
// does not mind. Line corner: a (3 floats), b (3), corner (2), width (1), color (4 bytes) = 40 bytes.
const LINE_STRIDE = 40, MARK_STRIDE = 28;
export function expandLines(L) {
  const buf = new ArrayBuffer(L.n * 6 * LINE_STRIDE), f = new Float32Array(buf), b = new Uint8Array(buf);
  for (let s = 0; s < L.n; s++) {
    const i = s * 6, c = s * 4;
    for (let k = 0; k < 6; k++) {
      const v = s * 6 + k, o = v * 10, ob = v * LINE_STRIDE + 36;
      f[o] = L.seg[i]; f[o + 1] = L.seg[i + 1]; f[o + 2] = L.seg[i + 2]; f[o + 3] = L.seg[i + 3]; f[o + 4] = L.seg[i + 4]; f[o + 5] = L.seg[i + 5];
      f[o + 6] = LINE_CORNERS[k * 2]; f[o + 7] = LINE_CORNERS[k * 2 + 1]; f[o + 8] = L.wid[s];
      b[ob] = L.col[c]; b[ob + 1] = L.col[c + 1]; b[ob + 2] = L.col[c + 2]; b[ob + 3] = L.col[c + 3];
    }
  }
  return buf;
}
/** Marker corner: position (3 floats), corner (2), size (1), color (4 bytes) = 28 bytes. */
export function expandMarks(M, from, to) {
  const n = to - from, buf = new ArrayBuffer(n * 6 * MARK_STRIDE), f = new Float32Array(buf), b = new Uint8Array(buf);
  for (let m = 0; m < n; m++) {
    const i = (from + m) * 3, c = (from + m) * 4;
    for (let k = 0; k < 6; k++) {
      const v = m * 6 + k, o = v * 7, ob = v * MARK_STRIDE + 24;
      f[o] = M.pos[i]; f[o + 1] = M.pos[i + 1]; f[o + 2] = M.pos[i + 2];
      f[o + 3] = MARK_CORNERS[k * 2]; f[o + 4] = MARK_CORNERS[k * 2 + 1]; f[o + 5] = M.size[from + m];
      b[ob] = M.col[c]; b[ob + 1] = M.col[c + 1]; b[ob + 2] = M.col[c + 2]; b[ob + 3] = M.col[c + 3];
    }
  }
  return buf;
}

export function createView3(canvas, { onFrame = null, maxDpr = 3, overlay = null, style = FIRST_STYLE, antialias = 'auto', onLost = null, onRestored = null } = {}) {
  const aa = antialias === 'auto' ? !softwareDrawer(canvas) : !!antialias;
  const gl = canvas.getContext('webgl2', { antialias: aa, alpha: false, depth: true, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const loseExt = gl.getExtension('WEBGL_lose_context');
  const octx = overlay ? overlay.getContext('2d') : null;
  let res = null, up = null, upx = null, lost = false, alive = true, raf = 0, needSize = true;
  let w = 1, h = 1, dpr = 1, last = { scene: null, camera: null }, look = STYLES[style] || STYLES[FIRST_STYLE];
  const bg = rgba(COLORS3.bg).map((v) => v / 255), edge = rgba(COLORS3.gripEdge).map((v) => v / 255);
  const stats = { kind: 'gl', frames: 0, uploads: 0, lastDrawMs: 0, lastUploadMs: 0, draws: [], lost: 0, restored: 0, renderer: '', antialias: aa };

  function init() {
    res = { surf: program(SURF_VS, SURF_FS), line: program(LINE_VS, FLAT_FS), mark: program(MARK_VS, MARK_FS) };
    res.marks = markVao(new ArrayBuffer(12 * MARK_STRIDE), gl.DYNAMIC_DRAW);
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    stats.renderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
    up = null; upx = null;
  }

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`The 3D view could not start its drawing program. ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`The 3D view could not link its drawing program. ${gl.getProgramInfoLog(p)}`);
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  function buffer(target, data, usage = gl.STATIC_DRAW) {
    const b = gl.createBuffer();
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, usage);
    return b;
  }
  /** One attribute from a buffer: location, buffer, size, type, normalized, stride, offset. */
  function attr(loc, buf, size, type, normalized = false, stride = 0, offset = 0) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, type, normalized, stride, offset);
  }
  function lineVao(data) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const b = buffer(gl.ARRAY_BUFFER, data);
    attr(0, b, 2, gl.FLOAT, false, LINE_STRIDE, 24);
    attr(1, b, 3, gl.FLOAT, false, LINE_STRIDE, 0);
    attr(2, b, 3, gl.FLOAT, false, LINE_STRIDE, 12);
    attr(3, b, 4, gl.UNSIGNED_BYTE, true, LINE_STRIDE, 36);
    attr(4, b, 1, gl.FLOAT, false, LINE_STRIDE, 32);
    gl.bindVertexArray(null);
    return { vao, buf: b };
  }
  function markVao(data, usage = gl.STATIC_DRAW) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const b = buffer(gl.ARRAY_BUFFER, data, usage);
    attr(0, b, 2, gl.FLOAT, false, MARK_STRIDE, 12);
    attr(1, b, 3, gl.FLOAT, false, MARK_STRIDE, 0);
    attr(2, b, 4, gl.UNSIGNED_BYTE, true, MARK_STRIDE, 24);
    attr(3, b, 1, gl.FLOAT, false, MARK_STRIDE, 20);
    gl.bindVertexArray(null);
    return { vao, buf: b };
  }

  function free(u) {
    if (!u) return;
    for (const v of u.vaos) gl.deleteVertexArray(v);
    for (const b of u.bufs) gl.deleteBuffer(b);
  }
  /** The scene's buffers on the card, made again only when it is another scene or another version of it. */
  function uploaded(scene, u) {
    if (u && u.scene === scene && u.version === scene.version) return u;
    free(u);
    return upload(scene);
  }
  function upload(scene) {
    const t0 = performance.now();
    const u = { scene, version: scene.version, vaos: [], bufs: [], lines: {} };
    const keep = (x) => { u.vaos.push(x.vao); u.bufs.push(x.buf); return x; };
    const s = scene.surf;
    if (s && s.indexCount) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const bp = buffer(gl.ARRAY_BUFFER, s.pos), bn = buffer(gl.ARRAY_BUFFER, s.nrm), bc = buffer(gl.ARRAY_BUFFER, s.col);
      attr(0, bp, 3, gl.FLOAT); attr(1, bn, 3, gl.FLOAT); attr(2, bc, 4, gl.UNSIGNED_BYTE, true);
      const bi = buffer(gl.ELEMENT_ARRAY_BUFFER, s.idx.subarray(0, s.indexCount));
      gl.bindVertexArray(null);
      u.vaos.push(vao); u.bufs.push(bp, bn, bc, bi);
      u.surf = { vao, count: s.indexCount };
    }
    for (const g of LINE_GROUPS) if (g !== 'edges') linesUp(u, scene, g);   // the edges go up when a style first draws them
    if (scene.points && scene.points.n) {
      const P = scene.points;
      u.points = { ...keep(markVao(expandMarks(P, 0, P.n))), count: P.n * 6 };
    }
    // Grips: one buffer; each object's set is a run in it, so a crowded set is skipped.
    const G = scene.grips;
    if (G && G.n) u.grips = keep(markVao(expandMarks(G, 0, G.n)));
    stats.uploads++;
    stats.lastUploadMs = performance.now() - t0;
    return u;
  }

  /** One group of lines on the card. */
  function linesUp(u, scene, g) {
    const L = scene.lines[g];
    if (!L || !L.n) return;
    const v = lineVao(expandLines(L));
    u.vaos.push(v.vao); u.bufs.push(v.buf);
    u.lines[g] = { ...v, count: L.n * 6 };
  }

  function size(camera) {
    needSize = false;
    const r = canvas.getBoundingClientRect();
    const nw = Math.max(1, Math.round(r.width)), nh = Math.max(1, Math.round(r.height));
    const nd = Math.min(maxDpr, Math.max(1, globalThis.devicePixelRatio || 1));
    if (nw !== w || nh !== h || nd !== dpr || canvas.width !== Math.round(nw * nd)) {
      w = nw; h = nh; dpr = nd;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      if (overlay) { overlay.width = canvas.width; overlay.height = canvas.height; }
    }
    if (camera) camera.resize(w, h);
  }

  function frame(now) {
    raf = 0;
    if (!alive || lost) return;
    stats.frames++;
    if (onFrame) onFrame(now);
    else if (last.scene) api.draw(last.scene, last.camera);
  }

  function setCommon(P, m) {
    gl.uniformMatrix4fv(P.u.uMV, false, m.mv);
    gl.uniformMatrix4fv(P.u.uP, false, m.proj);
    if (P.u.uHalf) gl.uniform2f(P.u.uHalf, canvas.width / 2, canvas.height / 2);
    if (P.u.uNear) gl.uniform1f(P.u.uNear, m.near);
    if (P.u.uDpr) gl.uniform1f(P.u.uDpr, dpr);
  }
  const setPull = (P, m, pull) => { gl.uniform1f(P.u.uPull, pull); gl.uniform1f(P.u.uFlat, m.parallel ? pull * m.dist : 0); };

  function marksOf(scene) {
    const mk = scene.marks || {}, G = scene.grips;
    const pick = [];
    if (G && G.n) {
      if (mk.hover >= 0 && mk.hover < G.n && mk.hover !== mk.hot) pick.push([mk.hover, rgba(COLORS3.gripHover)]);
      if (mk.hot >= 0 && mk.hot < G.n) pick.push([mk.hot, rgba(COLORS3.gripHot)]);
    }
    return pick;
  }

  const onLostEvent = (e) => {
    e.preventDefault();
    lost = true; stats.lost++;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    up = null; upx = null; res = null;
    if (onLost) onLost();
  };
  const onRestoredEvent = () => {
    lost = false; stats.restored++;
    init();
    needSize = true;
    if (onRestored) onRestored();
    api.request();
  };
  canvas.addEventListener('webglcontextlost', onLostEvent);
  canvas.addEventListener('webglcontextrestored', onRestoredEvent);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { needSize = true; api.request(); }) : null;
  if (ro) ro.observe(canvas);
  init();

  const api = {
    kind: 'gl',
    get lost() { return lost; },
    /** Read the canvas size again at the next frame. */
    resize() { needSize = true; api.request(); },
    request() { if (alive && !lost && !raf) raf = requestAnimationFrame(frame); },
    /** Another visual style (styles.js), from the next frame. */
    setStyle(name) { if (STYLES[name] && STYLES[name] !== look) { look = STYLES[name]; api.request(); } },
    /** The size in CSS px. */
    size(camera) { if (needSize || (globalThis.devicePixelRatio || 1) !== dpr) size(camera); return { w, h, dpr }; },
    draw(scene, camera) {
      last = { scene, camera };
      if (!alive || lost || !res || gl.isContextLost() || !scene || !camera) return;
      const t0 = performance.now();
      if (needSize || Math.min(maxDpr, globalThis.devicePixelRatio || 1) !== dpr) size(camera);
      else camera.resize(w, h);
      up = uploaded(scene, up);
      const ex = scene.extra && scene.extra.surf ? scene.extra : null;
      if (ex) upx = uploaded(ex, upx); else if (upx) { free(upx); upx = null; }
      const parts = [[scene, up, camera.matrices(scene.origin)]];
      if (ex) parts.push([ex, upx, camera.matrices(ex.origin)]);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(bg[0], bg[1], bg[2], 1);
      gl.clearDepth(1);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      // See-through faces hide nothing: they are blended, and leave the depth buffer alone.
      if (look.faces < 1) { gl.enable(gl.BLEND); gl.depthMask(false); } else gl.disable(gl.BLEND);
      for (const [, u, m] of parts) {
        if (!u.surf || !look.faces) continue;
        const P = res.surf;
        gl.useProgram(P.p);
        setCommon(P, m);
        gl.uniform1f(P.u.uZ, m.vscale);
        gl.uniform1f(P.u.uAlpha, look.faces);
        gl.uniform3f(P.u.uSun, SUN[0], SUN[1], SUN[2]);
        gl.uniform3f(P.u.uEye, m.toEye.x, m.toEye.y, m.toEye.z);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1, 2);
        gl.bindVertexArray(u.surf.vao);
        gl.drawElements(gl.TRIANGLES, u.surf.count, gl.UNSIGNED_INT, 0);
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      const LP = res.line;
      gl.useProgram(LP.p);
      for (const [sc, u, m] of parts) {
        setCommon(LP, m);
        setPull(LP, m, PULL_LINE);
        if (look.edges && !u.lines.edges) linesUp(u, sc, 'edges');
        for (const g of LINE_GROUPS) {
          const L = u.lines[g];
          if (!L || (g === 'edges' && !look.edges)) continue;
          gl.uniform1f(LP.u.uGain, g === 'edges' ? look.gain : 1);
          // Contours and edges are dark, to read on a shaded surface; with no face behind them they are drawn light.
          const light = look.faces < 1 && WIRE_COLORS[g] ? rgba(WIRE_COLORS[g]) : NO_TINT;
          gl.uniform4f(LP.u.uTint, light[0] / 255, light[1] / 255, light[2] / 255, light[3] / 255);
          gl.bindVertexArray(L.vao);
          gl.drawArrays(gl.TRIANGLES, 0, L.count);
        }
      }
      const MP = res.mark;
      gl.useProgram(MP.p);
      gl.uniform4f(MP.u.uEdge, edge[0], edge[1], edge[2], 1);
      for (const [sc, u, m] of parts) {
        setCommon(MP, m);
        setPull(MP, m, PULL_MARK);
        if (u.points) {
          gl.bindVertexArray(u.points.vao);
          gl.drawArrays(gl.TRIANGLES, 0, u.points.count);
        }
        if (u.grips) {
          const shown = gripSetsShown(sc, camera);
          gl.bindVertexArray(u.grips.vao);
          sc.grips.sets.forEach((set, k) => { if (shown[k]) gl.drawArrays(gl.TRIANGLES, set.first * 6, set.count * 6); });
        }
      }
      // The grip under the cursor and the one being dragged, on top of everything.
      for (const [sc, , m] of parts) {
        const hot = marksOf(sc);
        if (!hot.length) continue;
        setCommon(MP, m);
        setPull(MP, m, PULL_MARK);
        const G = sc.grips, one = { pos: new Float32Array(6), col: new Uint8Array(8), size: new Float32Array(2) };
        hot.forEach(([i, c], k) => {
          one.pos.set(G.pos.subarray(i * 3, i * 3 + 3), k * 3);
          one.col.set(c, k * 4);
          one.size[k] = G.size[i] + 2;
        });
        gl.bindBuffer(gl.ARRAY_BUFFER, res.marks.buf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(expandMarks(one, 0, hot.length)));
        gl.disable(gl.DEPTH_TEST);
        gl.bindVertexArray(res.marks.vao);
        gl.drawArrays(gl.TRIANGLES, 0, hot.length * 6);
        gl.enable(gl.DEPTH_TEST);
      }
      gl.bindVertexArray(null);
      gl.depthMask(true);
      if (octx) {
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.clearRect(0, 0, overlay.width, overlay.height);
        octx.setTransform(dpr, 0, 0, dpr, 0, 0);
        paintLabels(octx, scene, camera);
        if (ex) paintLabels(octx, ex, camera);
      }
      stats.lastDrawMs = performance.now() - t0;
      stats.draws.push(stats.lastDrawMs);
      if (stats.draws.length > 300) stats.draws.splice(0, stats.draws.length - 300);
    },
    /** Waits for the graphics card to finish the frame (reads one pixel), so a time taken after it is the whole cost. */
    finish() { if (!lost && res) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); },
    /** Draws the last scene now and reads the picture back: { width, height, data } (RGBA rows, top row first). */
    capture() {
      if (!last.scene || lost) return null;
      api.draw(last.scene, last.camera);
      const W = canvas.width, H = canvas.height, raw = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      const data = new Uint8ClampedArray(W * H * 4), row = W * 4;
      for (let y = 0; y < H; y++) data.set(raw.subarray((H - 1 - y) * row, (H - y) * row), y * row);
      return { width: W, height: H, data };
    },
    /** Draws the last scene n times, each waited out on the graphics card, and gives each time in ms (Check myself). */
    bench(n = 15) {
      if (!last.scene || lost) return [];
      const out = [];
      for (let i = 0; i < n + 3; i++) {
        const t0 = performance.now();
        api.draw(last.scene, last.camera); api.finish();
        if (i >= 3) out.push(performance.now() - t0);
      }
      return out;
    },
    /** For tests and Check myself: lose the context on purpose, and give it back. */
    simulateLoss() { if (loseExt) loseExt.loseContext(); return !!loseExt; },
    simulateRestore() { if (loseExt) loseExt.restoreContext(); return !!loseExt; },
    stats,
    destroy() {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      canvas.removeEventListener('webglcontextlost', onLostEvent);
      canvas.removeEventListener('webglcontextrestored', onRestoredEvent);
      if (!lost) { free(up); free(upx); up = null; upx = null; }
    },
  };
  return api;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;
/** Whether WebGL2 here is drawn by the processor rather than a graphics card (asked once on a throwaway canvas). Smoothed
 * edges (antialias) cost a software drawer about two thirds of its frame, and a graphics card almost nothing. */
function softwareDrawer(canvas) {
  try {
    const c = canvas.ownerDocument.createElement('canvas');
    const g = c.getContext('webgl2');
    if (!g) return false;
    const d = g.getExtension('WEBGL_debug_renderer_info');
    const name = String(d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER) || '');
    const lose = g.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return SOFTWARE.test(name);
  } catch { return false; }
}

function norm3(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
