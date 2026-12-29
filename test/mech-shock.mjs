// The exhaust's wave line against the exact answer. A loud crest runs ahead of a quiet trough; once it has caught up, a shock stands
// where it cuts off equal areas (weak-shock theory). Exact solution here: move every point of the wave at its own speed on a fine
// grid and keep the highest branch of the running integral.
//   node test/mech-shock.mjs
import assert from 'node:assert/strict';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
const src = mechWorkletMain.toString();
assert.equal(src.split('return EngineDSP;').length, 2);
const { ShockLine } = new Function('return (' + src.replace('return EngineDSP;', 'return {ShockLine};') + ')();')();
const P0 = 101325, law = (p) => { const x = Math.max(-0.45, p / P0); return (1 + 0.435 * x) / (1 + 1.305 * x); };
// the quotient in the line is the simple-wave speed 1 + (g+1)/(g-1) ((1+x)^((g-1)/2g) - 1) of exhaust gas, g = 1.35
for (const x of [-0.4, -0.2, 0.05, 0.3, 0.7, 1.2]) { const want = 1 + 2.35 / 0.35 * ((1 + x) ** (0.35 / 2.7) - 1); assert.ok(Math.abs(1 / law(x * P0) / want - 1) < 0.03, [x, 1 / law(x * P0), want]); }

const run = (f, n, d) => { const l = new ShockLine(d * 2), y = new Float64Array(n); l.setD(d); for (let i = 0; i < n; i++) { y[i] = l.read(); l.write(f(i)); } return y; };
const exact = (f, n, d) => {
  const M = new Float64Array(n + 1).fill(-Infinity), S = 200; let t0 = d, p0 = f(0), m = 0;   // integral of p at every arrival time, best branch
  for (let j = 1; j < n * S; j++) {
    const p = f(j / S), t = j / S + d * law(p), up = t >= t0; let k = up ? Math.ceil(t0) : Math.floor(t0);
    for (; up ? k <= t : k >= t; k += up ? 1 : -1) { const a = t === t0 ? 0 : (k - t0) / (t - t0), v = m + (t - t0) * a * (p0 + 0.5 * a * (p - p0)); if (k >= 0 && k <= n && v > M[k]) M[k] = v; }
    m += (t - t0) * 0.5 * (p0 + p); t0 = t; p0 = p;
  }
  return M;
};
const pulse = (A, T) => (i) => { const u = (i % 400) / T; return u < 1 ? A * Math.sin(Math.PI * u) ** 2 : 0; }, tone = (A) => (i) => A * Math.sin(2 * Math.PI * i / 100);
for (const [name, f, d] of [['soft tone', tone(300), 60.4], ['40 kPa pulse, 0.6 m', pulse(4e4, 140), 43], ['40 kPa pulse, 2.2 m', pulse(4e4, 140), 158.3], ['90 kPa pulse, 2.2 m', pulse(9e4, 140), 158.3], ['30 kPa tone, 1 m', tone(3e4), 71.7]]) {
  const n = 1600, y = run(f, n, d), M = exact(f, n, d); let e = 0, r = 0, inE = 0, outE = 0, inI = 0, outI = 0, hi = 0, lo = 0;
  // the reading is the mean over one sample; compare it with the exact integral over the same interval (shifted by the half sample the line corrects)
  for (let k = 600; k < 1500; k++) { const w = 0.5 * (M[k + 1] - M[k - 1]); e += (y[k] - w) ** 2; r += w * w; }
  for (let k = 0; k < 400; k++) { const p = f(800 + k), q = y[800 + k]; inE += p * p; outE += q * q; inI += p; outI += q; hi = Math.max(hi, q); lo = Math.min(lo, q); }
  const A = Math.max(...Array.from({ length: 400 }, (_, i) => f(i))), B = Math.min(...Array.from({ length: 400 }, (_, i) => f(i)));
  assert.ok(Math.sqrt(e / r) < 0.12, [name, 'differs from the exact wave by', Math.sqrt(e / r)]);
  assert.ok(hi <= A * 1.0001 + 1e-6 && lo >= B * 1.0001 - 1e-6 && outE <= inE * 1.0001, name + ': never louder than what went in');
  if (inI > 1) assert.ok(Math.abs(outI / inI - 1) < 0.01, [name, 'keeps the gas it carries', outI / inI]);
  const slope = (g) => { let s = 0; for (let k = 801; k < 1200; k++) s = Math.max(s, g(k) - g(k - 1)); return s; };
  console.log('PASS', name.padEnd(22), 'error', (100 * Math.sqrt(e / r)).toFixed(1) + '%', ' steepest rise x' + (slope((k) => y[k]) / slope(f)).toFixed(1), ' energy kept', (100 * outE / inE).toFixed(0) + '%');
}
// a shock formed in the pipe is as sharp as the sample rate allows; a quiet wave is only delayed
{ const y = run(pulse(9e4, 140), 1600, 158.3); let s = 0; for (let k = 801; k < 1200; k++) s = Math.max(s, y[k] - y[k - 1]); assert.ok(s > 3e4, 'no shock: ' + s); }
{ const d = 43.37, y = run((i) => Math.sin(i / 9), 900, d); for (let k = 300; k < 900; k++) assert.ok(Math.abs(y[k] - Math.sin((k - d) / 9)) < 2e-3, [k, y[k]]); }
console.log('PASS shock front and plain delay');
