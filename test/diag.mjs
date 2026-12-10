// Ride & grip diagnostics on the real track, driven by the racing-line AI.
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
const MU = +(process.argv[2] || 0.8);
const w = new World(); const car = w.car; car.setSpec(buildSpec('F', 'RWD')); car.tc = true;
const tr = w.track, N = tr.N, rl = tr.racingLine();
const X = new Float64Array(N), Z = new Float64Array(N), K = new Float64Array(N);
for (let i = 0; i < N; i++) { X[i] = tr.x[i] + tr.lx[i] * rl[i]; Z[i] = tr.z[i] + tr.lz[i] * rl[i]; }
for (let i = 0; i < N; i++) { const a = (i - 5 + N) % N, b = (i + 5) % N; const ax = X[i] - X[a], az = Z[i] - Z[a], bx = X[b] - X[i], bz = Z[b] - Z[i]; K[i] = Math.abs(2 * (ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(X[b] - X[a], Z[b] - Z[a]))); }
const vmax = new Float64Array(N);
for (let i = 0; i < N; i++) { let k = 0; for (let j = -2; j <= 2; j++) k = Math.max(k, K[(i + j + N) % N]); vmax[i] = Math.min(80, Math.sqrt(MU * 9.81 / Math.max(k, 1e-4))); }
for (let p = 0; p < 3; p++) for (let i = N - 1; i >= 0; i--) { const nx = vmax[(i + 1) % N]; vmax[i] = Math.min(vmax[i], Math.sqrt(nx * nx + 2 * 0.8 * MU * 9.81)); }
w.quickStart();
const S = { n: 0, air: 0, bump: 0, droop: 0, fz: [], az2: 0, p2: 0, maxLat: 0, offs: 0, util: 0, temps: [] };
let prevVy = car.vel.y, laps = 0;
for (let st = 0; st < 200000 && laps < 1; st++) {
  const s = w.s ?? 0, i = Math.floor(s / tr.ds) % N, v = car.vLocal.z;
  const look = Math.max(4.5, v * 0.3), j = Math.floor((s + look) / tr.ds) % N;
  const dx = X[j] - car.pos.x, dz = Z[j] - car.pos.z;
  const al = Math.atan2(dx * car.left.x + dz * car.left.z, dx * car.fwd.x + dz * car.fwd.z);
  car.input.steer = Math.max(-1, Math.min(1, Math.atan(2 * 2.57 * Math.sin(al) / look) / car.spec.maxSteer));
  const err = vmax[(i + Math.floor(v * 0.25)) % N] - v;
  car.input.throttle = Math.max(0, Math.min(1, err * 0.8 + 0.3)); car.input.brake = err < -0.4 ? Math.min(1, -err * 0.3) : 0;
  w.step();
  for (const e of w.events) if (e.type === 'lap') { laps++; console.log('lap', e.lap.time.toFixed(2), e.lap.invalid ? 'INVALID' : ''); }
  w.events.length = 0;
  if (Math.abs(w.d) < tr.hw[w.proj.i]) {
    S.n++;
    const az = (car.vel.y - prevVy) / DT; S.az2 += az * az;
    const wb = car.q.irotate(car.angVel, { x: 0, y: 0, z: 0 }); S.p2 += wb.x * wb.x;
    for (const q of car.wheels) { S.fz.push(q.Fz); if (q.Fz <= 0) S.air++; if (q.s < q.sBump) S.bump++; if (q.s >= q.sMax - 1e-4) S.droop++; }
    S.maxLat = Math.max(S.maxLat, Math.abs(car.acc.x * car.left.x + car.acc.z * car.left.z) / 9.81);
  } else S.offs++;
  prevVy = car.vel.y;
}
const m = S.fz.reduce((a, b) => a + b, 0) / S.fz.length, sd = Math.sqrt(S.fz.reduce((a, b) => a + (b - m) ** 2, 0) / S.fz.length);
console.log(`on-track steps ${S.n} off ${S.offs} | heave RMS ${Math.sqrt(S.az2 / S.n).toFixed(2)} m/s² pitchRate RMS ${(Math.sqrt(S.p2 / S.n) * 57.3).toFixed(1)}°/s | Fz sd ${(sd / m * 100).toFixed(1)}% airborne ${(S.air / S.fz.length * 100).toFixed(2)}% bumpstop ${(S.bump / S.fz.length * 100).toFixed(2)}% fullDroop ${(S.droop / S.fz.length * 100).toFixed(2)}% | maxLat ${S.maxLat.toFixed(2)}G`);
console.log('temps', car.wheels.map((q) => q.therm.zone.map((z) => z.toFixed(0)).join('/') + ` grip ${q.therm.gripFactor().toFixed(3)} p ${q.therm.pressure.toFixed(0)}`).join(' | '));
