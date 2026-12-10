import { abs, clamp, lerp, smoothstep } from '../sim/dmath.js';

// Only driver input and forward speed determine the steering command in GRIP.
// Keep parking lock; at speed use a tire-specific, bounded steering range.
export function gripRange(car, sens, profile) {
  const max = car.spec.maxSteer;
  const high = car.tireF.aPeak * profile.alim;
  return clamp(lerp(max, high, smoothstep(3, 14, abs(car.vLocal.z))) * sens, 0, max);
}
export function gripSteering(car, steer, sens, profile) {
  return steer * gripRange(car, sens, profile);
}
