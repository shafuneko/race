import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Controls } from '../src/game/input.js';
import { driftEarlyReturnDamping, driftReturnDamping } from '../src/assist/drift-return.js';
import { limitSteering } from '../src/assist/steering-limits.js';
import { World, DT } from '../src/sim/world.js';
import { buildSpec } from '../src/sim/carspec.js';
import { setTractionMode } from '../src/sim/control/traction-mode.js';

const RAD = Math.PI / 180;
const raw = { steer: 0, throttle: .38, brake: 0, handbrake: 0 };
const model = (side) => ({
  previewTire: 'r5', vLocal: { z: 26 }, input: { ...raw },
  _angVelLocalY: () => side, wheels: [{ contact: true, Fz: 2600 }, { contact: true, Fz: 3800 }],
});
const damping = (car, input = raw, beta = 10 * RAD, betaRate = -1) =>
  driftEarlyReturnDamping(car, input, input.steer, beta, betaRate);
const live = damping(model(1));
assert.ok(live < 0 && live >= -8 * RAD);
assert.equal(damping(model(-1), raw, -10 * RAD, 1), -live);
assert.equal(damping(model(1), raw, 10 * RAD, 0), 0, 'steady drift');
assert.equal(damping(model(1), raw, -10 * RAD, -1), 0, 'initial yaw away from return');
assert.equal(damping(model(1), raw, 0, -1), 0, 'fades before reversing sides');
for (const [key,value] of Object.entries({ steer: .8, throttle: .8, brake: .16, handbrake: 1 })) {
  assert.equal(damping(model(1), { ...raw, [key]: value }), 0);
}
for (const change of [
  c => { c.previewTire = 'mf'; }, c => { c.vLocal.z = 10; },
  c => { c.wallHit = 1; }, c => { c.wheels[0].contact = false; },
]) {
  const c = model(1);
  change(c);
  assert.equal(damping(c), 0);
}

function flat(mu) {
  return {
    layout: { spawnS: 1000, startS: 0, sectors: [] }, length: 50000, hw: [1e5],
    poseAt: s => ({ x: 0, y: 0, z: s, yaw: 0, i: 0 }),
    project: (x, z, h, o) => Object.assign(o, { i: 0, d: x, s: z }),
    query: (x, z, h, o) => Object.assign(o, { i: 0, y: 0, nx: 0, ny: 1, nz: 0, mu, drag: 0, type: 0, d: x, s: z, bump: 0 }),
  };
}

function replay(p, side, legacy) {
  const world = new World(buildSpec('F', 'RWD', null, 'I6_NA', p.id), null, flat(p.mu), { tireMode: 'r5' });
  const car = world.car, controls = new Controls();
  car.tireStartT = car.spec.slick ? 85 : 45;
  world.respawn(1000);
  car.auto = false; car.abs = true; car.gear = 2;
  setTractionMode(car, 'drift');
  car.vel.copy(car.fwd).scale(p.speed);
  car.prevVel.copy(car.vel); car.q.irotate(car.vel, car.vLocal); car.speed = car.vel.len();
  for (const wheel of car.wheels) { wheel.omega = p.speed / wheel.Rl; wheel.prevHv.copy(car.vel); }
  car.engineW = car.inputShaft() * car.gearRatio();
  world.step();
  controls.device = 'gamepad';
  controls.settings = { style: 'drift', steerAssist: true, assistLevel: 'std', steerSens: 1 };
  const prefix = createHash('sha256');
  let maxBeta = 0, rebound = 0, hold = 0, flip = false, maxYawAfter = 0;
  for (let i = 0; i < 3200; i++) {
    const t = i * DT, input = controls.raw, previous = controls._steerCmd ?? 0;
    input.steer = side * (t < p.entryEnd ? -.95 : t < p.trimEnd ? p.trim : 0);
    input.handbrake = t >= .16 && t < p.hbEnd ? 1 : 0;
    input.throttle = t >= p.lift ? p.postGas : t < p.hbEnd ? .13 : .77;
    controls.apply(car, DT);
    const d = controls.steeringDebug;
    if (legacy) {
      const late = driftReturnDamping(car, input, controls.f.steer, d.beta, d.betaRate);
      controls._steerCmd = limitSteering(d.base + d.trim + late, previous, car.spec.maxSteer, DT);
      car.input.steer = controls._steerCmd / car.spec.maxSteer;
    }
    world.step();
    const beta = side * Math.atan2(car.vLocal.x, car.vLocal.z) / RAD;
    assert.ok(Number.isFinite(beta) && !car.wallHit);
    maxBeta = Math.max(maxBeta, beta);
    if (t >= p.hbEnd) rebound = Math.max(rebound, -beta);
    if (maxBeta > 12 && !flip && beta <= 0) {
      flip = true;
      maxYawAfter = Math.abs(car._angVelLocalY()) / RAD;
    }
    if (t < p.lift) {
      prefix.update(new Uint8Array(Float64Array.from([
        car.input.steer, car.pos.x, car.pos.z, car.vel.x, car.vel.z, car.angVel.y,
        ...car.wheels.flatMap(w => [w.omega, w.fx, w.fy, w.Fz]),
      ]).buffer));
      if (t >= p.hbEnd && beta >= 10 && beta <= 45) hold++;
    }
  }
  return { maxBeta, rebound, hold, maxYawAfter, prefix: prefix.digest('hex') };
}

for (const p of [
  { id: 'TOY_86', speed: 26, mu: 1, entryEnd: .69, hbEnd: .81, lift: 1.20, trimEnd: 1.46, trim: .30, postGas: .38 },
  { id: 'NIS_S15', speed: 22, mu: .52, entryEnd: .63, hbEnd: .77, lift: 1.17, trimEnd: 1.34, trim: .21, postGas: .34 },
]) {
  const legacy = replay(p, 1, true), candidate = replay(p, 1, false), mirrored = replay(p, -1, false);
  assert.equal(candidate.prefix, legacy.prefix, 'exactly unchanged powered entry and hold');
  assert.ok(candidate.hold === legacy.hold && candidate.hold > 250);
  assert.ok(legacy.rebound > 8 && candidate.rebound < legacy.rebound * .65, JSON.stringify({ p, legacy, candidate }));
  assert.ok(candidate.maxYawAfter < legacy.maxYawAfter);
  for (const key of ['maxBeta', 'rebound', 'maxYawAfter']) assert.ok(Math.abs(candidate[key] - mirrored[key]) < 1e-7);
  console.log(p.id, JSON.stringify({ legacy, candidate, mirrored }));
}
console.log('PASS R5 DRIFT powered slide: unchanged entry, early yaw control during recovery, mirrored response');
