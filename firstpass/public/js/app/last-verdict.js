// The truck turns and the finished surface take a moment longer than the rest of a design's answer. Until they are there
// the panels show the last verdicts of those two checks, each saying that it is being worked out again, so a row does not
// blink from Pass to nothing and back at every change.
//   const verdicts = keepVerdicts();
//   verdicts.told(optionId, result) -> the result as the panels show it: itself when it is whole, or when nothing is known yet
//   verdicts.forget()
import { headlineOf } from '../engine/index.js';

export function keepVerdicts() {
  const last = new Map();
  let made = new WeakMap();   // a quick answer -> { from, told }: the same object as long as nothing is new
  return {
    told(optionId, result) {
      if (!result || !result.ok || !result.checks) return result;
      if (!result.checks.some((c) => c.late)) { last.set(optionId, result); return result; }
      const from = last.get(optionId);
      if (!from) return result;
      const got = made.get(result);
      if (got && got.from === from) return got.told;
      const checks = result.checks.map((c) => {
        const was = c.late && from.checks.find((x) => x.id === c.id);
        return was ? { ...was, explain: c.explain, fix: null, late: true } : c;
      });
      const told = { ...result, checks, headline: headlineOf(result.legs, result.geometry.landTake, checks) };
      made.set(result, { from, told });
      return told;
    },
    forget() { last.clear(); made = new WeakMap(); },
  };
}
