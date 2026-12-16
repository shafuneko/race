import { RACK_RATE_LIMIT } from './drift-rack.js';

const RAD = Math.PI / 180;
const MIN_SPEED = 5; // m/s at entry, forward only
const MIN_LOAD = 100; // N total supported load on each axle

// Evidence from the same accepted wheel contact state as the physical rack.
// Body slip alone also occurs in a clean corner; require the rear axle to
// slip appreciably plus either rear-dominant lateral slip or driven spin.
export function updateRackEngagement(gate, car, dt) {
  let front = 0, frontLoad = 0, rear = 0, rearLoad = 0, rearSpin = 0;
  for (const w of car.wheels) {
    if (!w.contact || w.Fz <= 0) continue;
    const angle = Math.atan2(Math.abs(w.Vy), Math.abs(w.Vx));
    if (w.front) { front += w.Fz * angle; frontLoad += w.Fz; }
    else {
      rear += w.Fz * angle; rearLoad += w.Fz;
      if (w.driven) rearSpin = Math.max(rearSpin, w.kappa || 0);
    }
  }
  const speed = car.vLocal.z;
  const beta = Math.atan2(Math.abs(car.vLocal.x), Math.abs(speed));
  const rearSlip = rearLoad ? rear / rearLoad : 0, frontSlip = frontLoad ? front / frontLoad : 0;
  const rearLimit = car.tireR.aPeak;
  const loaded = rearLoad >= MIN_LOAD && frontLoad >= MIN_LOAD;
  if (!gate.active) {
    if (loaded && speed >= MIN_SPEED && beta >= 6 * RAD && rearSlip >= .75 * rearLimit
        && (rearSlip - frontSlip >= 1.5 * RAD || rearSpin >= 1.4 * car.tireR.kPeak)
        && Math.abs(gate.speed) <= RACK_RATE_LIMIT) {
      gate.active = true;
      gate.handoff = false;
    }
    return;
  }

  // Hysteresis: crossing zero in a spin is not grip recovery. Require a
  // quiet rear axle and yaw continuously; briefly unloading must not chatter.
  const recovered = loaded && beta <= 2.5 * RAD && rearSlip <= .6 * rearLimit
    && Math.abs(car._angVelLocalY()) <= 18 * RAD;
  gate.quiet = recovered || !loaded ? gate.quiet + dt : 0;
  if (speed < 2 || gate.quiet >= .13) {
    gate.active = false;
    gate.quiet = 0;
    gate.handoff = true;
  }
}
