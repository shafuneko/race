import { abs, clamp, min, sign, smoothstep } from '../sim/dmath.js';

const RAD = Math.PI / 180;

// Released-control yaw damping. The ordinary alignment/trim is unchanged;
// this term opposes remaining rotation as sideslip returns to neutral.
export function driftReturnDamping(car, raw, steer, beta, betaRate) {
  const u = car.vLocal.z;
  if (car.previewTire !== 'r5' || u <= 17 || car.wallHit) return 0;
  const driver = Math.max(abs(raw.steer), abs(steer));
  const throttle = Math.max(raw.throttle, car.input.throttle);
  const brake = Math.max(raw.brake, raw.handbrake, car.input.brake, car.input.handbrake);
  if (driver >= 0.25 || throttle >= 0.2 || brake >= 0.12) return 0;

  const left = car.wheels[0], right = car.wheels[1];
  if (!left.contact || !right.contact || min(left.Fz, right.Fz) <= 1) return 0;
  const mu = (left.Fz * left.surfMu + right.Fz * right.surfMu) / (left.Fz + right.Fz);
  if (!(mu < 0.78)) return 0;
  const yaw = car._angVelLocalY(), direction = sign(yaw);
  const returning = smoothstep(5 * RAD, 18 * RAD, -direction * betaRate);
  const alignedSide = smoothstep(-6 * RAD, 2 * RAD, direction * beta);
  const excessSlip = 1 - smoothstep(22 * RAD, 36 * RAD, abs(beta));
  const grip = 1 - smoothstep(0.55, 0.78, mu);
  const released = (1 - smoothstep(0.06, 0.25, driver))
    * (1 - smoothstep(0.055, 0.2, throttle))
    * (1 - smoothstep(0.02, 0.12, brake));
  const weight = smoothstep(17, 24, u) * grip * released * returning * alignedSide * excessSlip;
  if (!(weight > 0)) return 0;

  // Radians of reference road-wheel angle. A bounded derivative term, not a
  // second yaw controller or an increase of the steady countersteer gain.
  return clamp(-0.105 * yaw, -8 * RAD, 8 * RAD) * weight;
}
