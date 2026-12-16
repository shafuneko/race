export function steeringState(controls, car) {
  if (controls._steerCar !== car || controls._steerEpoch !== car.controlEpoch) {
    controls._steerCar = car;
    controls._steerEpoch = car.controlEpoch;
    controls._steerCmd = 0;
    controls._reactionRack = null;
  }
  return controls._steerCmd ?? 0;
}
