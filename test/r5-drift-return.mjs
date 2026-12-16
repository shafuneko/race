import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';
import { driftReturnDamping } from '../src/assist/drift-return.js';
import { limitSteering } from '../src/assist/steering-limits.js';
import { buildSpec } from '../src/sim/carspec.js';
import { setTractionMode } from '../src/sim/control/traction-mode.js';
import { World, DT } from '../src/sim/world.js';
const RAD = Math.PI / 180;

function fixture() {
  return {
    previewTire: 'r5', vLocal: { z: 29 }, input: { throttle: 0, brake: 0, handbrake: 0 },
    _angVelLocalY: () => 0.7, wheels: [
      { Fz: 2500, surfMu: 0.5, contact: true }, { Fz: 3600, surfMu: 0.6, contact: true },
    ],
  };
}
const raw = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
const damping = (c, r = raw, trim = 0, beta = 10 * RAD, betaRate = -0.63) => driftReturnDamping(c, r, trim, beta, betaRate);
const live = damping(fixture());
assert.ok(live < 0 && live >= -8 * RAD);
const mirror = fixture();
mirror._angVelLocalY = () => -0.7;
mirror.wheels.reverse();
assert.equal(damping(mirror, raw, 0, -10 * RAD, 0.63), -live);
for (const key of ['steer', 'throttle', 'brake', 'handbrake']) {
  assert.equal(damping(fixture(), { ...raw, [key]: 1 }), 0);
}
assert.equal(damping(fixture(), raw, -0.55), 0);
assert.equal(damping(fixture(), raw, 0, 10 * RAD, 0.4), 0, 'do not fight an ongoing buildup of same-side slip');
assert.equal(damping(fixture(), raw, 0, -10 * RAD, -0.4), 0, 'the original return has already passed the near-center band');
for (const edit of [
  (c) => { c.previewTire = 'mf'; },
  (c) => { c.vLocal.z = 9; },
  (c) => { c.vLocal.z = -29; },
  (c) => { c.wheels[0].contact = false; },
  (c) => { c.wheels[0].surfMu = c.wheels[1].surfMu = 0.9; },
  (c) => { c.input.throttle = 0.4; },
  (c) => { c.wallHit = 1; },
]) {
  const c = fixture();
  edit(c);
  assert.equal(damping(c), 0);
}

const pad = {
  layout: { spawnS: 1000, startS: 0, sectors: [] }, length: 5000, hw: [1e5],
  poseAt: (s) => ({ x: 0, y: 0, z: s, yaw: 0, i: 0 }),
  project: (x, z, h, o) => Object.assign(o, { i: 0, d: x, s: z }),
  query: (x, z, h, o) => Object.assign(o, { i: 0, y: 0, nx: 0, ny: 1, nz: 0, mu: .56, drag: 0, type: 0, d: x, s: z, bump: 0 }),
};

function recover(id, side, ablate) {
  const world = new World(buildSpec('F', 'RWD', null, 'I6_NA', id), null, pad, { tireMode: 'r5' });
  const car = world.car, ctl = new Controls(), speed = 29;
  car.tireStartT = car.spec.slick ? 85 : 45;
  world.respawn(1000);
  car.auto = false;
  car.abs = true;
  car.gear = 3;
  setTractionMode(car, 'drift');
  car.vel.copy(car.fwd).scale(speed).addScaled(car.left, side * speed * Math.tan(18 * RAD));
  car.q.irotate(car.vel, car.vLocal);
  car.prevVel.copy(car.vel);
  car.speed = car.vel.len();
  car.angVel.set(0, -side * 0.65, 0);
  for (const w of car.wheels) {
    w.omega = speed / w.Rl;
    w.prevHv.copy(car.vel);
  }
  car.engineW = car.inputShaft() * car.gearRatio();
  world.step();
  ctl.device = 'gamepad';
  ctl.settings = { style: 'drift', driftAssist: true, steerAssist: true, assistLevel: 'std', steerSens: 1 };
  let reversed = 0, peak = 0, settled = null, streak = 0, maxDamping = 0;
  for (let i = 0; i < 3100; i++) {
    const previous = ctl._steerCmd ?? 0;
    ctl.apply(car, DT);
    const { base, trim, returnDamp } = ctl.steeringDebug;
    if (ablate) {
      // Recalculate just the legacy steering command with the same filters and rate limits.
      ctl._steerCmd = limitSteering(base + trim, previous, car.spec.maxSteer, DT);
      car.input.steer = ctl._steerCmd / car.spec.maxSteer;
    } else {
      maxDamping = Math.max(maxDamping, Math.abs(returnDamp / RAD));
    }
    world.step();
    const beta = Math.atan2(car.vLocal.x, car.vLocal.z) / RAD * side;
    const yaw = car._angVelLocalY() / RAD;
    assert.ok(Number.isFinite(beta + yaw));
    reversed = Math.max(reversed, -beta);
    peak = Math.max(peak, Math.abs(beta));
    streak = Math.abs(beta) < 3 && Math.abs(yaw) < 5 ? streak + 1 : 0;
    if (streak === 250 && settled === null) settled = (i + 1 - streak) * DT;
  }
  return { reversed, peak, settled, maxDamping };
}
for (const id of ['TOY_86', 'NIS_S15']) {
  const left = recover(id, 1, false), right = recover(id, -1, false), legacy = recover(id, 1, true);
  assert.ok(left.maxDamping > 1 && left.maxDamping <= 8);
  assert.ok(left.reversed < 4 && left.reversed <= legacy.reversed * 0.6, JSON.stringify({ id, left, legacy }));
  assert.ok(left.settled !== null && (legacy.settled === null || left.settled <= legacy.settled + 0.1));
  assert.ok(left.peak <= legacy.peak + 1.5);
  assert.ok(Math.abs(left.reversed - right.reversed) < 1e-7 && Math.abs(left.peak - right.peak) < 1e-7);
  assert.equal(left.settled, right.settled);
  console.log(id, JSON.stringify({ legacy, left, right }));
}
console.log('PASS R5 DRIFT low-grip return damping and signed mirror; no device dependency');
