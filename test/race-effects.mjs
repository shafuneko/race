import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector4 } from 'three';
import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { RaceEffects } from '../src/game/race-effects.js';

globalThis.document = { createElement: () => ({ getContext: () => ({
  createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
}) }) };

function makeCar(x) {
  const car = new Car(buildSpec(), { query: () => ({ y: 0 }) });
  car.reset({ x, y: 0, z: 0 }, 0);
  car.speed = car.vel.z = 25;
  car.engineW = 600;
  car.throttleEff = 1;
  for (const w of car.wheels) {
    Object.assign(w, { contact: true, surf: 0, Fz: 3300, Vx: 25, Vy: 8, slipVel: 10,
      fx: 1500, fy: 2500, Rl: 0.3, omega: 100, defl: 0.01 });
    w.lat.set(1, 0, 0);
    w.fwd.set(0, 0, 1);
    w.cp.set(x + w.hp.x, 0, w.hp.z);
  }
  return car;
}

const player = makeCar(0), rival = makeCar(5);
const entrants = [{ car: player }, { car: rival, view: {} }];
const fx = new RaceEffects(new Scene(), false);
const step = () => fx.update(player, null, entrants, 0.05, 720);
const random = Math.random;
try {
  Math.random = () => 0.5;
  step();
  for (const { car } of entrants) for (const w of car.wheels) w.cp.z += 1;
  step();
  assert.equal(fx.skids.head, 8);
  for (let i = 0; i < 8; i++) {
    const p = fx.skids.pos;
    assert.ok(Math.abs(p[i*12] - p[i*12+6]) < 0.2, 'no joining strips across cars');
  }
  assert.ok(fx.smoke.p.some((x,i) => i%3 === 0 && x > 3));
  assert.ok(Math.abs(fx.smoke.life[0] - (1 - 0.1/2.2)) < 1e-5, 'one integration per frame');
  for (const w of rival.wheels) { w.surf = 3; w.slipVel = 0; }
  step();
  assert.ok(fx.smoke.size.some(x => x < 0));
  for (const w of rival.wheels) w.surf = 0;
  step();
  for (const w of rival.wheels) w.cp.z += 1;
  step();
  assert.ok(fx.skids.alpha.some(a => a < 0), 'sand deposited on return');
  const camera = new PerspectiveCamera();
  camera.position.z = 6;
  const spots = Array.from({length: 4}, () => new Vector4());
  fx.projectHeat(camera, spots);
  assert.ok(spots.some(s => s.w > 0 && s.z > 0));
  player.impactFx = rival.impactFx = { x: 2, y: 1, z: 0, imp: 5 };
  step();
  step();
  assert.equal(fx.sparks.head, 20, 'single burst at shared contact');
  assert.equal(fx.sparks.p[0], 2);
  rival.wheels[0].s = rival.wheels[0].sBump - 0.03;
  rival.wheels[0].defl = 0.024;
  step();
  assert.ok(fx.sparks.head > 20);
  // Only the out-of-range rival is sliding. Its deposits must still accrue.
  for (const w of player.wheels) w.slipVel = 0;
  rival.wheels[1].slipVel = 10;
  const fragments = fx.debris.count;
  const finish = entrants[1].view.finish;
  const wheel = rival.wheels[0];
  Object.assign(wheel, { surf: 3, brakeT: 900, slipVel: 4 });
  const before = Array.from(finish);
  rival.pos.x = 110;
  step();
  assert.equal(fx.states.has(rival), false);
  step();
  step();
  assert.ok(fx.debris.count > fragments);
  assert.equal(fx.debris.geometry.drawRange.count, fx.debris.count * 3);
  assert.equal(entrants[1].view.finish, finish);
  for (let i = 0; i < 4; i++) assert.ok(finish[i] > before[i]);
  const sand = finish[1];
  wheel.surf = 0;
  step();
  assert.ok(finish[1] < sand);
  wheel.contact = false;
  const unloaded = finish.slice(0, 4);
  step();
  assert.deepEqual(finish.slice(0, 4), unloaded);
  fx.reset();
  assert.equal(fx.debris.geometry.drawRange.count, 0);
  assert.ok(finish.every(x => x === 0));
  assert.ok([fx.smoke.a, fx.sparks.aCol, fx.skids.alpha].every(a => a.every(v => v === 0)));
  const low = new RaceEffects(new Scene(), true);
  for (const w of rival.wheels) Object.assign(w, { contact: true, surf: 2, slipVel: 10 });
  low.debris.update(rival, .08);
  assert.equal(low.debris.count, 0);
  for (const w of rival.wheels) w.surf = 0;
  const snapshot = JSON.stringify(rival.wheels);
  for (let i = 0; i < 500; i++) low.debris.update(rival, .08);
  low.debris.flush();
  assert.equal(JSON.stringify(rival.wheels), snapshot);
  assert.equal(low.debris.count, 1024);
  assert.ok(low.debris.position.updateRanges.length <= 2);
  assert.ok(low.debris.position.array.every(Number.isFinite));
  assert.ok(low.smoke.max < fx.smoke.max && low.sparks.max < fx.sparks.max);
} finally {
  Math.random = random;
}
console.log('PASS shared race effects, deposits, heat, impacts, distance and reset');
