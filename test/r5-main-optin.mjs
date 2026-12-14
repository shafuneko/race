import assert from 'node:assert/strict';
import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { FastCarcassBrush } from '../src/sim/physics/brush/brush-carcass-fast.mjs';

const dt = .001, L = .15, ref = 76543.25;
const surface = { query: (_x, _z, _hint, out) => Object.assign(out, {
  y: 0, nx: 0, ny: 1, nz: 0, type: 0, mu: 1, drag: 0, d: 0,
}) };
const finite = (...xs) => assert(xs.every(Number.isFinite));

function run(mode) {
  const spec = buildSpec('F', 'RWD', null, undefined, 'TOY_86');
  if (mode === 'explicit') {
    spec.tire.Cy0_ref = ref;
    spec.tireRear.Cy0_ref = ref;
  }
  const car = new Car(spec, surface);
  if (mode !== 'mf') car.previewTire = 'r5';
  car.auto = false;
  car.abs = true;
  car.tc = false;
  const reset = () => {
    car.reset(car.pos.set(0, 0, 0), 0);
    car.gear = 0;
    Object.assign(car.input, {brake: 0, steer: 0, clutch: 1});
  };
  const capacities = new Map();
  const loadRanges = car.wheels.map(() => [Infinity, -Infinity]);
  const step = (n, expectedBrushes) => {
    for (let i = 0; i < n; i++) {
      capacities.clear();
      car.step(dt);
      finite(car.pos.x, car.pos.y, car.pos.z, car.vel.x, car.vel.y, car.vel.z,
        car.angVel.x, car.angVel.y, car.angVel.z, car.q.x, car.q.y, car.q.z, car.q.w);
      for (const [i, w] of car.wheels.entries()) {
        finite(w.Fz, w.fx, w.fy, w.omega, w.s, w.sv, w.absP, w.therm.core, ...w.therm.zone);
        if (mode === 'mf') {
          assert(!Object.hasOwn(w, '_previewBrush'));
          continue;
        }
        const tm = w.front ? car.tireF : car.tireR;
        if (expectedBrushes) assert.equal(w._previewBrush, expectedBrushes[i]);
        assert(w.Fz >= 0);
        assert.equal(w.surfMu, 1);
        const D = w.Fz > 0 ? tm.mu(w.Fz, w.surfMu) * w.Fz : 0;
        assert(capacities.has(w._previewBrush));
        assert.equal(capacities.get(w._previewBrush), D);
        assert(Math.hypot(w.fx, w.fy) <= D + 1e-6);
        const range = loadRanges[i];
        range[0] = Math.min(range[0], w.Fz);
        range[1] = Math.max(range[1], w.Fz);
      }
      assert.equal(capacities.size, mode === 'mf' ? 0 : 4);
    }
  };
  const original = FastCarcassBrush.prototype.step;
  FastCarcassBrush.prototype.step = function (h, vx, vy, tread, D) {
    assert(!capacities.has(this));
    capacities.set(this, D);
    return original.call(this, h, vx, vy, tread, D);
  };
  try {
    reset();
    assert(car.wheels.every(w => !Object.hasOwn(w, '_previewBrush')));
    step(300);
    const initial = car.wheels.map(w => w._previewBrush);
    const stiffness = car.wheels.map((w, i) => {
      if (mode === 'mf') return null;
      const tm = w.front ? car.tireF : car.tireR;
      const fz = car.mTot * 9.81 * (w.front ? spec.frontWeight : 1 - spec.frontWeight) / 2;
      const D = tm.mu(fz, 1) * fz;
      const { kx, ky } = initial[i].brush;
      assert.equal(kx, 2 * (tm.Bx * tm.Cx * D * tm.muX) / L);
      assert.equal(ky, 2 * (mode === 'explicit' ? ref : tm.By * tm.Cy * D) / L);
      return kx;
    });
    for (const range of loadRanges) {
      range[0] = Infinity;
      range[1] = -Infinity;
    }
    car.vel.z = 15;
    for (const w of car.wheels) w.omega = 15 / w.R;
    Object.assign(car.input, {brake: .4, steer: .025});
    step(150, initial);
    assert(car.wheels.every((w, i) => w._previewBrush === initial[i] && w.contact));
    if (mode !== 'mf') assert(loadRanges.some(([lo, hi]) => hi > lo));
    reset();
    assert(car.wheels.every(w => w._previewBrush === undefined));
    if (mode === 'mf') assert(car.wheels.every(w => !Object.hasOwn(w, '_previewBrush')));
    step(35);
    if (mode !== 'mf') assert(car.wheels.every((w, i) => w._previewBrush !== initial[i]));
    return stiffness;
  } finally {
    FastCarcassBrush.prototype.step = original;
  }
}

run('mf');
assert.deepEqual(run('absent'), run('explicit'));
console.log('R5 opt-in smoke: native MF, absent and explicit Cy, live capacity, reset OK');
