import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';
import { r5RackMode, resolveLaunchContext } from '../src/game/launch-data.js';
import { patchAligningMoment, rackAligningMoment, reactionRackStep, releasedRackDamping, RACK_RATE_LIMIT, stepRack } from '../src/assist/drift-rack.js';
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { setTractionMode } from '../src/sim/control/traction-mode.js';

const RAD = Math.PI / 180;
const runOption = search => r5RackMode(resolveLaunchContext(search));
assert.equal(runOption(''), 'front-reaction');
assert.equal(runOption('?q=low'), 'front-reaction');
assert.equal(runOption('?rack=legacy'), 'front-reaction');
assert.equal(runOption('?physics=mf&rack=front-reaction'), null);
assert.equal(runOption('?physics=r5-test'), null);
assert.equal(runOption('?physics=r5-test&rack=legacy'), null);
assert.equal(runOption('?physics=r5-test&rack=CURRENT'), null);
assert.equal(runOption('?physics=r5-test&rack=front-reaction'), 'front-reaction');

const fake = (side = 1) => ({
  spec: { caster: 7.5 * RAD, maxSteer: .6 }, tireF: { aPeak: 8 * RAD }, vLocal: { z: 22 },
  wheels: [0, 1].map(() => ({ contact: true, Fz: 3200, fy: -1800 * side, Rl: .32,
    _previewBrush: { brush: { length: .15, cells: 4, y: [0, 0, 0, -1200 * side] } } })),
});
const state = (speed = 0, lastFiltered = 0) => ({ speed, lastFiltered, capture: null });
const command = (s, car, raw, f, theta) => reactionRackStep(s, car, raw, f, theta, 1, DT);
assert.ok(patchAligningMoment(fake().wheels[0]) > 0);
assert.equal(rackAligningMoment(fake(1)), -rackAligningMoment(fake(-1)));

// Grip the wheel at +12.6 degrees, with residual filtered stick input
// after a quick re-grip. No return toward centred/absolute stick angle.
const car = fake(), st = state(.8, .32);
const anchor = .22, grip = command(st, car, .36, .34, anchor);
assert.equal(grip.released, false);
assert.equal(grip.anchor, anchor);
assert.equal(grip.roadTorque, 0);
assert.ok(grip.target > anchor && grip.target < anchor + .03);
assert.ok(Math.abs(grip.angle - anchor) <= RACK_RATE_LIMIT * DT);

let prev = grip.angle, heldTarget;
for (let k = 0; k < 900; k++) {
  car.vLocal.z = 16 + 16 * k / 900;
  car.wheels[0].fy = 1200 * (k % 2 ? 1 : -1);
  const h = command(st, car, .45, .45, prev);
  if (k === 0) heldTarget = h.target;
  assert.equal(h.target, heldTarget, 'constant input does not wind up the rack or track body speed');
  assert.equal(h.anchor, anchor);
  assert.equal(h.roadTorque, 0);
  prev = h.angle;
}
assert.ok(Math.abs(prev - heldTarget) < .002);
const beforeReleaseVelocity = st.speed, actual = command(st, car, 0, .43, prev);
const road = rackAligningMoment(car);
const expected = stepRack(prev, beforeReleaseVelocity, road, releasedRackDamping(prev, road), .6, DT);
assert.equal(actual.angle, expected.angle, 'releases at exactly the held rack angle');
assert.equal(actual.speed, expected.speed, 'entering release retains the prior rate');
assert.ok(actual.released && st.capture === null);

const empty = fake();
for (const w of empty.wheels) w.contact = false;
let rest = .19, latch = state(0, .27);
for (let i = 0; i < 50; i++) {
  rest = command(latch, empty, .28, .27, rest).angle;
  rest = command(latch, empty, 0, .27, rest).angle;
}
assert.equal(rest, .19, 'catching/releasing with the same residual input cannot ratchet a stationary rack');

const free = state();
let a = 0;
for (let i = 0; i < 100; i++) a = command(free, fake(1), 0, 0, a).angle;
assert.ok(a > 0, 'road reaction pulls the released rack toward local travel');

