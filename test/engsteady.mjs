// steady-state render for spectral analysis: node test/engsteady.mjs KEY rpm thr '{"hf":0.01,...}' out.f32
import { engineWorkletMain } from '../src/game/enginesound/worklet.js';
import { ENGINE_SOUNDS } from '../src/game/enginesound/presets.js';
import fs from 'fs';
const E = engineWorkletMain(); const sr = 48000;
const [key, rpm, thr, ov, out] = process.argv.slice(2);
const d = new E(sr); d.setPreset({ ...ENGINE_SOUNDS[key], redline: 9000, crackle: 0, autoLift: false, ...(ov ? JSON.parse(ov) : {}) });
const n = sr * 3, y = new Float32Array(n);
for (let i = 0; i < n; i++) y[i] = d.tick({ rpm: +rpm, load: +thr, thr: +thr, cut: 0, ext: 1 });
fs.writeFileSync(out, Buffer.from(y.subarray(sr).buffer.slice(sr * 4)));
