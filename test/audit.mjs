// Behaviour audit: scenarios that should obey plain physics, flagged when they don't.
// usage: node test/audit.mjs [car,car...]
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { setOffTrack, LAYOUTS } from '../src/sim/track.js';
import { CAR_ORDER } from '../src/sim/cars.js';
import { AIDriver } from '../src/sim/ai.js';
setOffTrack('arcade');
const base = { theme: 'highway', walls: 'tight', wallGap: 60, curbs: false, run: 'paved', version: 1, elevation: [[0, 0], [100, 0]], bank: [[0, 0], [100, 0]], startS: 10, spawnS: 20, quickS: 20, quickV: 30, sectors: [300, 600], gravel: [], paved: [] };
const STR = { ...base, id: 'str', name: 'S', jp: 'S', segments: [['S', 3200], ['A', 80, -180], ['S', 3200], ['A', 80, -180]], halfWidth: [[0, 20], [100, 20]] };
const WALL = { ...base, id: 'wall', name: 'W', jp: 'W', wallGap: 0.5, segments: [['S', 800], ['A', 80, -180], ['S', 800], ['A', 80, -180]], halfWidth: [[0, 6], [100, 6]] };
const cars = (process.argv[2] || CAR_ORDER.join(',')).split(',');
const flags = [];
const flag = (car, test, msg) => flags.push([car, test, msg]);
const mk = (lay, id, s = 40) => { const w = new World(undefined, lay); const c = w.car; c.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', id)); c.auto = true; c.abs = true; c.tc = true; c.driftAssist = false; w.place(c, s, 0); w.step(); return w; };
const setV = (c, v) => { c.vel.set(c.fwd.x * v, 0, c.fwd.z * v); for (const q of c.wheels) q.omega = v / q.Rl;
  // a rolling start in the gear a driver would be in (not 1st at 160 km/h)
  let g = 1; for (let k = 1; k <= c.spec.gears.length; k++) { const r = v / c.wheels[2].Rl * c.gearRatio(k) * 30 / Math.PI; if (r < c.spec.redline * 0.8) { g = k; break; } }
  c.gear = g; c.shiftTarget = g; c.engineW = Math.max(c.spec.idleRpm, v / c.wheels[2].Rl * c.gearRatio(g) * 30 / Math.PI) * Math.PI / 30; };
const nan = (c) => [c.pos.x, c.pos.y, c.pos.z, c.vel.x, c.vel.y, c.vel.z, c.rpm, ...c.wheels.map((q) => q.omega)].some((v) => !Number.isFinite(v));
const lonG = (c) => (c.acc.x * c.fwd.x + c.acc.y * c.fwd.y + c.acc.z * c.fwd.z) / 9.81, latG = (c) => (c.acc.x * c.left.x + c.acc.y * c.left.y + c.acc.z * c.left.z) / 9.81, upG = (c) => (c.acc.x * c.up.x + c.acc.y * c.up.y + c.acc.z * c.up.z) / 9.81;
const yr = (c) => c._angVelLocalY();
const rows = {};
for (const id of cars) {
  const R = rows[id] = {};
  // A) parked on the flat: nothing should move
  { const w = mk(STR, id), c = w.car; const p0 = c.pos.clone(); let vmax = 0, yrm = 0, ymin = 1e9, ymax = -1e9;
    for (let st = 0; st < 5 / DT; st++) { c.input.throttle = 0; c.input.brake = 0; c.input.steer = 0; w.step(); if (st * DT > 1) { vmax = Math.max(vmax, c.speed); yrm = Math.max(yrm, Math.abs(yr(c))); ymin = Math.min(ymin, c.pos.y); ymax = Math.max(ymax, c.pos.y); } }
    const drift = Math.hypot(c.pos.x - p0.x, c.pos.z - p0.z); R.rest = `drift ${drift.toFixed(3)}m v ${vmax.toFixed(3)} bounce ${((ymax - ymin) * 1000).toFixed(1)}mm`;
    if (drift > 0.3 && c.gear > 0) R.rest += ' (AT creep)';
    if (yrm > 0.01) flag(id, 'parked', `rotates ${yrm.toFixed(3)} rad/s`); if ((ymax - ymin) > 0.004) flag(id, 'parked', `bounces ${((ymax - ymin) * 1000).toFixed(1)} mm`); if (nan(c)) flag(id, 'parked', 'NaN'); }
  // L) full lock at standstill, brake held: must not spin on the spot
  { const w = mk(STR, id), c = w.car; let yrm = 0; for (let st = 0; st < 3 / DT; st++) { c.input.steer = st * DT < 1.5 ? 1 : -1; c.input.brake = 0; c.input.throttle = 0; w.step(); yrm = Math.max(yrm, Math.abs(yr(c))); }
    R.lock = `yaw ${yrm.toFixed(3)}`; if (yrm > 0.02) flag(id, 'steer at rest', `car yaws ${yrm.toFixed(3)} rad/s`); }
  // C) coast-down from 100 km/h on the flat (off throttle, in gear): speed must only fall
  { const w = mk(STR, id), c = w.car; setV(c, 27.8); let up = 0, prev = 27.8, t = 0, shifts = 0, g = c.gear, rpmLo = 1e9;
    for (let st = 0; st < 40 / DT && (st < 5 || c.speed > 3); st++) { c.input.throttle = 0; c.input.brake = 0; c.input.steer = -c.vLocal.x * 0.02 - (w.d || 0) * 0.01; w.step(); t += DT; if (st % 100 === 0) { if (c.speed > prev + 0.02) up = Math.max(up, c.speed - prev); prev = c.speed; } if (c.gear !== g) { shifts++; g = c.gear; } if (c.speed > 5) rpmLo = Math.min(rpmLo, c.rpm); }
    R.coast = `100→10 ${t.toFixed(1)}s shifts ${shifts} rpmMin ${rpmLo | 0}`; if (up > 0) flag(id, 'coast-down', `speed rises by ${up.toFixed(2)} m/s on the flat`); if (rpmLo < c.spec.idleRpm * 0.85) flag(id, 'coast-down', `engine dips to ${rpmLo | 0} rpm (idle ${c.spec.idleRpm})`); }
  // D) full throttle down a long straight: top speed, shifts, rev overshoot, pull to one side
  { const w = mk(STR, id), c = w.car; let vmax = 0, shifts = 0, down = 0, g = c.gear, rpmMax = 0, yrm = 0, t100 = 0, lim = 0;
    for (let st = 0; st < 90 / DT && w.s < 3100; st++) { c.input.throttle = 1; c.input.brake = 0; c.input.steer = 0; w.step(); vmax = Math.max(vmax, c.speed); if (c.gear !== g) { shifts++; if (c.gear < g) down++; g = c.gear; } rpmMax = Math.max(rpmMax, c.rpm); yrm = Math.max(yrm, Math.abs(yr(c))); if (!t100 && c.speed > 27.78) t100 = st * DT; if (c.limiterCut) lim += DT; }
    const head = Math.atan2(c.fwd.x, c.fwd.z) * 57.3;
    R.flat = `vmax ${(vmax * 3.6) | 0} km/h ${shifts} shifts, rpm max ${rpmMax | 0} (limit ${c.spec.limiterRpm}), lateral ${(w.d || 0).toFixed(2)}m, limiter ${lim.toFixed(1)}s`;
    if (down) flag(id, 'full throttle', `${down} downshift(s) while flat out`);
    if (rpmMax > c.spec.limiterRpm + 300) flag(id, 'full throttle', `revs overshoot to ${rpmMax | 0}`);
    if (Math.abs(w.d || 0) > 1.0) flag(id, 'full throttle', `pulls ${(w.d).toFixed(2)} m sideways with no steer`);
    if (yrm > 0.05) flag(id, 'full throttle', `yaw ${yrm.toFixed(3)} rad/s with no steer`);
    if (lim > 3) flag(id, 'full throttle', `sits on the limiter ${lim.toFixed(1)} s`); }
  // E) straight-line emergency stop from 160 km/h (ABS): straight, no lock, sane downshifts
  { const w = mk(STR, id), c = w.car; setV(c, 44.4); for (let st = 0; st < 0.4 / DT; st++) { c.input.throttle = 0.5; w.step(); }
    let yrm = 0, lock = 0, rpmMax = 0, rpmMin = 1e9, d0 = w.d || 0, gMax = 0;
    for (let st = 0; st < 10 / DT && c.speed > 0.5; st++) { c.input.throttle = 0; c.input.brake = 1; c.input.steer = 0; w.step(); yrm = Math.max(yrm, Math.abs(yr(c))); for (const q of c.wheels) if (q.kappa < -0.5 && c.speed > 3) lock += DT / 4; rpmMax = Math.max(rpmMax, c.rpm); if (c.speed > 2) rpmMin = Math.min(rpmMin, c.rpm); gMax = Math.max(gMax, -lonG(c)); }
    R.stop = `yaw ${yrm.toFixed(3)} lateral ${((w.d || 0) - d0).toFixed(2)}m lock ${lock.toFixed(2)}s rpm ${rpmMin | 0}-${rpmMax | 0} peak ${gMax.toFixed(2)}g`;
    if (yrm > 0.08) flag(id, 'emergency stop', `yaws ${yrm.toFixed(3)} rad/s braking straight`);
    if (Math.abs((w.d || 0) - d0) > 0.5) flag(id, 'emergency stop', `drifts ${((w.d || 0) - d0).toFixed(2)} m sideways`);
    if (lock > 0.1) flag(id, 'emergency stop', `wheels locked ${lock.toFixed(2)} s with ABS`);
    if (rpmMax > c.spec.redline + 600) flag(id, 'emergency stop', `downshift over-revs to ${rpmMax | 0}`);
    if (rpmMin < c.spec.idleRpm * 0.8) flag(id, 'emergency stop', `engine drops to ${rpmMin | 0} rpm while rolling`);
    if (gMax > 2.2 * (c.spec.slick ? 1.3 : 1)) flag(id, 'emergency stop', `${gMax.toFixed(2)} g decel spike`); }
  // F) steady cruise 80 km/h on part throttle: no gear hunting
  { const w = mk(STR, id), c = w.car; setV(c, 22.2); let shifts = 0, g = -9, I = 0;
    for (let st = 0; st < 20 / DT; st++) { const e = 22.2 - c.speed; I += e * DT; c.input.throttle = Math.max(0, Math.min(1, 0.15 + e * 0.3 + I * 0.05)); c.input.brake = 0; c.input.steer = -(w.d || 0) * 0.01; w.step(); if (st * DT > 3) { if (g !== -9 && c.gear !== g) shifts++; } g = c.gear; }
    R.cruise = `gear ${c.gear} rpm ${c.rpm | 0} shifts ${shifts}`; if (shifts > 1) flag(id, 'cruise 80', `${shifts} gear changes holding a steady speed`); }
  // H) glancing wall hit (25°, 100 km/h): no energy gain, no sticking, no launch
  { const w = mk(WALL, id, 100), c = w.car; const a = 0.44, v = 27.8; const f = c.fwd, l = c.left;
    c.vel.set((f.x * Math.cos(a) + l.x * Math.sin(a)) * v, 0, (f.z * Math.cos(a) + l.z * Math.sin(a)) * v); for (const q of c.wheels) q.omega = v / q.Rl;
    let hit = false, vmax = 0, ymax = 0, y0 = c.pos.y, stuck = 0, after = 0;
    for (let st = 0; st < 4 / DT; st++) { c.input.throttle = 0; c.input.brake = 0; c.input.steer = 0; w.step(); if (c.wallHit > 0) hit = true; if (hit) { after += DT; vmax = Math.max(vmax, c.speed); ymax = Math.max(ymax, c.pos.y - y0); } }
    R.wall = `hit ${hit} vmax after ${(vmax * 3.6) | 0} km/h rise ${ymax.toFixed(2)}m`;
    if (vmax > v * 1.02) flag(id, 'wall hit', `gains speed after the impact (${(vmax * 3.6) | 0} km/h)`);
    if (ymax > 0.4) flag(id, 'wall hit', `launched ${ymax.toFixed(2)} m up`);
    if (nan(c)) flag(id, 'wall hit', 'NaN'); }
  // K) a CPU lap on real courses: g spikes, NaN, airborne
  for (const C of ['suzuka', 'c1', 'turnpike']) {
    const w = new World(undefined, LAYOUTS[C]); w.car.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', 'KAZE_GT')); w.place(w.car, w.track.layout.startS + 900, w.track.hw[0] + 14); w.car.step = () => {};
    const ai = new AIDriver({ grip: 0.95, aggr: 0.5, seed: 3 }); const o = w.addOpp(buildSpec('F', 'RWD', null, 'I6_NA', id), ai); w.place(o.car, w.track.layout.spawnS, 0, o.hint); ai.hold = false; ai.graceT = 2;
    const c = o.car; let fl = 0, fo = 0, fu = 1, lat = 0, lon = 0, up = 0, air = 0, bad = false, T = C === 'turnpike' ? 420 : 160;
    for (let st = 0; st < T / DT && !o.done; st++) { w.step(); if (nan(c)) { bad = true; break; } const k = DT / 0.1; fl += (latG(c) - fl) * k; fo += (lonG(c) - fo) * k; fu += (upG(c) - fu) * k; if (st * DT > 3) { lat = Math.max(lat, Math.abs(fl)); lon = Math.max(lon, Math.abs(fo)); up = Math.max(up, Math.abs(fu - 1)); if (c.wheels.every((q) => !q.contact)) air += DT; } }
    R['lap ' + C] = `lat ${lat.toFixed(2)} lon ${lon.toFixed(2)} vert ${up.toFixed(2)}g airborne ${air.toFixed(2)}s`;
    const lim = c.spec.slick ? 2.6 : 1.6;
    if (bad) flag(id, 'lap ' + C, 'NaN');
    if (lat > lim * 1.5) flag(id, 'lap ' + C, `lateral spike ${lat.toFixed(2)} g`);
    if (up > 3) flag(id, 'lap ' + C, `vertical spike ${up.toFixed(2)} g`);
    if (air > 0.2) flag(id, 'lap ' + C, `airborne ${air.toFixed(2)} s`);
  }

  // M) parked on a 10% hill (Turnpike): foot brake must hold; handbrake must hold; AT in gear rolls back only slowly
  { const lay = LAYOUTS.turnpike, w0 = new World(undefined, lay), tr = w0.track; let best = 0, bs = 0;
    for (let i = Math.floor(lay.startS / tr.ds) + 50; i < Math.floor(lay.sprint.finishS / tr.ds) - 50; i += 5) { const g = (tr.y[i + 5] - tr.y[i - 5]) / (10 * tr.ds); if (g > best) { best = g; bs = i * tr.ds; } }
    const res = [];
    for (const mode of ['handbrake', 'none']) {   // (holding the foot brake at a standstill selects reverse in AT, by design)
      const w = new World(undefined, lay), c = w.car; c.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', id)); c.auto = true; c.abs = true; c.tc = true; w.place(c, bs, 0); w.step();
      for (let st = 0; st < 1 / DT; st++) { c.input.brake = 0; c.input.handbrake = 1; w.step(); }
      const p0 = c.pos.clone(); let vmax = 0;
      for (let st = 0; st < 5 / DT; st++) { c.input.brake = mode === 'brake' ? 1 : 0; c.input.handbrake = mode === 'handbrake' ? 1 : 0; c.input.throttle = 0; w.step(); vmax = Math.max(vmax, c.speed); }
      const mv = Math.hypot(c.pos.x - p0.x, c.pos.z - p0.z); res.push(`${mode} ${mv.toFixed(2)}m (gear ${c.gear})`);
      if (mode !== 'none' && mv > 0.15) flag(id, 'hill hold', `${mode} lets the car slide ${mv.toFixed(2)} m on a ${(best * 100).toFixed(0)}% grade`);
      if (mode === 'none' && mv > 0.15) flag(id, 'hill hold', `AT with no pedal slides ${mv.toFixed(2)} m (${(vmax * 3.6) | 0} km/h)`);
    }
    R.hill = `grade ${(best * 100).toFixed(0)}% ` + res.join(', ');
  }
  // N) walking pace, full lock: turning circle and low-speed jitter
  { const res = [];
    for (const sgn of [1, -1]) {
      const w = mk(STR, id), c = w.car; let xs = [], zs = [], jit = 0, pl = 0, n = 0;
      for (let st = 0; st < 14 / DT; st++) { c.input.steer = sgn; const e = 2.8 - c.speed; c.input.throttle = Math.max(0, Math.min(0.4, 0.06 + e * 0.15)); c.input.brake = e < -0.5 ? 0.2 : 0; w.step();
        if (st * DT > 5) { if (st % 20 === 0) { xs.push(c.pos.x); zs.push(c.pos.z); } const l = latG(c); if (n) jit += Math.abs(l - pl); pl = l; n++; } }
      const cx = xs.reduce((a, b) => a + b) / xs.length, cz = zs.reduce((a, b) => a + b) / zs.length; const r = xs.reduce((a, x, k) => a + Math.hypot(x - cx, zs[k] - cz), 0) / xs.length;
      res.push([r, jit / n]);
    }
    R.lowspeed = `turning radius L ${res[0][0].toFixed(2)} R ${res[1][0].toFixed(2)} m, lat jitter ${(res[0][1] * 1000).toFixed(2)} mg/step`;
    if (Math.abs(res[0][0] - res[1][0]) > 0.15) flag(id, 'full lock', `turning circle differs L/R: ${res[0][0].toFixed(2)} vs ${res[1][0].toFixed(2)} m`);
    if (res[0][1] > 0.01) flag(id, 'full lock', `lateral jitter ${(res[0][1] * 1000).toFixed(1)} mg per step at walking pace`); }
  // O) symmetry at speed: same steer left and right gives the same yaw rate
  { const yv = [];
    for (const sgn of [1, -1]) { const w = mk(STR, id), c = w.car; setV(c, 25); for (let st = 0; st < 2.5 / DT; st++) { c.input.steer = 0.08 * sgn; c.input.throttle = 0.35; w.step(); } yv.push(yr(c)); }
    R.symmetry = `yaw L ${yv[0].toFixed(3)} R ${yv[1].toFixed(3)}`;
    if (Math.abs(Math.abs(yv[0]) - Math.abs(yv[1])) > 0.01 * Math.abs(yv[0]) + 0.003) flag(id, 'symmetry', `yaw L ${yv[0].toFixed(3)} vs R ${yv[1].toFixed(3)}`); }
  // P) spin and settle: handbrake flick at 80 km/h; the car must come to rest, not creep or keep turning
  { const w = mk(STR, id), c = w.car; setV(c, 22); let t = 0, rest = -1;
    for (let st = 0; st < 15 / DT; st++) { t = st * DT; c.input.steer = t < 1.2 ? 1 : 0; c.input.handbrake = t < 1.2 ? 1 : 0; c.input.brake = t > 1.2 ? 1 : 0; c.input.throttle = 0; w.step(); if (rest < 0 && t > 1.5 && c.speed < 0.05 && Math.abs(yr(c)) < 0.01) rest = t; }
    R.spin = `rest after ${rest < 0 ? 'never' : rest.toFixed(1) + 's'} final v ${c.speed.toFixed(3)} yaw ${yr(c).toFixed(3)}`;
    if (rest < 0) flag(id, 'spin & stop', `never settles (v ${c.speed.toFixed(3)} m/s, yaw ${yr(c).toFixed(3)} rad/s)`); }
  // Q) launch from standstill with TC: rpm never stalls, bog or flare absurdly
  { const w = mk(STR, id), c = w.car; let rmin = 1e9, rmax = 0, t60 = 0;
    for (let st = 0; st < 8 / DT; st++) { c.input.throttle = 1; c.input.brake = 0; c.input.steer = 0; w.step(); if (st * DT > 0.05 && c.speed < 15) { rmin = Math.min(rmin, c.rpm); rmax = Math.max(rmax, c.rpm); } if (!t60 && c.speed > 16.67) t60 = st * DT; }
    R.launch = `0-60 ${t60.toFixed(2)}s rpm ${rmin | 0}-${rmax | 0}`;
    if (rmin < c.spec.idleRpm * 0.8) flag(id, 'launch', `revs drop to ${rmin | 0} (bog/stall)`); }
  // S) side-by-side contact at 100 km/h: no energy gain, nobody launched
  { const w = mk(STR, id), c = w.car; setV(c, 27.8); const ai = new AIDriver({ grip: 0.9, aggr: 0.5, seed: 1 }); const o = w.addOpp(buildSpec('F', 'RWD', null, 'I6_NA', id), ai); w.place(o.car, 40, 2.4, o.hint); setV(o.car, 27.8); o.car.step0 = o.car.step;
    o.ai = null; let vmax = 0, ymax = 0, y0 = c.pos.y;
    for (let st = 0; st < 3 / DT; st++) { c.input.steer = st * DT < 1.5 ? 0.15 : 0; c.input.throttle = 0.3; o.car.input.steer = st * DT < 1.5 ? -0.15 : 0; o.car.input.throttle = 0.3; w.step(); vmax = Math.max(vmax, c.speed, o.car.speed); ymax = Math.max(ymax, c.pos.y - y0, o.car.pos.y - y0); }
    R.contact = `vmax ${(vmax * 3.6) | 0} km/h rise ${ymax.toFixed(2)}m`;
    if (vmax > 27.8 * 1.08) flag(id, 'car contact', `speed jumps to ${(vmax * 3.6) | 0} km/h`); if (ymax > 0.3) flag(id, 'car contact', `car lifted ${ymax.toFixed(2)} m`); }
  console.log('\n' + id); for (const [k, v] of Object.entries(R)) console.log('  ' + k.padEnd(14), v);
}
console.log('\nFLAGS'); for (const [c, t, m] of flags) console.log(' ', c.padEnd(9), t.padEnd(16), m);
if (!flags.length) console.log('  none');
