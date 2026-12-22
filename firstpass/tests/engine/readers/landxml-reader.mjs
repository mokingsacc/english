// An independent LandXML reader for the tests, written apart from the writer and its checker
// (public/js/engine/export/landxml.js) and sharing no code with them: it builds an element tree from the text with one
// tokenising pattern (tags, attributes in double or single quotes, text, comments, the declaration), decodes the five
// named entities and character references itself, and then reads the parts of LandXML 1.2 First Pass writes: the root's
// namespace, version, date and time; Units; CoordinateSystem; Project; Application; and each Surface's Definition with its
// Pnts (id, then northing easting elevation) and Faces (three point ids). It throws on a malformed file.
//
//   readLandXml(text) -> { declaration, root: element, ns, version, date, time, units: attrs, unitSystem,
//                          coordinateSystem: attrs, project: attrs, application: attrs,
//                          surfaces: [{ name, desc, surfType, definition: attrs, points: Map(id -> { northing, easting,
//                          elevation }), ids: [id in file order], faces: [[a, b, c]] }] }
//   element: { name, attrs, children: [element], text }

const TOKEN = /<\?([\s\S]*?)\?>|<!--([\s\S]*?)-->|<\/([A-Za-z_][\w.:-]*)\s*>|<([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/gy;
const ATTR = /([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function decode(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
    if (named === undefined) throw new Error(`an unknown entity &${e};`);
    return named;
  });
}

function parse(text) {
  TOKEN.lastIndex = 0;
  let declaration = null;
  const top = { name: '#document', attrs: {}, children: [], text: '' };
  const stack = [top];
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(text);
    if (!m) throw new Error(`cannot read the XML at character ${at}: "${text.slice(at, at + 40)}"`);
    const [, pi, , close, open, attrText, selfClose, chars] = m;
    const parent = stack[stack.length - 1];
    if (pi !== undefined) { if (at === 0 && pi.startsWith('xml')) declaration = pi; continue; }
    if (m[2] !== undefined) continue;
    if (close !== undefined) {
      if (parent.name !== close) throw new Error(`</${close}> closes <${parent.name}>`);
      stack.pop();
      continue;
    }
    if (open !== undefined) {
      const attrs = {};
      for (const a of attrText.matchAll(ATTR)) {
        if (a[1] in attrs) throw new Error(`the attribute ${a[1]} twice on <${open}>`);
        attrs[a[1]] = decode(a[2] ?? a[3]);
      }
      const el = { name: open, attrs, children: [], text: '' };
      parent.children.push(el);
      if (!selfClose) stack.push(el);
      continue;
    }
    if (chars !== undefined) {
      if (stack.length === 1) { if (chars.trim()) throw new Error('text outside the root'); continue; }
      parent.text += decode(chars);
    }
  }
  if (stack.length !== 1) throw new Error(`<${stack[stack.length - 1].name}> is not closed`);
  const roots = top.children;
  if (roots.length !== 1) throw new Error(`${roots.length} root elements`);
  return { declaration, root: roots[0] };
}

const child = (el, name) => (el ? el.children.find((c) => c.name === name) || null : null);
const children = (el, name) => (el ? el.children.filter((c) => c.name === name) : []);

/** Reads a LandXML text. See the head of this file. */
export function readLandXml(text) {
  const { declaration, root } = parse(String(text));
  if (root.name !== 'LandXML') throw new Error(`the root is <${root.name}>`);
  const unitsEl = child(root, 'Units');
  const unitEl = unitsEl ? unitsEl.children[0] : null;
  const surfaces = [];
  for (const s of children(child(root, 'Surfaces'), 'Surface')) {
    const def = child(s, 'Definition');
    const points = new Map();
    const ids = [];
    for (const p of children(child(def, 'Pnts'), 'P')) {
      const id = Number(p.attrs.id);
      const v = p.text.trim().split(/\s+/).map(Number);
      if (v.length !== 3 || v.some((x) => !Number.isFinite(x))) throw new Error(`point ${p.attrs.id} is not three numbers: "${p.text}"`);
      if (points.has(id)) throw new Error(`point ${id} twice`);
      points.set(id, { northing: v[0], easting: v[1], elevation: v[2] });
      ids.push(id);
    }
    const faces = children(child(def, 'Faces'), 'F').map((f) => {
      const v = f.text.trim().split(/\s+/).map(Number);
      if (v.length !== 3 || v.some((x) => !Number.isInteger(x))) throw new Error(`a face is not three ids: "${f.text}"`);
      return v;
    });
    surfaces.push({ name: s.attrs.name, desc: s.attrs.desc, surfType: def ? def.attrs.surfType : null, definition: def ? def.attrs : {}, points, ids, faces });
  }
  return {
    declaration,
    root,
    ns: root.attrs.xmlns,
    version: root.attrs.version,
    date: root.attrs.date,
    time: root.attrs.time,
    unitSystem: unitEl ? unitEl.name : null,
    units: unitEl ? unitEl.attrs : null,
    coordinateSystem: (child(root, 'CoordinateSystem') || {}).attrs || null,
    project: (child(root, 'Project') || {}).attrs || null,
    application: (child(root, 'Application') || {}).attrs || null,
    surfaces,
  };
}
