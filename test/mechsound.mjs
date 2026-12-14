// 機構版 engine sound: stability + cost for every game engine, run the way the browser runs it:
// the worklet source is stringified and evaluated alone, and driven through its AudioWorkletProcessor in 128-sample blocks.
//   node test/mechsound.mjs          full rate (setting 機構版) and half rate (setting 軽量); exit code 1 on NaN / runaway / silence
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
import { MECH } from '../src/game/enginesound/mechpresets.js';
import { ENGINES } from '../src/sim/engines.js';
const sr = 48000;
let Proc = null;
globalThis.sampleRate = sr;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage() {}, onmessage: null }; } };
globalThis.registerProcessor = (name, cls) => { Proc = cls; };
new Function('return (' + mechWorkletMain.toString() + ')();')();
const scen = (t, E) => t < 1 ? { rpm: E.idle, load: 0.08, thr: 0.02, cut: 0 }
  : t < 3 ? { rpm: E.idle + (E.redline - E.idle) * (t - 1) / 2, load: 1, thr: 1, cut: 0 }
  : t < 4 ? { rpm: E.redline - 2500 * (t - 3), load: 0, thr: 0, cut: 0 } : { rpm: E.redline + 100, load: 1, thr: 1, cut: Math.floor(t * 28) % 2 };
const prm = (v) => [v];
let fail = 0;
for (const div of [1, 2]) {
  console.log(div === 1 ? '--- 機構版 (full rate)' : '--- 軽量 (half rate, 2x upsampled)');
  for (const key of [...new Set(Object.values(ENGINES).map((e) => e.sound))]) {
    const E = Object.values(ENGINES).find((e) => e.sound === key);
    const p = new Proc({ processorOptions: { div } });
    p.port.onmessage({ data: { type: 'preset', p: JSON.parse(JSON.stringify({ ...MECH[key](), redline: E.redline, idle: E.idle, levelMax: 24 })) } });
    const T = 4.6, blocks = Math.floor(T * sr / 128), out = [new Float32Array(128), new Float32Array(128), new Float32Array(128)];
    let nan = 0, pk = 0, s2 = 0, dry2 = 0; const t0 = Date.now();
    for (let b = 0; b < blocks; b++) {
      const sc = scen(b * 128 / sr, E);
      p.process([], [out], { rpm: prm(sc.rpm), load: prm(sc.load), throttle: prm(sc.thr), cut: prm(sc.cut), ext: prm(1), boost: prm(E.turbo ? sc.thr : 0) });
      for (let i = 0; i < 128; i++) { const l = out[0][i], r = out[1][i], d = out[2][i]; if (!isFinite(l) || !isFinite(r) || !isFinite(d)) nan++; pk = Math.max(pk, Math.abs(l), Math.abs(r)); s2 += l * l + r * r; dry2 += d * d; }
    }
    const n = blocks * 128, cpu = (Date.now() - t0) / 1000 / T, rms = Math.sqrt(s2 / (2 * n));
    const ok = nan === 0 && p.dsp.bad === 0 && pk < 4 && rms > 1e-4;
    if (!ok) fail++;
    console.log(key.padEnd(11), ok ? 'ok ' : 'NG ', 'rms', rms.toFixed(4), 'peak', pk.toFixed(2), 'intake', Math.sqrt(dry2 / n).toFixed(4), 'cpu', (cpu * 100).toFixed(0) + '%');
  }
}
process.exit(fail ? 1 : 0);
