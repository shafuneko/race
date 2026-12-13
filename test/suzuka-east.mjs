// node test/suzuka-east.mjs
import assert from 'node:assert/strict';
import { COURSE_ORDER, LAYOUTS, Track } from '../src/sim/track.js';

const id = 'suzuka_east';
assert.equal(COURSE_ORDER.filter(key => key === id).length, 1);
const layout = LAYOUTS[id], east = new Track(layout), full = new Track(LAYOUTS.suzuka);
assert.equal(layout.id, id);
assert.ok(!east.sprint && layout.real && layout.theme === 'circuit');
assert.ok(Math.abs(east.raceLength - 2243) < 15);
assert.ok(layout.startS < layout.sectors[0] && layout.sectors[0] < layout.sectors[1] &&
          layout.sectors[1] < east.length);
for (const [s, gap] of [[layout.spawnS, 140], [layout.quickS, 300]]) {
  assert.ok(Math.abs((layout.startS - s + east.length) % east.length - gap) < 0.2);
}
// Preserve the full circuit's home straight, first two corners and S curves.
for (let d = 0; d < 1900; d += 20) {
  const a = full.poseAt(full.layout.startS + d), b = east.poseAt(layout.startS + d);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z, a.y - b.y) < 1);
}
// The east shortcut must leave the full circuit and form a smooth closed loop.
const link = east.poseAt(east.length - 85), west = full.poseAt(full.layout.startS + east.length - 85);
assert.ok(Math.hypot(link.x - west.x, link.z - west.z) > 100);
for (let i = 0; i < east.N; i++) {
  const next = (i + 1) % east.N;
  assert.ok(Math.abs(east.y[next] - east.y[i]) < 0.12);
  assert.ok(Math.abs(east.k[i]) < 0.05 && east.hw[i] > 5 && east.hw[i] < 8);
  const hit = east.project(east.x[i], east.z[i], null, {});
  assert.ok(Math.abs(hit.d) < 0.01 && Math.min(Math.abs(hit.s - i * east.ds),
    east.length - Math.abs(hit.s - i * east.ds)) < 0.01);
}
console.log('Suzuka East:', east.raceLength.toFixed(1), 'm, geometry and timing OK');
