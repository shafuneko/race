import { clamp } from '../sim/dmath.js';
import { gripSteering } from './grip-steering.js';
import { driftSteering } from './drift-steering.js';
import { driftEarlyReturnDamping, driftReturnDamping } from './drift-return.js';
import { directSteering } from './direct-steering.js';
import { reactionRackStep, stepRackToGrip } from './drift-rack.js';
import { updateRackEngagement } from './drift-rack-engagement.js';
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
  const rackAvailable = mode === 'drift' && car.previewTire === 'r5' && S.driftRack === 'front-reaction'
    && (this.device === 'keyboard' || (this.device === 'gamepad' && this.controllerGyro?.status() === 'off'));
  const gate = rackAvailable && this.gateDriftRack
    ? (this._reactionRackGate ||= { active: false, quiet: 0, speed: 0, previousInput: 0, handoff: false }) : null;
  if (gate) updateRackEngagement(gate, car, dt);
  else this._reactionRackGate = null;
  const useReactionRack = rackAvailable && (!gate || gate.active);
  let rack = null, gripHandoff = null;
  if (!useReactionRack) this._reactionRack = null;
  let base = 0, trim = 0, weight = 0, align = 0, beta = 0, bias = 0, betaRate = 0, returnDamp = 0, target;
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
    const state = this._reactionRack ||= { speed: gate?.speed ?? 0, capture: null, lastFiltered: gate?.previousInput ?? 0 };
    rack = reactionRackStep(state, car, this.raw.steer, f.steer, previous, sens, dt);
    target = rack.angle;
  } else if (gate) {
    const ordinaryGrip = gripSteering(car, f.steer, sens, P);
    target = trim = ordinaryGrip;
    if (gate.handoff) {
      gripHandoff = stepRackToGrip(previous, gate.speed, ordinaryGrip, max, dt);
      target = gripHandoff.angle;
      const directRate = dt > 0 ? (limitSteering(ordinaryGrip, target, max, dt) - target) / dt : 0;
      if (Math.abs(ordinaryGrip - target) < .001 && Math.abs(directRate - gripHandoff.speed) < .02) gate.handoff = false;
    }
  } else if (mode === 'drift') {
    ({ base, trim, weight, align, beta, bias, betaRate, target } = driftSteering(car, f.steer, sens, P));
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
  if (gate) {
    gate.speed = rack?.speed ?? gripHandoff?.speed ?? (dt > 0 ? (cmd - previous) / dt : gate.speed);
    gate.previousInput = f.steer;
  }
  inp.steer = cmd / max;
  // Preserve exact normalized direct-input compatibility (avoid rad round trip).
  if (mode === 'off') inp.steer = clamp(f.steer * sens, -1, 1);
  if (mode === 'gyro') inp.steer = inp.steerIntent;
  this.driftActive = rack ? rack.released && Math.abs(rack.roadTorque) > 2
    : mode === 'drift' && weight > 0.1 && Math.abs(base) > 0.015;
  // Debug snapshot, not a physics input. Radians, except weight and mode.
  const d = this.steeringDebug ||= {};
  Object.assign(d, { mode, base, trim, weight, align, beta, bias, betaRate, returnDamp, rackReleased: rack?.released, rackTorque: rack?.roadTorque,
    rackHandTorque: rack && !rack.released ? rack.appliedTorque : 0, rackGripAngle: rack?.anchor,
    rackGripTarget: rack && !rack.released ? rack.target : undefined, rackRate: rack?.speed ?? gripHandoff?.speed,
    rackPhase: gate ? rack ? 'slide' : gripHandoff ? 'handoff' : 'grip' : undefined,
    target, cmd, limited: clamp(target, -max, max) !== target });
}