function ground(mu) {
  return {
    layout: { spawnS: 1000, startS: 0, sectors: [] }, length: 50000, hw: [1e5],
    poseAt: s => ({ x: 0, y: 0, z: s, yaw: 0, i: 0 }),
    project: (x, z, _h, o) => Object.assign(o, { i: 0, d: x, s: z }),
    query: (x, z, _h, o) => Object.assign(o, { i: 0, y: 0, nx: 0, ny: 1, nz: 0, mu, drag: 0, type: 0, d: x, s: z, bump: 0 }),
  };
}
function live({ id = 'TOY_86', mu = .58, side = 1, device = 'gamepad', mode = 'drift', option = true, gyro, gyroPaused, direct, tire = 'r5' }) {
  const world = new World(buildSpec('F', 'RWD', null, 'I6_NA', id), null, ground(mu), { tireMode: tire });
  const c = world.car, controls = new Controls();
  c.tireStartT = c.spec.slick ? 85 : 45;
  world.respawn(1000);
  c.auto = false; c.abs = true; c.gear = 2;
  setTractionMode(c, 'drift');
  const u = 24;
  c.vel.copy(c.fwd).scale(u).addScaled(c.left, side * u * Math.tan(15 * RAD));
  c.prevVel.copy(c.vel); c.q.irotate(c.vel, c.vLocal); c.speed = c.vel.len(); c.angVel.set(0, -side * .32, 0);
  for (const w of c.wheels) { w.omega = u / w.Rl; w.prevHv.copy(c.vel); }
  c.engineW = c.inputShaft() * c.gearRatio(); world.step();
  controls.device = device;
  controls.settings = { style: mode, driftRack: option ? 'front-reaction' : null, steerAssist: true, steerSens: 1, assistLevel: 'std', wheelMode: direct };
  if (gyro !== undefined) {
    controls.controllerGyro.status = () => 'ready';
    controls.controllerGyro.ownsPad = () => true;
    controls.controllerGyro.sample = () => side * gyro;
  }
  if (gyroPaused) controls.controllerGyro.status = () => 'returnCenter';
  const out = [];
  const isTrial = option && mode === 'drift' && gyro === undefined && !gyroPaused && !direct && tire === 'r5';
  let firstCapture = null, maxHeldRoad = 0, maxStep = 0, maxSpeedStep = 0, maxFreeAngle = 0, rateBeforeRelease = 0, lastRate = 0;
  for (let i = 0; i < 1350; i++) {
    const raw = controls.raw, prevAngle = controls._steerCmd ?? 0;
    raw.steer = i < 450 ? 0 : i < 900 ? side * (device === 'keyboard' ? -1 : -.36) : 0;
    raw.throttle = .31;
    controls.apply(c, DT);
    const d = controls.steeringDebug;
    const angle = d.cmd;
    if (isTrial) {
      maxStep = Math.max(maxStep, Math.abs(angle - prevAngle));
      maxSpeedStep = Math.max(maxSpeedStep, Math.abs(d.rackRate - lastRate));
      if (raw.steer !== 0) {
        assert.equal(d.rackReleased, false);
        maxHeldRoad = Math.max(maxHeldRoad, Math.abs(d.rackTorque));
        if (firstCapture === null) {
          assert.equal(d.rackGripAngle, prevAngle);
          firstCapture = d.rackGripAngle;
        }
        assert.equal(d.rackGripAngle, firstCapture);
        if (i === 899) rateBeforeRelease = d.rackRate;
      } else {
        assert.equal(d.rackReleased, true);
        if (i === 900) {
          const road = rackAligningMoment(c);
          const x = stepRack(prevAngle, rateBeforeRelease, road, releasedRackDamping(prevAngle, road), c.spec.maxSteer, DT);
          assert.equal(x.angle, angle);
          assert.equal(x.speed, d.rackRate);
        }
        if (i < 450) maxFreeAngle = Math.max(maxFreeAngle, Math.abs(angle));
      }
      lastRate = d.rackRate;
    }
    world.step();
    const b = Math.atan2(c.vLocal.x, c.vLocal.z) * side;
    assert.ok([angle, b, c.speed].every(Number.isFinite));
    if (i % 9 === 0) out.push([angle * side, b, c.vel.z].map(x => Math.round(x * 1e7)));
  }
  return { out, firstCapture, maxHeldRoad, maxStep, maxSpeedStep, maxFreeAngle };
}
for (const id of ['TOY_86', 'NIS_S15']) {
  const left = live({ id, side: 1, mu: id === 'TOY_86' ? .58 : 1 });
  const right = live({ id, side: -1, mu: id === 'TOY_86' ? .58 : 1 });
  assert.deepEqual(left.out, right.out);
  assert.ok(left.maxFreeAngle > 4 * RAD);
  assert.equal(left.maxHeldRoad, 0);
  assert.ok(left.maxStep <= RACK_RATE_LIMIT * DT + 1e-12);
  assert.ok(left.maxSpeedStep < .37);
  console.log(id, 'max release angle / catch motion per tick (deg)', left.maxFreeAngle / RAD, left.maxStep / RAD);
}
assert.ok(live({ device: 'keyboard', id: 'TOY_86', mu: .82 }).maxFreeAngle > 4 * RAD);
for (const mode of [{ mode: 'grip' }, { mode: 'sim' }, { gyro: .12 }, { gyroPaused: true }, { direct: true }, { tire: 'mf' }]) {
  assert.deepEqual(live({ ...mode, option: true }).out, live({ ...mode, option: false }).out);
}
assert.deepEqual(live({ option: Boolean(runOption('')) }).out,
  live({ option: Boolean(runOption('?physics=r5-test&rack=front-reaction')) }).out,
  'normal route drives the exact approved B steering path');
console.log('PASS R5 rack: normal/B parity, actual capture angle, stable hold, same-state release, signed mirrors, exact bypass parity');
