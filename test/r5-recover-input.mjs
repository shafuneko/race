import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { LAYOUT } from '../src/sim/track-core.js';
import { buildSpec } from '../src/sim/carspec.js';

const spec = buildSpec('F','RWD',null,'I6_NA','TOY_86');
const neutral = { steer:0, throttle:0, brake:0, handbrake:0, clutch:0 };
const make = (tireMode) => {
  const world = new World(spec,LAYOUT,null,{tireMode});
  world.car.auto = true;
  world.quickStart();
  for (let i = 0; i < 30; i++) world.step();
  assert.ok(world.car.speed > 40);
  return world;
};
const vector = (v) => [v.x,v.y,v.z];
const snapshot = (car) => [
  ...vector(car.pos),...vector(car.vel),...vector(car.angVel),...vector(car.q),car.q.w,
  car.rpm,car.gear,car.clutchT,car.shiftTimer,car._revTimer,
  ...car.wheels.flatMap((w) => [w.Fz,w.omega,w.fx,w.fy,w.brakeT,w.steer]),
];

for (const tireMode of ['r5','mf']) {
  const neutralWorld = make(tireMode);
  neutralWorld.recover();
  const settle = snapshot(neutralWorld.car);
  assert.equal(neutralWorld.car.gear,1);
  assert.equal(neutralWorld.car._revTimer,0);
  assert.ok(neutralWorld.car.speed < 0.02);
  assert.equal(neutralWorld.timing.invalid,true);

  for (const held of [{brake:1},{throttle:1,steer:0.9},{handbrake:1,clutch:1,steer:-0.75}]) {
    const world = make(tireMode), car = world.car, input = car.input;
    const expected = { ...neutral, ...held };
    Object.assign(input, expected);
    const before = world.t, timing = world.timing;
    world.recover();
    assert.equal(world.t,before);
    assert.equal(world.timing,timing);
    assert.equal(world.timing.invalid,true);
    assert.equal(car.input,input);
    assert.deepEqual(car.input,expected);
    assert.deepEqual(snapshot(car),settle,`${tireMode}: identical no-driver settling for ${JSON.stringify(held)}`);

    // Restored input takes effect on the next real tick, not during off-clock settling.
    world.step();
    if (held.brake === 1) {
      assert.equal(car._revTimer,0.001);
      assert.equal(car.gear,1);
      assert.ok(car.wheels[0].brakeT > 0);
    } else if (held.throttle === 1) {
      assert.ok(car.throttleEff > 0.9);
      assert.ok(Math.abs(car.wheels[0].steer) > 0.01);
    } else {
      assert.equal(car.clutchT,0);
      assert.ok(car.wheels[2].brakeT > car.wheels[0].brakeT);
    }
  }
}
console.log('PASS R5/MF recovery: identical settling under coast/brake/throttle/steer/handbrake/clutch; held controls resume on the next world tick');
