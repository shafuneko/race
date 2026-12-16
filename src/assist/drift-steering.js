import { abs, atan2, clamp, lerp, min, sign, smoothstep } from '../sim/dmath.js';
import { gripRange } from './grip-steering.js';

const RAD = Math.PI / 180;
// +X left, +Z forward, +Y yaw. The front-axle velocity is the reference.
// A bounded, state-dependent under-counter bias retains some front lateral force
// during a powered slide. It is not a fixed drift-angle target or a chassis force.
export function driftSteering(car, steer, sens, profile, reactionAngle) {
  const u = car.vLocal.z, v = car.vLocal.x;
  const beta = u > 1 ? atan2(v, u) : 0;
  const r = car._angVelLocalY();
  const a = car.spec.wheelbase * (1 - car.spec.frontWeight);
  const nominal = u > 1 ? atan2(v + a * r, u) : 0;
  const weight = smoothstep(3, 14, u) * smoothstep(3 * RAD, 12 * RAD, abs(beta));
  const align = weight > 0 && reactionAngle ? reactionAngle(car, nominal) : nominal;
  let rearLoad = 0, rearFy = 0, driveLoad = 0;
  for (const w of car.wheels) {
    if (w.front || !w.contact) continue;
    rearLoad += w.Fz;
    rearFy += abs(w.fy);
    if (w.driven) driveLoad += w.Fz;
  }
  // Planar approximation of beta_dot = chi_dot - r. acc is proper acceleration;
  // remove gravity before projecting on the car axes.
  const ax = car.acc.x * car.left.x + (car.acc.y - 9.81) * car.left.y + car.acc.z * car.left.z;
  const az = car.acc.x * car.fwd.x + (car.acc.y - 9.81) * car.fwd.y + car.acc.z * car.fwd.z;
  const betaRate = u > 3 ? (u * ax - v * az) / (u * u + v * v) - r : 0;
  const grow = sign(beta) * betaRate;
  const rearUse = rearLoad > 1 ? rearFy / rearLoad : 0;
  const power = smoothstep(0.12, 0.65, car.input.throttle);
  const braking = 1 - smoothstep(0.02, 0.3, Math.max(car.input.brake, car.input.handbrake));
  const loadGate = rearLoad > 1 ? clamp(driveLoad / rearLoad, 0, 1) : 0;
  const slide = smoothstep(0.12, 0.35, abs(beta)) * (1 - smoothstep(0.55, 0.8, abs(beta)));
  const rateGate = 1 - smoothstep(0.0, 0.6, grow);
  const biasMag = 3 * RAD * power * braking * loadGate * slide * rateGate * smoothstep(0.15, 0.65, rearUse);
  const bias = beta * r < 0 && beta * align > 0 ? -sign(align) * min(abs(align), biasMag) : 0;
  const base = weight * (align + bias);
  const range = lerp(gripRange(car, sens, profile), profile.trim * sens, weight);
  const trim = steer * range;
  return { base, trim, weight, beta, align, bias, betaRate, target: base + trim };
}
