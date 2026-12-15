// NS gyro drives a virtual steering-wheel angle, not a vehicle-speed input curve.
export function gyroWheelRatio(value){return Number.isFinite(value)?Math.max(.25,Math.min(4,value)):1;}
export function gyroWheelCommand(roll, gain, spec){
  if(!Number.isFinite(roll))return null;
  const wheelDegrees=roll*gyroWheelRatio(gain);
  const ratio=spec.steerRatio>0&&Number.isFinite(spec.steerRatio)?spec.steerRatio:11;
  const lock=spec.maxSteer*ratio*180/Math.PI;
  return {roll,wheelDegrees,steer:lock>0?Math.max(-1,Math.min(1,wheelDegrees/lock)):0};
}
