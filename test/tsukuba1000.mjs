import assert from 'node:assert/strict';
import { COURSE_ORDER, LAYOUTS, Track } from '../src/sim/track.js';

const id = 'tsukuba1000';
const layout = LAYOUTS[id];
assert.equal(COURSE_ORDER.filter(course => course === id).length, 1);
assert.equal(layout.real, true);
assert.equal(layout.theme, 'circuit');
const track = new Track(layout);
assert.ok(track.length > 1000 && track.length < 1070, `four-wheel layout length: ${track.length}`);
const signedArea2 = track.x.reduce((sum, x, i) => {
  const j = (i + 1) % track.N;
  return sum + x * track.z[j] - track.x[j] * track.z[i];
}, 0);
assert.ok(signedArea2 > 0, 'clockwise in east/south map coordinates');
for (const s of [layout.startS, layout.spawnS, layout.quickS, ...layout.sectors]) {
  assert.ok(s >= 0 && s < track.length);
  const pose = track.poseAt(s, 0);
  assert.ok([pose.x, pose.y, pose.z].every(Number.isFinite));
}
const along = s => (s - layout.startS + track.length) % track.length;
assert.ok(along(layout.sectors[0]) < along(layout.sectors[1]));
assert.ok(Math.abs(along(layout.spawnS) - (track.length - 60)) < 1);
console.log(`OK ${id}, ${track.length.toFixed(1)} m`);
