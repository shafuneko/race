// The live path uses the same binary ignition source control as replay.
// It may anchor only a live-observed, still-current part of a shift.
import { shiftRatioRemaining } from '../../sim/physics/powertrain.js';

export function engineShiftCut(car) {
  return car.shiftTimer > 0 && car.shiftTarget > car.gear;
}

// Count the same finite fixed decrements as the physical gear switch, not
// an authored ECU duration or a new beat length. Both values are in seconds.
export function remainingShiftCut(timer, whole, step) {
  if (!Number.isFinite(timer) || !Number.isFinite(whole) || !Number.isFinite(step) ||
      !(whole > 0) || timer > whole || !(step > 0) || whole / step > 1000) return 0;
  const threshold = whole * shiftRatioRemaining;
  let ticks = 0;
  while (timer > threshold) { timer -= step; ticks++; }
  return ticks * step;
}

export function makeLiveCutOutput() {
  let lane = null, car0 = null, epoch = null, gear = null, target = null, eligible = false;
  function stop(now) {
    if (!lane) return;
    lane.param.cancelScheduledValues(now);
    lane.param.setValueAtTime(0, now);
    lane = null;
    // Keep observation identity: resuming an already active shift must not
    // restart the prior pulse even if the source still has an open clutch.
  }
  function apply(param, car, now, running, step, cutOnShift = true) {
    const same = car === car0 && car.controlEpoch === epoch;
    const on = cutOnShift && engineShiftCut(car);
    const fresh = same && (!eligible || gear !== car.gear || target !== car.shiftTarget);
    if (lane && (lane.param !== param || !same || !running || now < lane.last)) stop(now);
    const activeLane = !!lane;                  // no late start on owner/transport re-entry
    car0 = car; epoch = car.controlEpoch; gear = car.gear; target = car.shiftTarget; eligible = on;
    if (!running) { param?.setValueAtTime(+!!car.limiterCut, now); return; }
    if (!param) return;
    if (!lane) lane = { param, until: now, limiter: null, last: now };
    const a = lane, limiter = !!car.limiterCut;
    const end = a.until;
    // If gear has already engaged, a frame-batched cut cannot be backfilled.
    // If the simulation completes/aborts before audio reaches a queued end,
    // end immediately rather than cutting the already-engaged gear.
    const overlap = fresh && a.until > now;
    if (!on || overlap) a.until = now;
    if (fresh && activeLane && on && !overlap) a.until = now + remainingShiftCut(car.shiftTimer, car.spec.shiftTime, step);
    if (limiter !== a.limiter || a.until !== end && (a.until > now || end > now)) {
      param.cancelScheduledValues(now);
      param.setValueAtTime(+(limiter || a.until > now), now);
      if (!limiter && a.until > now) param.setValueAtTime(0, a.until);
    }
    a.limiter = limiter; a.last = now;
  }
  return { apply, stop };
}
