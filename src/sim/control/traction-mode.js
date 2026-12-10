// DRIFT shares SPORT's slip targets, brake-TC, ABS/EBC policy; only its
// sideslip/yaw-based positive-drive torque restriction is disabled.
export function setTractionMode(car, mode) {
  const tc = mode === true || mode === 'sport' || mode === 'drift';
  const tcSport = mode === 'sport' || mode === 'drift';
  const tcDrift = mode === 'drift';
  if (car.tc !== tc || car.tcSport !== tcSport || !!car.tcDrift !== tcDrift) {
    // Do not inherit integrators or per-wheel targets from a different mode.
    car._tcI = car._tcCut = car._ebI = car._eb = 0;
    car._bPrevTC = undefined;
    for (const w of car.wheels) {
      w.tcI = w.tcB = 0;
      w._kT = undefined;
    }
  }
  car.tc = tc;
  car.tcSport = tcSport;
  car.tcDrift = tcDrift;
}
