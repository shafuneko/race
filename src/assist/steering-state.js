export function steeringState(controls, car) {
  if (controls._steerCar !== car || controls._steerEpoch !== car.controlEpoch) {
    controls._steerCar = car;
    controls._steerEpoch = car.controlEpoch;
    controls._steerCmd = 0;
  }
  return controls._steerCmd ?? 0;
}
