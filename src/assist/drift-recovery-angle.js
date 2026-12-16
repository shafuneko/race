import { abs, sign, smoothstep } from '../sim/dmath.js';

const RAD = Math.PI / 180;
const MAX_RELEASE = 0.65;

// Fade only the existing alignment angle while the nose is rotating into a
// closing sideslip. Once the slip passes through neutral, that alignment can
// oppose remaining rotation; do not suppress it on the opposite side.
// Angles/rates refer to the chassis/reference road wheel, not a hardware rack.
export function recoveryAlignmentScale(car, rawSteer, steer, base, beta, betaRate) {
  const side = sign(beta);
  const yawIntoReturn = side * car._angVelLocalY();
  const closing = -side * betaRate;
  if (!(yawIntoReturn > 0 && closing > 0 && side * base > 0)) return 1;
  const a = car.wheels[0], b = car.wheels[1];
  if (!a.contact || !b.contact || !(a.Fz > 1 && b.Fz > 1)) return 1;

  const released = 1 - smoothstep(0.20, 0.55, Math.max(abs(rawSteer), abs(steer)));
  const recovery = smoothstep(8 * RAD, 37 * RAD, closing)
    * smoothstep(8 * RAD, 26 * RAD, yawIntoReturn);
  // This correction is for powered recovery. Fade in toward sustained power
  // rather than altering the separate low-throttle return behavior.
  const power = smoothstep(0.25, 0.45, car.input.throttle);
  // Reduce the existing correction, never generate a new counter angle.
  return 1 - MAX_RELEASE * recovery * released * power;
}
