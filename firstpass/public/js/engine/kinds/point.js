// The point kind: one position with an optional elevation and description, such as a spot elevation or a survey shot
// (docs/design.md, Phase 2). Its number, as the CAD original counts points, is the number of its id (P12 is point 12).
//   point = { id: 'P1', kind: 'point', name: 'Point 1', at: { x, y, z }, description?: 'EP' }   z in ft, null for none
import { cleanPoint, cleanTextField, unknownFields, nearOf, objectOf, pointProps, ft } from './fields.js';

const AT = {
  path: 'at', label: 'Position', unit: 'ft', type: 'point', min: null, max: null,
  help: 'Easting, northing and elevation in feet. The elevation may be left empty.',
};
const DESCRIPTION = {
  path: 'description', label: 'Description', unit: null, type: 'text', min: null, max: 80, optional: true,
  help: 'The raw description, such as EP or TOC, shown beside the point.',
};

/** Its point number: the number of its id. */
const numberOf = (obj) => { const m = /(\d+)$/.exec(String(obj.id || '')); return m ? m[1] : ''; };

const kind = {
  kind: 'point',
  title: 'Point',
  plural: 'points',
  prefix: 'P',
  order: 10,
  fields: [AT, DESCRIPTION],
  describe: 'A single point, such as a spot elevation or a survey shot. Give at with x (easting), y (northing) and z '
    + '(elevation), all in feet; z may be null. description is optional, such as EP or TOC.',
  typeName: () => 'COGO Point',

  create(partial = {}, ctx = {}) {
    const p = objectOf(partial);
    const near = nearOf(ctx);
    return { at: p.at === undefined ? { x: near.x, y: near.y, z: null } : p.at, ...(p.description ? { description: p.description } : {}) };
  },

  validate(raw) {
    try {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: null, problems: ['There is no point to check.'] };
      const extra = unknownFields(raw, kind);
      if (extra) return { ok: false, value: null, problems: [extra] };
      if (raw.at === undefined) return { ok: false, value: null, problems: ['Give the point its position: at, with x, y and z in feet.'] };
      const at = cleanPoint(raw.at, 'the point');
      const none = raw.description === undefined || raw.description === null || raw.description === '';
      const d = none ? { value: null, problems: [] } : cleanTextField(raw.description, DESCRIPTION, 'the point');
      const problems = [...at.problems, ...d.problems];
      return problems.length ? { ok: false, value: null, problems }
        : { ok: true, value: { at: at.value, ...(d.value ? { description: d.value.replace(/\n/g, ' ') } : {}) }, problems: [] };
    } catch {
      return { ok: false, value: null, problems: ['That point cannot be read.'] };
    }
  },

  shape(obj) {
    const at = obj.at;
    return { paths: [], points: [{ x: at.x, y: at.y, z: at.z, label: at.z === null ? '' : ft(at.z), number: numberOf(obj), description: obj.description || '' }], mesh: null, contours: [] };
  },

  grips(obj) {
    return [{ path: 'at', x: obj.at.x, y: obj.at.y, z: obj.at.z }];
  },
  snaps: (obj) => [{ x: obj.at.x, y: obj.at.y, z: obj.at.z, kind: 'node' }],
  transform: (obj, T) => ({ at: T.point(obj.at) }),

  props: (obj) => [
    { cat: 'Information', label: 'Point Number', value: numberOf(obj) },
    ...pointProps('Information', '', 'at', obj.at, { names: ['Easting', 'Northing', 'Point Elevation'] }),
    { cat: 'Information', label: 'Raw Description', value: obj.description || '', path: 'description', type: 'text', empty: true },
  ],
  measures(obj) {
    return [
      { id: 'easting', label: 'Easting', value: obj.at.x, unit: 'ft' },
      { id: 'northing', label: 'Northing', value: obj.at.y, unit: 'ft' },
      { id: 'level', label: 'Elevation', value: obj.at.z, unit: 'ft' },
    ];
  },
};

export default kind;
