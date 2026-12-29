import assert from 'node:assert/strict';
import { Car } from '../src/sim/car.js';
import { buildSpec } from '../src/sim/carspec.js';
import { V3 } from '../src/sim/dmath.js';
import { CarAudio } from '../src/game/audio.js';

const flat = { query(x, z, h, o) {
  return Object.assign(o, { y: 0, nx: 0, ny: 1, nz: 0, mu: 1, drag: 0, type: 0, d: 0, s: 0 });
} };
for (const id of ['NIS_S15', 'TOY_86', 'MCL_720S', 'KAZE_GT']) {
  const c = new Car(buildSpec('F', 'RWD', null, 'I6_NA', id), flat);
  c.reset(new V3(), 0);
  c.isPlayer = c.tc = true;
  c.input.brake = c.input.throttle = 1;
  for (let i = 0; i < 1500; i++) c.step(.001);
  assert.ok(c.launchHold && c.clutchT === 0 && c.speed < .1 && c.rpm > 3000 && c.rpm < 5000, id);
  c.input.brake = 0;
  for (let i = 0; i < 700; i++) c.step(.001);
  assert.ok(!c.launchHold && c.speed > 1, id);
  const audio = new CarAudio();
  audio._shiftFeel(c, 0);
  c.shift(1);
  const up = audio._shiftFeel(c, .01);
  assert.equal(up.thr, c.spec.shiftTime < .1 ? 1 : 0);
  c.reset(new V3(), 0);
  assert.equal(audio._shiftFeel(c, .02).thr, c.throttleEff);
  for (const flag of ['tcDrift', 'tcSport', 'tcLegacy']) {
    c[flag] = true;
    c.input.brake = c.input.throttle = 1;
    c.step(.001);
    assert.equal(c.launchHold, false);
    c[flag] = false;
  }
  console.log('PASS', id);
}
