// What the mechanism sound took over from firing-order, one check per mechanism.
//   node test/mech-firing-order.mjs
import assert from 'node:assert/strict';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
import { MECH } from '../src/game/enginesound/mechpresets.js';
import { ENGINES } from '../src/sim/engines.js';
const DSP = mechWorkletMain(), E = (k) => Object.values(ENGINES).find((e) => e.sound === k);
const make = (key, sr = 24000, x = {}) => { const d = new DSP(sr); d.setPreset({ ...MECH[key](), redline: E(key).redline, idle: E(key).idle, levelMax: 24, ...x }); return d; };
const at = (rpm, load, thr, x = {}) => ({ rpm, load, thr, cut: 0, boost: 0, coastRelease: 0, gear: 0, tc: 0, ...x });
const run = (d, sec, g, each) => { for (let i = 0; i < sec * d.sr; i++) { const t = typeof g === 'function' ? g(i / d.sr) : g; d.tick(t); each?.(i / d.sr); } };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, dev = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };

// ---- no two burns alike; a weak one is late
{ const d = make('F4_NA'), c = d.cyl[0], q = [], late = []; const spark = 720 - d.p.spark; let was = 0;
  run(d, 0.3, at(4200, 1, 1)); run(d, 4, at(4200, 1, 1), () => { if (c.pendingQ > 0 && was !== c.pendingQ) { q.push(c.pendingQ / c.mTrap / (1 - c.dil)); late.push(c.burnStart - spark); } was = c.pendingQ; });
  const s = dev(q) / mean(q), r = mean(q.map((x, i) => (x - mean(q)) * (late[i] - mean(late)))) / dev(q) / dev(late);
  assert.ok(q.length > 120 && s > 0.10 && s < 0.18, ['spread of the burns', q.length, s]); assert.ok(r < -0.9 && dev(late) > 5 && dev(late) < 9, ['weak = late', r, dev(late)]);
  console.log('PASS burns: strength +-' + (100 * s).toFixed(0) + ' %, timing +-' + dev(late).toFixed(1) + ' deg, weak ones late (r = ' + r.toFixed(2) + ')'); }

// ---- the plenum: deep vacuum with a shut plate at high revs, slow to fill at idle and quick at speed
{ const d = make('F4_NA'); run(d, 1.2, at(750, 0.08, 0)); const idle = d.man.p; run(d, 1, at(6000, 0.05, 0)); const coast = d.man.p; run(d, 0.5, at(6000, 1, 1)); const full = d.man.p;
  assert.ok(coast < 0.8 * idle && coast > 1.2e4 && full > 0.93e5, [idle, coast, full]);
  const fall = (rpm) => { const e = make('F4_NA'); run(e, 1, at(rpm, 1, 1)); const p0 = e.man.p; let t = 9; run(e, 1.5, at(rpm, 0, 0), (s) => { if (t === 9 && e.man.p < p0 * 0.5) t = s; }); return t; };
  const slow = fall(1000), fast = fall(6000); assert.ok(slow > 2.5 * fast, [slow, fast]); console.log('PASS plenum: idle', (idle / 1e3).toFixed(0), 'coasting', (coast / 1e3).toFixed(0), 'full', (full / 1e3).toFixed(0), 'kPa; empties in', (slow * 1e3).toFixed(0), 'ms at 1000 rpm,', (fast * 1e3).toFixed(0), 'ms at 6000'); }

// ---- hiss in puffs at little flow, one per exhaust pulse; steadier under load
{ const beat = (rpm, load) => { const a = make('F4_NA', 24000, { cycleVar: 0, cylVar: 0 }), b = make('F4_NA', 24000, { cycleVar: 0, cylVar: 0, hiss: 0 }), n = 32, e = new Float64Array(n); for (const d of [a, b]) run(d, 1, at(rpm, load, load)); a.lg = b.lg = 1;
    for (let i = 0; i < 24000 * 3; i++) { const g = at(rpm, load, load); a.tick(g); b.tick(g); a.ms = b.ms; a.lg = b.lg; e[Math.floor((a.theta % 180) / 180 * n)] += (a.out[0] - b.out[0]) ** 2; } return Math.sqrt(Math.max(...e) / (e.reduce((x, y) => x + y) / n)); };
  const idle = beat(900, 0.08), full = beat(5500, 1); assert.ok(idle > 1.35 && idle > full, [idle, full]); console.log('PASS tail hiss: loudest / mean over one pulse', idle.toFixed(2), 'at idle,', full.toFixed(2), 'at full load'); }

// ---- the block: valves tick at idle, a gear going in rings and dies away
{ const d = make('F6_NA'), e = make('F6_NA', 24000, { mechGain: 0 }); let a = 0, b = 0, c = 0; run(d, 0.5, at(1200, 0.08, 0.02)); run(d, 0.5, at(1200, 0.08, 0.02), () => { a += d.mechLP ** 2; });
  d.clunk = 15; run(d, 0.02, at(1200, 0.08, 0.02), () => { b = Math.max(b, Math.abs(d.mechLP)); }); run(d, 0.05, at(1200, 0.08, 0.02)); run(d, 0.05, at(1200, 0.08, 0.02), () => { c = Math.max(c, Math.abs(d.mechLP)); });
  a = Math.sqrt(a / 12000); assert.ok(a > 1e-3 && b > 8 * a && c < 0.5 * b, [a, b, c]); console.log('PASS block noise: valves', a.toFixed(3), ' gear going in', b.toFixed(2)); }

