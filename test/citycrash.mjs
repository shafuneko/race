// robustness: random pins, flat out with random steering for 40 s each - must stay finite and sane
import fs from 'fs'; import { PNG } from 'pngjs';
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { CityGround, decodeChunk, CHUNK } from '../src/sim/city.js';
const D = '/home/claude/racing/city', index = JSON.parse(fs.readFileSync(D + '/index.json'));
const png = (f) => PNG.sync.read(fs.readFileSync(f));
let seed = +(process.env.SEED || 7); const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
let blow = 0, maxv = 0, hitsT = 0, lowY = 0;
for (let run = 0; run < +(process.env.N || 8); run++) {
  const ground = new CityGround(index);
  const load = (cx, cz) => { if (!ground.hasData(cx, cz) || ground.loaded(cx, cz)) return; const m = png(`${D}/m_${cx}_${cz}.png`), h = png(`${D}/h_${cx}_${cz}.png`); ground.add(decodeChunk({ cx, cz, m: m.data, NR: m.width, h: h.data, b: JSON.parse(fs.readFileSync(`${D}/b_${cx}_${cz}.json`)) })); };
  const around = (x, z) => { const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) load(cx + i, cz + j); };
  const c = index.chunks[Math.floor(rnd() * index.chunks.length)], px = (c[0] + rnd()) * CHUNK, pz = (c[1] + rnd()) * CHUNK;
  around(px, pz); const sp = ground.findRoad(px, pz, 250); if (!sp) { run--; continue; }
  ground.spawn = sp;
  const w = new World(buildSpec('F', 'RWD', null, 'I6_NA', ['KAZE_GT', 'MCL_720S', 'NIS_S15'][run % 3]), null, ground);
  const car = w.car; car.auto = true; car.tc = run % 2 === 0; car.abs = true; car.driftAssist = true;
  w.respawn(0);
  let st0 = 0, steer = 0, hits = 0, mv = 0, bad = 0, minClear = 9;
  for (let st = 0; st < 40 / DT; st++) {
    if (st % 700 === 0) steer = rnd() < 0.5 ? 0 : (rnd() - 0.5) * 2;
    car.input.throttle = 1; car.input.steer = steer; car.input.brake = 0;
    w.step(); if (st % 500 === 0) around(car.pos.x, car.pos.z);
    if (!isFinite(car.speed) || car.speed > 120) bad++;
    mv = Math.max(mv, isFinite(car.speed) ? car.speed : 999);
    if (car.wallHit > 0.05) { hits++; car.wallHit = 0; }
    minClear = Math.min(minClear, car.pos.y - ground.height(car.pos.x, car.pos.z));
    void st0;
  }
  for (const e of w.events) if (e.type === 'recovered') bad++;
  blow += bad ? 1 : 0; maxv = Math.max(maxv, mv); hitsT += hits; if (minClear < -0.5) lowY++;
  console.log(`run ${run} pin ${px | 0},${pz | 0} ${car.spec.carId} tc ${car.tc} | max ${(mv * 3.6) | 0} km/h hits ${hits} bad ${bad} minClear ${minClear.toFixed(2)} end ${car.pos.x | 0},${car.pos.z | 0}`);
}
console.log('blowups', blow, 'sunk', lowY, 'max', (maxv * 3.6) | 0);
