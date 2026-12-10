// objective handling metrics (what a sim reviewer would measure): accel, braking, skidpad, understeer gradient,
// step-steer response, lift-off and trail-brake reaction. usage: CAR=TOY_86 node test/review.mjs
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { setOffTrack } from '../src/sim/track.js';
setOffTrack('arcade');
const base = { theme: 'highway', walls: 'tight', wallGap: 60, curbs: false, run: 'paved', version: 1, elevation: [[0, 0], [100, 0]], bank: [[0, 0], [100, 0]], startS: 10, spawnS: 20, quickS: 20, quickV: 30, sectors: [300, 600], gravel: [], paved: [] };
const STR = { ...base, id: 'str', name: 'S', jp: 'S', segments: [['S', 1500], ['A', 60, -180], ['S', 1500], ['A', 60, -180]], halfWidth: [[0, 20], [100, 20]] };
const R0 = 50;
const PAD = { ...base, id: 'pad', name: 'P', jp: 'P', segments: [['A', R0, -180], ['A', R0, -180]], halfWidth: [[0, 25], [100, 25]], startS: 5, spawnS: 10, quickS: 10, sectors: [100, 200] };
const CAR = process.env.CAR || 'TOY_86';
const mk = (lay) => { const w = new World(undefined, lay); const c = w.car; c.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', CAR)); c.auto = true; c.abs = true; c.tc = !process.env.NOTC; c.driftAssist = false; w.place(c, 20, 0); w.step(); return w; };
const out = {};
// 1) 0-100 / 0-200 / 100-0
{ const w = mk(STR), c = w.car; let t = 0, t100 = 0, t200 = 0, x0 = null, d100 = 0;
  for (let st = 0; st < 60 / DT; st++) { c.input.throttle = 1; c.input.brake = 0; c.input.steer = -c.vLocal.x * 0.02 - (w.d || 0) * 0.02; w.step(); t += DT; const v = c.speed * 3.6; if (!t100 && v >= 100) t100 = t; if (!t200 && v >= 200) { t200 = t; break; } if (w.s > 1400) break; }
  out.acc = { '0-100': t100.toFixed(2) + 's', '0-200': t200 ? t200.toFixed(1) + 's' : '-' };
  const w2 = mk(STR), c2 = w2.car; for (let st = 0; st < 40 / DT && c2.speed < 28.5; st++) { c2.input.throttle = 1; c2.input.steer = -c2.vLocal.x * 0.02 - (w2.d || 0) * 0.02; w2.step(); }
  let d = 0, px = c2.pos.x, pz = c2.pos.z, tb = 0, peak = 0;
  for (let st = 0; st < 10 / DT && (st < 10 || c2.speed > 0.3); st++) { c2.input.throttle = 0; c2.input.brake = 1; c2.input.steer = -c2.vLocal.x * 0.02; w2.step(); d += Math.hypot(c2.pos.x - px, c2.pos.z - pz); px = c2.pos.x; pz = c2.pos.z; tb += DT; const a = -(c2.acc.x * c2.fwd.x + c2.acc.z * c2.fwd.z) / 9.81; peak = Math.max(peak, a); }
  out.brake = { '100-0': d.toFixed(1) + 'm', meanG: (27.78 * 27.78 / 2 / d / 9.81).toFixed(2), peakG: peak.toFixed(2) };
}
// 2) skidpad R=50: steady speed steps, road-wheel steer vs lateral g
{ const rows = []; let maxG = 0;
  for (let v = 8; v < 40; v += 0.5) {
    const w = mk(PAD), c = w.car; w.place(c, 10, 0); w.step(); c.vel.set(c.fwd.x * v, 0, c.fwd.z * v); for (const q of c.wheels) q.omega = v / q.Rl;
    let I = 0, Id = 0, ok = true, sd = 0, sa = 0, sb = 0, n = 0;
    for (let st = 0; st < 6 / DT; st++) {
      const tr = w.track, N = tr.N, look = Math.max(6, c.vLocal.z * 0.5), j = Math.floor((w.s + look) / tr.ds) % N;
      const dx = tr.x[j] - c.pos.x, dz = tr.z[j] - c.pos.z, al = Math.atan2(dx * c.left.x + dz * c.left.z, dx * c.fwd.x + dz * c.fwd.z);
      Id += (w.d || 0) * DT; c.input.steer = Math.max(-1, Math.min(1, (Math.atan(2 * c.spec.wheelbase * Math.sin(al) / look) * 1.0 + 0.6 * Math.atan2(c.vLocal.x, Math.max(3, c.vLocal.z)) - 0.02 * Id) / c.spec.maxSteer));
      const e = v - c.vLocal.z; I += e * DT; c.input.throttle = Math.max(0, Math.min(1, 0.25 + e * 0.6 + I * 0.4)); c.input.brake = e < -1.5 ? 0.2 : 0;
      w.step();
      if (st * DT > 3.5) { sd += Math.abs(w.d || 0); sa += c.input.steer * c.spec.maxSteer; sb += Math.atan2(c.vLocal.x, c.vLocal.z); n++; }
      if (Math.abs(w.d || 0) > 4 || Math.abs(Math.atan2(c.vLocal.x, Math.max(3, c.vLocal.z))) > 0.2) { ok = false; break; }
    }
    if (!ok || n === 0) break;
    const ay = c.vLocal.z * c.vLocal.z / R0 / 9.81;
    rows.push([v, ay, Math.abs(sa / n) * 57.3, Math.abs(sb / n) * 57.3]); maxG = ay;
  }
  // understeer gradient: d(steer)/d(ay) between 0.2..0.6 g, minus Ackermann L/R
  const sel = rows.filter((r) => r[1] > 0.15 && r[1] < 0.6);
  let K = 0; if (sel.length > 2) { const n = sel.length, mx = sel.reduce((a, r) => a + r[1], 0) / n, my = sel.reduce((a, r) => a + r[2], 0) / n; K = sel.reduce((a, r) => a + (r[1] - mx) * (r[2] - my), 0) / sel.reduce((a, r) => a + (r[1] - mx) ** 2, 0); }
  const hi = rows.filter((r) => r[1] > 0.6);
  let K2 = 0; if (hi.length > 2) { const n = hi.length, mx = hi.reduce((a, r) => a + r[1], 0) / n, my = hi.reduce((a, r) => a + r[2], 0) / n; K2 = hi.reduce((a, r) => a + (r[1] - mx) * (r[2] - my), 0) / hi.reduce((a, r) => a + (r[1] - mx) ** 2, 0); }
  out.skidpad = { maxG: maxG.toFixed(2), 'US grad 0.2-0.6g': K.toFixed(2) + '°/g', 'US grad >0.6g': K2.toFixed(2) + '°/g', 'β@max': (rows.length ? rows[rows.length - 1][3] : 0).toFixed(1) + '°' };
}
// 3) step steer at 100 km/h: yaw-rate rise time (10-90%), overshoot
{ const w = mk(STR), c = w.car, v = 27.78; c.vel.set(c.fwd.x * v, 0, c.fwd.z * v); for (const q of c.wheels) q.omega = v / q.Rl; for (let st = 0; st < 0.5 / DT; st++) { c.input.steer = 0; c.input.throttle = 0.3; w.step(); }
  const trace = []; for (let st = 0; st < 2 / DT; st++) { c.input.steer = 0.06; c.input.throttle = 0.3; w.step(); trace.push(c._angVelLocalY()); }
  const ss = trace.slice(-200).reduce((a, b) => a + b, 0) / 200, pk = trace.reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a, 0);
  const t10 = trace.findIndex((y) => Math.abs(y) >= 0.1 * Math.abs(ss)) * DT, t90 = trace.findIndex((y) => Math.abs(y) >= 0.9 * Math.abs(ss)) * DT;
  out.step = { 'yaw 10-90%': ((t90 - t10) * 1000).toFixed(0) + 'ms', overshoot: ((pk / ss - 1) * 100).toFixed(0) + '%', 'gain(°/s per °steer)': (ss * 57.3 / (0.06 * c.spec.maxSteer * 57.3)).toFixed(2) };
}
// 4) lift-off & trail brake at 0.75 of max lateral on the pad
for (const mode of ['lift', 'trail']) {
  const w = mk(PAD), c = w.car, v = Math.sqrt(+out.skidpad.maxG * 0.8 * 9.81 * R0); w.place(c, 10, 0); w.step(); c.vel.set(c.fwd.x * v, 0, c.fwd.z * v); for (const q of c.wheels) q.omega = v / q.Rl;
  let I = 0, steer0 = 0, maxB = 0, spin = false, yr0 = 0, yrMax = 0;
  for (let st = 0; st < 6 / DT; st++) {
    const t = st * DT, tr = w.track, N = tr.N, look = Math.max(6, c.vLocal.z * 0.5), j = Math.floor((w.s + look) / tr.ds) % N;
    const dx = tr.x[j] - c.pos.x, dz = tr.z[j] - c.pos.z, al = Math.atan2(dx * c.left.x + dz * c.left.z, dx * c.fwd.x + dz * c.fwd.z);
    if (t < 3.5) { c.input.steer = Math.max(-1, Math.min(1, Math.atan(2 * c.spec.wheelbase * Math.sin(al) / look) / c.spec.maxSteer)); steer0 = c.input.steer; const e = v - c.vLocal.z; I += e * DT; c.input.throttle = Math.max(0, Math.min(1, 0.25 + e * 0.6 + I * 0.4)); c.input.brake = 0; yr0 = c._angVelLocalY() / Math.max(1, c.vLocal.z); }
    else { c.input.steer = steer0; c.input.throttle = 0; c.input.brake = mode === 'trail' ? 0.35 : 0; }
    w.step();
    if (t > 3.5) { const b = Math.abs(Math.atan2(c.vLocal.x, Math.max(3, c.vLocal.z))) * 57.3; maxB = Math.max(maxB, b); if (t < 4.7) yrMax = Math.max(yrMax, Math.abs(c._angVelLocalY() / Math.max(1, c.vLocal.z)) / Math.max(1e-4, Math.abs(yr0))); if (b > 45) { spin = true; break; } }
  }
  out[mode] = { 'maxβ': maxB.toFixed(1) + '°', 'curv x': yrMax.toFixed(2), spin };
}
out.tyre = { 'peak slip α(F)': (c => (c.tireF.aPeak * 57.3).toFixed(1) + '°')(mk(STR).car), 'peak slip κ': (mk(STR).car.tireF.kPeak * 100).toFixed(1) + '%' };
console.log(CAR, JSON.stringify(out, null, 0));
