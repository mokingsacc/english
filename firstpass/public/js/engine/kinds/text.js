// The text kind: words in the drawing, at a place, a height in feet and an angle, one or more lines.
//   text = { id: 'T1', kind: 'text', name: 'Text 1', at: { x, y, z }, text: 'R = 120 ft', height: 3, rotation: 0 }
// at is the left end of the first line's foot; rotation is in degrees counterclockwise from east.
import { cleanPoint, cleanNumber, cleanTextField, unknownFields, nearOf, objectOf, pointProps, r3 } from './fields.js';
import { DEG } from '../geom.js';

const AT = {
  path: 'at', label: 'Position', unit: 'ft', type: 'point', min: null, max: null,
  help: 'Where the text starts: easting, northing and elevation in feet. The elevation may be left empty.',
};
export const TEXT_MAX = 1000;   // letters
const TEXT = { path: 'text', label: 'Contents', unit: null, type: 'text', min: null, max: TEXT_MAX, help: 'The words. More than one line is fine.' };
export const HEIGHT = { path: 'height', label: 'Text height', unit: 'ft', type: 'number', min: 0.1, max: 500, default: 4, help: 'The height of a capital letter, in feet on the ground.' };
const ROTATION = { path: 'rotation', label: 'Rotation', unit: 'degrees', type: 'number', min: -360, max: 360, default: 0, help: 'Degrees counterclockwise from east.' };
export const LINE_SPACING = 5 / 3;   // from one line's foot to the next, in text heights
export const LETTER = 0.75;          // about how wide a letter is, in text heights

const SIGNS = { d: '\u00b0', c: '\u00d8', p: '\u00b1' };
/** The codes the CAD original turns into signs as they are typed: %%d degrees, %%c diameter, %%p plus or minus; the ones that underline go. */
const signs = (s) => s.replace(/%%([cdpuok])/gi, (m, c) => SIGNS[c.toLowerCase()] ?? '');

const turn = (d) => { const a = Math.round((((d % 360) + 360) % 360) * 1e6) / 1e6; return a >= 360 ? 0 : a; };

/** Words as a shape draws them ({ x, y, z, lines, height, rotation }) with the four corners of their box, turned with them. */
export function placedText(t) {
  const w = Math.max(...t.lines.map((l) => l.length)) * LETTER * t.height, down = (t.lines.length - 1) * LINE_SPACING * t.height;
  const c = Math.cos(t.rotation * DEG), s = Math.sin(t.rotation * DEG);
  return { ...t, box: [[0, -down], [w, -down], [w, t.height], [0, t.height]].map(([x, y]) => ({ x: t.x + x * c - y * s, y: t.y + x * s + y * c, z: t.z })) };
}
const drawn = (obj) => placedText({ x: obj.at.x, y: obj.at.y, z: obj.at.z, lines: obj.text.split('\n'), height: obj.height, rotation: obj.rotation });

const kind = {
  kind: 'text',
  title: 'Text',
  plural: 'text',
  prefix: 'T',
  order: 25,
  fields: [AT, TEXT, HEIGHT, ROTATION],
  describe: 'Words in the drawing: at (x, y, z or null) where they start, text, height in feet, and rotation in degrees counterclockwise from east.',
  typeName: (obj) => (obj.text.includes('\n') ? 'MText' : 'Text'),

  create(partial = {}, ctx = {}) {
    const p = objectOf(partial);
    const near = nearOf(ctx);
    return { at: p.at === undefined ? { x: near.x, y: near.y, z: null } : p.at, text: p.text === undefined ? 'Text' : p.text,
      height: p.height === undefined ? HEIGHT.default : p.height, rotation: p.rotation === undefined ? ROTATION.default : p.rotation };
  },

  validate(raw) {
    try {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: null, problems: ['There is no text to check.'] };
      const extra = unknownFields(raw, kind);
      if (extra) return { ok: false, value: null, problems: [extra] };
      const at = cleanPoint(raw.at, 'the text');
      const t = cleanTextField(typeof raw.text === 'string' ? signs(raw.text) : raw.text, TEXT, 'the text');
      const h = cleanNumber(raw.height, HEIGHT, 'the text'), r = cleanNumber(raw.rotation, ROTATION, 'the text');
      const problems = [...at.problems, ...t.problems, ...h.problems, ...r.problems];
      return problems.length ? { ok: false, value: null, problems }
        : { ok: true, value: { at: at.value, text: t.value, height: h.value, rotation: turn(r.value) }, problems: [] };
    } catch {
      return { ok: false, value: null, problems: ['That text cannot be read.'] };
    }
  },

  shape: (obj) => ({ paths: [], points: [], mesh: null, contours: [], texts: [drawn(obj)] }),

  grips: (obj) => [{ path: 'at', x: obj.at.x, y: obj.at.y, z: obj.at.z }],
  snaps: (obj) => [{ x: obj.at.x, y: obj.at.y, z: obj.at.z, kind: 'insert' }],
  bounds: (obj) => drawn(obj).box,
  /** Text stays readable in a mirror, as the CAD original keeps it. */
  transform: (obj, T) => ({ at: T.point(obj.at), height: r3(obj.height * T.scale), rotation: T.flip ? obj.rotation : turn(T.angle(obj.rotation)) }),

  props: (obj) => [
    { cat: 'Text', label: 'Contents', value: obj.text, path: 'text', type: 'lines' },
    { cat: 'Text', label: obj.text.includes('\n') ? 'Text height' : 'Height', value: obj.height, path: 'height', type: 'number', min: 0 },
    { cat: 'Text', label: 'Rotation', value: obj.rotation, path: 'rotation', type: 'number', unit: 'degrees' },
    ...pointProps('Geometry', 'Position', 'at', obj.at),
  ],
  measures(obj) {
    return [
      { id: 'height', label: 'Text height', value: obj.height, unit: 'ft' },
      { id: 'rotation', label: 'Rotation', value: obj.rotation, unit: 'degrees' },
    ];
  },
};

export default kind;
