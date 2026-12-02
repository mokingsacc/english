// The point kind: one position with an optional level, such as a spot level or a survey shot (docs/design.md, Phase 2).
//   point = { id: 'P1', kind: 'point', name: 'Point 1', at: { x, y, z } }   z in ft, null when it has no level
import { cleanPoint, unknownFields, nearOf, objectOf, ft } from './fields.js';

const AT = {
  path: 'at', label: 'Position', unit: 'ft', type: 'point', min: null, max: null,
  help: 'Easting, northing and level in feet. The level may be left empty.',
};

const kind = {
  kind: 'point',
  title: 'Point',
  plural: 'points',
  prefix: 'P',
  order: 10,
  fields: [AT],
  describe: 'A single point, such as a spot level or a survey shot. Give at with x (easting), y (northing) and z (level), '
    + 'all in feet; z may be null for a point with no level.',

  create(partial = {}, ctx = {}) {
    const p = objectOf(partial);
    const near = nearOf(ctx);
    return { at: p.at === undefined ? { x: near.x, y: near.y, z: null } : p.at };
  },

  validate(raw) {
    try {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: null, problems: ['There is no point to check.'] };
      const extra = unknownFields(raw, kind);
      if (extra) return { ok: false, value: null, problems: [extra] };
      if (raw.at === undefined) return { ok: false, value: null, problems: ['Give the point its position: at, with x, y and z in feet.'] };
      const at = cleanPoint(raw.at, 'the point');
      return at.problems.length ? { ok: false, value: null, problems: at.problems } : { ok: true, value: { at: at.value }, problems: [] };
    } catch {
      return { ok: false, value: null, problems: ['That point cannot be read.'] };
    }
  },

  shape(obj) {
    const at = obj.at;
    return { paths: [], points: [{ x: at.x, y: at.y, z: at.z, label: at.z === null ? '' : ft(at.z) }], mesh: null, contours: [] };
  },

  grips(obj) {
    return [{ path: 'at', x: obj.at.x, y: obj.at.y, z: obj.at.z }];
  },

  measures(obj) {
    return [
      { id: 'easting', label: 'Easting', value: obj.at.x, unit: 'ft' },
      { id: 'northing', label: 'Northing', value: obj.at.y, unit: 'ft' },
      { id: 'level', label: 'Level', value: obj.at.z, unit: 'ft' },
    ];
  },
};

export default kind;
