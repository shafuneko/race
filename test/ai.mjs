// Racing-line AI used to calibrate medal times. node test/ai.mjs [codes...]
import { buildSpec } from '../src/sim/carspec.js';
import { World } from '../src/sim/world.js';
export function runAI(code, MU = 1.0, laps = 2, quick = true) {
  const sp = buildSpec(code[0], code[1] === 'F' ? 'FWD' : code[1] === 'R' ? 'RWD' : 'AWD');
  const w = new World(); w.car.setSpec(sp); w.car.tc = true; w.car.abs = true;
  if (quick) w.quickStart(); else w.respawn(w.track.layout.spawnS);
  const tr = w.track, N = tr.N, car = w.car, rl = tr.racingLine();
  // racing line geometry & curvature
  const X = new Float64Array(N), Z = new Float64Array(N), K = new Float64Array(N);
  for (let i = 0; i < N; i++) { X[i] = tr.x[i] + tr.lx[i] * rl[i]; Z[i] = tr.z[i] + tr.lz[i] * rl[i]; }
  for (let i = 0; i < N; i++) {
    const a = (i - 5 + N) % N, b = (i + 5) % N;
    const ax = X[i] - X[a], az = Z[i] - Z[a], bx = X[b] - X[i], bz = Z[b] - Z[i];
    const cr = ax * bz - az * bx; const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), lc = Math.hypot(X[b] - X[a], Z[b] - Z[a]);
    K[i] = 2 * cr / (la * lb * lc);
  }
  const vmax = new Float64Array(N);
  for (let i = 0; i < N; i++) { let k = 0; for (let j = -2; j <= 2; j++) k = Math.max(k, Math.abs(K[(i + j + N) % N])); vmax[i] = Math.min(80, Math.sqrt(MU * 9.81 / Math.max(k, 1e-4))); }
  for (let p = 0; p < 3; p++) for (let i = N - 1; i >= 0; i--) { const nx = vmax[(i + 1) % N]; vmax[i] = Math.min(vmax[i], Math.sqrt(nx * nx + 2 * 0.85 * MU * 9.81 * tr.ds)); }
  const times = []; let maxd = 0;
  for (let st = 0; st < 500000 && times.length < laps; st++) {
    const s = w.s ?? tr.layout.spawnS, i = Math.floor(s / tr.ds) % N, v = car.vLocal.z;
    const look = Math.max(4.5, v * 0.3);
    const j = Math.floor((s + look) / tr.ds) % N;
    const dx = X[j] - car.pos.x, dz = Z[j] - car.pos.z;
    const al = Math.atan2(dx * car.left.x + dz * car.left.z, dx * car.fwd.x + dz * car.fwd.z);
    car.input.steer = Math.max(-1, Math.min(1, Math.atan(2 * 2.57 * Math.sin(al) / look) / 0.56));
    const err = vmax[(i + Math.floor(v * 0.25 / tr.ds)) % N] - v;
    const ra = Math.max(Math.abs(car.wheels[2].alpha), Math.abs(car.wheels[3].alpha)) * 57.3;
    car.input.throttle = Math.max(0, Math.min(1, err * 0.8 + 0.3, ra > 6 ? 0.3 : 1));
    car.input.brake = err < -0.4 ? Math.min(1, -err * 0.3) : 0;
    w.step(); const off = Math.abs(w.d) - tr.hw[w.proj.i]; if (off > maxd) { maxd = off; globalThis.__offS = w.s; }
    if (!isFinite(car.pos.x)) return { code, err: 'NaN' };
    for (const e of w.events) if (e.type === 'lap') times.push(+e.lap.time.toFixed(2) + (e.lap.invalid ? 1000 : 0));
    w.events.length = 0;
  }
  return { code, times, offTrackMax: +maxd.toFixed(1), at: Math.round(globalThis.__offS || 0) };
}
if (process.argv[1].endsWith('ai.mjs')) {
  const codes = process.argv.slice(2).length ? process.argv.slice(2) : ['FF', 'FR', 'F4', 'MF', 'MR', 'M4', 'RF', 'RR', 'R4'];
  for (const c of codes) console.log(JSON.stringify(runAI(c)));
}
