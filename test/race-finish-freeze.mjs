import assert from 'node:assert/strict';
import { Race } from '../src/sim/race.js';

// The cars keep moving during the four-second wait for the results screen.
const world = {
  track: { length: 1000, layout: { startS: 0 }, ds: 1000, N: 1, hw: [5], racingLine: () => [0] },
  place() {}, events: [], s: -9,
};
const cpu = { ai: { grip: 1 }, s: -17 };
const race = new Race(world, { laps: 1, gridSlot: 'pole', entrants: [
  { player: true, car: {} }, { car: {}, o: cpu },
] });
const [me, other] = race.entrants;
function step(s, rivalS = cpu.s) {
  world.s = s;
  cpu.s = rivalS;
  race.update(world, 0.001);
}
while (race.state === 'grid') step(-9);
step(-0.01, -0.02);
step(0, 0);
for (let k = 1; k <= 50000; k++) step(k / 50, k / 50 - 10 * k / 50000);
assert.ok(Math.abs(me.best - 50) < 1e-8);
assert.equal(other.finish, null);
const finish = me.finish, best = me.best;
world.events.length = 0;

// Roll back across the stripe and forward again 2.5 s after finishing.
// While our record stays final, another car must still be timed normally.
for (let k = 1; k <= 3000; k++) {
  step(1000 + 0.7 * Math.sin(2 * Math.PI * k / 2500), 990 + k / 50);
}
assert.equal(me.finish, finish);
assert.equal(me.best, best);
assert.deepEqual(me.lapTimes, [best]);
assert.equal(me.cross, 2);
assert.ok(Math.abs(other.finish - finish - 0.5) < 1e-8);
assert.deepEqual(world.events.map(e => [e.type, e.player, e.pos]), [['finish', false, 2]]);
assert.deepEqual(race.order(), [me, other]);
console.log('PASS classified finisher stays frozen; trailing entrant still finishes');
