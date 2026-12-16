import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';
import { updateRackEngagement } from '../src/assist/drift-rack-engagement.js';
import { RACK_RATE_LIMIT, stepRackToGrip } from '../src/assist/drift-rack.js';
import { r5RackMode, resolveLaunchContext } from '../src/game/launch-data.js';
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { setTractionMode } from '../src/sim/control/traction-mode.js';
import { LAYOUT } from '../src/sim/track-core.js';
const DEG = 180 / Math.PI;
const deg = Math.PI / 180;

const wheel = (front, alpha, kappa = 0) => ({ front, driven: !front, contact: true, Fz: 2800, Vx: 20, Vy: 20 * Math.tan(alpha * deg), kappa });
function evidence(beta, front, rear, yaw, kappa) {
  return { vLocal: { x: 20 * Math.tan(beta * deg), z: 20 }, tireR: { aPeak: 8 * deg, kPeak: .09 },
    wheels: [wheel(true, front), wheel(true, front), wheel(false, rear, kappa), wheel(false, rear, kappa)], _angVelLocalY: () => yaw * deg };
}
const gate = { active: false, quiet: 0, speed: 0, handoff: false };
const update = (beta, front, rear, yaw, k) => updateRackEngagement(gate, evidence(beta, front, rear, yaw, k), DT);
update(1, 2, 10, 14, 0); // big front reaction isn't evidence of a drift
assert.ok(!gate.active);
update(7, 4, 4, 9, 0); // a large body angle alone doesn't establish rear slip
assert.ok(!gate.active);
update(8, 8, 8.8, 11, .03); // fore/rear response still similar
assert.ok(!gate.active);
gate.speed = 4;
update(8, 4, 9, 38, .15);
assert.ok(!gate.active, 'wait if ordinary rack rate exceeds the virtual rack rate limit');
gate.speed = 2;
update(8, 4, 9, 38, .15);
assert.ok(gate.active);
for (let k = 0; k < 180; k++) update(k % 2 ? 0.1 : -.1, -2, -4, 38, .11);
assert.ok(gate.active, 'fast yaw crossing near zero must not masquerade as grip');
for (let k = 0; k < 100; k++) update(1, 2, 2, 8, .01);
assert.ok(gate.active, 'briefer quiet interval must not switch the rack');
update(4, 2, 4, 8, .01);
for (let k = 0; k < 128; k++) update(1, 2, 2, 8, .01);
assert.ok(gate.active, 'an interruption resets the grip-recovery dwell');
for (let k = 0; k < 3; k++) update(1, 2, 2, 8, .01);
assert.ok(!gate.active && gate.handoff);

let theta = -.23, rate = .75;
for (let i = 0; i < 1300; i++) {
  const r = stepRackToGrip(theta, rate, 0, .6, DT);
  assert.ok(Math.abs(r.angle - theta) <= RACK_RATE_LIMIT * DT + 1e-12);
  assert.ok(Math.abs(r.speed - rate) < .31);
  rate = r.speed; theta = r.angle;
}
assert.ok(Math.abs(theta) < 1e-7, 'handoff finishes without static angle bias');

