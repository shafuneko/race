import { engineWorkletMain } from '../src/game/enginesound/worklet.js';
import { ENGINE_SOUNDS } from '../src/game/enginesound/presets.js';
const EngineDSP = engineWorkletMain(); const sr = 48000;
const key = process.argv[2] || 'I6_NA';
for (const [rpm, thr] of [[1200, 0.02], [4000, 1], [8000, 1], [8000, 0]]) {
  const d = new EngineDSP(sr); d.setPreset({ ...ENGINE_SOUNDS[key], redline: 9000 });
  let pc = 0, pr = 0, out = 0, n = 0, Tmax = 0, mt = 0;
  for (let i = 0; i < sr * 1.5; i++) {
    const y = d.tick({ rpm, load: thr, thr, cut: 0, ext: 1 });
    if (i > sr * 0.7) {
      const c = d.cyl[0]; pc = Math.max(pc, 0.4 * c.g.E / c.g.V); pr = Math.max(pr, 0.4 * c.r.E / c.r.V); Tmax = Math.max(Tmax, c.g.E / (c.g.m * 718));
      out += y * y; n++; mt = c.mTrap;
    }
  }
  console.log(key, rpm, 'thr', thr, 'cylPeak', (pc / 1e5).toFixed(1), 'bar  runnerPeak', (pr / 1e5).toFixed(2), 'bar  Tmax', Tmax | 0, 'K  mTrap', (mt * 1e3).toFixed(3), 'g  rms', Math.sqrt(out / n).toFixed(4), 'man', (d.man.p / 1e5).toFixed(2));
}
