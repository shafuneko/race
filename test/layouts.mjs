import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { V3 } from '../src/sim/dmath.js';
import { World } from '../src/sim/world.js';
const flat = { query(x, z, h, o) { o.y=0;o.nx=0;o.ny=1;o.nz=0;o.mu=1;o.drag=0;o.type=0;o.d=0;o.s=0;return o; } };
const DT = 0.001;
const mk = (sp) => { const c = new Car(sp, flat); c.reset(new V3(), 0); for (let i = 0; i < 1500; i++) c.step(DT); return c; };
function lapAI(spec) {
  const w = new World(); w.car.setSpec(spec); w.car.tc = true; w.respawn(w.track.layout.spawnS);
  const tr = w.track, N = tr.N, car = w.car;
  const vmax = new Float64Array(N);
  for (let i = 0; i < N; i++) { let k = 0; for (let j = -3; j <= 3; j++) k = Math.max(k, Math.abs(tr.k[(i + j + N) % N])); vmax[i] = Math.min(75, Math.sqrt(0.85 * 9.81 / Math.max(k, 1e-4))); }
  for (let p = 0; p < 3; p++) for (let i = N - 1; i >= 0; i--) { const nx = vmax[(i + 1) % N]; vmax[i] = Math.min(vmax[i], Math.sqrt(nx * nx + 2 * 0.8 * 9.81 * tr.ds)); }
  let lap = null, maxd = 0;
  for (let st = 0; st < 400000 && !lap; st++) {
    const s = w.s ?? tr.layout.spawnS, i = Math.floor(s / tr.ds) % N, v = car.vLocal.z;
    const look = Math.max(8, v * 0.55), p = tr.poseAt(s + look, 0);
    const dx = p.x - car.pos.x, dz = p.z - car.pos.z;
    const al = Math.atan2(dx * car.left.x + dz * car.left.z, dx * car.fwd.x + dz * car.fwd.z);
    car.input.steer = Math.max(-1, Math.min(1, Math.atan(2 * 2.57 * Math.sin(al) / look) / 0.56));
    const err = vmax[(i + Math.floor(v * 0.3 / tr.ds)) % N] - v;
    const ra = Math.abs(car.wheels[2].alpha) * 57.3;
    car.input.throttle = Math.max(0, Math.min(1, err * 0.6 + 0.2, 1.4 - Math.abs(car.input.steer) * 3, ra > 5 ? 0.2 : 1));
    car.input.brake = err < -0.5 ? Math.min(1, -err * 0.25) : 0;
    w.step(); maxd = Math.max(maxd, Math.abs(w.d));
    if (!isFinite(car.pos.x)) return 'NaN';
    for (const e of w.events) if (e.type === 'lap') lap = e.lap.time;
    w.events.length = 0;
  }
  return lap ? `${lap.toFixed(2)}s dev${maxd.toFixed(1)}` : `no lap (s=${w.s.toFixed(0)})`;
}
for (const eng of ['F', 'M', 'R']) for (const dr of ['FWD', 'RWD', 'AWD']) {
  const sp = buildSpec(eng, dr);
  // accel
  let c = mk(sp); c.tc = false; c.input.throttle = 1; let t = 0, t100 = 0;
  while (t < 15) { c.step(DT); t += DT; if (!t100 && c.vel.z * 3.6 >= 100) { t100 = t; break; } }
  // steady-state ramp at 80 km/h: measure front-rear slip difference (understeer) at 0.7g & max lat
  c = mk(sp); c.input.throttle = 1; while (c.vLocal.z < 22) c.step(DT);
  let us07 = null, latMax = 0, spun = false;
  for (let i = 0; i < 7000; i++) {
    c.input.steer = Math.min(1, i / 5000) * 0.35; c.input.throttle = Math.max(0, Math.min(1, 0.3 + (22 - c.vLocal.z) * 0.3));
    c.step(DT);
    const lat = Math.abs(c.acc.x * c.left.x + c.acc.z * c.left.z) / 9.81;
    latMax = Math.max(latMax, lat);
    const dA = (Math.abs(c.wheels[0].alpha) + Math.abs(c.wheels[1].alpha) - Math.abs(c.wheels[2].alpha) - Math.abs(c.wheels[3].alpha)) * 0.5 * 57.3;
    if (us07 === null && lat > 0.7) us07 = dA;
    if (Math.abs(Math.atan2(c.vLocal.x, c.vLocal.z)) > 0.3) spun = true;
  }
  // power-on at limit: full throttle after steady state
  c.input.throttle = 1; let pspin = false;
  for (let i = 0; i < 3000; i++) { c.step(DT); if (Math.abs(Math.atan2(c.vLocal.x, c.vLocal.z)) > 0.35) pspin = true; }
  console.log(`${sp.code.padEnd(3)} m=${sp.mass} wF=${sp.frontWeight} ARB=${sp.arbK} bias=${sp.brakeBias.toFixed(2)} | 0-100 ${t100.toFixed(2)}s | US@0.7g ${us07?.toFixed(2)}deg latMax ${latMax.toFixed(2)} spinRamp=${spun} powerSpin=${pspin} | AI lap ${lapAI(sp)}`);
}
