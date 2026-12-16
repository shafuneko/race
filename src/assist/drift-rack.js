import { clamp, smoothstep } from '../sim/dmath.js';

export const RACK_RATE_LIMIT = 3.2; // rad/s at reference road wheel
const INERTIA = 3; // kg m² referred to road-wheel angle; virtual actuator
const FREE_DAMPING = 100; // N m s/rad
const HELD_DAMPING = 175; // N m s/rad
const HAND_STIFFNESS = 2600; // N m/rad; virtual position servo while held
const DRY_FRICTION = 3; // N m; virtual rack, not a measured hardware value

// R5 brush stresses are densities over normalized patch length. Cell 0
// is the leading edge in forward rolling. Read the accepted brush state;
// never feed this moment back as a chassis torque or change tire forces.
export function patchAligningMoment(wheel) {
  const b = wheel._previewBrush?.brush;
  if (!b) return 0;
  let moment = 0;
  for (let i = 0; i < b.cells; i++) moment += (0.5 - (i + 0.5) / b.cells) * b.y[i];
  return moment * b.length / b.cells;
}

export function rackAligningMoment(car) {
  // Approximate caster axis through wheel centre. Ground mechanical
  // trail is Rl*tan(caster), so its projected torque is -Fy*Rl*sin(caster).
  const caster = car.spec.caster || 0, cs = Math.cos(caster), sn = Math.sin(caster);
  let torque = 0;
  for (let i = 0; i < 2; i++) {
    const w = car.wheels[i];
    if (w.contact && w.Fz > 1) torque += patchAligningMoment(w) * cs - w.fy * w.Rl * sn;
  }
  return clamp(torque, -300, 300) * smoothstep(2, 7, car.vLocal.z);
}

export function stepRack(previous, speed, torque, damping, limit, dt) {
  // Implicit viscous damping and a bounded Coulomb impulse. This can stop
  // the rack without flipping its rate. Neither grip nor release resets it.
  const p = INERTIA * speed + dt * torque;
  const afterFriction = Math.sign(p) * Math.max(0, Math.abs(p) - dt * DRY_FRICTION);
  const nextSpeed = clamp(afterFriction / (INERTIA + dt * damping), -RACK_RATE_LIMIT, RACK_RATE_LIMIT);
  const rawAngle = previous + dt * nextSpeed;
  const angle = clamp(rawAngle, -limit, limit);
  return { angle, speed: angle === rawAngle ? nextSpeed : 0 };
}

// The virtual hand-off rack can lag a strong tyre-driven return and feed an
// opposite yaw swing. Relieve resistance only when front reaction itself
// already unwinds the steering, smoothly restoring it near centre.
export function releasedRackDamping(angle, roadTorque) {
  const reverseLoad = -Math.sign(angle) * roadTorque;
  return FREE_DAMPING - 65 * smoothstep(.025, .12, Math.abs(angle)) * smoothstep(5, 45, reverseLoad);
}

function relativeAngle(input, capture) {
  const f = clamp(input, -1, 1);
  return f * capture.lock;
}

export function reactionRackStep(state, car, raw, filtered, previous, sens, dt) {
  const released = raw === 0;
  const limit = car.spec.maxSteer;
  let target = previous, roadTorque = 0, appliedTorque = 0;
  if (released) {
    state.capture = null;
    roadTorque = rackAligningMoment(car);
    appliedTorque = roadTorque;
  } else {
    // Anchor on the actual rack position at capture, not the old assist
    // target or the centre. Subtract the previous filtered stick position
    // so a quick release/re-grip doesn't count leftover deflection twice.
    state.capture ||= {
      angle: previous, input: state.lastFiltered,
      lock: limit * Math.min(1, sens),
    };
    const c = state.capture;
    target = clamp(c.angle + relativeAngle(filtered, c) - relativeAngle(c.input, c), -limit, limit);
    appliedTorque = clamp(HAND_STIFFNESS * (target - previous), -380, 380);
  }
  const damping = released ? releasedRackDamping(previous, roadTorque) : HELD_DAMPING;
  const result = stepRack(previous, state.speed, appliedTorque, damping, limit, dt);
  state.speed = result.speed;
  state.lastFiltered = filtered;
  return { ...result, released, target, roadTorque, appliedTorque, anchor: state.capture?.angle };
}
