// The 86 GT in town and the hands that drive it: how it pulls away, creeps, stops and steers, and what the lever and lamps do.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTown } from '../src/sim/town/map.js';
import { TownWorld } from '../src/sim/town/world.js';
import { buildSpec } from '../src/sim/carspec.js';
import { Car } from '../src/sim/car.js';
import { FastCarcassBrush } from '../src/sim/physics/brush/brush-carcass-fast.mjs';
import { Controls } from '../src/game/input.js';
import { LEVERS } from '../src/sim/town/driver.js';
import { CARS } from '../src/sim/cars.js';
import { ENGINES } from '../src/sim/engines.js';

const before = [Object.keys(CARS).join(), Object.keys(ENGINES).join()], T = readTown(JSON.parse(readFileSync(new URL('../assets/town/yaho.json', import.meta.url), 'utf8')));
const W = new TownWorld(T, { seed: 5, mood: 'calm', counts: { cars: 0, cycles: 0, bikes: 0, stopped: 0 }, walkers: 0 }), c = W.car, D = W.driver, Q = {}, pad = { device: 'gamepad', easy: false }, keys = { device: 'keyboard', easy: true };
assert.deepEqual([Object.keys(CARS).join(), Object.keys(ENGINES).join()], before, 'the racing cars know nothing of it');
const raw = (o = {}) => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0, ...o }), kmh = () => c.vLocal.z * 3.6;
// The longest level street in town.
const flat = W.lanes.lanes.filter((l) => l.open && l.length > 105 && l.edge.width > 5.5 && Math.max(...[...l.line.p].map(Math.abs)) < T.half - 5).map((l) => { const a = l.line.at(4, {}), b = l.line.at(l.length - 4, {}); let bend = 0; for (let s = 4; s < l.length - 4; s += 2) { l.line.locate(a.x + (b.x - a.x) * s / l.length, a.z + (b.z - a.z) * s / l.length, Q); bend = Math.max(bend, Q.d); } return { l, k: Math.abs(W.S.terrain(b.x, b.z).y - W.S.terrain(a.x, a.z).y) / l.length + bend / 60 }; }).sort((a, b) => a.k - b.k)[0].l;
const start = (lever = 'P', s = 6) => { flat.line.smooth(s, Q); W.place({ x: Q.x, z: Q.z, yaw: Math.atan2(Q.tx, Q.tz) }); W.events.length = 0; W.run(700, raw({ brake: .5 }), pad); if (lever !== 'P') assert.ok(c.select(lever)); };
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
start('D'); { const a = until(() => kmh() > 30, raw({ throttle: 1 }), pad), b = a + until(() => kmh() > 50, raw({ throttle: 1 }), pad); assert.ok(a > 1.7 && a < 2.2, `0-30 in ${a} s`); assert.ok(b > 2.9 && b < 3.6, `0-50 in ${b} s`); assert.ok(c.up.y > .99); assert.ok(c.gear >= 1 && c.gear <= 6); }
start('D'); { const v = [], x = gone(() => { for (let i = 0; i < 12; i++) { W.run(1000, raw(), pad); v.push(kmh()); } }); assert.ok(v.at(-1) > 4 && v.at(-1) < 8, `creeps at ${v.at(-1)} km/h`); assert.ok(x > 8); W.run(1500, raw({ brake: .35 }), pad); assert.ok(Math.abs(kmh()) < .3, 'the brake holds it'); }
start('R', 60); W.run(8000, raw(), pad); assert.ok(kmh() < -3 && kmh() > -8, `backs at ${kmh()} km/h`);
start('N'); W.run(2500, raw({ throttle: .6 }), pad); assert.ok(Math.abs(kmh()) < 2.5, 'nothing happens in N');

// ---- stopping ----
start('D'); roll(30 / 3.6); { const v = kmh(), x = gone(() => until(() => kmh() < .4, raw({ brake: 1 }), pad)); assert.ok(v > 27, 'rolls'); assert.ok(x > 3 && x < 6.5, `from 30 km/h in ${x} m`); }
start('D'); roll(40 / 3.6); { const x = gone(() => until(() => kmh() < .4, raw({ brake: 1 }), pad)); assert.ok(x > 6 && x < 11, `from 40 km/h in ${x} m`); assert.ok(c.up.y > .98); }
start('D'); roll(30 / 3.6); { let hard = 0, was = c.vLocal.z; const x = gone(() => { for (let i = 0; i < 900 && kmh() > .4; i++) { W.run(10, raw({ brake: 1 }), keys); hard = Math.max(hard, (was - c.vLocal.z) / .01); was = c.vLocal.z; } }); assert.ok(x > 6 && x < 13, `with the key held, ${x} m`); assert.ok(hard < 9.5); }

