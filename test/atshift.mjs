// AT gearbox behaviour on a lap driven by the racing-line AI: logs every gear change
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
const MU = +(process.argv[2] || 0.95);
const w = new World(); const car = w.car; car.setSpec(buildSpec('F', 'RWD', null, process.argv[3] || 'I6_NA')); car.tc = true; car.auto = true;
const tr = w.track, N = tr.N, rl = tr.racingLine();
const X = new Float64Array(N), Z = new Float64Array(N), K = new Float64Array(N);
for (let i = 0; i < N; i++) { X[i] = tr.x[i] + tr.lx[i] * rl[i]; Z[i] = tr.z[i] + tr.lz[i] * rl[i]; }
for (let i = 0; i < N; i++) { const a = (i - 5 + N) % N, b = (i + 5) % N; const ax = X[i] - X[a], az = Z[i] - Z[a], bx = X[b] - X[i], bz = Z[b] - Z[i]; K[i] = Math.abs(2 * (ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(X[b] - X[a], Z[b] - Z[a]))); }
const vmax = new Float64Array(N);
for (let i = 0; i < N; i++) { let k = 0; for (let j = -2; j <= 2; j++) k = Math.max(k, K[(i + j + N) % N]); vmax[i] = Math.min(80, Math.sqrt(MU * 9.81 / Math.max(k, 1e-4))); }
for (let p = 0; p < 3; p++) for (let i = N - 1; i >= 0; i--) { const nx = vmax[(i + 1) % N]; vmax[i] = Math.min(vmax[i], Math.sqrt(nx * nx + 2 * 0.9 * MU * 9.81)); }
w.quickStart();
let laps = 0, t = 0, lastG = car.gear, lastT = 0, log = [], lim = 0, quick = 0, stall = 0;
for (let st = 0; st < 200000 && laps < 1; st++) {
  const s = w.s ?? 0, i = Math.floor(s / tr.ds) % N, v = car.vLocal.z;
  const look = Math.max(4.5, v * 0.3), j = Math.floor((s + look) / tr.ds) % N;
  const dx = X[j] - car.pos.x, dz = Z[j] - car.pos.z;
  const al = Math.atan2(dx * car.left.x + dz * car.left.z, dx * car.fwd.x + dz * car.fwd.z);
  car.input.steer = Math.max(-1, Math.min(1, Math.atan(2 * 2.57 * Math.sin(al) / look) / car.spec.maxSteer));
  const err = vmax[(i + Math.floor(v * 0.25)) % N] - v;
  car.input.throttle = Math.max(0, Math.min(1, err * 0.8 + 0.3)); car.input.brake = err < -0.4 ? Math.min(1, -err * 0.3) : 0;
  w.step(); t += DT;
  for (const e of w.events) if (e.type === 'lap') { laps++; console.log('lap', e.lap.time.toFixed(2)); }
  w.events.length = 0;
  if (car.limiterCut) lim += DT;
  if (car.rpm < car.spec.idleRpm * 0.9) stall += DT;
  if (car.gear !== lastG) {
    const dtg = t - lastT; if (dtg < 0.6) quick++;
    log.push(`${t.toFixed(2)}s ${lastG}->${car.gear} rpm ${car.rpm | 0} v ${(v * 3.6) | 0}km/h thr ${car.input.throttle.toFixed(2)} brk ${car.input.brake.toFixed(2)} (+${dtg.toFixed(2)}s)`);
    lastG = car.gear; lastT = t;
  }
}
console.log(log.join('\n'));
console.log(`shifts ${log.length}, within 0.6s of previous: ${quick}, limiter time ${lim.toFixed(2)}s, below-idle ${stall.toFixed(2)}s`);
console.log('end t', t.toFixed(1), 'v', (car.vLocal.z*3.6).toFixed(1), 'gear', car.gear, 'rpm', car.rpm|0, 'thr', car.input.throttle, 's', w.s, 'cool', car._atCool, 'shiftT', car.shiftTimer);
