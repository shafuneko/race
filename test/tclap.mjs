// aggressive AI: full throttle whenever below the speed profile -> stresses TC on corner exits
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
const [motor = 'I6_NA', mode = 'new', drive = 'RWD', mu = '1.05'] = process.argv.slice(2), MU = +mu;
import { LAYOUTS as _LY } from '../src/sim/track.js';
const w = new World(undefined, process.env.COURSE ? _LY[process.env.COURSE] : undefined); const car = w.car; car.setSpec(buildSpec('F', drive, null, motor, process.env.CAR || 'KAZE_GT')); car.tc = mode !== 'off'; car.tcLegacy = mode === 'old'; car.auto = true; car.driftAssist = !!process.env.DA;
const tr = w.track, N = tr.N, rl = tr.racingLine();
const X = new Float64Array(N), Z = new Float64Array(N), K = new Float64Array(N);
for (let i = 0; i < N; i++) { X[i] = tr.x[i] + tr.lx[i] * rl[i]; Z[i] = tr.z[i] + tr.lz[i] * rl[i]; }
for (let i = 0; i < N; i++) { const a = (i - 5 + N) % N, b = (i + 5) % N; const ax = X[i] - X[a], az = Z[i] - Z[a], bx = X[b] - X[i], bz = Z[b] - Z[i]; K[i] = Math.abs(2 * (ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(X[b] - X[a], Z[b] - Z[a]))); }
const vmax = new Float64Array(N);
for (let i = 0; i < N; i++) { let k = 0; for (let j = -2; j <= 2; j++) k = Math.max(k, K[(i + j + N) % N]); vmax[i] = Math.min(85, Math.sqrt(MU * 9.81 / Math.max(k, 1e-4))); }
for (let p = 0; p < 3; p++) for (let i = N - 1; i >= 0; i--) { const nx = vmax[(i + 1) % N]; vmax[i] = Math.min(vmax[i], Math.sqrt(nx * nx + 2 * 0.95 * MU * 9.81)); }
w.quickStart(); w.step();
let laps = 0, t = 0, offs = 0, maxBeta = 0, slideT = 0, spin = 0, cutT = 0, kSum = 0, kN = 0, lapT = null;
for (let st = 0; st < 160000 && laps < 1; st++) {
  const s = w.s, i = Math.floor(s / tr.ds) % N, v = car.vLocal.z;
  const look = Math.max(5, v * 0.33), j = Math.floor((s + look) / tr.ds) % N;
  const dx = X[j] - car.pos.x, dz = Z[j] - car.pos.z;
  const al = Math.atan2(dx * car.left.x + dz * car.left.z, dx * car.fwd.x + dz * car.fwd.z);
  const beta = v > 3 ? Math.atan2(car.vLocal.x, v) : 0;
  car.input.steer = Math.max(-1, Math.min(1, (Math.atan(2 * 2.57 * Math.sin(al) / look) + beta * 0.7) / car.spec.maxSteer));
  const err = vmax[(i + Math.floor(v * 0.25)) % N] - v;
  car.input.throttle = err > 0 ? 1 : 0; car.input.brake = err < -0.5 ? Math.min(1, -err * 0.35) : 0;
  w.step(); t += DT;
  for (const e of w.events) if (e.type === 'lap') { laps++; lapT = e.lap.time; }
  w.events.length = 0;
  const b = Math.abs(beta) * 57.3; maxBeta = Math.max(maxBeta, b); if (b > 6) slideT += DT; if (b > 40) { spin++; break; }
  if ((car._tcCut || 0) > 0.05) cutT += DT;
  for (const q of car.wheels) if (q.driven && car.input.throttle > 0.5) { kSum += Math.max(0, q.kappa / car.tireR.kPeak); kN++; }
  if (Math.abs(w.d) > tr.hw[w.proj.i] + 0.5) offs++;
}
console.log(`${motor.padEnd(9)} ${drive} TC ${mode.padEnd(3)} | ${lapT ? 'lap ' + lapT.toFixed(2) + 's' : 'DNF t=' + t.toFixed(0)} | spin ${spin} | 横滑り>6° ${slideT.toFixed(1)}s max ${maxBeta.toFixed(1)}° | TC介入 ${cutT.toFixed(1)}s | 全開時の空転 ${(kSum / Math.max(1, kN)).toFixed(2)}×peak | off ${offs}`);
