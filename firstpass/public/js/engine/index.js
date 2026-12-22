// The engine's public API. The page and the server import from here (and from the parameter, model and
// rules modules directly). Pure ES modules: no DOM and no Node APIs, so the same files run in the browser
// and in the Worker.

export { evaluate, headlineOf } from './evaluate.js';

export { RULES, METHOD, ruleById, resolveRules, ruleWords, ruleValue } from './rules.js';
export { PARAMS, LEG_PARAMS, ROUND_PARAMS, LEG_COUNT, paramFor, legField, paramText } from './roundabout/params.js';
export { defaultRoundabout, defaultLeg, validate, clamp, getAt, setAt } from './roundabout/model.js';
export { CHECKS, checkById, runChecks } from './checks/index.js';

export { derive } from './roundabout/derive.js';
export { listMovements, solveMovement, pathRadii } from './roundabout/fastest-path.js';
export { speedFromRadius, speedAfter, movementSpeeds, speedProfile } from './roundabout/speeds.js';
export { VEHICLES, vehicleById, vehicleLength, axlesAt, bodiesAt, steerDegrees } from './vehicles.js';
export { tireTracks, sweptEdges } from './roundabout/truck-fit.js';
export { shownTurns, turnKey, turnShape } from './roundabout/turn-shapes.js';
export { beyondRings } from './roundabout/right-of-way.js';
export { groundOf, groundAt } from './ground.js';
export { balanceElevation } from './roundabout/balance.js';
export { stoppingSightDistance, stoppingSightDistanceRaw, intersectionSightLength } from './sight.js';
export { solveBoxQP, kktResidual } from './qp.js';
export {
  flattenChain, primLength, primPoint, primTangent, arcSweep, chainLength, closedChainArea, bearingVec,
} from './geom.js';

export {
  KINDS, NAME_MAX, objectsOf, kindOf, kindList, fieldsOf, idNumber, nextId, cleanName, validateObject, objectWith, shapeOf,
  measuresOf, gripsOf, boundsOf, snapsOf, segmentsOf, typeNameOf, pathInfo, getPath, setPath,
} from './objects.js';
export { layersOf, layerOf, layerNamed, isBuiltIn, defaultLayer, colorHex, colorName, parseColor, LINETYPES, LAYER_LIMITS } from './layers.js';
export { moveBy, rotateAbout, scaleAbout, mirrorAcross, transformed } from './transform.js';
export {
  MERGE_FT, MAX_CONTOUR_LEVELS, triangulate, sample, sampler, contours, boundary, surfaceMeasures, volumeAbove,
} from './tin.js';
