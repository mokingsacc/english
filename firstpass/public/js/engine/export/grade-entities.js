// The finished surface (roundabout/graded.js) as entities of the DXF drawing and of the printed plan, from the same marks
// the plan view paints (roundabout/grade-marks.js): contours as light polylines at their elevation with a label on each
// major one, the line where the side slopes meet the ground as a 3D polyline, the ticks of the slopes, spot elevations
// with a cross, and the grade arrows, all at their true elevations; then its lines as 3D polylines and its triangles as
// 3D faces, on two layers that arrive turned off (engine/layers.js), so the plan stays clear and the surface is there.
//   gradeEntities(grading, height, texts) -> { under, labels }     both [] when it lies at no real elevation
//     under: what lies under the roundabout; labels: what goes over it. height: of a letter, ft
//     texts: the TEXT entities already placed, which these labels keep clear of
import { gradeMarks } from '../roundabout/grade-marks.js';
import { DESIGN_LAYERS } from '../layers.js';

const LAYER = Object.fromEntries(DESIGN_LAYERS.map((l) => [l.id, l.name]));
const WIDE = 0.8;                // a letter's width, as a part of its height (as extentsOf allows)
const LABELLED = 40;             // ft: a shorter contour gets no label
const HEAD = 3, HEAD_TURN = 0.42;   // ft and radians: an arrow's head

const boxOf = (e) => ({ x0: e.x, y0: e.y, x1: e.x + e.text.length * e.height * WIDE, y1: e.y + e.height });
const meets = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

export function gradeEntities(grading, height = 2, texts = []) {
  const m = gradeMarks(grading), under = [], labels = [];
  if (!m) return { under, labels };
  const line = (list, layer, a, b) => list.push({ kind: 'LINE', layer, from: 'grade', a, b });
  const line3 = (layer, l) => { if (l.pts.length > 1) under.push({ kind: 'POLYLINE', layer, from: 'grade', closed: !!l.closed, verts: l.pts.map((p) => ({ x: p.x, y: p.y, z: p.z })) }); };

  const { pts, tris } = grading.mesh;
  for (let t = 0; t + 2 < tris.length; t += 3) {
    const [a, b, c] = [pts[tris[t]], pts[tris[t + 1]], pts[tris[t + 2]]].map((p) => ({ x: p.x, y: p.y, z: p.z }));
    under.push({ kind: '3DFACE', layer: LAYER.fgFace, from: 'grade', corners: [a, b, c, { ...c }] });
  }
  for (const l of grading.lines) if (l.what !== 'catch') line3(LAYER.fgLine, l);
  for (const [layer, list] of [[LAYER.cutSlope, m.cut], [LAYER.fillSlope, m.fill]]) for (const t of list) line(under, layer, t.a, t.b);
  for (const c of m.contours) under.push({ kind: 'LWPOLYLINE', layer: LAYER.fgContour, from: 'grade', major: c.major, closed: c.closed, elevation: c.z, verts: c.pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 })) });
  for (const l of m.daylight) line3(LAYER.daylight, l);

  const taken = texts.map(boxOf);
  /** The words at the first of these places that covers no other words; nowhere when none does. */
  const word = (text, z, places, layer = LAYER.fgText) => {
    for (const p of places) {
      const e = { kind: 'TEXT', layer, from: 'grade', x: p.x, y: p.y, z, height, text, ...(p.rotation ? { rotation: p.rotation } : {}) };
      const turn = ((p.rotation || 0) * Math.PI) / 180, w = text.length * height * WIDE, c = Math.cos(turn), s = Math.sin(turn);
      const xs = [0, w * c, w * c - height * s, -height * s], ys = [0, w * s, w * s + height * c, height * c];
      const box = { x0: p.x + Math.min(...xs), y0: p.y + Math.min(...ys), x1: p.x + Math.max(...xs), y1: p.y + Math.max(...ys) };
      if (taken.some((t) => meets(t, box))) continue;
      taken.push(box);
      labels.push(e);
      return;
    }
  };
  /** The places for words centered on p along the direction a, just off the line on either side, the right way up. */
  const along = (p, a, text) => {
    let t = a;
    while (t > Math.PI / 2) t -= Math.PI;
    while (t <= -Math.PI / 2) t += Math.PI;
    const c = Math.cos(t), s = Math.sin(t), w = text.length * height * WIDE, rotation = Math.round((t * 180) / Math.PI * 100) / 100;
    return [0.4, -1.4].map((k) => ({ x: p.x - (c * w) / 2 - s * k * height, y: p.y - (s * w) / 2 + c * k * height, rotation }));
  };

  for (const s of m.spots) {
    const r = height * 0.45;
    line(labels, LAYER.fgText, { x: s.x - r, y: s.y - r, z: s.z }, { x: s.x + r, y: s.y + r, z: s.z });
    line(labels, LAYER.fgText, { x: s.x - r, y: s.y + r, z: s.z }, { x: s.x + r, y: s.y - r, z: s.z });
    const w = s.text.length * height * WIDE;
    word(s.text, s.z, [[r * 1.5, r], [-w - r * 1.5, r], [r * 1.5, -height - r], [-w - r * 1.5, -height - r]].map(([dx, dy]) => ({ x: s.x + dx, y: s.y + dy })));
  }
  for (const a of m.arrows) {
    const t = Math.atan2(a.b.y - a.a.y, a.b.x - a.a.x), size = Math.min(HEAD, height * 1.5);
    line(labels, LAYER.fgText, a.a, a.b);
    for (const turn of [HEAD_TURN, -HEAD_TURN]) line(labels, LAYER.fgText, a.b, { x: a.b.x - size * Math.cos(t + turn), y: a.b.y - size * Math.sin(t + turn), z: a.b.z });
    word(a.text, a.b.z, along({ x: (a.a.x + a.b.x) / 2, y: (a.a.y + a.b.y) / 2 }, t, a.text));
  }
  for (const c of m.contours) {
    if (!c.major) continue;
    const ring = c.closed ? [...c.pts, c.pts[0]] : c.pts, far = [0];
    for (let i = 1; i < ring.length; i++) far.push(far[i - 1] + Math.hypot(ring[i].x - ring[i - 1].x, ring[i].y - ring[i - 1].y));
    const total = far[far.length - 1], text = String(Math.round(c.z * 1000) / 1000);
    if (total < LABELLED) continue;
    // The middle of the line first, then a quarter of the way from each end, where the middle is taken.
    const places = [0.5, 0.25, 0.75].flatMap((k) => {
      const i = Math.max(1, far.findIndex((d) => d >= total * k)), a = ring[i - 1], b = ring[i], t = (total * k - far[i - 1]) / (far[i] - far[i - 1] || 1);
      return along({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, Math.atan2(b.y - a.y, b.x - a.x), text);
    });
    word(text, c.z, places, LAYER.fgContour);
  }
  return { under, labels };
}
