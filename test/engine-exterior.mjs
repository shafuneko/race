import assert from 'node:assert/strict';
import { exteriorPressureGain, exteriorSourceGains, hasExteriorSources } from '../src/game/enginesound/exterior.js';
import { CAMP } from '../src/game/camera/presets.js';
import { buildSpec } from '../src/sim/carspec.js';

const close = (a, b, e = 1e-12) => assert.ok(Math.abs(a-b) < e, `${a} != ${b}`);
const spec = id => buildSpec('F', 'RWD', null, 'I6_NA', id);
const rear = { x: 0, y: CAMP.WIDE.h, z: -CAMP.WIDE.dist };
const front = { x: 0, y: 0.02, z: 2.3 };
const at = (id, xyz) => exteriorSourceGains(spec(id), xyz, CAMP.WIDE);
assert.equal(exteriorPressureGain(NaN, 5), 1);
assert.equal(exteriorPressureGain(-1, 5), 1);
assert.equal(exteriorPressureGain(5, 5), 1);
assert.equal(exteriorPressureGain(0, 5), 1); // refuse unmeasured near gain
close(exteriorPressureGain(40, 20), 0.5, 0.001);
assert.equal(hasExteriorSources(spec('NIS_S15')), false);
assert.equal(at('NIS_S15', front), null);
assert.equal(at('KAZE_GT', front), null);
assert.equal(exteriorSourceGains({...spec('TOY_86'),sound:'F4_EJ'}, front, CAMP.WIDE),null);
assert.equal(exteriorSourceGains({...spec('MCL_720S'),dims:undefined}, front, CAMP.WIDE),null);
assert.equal(exteriorSourceGains(spec('TOY_86'), { ...front, x: NaN }, CAMP.WIDE), null);
for (const id of ['TOY_86', 'MCL_720S']) {
  assert.equal(at(id, rear).tail, 1); // no twin-tip duplication at the reference
  assert.equal(at(id, rear).induction, 1);
  assert.equal(at(id, { ...front, x: 2 }).tail, at(id, { ...front, x: -2 }).tail);
  assert.equal(at(id, { ...front, x: 2 }).induction, at(id, { ...front, x: -2 }).induction);
  const v = at(id, front);
  assert.ok(v.tail < .65);
  if (id === 'TOY_86') assert.equal(v.induction, 1, 'do not boost the unmeasured near inlet');
  assert.ok(at(id,{...front,z:8}).induction < v.induction, 'both bands attenuate farther away');
  let prev = at(id, {x: .2,y: .02,z: -8});
  for (let i = 1; i <= 1200; ++i) {
    const next = at(id, {x: .2,y: .02,z: -8 + i * .01});
    assert.ok(Math.abs(next.induction - prev.induction) < .08);
    assert.ok(Math.abs(next.tail - prev.tail) < .08);
    assert.ok(next.tail <= 1 && next.induction <= 1);
    assert.equal(next.inletReference, prev.inletReference);
    prev = next;
  }
  console.log(id, 'nominal front pressure gains', JSON.stringify(v));
}
console.log('PASS exterior geometry: scope, near-field bound, WIDE reference, continuity & lateral symmetry');
