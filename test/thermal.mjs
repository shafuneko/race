import { buildSpec } from '../src/sim/carspec.js';
import { World } from '../src/sim/world.js';
const code = process.argv[2] || 'FR', MU = +(process.argv[3] || 0.78);
const sp = buildSpec(code[0], code[1] === 'F' ? 'FWD' : code[1] === 'R' ? 'RWD' : 'AWD');
const w = new World(); w.car.setSpec(sp); w.car.tc = true; w.respawn(w.track.layout.spawnS);
const tr = w.track, N = tr.N, car = w.car;
const vmax = new Float64Array(N);
for (let i = 0; i < N; i++) { let k = 0; for (let j = -3; j <= 3; j++) k = Math.max(k, Math.abs(tr.k[(i + j + N) % N])); vmax[i] = Math.min(75, Math.sqrt(MU * 9.81 / Math.max(k, 1e-4))); }
for (let p = 0; p < 3; p++) for (let i = N - 1; i >= 0; i--) { const nx = vmax[(i + 1) % N]; vmax[i] = Math.min(vmax[i], Math.sqrt(nx * nx + 2 * 0.75 * 9.81 * tr.ds)); }
let lastT = 0, laps = 0;
const T = (q) => `${q.therm.zone.map((z) => z.toFixed(0)).join('/')} c${q.therm.core.toFixed(0)} p${q.therm.pressure.toFixed(0)}`;
for (let st = 0; st < 600000 && laps < 3; st++) {
  const s = w.s ?? tr.layout.spawnS, i = Math.floor(s / tr.ds) % N, v = car.vLocal.z;
  const look = Math.max(8, v * 0.55), p = tr.poseAt(s + look, 0);
  const dx = p.x - car.pos.x, dz = p.z - car.pos.z;
  const al = Math.atan2(dx * car.left.x + dz * car.left.z, dx * car.fwd.x + dz * car.fwd.z);
  car.input.steer = Math.max(-1, Math.min(1, Math.atan(2 * 2.57 * Math.sin(al) / look) / 0.56));
  const err = vmax[(i + Math.floor(v * 0.3 / tr.ds)) % N] - v;
  const ra = Math.abs(car.wheels[2].alpha) * 57.3;
  car.input.throttle = Math.max(0, Math.min(1, err * 0.6 + 0.2, 1.4 - Math.abs(car.input.steer) * 3, ra > 5 ? 0.2 : 1));
  car.input.brake = err < -0.5 ? Math.min(1, -err * 0.25) : 0;
  w.step();
  for (const e of w.events) if (e.type === 'lap') { laps++; console.log(`LAP ${e.lap.time.toFixed(2)}`); }
  w.events.length = 0;
  if (w.t - lastT > 15) { lastT = w.t;
    console.log(`t=${w.t.toFixed(0)} s=${w.s.toFixed(0)} v=${(v*3.6).toFixed(0)} FL ${T(car.wheels[0])} | FR ${T(car.wheels[1])} | RL ${T(car.wheels[2])} | RR ${T(car.wheels[3])} | brk ${car.wheels.map(q=>q.brk.T.toFixed(0)).join('/')} grip ${car.wheels.map(q=>q.therm.gripFactor().toFixed(3)).join('/')}`);
  }
}
