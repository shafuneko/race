import assert from 'node:assert/strict';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
import { MECH } from '../src/game/enginesound/mechpresets.js';

const sampleRate = 48000;
globalThis.sampleRate = sampleRate;
let Processor;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage() {} }; } };
globalThis.registerProcessor = (_, ctor) => { Processor = ctor; };
new Function('return (' + mechWorkletMain.toString() + ')();')();

function lift(key, boost, div) {
  const p = new Processor({ processorOptions: { div } });
  p.port.onmessage({ data: { type: 'preset', p: MECH[key]() } });
  const out = [0, 1, 2].map(() => new Float32Array(128));
  const peak = [0, 0];
  for (let block = 0; block < 320; block++) {
    const loaded = block < 225, thr = loaded ? 0.98 : 0.02;
    const b = loaded ? boost : boost * Math.exp(-(block - 225) * 128 / sampleRate / 0.30);
    p.process([], [out], { rpm: [4800], load: [thr], throttle: [thr], cut: [0], ext: [1], boost: [b] });
    assert(out.every(channel => channel.every(Number.isFinite)));
    const tc = p.dsp.tc;
    if (!loaded && tc) {
      peak[0] = Math.max(peak[0], tc.surgeAir);
      peak[1] = Math.max(peak[1], tc.reliefAir);
    }
  }
  return peak;
}
for (const div of [1, 2]) {
  for (const [key, surge] of [['I4_TURBO', true], ['I6_TURBO', false], ['V8_FLAT_TT', false]]) {
    assert.deepEqual(lift(key, 0, div), [0, 0], key + ' transient at zero boost');
    const low = lift(key, 0.25, div), high = lift(key, 1, div), relevant = surge ? 0 : 1;
    assert(high[relevant] > low[relevant] * 3 && high[relevant] > 0.05, key + ' must respond to charge');
    if (surge) assert.equal(high[1], 0, 'flutter configuration has no relief-valve outlet');
    console.log(div, key, 'low/high surge, relief:', low.map(x => x.toFixed(3)), high.map(x => x.toFixed(3)));
  }
  assert.deepEqual(lift('F4_NA', 1, div), [0, 0], 'NA must never add turbo sounds');
}
