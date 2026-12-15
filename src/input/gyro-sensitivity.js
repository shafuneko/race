// Nintendo gyro stays direct; central input is less steep and full lock stays at ±45°.
export const DEFAULT_NS_GYRO_SENSITIVITY=.65;
export function shapeNsGyro(value,sensitivity){
  if(value===null||value===0)return value;
  const gain=Number.isFinite(sensitivity)?Math.max(.4,Math.min(1,sensitivity)):DEFAULT_NS_GYRO_SENSITIVITY;
  return Math.sign(value)*Math.pow(Math.min(1,Math.abs(value)),1/gain);
}