function flat(mu) {
  return { layout: { spawnS: 1000, startS: 0, sectors: [] }, length: 50000, hw: [1e5],
    poseAt: s => ({ x: 0, y: 0, z: s, yaw: 0, i: 0 }),
    project: (x, z, _h, o) => Object.assign(o, { i: 0, d: x, s: z }),
    query: (x, z, _h, o) => Object.assign(o, { i: 0, y: 0, nx: 0, ny: 1, nz: 0, mu, drag: 0, type: 0, d: x, s: z, bump: 0 }),
  };
}
function live({ id = 'TOY_86', v = 13, mu = .58, beta = 0, yaw = 0, side = 1, input, power = .25,
  grip = false, lockedSteer = false, gyro = false, gyroWaiting = false, mf = false, enable = true, k = 1250, route = '' } = {}) {
  const course = v === 13;
  const world = new World(buildSpec('F', 'RWD', null, 'I6_NA', id), course ? LAYOUT : null, course ? null : flat(mu), { tireMode: mf ? 'mf' : 'r5' });
  const car = world.car, ctl = new Controls(undefined, { gateDriftRack: enable });
  world.respawn(course ? 554 : 1000);
  car.auto = false; car.abs = true; car.gear = v < 23 ? 2 : 3; setTractionMode(car, 'drift');
  car.vel.copy(car.fwd).scale(v).addScaled(car.left, side * v * Math.tan(beta * deg));
  car.prevVel.copy(car.vel);
  car.q.irotate(car.vel, car.vLocal);
  car.speed = car.vel.len();
  car.angVel.set(0, yaw * side, 0);
  for (const w of car.wheels) { w.omega = v / w.Rl; w.prevHv.copy(car.vel); }
  car.engineW = car.inputShaft() * car.gearRatio();
  if (!course) world.step();
  ctl.device = 'gamepad';
  ctl.settings = { style: grip ? 'grip' : 'drift', wheelMode: lockedSteer,
    driftRack: r5RackMode(resolveLaunchContext(route)), steerAssist: true, steerSens: 1, assistLevel: 'std' };
  if (gyro) {
    Object.assign(ctl.controllerGyro, { status: () => 'ready', ownsPad: () => true, sample: () => .07 });
  } else if (gyroWaiting) ctl.controllerGyro.status = () => 'returnCenter';
  const rows = [];
  for (let i = 0; i < k; i++) {
    ctl.raw.steer = side * (input?.(i) || 0); ctl.raw.throttle = power;
    ctl.apply(car, DT);
    const d = ctl.steeringDebug;
    rows.push({ angle: side*d.cmd, rate: d.rackRate === undefined ? null : side*d.rackRate,
      beta: side*Math.atan2(car.vLocal.x,car.vLocal.z)*DEG, yaw: side*car._angVelLocalY()*DEG, active: ctl.driftActive,
      torque: d.rackTorque ?? 0, released: d.rackReleased, phase: d.rackPhase, mode: d.mode, cut: car._tcCut,
      tcGate: car.tcDrift, gripTarget: d.trim * side, tcTarget: car.wheels[2]._kT });
    world.step();
  }
  return rows;
}
const raw = i => i < 350 ? -.14 : 0;
for (const side of [1,-1]) {
  const options = { side, input: raw }, current = live({ ...options, enable: false }), fixed = live(options), grip = live({ ...options, grip: true });
  assert.ok(current.filter(x => x.active).length > 600, 'reproduces the false hands-off assist in a gentle corner');
  assert.ok(current.every(x => Math.abs(x.beta) < 1.05));
  assert.ok(fixed.every(x => x.phase === 'grip' && !x.active && x.torque === 0 && x.tcGate && x.cut === 0));
  assert.deepEqual(fixed.map(x => x.angle), grip.map(x => x.angle), 'uses the exact ordinary grip mapping');
  assert.deepEqual(fixed.map(x => x.tcTarget), grip.map(x => x.tcTarget), 'independent TC state remains a function of the same trajectory');
  assert.ok(fixed.slice(350).every(x => x.angle <= 1e-12));
  if (side < 0) assert.ok(Math.max(...current.slice(350).map(x=>x.angle)) > .3 * deg);
  console.log('Kirishima gentle release', side, 'old/candidate active ticks:',current.filter(x=>x.active).length,fixed.filter(x=>x.active).length,
    'live pad held max degrees:', -Math.min(...current.map(x=>x.angle))*DEG,-Math.min(...fixed.map(x=>x.angle))*DEG);
}
for (const [id, mu] of [['TOY_86', .58],['NIS_S15',1]]) {
  const options = { id, v:24, mu, beta:15, yaw:-.32, power:.31, input:i=>i>=450&&i<900?-.38:0,k:3500 };
  const gated=live(options), mirror=live({...options,side:-1}), old=live({...options,enable:false});
  assert.equal(gated[0].phase,'slide','real seeded drift engages immediately');
  assert.equal(gated[500].released,false,'grip input still catches the virtual rack');
  assert.equal(gated[900].released,true,'release resumes the same rack during a real slide');
  const exit=gated.findIndex(x=>x.phase==='handoff');
  assert.ok(exit>900,'detector waits until the rear has recovered');
  assert.deepEqual(gated.slice(0,exit).map(x=>x.angle),old.slice(0,exit).map(x=>x.angle),'genuine drift mechanics before the exit are unchanged');
  const before=gated[exit-1], after=gated[exit];
  assert.ok(Math.abs(after.angle-before.angle)<=RACK_RATE_LIMIT*DT+1e-12);
  assert.ok(Math.abs(after.rate-before.rate)<.12);
  assert.equal(gated.at(-1).phase,'grip','smooth handoff completes');
  assert.ok(Math.abs(gated.at(-1).angle)<1e-6);
  for(let i=0;i<gated.length;i++){
    assert.equal(gated[i].phase,mirror[i].phase);
    assert.ok(Math.abs(gated[i].angle-mirror[i].angle)<1e-10);
    assert.ok(Math.abs(gated[i].beta-mirror[i].beta)<1e-7);
  }
  console.log('actual-slide handoff',id,'exit ms:',exit,'rate at exit (deg/s):',before.rate*DEG,'→',after.rate*DEG);
}
const onset = { id:'NIS_S15',v:23,mu:.42,power:.77,input:i=>i<350?-.58:0,k:2300 };
const turn = live(onset), start = turn.findIndex(x=>x.phase==='slide');
assert.ok(start>350 && start<850,'a powered slide arising from normal grip still acquires the rack');
assert.ok(turn.slice(0,start).every(x=>!x.active));
assert.deepEqual(turn, live({...onset,route:'?physics=r5-test&rack=front-reaction'}));

for(const bypass of [{grip:true},{gyro:true},{gyroWaiting:true},{lockedSteer:true},{mf:true}]){
  const options={v:24,beta:15,yaw:-.32,input:raw,k:130,...bypass};
  const a=live(options),b=live({...options,enable:false});
  assert.deepEqual(a,b,'direct and excluded controls must be bit-identical');
}
console.log('PASS rear-slip and hysteresis gates; force-free grip, continuous handoff, powered onset and direct bypass');
