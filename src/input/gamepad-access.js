// Gamepad is optional. A Permissions-Policy denial can leave the API
// present but throwing; do not repeat the violation on every frame.
let denied = false;

export function gamepadSlots() {
  if (denied || typeof navigator === 'undefined') return [];
  try {
    return navigator.getGamepads?.() ?? [];
  } catch (error) {
    if (error?.name !== 'SecurityError') throw error;
    denied = true; // A new document gets a fresh policy and module instance.
    return [];
  }
}
