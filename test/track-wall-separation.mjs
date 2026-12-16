import assert from 'node:assert/strict';
import { Track, LAYOUTS, SURF } from '../src/sim/track.js';
import { World, DT } from '../src/sim/world.js';
import { V3 } from '../src/sim/dmath.js';

// A controlled straight excursion from the right edge, normal to the road.
// Check the player's CG against the OTHER carriageway before first contact.
function excursion(layout, i, otherIndex) {
  const world = new World(undefined, layout, null, { tireMode: 'r5' });
  const { track, car } = world, start = track.poseAt(i * track.ds, -4.5);
  car.reset(new V3(start.x, start.y + 0.5, start.z), start.yaw - Math.PI / 2);
  for (const wheel of car.wheels) wheel.hint.i = i;
  world.carHint.i = i;
  car.input.brake = 0.25;
  for (let step = 0; step < 600; step++) car.step(DT);
  car.input.brake = 0;
  const speed = 28;
  car.vel.set(car.fwd.x * speed, car.fwd.y * speed, car.fwd.z * speed);
  for (const wheel of car.wheels) { wheel.omega = speed / wheel.Rl; wheel.prevHv.copy(car.vel); }
  car.gear = 3;
  car.engineW = speed / car.spec.wheelRadius * car.gearRatio(3);
  let clearance = Infinity;
  for (let step = 0; step < 1200; step++) {
    world.step();
    const p = track.project(car.pos.x, car.pos.z, { i: otherIndex }, {});
    clearance = Math.min(clearance, Math.abs(p.d) - track.hw[p.i]);
    if (car.wallHit > 0) return clearance;
  }
  assert.fail(layout.id + ': expected an impact');
}

for (const [id, i] of [['tsukuba', 136], ['tsukuba1000', 643]]) {
  const layout = JSON.parse(JSON.stringify(LAYOUTS[id]));
  const track = new Track(layout);
  const before = new Track({ ...layout, infieldGap: 0 });
  for (const key of ['x', 'z', 'y', 'bank', 'hw', 'runL', 'runR', 'curbL', 'curbR']) {
    assert.deepEqual(track[key], before[key], id + ': changed the road itself: ' + key);
  }
  const s = i * track.ds, original = before.poseAt(s, -before.wallR[i]);
  const other = before.project(original.x, original.z, null, {});
  assert.ok(Math.abs(other.s - s) > 350 && Math.abs(other.d) < before.hw[other.i]);
  assert.equal(track.query(original.x, original.z, { i: other.i }, {}).type, SURF.ASPHALT);
  assert.equal(track.wallAt(original.x, original.z, { i: other.i }), null);
  // The wall must stop traffic on the first leg BEFORE reaching the other road.
  const inside = track.poseAt(s, -track.wallR[i] + 0.2);
  const outside = track.poseAt(s, -track.wallR[i] - 0.2);
  assert.equal(track.wallAt(inside.x, inside.z, { i }), null);
  const hit = track.wallAt(outside.x, outside.z, { i });
  assert.ok(hit && Math.abs(hit.pen - 0.2) < 0.01 && hit.nx * track.lx[i] + hit.nz * track.lz[i] > 0.99);

  const oldClearance = excursion(before.layout, i, other.i);
  const newClearance = excursion(layout, i, other.i);
  assert.ok(oldClearance < 0 && newClearance > 3, id + ': neighboring road not protected');
  console.log(id, 'R5 clearance before/after (m):', oldClearance, newClearance);

  // Independent all-pairs check, without Track.grid or Track.project.
  const { N, ds, x, z, lx, lz, hw, wallL, wallR } = track;
  let minClearance = Infinity;
  for (const side of [1, -1]) {
    const wall = side > 0 ? wallL : wallR;
    for (let a = 0; a < N; a++) {
      assert.ok(wall[a] >= hw[a] + 3.5 - 1e-5);
      assert.ok(Math.abs(wall[a] - wall[(a + 1) % N]) <= ds / 3 + 1e-5);
      const px = x[a] + side * lx[a] * wall[a], pz = z[a] + side * lz[a] * wall[a];
      for (let b = 0; b < N; b++) {
        const steps = Math.abs(a - b);
        if (Math.min(steps, N - steps) * ds < 40) continue;
        const distance = Math.sqrt((px - x[b]) ** 2 + (pz - z[b]) ** 2);
        minClearance = Math.min(minClearance, distance - hw[b]);
        if (distance < wall[a] + 3.2 - 1e-5) assert.fail(id + ': wall crosses toward ' + b + ' at ' + a);
      }
    }
  }
  console.log(id, 'minimum wall clearance from another road edge (m):', minClearance);
}
