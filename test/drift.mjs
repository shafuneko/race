// inertia drift through the real player input path (Controls + steering assist), on a wide skid oval.
// approach -> lift + full lock (+ brake tap) -> throttle, then a simple human: steer into the corner while the angle
// is small, counter-steer as it grows. usage: node test/drift.mjs ; env CAR, DEV=gamepad|keyboard, SA=std|off
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { setOffTrack } from '../src/sim/track.js';
import { Controls } from '../src/game/input.js';
const PAD = { id: 'pad', name: 'PAD', jp: 'PAD', theme: 'highway', walls: 'tight', wallGap: 30, curbs: false, run: 'paved', version: 1,
  segments: [["S", 300], ["A", 45, -180], ["S", 300], ["A", 45, -180]], elevation: [[0, 0], [100, 0]], bank: [[0, 0], [100, 0]],
  halfWidth: [[0, 22], [100, 22]], startS: 10, spawnS: 20, quickS: 20, quickV: 30, sectors: [300, 600], gravel: [], paved: [] };
setOffTrack('arcade');
const CARS = (process.env.CAR || 'KAZE_GT,NIS_S15,MCL_720S').split(','), DEV = process.env.DEV || 'gamepad', SA = process.env.SA || 'std';
const FULL = process.env.FULL; const TRACE = !!process.env.TRACE, INERT = process.env.INERT;  // INERT=0.25: trail-brake entry, then only that much throttle
for (const CAR of CARS) for (const tc of [true, false]) for (const assist of [false, true]) {
  const w = new World(undefined, PAD); const car = w.car; car.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', CAR)); car.auto = true; car.tc = tc; car.tcSport = tc && !!process.env.SPORT; car.abs = true; car.driftAssist = assist;
  const ctl = new Controls(); ctl.device = DEV; ctl.settings = { steerAssist: SA !== 'off', assistLevel: SA, driftAssist: assist };
  const tr = w.track, N = tr.N; w.place(car, 30, 0); w.step();
  let shifts = 0, gPrev = -9, rpmMin = 1e9, rpmSum = 0, rpmN = 0, tcT = 0, phase = 0, tph = 0, maxB = 0, spin = 0, held = 0, best = 0, inSlide = 0, vEnd = 0, nx = 0;
  const R = ctl.raw;
  for (let st = 0; st < 30 / DT; st++) {
    const s = w.s, v = car.vLocal.z, beta = v > 3 ? Math.atan2(car.vLocal.x, v) : 0;
    // corner turns right (steer -). beta > 0 in a right-hand drift
    if (phase === 0) { const look = Math.max(6, v * 0.5), j = Math.floor((s + look) / tr.ds) % N; const dx = tr.x[j] - car.pos.x, dz = tr.z[j] - car.pos.z;
      R.steer = Math.max(-1, Math.min(1, 3 * Math.atan2(dx * car.left.x + dz * car.left.z, dx * car.fwd.x + dz * car.fwd.z)));
      R.throttle = v < 28 ? 1 : 0.4; R.brake = 0; if (s % 690 > 282 && s % 690 < 300) { phase = 1; tph = 0; } }
    else if (phase === 1) { R.steer = INERT ? -0.7 : -1; R.throttle = 0; R.brake = INERT ? 0.45 : 0.3; if (tph > (INERT ? 0.7 : 0.5)) { phase = 2; tph = 0; } }   // lift + turn in hard
    else if (phase === 2) {
      const b = beta * 57.3;                                                  // human: aim ~25°
      R.steer = Math.max(-1, Math.min(1, -(25 - b) / 15)); R.throttle = INERT ? +INERT : 1; R.brake = 0; if (FULL) R.throttle = tph < 2.2 ? 0.45 : 1;
      if (process.env.EXIT && tph > 3) { R.steer = 0; R.throttle = 0.35; } if (tph > 5) break; }
    ctl.apply(car, DT);
    w.step(); tph += DT;
    const b = Math.abs(beta) * 57.3;
    if (phase === 2 && tph > 0.3) { if (gPrev !== -9 && car.gear !== gPrev) { shifts++; if (process.env.SH) console.log('   shift', gPrev, '->', car.gear, 'tph', tph.toFixed(2), 'rpm', car.rpm | 0, 'v', (car.speed * 3.6) | 0, 'β', (beta * 57.3).toFixed(0)); } gPrev = car.gear; rpmMin = Math.min(rpmMin, car.rpm); rpmSum += car.rpm; rpmN++; }
    if (phase >= 1 && ((car._tcCut || 0) > 0.1 || (car._overB || 0) > 0.1 || (car._eb || 0) > 0.3)) tcT += DT;
    if (TRACE && tph >= nx) { nx = tph + 0.5; console.log('T', car.wheels.map((q) => q.therm.zone[1].toFixed(0)).join('/'), phase, tph.toFixed(1), 'v', (v * 3.6).toFixed(0), 'β', (beta * 57.3).toFixed(1), 'raw', R.steer.toFixed(2), 'st', car.input.steer.toFixed(2), 'dr', ctl.driftActive ? 1 : 0, 'tc', (car._tcCut || 0).toFixed(2)); }
    if (phase === 2 && FULL) { const cr = Math.atan2(car.vel.x, car.vel.z); if (car._pc != null) { let d = cr - car._pc; d -= Math.round(d / 6.283) * 6.283; const wdw = tph > 0.6 && tph < 2.1 ? 0 : tph > 2.6 && tph < 4.6 ? 1 : -1; if (wdw >= 0) { (car._K = car._K || [[0, 0, 0, 0], [0, 0, 0, 0]])[wdw][0] += Math.abs(d); car._K[wdw][1] += car.speed * DT; car._K[wdw][2] += Math.abs(beta) * 57.3 * DT; car._K[wdw][3] += DT; } } car._pc = cr; }
    if (phase === 2) { if (tph < 0.002) nx = 0; maxB = Math.max(maxB, b); vEnd = v; if (b > 10 && b < 45) { held += DT; inSlide += DT; best = Math.max(best, held); } else held = 0; if (b > 80) { spin = 1; break; } }
  }
  if (FULL && car._K) console.log('  R(半開)', (car._K[0][1] / car._K[0][0]).toFixed(1) + 'm β', (car._K[0][2] / car._K[0][3]).toFixed(0), '→ R(全開)', (car._K[1][1] / car._K[1][0]).toFixed(1) + 'm β', (car._K[1][2] / car._K[1][3]).toFixed(0));
  console.log(CAR.padEnd(9), 'TC', tc ? 'ON ' : 'OFF', 'assist', assist ? 'ON ' : 'OFF', '| 10-45°連続', best.toFixed(1) + 's', '合計', inSlide.toFixed(1) + 's', 'maxβ', maxB.toFixed(0) + '°', spin ? 'SPIN' : '    ', 'v', (vEnd * 3.6).toFixed(0), 'TC介入', tcT.toFixed(1) + 's', '変速', shifts, 'rpm平均/最低', (rpmSum / Math.max(1, rpmN)) | 0, rpmMin | 0);
}
