// Town driving must track the race 86 for the same controls and road.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTown } from '../src/sim/town/map.js';
import { TownWorld } from '../src/sim/town/world.js';
import { buildSpec } from '../src/sim/carspec.js';
import { Car } from '../src/sim/car.js';
import { FastCarcassBrush } from '../src/sim/physics/brush/brush-carcass-fast.mjs';
import { Controls } from '../src/game/input.js';
import { Driver } from '../src/sim/town/driver.js';
import { TownCar, townSpec } from '../src/sim/town/car.js';
import { DRIVING_DEFAULTS, applyDrivingStyle, configureDriving } from '../src/sim/control/driving-style.js';
import { CARS } from '../src/sim/cars.js';
import { ENGINES } from '../src/sim/engines.js';

const before = [Object.keys(CARS).join(), Object.keys(ENGINES).join()], T = readTown(JSON.parse(readFileSync(new URL('../assets/town/yaho.json', import.meta.url), 'utf8')));
const W = new TownWorld(T, { seed: 5, mood: 'calm', counts: { cars: 0, cycles: 0, bikes: 0, stopped: 0 }, walkers: 0 }), c = W.car, D = W.driver, Q = {}, pad = { device: 'gamepad' }, keys = { device: 'keyboard' };
assert.deepEqual([Object.keys(CARS).join(), Object.keys(ENGINES).join()], before, 'the racing cars know nothing of it');
const raw = (o = {}) => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0, ...o }), kmh = () => c.vLocal.z * 3.6;
// Use the same straight approach in each run. Selecting a
// different road for each export changes grade, camber and braking distance.
const flat = W.lanes.lanes.find(l => l.edge.way === '53345516' && !l.dir &&
  l.length > 105 && Math.abs(l.line.at(6, {}).x + 454) < 2);
assert.ok(flat?.open);
const start = (s = 6) => { flat.line.smooth(s, Q); W.place({ x: Q.x, z: Q.z, yaw: Math.atan2(Q.tx, Q.tz) }); W.events.length = 0; W.run(700, raw({ brake: .5 }), pad); };
const roll = (v) => { c.vel.set(c.fwd.x * v, 0, c.fwd.z * v); c.prevVel.copy(c.vel); for (const w of c.wheels) w.omega = v / c.spec.wheelRadius; W.run(150, raw({ throttle: .08 }), pad); };
const until = (test, input, how, max = 20000) => { let n = 0; while (n < max && !test()) { W.run(5, input, how); n += 5; } assert.ok(n < max, 'in time'); return n / 1000; };
const gone = (f) => { const x = c.pos.x, z = c.pos.z; f(); return Math.hypot(c.pos.x - x, c.pos.z - z); };

// ---- pulling away ----
assert.ok(c instanceof Car);
assert.deepEqual(c.spec, buildSpec('F', 'RWD', null, 'FA20', 'TOY_86'));
assert.equal(c.previewTire, 'r5');
start();
assert.ok(c.wheels.every(w => w._previewBrush instanceof FastCarcassBrush));
const legacy = new TownWorld(T, { tireMode: 'mf', walkers: 0 });
legacy.run(100, raw(), pad);
assert.equal(legacy.car.previewTire, undefined);
assert.ok(legacy.car.wheels.every(w => !w._previewBrush));
start(); { const a = until(() => kmh() > 30, raw({ throttle: 1 }), pad), b = a + until(() => kmh() > 50, raw({ throttle: 1 }), pad); assert.ok(a > 1.7 && a < 2.2, `0-30 in ${a} s`); assert.ok(b > 2.9 && b < 3.6, `0-50 in ${b} s`); assert.ok(c.up.y > .99); assert.ok(c.gear >= 1 && c.gear <= 6); }
start(60);
assert.equal(c.lever, 'D');
assert.ok(gone(() => W.run(3000, raw(), pad)) < .1, 'AT holds at rest');
W.run(1300, raw({ brake: 1 }), keys);
assert.equal(c.lever, 'R');
assert.ok(kmh() < -1, 'hold brake to reverse');
until(() => kmh() > 3, raw({ throttle: 1 }), keys);
assert.equal(c.lever, 'D');
c.paddleShift(1);
assert.ok(c.auto, 'paddles keep AT engaged');

