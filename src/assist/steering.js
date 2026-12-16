import { clamp } from '../sim/dmath.js';
import { gripSteering } from './grip-steering.js';
import { driftSteering } from './drift-steering.js';
import { driftEarlyReturnDamping, driftReturnDamping } from './drift-return.js';
import { directSteering } from './direct-steering.js';
import { reactionRackStep } from './drift-rack.js';
import { frontReactionAngle } from './drift-reaction-angle.js';
import { recoveryAlignmentScale } from './drift-recovery-angle.js';
import { limitSteering } from './steering-limits.js';
import { steeringState } from './steering-state.js';

const rad = Math.PI / 180;
// Custom level changes input authority, not the drift alignment reference.
export const ASSIST = {
  strong: { alim: 0.92, trim: 10 * rad },
  std: { alim: 0.98, trim: 12 * rad },
  light: { alim: 1.08, trim: 15 * rad },
  off: { alim: 1.2, trim: 12 * rad },
};
export function steeringMode(S, car) {
  if (S.wheelMode) return 'wheel';
  if (S.steerAssist === false || S.assistLevel === 'off') return 'off';
  if (S.style === 'sim') return 'sim';
  if (S.style === 'grip' || S.style === 'drift') return S.style;
  // Custom and older test harnesses without a style retain the drift toggle.
  return (S.driftAssist ?? car.driftAssist) ? 'drift' : 'grip';
}
export function applySteering(car, dt, gyro) {
  const f = this.f, S = this.settings, inp = car.input;
  const max = car.spec.maxSteer, sens = S.steerSens ?? 1;
  const P = ASSIST[S.assistLevel] || ASSIST.std;
  const previous = steeringState(this, car), mode = Number.isFinite(gyro) ? 'gyro' : steeringMode(S, car);
  inp.steerIntent = mode === 'gyro' ? clamp(gyro, -1, 1) : f.steer;
  const useReactionRack = mode === 'drift' && car.previewTire === 'r5' && S.driftRack === 'front-reaction'
    && (this.device === 'keyboard' || (this.device === 'gamepad' && this.controllerGyro?.status() === 'off'));
  let rack = null;
  if (!useReactionRack) this._reactionRack = null;
  let base = 0, trim = 0, weight = 0, align = 0, beta = 0, bias = 0, betaRate = 0, returnDamp = 0, alignReturnScale = 1, target;
  if (mode === 'gyro') {
    target = trim = directSteering(car, inp.steerIntent, 1);
  } else if (mode === 'wheel') {
    const k = ((S.wheelRotation ?? 540) / 2) / (max * (car.spec.steerRatio || 11) * 57.3);
    target = directSteering(car, f.steer, k);
    trim = target;
  } else if (mode === 'off' || mode === 'sim') {
    target = directSteering(car, f.steer, sens);
    trim = target;
  } else if (useReactionRack) {
    const state = this._reactionRack ||= { speed: 0, capture: null, lastFiltered: 0 };
    rack = reactionRackStep(state, car, this.raw.steer, f.steer, previous, sens, dt);
    target = rack.angle;
  } else if (mode === 'drift') {
    const reaction = car.previewTire === 'r5' && S.driftRack === 'legacy-front-reaction'
      && (this.device !== 'gamepad' || this.controllerGyro?.status() === 'off') ? frontReactionAngle : undefined;
    ({ base, trim, weight, align, beta, bias, betaRate, target } = driftSteering(car, f.steer, sens, P, reaction));
    if (reaction && base !== 0) {
      alignReturnScale = recoveryAlignmentScale(car, this.raw.steer, f.steer, base, beta, betaRate);
      if (alignReturnScale !== 1) target = trim + base * alignReturnScale;
    }
    returnDamp = driftReturnDamping(car, this.raw, f.steer, beta, betaRate);
    const earlyDamp = driftEarlyReturnDamping(car, this.raw, f.steer, beta, betaRate);
    // Both oppose yaw. Use the stronger phase, never stack them.
    if (Math.abs(earlyDamp) > Math.abs(returnDamp)) returnDamp = earlyDamp;
    if (returnDamp !== 0) target += returnDamp;
  } else {
    target = trim = gripSteering(car, f.steer, sens, P);
  }
  // Explicit OFF and legacy wheel compatibility retain direct input; all named
  // driving modes use the final rack limiter, including transitions between them.
  const cmd = mode === 'off' || mode === 'wheel' || mode === 'gyro' ? clamp(target, -max, max) : limitSteering(target, previous, max, dt);
  this._steerCmd = cmd;
  inp.steer = cmd / max;
  // Preserve exact normalized direct-input compatibility (avoid rad round trip).
  if (mode === 'off') inp.steer = clamp(f.steer * sens, -1, 1);
  if (mode === 'gyro') inp.steer = inp.steerIntent;
  this.driftActive = rack ? rack.released && Math.abs(rack.roadTorque) > 2
    : mode === 'drift' && weight > 0.1 && Math.abs(base) > 0.015;
  // Debug snapshot, not a physics input. Radians, except weight and mode.
  const d = this.steeringDebug ||= {};
  Object.assign(d, { mode, base, trim, weight, align, beta, bias, betaRate, returnDamp, alignReturnScale, rackReleased: rack?.released, rackTorque: rack?.roadTorque,
    rackHandTorque: rack && !rack.released ? rack.appliedTorque : 0, rackGripAngle: rack?.anchor,
    rackGripTarget: rack && !rack.released ? rack.target : undefined, rackRate: rack?.speed, target, cmd, limited: clamp(target, -max, max) !== target });
}
