// each engine type on flat ground: 0-100 / 0-200, 4th-gear 80->160 roll-on (torque, turbo lag), throttle-blip response, engine braking
import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { V3 } from '../src/sim/dmath.js';
import { MOTOR_ORDER } from '../src/sim/engines.js';
import { idealLap } from '../src/sim/laptime.js';
import { Track } from '../src/sim/track.js';
const flat = { query(x, z, h, o) { o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.mu = 1; o.drag = 0; o.type = 0; o.d = 0; o.s = 0; return o; }, wallAt() { return null; } };
const DT = 0.001, track = new Track();
const mk = (spec) => { const c = new Car(spec, flat); c.tireStartT = 85; c.reset(new V3(0, 0, 0), 0); c.tc = true; c.abs = true; c.auto = true; return c; };
for (const m of MOTOR_ORDER) {
  const spec = buildSpec('F', 'RWD', null, m);
  let c = mk(spec), t = 0, t100 = 0, t200 = 0;
  for (let i = 0; i < 60000; i++) { c.input.throttle = 1; c.step(DT); t += DT; const v = c.vLocal.z * 3.6; if (!t100 && v >= 100) t100 = t; if (v >= 200) { t200 = t; break; } }
  // roll-on in 4th from 80 km/h
  c = mk(spec); c.auto = false; for (let i = 0; i < 4; i++) c.gear = 4;
  c.vel.z = 80 / 3.6; for (const w of c.wheels) w.omega = c.vel.z / spec.wheelRadius; c.engineW = c.vel.z / spec.wheelRadius * Math.abs(c.gearRatio()); 
  let tr = 0; for (let i = 0; i < 30000; i++) { c.input.throttle = 1; c.step(DT); tr += DT; if (c.vLocal.z * 3.6 >= 160) break; }
  // lift-off decel at 150 km/h in 4th (engine braking + drag), no brakes
  const v0 = c.vLocal.z; for (let i = 0; i < 1000; i++) { c.input.throttle = 0; c.step(DT); }
  const decel = (v0 - c.vLocal.z) / 1.0 / 9.81;
  console.log(m.padEnd(10), `${spec.mass}kg`, `0-100 ${t100.toFixed(2)}s`, `0-200 ${t200.toFixed(2)}s`, `4速80→160 ${tr.toFixed(2)}s`, `オフ減速 ${decel.toFixed(2)}G`, `ideal ${idealLap(track, spec).time.toFixed(1)}s`, `boost ${c.boost.toFixed(2)}`);
}
