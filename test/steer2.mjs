// constant-speed full-input cornering on flat ground for each car / assist level: radius, lateral G, front slip angle
import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { V3 } from '../src/sim/dmath.js';
import { Controls } from '../src/game/input.js';
const flat = { query(x, z, h, o) { o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.mu = 1; o.drag = 0; o.type = 0; o.d = 0; o.s = 0; return o; }, wallAt() { return null; } };
const DT = 0.001;
for (const cid of ['KAZE_GT', 'MCL_720S', 'NIS_S15']) for (const lvl of ['std', 'off']) for (const dev of ['keyboard', 'gamepad']) {
  const spec = buildSpec('F', 'RWD', null, 'I6_NA', cid);
  const row = [];
  for (const kmh of [40, 70, 120]) {
    const c = new Car(spec, flat); c.tireStartT = 85; c.reset(new V3(0, 0, 0), 0); c.auto = true; c.tc = true; c.abs = true;
    c.vel.z = kmh / 3.6; for (const w of c.wheels) w.omega = c.vel.z / spec.wheelRadius;
    const ct = new Controls(); ct.settings = { assistLevel: lvl, steerAssist: lvl !== 'off' }; ct.device = dev;
    let lat = 0, n = 0, aF = 0, st = 0;
    for (let i = 0; i < 5000; i++) {
      const v = c.vLocal.z;
      ct.raw.steer = i > 300 ? 1 : 0; ct.raw.throttle = v < kmh / 3.6 ? Math.min(1, (kmh / 3.6 - v) * 0.5 + 0.2) : 0; ct.raw.brake = 0;
      ct.apply(c, DT); c.step(DT);
      if (i > 3500) { lat += Math.abs(c.acc.x * c.left.x + c.acc.z * c.left.z) / 9.81; n++; aF += Math.abs(Math.atan(c.wheels[0].v / spec.relaxLat)) * 57.3; st += c.input.steer; }
    }
    const v = Math.hypot(c.vel.x, c.vel.z), R = v / Math.max(1e-3, Math.abs(c._angVelLocalY()));
    row.push(`${kmh}km/h→${(v * 3.6).toFixed(0)} R${R.toFixed(0)}m ${(lat / n).toFixed(2)}G 前輪α${(aF / n).toFixed(1)}° 舵${(st / n).toFixed(2)}`);
  }
  console.log(cid.padEnd(9), lvl.padEnd(4), dev.padEnd(8), row.join(' | '));
}
