import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { LAYOUT } from '../src/sim/track-core.js';
import { buildSpec } from '../src/sim/carspec.js';

const spec = buildSpec('F','RWD',null,'I6_NA','TOY_86');
const neutral = { steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0 };
const make = (tireMode) => new World(spec, LAYOUT, null, { tireMode });
const close = (a,b,message) => assert.ok(Math.abs(a-b) < 1e-9, `${message}: ${a} vs ${b}`);
function sampleSolo(world) {
  world.quickStart();
  const car = world.car;
  let drag;
  car.forceTrace = { record(group, name, wheel, pos, v, scale) {
    if (group === 'aero' && name === '空気抵抗' && drag === undefined) drag = -scale*v.len();
  } };
  Object.assign(car.input, neutral, { throttle: 0.4 });
  for (let i = 0; i < 100; i++) world.step();
  car.forceTrace = null;
  return { drag, speed: car.speed, s: world.s };
}

for (const tireMode of ['r5','mf']) {
  const world = make(tireMode), car = world.car;
  world.quickStart();
  const opp = world.addOpp(spec, null);
  const line = world.track.project(car.pos.x,car.pos.z,world.carHint,{}).d;
  world.place(opp.car, LAYOUT.quickS+10, line, opp.hint);
  opp.car.vel.copy(opp.car.fwd).scale(LAYOUT.quickV);
  opp.car.gear = car.gear;
  opp.car.engineW = car.engineW;
  for (const w of opp.car.wheels) {
    w.omega = LAYOUT.quickV/w.Rl;
    w.prevHv.copy(opp.car.vel);
  }
  for (let i = 0; i < 100; i++) world.step();
  assert.ok(car.draft > 0.6, `${tireMode}: live slipstream while following`);
  assert.equal(car.wallHit,0);

  // Core calls from game quitRace -> clearRace/restart -> solo quick retry.
  world.clearOpps();
  world.race = null;
  world.car.noReverse = false;
  world.respawn(LAYOUT.spawnS);
  assert.equal(world.opps.length,0);
  assert.equal(car.draft,0,`${tireMode}: no aero benefit after clearing race`);
  const solo = sampleSolo(world), fresh = sampleSolo(make(tireMode));
  close(solo.drag, 0.5*spec.rho*spec.CdA*LAYOUT.quickV**2, `${tireMode}: full drag on the first solo step`);
  close(solo.drag,fresh.drag,`${tireMode}: drag equals fresh solo`);
  close(solo.speed,fresh.speed,`${tireMode}: speed equals fresh solo`);
  close(solo.s,fresh.s,`${tireMode}: progress equals fresh solo`);
  assert.equal(car.draft,0);
}
console.log('PASS R5/MF live draft, race exit, and first solo retry match fresh solo without any aero benefit');