// ---- the lever ----
start(); assert.equal(c.lever, 'P'); D.foot = 0; assert.equal(D.lever(1), false, 'shift lock'); W.run(200, raw({ brake: .4 }), pad); for (const l of LEVERS.slice(1)) { assert.ok(D.lever(1)); assert.equal(c.lever, l); } assert.ok(D.lever(1)); assert.equal(c.lever, 'D'); assert.ok(D.lever(-1) && D.lever(-1) && D.lever(-1)); assert.equal(c.lever, 'P');
start('D'); roll(6); assert.equal(c.select('R'), false, 'not while rolling'); assert.equal(c.select('P'), false); assert.ok(c.select('N')); assert.ok(c.select('D'));
start(); W.run(400, raw({ throttle: 1 }), keys); assert.equal(c.lever, 'D', 'the pedal alone takes it out of P'); start(); W.run(400, raw({ throttle: 1 }), pad); assert.equal(c.lever, 'P', 'unless the lever is worked by hand');
// In P it stays where it is, on the steepest street too.
{ let steep = null; for (const l of W.lanes.lanes) if (l.car && l.length > 20) for (let s = 6; s < l.length - 6; s += 3) { l.line.at(s, Q); if (Math.max(Math.abs(Q.x), Math.abs(Q.z)) > T.half - 8) continue; const g = W.S.terrain(Q.x, Q.z), k = Math.abs(g.gx * Q.tx + g.gz * Q.tz); if (!steep || k > steep.k) steep = { k, x: Q.x, z: Q.z, yaw: Math.atan2(Q.tx, Q.tz) }; } assert.ok(steep.k > .04, 'a slope of ' + steep.k); W.place(steep); W.run(800, raw(), pad); assert.ok(gone(() => W.run(6000, raw(), pad)) < .05, 'P holds on the hill'); }

// ---- steering with keys ----
start('D'); roll(30 / 3.6); { W.run(400, raw({ steer: 1, throttle: .15 }), keys); const a = D.wheel; assert.ok(a > .03 && a < .2, `turns in gently: ${a}`); W.run(500, raw({ throttle: .15 }), keys); assert.ok(Math.abs(D.wheel) < .01, 'and lets go'); }
// Compare input acceleration independently of chassis movement.
function turn(input, how, ms, speed = 0) {
  D.reset();
  for (let i = 0; i < ms; i++) D.steer(.001, input, how.device, 0, null, 1, speed);
  return D.wheel;
}
const early = turn(1, keys, 100), late = turn(1, keys, 400) - turn(1, keys, 300);
assert.ok(late > early * 3);
assert.ok(turn(1, keys, 400, 14) < turn(1, keys, 400, 8));
assert.ok(turn(.9, pad, 200) > 3 * turn(.25, pad, 200));
assert.ok(turn(-.25, pad, 900) < -turn(.25, pad, 400));
assert.equal(turn(1, keys, 1800), c.spec.maxSteer);
D.step(.001, raw(), { device: 'touch', touchAngle: -Math.PI * 2 });
assert.ok(Math.abs(D.wheel * c.spec.steerRatio + Math.PI * 2) < 1e-6);
assert.ok(D.steeringActive);
D.step(.001, raw(), { device: 'touch', touchAngle: 0 });
assert.equal(D.wheel, 0);
assert.ok(D.steeringActive);
// Drive through the same axis mapping and deadzone as a connected pad.
const controls = new Controls();
const stick = { index: 0, id: 'test', axes: [0,0,0,0], buttons: [] };
controls.pads = () => [stick];
const push = x => {
  stick.axes[0] = x;
  controls.poll();
  assert.equal(controls.device, 'gamepad');
  D.reset();
  for (let n = 0; n < 150; n++) D.step(.001, controls.raw, pad);
  return D.wheel;
};
const slight = push(-.3);
assert.ok(slight > 0 && push(-.85) > slight * 2);
assert.equal(push(.3), -slight);
// With no hand input, the remaining tyre forces may still turn the rim.
assert.equal(push(.02), push(0));
assert.ok(!D.steeringActive);
// The tightest turn a car like this can make: about five metres of radius.
start('D', 30); { until(() => D.wheel >= c.spec.maxSteer * .98, raw({ steer: 1, brake: .4 }), { ...pad, wheelTurn: 900 }); W.run(1500, raw({ steer: 1, throttle: .12 }), { ...pad, wheelTurn: 900 }); const r = Math.abs(c.vLocal.z / c.angVel.y); assert.ok(r > 3 && r < 6, `radius ${r} m`); assert.ok(c.angVel.y * D.wheel > 0, 'to the left with +1'); }
for (const v of [40, 50]) { start('D', 20); roll(v / 3.6); W.run(1300, raw({ steer: 1, throttle: .1 }), pad); assert.ok(c.up.y > .93, `stays on its wheels at ${v}`); }

// ---- lamps ----
start('D', 30); D.signal(1); assert.equal(D.side, 1); { let on = 0, flips = 0, was = false; for (let i = 0; i < 7000; i++) { W.run(1, raw({ brake: .5 }), pad); if (D.left) on++; if (!!D.left !== was) { flips++; was = !was; } assert.equal(D.right, 0); } assert.ok(on > 3000 && on < 4300); assert.ok(flips >= 18 && flips <= 21, `flashes ${flips / 2 / 7 * 60} a minute`); }
D.signal(1); assert.equal(D.side, 0, 'again: off'); D.signal(-1); for (let i = 0; i < 40; i++) W.run(50, raw({ steer: -1, brake: .4 }), pad); assert.equal(D.side, -1); for (let i = 0; i < 40; i++) W.run(50, raw({ brake: .4 }), pad); assert.ok(!D.steeringActive && D.wheel < -.45 && D.side === -1, 'the tyres hold the rack while parked');
W.run(3000, raw({ throttle: .14 }), pad);
assert.equal(D.side, 0, 'cancels itself as the wheel unwinds');
D.hazard = true; W.run(100, raw(), pad); assert.ok(D.left && D.right); D.hazard = false;
console.log('town-car OK');
