import { clamp } from '../sim/dmath.js';
import { patchAligningMoment } from './drift-rack.js';

const ONE_DEG = Math.PI / 180;
const FALLBACK_STIFFNESS = 1; // N m/rad; vanishing-reaction prior, not a second assist

// Estimate the virtual steer angle with no *net front restoring moment*.
// At the accepted wheel state, theta + local slip is that wheel's
// force-free heading if the measured moment opposes its lateral slip.
// Weight the two headings by their measured positive secant stiffness;
// the floor only regularizes this estimate near zero slip/torque.
export function frontReactionAngle(car, fallback) {
  const caster = car.spec.caster || 0, trailProjection = Math.sin(caster), patchProjection = Math.cos(caster);
  // Tiny regularization toward legacy front motion if the tyres provide no
  // usable measurement (takeoff, reverse, straight vanishing slip).
  let stiffness = FALLBACK_STIFFNESS, weighted = FALLBACK_STIFFNESS * fallback;
  for (const w of car.wheels) {
    if (!w.front || !w.contact || w.Fz <= 1 || !(w.Vx > 1)) continue;
    const slip = Math.atan2(w.Vy, w.Vx);
    const moment = patchProjection * patchAligningMoment(w) - trailProjection * w.Rl * w.fy;
    if (!Number.isFinite(slip) || !Number.isFinite(moment)) continue;
    const denom = slip * slip + ONE_DEG * ONE_DEG;
    const secant = moment * slip / denom;
    // A stale or opposite-signed reaction is not a restoring sample.
    if (secant <= 0 || !Number.isFinite(w.steer)) continue;
    stiffness += secant;
    weighted += secant * clamp(w.steer + slip, -car.spec.maxSteer, car.spec.maxSteer);
  }
  return weighted / stiffness;
}
