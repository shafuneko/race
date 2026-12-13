import assert from 'node:assert/strict';
import { COURSE_ORDER, LAYOUTS, Track } from '../src/sim/track.js';
import { Timing } from '../src/sim/timing.js';
import { World } from '../src/sim/world.js';

const down = LAYOUTS.haruna, up = LAYOUTS.haruna_up;
assert.equal(COURSE_ORDER.filter(id => id === up.id).length, 1);
assert.equal(up.dem, down.dem);
assert.notEqual(up.id, down.id);
assert.equal(down.startS, 250);
assert.equal(down.sprint.finishS, 8530);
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
for (const [p, index] of [[start, down.sprint.finishS], [finish, down.startS]]) {
  assert.ok(Math.hypot(p.x - down.path[index], p.z - down.path[index + 1]) < 0.1);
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
