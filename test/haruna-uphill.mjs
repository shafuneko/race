import assert from 'node:assert/strict';
import { COURSE_ORDER, LAYOUTS, Track } from '../src/sim/track.js';
import { Timing } from '../src/sim/timing.js';
import { World } from '../src/sim/world.js';

const down = LAYOUTS.haruna, up = LAYOUTS.haruna_up;
assert.equal(COURSE_ORDER.filter(id => id === up.id).length, 1);
assert.equal(up.dem, down.dem);
assert.notEqual(up.id, down.id);
const downhill = new Track(down);
const track = new Track(up), { finishS, hidden } = up.sprint;
const [end] = hidden[0];
assert.ok(up.quickS > 0 && up.quickS < up.spawnS && up.spawnS < up.startS);
assert.ok(track.raceLength > 8200 && track.raceLength < 8300);
assert.ok(end - finishS >= 240);
assert.ok(track.isHidden(end + 5) && track.isHidden(track.length - 2));
for (let s = 0; s < end - 1; s += 2) {
  assert.ok(!track.isHidden(s));
  assert.ok(Number.isFinite(track.poseAt(s).y));
}
const start = track.poseAt(up.startS), finish = track.poseAt(finishS);
assert.ok(Math.abs(track.raceLength - downhill.raceLength) < 1e-6);
for (let i = 0; i <= 1000; i++) {
  const d = downhill.raceLength * i / 1000;
  const a = downhill.poseAt(down.startS + d), b = track.poseAt(finishS - d);
  // Each direction is independently resampled to 1 m; micro-bumps also differ.
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.05, 'route mismatch at ' + d);
  assert.ok(Math.abs(a.y - b.y) < 0.02, 'elevation mismatch at ' + d);
}
assert.ok(finish.y - start.y > 440 && finish.y - start.y < 470);
const timing = new Timing(track), events = [];
for (let s = up.spawnS; s <= finishS + 20; s += 5) timing.update(s / 25, s, false, events);
assert.deepEqual(events.map(e => e.type), ['start', 'sector', 'sector', 'lap', 'best']);
assert.ok(events[3].sprint && timing.finished);
const world = new World(undefined, up);
for (const s of [up.spawnS, up.quickS]) {
  if (s === up.quickS) world.quickStart();
  world.step();
  assert.ok(Math.abs(world.s - s) < 1 && !track.isHidden(world.s));
}
console.log('Haruna uphill: %d m, +%d m; grid, flying start, sectors and finish OK',
  Math.round(track.raceLength), Math.round(finish.y - start.y));
