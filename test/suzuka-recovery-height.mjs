import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { LAYOUTS } from '../src/sim/track.js';
import { buildSpec } from '../src/sim/carspec.js';

// Suzuka's bridge and underpass overlap in plan but are over 7 m apart vertically.
const spec = buildSpec('F', 'RWD', null, 'I6_NA', 'TOY_86');
const approaches = [
  ['bridge', 3, 3, 18],
  ['underpass', 3415, -3, 3442],
];

function checkGrounded(world, station, name) {
  const { car, track } = world;
  const { x, y, z } = car.pos;
  const q = track.query(x, z, { i: Math.floor(station / track.ds) }, {});
  const clearance = y - q.y;
  assert.ok(Math.abs(q.s - station) < 0.25, name + ': moved away from the recovery point');
  assert.ok(clearance > 0.25 && clearance < 0.65, name + ': CG height relative to its own road = ' + clearance);
  assert.ok(car.wheels.every(w => w.Fz > 100), name + ': all four tires should have settled on the road');
  assert.ok(car.vel.len() < 0.5, name + ': still moving after settling');
  console.log(name, 'CG relative to road:', clearance.toFixed(3), 'm');
}

for (const tireMode of ['mf', 'r5']) {
  for (const [name, start, d, station] of approaches) {
    const world = new World(spec, LAYOUTS.suzuka, null, { tireMode });
    world.respawn(start, d);
    const { car } = world, speed = 16;
    car.vel.copy(car.fwd).scale(speed);
    car.gear = 2;
    car.engineW = speed / car.spec.wheelRadius * car.gearRatio(2);
    for (const w of car.wheels) { w.omega = speed / w.Rl; w.prevHv.copy(car.vel); }
    // Roll onto the crossing from a point whose road is unambiguous.
    for (let n = 0; n < 2000; n++) {
      world.step();
      if (world.s >= station) break;
    }
    assert.ok(Math.abs(world.s - station) < 0.02);
    assert.ok(car.wheels.every(w => w.Fz > 100));
    const clock = world.t;
    world.recover();
    checkGrounded(world, station, tireMode + ' recover ' + name);
    assert.equal(world.t, clock);
    assert.equal(world.timing.invalid, true);

    world.respawn(station, d);
    checkGrounded(world, station, tireMode + ' spawn ' + name);
  }
}
