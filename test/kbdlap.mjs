// lap driven through the real Controls with KEYBOARD-like on/off steering (PWM) to check the assist + rack
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { Controls } from '../src/game/input.js';
const lvl = process.argv[2] || 'std', MU = +(process.argv[3] || 0.95), MOTOR = process.argv[4] || 'I6_NA', TCM = process.argv[5] || 'new';
const w = new World(); const car = w.car; car.setSpec(buildSpec('F', 'RWD', null, MOTOR, process.env.CAR || 'KAZE_GT')); car.tc = TCM !== 'off'; car.tcSport = TCM === 'sport'; car.tcLegacy = TCM === 'old'; car.auto = true;
const ct = new Controls(); ct.settings = { assistLevel: lvl, steerAssist: lvl !== 'off' }; ct.device = 'keyboard';
const tr = w.track, N = tr.N, rl = tr.racingLine();
const X = new Float64Array(N), Z = new Float64Array(N), K = new Float64Array(N);
for (let i = 0; i < N; i++) { X[i] = tr.x[i] + tr.lx[i] * rl[i]; Z[i] = tr.z[i] + tr.lz[i] * rl[i]; }
for (let i = 0; i < N; i++) { const a = (i - 5 + N) % N, b = (i + 5) % N; const ax = X[i] - X[a], az = Z[i] - Z[a], bx = X[b] - X[i], bz = Z[b] - Z[i]; K[i] = Math.abs(2 * (ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(X[b] - X[a], Z[b] - Z[a]))); }
const vmax = new Float64Array(N);
for (let i = 0; i < N; i++) { let k = 0; for (let j = -2; j <= 2; j++) k = Math.max(k, K[(i + j + N) % N]); vmax[i] = Math.min(80, Math.sqrt(MU * 9.81 / Math.max(k, 1e-4))); }
for (let p = 0; p < 3; p++) for (let i = N - 1; i >= 0; i--) { const nx = vmax[(i + 1) % N]; vmax[i] = Math.min(vmax[i], Math.sqrt(nx * nx + 2 * 0.9 * MU * 9.81)); }
w.quickStart(); w.step();
let t = 0, offs = 0, laps = 0, maxDev = 0, maxBeta = 0, slideT = 0, spin = 0; const hist = []; const ph = { thr: 0, brk: 0, coast: 0, downshift: 0 }; let lastG = 0, dsT = 9;
for (let st = 0; st < 200000 && laps < 1; st++) {
  const s = w.s, i = Math.floor(s / tr.ds) % N, v = car.vLocal.z;
  const look = Math.max(5, v * 0.35), j = Math.floor((s + look) / tr.ds) % N;
  const dx = X[j] - car.pos.x, dz = Z[j] - car.pos.z;
  const al = Math.atan2(dx * car.left.x + dz * car.left.z, dx * car.fwd.x + dz * car.fwd.z);
  // desired normalized input; a "human" on a keyboard holds a key while the error is large (with hysteresis)
  const want = Math.max(-1, Math.min(1, al * 3.2));
  ct.raw.steer = want > ct.f.steer + 0.15 ? 1 : want < ct.f.steer - 0.15 ? -1 : (Math.abs(want) < 0.1 ? 0 : ct.raw.steer);
  const err = vmax[(i + Math.floor(v * 0.25)) % N] - v;
  ct.raw.throttle = err > 0.5 ? 1 : 0; ct.raw.brake = err < -1 ? 1 : 0;
  ct.apply(car, DT); w.step(); t += DT;
  for (const e of w.events) if (e.type === 'lap') { laps++; console.log(lvl, 'keyboard lap', e.lap.time.toFixed(2), e.lap.invalid ? 'INVALID' : ''); }
  w.events.length = 0;
  if (Math.abs(w.d) > tr.hw[w.proj.i] + 0.5) offs++;
  const bb = Math.abs(Math.atan2(car.vLocal.x, Math.max(1, car.vLocal.z))) * 57.3; maxBeta = Math.max(maxBeta, bb); if (car.gear < lastG) dsT = 0; dsT += DT; lastG = car.gear;
  if (bb > 6) { slideT += DT; if (dsT < 0.6) ph.downshift += DT; else if (car.input.brake > 0.1) ph.brk += DT; else if (car.input.throttle > 0.3) { ph.thr += DT; if (process.env.DBG && Math.random() < 0.004) { const r = car.wheels.filter((q) => !q.front); console.log('  slide', bb.toFixed(1), 'over?', (Math.atan2(car.vLocal.x, car.vLocal.z) * car._angVelLocalY() < 0), 'v', (car.vLocal.z * 3.6) | 0, 'g', car.gear, 'thrEff', car.throttleEff.toFixed(2), 'cut', (car._tcCut || 0).toFixed(2), 'rearK', r.map((q) => (q.kappa / car.tireR.kPeak).toFixed(2)).join('/'), 'rearLat', r.map((q) => (Math.abs(q.v / car.spec.relaxLat) / car.tireR.aPeak).toFixed(2)).join('/'), 'steer', car.input.steer.toFixed(2), 'raw', ct.raw.steer); } } else ph.coast += DT; } if (process.env.TRACE && st % 50 === 0) { const r = car.wheels.filter((q) => !q.front), f = car.wheels.filter((q) => q.front); hist.push(`t ${t.toFixed(2)} β ${bb.toFixed(1)} v ${(car.vLocal.z * 3.6) | 0} g ${car.gear} rpm ${car.rpm | 0} thr ${car.input.throttle.toFixed(1)} brk ${car.input.brake.toFixed(2)} steer ${car.input.steer.toFixed(2)} rK ${r.map((q) => (q.kappa / car.tireR.kPeak).toFixed(2)).join('/')} rLat ${r.map((q) => (Math.abs(q.v / car.spec.relaxLat) / car.tireR.aPeak).toFixed(2)).join('/')} fK ${f.map((q) => (q.kappa / car.tireF.kPeak).toFixed(2)).join('/')} eb ${(car._eb || 0).toFixed(2)} cut ${(car._tcCut || 0).toFixed(2)} absP ${r.map((q) => q.absP.toFixed(2)).join('/')}`); if (hist.length > (+process.env.HN || 30)) hist.shift(); }
  if (bb > 40) { spin++; if (process.env.TRACE) console.log(hist.join('\n')); break; }
  maxDev = Math.max(maxDev, Math.abs(w.d - rl[w.proj.i]));
}
console.log(lvl, MOTOR, 'TC', TCM, 'off', offs, 'dev', maxDev.toFixed(1) + 'm', 'slide>6°', slideT.toFixed(1) + 's', 'maxβ', maxBeta.toFixed(1), 'spin', spin, laps ? '' : 'DNF t=' + t.toFixed(0), JSON.stringify(Object.fromEntries(Object.entries(ph).map(([k, v]) => [k, +v.toFixed(1)]))));
