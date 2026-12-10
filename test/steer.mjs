// full-lock keyboard input on flat ground at fixed speeds: achieved radius & lateral G per assist level
import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { V3 } from '../src/sim/dmath.js';
import { Controls } from '../src/game/input.js';
const flat = { query(x, z, h, o) { o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.mu = 1; o.drag = 0; o.type = 0; o.d = 0; o.s = 0; return o; }, wallAt() { return null; } };
const DT = 0.001, spec = buildSpec('F', 'RWD', null, 'I6_NA', process.env.CAR || 'KAZE_GT');
for (const lvl of ['strong', 'std', 'light', 'off']) {
  const row = [];
  for (const kmh of [50, 80, 140]) {
    const c = new Car(spec, flat); c.tireStartT = 85; c.reset(new V3(0, 0, 0), 0); c.auto = true; c.tc = true;
    c.vel.z = kmh / 3.6; for (const w of c.wheels) w.omega = c.vel.z / spec.wheelRadius;
    const ct = new Controls(); ct.settings = { assistLevel: lvl, steerAssist: lvl !== 'off' }; ct.device = 'keyboard';
    let lat = 0, n = 0, spun = false;
    for (let i = 0; i < 4000; i++) {
      // speed hold: simple throttle controller
      ct.raw.steer = i > 300 ? 1 : 0; ct.raw.throttle = c.vLocal.z < kmh / 3.6 ? 0.8 : 0.1; ct.raw.brake = 0;
      ct.apply(c, DT); c.step(DT);
      if (i > 2500) { lat += Math.abs(c.acc.x * c.left.x + c.acc.z * c.left.z) / 9.81; n++; }
      if (Math.abs(Math.atan2(c.vLocal.x, c.vLocal.z)) > 0.6) spun = true;
    }
    const v = Math.hypot(c.vel.x, c.vel.z), Rr = v / Math.max(1e-3, Math.abs(c._angVelLocalY()));
    row.push(`${kmh}km/h R ${Rr.toFixed(0)}m ${(lat / n).toFixed(2)}G${spun ? ' SPIN' : ''}`);
  }
  console.log(lvl.padEnd(6), row.join(' | '));
}
