// lift-off at high rpm: afterfire count / type mix / loudness vs a full-load pull, per engine
import { engineWorkletMain } from '../src/game/enginesound/worklet.js';
import { ENGINE_SOUNDS } from '../src/game/enginesound/presets.js';
const E = engineWorkletMain(); const sr = 48000;
for (const key of Object.keys(ENGINE_SOUNDS)) {
  const P = ENGINE_SOUNDS[key], red = key === 'V8_CROSS' ? 7100 : key.includes('TURBO') || key.includes('TT') ? 7600 : 9000;
  const d = new E(sr); d.setPreset({ ...P, redline: red, ov: { ...P.ov, rate: process.env.RATE0 ? 0 : P.ov.rate } });
  const cnt = [0, 0, 0]; let pops = 0; d.onPop = () => pops++;
  const orig = d.afterfire.bind(d); d.afterfire = (b, st) => { const n = d.voices.length; orig(b, st); for (const v of d.voices.slice(n)) cnt[v.type]++; };
  let aW = 0, nW = 0, aL = 0, nL = 0, pk = 0, pkW = 0; const first = []; let tFirst = -1;
  const T = sr * 5;
  for (let i = 0; i < T; i++) {
    const t = i / sr, lift = t > 2.5, rpm = lift ? Math.max(3000, red * 0.85 - (t - 2.5) * 1500) : red * 0.85;
    const y = d.tick({ rpm, load: lift ? 0 : 1, thr: lift ? 0 : 1, cut: 0, ext: 1, boost: lift ? 0 : 1 });
    if (t > 1.5 && t < 2.5) { aW += y * y; nW++; pkW = Math.max(pkW, Math.abs(y)); }
    if (lift) { aL += y * y; nL++; pk = Math.max(pk, Math.abs(y)); }
    if (i === Math.floor(sr * 2.5)) process.env.REF && console.log(key, d.refA.toExponential(2));
    if (lift && tFirst < 0 && d.voices.length) tFirst = t - 2.5;
  }
  const tot = cnt[0] + cnt[1] + cnt[2];
  console.log(key.padEnd(11), P.ov.mode.padEnd(8), `afterfire ${String(tot).padStart(3)} (crack ${cnt[0]} bang ${cnt[1]} soft ${cnt[2]})`, `first ${tFirst.toFixed(2)}s`, `overrun/WOT rms ${(Math.sqrt(aL / nL) / Math.sqrt(aW / nW)).toFixed(2)} peak ${(pk / pkW).toFixed(2)}`, `flames ${pops}`);
}
