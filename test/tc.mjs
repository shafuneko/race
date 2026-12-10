// TC evaluation on flat ground: (1) launch, (2) corner-exit full throttle on a 45 m circle, (3) mid-corner partial throttle
import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { V3 } from '../src/sim/dmath.js';
const flat = { query(x, z, h, o) { o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.mu = 1; o.drag = 0; o.type = 0; o.d = 0; o.s = 0; return o; }, wallAt() { return null; } };
const DT = 0.001;
function mk(spec, tc) { const c = new Car(spec, flat); c.tireStartT = 85; c.reset(new V3(0, 0, 0), 0); c.tc = tc; c.abs = true; c.auto = true; return c; }
function driven(c) { return c.wheels.filter((w) => w.driven); }
const motors = (process.argv[2] || 'I6_NA,V12,V8_CROSS').split(',');
for (const m of motors) for (const tc of [false, true]) {
  const spec = buildSpec('F', 'RWD', null, m);
  // (1) launch
  let c = mk(spec, tc), t = 0, t100 = 0, kmax = 0, ksum = 0, n = 0;
  for (let i = 0; i < 8000; i++) {
    c.input.throttle = 1; c.input.steer = 0; c.step(DT); t += DT;
    const v = c.vLocal.z * 3.6; if (!t100 && v >= 100) t100 = t;
    if (i > 200) { for (const w of driven(c)) { const k = w.kappa / c.tireR.kPeak; kmax = Math.max(kmax, k); ksum += k; n++; } }
    if (v >= 100) break;
  }
  // (2) circle R=45 at 22 m/s, then full throttle for 2.5 s; path-following steering (driver model)
  c = mk(spec, tc); const R = 45; c.pos.set(0, 0, 0); c.vel.z = 22; for (const w of c.wheels) w.omega = 22 / spec.wheelRadius;
  let maxBeta = 0, spun = false, minR = 1e9, exitV = 0;
  for (let i = 0; i < 9000; i++) {
    const x = c.pos.x - R, z = c.pos.z; // circle centre at (R,0): turning left (+X is left)
    const dist = Math.hypot(x, z), err = dist - R; // >0 = outside
    const head = Math.atan2(c.fwd.x, c.fwd.z), tang = Math.atan2(z, -x) ; // desired heading tangent (ccw seen from above)
    let he = head - (Math.atan2(-z, x) + Math.PI / 2); he = Math.atan2(Math.sin(he), Math.cos(he));
    const k = spec.wheelbase / R;
    c.input.steer = Math.max(-1, Math.min(1, (k + err * 0.03 - he * 0.6 + Math.atan2(c.vLocal.x, c.vLocal.z) * 0.9) / spec.maxSteer));
    const phase2 = i > 4000;
    c.input.throttle = phase2 ? 1 : (c.vLocal.z < 22 ? 0.45 : 0.2);
    c.step(DT);
    const beta = Math.abs(Math.atan2(c.vLocal.x, c.vLocal.z)) * 57.3;
    if (phase2) { maxBeta = Math.max(maxBeta, beta); if (beta > 35) spun = true; }
    exitV = c.vLocal.z * 3.6;
  }
  console.log(`${m.padEnd(9)} TC ${tc ? 'ON ' : 'OFF'} | launch 0-100 ${t100.toFixed(2)}s slip max ${kmax.toFixed(2)} avg ${(ksum / n).toFixed(2)} (×peak) | 立ち上がり全開 max横滑り ${maxBeta.toFixed(1)}°${spun ? ' SPIN' : ''} exit ${exitV.toFixed(0)}km/h`);
}
