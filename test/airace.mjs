// headless race: N CPU cars (+ the player car driven by a CPU too), reports order, lap times, contacts, recoveries
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { AIDriver, AI_LEVELS } from '../src/sim/ai.js';
import { Race, NAMES } from '../src/sim/race.js';
import { LAYOUTS } from '../src/sim/track.js';
const LVL = process.argv[2] || 'normal', NOPP = +(process.argv[3] || 5), LAPS = +(process.argv[4] || 2), COURSE = process.env.COURSE;
const w = new World(undefined, COURSE && LAYOUTS ? LAYOUTS[COURSE] : undefined);
const cars = ['KAZE_GT', 'MCL_720S', 'NIS_S15'];
w.car.setSpec(buildSpec('F', 'RWD', null, 'I6_NA', 'KAZE_GT')); w.car.auto = true; w.car.tc = true; w.car.abs = true;
const L = AI_LEVELS[LVL];
const ents = [];
for (let k = 0; k < NOPP; k++) {
  const ai = new AIDriver({ grip: L.grip + (k % 3 - 1) * 0.01, aggr: L.aggr, seed: k + 1, name: NAMES[k] });
  const o = w.addOpp(buildSpec('F', 'RWD', null, 'I6_NA', cars[k % 3]), ai);
  ents.push({ car: o.car, name: NAMES[k], o });
}
// player driven by a CPU as well
const pai = new AIDriver({ grip: L.grip, aggr: L.aggr, seed: 99, name: 'PLAYER' });
const po = { car: w.car, hint: w.carHint, proj: {}, s: 0, d: 0, ai: pai }; pai.attach(po, w);
ents.push({ car: w.car, name: 'PLAYER', player: true });
const race = new Race(w, { laps: LAPS, entrants: ents, gridSlot: 'back', seed: 3 });
w.race = race;
let recov = 0; const orig = w.recoverOpp.bind(w); w.recoverOpp = (o) => { recov++; if (process.env.LOG) console.log(`  RECOVER t=${race.raceT.toFixed(1)} ${o.ai.name} s=${o.s.toFixed(0)} d=${o.d.toFixed(1)} stuck ${o.ai.stuckT.toFixed(1)} wrong ${o.ai.wrongT.toFixed(1)} far ${o.ai.farT.toFixed(1)} flip ${o.ai.flipT.toFixed(1)}`); orig(o); };
let contacts = 0, hard = 0; const cc = new Map();
let t = 0;
for (let st = 0; st < (+process.env.T || 400) / DT; st++) {
  if (race.state === 'run' && pai.hold) { pai.hold = false; pai.graceT = 4; pai.laneT = 6; }
  po.s = w.s; po.d = w.d; pai.drive(po, w, DT);
  w.step(); t += DT;
  { const all = [w.car, ...w.opps.map((o) => o.car)]; for (const c of all) { if (c.carHit > 1) { contacts++; if (c.carHit > 6) hard++; if (process.env.LOG && c.carHit > 3) { const e = race.entrants.find((q) => q.car === c); console.log(`  hit ${race.state} rt=${race.t.toFixed(2)} t=${race.raceT.toFixed(1)} ${e.name} s=${(e.player ? w.s : e.o.s).toFixed(0)} v=${(c.speed * 3.6) | 0} imp=${c.carHit.toFixed(1)} brk=${c.input.brake.toFixed(2)}`); } c.carHit = 0; } } }
  w.events.length = 0;
  if (race.entrants.every((e) => e.finish != null)) break;
}
console.log(`${LVL} ${NOPP}+1 cars ${LAPS} laps  race ${race.raceT.toFixed(1)}s  recoveries ${recov}  contacts ${contacts} (hard ${hard})`);
for (const [n, e] of race.order().entries()) console.log(`  P${n + 1} ${e.name.padEnd(13)} ${e.car.spec.carId.padEnd(9)} grid ${e.gridPos} ${e.finish != null ? e.finish.toFixed(2) + 's' : 'DNF ' + (e.progress / race.L).toFixed(2) + ' laps'}  best ${e.best ? e.best.toFixed(2) : '-'}  laps ${e.lapTimes.map((x) => x.toFixed(1)).join(' ')}`);
