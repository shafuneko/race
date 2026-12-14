// node test/mech-ignition.mjs
// The mechanical worklet decides the overrun spark at its nominal firing angle.
// A delayed event can still lie ahead even though the phase has wrapped to zero.
import assert from 'node:assert/strict';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
import { MECH } from '../src/game/enginesound/mechpresets.js';
import { ENGINES } from '../src/sim/engines.js';

const keys = ['I4_TURBO', 'V8_CROSS', 'R2_ROTARY'];
function fixture(key, retard, cut = 0) {
  const Engine = mechWorkletMain(); // deterministic worklet seed
  const d = new Engine(24000);
  const p = MECH[key]();
  d.setPreset({ ...p, crankFluct: false, ov: { ...p.ov, retard } });
  const c = d.cyl[0], spark = p.cycle - p.spark;
  d.theta = c.prevTh = spark - .35;
  d.s.rpm = 5200;
  const tick = (skip = 0) => d.tick({ rpm: 5200, thr: 0, load: 0, boost: 0, cut: skip });
  tick(cut);
  assert.equal(c.nFire, 1);
  return { c, d, p, tick, spark };
}
for (const key of keys) {
  for (const retard of [6, 45]) {
    const { c, tick, p } = fixture(key, retard);
    const q = c.pendingQ;
    assert.ok(q > 0 && c.Q === 0 && c.xb === 0 && c.mb === 0, key + ': wait for ignition');
    assert.equal(c.burnStart < c.prevTh, retard === 45, 'exercise both sides of TDC');
    let heat = 0, fired = false;
    for (let i = 0; i < 240; i++) {
      const left = (c.burnStart - c.prevTh + p.cycle) % p.cycle, before = c.xb;
      tick();
      if (!fired && left > 1.300001) { // 5200 rpm at 24 kHz gives 1.3°/step
        assert.equal(c.pendingQ, q); assert.equal(c.mb, 0); assert.equal(c.xb, 0);
        continue;
      }
      if (!fired) {
        assert.equal(c.pendingQ, 0); assert.equal(c.Q, q);
        const u = ((c.prevTh - c.burnStart + p.cycle) % p.cycle) / c.burnDur;
        assert.ok(Math.abs(c.xb - (1 - Math.exp(-6.9 * u ** 3))) < 1e-12);
        fired = true;
      }
      assert.ok(c.xb >= before && c.xb <= 1);
      heat += c.Q * (c.xb - before);
    }
    assert.ok(fired && c.Q === 0 && Math.abs(heat / q - (1 - Math.exp(-6.9))) < 1e-10, 'release once');
  }
  const delayed = fixture(key, 45);
  delayed.tick(1);
  for (let i = 0; i < 80; i++) delayed.tick();
  assert.equal(delayed.c.pendingQ, 0); assert.equal(delayed.c.Q, 0);
  assert.equal(delayed.c.xb, 0); assert.equal(delayed.c.mb, 0);
  assert.equal(delayed.c.unb, 1, 'a cancelled spark is unburned, not a partial burn');
  const cut = fixture(key, 45, 1);
  for (let i = 0; i < 80; i++) cut.tick();
  assert.ok(cut.c.xb === 0 && cut.c.Q === 0 && cut.c.pendingQ === 0, 'no phantom heat');
  const short = fixture(key, .03);
  assert.ok(short.c.pendingQ === 0 && short.c.xb > 0, 'two edges in one sample');
  const start = short.c.xb;
  short.tick(1);
  assert.ok(short.c.xb > start, 'cut cannot extinguish an already lit charge');
  const zero = fixture(key, 0), negative = fixture(key, -45);
  for (const c of [zero.c, negative.c]) {
    assert.equal(c.burnStart, zero.spark, 'retard cannot backdate the spark decision');
    assert.ok(c.xb > 0 && c.pendingQ === 0);
  }
  assert.equal(negative.c.xb, zero.c.xb);
  assert.equal(negative.c.Q, zero.c.Q);
}

// Stringified production processor, actual five output stems, cut and reapplication.
let Proc;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage() {} }; } };
globalThis.registerProcessor = (_, cls) => { Proc = cls; };
for (const sr of [44100, 48000]) for (const div of [1, 2]) for (const key of keys) {
  globalThis.sampleRate = sr;
  new Function('(' + mechWorkletMain.toString() + ')();')();
  const proc = new Proc({ processorOptions: { div } });
  const e = Object.values(ENGINES).find(x => x.sound === key);
  proc.port.onmessage({ data: { type: 'preset', p: { ...MECH[key](), idle: e.idle, redline: e.redline, levelMax: 24 } } });
  const out = Array.from({ length: 5 }, () => new Float32Array(128));
  let peak = 0, pending = false, lit = false;
  for (let b = 0; b < 110; b++) {
    const h = b < 29 || b > 92 ? .92 : 0;
    assert.ok(proc.process([], [out], { rpm: [5200], load: [h], throttle: [h], boost: [e.turbo ? .82 : 0], cut: [+ (b >= 80 && b <= 92)], ext: [1] }));
    for (const c of proc.dsp.cyl) {
      pending ||= c.pendingQ > 0;
      lit ||= c.burnStart < 90 && c.xb > 0 && c.Q > 0;
    }
    assert.equal(proc.dsp.bad, 0);
    for (const ch of out) for (const x of ch) peak = Math.max(peak, Math.abs(x));
  }
  assert.ok(pending && lit && peak > 1e-3 && peak < 1, [sr, div, key, peak].join(' '));
}
console.log('PASS delayed heat on 720°/1080°, cut boundaries, 3 engines × 2 rates × full/lite');
