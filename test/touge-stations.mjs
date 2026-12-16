import assert from 'node:assert/strict';
import { LAYOUTS, Track } from '../src/sim/track.js';
import { Timing } from '../src/sim/timing.js';
import { courseKeys } from '../src/game/course-keys.js';
import haruna from '../src/data/courses/haruna.json' with { type: 'json' };
import turnpike from '../src/data/courses/turnpike.json' with { type: 'json' };

for (const source of [haruna, turnpike]) {
  // JSON round-trip, as in the generated browser layouts.
  const layout = JSON.parse(JSON.stringify(LAYOUTS[source.id]));
  const track = new Track(layout);
  const { startS, spawnS, quickS, sectors, sprint: { finishS, hidden } } = layout;
  const [[end, total]] = hidden;
  const anchor = (s, index) => {
    const p = track.poseAt(s);
    assert.ok(Math.hypot(p.x - source.path[index], p.z - source.path[index + 1]) < 0.05,
      source.id + ' station not on the source vertex: ' + index);
  };
  anchor(startS, source.startS);
  anchor(finishS, source.sprint.finishS);
  anchor(end, source.sprint.hidden[0][0]);
  assert.ok(Math.abs(total - track.length) < 1e-6);
  assert.ok(Math.abs(end - finishS - 300) < 0.05);
  assert.ok(!track.isHidden(end - 2) && track.isHidden(end + 2));
  assert.ok(quickS > 0 && quickS < spawnS && spawnS < startS);
  for (let slot = 0; slot < 8; slot++) assert.ok(!track.isHidden(startS - 9 - 8 * slot));
  for (const [i, s] of sectors.entries()) {
    assert.ok(Math.abs(s - startS - (i + 1) * track.raceLength / 3) < 1e-6);
  }

  // Recover the station by projecting the original x,z, not by reusing
  // the production distance table. Allow for resampling and road bumps.
  const hint = { i: Math.floor(startS / track.ds) };
  let maxError = 0;
  for (const [index, y] of source.elevation) {
    if (index < source.startS || index > source.sprint.finishS) continue;
    const p = track.project(source.path[index], source.path[index + 1], hint, {});
    maxError = Math.max(maxError, Math.abs(track.poseAt(p.s).y - y));
  }
  assert.ok(maxError < 0.01, source.id + ' elevation error: ' + maxError);
  const clock = new Timing(track), events = [];
  for (let s = spawnS; s <= finishS + 10; s += 5) clock.update(s / 25, s, false, events);
  assert.deepEqual(events.map(e => e.type), ['start', 'sector', 'sector', 'lap', 'best']);
  assert.ok(Math.abs(clock.lastLap.time - track.raceLength / 25) < 0.21);
  console.log(source.id, 'race m:', track.raceLength, 'max elevation error m:', maxError);
}

const settings = { engine: 'F', drive: 'RWD', motor: 'I6_NA', car: 'TOY_86' };
for (const id of ['kirishima', 'sugo', 'haruna', 'haruna_up', 'turnpike']) {
  const { curCode, codeOf, setupCode } = courseKeys(LAYOUTS[id], settings);
  const prefix = id === 'kirishima' ? '' : id + ':';
  const revision = id === 'haruna' || id === 'turnpike' ? 'v2:' : '';
  assert.equal(setupCode(), prefix + 'TOY_86');
  assert.equal(curCode(), prefix + revision + 'TOY_86');
  assert.equal(codeOf('F', 'RWD', 'I6_NA', 'KAZE_GT'), prefix + revision + 'FR');
  settings.car = 'KAZE_GT';
  assert.equal(curCode(), prefix + revision + 'FR');
  assert.equal(setupCode(), prefix + 'FR');
  settings.car = 'TOY_86';
}
