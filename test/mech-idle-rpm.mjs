import assert from 'node:assert/strict';
import { CarAudio } from '../src/game/audio.js';
import { buildSpec } from '../src/sim/carspec.js';
import { ENGINES, MOTOR_ORDER } from '../src/sim/engines.js';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';

const specs = [...MOTOR_ORDER.map(m => buildSpec('F', 'RWD', null, m)),
  ...['NIS_S15', 'TOY_86', 'MCL_720S'].map(id => buildSpec('F', 'RWD', null, null, id))];
assert.equal(new Set(specs.map(s => s.sound)).size, 13);
const Engine = mechWorkletMain();
const audio = new CarAudio(), posts = [];
audio.mech = true;
audio.sim = { port: { postMessage: data => posts.push(data.p) } };
for (const spec of specs) {
  const n = posts.length;
  audio.setEngine(spec);
  audio.setEngine(spec);
  assert.equal(posts.length, n + 1);
  const p = posts.at(-1);
  assert.equal(p.idle, ENGINES[spec.motor].idle);
  for (const sr of [24000, 48000]) {
    const d = new Engine(sr); d.setPreset(p);
    for (const delta of [0, 1, -1]) {
      const rpm = d.s.rpm = spec.idleRpm * 1.6 + delta;
      d.tick({ rpm, thr: 0, load: 0, boost: 0, cut: 0 });
      assert.equal(d.ovT > 0, delta > 0, spec.motor + ' @ ' + rpm);
    }
  }
}
const same = specs.at(-1);
audio.setEngine({ ...same, idleRpm: 1150 });
assert.equal(posts.at(-1).idle, 1150, 'refresh preset even if only the idle changes');
audio.setEngine({ ...same, idleRpm: undefined, idle: 980 });
assert.equal(posts.at(-1).idle, 980);
audio.setEngine({ ...same, idleRpm: undefined });
assert.equal(posts.at(-1).idle, 900);
audio.mech = false;
audio.setEngine(same);
assert.equal(posts.at(-1).idle, undefined, 'leave legacy synth unchanged');
console.log('PASS production car specs → CarAudio → mechanical overrun gate (13 engines, full/lite)');
