// The golden files (tests/golden/): what each writer gives for one fixed sample drawing (tests/golden/sample-drawing.mjs:
// the sample roundabout plus a point, an open 3D line, a closed flat shape and a small surface), kept in the repo and
// compared byte for byte, so a change to a writer's output by even one byte fails here until the reference is renewed
// on purpose. roundabout.dxf is the sample roundabout alone; full.dxf has every kind of object, layers of her own, layers
// turned off and truck turns. The engine's roundabout geometry feeds all three DXF files, so a change to the engine shows
// here too.
//
// To renew them on purpose (a deliberate change to a writer or to the engine): run
//   FP_GOLDEN_RENEW=1 node --test tests/engine/golden.test.mjs
// then read the change with git diff tests/golden/, check it is the one you meant, and say why in CONTRACT.md. The
// files are kept byte for byte (tests/golden/.gitattributes stops git changing their line endings).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate } from '../../public/js/engine/evaluate.js';
import { toDxf, checkDxf } from '../../public/js/engine/export/dxf.js';
import { toLandXml, checkLandXml } from '../../public/js/engine/export/landxml.js';
import { shownTurns } from '../../public/js/engine/roundabout/turn-shapes.js';
import { sampleDrawing, fullDrawing, MORE_LAYERS, LAYERS_OFF, GOLDEN_OPTS } from '../golden/sample-drawing.mjs';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'golden');
const RENEW = process.env.FP_GOLDEN_RENEW === '1';

const d = sampleDrawing();
const result = evaluate(d.option.round, d.project.rules);
const { option, ...base } = GOLDEN_OPTS;
const opts = { ...base, option };
const full = fullDrawing();
const steered = evaluate(d.option.round, d.project.rules, { objects: full.objects, trucks: true });

export const GOLDEN = [
  { file: 'roundabout.dxf', what: 'the sample roundabout alone as DXF', make: () => toDxf(result, opts), check: checkDxf },
  { file: 'sample.dxf', what: 'the sample drawing with its objects as DXF', make: () => toDxf(result, { ...opts, objects: d.objects }), check: checkDxf },
  { file: 'full.dxf', what: 'every kind of object, layers of her own, layers turned off and the truck turns on show as DXF',
    make: () => toDxf(steered, { ...opts, objects: full.objects, layers: MORE_LAYERS, off: LAYERS_OFF, trucks: shownTurns(steered) }), check: checkDxf },
  { file: 'sample.xml', what: 'the sample drawing\'s surface as LandXML', make: () => toLandXml(null, { ...opts, objects: d.objects }), check: checkLandXml },
];

/** Where two texts first differ: the line number and both lines. */
function firstDifference(a, b) {
  const la = a.split('\n'), lb = b.split('\n');
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (la[i] !== lb[i]) return `line ${i + 1}: the reference has ${JSON.stringify(la[i] ?? '(nothing)')} and the writer now gives ${JSON.stringify(lb[i] ?? '(nothing)')}`;
  }
  return 'the same lines but not the same bytes';
}

test('the sample drawing builds, so the golden files have something to hold', () => {
  assert.equal(result.ok, true, 'the sample roundabout builds');
  assert.deepEqual(d.objects.map((o) => o.id), ['P1', 'L1', 'L2', 'S1']);
});

for (const g of GOLDEN) {
  test(`golden: ${g.file} is byte for byte what the writer gives for ${g.what}`, () => {
    const now = g.make();
    assert.deepEqual(g.check(now).problems, [], `${g.file} passes its checker`);
    const file = path.join(DIR, g.file);
    if (RENEW) {
      fs.writeFileSync(file, now);
      return;
    }
    assert.ok(fs.existsSync(file), `${g.file} is missing. Make it with FP_GOLDEN_RENEW=1 node --test tests/engine/golden.test.mjs`);
    const ref = fs.readFileSync(file, 'latin1');
    if (ref !== now) {
      assert.fail(`${g.file} differs from the writer's output (${firstDifference(ref, now)}). If the change is meant, renew the reference files with FP_GOLDEN_RENEW=1 node --test tests/engine/golden.test.mjs, read git diff tests/golden/, and say why in CONTRACT.md.`);
    }
    assert.equal(Buffer.byteLength(now, 'latin1'), fs.statSync(file).size, 'the same number of bytes');
    assert.ok(!/[^\x09\x0a\x0d\x20-\x7e]/.test(now), `${g.file} is plain ASCII`);
  });
}

test('golden: the files are kept byte for byte by git, and renewing is documented', () => {
  const attrs = fs.readFileSync(path.join(DIR, '.gitattributes'), 'utf8');
  assert.match(attrs, /^\* -text$/m, 'git does not touch their line endings');
  assert.match(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8'), /FP_GOLDEN_RENEW=1 node --test tests\/engine\/golden\.test\.mjs/);
});
