// pass (sprint) course: CPU car alone from the runway to the finish; time, off-track, recoveries, finish/hidden handling
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { AIDriver } from '../src/sim/ai.js';
import { LAYOUTS } from '../src/sim/track.js';
const CAR = process.env.CAR || 'TOY_86', C = process.env.COURSE || 'haruna';
for (const g of (process.argv[2] || '0.9').split(',').map(Number)) {
  const w = new World(undefined, LAYOUTS[C]);
  w.car.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', 'KAZE_GT'));
  w.place(w.car, w.track.layout.startS + 2000, w.track.hw[0] + 14); w.car.step = () => {};
  const ai = new AIDriver({ grip: g, aggr: 0.5, seed: 1 });
  const o = w.addOpp(buildSpec('F', 'RWD', null, 'I6_NA', CAR), ai);
  w.place(o.car, w.track.layout.spawnS, 0, o.hint); ai.hold = false; ai.graceT = 2;
  let rec = 0; const orig = w.recoverOpp.bind(w); w.recoverOpp = (q) => { rec++; orig(q); };
  const tr = w.track, sp = tr.sprint; let t0 = null, tf = null, off = 0, vmax = 0, prev = o.s, wallT = 0;
  for (let st = 0; st < 900 / DT; st++) {
    w.step();
    if (o.done) break;
    const s = o.s;
    if (t0 == null && prev < tr.layout.startS && s >= tr.layout.startS) t0 = w.t;
    if (t0 != null && tf == null && prev < sp.finishS && s >= sp.finishS) { tf = w.t; }
    prev = s;
    if (Math.abs(o.d) > tr.hw[o.hint.i] + 0.3) off += DT;
    if ((o.car.wallHit || 0) > 0.1) wallT += DT;
    vmax = Math.max(vmax, o.car.speed);
  }
  const f = (t) => t == null ? '-' : (t / 60 | 0) + ':' + (t % 60).toFixed(2).padStart(5, '0');
  console.log(C, CAR, 'grip', g, 'time', f(tf != null ? tf - t0 : null), 'off', off.toFixed(1) + 's', 'wall', wallT.toFixed(1) + 's', 'recover', rec, 'vmax', (vmax * 3.6) | 0, 'done', !!o.done);
}
