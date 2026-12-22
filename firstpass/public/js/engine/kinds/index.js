// The kinds registry (docs/design.md, Phase 2, Kinds). Each kind is one file in this folder that default-exports
// { kind, title, plural, prefix, order, fields, describe, create, validate, shape, grips, measures } and, for the page's
// commands, { typeName, snaps, transform, segments?, dragGrip?, bounds? }; listing it here is all it takes for the
// changes, the connector's tools, the Properties palette, the plan and 3D views and the downloads to offer it.
// fields.js holds the checks the kinds share and is not a kind.
//   typeName(obj)       what the CAD original calls it: 'Line', 'Polyline', '3D Polyline', 'COGO Point', 'TIN Surface'
//   snaps(obj)          the points object snap catches: [{ x, y, z, kind: 'end' | 'mid' | 'center' | 'node' | ... }]
//   transform(obj, T)   its fields moved, turned, scaled or mirrored (engine/transform.js makes T)
//   segments(obj)       its lines and arcs (curves.js segmentsOf), for offset, trim, intersections and nearest points
//   dragGrip(obj, path, P)   the fields after a grip marked virtual (a middle, a quadrant) is dragged to P
//
// A new kind: its file, one line below, tests. Its prefix (capital letters) must differ from every other kind's; ids
// are the prefix and a number (P1, L2, S1).
import point from './point.js';
import line from './line.js';
import arc from './arc.js';
import circle from './circle.js';
import text from './text.js';
import surface from './surface.js';
import alignment from './alignment.js';

export const KINDS = [point, line, arc, circle, text, surface, alignment].sort((a, b) => a.order - b.order);

/** The kind called name ('surface'), or null. */
export const kindByName = (name) => KINDS.find((k) => k.kind === name) || null;