// ---- the driveline is a spring: the revs swing at 3.6 + 0.9 gear Hz after a gear goes in, and settle
for (const gear of [2, 4]) { const d = make('I4_TURBO', 24000, { peakT: 300, J: 0.1 }), v = []; run(d, 0.6, at(4000, 0, 0)); run(d, 1.2, at(4000, 1, 1, { gear }), () => v.push(d.tv));
  const cross = v.flatMap((x, i) => i > 200 && v[i - 1] > 0 && x <= 0 ? [i] : []), back = v.flatMap((x, i) => i > cross[0] && v[i - 1] < 0 && x >= 0 ? [i] : []), f = 24000 / (2 * (back[0] - cross[0]));
  assert.ok(Math.abs(f / ((3.6 + 0.9 * gear) * Math.sqrt(1 - 0.24 ** 2)) - 1) < 0.05, [gear, f]); assert.ok(Math.max(...v) * 9.55 > 60 && Math.abs(v.at(-1)) < 0.05 * Math.max(...v)); console.log('PASS driveline in gear', gear + ':', f.toFixed(1), 'Hz'); }

// ---- traction control drops single sparks; a shift or the limiter leaves fuel in the pipe for the next bang
{ const d = make('V8_CROSS', 24000, { cycleVar: 0 }); run(d, 0.5, at(5000, 1, 1)); const n0 = d.cyl.reduce((s, c) => s + c.nWeak, 0), f0 = d.cyl.reduce((s, c) => s + c.nFire, 0); run(d, 1.5, at(5000, 1, 1, { tc: 0.6 }));
  const lost = (d.cyl.reduce((s, c) => s + c.nWeak, 0) - n0) / (d.cyl.reduce((s, c) => s + c.nFire, 0) - f0); assert.ok(lost > 0.22 && lost < 0.38, lost); assert.ok(d.cyl[0].port.afterfireIn.fuel > 0.1); console.log('PASS traction control drops', (100 * lost).toFixed(0) + ' % of the sparks'); }

// ---- starter: turns the engine slowly, it catches, flares above idle and ends exactly on the game's own speed
for (const key of ['I4_TURBO', 'V8_CROSS', 'R2_ROTARY']) { const d = make(key, 24000), idle = E(key).idle, r = []; let q = 0; run(d, 0.1, at(idle, 0.08, 0.02)); d.start(); run(d, 3.5, at(idle, 0.08, 0.02), (t) => { r.push(d.s.rpm); if (t < 0.25) q += d.cyl.reduce((s, c) => s + (c.Q > 0), 0); });
  const top = Math.max(...r), crank = Math.max(...r.slice(0, 24000 * 0.2)); assert.ok(q === 0 && crank > 60 && crank < 420, [key, 'cranks without fire', crank]); assert.ok(top > 1.2 * idle && top < 2.2 * idle, [key, top]); assert.ok(!d.boot && Math.abs(r.at(-1) - idle) < 1 && !d.bad, [key, r.at(-1)]);
  console.log('PASS start', key, 'cranks at', crank.toFixed(0), 'flares to', top.toFixed(0), 'settles at', r.at(-1).toFixed(0)); }

// ---- the processor: another engine fades in instead of cutting over, wind is stereo and grows with speed
{ const P = {}; globalThis.sampleRate = 48000; globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage() {} }; } }; globalThis.registerProcessor = (n, c) => { P[n] = c; }; mechWorkletMain();
  const p = new P['engine-mech']({ processorOptions: { div: 1 } }), send = (m) => p.port.onmessage({ data: m }), out = Array.from({ length: 5 }, () => new Float32Array(128)), par = { rpm: [3000], load: [0.6], throttle: [0.6], cut: [0], boost: [0], ext: [1], coastRelease: [0], gear: [0], tc: [0] };
  const preset = (k) => ({ type: 'preset', p: { ...MECH[k](), redline: E(k).redline, idle: E(k).idle, levelMax: 24 } }); send(preset('I6_NA')); const block = () => { p.process([], [out], par); return Math.max(...out[0].map(Math.abs)); };
  let before = 0; for (let b = 0; b < 200; b++) before = Math.max(before, block()); const old = p.dsp.p; send(preset('V12')); block(); assert.equal(p.dsp.p, old, 'still the old engine'); const v = []; let last = out[0][127], jump = 0; for (let b = 0; b < 60; b++) { v.push(block()); jump = Math.max(jump, Math.abs(out[0][0] - last)); last = out[0][127]; }
  assert.equal(p.dsp.p.cyl, 12); assert.ok(Math.min(...v.slice(0, 20)) < 0.05 * before && jump < 0.5 * before, [before, jump]);
  const lv = (speed, cabin = 0) => { const a = new P['air-flow'](), o = [new Float32Array(128), new Float32Array(128)]; let l = 0, r = 0, x = 0; for (let b = 0; b < 1500; b++) { a.process([], [o], { speed: [speed], cabin: [cabin] }); for (let i = 0; i < 128; i++) { l += o[0][i] ** 2; r += o[1][i] ** 2; x += o[0][i] * o[1][i]; } } return [Math.sqrt(l / 192000), x / Math.sqrt(l * r || 1)]; };
  const [still] = lv(0), [slow] = lv(15), [fast, corr] = lv(50); assert.ok(still === 0 && fast > 8 * slow && corr > 0.3 && corr < 0.98, [still, slow, fast, corr]); console.log('PASS engine change fades, wind stereo (correlation', corr.toFixed(2) + ')'); }

// セルが噛む前はバルブが閉じない。即発進時は実車の回転数に追従する。
for (const sr of [24000, 48000]) {
  const d = make('V8_CROSS', sr);
  d.start();
  run(d, 0.03, at(900, 0, 0), () => assert.equal(d.tick0, 0));
  run(d, 0.12, at(3500, 1, 1));
  assert.equal(d.boot, null);
  assert.ok(Math.abs(d.s.rpm - 3500) < 1 && !d.bad);
}
