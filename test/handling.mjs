// Handling metrics on a flat skidpad: steady-state balance, lift-off rotation, drift sustainability.
globalThis.addEventListener = () => {};
const { Car } = await import('../src/sim/car.js');
const { buildSpec } = await import('../src/sim/carspec.js');
const { V3 } = await import('../src/sim/dmath.js');
const flat = { query(x, z, h, o) { o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.mu = 1; o.drag = 0; o.type = 0; o.d = 0; o.s = 0; return o; } };
const DT = 0.001;
const beta = (c) => Math.atan2(c.vLocal.x, c.vLocal.z) * 57.3;
const yawr = (c) => c._angVelLocalY() * 57.3;
export function run(code = 'FR', mod = () => {}) {
  const sp = buildSpec(code[0], code[1] === 'F' ? 'FWD' : code[1] === 'R' ? 'RWD' : 'AWD'); mod(sp);
  const mk = () => { const c = new Car(sp, flat); c.reset(new V3(), 0); c.tc = false; for (let i = 0; i < 800; i++) c.step(DT); return c; };
  const out = {};
  // 1) steady-state ramp at 80 km/h: slip angles at max lateral
  let c = mk(); c.input.throttle = 1; while (c.vLocal.z < 22) c.step(DT);
  let best = { lat: 0 };
  for (let i = 0; i < 7000; i++) {
    c.input.steer = Math.min(1, i / 6000) * 0.32;
    c.input.throttle = Math.max(0, Math.min(1, 0.12 + (22 - c.vLocal.z) * 0.15));
    c.step(DT);
    const lat = Math.abs(c.acc.x * c.left.x + c.acc.z * c.left.z) / 9.81;
    if (lat > best.lat) best = { lat, aF: Math.abs(c.wheels[1].alpha) * 57.3, aR: Math.abs(c.wheels[3].alpha) * 57.3, st: c.input.steer };
  }
  out.ss = `lat ${best.lat.toFixed(2)} aF ${best.aF.toFixed(1)} aR ${best.aR.toFixed(1)} @st ${best.st.toFixed(2)}`;
  // 2) lift-off: steady 0.8g left turn at 90 km/h, then throttle -> 0 : yaw-rate gain
  c = mk(); c.input.throttle = 1; while (c.vLocal.z < 25) c.step(DT);
  for (let i = 0; i < 3000; i++) { c.input.steer = 0.17; c.input.throttle = Math.max(0, Math.min(1, 0.25 + (25 - c.vLocal.z) * 0.3)); c.step(DT); }
  const y0 = yawr(c); let ymax = y0, bmax = 0;
  c.input.throttle = 0;
  for (let i = 0; i < 1500; i++) { c.step(DT); ymax = Math.max(ymax, yawr(c)); bmax = Math.max(bmax, -beta(c)); }
  out.lift = `yaw ${y0.toFixed(0)}->${ymax.toFixed(0)} deg/s, beta max ${bmax.toFixed(1)}`;
  // 3) drift hold: feint + clutch-kick style entry, then PD controller holding beta = 25° with throttle & countersteer
  c = mk(); c.input.throttle = 1; while (c.vLocal.z < 19) c.step(DT);
  c.input.steer = -0.3; for (let i = 0; i < 350; i++) { c.input.throttle = 0; c.step(DT); } // feint right
  c.input.steer = 0.9; for (let i = 0; i < 450; i++) { c.input.throttle = 0.0; c.step(DT); } // flick left, lift
  let held = 0, spun = false, minV = 99, bsum = 0, n = 0;
  for (let i = 0; i < 6000; i++) {
    const b = -beta(c); // + = sliding with nose inside (left turn drift)
    const r = yawr(c);
    // countersteer: steer toward velocity (negative) proportional to beta, plus yaw damping
    c.input.steer = Math.max(-1, Math.min(1, -(b - 8) / 40 * 1.0 - (r - 35) * 0.006));
    c.input.throttle = Math.max(0, Math.min(1, 0.55 + (25 - b) * 0.04));
    c.step(DT);
    if (b > 12 && b < 50) held++;
    if (b > 80) { spun = true; break; }
    minV = Math.min(minV, c.speed); bsum += b; n++;
  }
  out.drift = `held ${(held / 1000).toFixed(1)}s of 6s, spun=${spun}, meanBeta ${(bsum / n).toFixed(0)}, minV ${(minV * 3.6).toFixed(0)}`;
  return out;
}
if (process.argv[1].endsWith('handling.mjs')) for (const code of process.argv.slice(2).length ? process.argv.slice(2) : ['FR']) console.log(code, JSON.stringify(run(code)));
