// Automated driver: follows centerline with a curvature-based speed profile. Validates full-lap stability.
import { World, DT } from '../src/sim/world.js';

const w = new World();
const tr = w.track;
console.log('track length', tr.length.toFixed(1), 'closureErr', tr.closureErr.toFixed(3), 'N', tr.N);
const MU = +(process.argv[2] || 0.9);
// speed profile
const N = tr.N;
const vmax = new Float64Array(N);
for (let i = 0; i < N; i++) {
  let k = 0; for (let j = -3; j <= 3; j++) k = Math.max(k, Math.abs(tr.k[(i + j + N) % N]));
  vmax[i] = Math.min(75, Math.sqrt(MU * 9.81 / Math.max(k, 1e-4)));
}
for (let pass = 0; pass < 3; pass++) for (let i = N - 1; i >= 0; i--) {
  const nx = vmax[(i + 1) % N];
  vmax[i] = Math.min(vmax[i], Math.sqrt(nx * nx + 2 * 0.8 * 9.81 * tr.ds));
}
const car = w.car;
car.tc = true;
let maxRoll = 0, maxPitch = 0, maxDiv = 0, offs = 0;
let lastLog = 0;
const events = [];
for (let step = 0; step < 400000; step++) {
  const s = w.s ?? tr.layout.spawnS;
  const i = Math.floor(s / tr.ds) % N;
  const v = car.vLocal.z;
  const look = Math.max(8, v * 0.55);
  const p = tr.poseAt(s + look, 0);
  const dx = p.x - car.pos.x, dz = p.z - car.pos.z;
  const lx = dx * car.left.x + dz * car.left.z, fz = dx * car.fwd.x + dz * car.fwd.z;
  const alpha = Math.atan2(lx, fz);
  const steer = Math.atan(2 * 2.57 * Math.sin(alpha) / look) / 0.56;
  car.input.steer = Math.max(-1, Math.min(1, steer));
  const vt = vmax[(i + Math.floor(v * 0.3 / tr.ds)) % N];
  const err = vt - v;
  const ra = Math.abs(car.wheels[2].alpha) * 57.3;
  car.input.throttle = Math.max(0, Math.min(1, err * 0.6 + 0.2, 1.4 - Math.abs(car.input.steer) * 3, ra > 5 ? 0.2 : 1));
  car.input.brake = err < -0.5 ? Math.min(1, -err * 0.25) : 0;
  w.step();
  maxRoll = Math.max(maxRoll, Math.abs(car.left.y));
  maxPitch = Math.max(maxPitch, Math.abs(car.fwd.y - 0));
  maxDiv = Math.max(maxDiv, Math.abs(w.d));
  if (!isFinite(car.pos.x)) { console.log('NaN!'); break; }
  for (const e of w.events) {
    if (e.type === 'lap') console.log(`LAP ${fmt(e.lap.time)} sectors ${e.lap.sectors.map(fmt).join(' ')} invalid=${e.lap.invalid}`);
    else if (e.type === 'sector') console.log(`  sector ${e.k + 1} ${fmt(e.time)}`);
    else if (e.type === 'invalid') console.log('  track limits!');
  }
  w.events.length = 0;
  if (w.t - lastLog > 10) {
    lastLog = w.t;
    console.log(`t=${w.t.toFixed(0)} s=${w.s.toFixed(0)} d=${w.d.toFixed(1)} v=${(v * 3.6).toFixed(0)} g=${car.gear} rpm=${car.rpm.toFixed(0)} y=${car.pos.y.toFixed(1)} Fz=${car.wheels.map((q) => q.Fz.toFixed(0)).join('/')}`);
  }
  if (w.timing.lapCount >= 3) break;
}
function fmt(t) { const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(3).padStart(6, '0')}`; }
console.log('maxRoll(deg)', (Math.asin(maxRoll) * 57.3).toFixed(1), 'max lateral dev', maxDiv.toFixed(1));
