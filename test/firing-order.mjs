import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENGINES } from '../src/sim/engines.js';
import { buildSpec } from '../src/sim/carspec.js';
import { stockCount, sounds, firingOrderMain, firingPreset, driveFiringOrder } from '../src/game/enginesound/firing-order.js';

const module = new WebAssembly.Module(readFileSync(new URL('../tools/firing-order/firing-order.wasm', import.meta.url)));
assert.deepEqual(new Set(sounds), new Set(Object.values(ENGINES).map(e => e.sound)));
const carId = { I4_TURBO: 'NIS_S15', V8_FLAT_TT: 'MCL_720S', F4_NA: 'TOY_86' };
const specs = Object.entries(ENGINES).map(([id, e]) =>
  buildSpec('F', 'RWD', null, id, carId[e.sound] ?? 'KAZE_GT'));
let Processor;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage() {} }; } };
globalThis.registerProcessor = (name, cls) => { assert.equal(name, 'firing-order'); Processor = cls; };

function source(rate) {
  globalThis.sampleRate = rate;
  new Function('(' + firingOrderMain.toString() + ')()')();
  const proc = new Processor({ processorOptions: { module } });
  const p = Object.fromEntries(Processor.parameterDescriptors.map(({name}) => [name, [0]]));
  const out = [new Float32Array(128), new Float32Array(128)];
  const send = data => proc.port.onmessage({ data });
  function play(seconds, values) {
    for (const [key, v] of Object.entries(values)) p[key][0] = v;
    let peak = 0, energy = 0;
    const blocks = Math.ceil(seconds * rate / 128);
    for (let k = 0; k < blocks; k++) {
      assert.ok(proc.process([], [out], p));
      for (const channel of out) for (const v of channel) {
        peak = Math.max(peak, Math.abs(v));
        energy += v * v;
      }
    }
    assert.ok(peak <= 0.981 && energy > 0, [rate, peak, energy]);
    return Math.sqrt(energy / (blocks * 256));
  }
  return { proc, p, send, play };
}
const expected = {
  I6_NA: [6, 4.0], I4_NA: [4, 2.0], I6_TURBO: [6, 3.0], V6_60: [6, 3.5],
  V8_CROSS: [8, 6.2], V8_FLAT: [8, 4.5], V10: [10, 5.0], V12: [12, 6.5],
  F6_NA: [6, 4.0], R2_ROTARY: [6, 1.3], V8_FLAT_TT: [8, 4.0],
  I4_TURBO: [4, 2.0], F4_NA: [4, 2.0],
};
for (const spec of specs) {
  const {proc, play, send} = source(48000);
  const {x} = proc;
  assert.equal(x.count(), stockCount + sounds.length);
  const {id} = firingPreset(spec);
  const name = x.namePtr(id);
  const bytes = Buffer.from(x.memory.buffer);
  assert.equal(bytes.toString('utf8',name,bytes.indexOf(0,name)), spec.sound);
  const [cyl, litres, idleRpm, red, boost, gears, shift, flutter, blowOff, rotary] =
    new Float64Array(x.memory.buffer, x.profileInfo(id), 10);
  assert.deepEqual([cyl, +litres.toFixed(1)], expected[spec.sound], spec.sound);
  assert.deepEqual([idleRpm, red, boost, gears, shift],
    [spec.idleRpm, spec.redline, spec.turbo?.boost ?? 0, spec.gears.length, spec.shiftTime]);
  assert.equal(!!rotary, spec.sound === 'R2_ROTARY');
  assert.equal(!!flutter, spec.sound === 'I4_TURBO');
  assert.equal(!!blowOff, !!spec.turbo && !flutter);
  send(firingPreset(spec));
  send({type:'start'});
  const idle = play(1.9, {rpm: spec.idleRpm, target:0});
  const full = play(1.5, {rpm:6000, throttle:1, target:0});
  for (let j = 1; j <= 10; j++) play(.01, {throttle:1-j/10});
  play(.045, {throttle:0});
  const remaining = proc.x.flutter();
  if (spec.sound === 'I4_TURBO') assert.ok(remaining > .8, remaining);
  if (spec.sound === 'V8_FLAT_TT') assert.ok(remaining > .4 && remaining < .55, remaining);
  if (!spec.turbo) assert.equal(remaining, 0);
  assert.ok(idle > .0001 && full > .005);
  console.log('PASS', spec.sound, 'start', idle.toFixed(3), 'drive', full.toFixed(3), 'valve', remaining.toFixed(2));
}
for (const rate of [44100, 48000, 96000]) {
  const {proc, play, send, p} = source(rate);
  const spec = specs.find(s => s.sound === 'I4_TURBO');
  send(firingPreset(spec));
  play(.5, {rpm:4800, target:2, throttle:0});
  play(.2, {rpm:4800, throttle:0});
  assert.equal(proc.x.flutter(), 0, 'no flutter without boost');
  play(.12, {target:3, cut:1});
  play(.3, {target:3, rpm:3400, cut:0, mic:2});
  send(firingPreset(specs.find(s => s.sound === 'R2_ROTARY')));
  play(.35, {rpm:6500, throttle:1, mic:1, replay:1});
  const audio = {ext:1, peakT:400, P: k => ({setValueAtTime(v){p[k][0]=v;}})};
  driveFiringOrder(audio, {spec, wheels:[], speed:31, throttleEff:.3, replayShaft:{shaft:420,gear:4}}, 1, false);
  assert.equal(p.target[0],4);
  assert.equal(p.mic[0],0);
  assert.equal(p.replay[0],1);
  send({type:'stop'});
  assert.equal(proc.process([], [], p), false);
  console.log('PASS', rate, 'Hz');
}

// Regression: the game owns traction control and supplies rpm. Full throttle
// in gear without a shift or limiter cut must not make internal TC cut spark
// and dump fuel that pops out of the exhaust.
for (const sound of ['I4_TURBO', 'V8_FLAT_TT', 'F4_NA', 'I6_NA']) {
  const spec = specs.find(s => s.sound === sound);
  const {proc, send, play} = source(48000);
  const pops = [];
  proc.port.postMessage = msg => { if (msg?.type === 'popped') pops.push(msg.s); };
  send(firingPreset(spec));
  send({type:'start'});
  play(.4, {rpm: spec.idleRpm, target: 0});
  play(2.5, {rpm: 3000, throttle: 1, target: 2, cut: 0});
  pops.length = 0;
  play(1.0, {rpm: 4000, throttle: 1, target: 2, cut: 0});
  assert.equal(pops.length, 0, `${sound}: ${pops.length} WOT pops in gear`);
  console.log('PASS', sound, 'no WOT pops in gear');
}
