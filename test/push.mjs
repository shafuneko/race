// how hard do CPU cars lean on the player? player = a bot that ignores traffic (drives its line like a stubborn human)
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { AIDriver, AI_LEVELS } from '../src/sim/ai.js';
import { Race, NAMES } from '../src/sim/race.js';
const LVL = process.argv[2] || 'hard', NOPP = +(process.argv[3] || 7), LAPS = +(process.argv[4] || 2);
let tot = { hitsP: 0, hardP: 0, pushP: 0, hitsAI: 0, offP: 0, pBehind: 0, aiBehind: 0, side: 0 };
for (const seed of [1, 2, 3]) {
  const w = new World();
  w.car.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', 'KAZE_GT')); w.car.auto = true; w.car.tc = true; w.car.abs = true;
  const L = AI_LEVELS[LVL], cars = ['KAZE_GT', 'MCL_720S', 'NIS_S15'], ents = [];
  for (let k = 0; k < NOPP; k++) { const ai = new AIDriver({ grip: L.grip, aggr: L.aggr, seed: k + seed * 10, name: NAMES[k] }); const o = w.addOpp(buildSpec('F', 'RWD', null, 'I6_NA', cars[(k + seed) % 3]), ai); ents.push({ car: o.car, name: NAMES[k], o }); }
  const pai = new AIDriver({ grip: L.grip, aggr: 0, seed: 99, noTraffic: true });
  const po = { car: w.car, hint: w.carHint, proj: {}, s: 0, d: 0, ai: pai }; pai.attach(po, w);
  ents.push({ car: w.car, name: 'P', player: true });
  const race = new Race(w, { laps: LAPS, entrants: ents, gridSlot: 'mid', seed }); w.race = race;
  w.recoverOpp = ((orig) => (o) => { if (o === po) tot.offP++; orig(o); })(w.recoverOpp.bind(w));
  for (let st = 0; st < 260 / DT; st++) {
    if (race.state === 'run' && pai.hold) { pai.hold = false; pai.graceT = 4; }
    po.s = w.s; po.d = w.d; pai.drive(po, w, DT);
    const vb = { x: w.car.vel.x, z: w.car.vel.z };
    w.step();
    if (w.car.carHit > 1) { tot.hitsP++; { const by = w.car.touchBy, ob = w.opps.find((q) => q.car === by); if (ob) { let ds = ob.s - w.s; ds -= w.track.length * Math.round(ds / w.track.length); if (ds > 2.5) tot.pBehind++; else if (ds < -2.5) tot.aiBehind++; else tot.side++; } } if (w.car.carHit > 5) tot.hardP++; const dv = Math.hypot(w.car.vel.x - vb.x, w.car.vel.z - vb.z); tot.pushP += dv; w.car.carHit = 0; }
    for (const o of w.opps) if (o.car.carHit > 1) { tot.hitsAI++; o.car.carHit = 0; }
    w.events.length = 0;
    if (race.entrants.find((e) => e.player).finish != null) break;
  }
}
console.log(LVL, `player contacts ${tot.hitsP} (hard ${tot.hardP}) total Δv on player ${tot.pushP.toFixed(1)} m/s, player recoveries ${tot.offP}, AI-side contacts ${tot.hitsAI} | player hit from behind by CPU ${tot.aiBehind}, player ran into CPU ${tot.pBehind}, side-by-side ${tot.side}`);
