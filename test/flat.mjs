import { Car } from '../src/sim/car.js';
import { FR20 } from '../src/sim/carspec.js';
import { V3, sin, cos, atan, exp, atan2 } from '../src/sim/dmath.js';
import { TireModel, mf } from '../src/sim/tire.js';

// dmath accuracy
let e1 = 0, e2 = 0, e3 = 0;
for (let i = 0; i < 20000; i++) {
  const x = (i - 10000) / 300;
  e1 = Math.max(e1, Math.abs(sin(x) - Math.sin(x)));
  e2 = Math.max(e2, Math.abs(atan(x) - Math.atan(x)));
  const y = (i - 10000) / 1000;
  e3 = Math.max(e3, Math.abs(exp(y) - Math.exp(y)) / Math.exp(y));
}
console.log('dmath err sin', e1.toExponential(2), 'atan', e2.toExponential(2), 'exp(rel)', e3.toExponential(2));

const tm = new TireModel(FR20.tire);
console.log('tire kPeak', tm.kPeak.toFixed(3), 'aPeak(deg)', (tm.aPeak * 57.3).toFixed(2));
for (const k of [0.05, 0.1, 0.2, 0.5, 1]) console.log(' long k', k, (mf(k, tm.Bx, tm.Cx, 1, tm.Ex)).toFixed(3));
for (const a of [2, 4, 6, 8, 12, 20, 40]) console.log(' lat deg', a, (mf(Math.tan(a / 57.3), tm.By, tm.Cy, 1, tm.Ey)).toFixed(3));
console.log(' cornering stiffness N/deg @Fz0:', (tm.forces(0, Math.tan(0.5 / 57.3), 3600, 1, 0, {}).fy / 0.5).toFixed(0));

export const flat = {
  query(x, z, hint, out) { out.y = 0; out.nx = 0; out.ny = 1; out.nz = 0; out.mu = 1; out.drag = 0; out.type = 0; out.d = 0; out.s = 0; return out; },
};

const DT = 0.001;
function mk() {
  const c = new Car(FR20, flat);
  c.reset(new V3(0, 0, 0), 0);
  c.auto = true;
  for (let i = 0; i < 2000; i++) c.step(DT);
  return c;
}

// static
{
  const c = mk();
  const p0 = c.pos.clone();
  for (let i = 0; i < 5000; i++) c.step(DT);
  console.log('static drift', c.pos.clone().sub(p0).len().toExponential(2), 'cg y', c.pos.y.toFixed(3), 'Fz', c.wheels.map((w) => w.Fz.toFixed(0)).join(','), 'pitch', (c.fwd.y * 57.3).toFixed(2));
}
// accel
{
  const c = mk();
  c.input.throttle = 1;
  let t = 0, t60 = 0, t100 = 0, t200 = 0, d400 = 0, x0 = c.pos.z, vmax = 0;
  for (let i = 0; i < 90000; i++) {
    c.step(DT); t += DT;
    const kmh = c.vel.z * 3.6;
    if (!t60 && kmh >= 60) t60 = t;
    if (!t100 && kmh >= 100) t100 = t;
    if (!t200 && kmh >= 200) t200 = t;
    if (!d400 && c.pos.z - x0 >= 402) d400 = t;
    vmax = Math.max(vmax, kmh);
    if (i % 10000 === 0 && i < 30000) console.log(`  t=${t.toFixed(1)} v=${kmh.toFixed(1)} gear=${c.gear} rpm=${c.rpm.toFixed(0)} kRL=${c.wheels[2].kappa.toFixed(3)} FzR=${c.wheels[2].Fz.toFixed(0)}`);
  }
  console.log(`0-60 ${t60.toFixed(2)}s 0-100 ${t100.toFixed(2)}s 0-200 ${t200.toFixed(2)}s 1/4mi ${d400.toFixed(2)}s vmax ${vmax.toFixed(1)}km/h`);
}
// braking from 100
for (const abs of [true, false]) {
  const c = mk();
  c.abs = abs;
  c.input.throttle = 1;
  while (c.vel.z * 3.6 < 100) c.step(DT);
  c.input.throttle = 0; c.input.brake = abs ? 1 : 0.62;
  const z0 = c.pos.z; let t = 0; let maxDecel = 0;
  while (c.vel.z > 0.05 && t < 10) { c.step(DT); t += DT; maxDecel = Math.max(maxDecel, -c.acc.z / 9.81); }
  console.log(`brake 100-0 abs=${abs}: ${(c.pos.z - z0).toFixed(1)}m ${t.toFixed(2)}s  yaw drift ${(atan2(c.fwd.x, c.fwd.z) * 57.3).toFixed(2)}deg`);
}
// skidpad R=50m: find max steady speed with simple controller
{
  const R = 50;
  const c = mk();
  c.auto = true;
  let center = new V3(R, 0, 0); // circle to the left (+X is left)
  let vt = 8;
  let lat = 0, latN = 0, okV = 0;
  const target = (t) => Math.min(8 + t * 0.35, 40);
  for (let i = 0; i < 120000; i++) {
    const t = i * DT;
    vt = target(t);
    // pure pursuit on circle
    const rx = c.pos.x - center.x, rz = c.pos.z - center.z;
    const r = Math.hypot(rx, rz);
    const ang = Math.atan2(rz, rx);
    const look = 12 / R;
    // moving CCW viewed? choose direction of travel: tangent
    const ta = ang + look * (c.vel.z * rz < 0 ? 1 : -1);
    const tx = center.x + R * Math.cos(ang - look), tz = center.z + R * Math.sin(ang - look);
    const dx = tx - c.pos.x, dz = tz - c.pos.z;
    const lx = dx * c.left.x + dz * c.left.z, fz = dx * c.fwd.x + dz * c.fwd.z;
    const alpha = Math.atan2(lx, fz);
    c.input.steer = Math.max(-1, Math.min(1, Math.atan(2 * 2.57 * Math.sin(alpha) / 12) / 0.56 * 1.0));
    const sp = c.vLocal.z;
    c.input.throttle = Math.max(0, Math.min(1, (vt - sp) * 0.5 + 0.25));
    c.input.brake = sp > vt + 1 ? 0.2 : 0;
    c.step(DT);
    if (i % 1000 === 0) {
      const ay = -(c.acc.x * c.left.x + c.acc.z * c.left.z) / 9.81;
      if (Math.abs(r - R) < 2.5) { okV = sp; lat = ay; }
      if (i % 10000 === 0) console.log(`  skid t=${t.toFixed(0)} v=${(sp * 3.6).toFixed(1)} r=${r.toFixed(1)} latG=${ay.toFixed(2)} steer=${c.input.steer.toFixed(2)} slipF=${(c.wheels[0].alpha * 57.3).toFixed(1)} slipR=${(c.wheels[2].alpha * 57.3).toFixed(1)} Fz=${c.wheels.map((w) => w.Fz.toFixed(0)).join('/')}`);
    }
  }
  console.log(`skidpad max on-line v=${(okV * 3.6).toFixed(1)}km/h latG ~${lat.toFixed(2)}`);
}
