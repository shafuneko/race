import assert from 'node:assert/strict';
import { advanceReplayClock, replayDuration, replayIndex } from '../src/game/replay-clock.js';

const hz = 30, finish = 150.028;
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' vs ' + y);
const n = 4502; // 30 Hz through 150 s, followed by the actual finish sample
const duration = replayDuration(finish, n, hz);
assert.equal(duration, finish);
const replay = { t: 150 - 1/60, prevP: [2999, 0, 0], dop: 1.2 };
assert.equal(advanceReplayClock(replay, 1/60, duration), false);
near(replayIndex(replay.t, duration, n, hz), 4500);
assert.equal(advanceReplayClock(replay, 1/60, duration), false);
const f = replayIndex(replay.t, duration, n, hz);
// A 20 m/s source must reach the actual crossing at 3000.56 m.
near(3000 + (f - 4500) * 0.56, 20 * replay.t);
near(replayIndex(finish, duration, n, hz), n - 1);
assert.equal(advanceReplayClock(replay, 1/60, duration), true);
near(replay.t, 150 + 2/60 - finish);
assert.equal(replay.prevP, null);
assert.equal(replay.dop, 1);

// Earlier recordings end at 150.000: stay on the last valid sample, never
// ask for a missing point or loop early. Unknown times use the tape length.
assert.equal(replayDuration(finish, n - 1, hz), finish);
assert.equal(replayIndex(150.02, finish, n - 1, hz), 4500);
for (const missing of [undefined, NaN, 0, 999]) {
  assert.equal(replayDuration(missing, n - 1, hz), 150);
}
for (const fps of [10, 30, 60, 144]) {
  const state = { t: 0 };
  let loops = 0;
  for (let frame = 0; frame < 301 * fps; frame++) {
    if (advanceReplayClock(state, 1 / fps, duration)) loops++;
    const index = replayIndex(state.t, duration, n, hz);
    assert.ok(index >= 0 && index <= n - 1);
  }
  assert.equal(loops, 2);
  near(state.t, 301 - 2 * duration);
}
console.log('PASS finish sample, old tapes, wrap velocity reset and loop remainder');
