// Fixed-step simulation wrapper (1000 Hz). Deterministic given input sequence.
import { Car } from './car.js';
import { Track } from './track-core.js';
import { Timing } from './timing.js';
import { FR20 } from './carspec.js';
import { V3 } from './dmath.js';
import { collideCars } from './collide.js';

export const DT = 0.001;

export class World {
  #tireMode;
  // Fourth options arg: { tireMode: 'mf' | 'r5' }; omission keeps the stock MF path.
  constructor(spec = FR20, layout, ground, options = {}) {
    if (options === null || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('World options must be an object');
    const { tireMode = 'mf' } = options;
    if (tireMode !== 'mf' && tireMode !== 'r5') throw new RangeError('World tireMode must be mf or r5');
    this.#tireMode = tireMode;
    this.track = ground || new Track(layout);   // a circuit, or the real-city ground (free drive)
    this.free = !!ground;
    this.opps = [];      // opponents: { car, ai, hint, proj, s, d }
    this.race = null;
    this.car = this.#createCar(spec);
    this.car.isPlayer = true;
    this.timing = new Timing(this.track);
    this.t = 0;
    this.events = [];
    this.carHint = { i: -1 };
    this.proj = {};
    this.respawn(this.track.layout.spawnS);
  }
  respawn(s, d = 0) {
    const p = this.track.poseAt(s, d);
    this.car.reset(new V3(p.x, p.y + 0.5, p.z), p.yaw, false, p.i);
    for (const w of this.car.wheels) w.hint.i = p.i;
    this.carHint.i = p.i;
    // settle
    const keep = { ...this.car.input };
    Object.assign(this.car.input, { steer: 0, throttle: 0, brake: 0.3, handbrake: 0, clutch: 0 });
    for (let i = 0; i < 1500; i++) this.car.step(DT);
    Object.assign(this.car.input, keep);
    this.timing.reset();
    this.events.push({ type: 'respawn' });
  }
  // flying-start retry: placed before the final corner already at speed, tyres kept warm
  quickStart() {
    const L = this.track.layout;
    const rl = this.track.racingLine();
    const i0 = Math.round(L.quickS / this.track.ds) % this.track.N;
    const p = this.track.poseAt(L.quickS, rl[i0]);
    const car = this.car;
    car.reset(new V3(p.x, p.y + 0.5, p.z), p.yaw, false, p.i);
    for (const w of car.wheels) w.hint.i = p.i;
    this.carHint.i = p.i;
    const keep = { ...car.input };
    Object.assign(car.input, { steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0 });
    for (let i = 0; i < 600; i++) car.step(DT); // settle on springs (stationary)
    const v = L.quickV;
    car.vel.set(car.fwd.x * v, car.fwd.y * v, car.fwd.z * v);
    for (const w of car.wheels) { w.omega = v / w.Rl; w.prevHv.copy(car.vel); }
    // pick the gear that puts the engine in its power band
    let g = 1;
    for (let k = car.spec.gears.length; k >= 1; k--) { const rpm = v / car.spec.wheelRadius * car.gearRatio(k) * 30 / Math.PI; if (rpm > 5200) { g = k; break; } }
    car.gear = g; car.shiftTimer = 0;
    car.engineW = v / car.spec.wheelRadius * car.gearRatio(g);
    Object.assign(car.input, keep);
    this.timing.reset();
    this.events.push({ type: 'respawn' });
  }

  // respawn on track at current position, facing track direction
  recover() {
    const pr = this.track.project(this.car.pos.x, this.car.pos.z, this.carHint, this.proj);
    const d = Math.max(-this.track.hw[pr.i] + 2, Math.min(this.track.hw[pr.i] - 2, pr.d));
    const p = this.track.poseAt(pr.s, d);
    const car = this.car;
    car.reset(new V3(p.x, p.y + 0.5, p.z), p.yaw, true, p.i);
    for (const w of car.wheels) w.hint.i = p.i;
    // Settle off-clock without advancing the driver's held pedals or AT reverse timer.
    const keep = { ...car.input };
    Object.assign(car.input, { steer: 0, throttle: 0, brake: 0.3, handbrake: 0, clutch: 0 });
    try {
      for (let i = 0; i < 600; i++) car.step(DT);
    } finally {
      Object.assign(car.input, keep);
    }
    // Off-clock relocation is not a driven crossing. Rebase after the car settles.
    const settled = this.track.project(car.pos.x, car.pos.z, this.carHint, this.proj);
    this.timing.recoverAt(settled.s);
  }
  // ---- opponents ----
  #createCar(spec) {
    const car = new Car(spec, this.track);
    if (this.#tireMode === 'r5') Object.defineProperty(car, 'previewTire', { value: 'r5', enumerable: true });
    return car;
  }

  addOpp(spec, ai) {
    const car = this.#createCar(spec);
    const o = { car, ai, hint: { i: -1 }, proj: {}, s: 0, d: 0 };
    if (ai) ai.attach(o, this);
    this.opps.push(o);
    return o;
  }
  clearOpps() {
    this.opps.length = 0;
    this.car.draft = 0; // the race wake cannot carry into solo Time Attack
  }
  // put any car at (s, d) at rest, facing the track direction, settled on its springs
  place(car, s, d = 0, hint) {
    const p = this.track.poseAt(s, d);
    car.reset(new V3(p.x, p.y + 0.5, p.z), p.yaw, false, p.i);
    for (const w of car.wheels) w.hint.i = p.i;
    if (hint) hint.i = p.i;
    const keep = { ...car.input };
    Object.assign(car.input, { steer: 0, throttle: 0, brake: 0.3, handbrake: 0, clutch: 0 });
    for (let i = 0; i < 1500; i++) car.step(DT);
    Object.assign(car.input, keep);
  }
  // an opponent back on track where it is (stuck, spun into the gravel, facing backwards)
  recoverOpp(o) {
    const pr = this.track.project(o.car.pos.x, o.car.pos.z, o.hint, o.proj);
    let s = pr.s;
    // don't drop it onto another car: slide back until there is a free gap on the racing line
    const rl = this.track.racingLine(), all = [this.car, ...this.opps.map((q) => q.car)];
    for (let k = 0; k < 12; k++) {
      const p = this.track.poseAt(s, rl[Math.floor(s / this.track.ds) % this.track.N]);
      if (all.every((c) => c === o.car || Math.hypot(c.pos.x - p.x, c.pos.z - p.z) > 9)) break;
      s -= 10;
    }
    const d = rl[Math.floor(((s % this.track.length) + this.track.length) % this.track.length / this.track.ds) % this.track.N];
    const p = this.track.poseAt(s, d);
    o.car.reset(new V3(p.x, p.y + 0.5, p.z), p.yaw, true, p.i);
    for (const w of o.car.wheels) w.hint.i = p.i;
    o.hint.i = p.i;
    for (let i = 0; i < 400; i++) o.car.step(DT);
    if (o.ai) o.ai.onRecover(o, this);
  }
  _guard(c, s) {
    if (isFinite(c.pos.x) && isFinite(c.pos.y) && isFinite(c.pos.z) && isFinite(c.vel.x) && isFinite(c.q.w) && isFinite(c.engineW)) return true;
    const p = this.track.poseAt(s || this.track.layout.spawnS, 0);
    c.reset(new V3(p.x, p.y + 0.5, p.z), p.yaw, true, p.i);
    for (const w of c.wheels) w.hint.i = p.i;
    return false;
  }

  step() {
    if (this.race) this.race.pre(this);
    this.car.step(DT);
    for (const o of this.opps) {
      if (o.done) continue;
      if (o.ai) o.ai.drive(o, this, DT);
      o.car.step(DT);
      this._guard(o.car, o.s);
      const pr = this.track.project(o.car.pos.x, o.car.pos.z, o.hint, o.proj);
      o.s = pr.s; o.d = pr.d;
    }
    // body contacts between all cars (player + opponents); slipstream every 10 ms
    if (this.opps.length) {
      const cars = [this.car];
      for (const o of this.opps) if (!o.done) cars.push(o.car);
      if ((this._dk = (this._dk || 0) + 1) % 10 === 0) for (const a of cars) {
        let best = 0;
        const vx = a.vel.x, vz = a.vel.z, v = Math.hypot(vx, vz);
        if (v > 15) {
          const ux = vx / v, uz = vz / v;
          for (const b of cars) {
            if (b === a) continue;
            const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
            const along = dx * ux + dz * uz, lat = Math.abs(dx * uz - dz * ux);
            if (along < 3 || along > 40 || lat > 1.6) continue;
            best = Math.max(best, (1 - along / 40) * (1 - lat / 1.6) * Math.min(1, Math.hypot(b.vel.x, b.vel.z) / 25));
          }
        }
        a.draft = (a.draft || 0) + (best - (a.draft || 0)) * 0.25;
      }
      for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) collideCars(cars[i], cars[j]);
    }
    this.t += DT;
    // numerical safety net: never let a non-finite state reach the renderer (black frame)
    const c = this.car;
    if (!(isFinite(c.pos.x) && isFinite(c.pos.y) && isFinite(c.pos.z) && isFinite(c.vel.x) && isFinite(c.q.w) && isFinite(c.engineW))) {
      const p = this.track.poseAt(this.s || this.track.layout.spawnS, 0);
      c.reset(new V3(p.x, p.y + 0.5, p.z), p.yaw, true, p.i);
      for (const w of c.wheels) w.hint.i = p.i;
      this.timing.invalid = true;
      this.events.push({ type: 'recovered' });
    }
    const pr = this.track.project(this.car.pos.x, this.car.pos.z, this.carHint, this.proj);
    this.s = pr.s; this.d = pr.d;
    let allOff = true;
    for (const w of this.car.wheels) if (Math.abs(w.trackD) <= this.track.hw[pr.i] + 0.05) { allOff = false; break; }
    this.allOff = allOff;
    if (!this.freeDrive) this.timing.update(this.t, pr.s, allOff, this.events);
    // sprint: past the finish run-off (or reversing off the start runway) the road ends
    if (this.track.sprint) {
      if (this.track.isHidden(pr.s)) { this.respawn(this.track.layout.spawnS); this.events.push({ type: 'roadEnd' }); }
      for (const o of this.opps) if (!o.done && this.track.isHidden(o.s)) { o.done = true; o.car.vel.set(0, 0, 0); o.car.pos.y -= 1000; }
    }
    if (this.race) this.race.update(this, DT);
  }
}
