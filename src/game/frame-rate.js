// Measure intervals between rendered frames in wall time, independently of
// the simulation's catch-up cap. A suspended renderer has no frame interval.
export function createFrameRateMeter() {
  let start = null, frames = 0;
  function reset() { start = null; frames = 0; }
  function sample(nowMs) {
    if (start == null) { start = nowMs; return null; }
    const elapsedMs = nowMs - start;
    frames++;
    if (elapsedMs <= 1000) return null;
    const fps = frames * 1000 / elapsedMs;
    start = nowMs;
    frames = 0;
    return fps;
  }
  return { sample, reset };
}
