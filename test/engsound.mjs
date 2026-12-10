// Offline render of the engine sound DSP -> WAV previews + level/stability report.
import { engineWorkletMain } from '../src/game/enginesound/worklet.js';
import { ENGINE_SOUNDS } from '../src/game/enginesound/presets.js';
import fs from 'fs';
const EngineDSP = engineWorkletMain();
const sr = 48000;
function wav(path, f32) {
  const n = f32.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(f32[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(path, b);
}
// scenario: idle 1.2s, blip, WOT pull 3000->redline with upshift cuts, lift-off overrun, limiter bounce
function scenario(t, red) {
  if (t < 1.2) return { rpm: 1200 + 30 * Math.sin(t * 9), load: 0.08, thr: 0.02, cut: 0 };
  if (t < 1.8) { const u = (t - 1.2) / 0.6; const r = 1200 + Math.sin(Math.min(1, u * 1.6) * Math.PI) * 4500; return { rpm: r, load: u < 0.35 ? 0.8 : 0.02, thr: u < 0.35 ? 1 : 0, cut: 0 }; }
  if (t < 6.8) { // pull through 3 gears
    const g = Math.min(2, Math.floor((t - 1.8) / 1.666)); const u = ((t - 1.8) - g * 1.666) / 1.666;
    const lo = [3200, 5600, 6300][g]; const r = lo + (red - lo) * u;
    return { rpm: r, load: u > 0.96 ? 0 : 1, thr: 1, cut: u > 0.96 ? 1 : 0 };
  }
  if (t < 8.6) { const u = (t - 6.8) / 1.8; return { rpm: red - (red - 3500) * u, load: 0, thr: 0, cut: 0 }; }
  if (t < 9.8) { const u = (t - 8.6) / 1.2; const bounce = Math.floor(u * 14) % 2; return { rpm: red + 150 - bounce * 220, load: bounce ? 1 : 0, thr: 1, cut: bounce ? 0 : 1 }; }
  return { rpm: 1300, load: 0.06, thr: 0, cut: 0 };
}
const only = process.argv[2];
for (const [key, P] of Object.entries(ENGINE_SOUNDS)) {
  if (only && key !== only) continue;
  const red = key.startsWith('R2') ? 9000 : key.startsWith('V1') ? 9500 : 8500;
  const dsp = new EngineDSP(sr); dsp.setPreset({ ...P, redline: red });
  const T = 10.5, n = Math.floor(T * sr), out = new Float32Array(n), ext = new Float32Array(n); let boost = 0;
  let peak = 0, sumWot = 0, nWot = 0, sumIdle = 0, nIdle = 0, nan = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, sc = scenario(t, red);
    if (P.turbo) { const sp = Math.min(1, Math.max(0, (sc.rpm - 2600) / 1800)); const tgt = sc.thr * (0.15 + 0.85 * sp); boost += (tgt - boost) * Math.min(1, (1 / sr) / (tgt > boost ? 0.6 : 0.25)); }
    const y = dsp.tick({ rpm: sc.rpm, load: sc.load * (P.turbo ? (0.6 + 0.4 * boost) : 1), thr: sc.thr, cut: sc.cut, ext: 1, boost }); ext[i] = dsp.dryOut;
    if (!(y === y)) nan++;
    out[i] = y; peak = Math.max(peak, Math.abs(y));
    if (t > 2 && t < 6.5) { sumWot += y * y; nWot++; }
    if (t > 0.3 && t < 1.1) { sumIdle += y * y; nIdle++; }
  }
  wav(`/tmp/eng_${key}.wav`, out); fs.writeFileSync(`/tmp/dry_${key}.f32`, Buffer.from(out.buffer)); fs.writeFileSync(`/tmp/drx_${key}.f32`, Buffer.from(ext.buffer));
  console.log(key.padEnd(10), 'peak', peak.toFixed(2), 'rms WOT', Math.sqrt(sumWot / nWot).toFixed(3), 'idle', Math.sqrt(sumIdle / nIdle).toFixed(3), nan ? 'NaN!' : '');
}
