globalThis.addEventListener = () => {};
const { Controls } = await import('../src/game/input.js');
const { World, DT } = await import('../src/sim/world.js');
for (const assist of [true, false]) {
  const w = new World(); const car = w.car; const c = new Controls(); c.settings.steerAssist = assist; car.tc = true;
  w.respawn(2700); // back straight
  c.device = 'keyboard';
  // accelerate to ~110 km/h
  c.raw.throttle = 1;
  let t = 0;
  while (car.vLocal.z < 30) { c.apply(car, DT); w.step(); t += DT; }
  c.raw.throttle = 0.6;
  // full left on keyboard for 1.2s
  let maxYaw = 0, maxBeta = 0, maxAf = 0, maxAr = 0;
  c.raw.steer = 1;
  for (let i = 0; i < 1200; i++) { c.apply(car, DT); w.step(); const b = Math.atan2(car.vLocal.x, car.vLocal.z); maxBeta = Math.max(maxBeta, Math.abs(b)); maxAf = Math.max(maxAf, Math.abs(car.wheels[0].alpha)); maxAr = Math.max(maxAr, Math.abs(car.wheels[2].alpha)); }
  const lat = -(car.acc.x * car.left.x + car.acc.z * car.left.z) / 9.81;
  console.log(`assist=${assist} after 1.2s full-left @108kmh: steer=${car.input.steer.toFixed(2)} v=${(car.speed*3.6).toFixed(0)} latG=${lat.toFixed(2)} beta=${(maxBeta*57.3).toFixed(1)} maxSlipF=${(maxAf*57.3).toFixed(1)} maxSlipR=${(maxAr*57.3).toFixed(1)}`);
  c.raw.steer = 0;
  for (let i = 0; i < 2000; i++) { c.apply(car, DT); w.step(); }
  console.log(`   release 2s: yawRate=${(car._angVelLocalY()*57.3).toFixed(1)}deg/s beta=${(Math.atan2(car.vLocal.x, car.vLocal.z)*57.3).toFixed(1)} d=${w.d.toFixed(1)}`);
}