// ---- stopping ----
start(); roll(30 / 3.6); { const v = kmh(), x = gone(() => until(() => kmh() < .4, raw({ brake: 1 }), pad)); assert.ok(v > 27, 'rolls'); assert.ok(x > 3 && x < 6.5, `from 30 km/h in ${x} m`); }
start(); roll(40 / 3.6); { const x = gone(() => until(() => kmh() < .4, raw({ brake: 1 }), pad)); assert.ok(x > 6 && x < 11, `from 40 km/h in ${x} m`); assert.ok(c.up.y > .98); }
// Compare every physics tick, including release, direction changes and braking.
for (const [device, options] of [
  ['keyboard', { driftRack: 'legacy-front-reaction', keySteerSpeed: .75 }],
  ['keyboard', { style: 'grip' }],
  ['gamepad', { style: 'drift', driftRack: 'front-reaction' }],
  ['gamepad', { style: 'sim', steerSens: .8 }],
  ['gamepad', { wheelMode: true, wheelRotation: 900, auto: false }],
  ['touch', { style: 'custom', assistLevel: 'off' }],
]) {
  const race = new Car(townSpec(), W.S, 'r5'), town = new TownCar(W.S);
  const a = new Controls(), b = new Controls();
  a.device = b.device = device;
  a.settings = { ...DRIVING_DEFAULTS, ...options };
  b.settings = { ...options };
  applyDrivingStyle(a.settings);
  configureDriving(race, a.settings);
  const driver = new Driver(town, b);
  flat.line.smooth(25, Q);
  const pos = c.pos.clone().set(Q.x, W.S.height(Q.x, Q.z) + 1, Q.z);
  for (const v of [race, town]) v.reset(pos, Math.atan2(Q.tx, Q.tz));
  for (const [ticks, input] of [
    [500, {}], [1400, { throttle: 1 }], [140, { steer: 1, throttle: .7 }],
    [160, { steer: -.5 }], [150, {}], [80, { handbrake: 1, clutch: 1 }], [400, { brake: 1 }],
  ]) {
    const frame = raw(input);
    Object.assign(a.raw, frame);
    for (let i = 0; i < ticks; i++) {
      a.apply(race, .001);
      driver.step(.001, frame);
      assert.deepEqual(town.input, race.input, device);
      race.step(.001);
      town.step(.001);
    }
    const saved = driver.snapshot();
    driver.reset();
    driver.restore(saved);
    assert.deepEqual(town.pos, race.pos, device);
    assert.equal(town.gear, race.gear, device);
    assert.equal(driver.wheel, town.input.steer * town.spec.maxSteer);
  }
}
start();
// Drive through the same axis mapping and deadzone as a connected pad.
const controls = new Controls();
const stick = { index: 0, id: 'test', axes: [0,0,0,0], buttons: [] };
controls.pads = () => [stick];
const push = x => {
  stick.axes[0] = x;
  controls.poll();
  assert.equal(controls.device, 'gamepad');
  D.reset();
  for (let n = 0; n < 400; n++) D.step(.001, controls.raw, pad);
  return D.wheel;
};
const slight = push(-.3);
assert.ok(slight > 0 && push(-.85) > slight * 2);
assert.equal(push(.3), -slight);
assert.equal(push(.02), push(0));
assert.ok(!D.steeringActive);
for (const v of [40, 50]) { start(20); roll(v / 3.6); W.run(1300, raw({ steer: 1, throttle: .1 }), pad); assert.ok(c.up.y > .93, `stays on its wheels at ${v}`); }

// ---- lamps ----
start(30); D.signal(1); assert.equal(D.side, 1); { let on = 0, flips = 0, was = false; for (let i = 0; i < 7000; i++) { W.run(1, raw({ brake: .5 }), pad); if (D.left) on++; if (!!D.left !== was) { flips++; was = !was; } assert.equal(D.right, 0); } assert.ok(on > 3000 && on < 4300); assert.ok(flips >= 18 && flips <= 21, `flashes ${flips / 2 / 7 * 60} a minute`); }
D.signal(1); assert.equal(D.side, 0, 'again: off'); D.signal(-1); for (let i = 0; i < 40; i++) W.run(50, raw({ steer: -1, brake: .4 }), pad); assert.equal(D.side, -1); for (let i = 0; i < 40; i++) W.run(50, raw({ brake: .4 }), pad); assert.ok(!D.steeringActive && Math.abs(D.wheel) < .001);
assert.equal(D.side, 0, 'cancels itself as the wheel unwinds');
D.hazard = true; W.run(100, raw(), pad); assert.ok(D.left && D.right); D.hazard = false;
console.log('town-car OK');
