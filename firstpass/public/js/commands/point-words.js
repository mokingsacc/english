// The transparent point words of the CAD original's civil toolbar, typed with an apostrophe while a command waits for a
// point ("LINE", then 'BD): each asks its own questions and answers the waiting prompt with the point it works out.
//   'NE  a northing and an easting        'PN  a COGO point's number
//   'BD  a bearing and a distance         'ZD  an azimuth (clockwise from north) and a distance
//   'SO  a station along an alignment and an offset from it, to the right when it is positive
// Two are typed plain, as the CAD original takes them:   M2P  the middle of two points   FROM  an offset from a base point
// A new word: one entry here. run(ask) has number, text, point, echo, base (the last point, or null) and points (the
// drawing's objects); plain: true, it needs no apostrophe.
import { parseAngle } from './parser.js';
import { layoutOf, nearestOn, beside, parseStation, stationText } from '../engine/alignment.js';

const fin = Number.isFinite;
const DEG = Math.PI / 180;

/** The point the distance is measured from: the last one given, or one she picks now. */
async function startOf(ask) {
  if (ask.base) return ask.base;
  const p = await ask.point({ text: 'Specify starting point' });
  return p && typeof p === 'object' ? p : null;
}
const away = (from, degrees, d) => ({ x: from.x + d * Math.cos(degrees * DEG), y: from.y + d * Math.sin(degrees * DEG), ...(fin(from.z) ? { z: from.z } : {}) });

/** An angle typed as degrees, minutes and seconds, 0 to max. Asked again until it is one; null for Enter. */
async function turn(ask, text, max) {
  for (;;) {
    const t = await ask.text({ text });
    if (t === null || t === '') return null;
    const a = parseAngle(t);
    if (a !== null && a >= 0 && a <= max) return a;
    ask.echo(`Enter an angle from 0 to ${max} degrees, such as 45.5 or 45d30'15".`, 'error');
  }
}

export const POINT_WORDS = {
  NE: {
    label: 'Northing Easting',
    async run(ask) {
      const y = await ask.number({ text: 'Enter northing' });
      if (y === null) return null;
      const x = await ask.number({ text: 'Enter easting' });
      return x === null ? null : { x, y };
    },
  },
  BD: {
    label: 'Bearing Distance',
    async run(ask) {
      const from = await startOf(ask);
      if (!from) return null;
      ask.echo('Quadrants - NE = 1, SE = 2, SW = 3, NW = 4', 'note');
      const q = await ask.number({ text: 'Specify quadrant (1-4)', min: 1, max: 4 });
      if (q === null) return null;
      const b = await turn(ask, 'Specify bearing', 90);
      if (b === null) return null;
      const d = await ask.number({ text: 'Specify distance' });
      return d === null ? null : away(from, { 1: 90 - b, 2: b - 90, 3: 270 - b, 4: 90 + b }[Math.round(q)], d);
    },
  },
  ZD: {
    label: 'Azimuth Distance',
    async run(ask) {
      const from = await startOf(ask);
      if (!from) return null;
      const a = await turn(ask, 'Specify azimuth', 360);
      if (a === null) return null;
      const d = await ask.number({ text: 'Specify distance' });
      return d === null ? null : away(from, 90 - a, d);
    },
  },
  SO: {
    label: 'Station Offset',
    async run(ask) {
      const roads = (ask.points ? ask.points() : []).filter((o) => o.kind === 'alignment');
      if (!roads.length) throw new Error('There is no alignment in the drawing. CREATEALIGNMENTLAYOUT draws one.');
      let road = roads[0];
      if (roads.length > 1) {
        const p = await ask.point({ text: 'Select alignment' });
        if (!p || typeof p !== 'object') return null;
        const near = (o) => nearestOn(layoutOf(o), p).away;
        road = roads.reduce((a, b) => (near(b) < near(a) ? b : a));
        ask.echo(road.name, 'note');
      }
      const L = layoutOf(road);
      for (;;) {
        const t = await ask.text({ text: `Specify station along ${road.name}` });
        if (t === null || t === '') return null;
        const s = parseStation(t);
        if (s === null || s < L.start - 0.001 || s > L.end + 0.001) { ask.echo(`Enter a station from ${stationText(L.start)} to ${stationText(L.end)}.`, 'error'); continue; }
        const off = await ask.number({ text: 'Specify station offset', def: 0 });
        if (off === null) return null;
        const p = beside(L, Math.max(0, Math.min(L.length, s - L.start)), off);
        return { x: p.x, y: p.y };
      }
    },
  },
  PN: {
    label: 'Point Number',
    async run(ask) {
      const n = await ask.number({ text: 'Enter point number' });
      if (n === null) return null;
      const p = (ask.points ? ask.points() : []).find((o) => o.id === `P${n}`);
      if (!p) throw new Error(`Point ${n} not found.`);
      return { x: p.at.x, y: p.at.y, ...(fin(p.at.z) ? { z: p.at.z } : {}) };
    },
  },
  M2P: {
    label: 'Mid Between 2 Points', plain: true,
    async run(ask) {
      const a = await ask.point({ text: 'First point of mid' });
      const b = a && typeof a === 'object' ? await ask.point({ text: 'Second point of mid', base: a, band: 'line' }) : null;
      if (!b || typeof b !== 'object') return null;
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, ...(fin(a.z) && fin(b.z) ? { z: (a.z + b.z) / 2 } : {}) };
    },
  },
  FROM: {
    label: 'From', plain: true,
    async run(ask) {
      const a = await ask.point({ text: 'Base point' });
      const p = a && typeof a === 'object' ? await ask.point({ text: '<Offset>', base: a, band: 'line' }) : null;
      return p && typeof p === 'object' ? p : null;
    },
  },
};
POINT_WORDS.MTP = POINT_WORDS.M2P;
POINT_WORDS.FRO = POINT_WORDS.FROM;
