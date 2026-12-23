import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';
import { r5RackMode, resolveLaunchContext } from '../src/game/launch-data.js';
import { RACK_RATE_LIMIT, rackAligningMoment, releasedRackDamping, stepRack } from '../src/assist/drift-rack.js';
import { World, DT } from '../src/sim/world.js';
import { buildSpec } from '../src/sim/carspec.js';
import { setTractionMode } from '../src/sim/control/traction-mode.js';

const DEG = 180 / Math.PI;
const near = (x, y, tol = 1e-9) => assert.ok(Math.abs(x - y) <= tol, String([x, y, tol]));
// Only the return of a released virtual rack changes. No weakening when the
// torque pulls the wheel further from centre, or if the wheel is near centre.
assert.equal(releasedRackDamping(.2, 120), 100);
assert.equal(releasedRackDamping(.01, -120), 100);
assert.equal(releasedRackDamping(.2, -120), 35);
near(releasedRackDamping(-.08, 24), releasedRackDamping(.08, -24));

function flat(mu) {
  return {
    layout: { spawnS: 1000, startS: 0, sectors: [] }, length: 50000, hw: [1e5],
    poseAt: s => ({ x: 0, y: 0, z: s, yaw: 0, i: 0 }),
    project: (x, z, _h, o) => Object.assign(o, { i: 0, d: x, s: z }),
    query: (x, z, _h, o) => Object.assign(o, { i: 0, y: 0, nx: 0, ny: 1, nz: 0, mu, drag: 0, type: 0, d: x, s: z, bump: 0 }),
  };
}
function lobes(samples, col) {
  const out = [];
  let sign = 0, peak = 0;
  for (const row of samples) {
    const v = row[col], next = Math.sign(v);
    if (next !== sign) { if (Math.abs(peak) >= .3) out.push(peak); sign = next; peak = v; }
    else if (Math.abs(v) > Math.abs(peak)) peak = v;
  }
  if (Math.abs(peak) >= .3) out.push(peak);
  return out;
}
function run({ id = 'TOY_86', v = 32, mu = .58, power = .46, side = 1, input, beta = 15, legacyDamping = false, testRoute = '' } = {}) {
  const world = new World(buildSpec('F', 'RWD', null, 'I6_NA', id), null, flat(mu), { tireMode: 'r5' });
  const c = world.car, ctl = new Controls();
  c.tireStartT = c.spec.slick ? 85 : 45;
  world.respawn(1000);
  c.auto = false;
  c.abs = true;
  c.gear = 3;
  setTractionMode(c, 'drift');
  c.vel.copy(c.fwd).scale(v).addScaled(c.left, side * v * Math.tan(beta / DEG));
  c.prevVel.copy(c.vel);
  c.q.irotate(c.vel, c.vLocal);
  c.speed = c.vel.len();
  c.angVel.set(0, beta === 0 ? 0 : -.32 * side, 0);
  for (const wheel of c.wheels) { wheel.omega = v / wheel.Rl; wheel.prevHv.copy(c.vel); }
  c.engineW = c.inputShaft() * c.gearRatio();
  world.step();
  ctl.device = 'gamepad';
  ctl.settings = { style: 'drift', driftRack: r5RackMode(resolveLaunchContext(testRoute)), steerAssist: true, steerSens: 1, assistLevel: 'std' };

  const samples = [], held = [];
  for (let i = 0; i < (beta ? 4100 : 1900); i++) {
    const prev = ctl._steerCmd ?? 0, rate = ctl._reactionRack?.speed ?? 0;
    ctl.raw.steer = side * (input?.(i) || 0);
    ctl.raw.throttle = power;
    ctl.apply(c, DT);
    const d = ctl.steeringDebug;
    // Exact #92 release step on the same accepted state/tire reactions. The
    // only ablation is resetting the old constant virtual damping in the harness.
    if (legacyDamping && d.rackReleased) {
      const old = stepRack(prev, rate, rackAligningMoment(c), 100, c.spec.maxSteer, DT);
      ctl._steerCmd = d.cmd = old.angle;
      ctl._reactionRack.speed = d.rackRate = old.speed;
      c.input.steer = old.angle / c.spec.maxSteer;
    }
    assert.ok(Math.abs(d.cmd - prev) <= RACK_RATE_LIMIT * DT + 1e-12);
    assert.equal(d.rackReleased, ctl.raw.steer === 0);
    if (!d.rackReleased) {
      assert.equal(d.rackTorque, 0);
      held.push(d.cmd * side);
    }
    if (!(i % 5)) samples.push([
      Math.atan2(c.vLocal.x, c.vLocal.z) * DEG * side, c.angVel.y * DEG * side, d.cmd * DEG * side,
    ]);
    world.step();
  }
  return { samples, held, peaks: [0, 1, 2].map(col => lobes(samples, col)) };
}

for (const condition of [{}, { v: 24, mu: .4 }]) {
  const old = run({ ...condition, legacyDamping: true }), fixed = run(condition);
  assert.ok(Math.abs(old.peaks[0][1]) > Math.abs(old.peaks[0][0]), 'old amplifies the first reverse slide');
  assert.ok(Math.abs(old.peaks[0][2]) > Math.abs(old.peaks[0][1]), 'old amplifies the next reversal');
  const peaks = fixed.peaks[0].slice(0, 3).map(Math.abs);
  assert.ok(peaks[0] > peaks[1] && peaks[1] > peaks[2], 'release peaks must shrink');
  near(fixed.peaks[2][0], old.peaks[2][0], .1); // preserve the initial hands-off motion
  assert.ok(Math.abs(fixed.peaks[0][1]) < Math.abs(old.peaks[0][1]) * .8);
  assert.ok(Math.max(...fixed.peaks[1].map(Math.abs)) < Math.max(...old.peaks[1].map(Math.abs)));
  const mirror = run({ ...condition, side: -1 });
  for (let i = 0; i < fixed.samples.length; i++) for (let j = 0; j < 3; j++) near(fixed.samples[i][j], mirror.samples[i][j], 1e-7);
  console.log('free-return peak beta / yaw / rack:', condition, old.peaks.map(p => p.slice(0, 4)), '->', fixed.peaks.map(p => p.slice(0, 4)));
}

const b = run({ id: 'NIS_S15', testRoute: '?physics=r5-test&rack=front-reaction' });
const normal = run({ id: 'NIS_S15' });
assert.deepEqual(b.samples, normal.samples);
const input = i => i < 190 ? -.22 : 0;
for (const id of ['TOY_86', 'NIS_S15']) {
  const options = { id, mu: 1, v: 24, beta: 0, power: .22, input };
  const old = run({ ...options, legacyDamping: true }), fixed = run(options);
  assert.deepEqual(fixed.held, old.held, 'driver held phase is bit-identical');
  const max = (test, col) => Math.max(...test.samples.map(row => Math.abs(row[col])));
  assert.ok(max(fixed, 0) <= max(old, 0) && max(fixed, 1) <= max(old, 1), 'small dry pulse does not worsen body response');
  near(max(fixed, 2), max(old, 2), .001);
}
console.log('PASS hands-off rebound decay, mirrored signs, initial counter and normal/test parity; held steering unchanged');
