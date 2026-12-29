const limit = (v, max) => Math.max(-max, Math.min(max, v));

// Travel relative to the configured ride height, in metres. +X left, +Z forward.
function travel(car, wheel) {
  return car.sStatic + (car.spec.rideOffset?.[wheel.front ? 0 : 1] ?? 0) - wheel.s;
}

export function suspensionMotion(car, out) {
  const [fl, fr, rl, rr] = car.wheels;
  if (!car.spec || car.sStatic == null) {
    out.dive = out.lean = out.bump = 0;
    return out;
  }
  const a = travel(car, fl), b = travel(car, fr), c = travel(car, rl), d = travel(car, rr);
  out.dive = limit((a + b - c - d) / (2 * car.spec.wheelbase), 0.045);
  out.lean = limit(((b - a) / car.spec.trackF + (d - c) / car.spec.trackR) * 0.5, 0.07);
  out.bump = limit(-(fl.sv + fr.sv + rl.sv + rr.sv) * 0.25, 0.8);
  return out;
}

// Local camber only. The root already carries the chassis angle.
export function wheelTilt(spec, w) {
  const axle = w.front ? 0 : 1;
  const inward = -spec.staticCamber[axle] + (spec.camberGain?.[axle] ?? 0) * w.compression;
  return (w.left ? inward : -inward) - (w.front ? Math.sin(spec.caster || 0) * w.steer : 0);
}
