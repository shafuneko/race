import { clamp } from '../sim/dmath.js';
export function directSteering(car, steer, sens) {
  return clamp(steer * sens, -1, 1) * car.spec.maxSteer;
}
