import { engineWorkletMain } from '../src/game/enginesound/worklet.js';
import { ENGINE_SOUNDS } from '../src/game/enginesound/presets.js';
const E = engineWorkletMain(); const sr = 48000;
for (const key of ['I4_NA', 'I6_NA', 'V8_CROSS', 'V12']) {
  const row = [];
  for (const [rpm, thr] of [[7000, 1], [7000, 0]]) {
    const d = new E(sr); d.setPreset({ ...ENGINE_SOUNDS[key], redline: 9000, crackle: 0, autoLift: false, primaryFlow: 0.6 });
    let a = 0, n = 0, raw = 0;
    for (let i = 0; i < sr * 2; i++) { const y = d.tick({ rpm, load: thr, thr, cut: 0, ext: 1 }); if (i > sr) { a += y * y; n++; raw += 1 / d.lg; } }
    row.push(`thr${thr}: rms ${Math.sqrt(a / n).toFixed(3)} gain ${(n / raw).toFixed(2)}`);
  }
  console.log(key.padEnd(9), row.join('  |  '));
}
