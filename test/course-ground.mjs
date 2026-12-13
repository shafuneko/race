// Course ground check (no three.js): a bumpy ground grid laid over each circuit must end up under the
// road / curb / runoff ribbons after sinkUnderBand, and a flattened prop footprint must sit on it.
import assert from 'node:assert/strict';
import { LAYOUTS, Track } from '../src/sim/track.js';
import { gridOf, sinkUnderBand, footprint, flatten, fitPaddock } from '../src/game/ground.js';

let fail = 0;
const ids = Object.keys(LAYOUTS).filter((id) => !['highway', 'touge'].includes(LAYOUTS[id].theme));
for (const id of ids) {
  const track = new Track(LAYOUTS[id]);
  const N = track.N, ds = track.ds, hid = track.hiddenI;
  const H = (i, d) => track._heightAt(i, 0, d, i * ds, null);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < N; i++) { x0 = Math.min(x0, track.x[i]); x1 = Math.max(x1, track.x[i]); z0 = Math.min(z0, track.z[i]); z1 = Math.max(z1, track.z[i]); }
  x0 -= 80; z0 -= 80; x1 += 80; z1 += 80;
  const cell = 12, nx = Math.ceil((x1 - x0) / cell), nz = Math.ceil((z1 - z0) / cell), arr = new Float32Array((nx + 1) * (nz + 1) * 3);
  // ground = nearest centreline height + up to 3 m of bumps, so it pokes through the ribbons before the fix
  for (let iz = 0, k = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++, k++) {
    const x = x0 + ix * cell, z = z0 + iz * cell;
    let bi = 0, bd = Infinity;
    for (let i = 0; i < N; i += 4) { if (hid[i]) continue; const d = (x - track.x[i]) ** 2 + (z - track.z[i]) ** 2; if (d < bd) { bd = d; bi = i; } }
    arr[k * 3] = x; arr[k * 3 + 2] = z; arr[k * 3 + 1] = track.y[bi] + 1.5 + 1.5 * Math.sin(x * 0.07) * Math.cos(z * 0.05);
  }
  const grid = gridOf(arr, nx, nz);
  const band = (i, side) => (side > 0 ? track.wallL[i] : track.wallR[i]) + 1.5;
  sinkUnderBand(grid, track, hid, band, H, 0.4);
  let worst = -Infinity;
  for (let i = 0; i < N; i += 3) {
    if (hid[i]) continue;
    for (const side of [1, -1]) for (let k = 0; k <= 10; k++) {
      const d = side * k / 10 * band(i, side), x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
      worst = Math.max(worst, grid.at(x, z) - H(i, d));
    }
  }
  // a 40 x 20 m box beside the track: after flatten its whole footprint is at or below its base
  const i = Math.floor(N / 3), p = track.poseAt(i * ds, -(track.wallR[i] + 30));
  const f = footprint(p, 20, -10, 10, (x, z) => ({ y: grid.at(x, z), onTrack: false }));
  flatten(grid, p, 20, -10, 10, f.lo - 0.05);
  const g = footprint(p, 20, -10, 10, (x, z) => ({ y: grid.at(x, z), onTrack: false }));
  const ok = worst <= -0.3 && g.hi <= f.lo - 0.05 + 1e-4;
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id.padEnd(10)} ground vs ribbon max ${worst.toFixed(2)} m, prop footprint ${(g.hi - f.lo).toFixed(2)} m`);
}
if (fail) { console.error(`${fail} course(s) failed`); process.exit(1); }

// A rotated grandstand and neighbouring pit start on a hillside, with a narrow hollow
// beneath the seats. All grading must finish before footings are measured.
for (const cell of [12, 18]) {
  const n = 16, arr = new Float32Array((n + 1) ** 2 * 3);
  for (let j = 0, k = 0; j <= n; j++) for (let i = 0; i <= n; i++, k += 3) {
    arr[k] = (i - 8) * cell;
    arr[k + 1] = i === 7 && j === 9 ? -8 : 0.075 * arr[k] + 3;
    arr[k + 2] = (j - 8) * cell;
  }
  const grid = gridOf(arr, n, n), before = arr.slice();
  const pads = [
    { x: 0, z: 0, yaw: Math.PI / 4, width: 56.2, depth: 15, y: 1 },
    { x: 33, z: -33, yaw: Math.PI / 4, width: 34.2, depth: 16.2, y: -1 },
  ];
  const bottom = fitPaddock(grid, pads);
  assert.ok(bottom[0] < -8, 'footing must reach below the hollow');
  for (let k = 1; k < arr.length; k += 3) assert.ok(arr[k] <= before[k], 'never raise terrain into a road');
  pads.forEach((p, i) => {
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    for (let u = -50; u <= 50; u++) for (let v = -16; v <= 16; v++) {
      const a = p.width * u / 100, b = p.depth * v / 32;
      const y = grid.at(p.x + a * c + b * s, p.z - a * s + b * c);
      assert.ok(bottom[i] < y && y < p.y, 'the foundation must span the rendered terrain');
    }
  });
  console.log('ok   paddock on ' + cell + ' m grid');
}
