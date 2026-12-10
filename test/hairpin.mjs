// hairpin (R 15 m, 180°) after a 300 m straight: brake hard, trail-brake into the turn, then power out.
// Reports how much the car rotates (max β), how wide it runs (max |d| outward) and the time through the hairpin.
// env: CAR, SA (std|light|off), TC (on|sport|off), DA (1 = drift assist), V (entry km/h), B (trail brake level)
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { setOffTrack } from '../src/sim/track.js';
import { Controls } from '../src/game/input.js';
setOffTrack('arcade');
const R = +(process.env.R || 15);
const PAD = { id: 'hp', name: 'HP', jp: 'HP', theme: 'highway', walls: 'tight', wallGap: 8, curbs: false, run: 'paved', version: 1,
  segments: [['S', 300], ['A', R, -180], ['S', 300], ['A', R, -180]], elevation: [[0, 0], [100, 0]], bank: [[0, 0], [100, 0]],
  halfWidth: [[0, 3.4], [100, 3.4]], startS: 10, spawnS: 20, quickS: 20, quickV: 20, sectors: [300, 600], gravel: [], paved: [] };
const CAR = process.env.CAR || 'TOY_86', SA = process.env.SA || 'std', TC = process.env.TC || 'on';
const w = new World(undefined, PAD), car = w.car; car.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', CAR));
car.auto = true; car.abs = process.env.ABS !== 'off'; car.tc = TC !== 'off'; car.tcSport = TC === 'sport'; car.driftAssist = !!process.env.DA;
const ctl = new Controls(); ctl.device = 'gamepad'; ctl.settings = { steerAssist: SA !== 'off', assistLevel: SA };
const tr = w.track, N = tr.N, arc0 = 300, arc1 = 300 + Math.PI * R;
w.place(car, 215, 0); w.step();
const v0 = (+(process.env.V || 80)) / 3.6; car.vel.set(car.fwd.x * v0, 0, car.fwd.z * v0); for (const q of car.wheels) q.omega = v0 / q.Rl;
const vT = (+(process.env.VT || 42)) / 3.6, BTRAIL = +(process.env.B ?? 0.35);
let maxB = 0, maxD = 0, tIn = null, tOut = null, phase = 0, minV = 99;
const Rw = ctl.raw;
for (let st = 0; st < 12 / DT; st++) {
  const s = w.s, v = car.vLocal.z, beta = v > 2 ? Math.atan2(car.vLocal.x, v) : 0;
  // driver: aim at a point ahead on the centreline (hairpin turns left = +steer)
  const look = Math.max(5, v * 0.45), j = Math.floor((s + look) / tr.ds) % N, dx = tr.x[j] - car.pos.x, dz = tr.z[j] - car.pos.z;
  const al = Math.atan2(dx * car.left.x + dz * car.left.z, dx * car.fwd.x + dz * car.fwd.z);
  let steer = Math.max(-1, Math.min(1, 2.2 * al));
  if (phase === 0) { Rw.throttle = 0.3; Rw.brake = 0; if (s > arc0 - 40) phase = 1; }
  if (phase === 1) { Rw.throttle = 0; Rw.brake = v > vT ? 1 : 0; if (v <= vT) Rw.throttle = 0.15; if (s > arc0 - 4) { phase = 2; tIn = w.t; } }
  if (phase === 2) { const tt = w.t - tIn; const HO = +(process.env.HOLD || 0); Rw.throttle = tt < 0.6 + HO ? 0 : 0.12; Rw.brake = tt < HO ? BTRAIL : tt < 0.6 + HO ? BTRAIL * (1 - (tt - HO) / 0.6) : 0; if (process.env.FLICK && tt < +process.env.FLICK) steer = -1; if (s > arc0 + R * 0.9) phase = 3; }   // turn-in: full lock, trailing the brake
  if (phase === 3) { Rw.brake = 0; Rw.throttle = Math.min(1, 0.25 + (s - arc0 - R * 0.9) / 40); if (s > arc1 && tOut == null) tOut = w.t; if (s > arc1 + 40) break; }
  Rw.steer = steer; if (process.env.DBG && st % 100 === 0) console.log(st, s.toFixed(1), (v * 3.6).toFixed(0), phase, w.d && w.d.toFixed(2), 'β', (beta*57.3).toFixed(1), 'in', car.input.steer.toFixed(2), Rw.brake.toFixed(2), car.input.throttle.toFixed(2), 'g', car.gear, car.rpm|0);
  ctl.apply(car, DT); w.step();
  if (phase >= 2) { maxB = Math.max(maxB, Math.abs(beta) * 57.3); maxD = Math.max(maxD, Math.abs(w.d || 0)); minV = Math.min(minV, v * 3.6); }
}
console.log(CAR, 'SA', SA, 'TC', TC, car.driftAssist ? 'DA' : '  ', 'ABS', car.abs ? 'on ' : 'off', 'V', process.env.V || 80, '| maxβ', maxB.toFixed(1) + '°', 'wide', maxD.toFixed(1) + 'm', 'minV', minV.toFixed(0), 'time', tOut && tIn ? (tOut - tIn).toFixed(2) + 's' : 'DNF');
