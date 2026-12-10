// where does a car lose the rear? CPU driver at a given grip share, slide time split by what the driver was doing
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { AIDriver } from '../src/sim/ai.js';
const G = +(process.argv[2] || 1.0);
for (const CAR of ['KAZE_GT', 'MCL_720S', 'NIS_S15']) {
  const w = new World(); w.car.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', 'KAZE_GT')); w.place(w.car, w.track.layout.spawnS - 400, 6);
  const sp = buildSpec('F', 'RWD', null, 'I6_NA', CAR); sp.aiCap = 1;
  const ai = new AIDriver({ grip: G, seed: 1 }); const o = w.addOpp(sp, ai);
  w.place(o.car, w.track.layout.quickS, 0, o.hint); ai.hold = false; ai.graceT = 2;
  const ph = { power: 0, lift: 0, brake: 0, steady: 0 }; let prevThr = 0, liftT = 9, maxB = 0, rec = 0, t = 0;
  const orig = w.recoverOpp.bind(w); w.recoverOpp = (q) => { rec++; orig(q); };
  for (let st = 0; st < 150 / DT; st++) {
    w.step(); t += DT;
    const c = o.car, thr = c.input.throttle, brk = c.input.brake;
    if (prevThr > 0.5 && thr < 0.2) liftT = 0; liftT += DT; prevThr = thr;
    const b = Math.abs(Math.atan2(c.vLocal.x, Math.max(3, c.vLocal.z)));
    if (t > 3) maxB = Math.max(maxB, b);
    // oversteer slide: body slip > 6° with the rear running a bigger slip angle than the front
    const fa = c.wheels.filter((q) => q.front).reduce((a, q) => a + Math.abs(q.v), 0), ra = c.wheels.filter((q) => !q.front).reduce((a, q) => a + Math.abs(q.v), 0);
    if (t > 3 && b > 0.105 && ra > fa) { if (brk > 0.1) ph.brake += DT; else if (liftT < 0.8) ph.lift += DT; else if (thr > 0.6) ph.power += DT; else ph.steady += DT; }
  }
  console.log(CAR.padEnd(9), 'grip', G, 'oversteer>6° [s]', JSON.stringify(Object.fromEntries(Object.entries(ph).map(([k, v]) => [k, +v.toFixed(1)]))), 'maxβ', (maxB * 57.3).toFixed(1) + '°', 'recover', rec);
}
