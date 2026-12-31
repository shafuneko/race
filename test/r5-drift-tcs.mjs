// TC D must not touch a drift the driver is holding: no engine cut and no wheel brake while the angle is held, through
// a change of direction, or on the way out of the corner. It still tidies a standing start.
import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';
import { r5RackMode, resolveLaunchContext } from '../src/game/launch-data.js';
import { buildSpec } from '../src/sim/carspec.js';
import { DRIVING_DEFAULTS, applyDrivingStyle, configureDriving } from '../src/sim/control/driving-style.js';
import { World, DT } from '../src/sim/world.js';

const DEG = Math.PI / 180;
const pad = {
  layout: { spawnS: 1000, startS: 0, sectors: [] }, length: 1e6, hw: [1e6],
  poseAt: (s) => ({ x: 0, y: 0, z: s, yaw: 0, i: 0 }),
  project: (x, z, h, o) => Object.assign(o, { i: 0, d: x, s: z }),
  query: (x, z, h, o) => Object.assign(o, { i: 0, y: 0, nx: 0, ny: 1, nz: 0, mu: 1, drag: 0, type: 0, d: x, s: z, bump: 0 }),
};

function setup(id, speed, tc) {
  const world = new World(buildSpec('F', 'RWD', null, 'I6_NA', id), null, pad, { tireMode: 'r5' });
  const car = world.car, controls = new Controls();
  controls.device = 'gamepad';
  controls.settings = { ...DRIVING_DEFAULTS, style: 'drift', driftRack: r5RackMode(resolveLaunchContext('')) };
  applyDrivingStyle(controls.settings);
  if (tc) Object.assign(controls.settings, { style: 'custom', tc });
  configureDriving(car, controls.settings);
  if (speed) {
    car.vel.copy(car.fwd).scale(speed);
    car.prevVel.copy(car.vel); car.q.irotate(car.vel, car.vLocal); car.speed = speed;
    for (const w of car.wheels) { w.omega = speed / w.Rl; w.prevHv.copy(car.vel); }
    for (car.gear = car.spec.gears.length; car.gear > 1 && speed / car.spec.wheelRadius * car.gearRatio() * 30 / Math.PI < 4500;) car.gear--;
    car.engineW = car.inputShaft() * car.gearRatio();
  }
  return { world, car, controls };
}

function drift(id, side) {
  const { world, car, controls } = setup(id, 20), limit = car.tireR.kPeak * 5, seen = { slip: 0, first: 0, second: 0, angle: 0 };
  // steer for 28 deg of angle in a turn to the given side; the assist adds the countersteer
  const hold = (turn, beta) => Math.max(-1, Math.min(1, turn * (28 + beta * turn) / 15));
  for (let i = 0; i < 4700; i++) {
    const t = i * DT, beta = Math.atan2(car.vLocal.x, car.vLocal.z) / DEG;
    const [steer, throttle, handbrake] = t < .3 ? [0, .5, 0] : t < .75 ? [side, 0, 1] : t < 2.2 ? [hold(side, beta), 1, 0]
      : t < 2.6 ? [-side, 0, 0] : t < 4.2 ? [hold(-side, beta), 1, 0] : [0, 1, 0];
    Object.assign(controls.raw, { steer, throttle, brake: 0, handbrake });
    controls.apply(car, DT);
    world.step();
    if (t < .9) continue;
    const brake = Math.max(...car.wheels.map((w) => w.tcB));
    assert.equal(car._tcCut, 0, `${id} ${side} engine cut at ${t.toFixed(3)} s, angle ${beta.toFixed(1)}`);
    assert.equal(brake, 0, `${id} ${side} wheel brake at ${t.toFixed(3)} s, angle ${beta.toFixed(1)}`);
    seen.slip = Math.max(seen.slip, car.wheels[2].kappa / limit, car.wheels[3].kappa / limit);
    if (t < 2.2) seen.first = Math.max(seen.first, -beta * side); else seen.second = Math.max(seen.second, beta * side);
    seen.angle = Math.max(seen.angle, Math.abs(beta));
  }
  assert.ok(seen.first > 20 && seen.second > 20 && seen.angle < 50, `${id} ${side} drifted both ways: ${JSON.stringify(seen)}`);
  assert.ok(seen.slip > 1, `${id} ${side} span its wheels past the limit that used to cut the engine: ${JSON.stringify(seen)}`);
  return seen;
}

// A straight launch never drifts, so TC D has to match SPORT there exactly, cut included.
function launch(tc) {
  const { world, car, controls } = setup('NIS_S15', 0, tc);
  let cut = 0, slip = 0;
  for (let i = 0; i < 2500; i++) {
    Object.assign(controls.raw, { steer: 0, throttle: 1, brake: 0, handbrake: 0 });
    controls.apply(car, DT);
    world.step();
    cut = Math.max(cut, car._tcCut);
    if (car.speed > 2) slip = Math.max(slip, car.wheels[2].kappa, car.wheels[3].kappa);
  }
  return { z: car.pos.z, rpm: car.rpm, cut, slip };
}

for (const id of ['NIS_S15', 'TOY_86', 'MCL_720S']) for (const side of [1, -1]) {
  const s = drift(id, side);
  console.log(id, side > 0 ? 'left' : 'right', `angle ${s.first.toFixed(0)} / ${s.second.toFixed(0)} deg, slip ${s.slip.toFixed(2)} x the old limit`);
}
const start = launch('drift');
assert.deepEqual(start, launch('sport'));
assert.ok(start.cut > .5 && start.slip < .3, JSON.stringify(start));
console.log('PASS TC D leaves held drifts, changes of direction and corner exits alone');
