// free drive on the baked city: spawn at a pin, drive, hit a building, climb a slope. usage: node test/city.mjs [x z]
import fs from 'fs'; import { PNG } from 'pngjs';
import { buildSpec } from '../src/sim/carspec.js';
import { World, DT } from '../src/sim/world.js';
import { CityGround, decodeChunk, CHUNK } from '../src/sim/city.js';
const D = process.env.CITY || '/home/claude/racing/city';
const index = JSON.parse(fs.readFileSync(D + '/index.json'));
const ground = new CityGround(index);
const png = (f) => PNG.sync.read(fs.readFileSync(f));
const load = (cx, cz) => { if (!ground.hasData(cx, cz) || ground.loaded(cx, cz)) return; const m = png(`${D}/m_${cx}_${cz}.png`), h = png(`${D}/h_${cx}_${cz}.png`); ground.add(decodeChunk({ cx, cz, m: m.data, NR: m.width, h: h.data, b: JSON.parse(fs.readFileSync(`${D}/b_${cx}_${cz}.json`)) })); };
const around = (x, z) => { const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) load(cx + i, cz + j); };
const [px = 520, pz = 1700] = process.argv.slice(2).map(Number);   // default: near Tokyo Tower
let t0 = performance.now(); around(px, pz); console.log('load 9 chunks', (performance.now() - t0).toFixed(0), 'ms, buildings', [...ground.chunks.values()].reduce((a, c) => a + c.blds.length, 0));
const sp = ground.findRoad(px, pz); console.log('spawn', sp, 'h', ground.height(sp.x, sp.z).toFixed(2), 'road', ground.road(sp.x, sp.z).toFixed(2));
ground.spawn = sp;
const w = new World(buildSpec('F', 'RWD', null, 'I6_NA', 'KAZE_GT'), null, ground);
const car = w.car; car.auto = true; car.tc = true; car.abs = true;
w.respawn(0);
console.log('after respawn y', car.pos.y.toFixed(2), 'ground', ground.height(car.pos.x, car.pos.z).toFixed(2));
let hits = 0, maxV = 0, t = 0, nx = 0; t0 = performance.now();
for (let st = 0; st < 25 / DT; st++) {
  car.input.throttle = 0.7; car.input.steer = 0;
  w.step(); t += DT;
  if (st % 500 === 0) around(car.pos.x, car.pos.z);
  maxV = Math.max(maxV, car.speed);
  if (car.wallHit > 0.05) { hits++; car.wallHit = 0; }
  if (t >= nx) { nx += 2.5; console.log(t.toFixed(1), 'pos', car.pos.x.toFixed(0), car.pos.z.toFixed(0), 'y', car.pos.y.toFixed(1), 'gY', ground.height(car.pos.x, car.pos.z).toFixed(1), 'v', (car.speed * 3.6).toFixed(0), 'road', ground.road(car.pos.x, car.pos.z).toFixed(1), 'wall', ground.wallAt(car.pos.x, car.pos.z) ? 'IN' : '-'); }
}
console.log('sim 25 s in', (performance.now() - t0).toFixed(0), 'ms', 'max', (maxV * 3.6).toFixed(0), 'km/h', 'wall hits', hits, 'finite', isFinite(car.pos.x));
