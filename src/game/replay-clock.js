// A recording covers the measured lap, not necessarily an integer number
// of 30 Hz samples. Old tapes can end one sample short of the finish.
export function replayDuration(time, count, hz) {
  const nominal = (count - 1) / hz;
  // A fixed step may cross a sample boundary and the finish together.
  return Number.isFinite(time) && time > 0 && Math.abs(time - nominal) <= 1 / hz + 0.002
    ? time : nominal;
}

export function replayIndex(t, duration, count, hz) {
  const last = count - 1;
  const tail = (last - 1) / hz;
  // Only the final interval may be shorter: interpolate to the captured
  // finish at its actual time. For older tapes hold the last valid sample.
  if (duration > tail && duration < last / hz && t > tail) {
    return last - 1 + Math.min(1, (t - tail) / (duration - tail));
  }
  return Math.min(t * hz, last);
}

export function advanceReplayClock(replay, dt, duration) {
  replay.t += dt;
  if (replay.t < duration) return false;
  replay.t %= duration;
  // The end and start of a pass can be kilometres apart. A loop is not
  // physical motion and must not enter the velocity or Doppler filters.
  replay.prevP = null;
  replay.dop = 1;
  return true;
}
