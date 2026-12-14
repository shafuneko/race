// Standard right stick: +X is right, +Y is back in the Gamepad API.
export function cameraStick(p, S, B) {
  if (p.mapping !== 'standard' || S.wheelMode || p.axes.length < 4) return null;
  // Do not move the camera when a user has deliberately made this stick a driving axis.
  const drive = B.pad;
  if (['steer','throttle','brake','handbrake','clutch'].some(k => drive[k]?.t === 'a' && (drive[k].i === 2 || drive[k].i === 3))) return null;
  const x = p.axes[2], y = p.axes[3];
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.hypot(x, y) <= .18) return null;
  return { x, y };
}

export function stepCameraStickYaw(yaw, stick, dt) {
  // The car's positive X is left, hence stick-right is negative world yaw.
  const goal = stick ? Math.atan2(-stick.x, -stick.y) : 0;
  const delta = Math.atan2(Math.sin(goal - yaw), Math.cos(goal - yaw));
  const next = yaw + delta * Math.min(1, dt * (stick ? 24 : 18));
  const wrapped = Math.atan2(Math.sin(next), Math.cos(next));
  return !stick && Math.abs(wrapped) < .002 ? 0 : wrapped;
}
