// The mechanism synth solves the muffler itself: its exhaust response must carry the colour of D but not D's reverberation,
// and only that synth may use it (Classic has no pipe network and keeps D).   node test/engine-dry-response.mjs
import assert from 'node:assert/strict';
import { EXHAUST_IRS } from '../src/game/enginesound/irs.js';
import * as audio from '../src/game/audio.js';

const pcm = ({ b64, scale }) => { const b = Buffer.from(b64, 'base64'); return Float64Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(2 * i) / 32767 * scale); };
const { D, D_DRY } = EXHAUST_IRS, wet = pcm(D), dry = pcm(D_DRY), sr = D.sr;
const energy = (h, from = 0) => h.reduce((s, x, i) => i < from ? s : s + x * x, 0);
assert.equal(D_DRY.sr, sr);
assert.ok(Math.abs(energy(dry) / energy(wet) - 1) < 0.01);                    // same loudness against the dry intake stem
const late = (h, ms) => energy(h, Math.round(ms / 1000 * sr)) / energy(h);
assert.ok(late(wet, 20) > 0.9 && late(dry, 10) < 0.05 && dry.length <= 0.021 * sr, [late(wet, 20), late(dry, 10)]);
const band = (h, lo, hi) => { let s = 0, n = 0; for (let f = lo; f < hi; f *= 1.004, n++) { let a = 0, b = 0; for (let i = 0; i < h.length; i++) { const w = 2 * Math.PI * f / sr * i; a += h[i] * Math.cos(w); b += h[i] * Math.sin(w); } s += a * a + b * b; } return 10 * Math.log10(s / n); };
const diff = [[60, 120], [120, 240], [240, 480], [480, 960], [960, 1920], [1920, 3840], [3840, 7680]].map(([a, b]) => band(dry, a, b) - band(wet, a, b));
assert.ok(diff.every((d) => Math.abs(d) < 2), diff.map((d) => d.toFixed(1)).join(' '));
console.log('PASS same energy and octave colour as D (dB:', diff.map((d) => d.toFixed(1)).join(' ') + '), energy after 10 ms', (100 * late(dry, 10)).toFixed(1) + '%');

// which response does the graph load?
const Engine = Object.values(audio).find((c) => typeof c === 'function' && c.prototype?.setIR);
const loaded = (mech, id) => { let n = 0; globalThis.window = { OfflineAudioContext: class { createBuffer(_, len) { n = len; return { copyToChannel() {} }; } createBufferSource() { return { connect() {}, start() {} }; } startRendering() { return new Promise(() => {}); } } };
  Engine.prototype.setIR.call({ mech, irId: null, conv: { buffer: null }, ctx: { sampleRate: 48000 } }, id); return n; };
assert.equal(loaded(true, 'D'), dry.length); assert.equal(loaded(false, 'D'), wet.length); assert.equal(loaded(true, 'A'), pcm(EXHAUST_IRS.A).length);
console.log('PASS mechanism loads the dry response, Classic keeps D');
