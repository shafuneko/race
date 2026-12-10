// car performance sheet on flat ground: acceleration, top speed, braking, steady-state lateral grip, traction
import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { V3 } from '../src/sim/dmath.js';
import { ENGINES, peakPower } from '../src/sim/engines.js';
const flat = { query(x, z, h, o) { o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.mu = 1; o.drag = 0; o.type = 0; o.d = 0; o.s = 0; o.hw = 50; return o; }, wallAt() { return null; } };
const DT = 0.001;
const mk = (spec, v = 0) => { const c = new Car(spec, flat); c.tireStartT = 85; c.reset(new V3(0, 0, 0), 0); c.auto = true; c.tc = true; c.abs = true; c.vel.z = v; for (const w of c.wheels) w.omega = v / spec.wheelRadius; if (v > 0) { let g = 1; for (let k = spec.gears.length; k >= 1; k--) { const rpm = v / spec.wheelRadius * c.gearRatio(k) * 30 / Math.PI; if (rpm > 4500) { g = k; break; } } c.gear = g; c.engineW = v / spec.wheelRadius * c.gearRatio(g); } return c; };
function accel(spec) {
  const c = mk(spec); const r = { t100: null, t200: null, t300: null, q: null, qv: 0, vmax: 0, tcT: 0, slip: 0, n: 0 };
  let x = 0, t = 0;
  for (let i = 0; i < 90 / DT; i++) {
    c.input.throttle = 1; c.input.brake = 0; c.input.steer = 0; c.step(DT); t += DT;
    const v = c.vLocal.z * 3.6; x += c.vLocal.z * DT;
    if (r.t100 == null && v >= 100) r.t100 = t; if (r.t200 == null && v >= 200) r.t200 = t; if (r.t300 == null && v >= 300) r.t300 = t;
    if (r.q == null && x >= 402) { r.q = t; r.qv = v; }
    r.vmax = Math.max(r.vmax, v);
    if (v < 100) { if ((c._tcCut || 0) > 0.05) r.tcT += DT; const rr = c.wheels.filter((w) => !w.front); r.slip += rr.reduce((a, w) => a + w.kappa, 0) / 2; r.n++; }
  }
  r.slip /= r.n; return r;
}
function brake(spec, kmh) {
  const c = mk(spec, kmh / 3.6); let x = 0; c.step(DT);
  for (let i = 0; i < 20 / DT && c.vLocal.z > 0.3; i++) { c.input.throttle = 0; c.input.brake = 1; c.step(DT); x += c.vLocal.z * DT; }
  return x;
}
// steady-state cornering limit at a held speed: steering is wound on slowly (20 s), max 0.5 s-mean lateral G
// while the body slip stays under ~8° (beyond that it is sliding, not gripping); also where the balance goes
function latLimit(spec, kmh) {
  const v0 = kmh / 3.6, c = mk(spec, v0);
  let best = 0, buf = [], bal = '', spin = false;
  for (let i = 0; i < 22 / DT; i++) {
    const t = i * DT, v = c.vLocal.z;
    c.input.steer = Math.min(1, t / 20) * 0.6;
    const e = v0 - v; c.input.throttle = Math.max(0, Math.min(1, 0.35 + e * 0.6)); c.input.brake = 0;
    c.step(DT);
    const beta = Math.atan2(c.vLocal.x, Math.max(3, v));
    const lat = Math.abs(c.acc.x * c.left.x + c.acc.z * c.left.z) / 9.81;
    buf.push(lat); if (buf.length > 500) buf.shift();
    if (Math.abs(beta) > 0.14) { spin = true; break; }
    if (buf.length === 500) { const m = buf.reduce((a, b) => a + b, 0) / 500; if (m > best) { best = m; const fa = c.wheels.filter((w) => w.front).reduce((a, w) => a + Math.abs(w.v / spec.relaxLat), 0) / 2, ra = c.wheels.filter((w) => !w.front).reduce((a, w) => a + Math.abs(w.v / spec.relaxLat), 0) / 2; bal = (fa / c.tireF.aPeak).toFixed(2) + '/' + (ra / c.tireR.aPeak).toFixed(2); } }
  }
  return { g: best, bal, end: spin ? 'spin' : 'push' };
}
const cars = [['KAZE_GT', 'I6_NA'], ['MCL_720S'], ['NIS_S15']];
for (const [id, motor] of cars) {
  const sp = buildSpec('F', 'RWD', null, motor || 'I6_NA', id);
  const E = ENGINES[sp.motor]; const pk = peakPower(E);
  const a = accel(sp);
  const b1 = brake(sp, 100), b2 = brake(sp, 200);
  const g = [60, 120, 200].map((k) => latLimit(sp, k));
  console.log(`${id.padEnd(9)} ${Math.round(pk.ps)}PS ${sp.mass}kg ${(pk.ps / sp.mass * 1000).toFixed(0)}PS/t | 0-100 ${a.t100.toFixed(2)}s 0-200 ${a.t200 ? a.t200.toFixed(2) : '-'}s 0-300 ${a.t300 ? a.t300.toFixed(1) : '-'}s 400m ${a.q.toFixed(2)}s@${a.qv | 0} vmax ${a.vmax | 0} | TC<100 ${a.tcT.toFixed(2)}s rearSlip ${(a.slip).toFixed(3)} | brake 100-0 ${b1.toFixed(1)}m 200-0 ${b2.toFixed(1)}m | latG@60/120/200 ${g.map((x) => x.g.toFixed(2) + '(' + x.end + ' F/R ' + x.bal + ')').join(' ')}`);
}
