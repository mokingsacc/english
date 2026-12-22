// A picture of the plan for the chat to look at: the drawing as it prints (engine/export/svg.js), north up, at a true scale, with
// the truck turns drawn when they are asked for. The page turns the SVG into a PNG (app/asks.js), which takes its own window.
//   args: { option, show: 'roundabout' | 'all' | a leg's or an object's id, box?: [x0, y0, x1, y1], trucks? }
//   -> { svg, px: { w, h }, scale: feet to an inch of the picture, box: { x0, y0, x1, y1 } }
import { evaluate, objectsOf, boundsOf, shownTurns } from '../../engine/index.js';
import { planSvg, planBox } from '../../engine/export/svg.js';
import { indexOf } from '../model-index.js';
import { linesOf } from '../evaluator.js';
import { OFF_AT_FIRST, TRUCK_LAYERS } from '../../draw/layer-view.js';

const WIDE = 10, HIGH = 7.5, PX = 140, ROOM = 0.06;   // inches and dots an inch; the part of the picture left free round what is shown

export function picture({ project, args }) {
  const o = project.options.find((x) => x.id === args.option);
  if (!o) throw new Error(`There is no option ${args.option} in this project now.`);
  const objects = objectsOf(project), result = evaluate(o.round, project.rules || {}, { objects: linesOf(project), trucks: args.trucks ? true : 'later', grading: 'later' });
  if (!result.ok) throw new Error(`The shape cannot be built, so there is no picture of it. ${result.problems.join(' ')}`);
  const trucks = args.trucks ? shownTurns(result) : null, box = boxOf(args, result, objects, trucks);
  const w = Math.max(20, box.x1 - box.x0), h = Math.max(15, box.y1 - box.y0), scale = Math.max(w / WIDE, h / HIGH) / (1 - 2 * ROOM), center = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
  const off = args.trucks ? OFF_AT_FIRST.filter((n) => !TRUCK_LAYERS.includes(n)) : OFF_AT_FIRST;
  const svg = planSvg(result, { width: WIDE, height: HIGH, center, scale, objects, layers: project.layers || [], trucks, off, labels: args.trucks ? [] : null });
  const half = { x: (WIDE * scale) / 2, y: (HIGH * scale) / 2 }, r = Math.round;
  return { svg, px: { w: WIDE * PX, h: HIGH * PX }, scale: r(scale * 10) / 10, box: { x0: r(center.x - half.x), y0: r(center.y - half.y), x1: r(center.x + half.x), y1: r(center.y + half.y) } };
}

function boxOf({ box, show = 'roundabout' }, result, objects, trucks) {
  if (box) return { x0: Math.min(box[0], box[2]), y0: Math.min(box[1], box[3]), x1: Math.max(box[0], box[2]), y1: Math.max(box[1], box[3]) };
  if (show === 'all') return planBox(result, objects, trucks);
  const ix = indexOf(result);
  if (show === 'roundabout') return ix.firstView;
  const leg = result.legs.find((l) => l.id === show), b = leg ? null : boundsOf(objects.find((x) => x.id === show) || null);
  if (leg) return ix.legBox(leg.id);
  if (!b) throw new Error(`There is no leg or object "${show}" to show.`);
  const near = b.maxX - b.minX < 20 && b.maxY - b.minY < 20 ? 50 : 0;     // a point has no size of its own
  return { x0: b.minX - near, y0: b.minY - near, x1: b.maxX + near, y1: b.maxY + near };
}
