import { clamp } from '../sim/dmath.js';
// Provisional virtual rack speed, rad/s at the reference road wheel (not steering wheel).
export const RACK_RATE = 6;
export function limitSteering(target, previous, max, dt) {
  const goal = clamp(target, -max, max);
  const prev = clamp(previous, -max, max);
  const step = RACK_RATE * Math.max(0, dt);
  return clamp(prev + clamp(goal - prev, -step, step), -max, max);
}
