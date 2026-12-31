// DRIFT shares SPORT's ABS/EBC policy. Its own slip targets (traction.js) take the
// engine cut and the brake-TC out of a drift, except when the car is about to spin.
export function setTractionMode(car, mode) {
  const tc = mode === true || mode === 'sport' || mode === 'drift';
  const tcSport = mode === 'sport' || mode === 'drift';
  const tcDrift = mode === 'drift';
  if (car.tc !== tc || car.tcSport !== tcSport || !!car.tcDrift !== tcDrift) {
    // Do not inherit integrators or per-wheel targets from a different mode.
    car._tcI = car._tcCut = car._tcSlide = car._ebI = car._eb = 0;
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
