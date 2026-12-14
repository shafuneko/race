// Scoped free-field propagation for the existing S15 D-coloured tail only.
const AIR_MPS = 343, WIDE_REF_M = 2.46, MIN_M = 0.75, MAX_M = 25;
const FADE_SEC = 0.060, REDISTANCE_M = 0.12;

export function s15TailTransfer(observation) {
  const {mode, metres} = observation || {};
  if ((mode !== 'WIDE' && mode !== 'CHASE') || !Number.isFinite(metres) || metres < MIN_M || metres > MAX_M) return null;
  // Do not boost above the calibrated WIDE level in the unvalidated near field.
  return {mode, metres, delay: metres / AIR_MPS, level: Math.min(1, WIDE_REF_M / metres)};
}

// Delay times are written only on silent taps. Crossfade to newly measured
// fixed reads rather than sweeping a delay (which would bend source pitch).
// The original direct route stays completely unmodified outside this scope.
export function connectS15TailPath(ctx, input, output) {
  const bypass = ctx.createGain();
  const taps = [0, 1].map(() => {
    const read = ctx.createDelay(MAX_M / AIR_MPS), level = ctx.createGain();
    level.gain.value = 0;
    input.connect(read).connect(level).connect(output);
    return {read, level};
  });
  bypass.gain.value = 1;
  input.disconnect(output);
  input.connect(bypass).connect(output);
  let active = -1, settledAt = 0, last = null;
  return {
    apply(v, t) {
      if (t < settledAt || (last?.mode === v.mode && Math.abs(last.metres - v.metres) < REDISTANCE_M)) return;
      const next = active === 0 ? 1 : 0;
      const nextTap = taps[next];
      nextTap.read.delayTime.setValueAtTime(v.delay, t);
      nextTap.level.gain.setValueAtTime(0, t);
      nextTap.level.gain.linearRampToValueAtTime(v.level, t + FADE_SEC);
      const prev = active < 0 ? bypass.gain : taps[active].level.gain;
      prev.setValueAtTime(active < 0 ? 1 : last.level, t);
      prev.linearRampToValueAtTime(0, t + FADE_SEC);
      active = next; last = v; settledAt = t + FADE_SEC;
    },
    disconnect() {
      input.disconnect(bypass); bypass.disconnect();
      for (const {read, level} of taps) {
        input.disconnect(read); read.disconnect(); level.disconnect();
      }
      input.connect(output);
    },
  };
}
