import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { V3 } from '../src/sim/dmath.js';
const flat = { query(x, z, h, o) { o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.mu = 1; o.drag = 0; o.type = 0; o.d = 0; o.s = 0; return o; }, wallAt() { return null; } };
const DT = 0.001, spec = buildSpec('F', 'RWD', null, process.argv[2] || 'I6_NA'), R = 45, thr2 = +(process.argv[3] ?? 1);
const c = new Car(spec, flat); c.tireStartT = 85; c.reset(new V3(0, 0, 0), 0); c.tc = true; c.auto = true;
c.vel.z = 22; for (const w of c.wheels) w.omega = 22 / spec.wheelRadius;
for (let i = 0; i < 7000; i++) {
  const x = c.pos.x - R, z = c.pos.z, err = Math.hypot(x, z) - R;
  let he = Math.atan2(c.fwd.x, c.fwd.z) - (Math.atan2(-z, x) + Math.PI / 2); he = Math.atan2(Math.sin(he), Math.cos(he));
  c.input.steer = Math.max(-1, Math.min(1, (spec.wheelbase / R + err * 0.03 - he * 0.6 + Math.atan2(c.vLocal.x, c.vLocal.z) * 0.9) / spec.maxSteer));
  c.input.throttle = i > 4000 ? thr2 : (c.vLocal.z < 22 ? 0.45 : 0.2);
  c.step(DT);
  if (i % 250 === 0 && i > 2500) {
    const r = c.wheels.filter((w) => !w.front);
    console.log(`t ${(i / 1000).toFixed(2)} v ${(c.vLocal.z * 3.6).toFixed(0)} beta ${(Math.atan2(c.vLocal.x, c.vLocal.z) * 57.3).toFixed(1)} err ${err.toFixed(1)} steer ${c.input.steer.toFixed(2)} thrEff ${c.throttleEff.toFixed(2)} cut ${(c._tcCut || 0).toFixed(2)} rearK ${r.map((w) => (w.kappa / c.tireR.kPeak).toFixed(2)).join('/')} rearA ${r.map((w) => (Math.atan(w.v / spec.relaxLat) * 57.3).toFixed(1)).join('/')} latG ${(Math.abs(c.acc.x * c.left.x + c.acc.z * c.left.z) / 9.81).toFixed(2)} gear ${c.gear}`);
  }
}
