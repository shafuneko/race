import * as THREE from 'three';
import { RubberDebris, SkidMarks, Smoke, Sparks } from './fx.js';

const clamp = x => Math.max(0, Math.min(1, x));
const tail = new THREE.Vector3(), screen = new THREE.Vector3();

function exhaustPoint(car, view, randomTip = false) {
  const tips = view?.flames;
  const tip = tips?.length ? tips[randomTip ? Math.floor(Math.random() * tips.length) : 0].userData.base : null;
  if (tip) tail.copy(tip);
  else tail.set(0, -0.26, -2.1);
  return tail.applyQuaternion(car.q).add(car.pos);
}

export class RaceEffects {
  constructor(scene, low) {
    this.low = low;
    this.finish = new Map();
    this.debris = new RubberDebris(scene, low ? 1024 : 4096);
    this.skids = new SkidMarks(scene, low ? 3000 : 6000);
    this.smoke = new Smoke(scene, low ? 300 : 700);
    this.sparks = new Sparks(scene, low ? 240 : 700);
    this.states = new WeakMap();
    this.sources = [];
    this.wakes = [];
  }

  reset(car) {
    if (car) {
      for (const w of car.wheels) this.debris.energy.delete(w);
      this.finish.get(car)?.fill(0);
      this.finish.delete(car);
      this.states.delete(car);
      if (car.impactFx) this.sparks.seen.add(car.impactFx);
      return;
    }
    for (const finish of this.finish.values()) finish.fill(0);
    this.finish.clear();
    this.debris.clear();
    this.skids.clear();
    this.states = new WeakMap();
    this.sources.length = this.wakes.length = 0;
    this.smoke.life.fill(0);
    this.sparks.life.fill(0);
    this.sparks.flash = 0;
    this.smoke.advance(0);
    this.sparks.advance(0);
  }

  // Per wheel: scuffing, loose grit, brake dust, persistent body deposits.
  // Keep history outside the simulator and independent of particle culling.
  updateFinish(car, view, dt) {
    if (!view) return;
    let f = this.finish.get(car);
    if (!f) this.finish.set(car, f = new Float32Array(16));
    view.finish = f;
    for (const w of car.wheels) {
      if (!w.contact || w.Fz <= 0) continue;
      const i = w.i * 4;
      const distance = dt * (car.speed + w.slipVel);
      const loose = w.surf === 2 || w.surf === 3;
      const scrub = dt * w.slipVel * Math.min(2, w.Fz / 3500);
      f[i] = clamp(f[i] + scrub / 145);
      f[i+1] = loose ? clamp(f[i+1] + distance / 6) : f[i+1] * Math.exp(-distance / 24);
      const dust = dt * Math.abs(w.brakeT * w.omega) / 1400000;
      f[i+2] = clamp(f[i+2] + dust);
      f[i+3] = clamp(f[i+3] + (loose ? distance / 38 : distance / 12000) + scrub / 430 + dust * .23);
    }
  }

  emit(car, view, dt, weight) {
    if (car.speed > 8 && weight > 0.1) this.wakes.push(car);
    let state = this.states.get(car);
    if (!state) {
      state = { last: Array(4).fill(null), dirt: new Float32Array(4), acc: 0, heat: 0 };
      this.states.set(car, state);
    }
    let brake = 0, verge = null;
    for (const w of car.wheels) {
      if (!w.contact) continue;
      if (w.surf === 2 || w.surf === 3) {
        state.dirt[w.i] = Math.min(1, state.dirt[w.i] + dt * (car.speed + w.slipVel) * 0.35);
        if (w.surf === 2) verge = w.cp;
      } else {
        state.dirt[w.i] *= Math.exp(-dt * (car.speed + w.slipVel) / 8);
      }
      brake = Math.max(brake, w.brk.T);
    }
    this.skids.update(car, state.last, state.dirt, weight < 0.5 ? 0.9 : 0.3);
    this.smoke.spawn(car, dt, weight, state.dirt);
    this.sparks.spawn(car, dt, weight, state);

    // Lightweight wake at grass edges. Fragments share the smoke pool.
    if (verge && car.speed > 9 && Math.random() < weight * dt * Math.min(12, car.speed * 0.3)) {
      const p = verge;
      this.smoke.emit(p.x,p.y+0.12,p.z,car.vel.x*0.22,2+Math.random()*2,car.vel.z*0.22,
        -0.12,0.56,0.38,0.11,0.95,1.6,p.y);
    }
    const load = clamp((car.rpm || 0) / 7500) * (0.25 + 0.75 * (car.throttleEff || 0));
    state.heat += (load - state.heat) * (1 - Math.exp(-dt * 2));
    if (car.rpm > 0 && Math.random() < dt * weight * (3 + load * 14)) {
      const p = exhaustPoint(car, view, true), jet = 1.8 + load * 4;
      this.smoke.emit(p.x,p.y,p.z,car.vel.x*0.5-car.fwd.x*jet,0.38,car.vel.z*0.5-car.fwd.z*jet,
        0.18,0.65,0.66,0.68,0.10+load*0.06,0.45);
    }
    if (!this.low && weight >= 0.35 && this.sources.length < 4) {
      if (state.heat > 0.12) {
        state.tail ??= new THREE.Vector3();
        state.tail.copy(exhaustPoint(car, view)).addScaledVector(car.fwd, -0.32);
        state.tail.y += 0.18;
        this.sources.push(state);
      }
      if (brake > 430) for (const w of car.wheels) {
        if (this.sources.length >= 4) break;
        if (w.brk.T > 430) this.sources.push(w);
      }
    }
  }

  update(car, view, entrants, dt, height) {
    dt = Math.min(0.08, Math.max(0, dt));
    this.sources.length = this.wakes.length = 0;
    this.debris.update(car, dt);
    this.updateFinish(car, view, dt);
    this.emit(car, view, dt, this.low ? 0.7 : 1);
    const range = this.low ? 48 : 100;
    const density = Math.min(this.low ? 0.5 : 0.85,
      (this.low ? 1.2 : 3.5) / Math.max(1, (entrants?.length || 1) - 1));
    for (const e of entrants || []) {
      if (!e.view || e.car === car) continue;
      const other = e.car;
      this.debris.update(other, dt);
      this.updateFinish(other, e.view, dt);
      const distance = Math.hypot(other.pos.x - car.pos.x, other.pos.z - car.pos.z);
      if (distance >= range) {
        this.states.delete(other);
        if (other.impactFx) this.sparks.seen.add(other.impactFx);
        continue;
      }
      const weight = density * (1 - distance / range);
      this.emit(other, e.view, dt, weight);
    }
    this.debris.flush();
    this.smoke.advance(dt, height, this.wakes);
    this.sparks.advance(dt);
  }

  projectHeat(camera, spots) {
    camera.updateMatrixWorld();
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i], source = this.sources[i];
      spot.set(0, 0, 0, 0);
      if (!source) continue;
      screen.copy(source.tail || source.wc).applyMatrix4(camera.matrixWorldInverse);
      const depth = -screen.z;
      if (depth < 1 || depth > 24) continue;
      screen.applyMatrix4(camera.projectionMatrix);
      const intensity = source.tail ? source.heat : clamp((source.brk.T - 430) / 300);
      spot.set(screen.x * 0.5 + 0.5, screen.y * 0.5 + 0.5,
        Math.min(0.12, 0.36 * camera.projectionMatrix.elements[5] / depth), intensity);
    }
  }
}
