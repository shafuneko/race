// Driving exterior only. Source positions are visual approximations in car
// coordinates (+z forward), not OEM directivity or measured microphone levels.
const NEAR_M = 0.75;
// Where the levels were set by ear: behind the car, height above the CG and distance (m). It stays put when the
// WIDE camera is moved, or every other view would change loudness with it.
export const LEVEL_POSE = Object.freeze({ h: 1.12, dist: 4.25 });

export function hasExteriorSources(spec) {
  return (spec?.carId === 'TOY_86' && spec.sound === 'F4_NA') ||
    (spec?.carId === 'MCL_720S' && spec.sound === 'V8_FLAT_TT');
}

// Apply calibrated-reference 1/r pressure loss (−6 dB/doubling in the far
// field). At/inside the existing reference distance retain unity rather
// than extrapolating unmeasured near-field gain. No directional EQ.
export function exteriorPressureGain(distance, reference, near = NEAR_M) {
  if (!Number.isFinite(distance) || !Number.isFinite(reference) || !Number.isFinite(near) ||
      !(reference > 0) || !(near > 0) || distance <= reference) return 1;
  return Math.hypot(near, reference) / Math.hypot(near, distance);
}

export function exteriorSourceGains(spec, listener, wide) {
  if (!hasExteriorSources(spec) || !wide || !listener ||
      ![listener.x, listener.y, listener.z, wide.h, wide.dist].every(Number.isFinite) ||
      !(wide.dist > 0)) return null;

  const [len, width] = spec.dims || [];
  if (!(Number.isFinite(len) && len > 0 && Number.isFinite(width) && width > 0 &&
      Number.isFinite(spec.cgHeight) && Number.isFinite(spec.wheelbase) && spec.wheelbase > 0)) return null;
  const front = spec.carId === 'TOY_86';
  const rear = { x: 0, y: wide.h, z: -wide.dist };
  // Midpoint of the outlets on the existing GT86 and 720S game meshes (metres
  // above nominal ground, from asset extras and wheelbase at stock ride).
  // The worklet already sums/pans the outlets; do not duplicate either stem.
  const tailY = (front ? 0.30 : 0.77) - spec.cgHeight;
  const tailZ = (front ? -0.50 : -0.41) * len;
  function inletDistance({ x, y, z }) {
    if (front) return Math.hypot(x, y - (0.38 - spec.cgHeight), z - 0.34 * len);
    // The already combined M840T source corresponds to both rear-quarter
    // ducts. Keep the existing equivalent equal-power distance convention.
    const dy = y - (0.72 - spec.cgHeight), dz = z + 0.20 * len, dx = 0.42 * width;
    const left = Math.max(0.5, Math.hypot(x - dx, dy, dz));
    const right = Math.max(0.5, Math.hypot(x + dx, dy, dz));
    return Math.SQRT2 / Math.hypot(1 / left, 1 / right);
  }
  const tailM = Math.hypot(listener.x, listener.y - tailY, listener.z - tailZ);
  const tailRef = Math.hypot(rear.y - tailY, rear.z - tailZ);
  const inletM = inletDistance(listener), inletRef = inletDistance(rear);
  // Ch2 and Ch3 share the induction distance. Retain Ch3's previous
  // relative gain at the reference pose, not a second 1/r multiplier.
  const inletReference = front ? 1 :
    Math.hypot(rear.y - (0.68 - spec.cgHeight), rear.z + 0.48 * len) / inletRef;
  return {
    tail: exteriorPressureGain(tailM, tailRef),
    // Ch2 combines duct/engine-bay radiation rather than a tiny nozzle.
    // Half the wheelbase is a broad effective near region for that aggregate.
    induction: exteriorPressureGain(inletM, inletRef, spec.wheelbase / 2),
    inletReference,
  };
}
