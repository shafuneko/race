// The track stores left/right in track coordinates. Playback pan is in the
// current camera's coordinates, so a back-looking listener hears the opposite
// ear, and a camera turning through 90 degrees hears the wall centred.
export function barrierCameraPan(side, leftX, leftZ, forwardX, forwardZ) {
  const nominal = side > 0 ? -1 : 1;
  if (![leftX, leftZ, forwardX, forwardZ].every(Number.isFinite)) return nominal;
  const h = Math.hypot(forwardX, forwardZ);
  if (h < 1e-6) return nominal;
  return Math.max(-1, Math.min(1, nominal * (forwardZ * leftX - forwardX * leftZ) / h));
}
