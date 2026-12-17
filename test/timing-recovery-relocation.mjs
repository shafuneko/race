import assert from 'node:assert/strict';
import { Timing } from '../src/sim/timing.js';
import { World } from '../src/sim/world.js';

function setup(sprint = false) {
  const layout = { startS: 20, sectors: [80, 130] };
  const track = { length: 240, layout, sprint: sprint ? { finishS: 190 } : null };
  const timing = new Timing(track);
  const events = [];
  let clock = 0;
  const tick = s => timing.update(clock += 0.001, s, false, events);
  const recover = (from, to) => {
    let projectedS = from;
    const fixture = {
      timing,
      track: {
        hw: [6],
        project: () => ({ i: 0, s: projectedS, d: 8 }),
        poseAt: () => ({ i: 0, x: 0, y: 0, z: 0, yaw: 0 }),
      },
      car: {
        pos: { x: 0, z: 0 },
        input: { throttle: 0 },
        wheels: [{ hint: {} }],
        reset: () => { projectedS = to; },
        step: () => {},
      },
    };
    // Substitute only geometry/settling; use the game's actual recovery and timing.
    World.prototype.recover.call(fixture);
  };
  return { timing, events, tick, recover };
}

for (const sprint of [false, true]) {
  // No start event from relocation, but do start on the first genuine
  // physics tick after recovery when the car is still behind the line.
  {
    const { timing, events, tick, recover } = setup(sprint);
    tick(19.9);
    recover(19.9, 20.1);
    tick(20.1);
    assert.deepEqual(events, []);
    assert.equal(timing.lapActive, false);
    assert.equal(timing.invalid, true);
    tick(19.7);
    recover(19.7, 19.8);
    tick(20.1);
    assert.deepEqual(events.map(e => e.type), ['start']);
    assert.equal(timing.lapActive, true);
    assert.equal(timing.invalid, false);
  }
  {
    const { timing, events, tick, recover } = setup(sprint);
    [19.9, 20.1, 55, 79.9].forEach(tick);
    recover(79.9, 80.1);
    tick(80.1);
    assert.deepEqual(events.map(e => e.type), ['start']);
    assert.deepEqual(timing.sectorTimes, []);
    assert.equal(timing.invalid, true);
  }
  {
    const { timing, events, tick, recover } = setup(sprint);
    const oldBest = { time: 60 };
    timing.best = oldBest;
    [19.9, 20.1, 55, 80.1, 105, 130.1, 155, 175].forEach(tick);
    if (!sprint) [200, 220, 0].forEach(tick);
    const before = sprint ? 189.9 : 19.9;
    const after = sprint ? 190.1 : 20.1;
    tick(before);
    recover(before, after);
    tick(after);
    assert.deepEqual(events.map(e => e.type), ['start', 'sector', 'sector']);
    assert.equal(timing.lastLap, null);
    assert.equal(timing.best, oldBest);
    assert.equal(timing.finished, false);
  }
}
console.log('Recovery cannot start, split or finish a timed run without a driven crossing');
