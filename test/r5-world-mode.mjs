// Off-repo acceptance artifact for the future World-scoped tyre mode.
// Run from the repository root: node test/r5-world-mode.mjs
import assert from 'node:assert/strict';
import { World, DT } from '../src/sim/world.js';
import { Car } from '../src/sim/car.js';
import { AIDriver } from '../src/sim/ai.js';
import { buildSpec } from '../src/sim/carspec.js';
import { V3 } from '../src/sim/dmath.js';
import { setOffTrack } from '../src/sim/track-core.js';
import SUGO from '../src/data/courses/sugo.json' with { type: 'json' };

const spec = (id) => buildSpec('F', 'RWD', null, 'I6_NA', id);
const own = (c) => Object.hasOwn(c, 'previewTire');
const brushes = (c) => c.wheels.map((w) => w._previewBrush);
const assertMF = (c) => {
  assert.equal(own(c), false);
  assert.equal(c.previewTire, undefined);
  assert.ok(brushes(c).every((b) => b === undefined));
};
const assertR5 = (c) => {
  assert.deepEqual(Object.getOwnPropertyDescriptor(c, 'previewTire'), {
    value: 'r5', writable: false, enumerable: true, configurable: false,
  });
};
const v = (a) => [a.x, a.y, a.z];
const witness = (c) => [
  ...v(c.pos), ...v(c.vel), ...v(c.angVel), c.q.x, c.q.y, c.q.z, c.q.w,
  c.controlEpoch, c.gear, c.engineW,
  ...c.wheels.flatMap((w) => [w.Fz, w.fx, w.fy, w.omega, w.kappa, w.s, w.sv]),
];

function playerWarm(opts) {
  const trace = [];
  const selected = opts?.tireMode === 'r5';
  const baseStep = Car.prototype.step;
  Car.prototype.step = function (dt) {
    if (selected) assertR5(this); else assertMF(this);
    if (trace.length === 0) assert.ok(brushes(this).every((b) => b === undefined));
    const out = baseStep.call(this, dt);
    if (selected) assert.ok(brushes(this).every(Boolean)); else assertMF(this);
    trace.push(witness(this));
    return out;
  };
  try {
    const carSpec = spec('TOY_86');
    const world = opts === undefined
      ? new World(carSpec, SUGO)
      : new World(carSpec, SUGO, undefined, opts);
    assert.ok(trace.length > 0, 'native constructor must have settled the player');
    return { world, trace };
  } finally {
    Car.prototype.step = baseStep;
  }
}

function addObservedCPU(world, check) {
  let attaches = 0;
  class ObservedAI extends AIDriver {
    attach(opponent, owningWorld) {
      assert.equal(owningWorld, world);
      check(opponent.car);
      assert.ok(brushes(opponent.car).every((b) => b === undefined));
      attaches++;
      return super.attach(opponent, owningWorld);
    }
  }
  const o = world.addOpp(spec('NIS_S15'), new ObservedAI({ seed: 31 }));
  assert.equal(attaches, 1);
  return o;
}

function resetAndStepAtSpawn(world, car, d) {
  const p = world.track.poseAt(SUGO.spawnS - 10, d);
  car.reset(new V3(p.x, p.y + 0.5, p.z), p.yaw);
  for (const w of car.wheels) w.hint.i = p.i;
  assertR5(car);
  assert.ok(brushes(car).every((b) => b === undefined));
  car.step(DT); // one native step after reset; no race/trajectory is required
  const created = brushes(car);
  assert.ok(created.every(Boolean));
  assert.equal(new Set(created).size, car.wheels.length);
  return created;
}

setOffTrack('real');
const omitted = playerWarm(undefined);
const explicitMF = playerWarm({ tireMode: 'mf' });
assert.deepEqual(omitted.trace, explicitMF.trace);
assertMF(omitted.world.car);
assertMF(explicitMF.world.car);
addObservedCPU(omitted.world, assertMF);

const opts = { tireMode: 'r5' };
const { world: selected } = playerWarm(opts);
assertR5(selected.car);
const originalPlayer = brushes(selected.car);
assert.equal(new Set(originalPlayer).size, 4);
assert.equal(Reflect.set(selected.car, 'previewTire', 'mf'), false);
opts.tireMode = 'mf'; // the caller's object is no longer the World's source of truth

const rival = addObservedCPU(selected, assertR5);
assertR5(rival.car);
const originalCPU = resetAndStepAtSpawn(selected, rival.car, 1.5);
const freshPlayer = resetAndStepAtSpawn(selected, selected.car, 0);
assert.equal(new Set([...originalPlayer, ...originalCPU, ...freshPlayer]).size, 12);
selected.clearOpps();
const replacement = addObservedCPU(selected, assertR5);
assert.notEqual(replacement.car, rival.car);
const freshCPU = resetAndStepAtSpawn(selected, replacement.car, 1.5);
assert.equal(new Set([...originalPlayer, ...originalCPU, ...freshPlayer, ...freshCPU]).size, 16);

assert.throws(() => new World(spec('TOY_86'), SUGO, undefined, { tireMode: 'legacy' }), /tireMode/);
assert.throws(() => new World(spec('TOY_86'), SUGO, undefined, { tireMode: null }), /tireMode/);
assert.throws(() => new World(spec('TOY_86'), SUGO, undefined, 'r5'), /options/);

console.log('PASS World tyre mode: native MF compatibility, early R5 in player and CPU, isolated fresh caches');
