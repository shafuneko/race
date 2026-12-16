import assert from 'node:assert/strict';
import { Timing } from '../src/sim/timing.js';
import { sprintReturnDue } from '../src/game/sprint-return.js';

const tm = new Timing({
  length: 5000, layout: { startS: 0, sectors: [1000, 2000] }, sprint: { finishS: 3000 },
});
function run(start) {
  const events = [];
  tm.update(start - 0.001, -0.02, false, events);
  tm.update(start, 0, false, events);
  tm.update(start + 149.999, 2999.98, false, events);
  tm.update(start + 150, 3000, false, events);
  assert.ok(events.some(e => e.type === 'lap' && e.sprint));
}
run(10);
assert.equal(sprintReturnDue(tm, 164.999), false);
assert.equal(sprintReturnDue(tm, 165), true);

// The same reset is used by World.quickStart(), World.respawn(), and the road end.
tm.reset();
assert.equal(tm.lastLap.time, 150);
assert.equal(sprintReturnDue(tm, 165), false);
tm.update(161, -0.02, false, []);
tm.update(161.001, 0, false, []);
assert.equal(tm.lapActive, true);
assert.equal(sprintReturnDue(tm, 165), false);
tm.reset();
run(170);
assert.equal(sprintReturnDue(tm, 324.999), false);
assert.equal(sprintReturnDue(tm, 325), true);
console.log('PASS sprint return belongs only to the finished attempt');
