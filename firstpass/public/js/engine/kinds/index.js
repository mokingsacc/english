// The kinds registry (docs/design.md, Phase 2, Kinds). Each kind is one file in this folder that default-exports
// { kind, title, plural, prefix, order, fields, describe, create, validate, shape, grips, measures }; listing it here
// is all it takes for the changes, the connector's tools, the Properties palette, the plan and 3D views and the
// downloads to offer it. fields.js holds the checks the kinds share and is not a kind.
//
// A new kind (an arc, a road line, a pad, a truck path): its file, one line below, tests. Its prefix (capital letters)
// must differ from every other kind's; ids are the prefix and a number (P1, L2, S1).
import point from './point.js';
import line from './line.js';
import surface from './surface.js';

export const KINDS = [point, line, surface].sort((a, b) => a.order - b.order);

/** The kind called name ('surface'), or null. */
export const kindByName = (name) => KINDS.find((k) => k.kind === name) || null;
