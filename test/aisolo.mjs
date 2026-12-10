// one CPU car alone: lap time and excursions vs the grip fraction it uses (calibrates the difficulty levels)
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { AIDriver } from '../src/sim/ai.js';
import { LAYOUTS } from '../src/sim/track.js';
const CAR = process.env.CAR || 'KAZE_GT';
for (const g of (process.argv[2] || '0.85,0.9,0.94,0.98').split(',').map(Number)) {
  const w = new World(undefined, process.env.COURSE ? LAYOUTS[process.env.COURSE] : undefined);
  w.car.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', 'KAZE_GT'));
  w.place(w.car, w.track.layout.startS + w.track.length / 2, w.track.hw[0] + 14); w.car.step = () => {}; // player parked off track, out of the way
  const ai = new AIDriver({ grip: g, aggr: 0.5, seed: 1 });
  const spx = buildSpec('F', 'RWD', null, 'I6_NA', CAR); if (process.env.CAP) spx.aiCap = +process.env.CAP;
  const o = w.addOpp(spx, ai);
  w.place(o.car, w.track.layout.quickS, 0, o.hint); ai.hold = false; ai.graceT = 2;
  let rec = 0; const orig = w.recoverOpp.bind(w); w.recoverOpp = (q) => { rec++; orig(q); };
  let off = 0, last = 0, cross = 0; const laps = []; let prev = null, slide = 0;
  for (let st = 0; st < 320 / DT && laps.length < 3; st++) {
    w.step();
    const s = o.s, r = ((s - w.track.layout.startS) % w.track.length + w.track.length) % w.track.length;
    if (prev != null && prev > w.track.length - 50 && r < 50) { cross++; if (cross > 1) laps.push(w.t - last); last = w.t; }
    prev = r;
    if (Math.abs(o.d) > w.track.hw[o.hint.i] + 1.2) off += DT;
    if (Math.abs(Math.atan2(o.car.vLocal.x, Math.max(3, o.car.vLocal.z))) > 0.12) slide += DT;
  }
  console.log(CAR, 'grip', g, 'eff', ai.gripEff.toFixed(3), 'laps', laps.map((x) => x.toFixed(2)).join(' '), 'offtrack', off.toFixed(1) + 's', 'slide>7°', slide.toFixed(1) + 's', 'recover', rec);
}
