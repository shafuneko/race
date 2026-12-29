// The two gas laws every pulse of the mechanism sound starts from, checked against their exact solutions:
//   valve flow = isentropic nozzle with a sonic throat;  closed chamber = adiabatic p V^1.4, no drift per revolution
// and the start of the simulation: no chamber may leave its physical range from any crank position.
//   node test/mech-gas-laws.mjs
import assert from 'node:assert/strict';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
import { MECH } from '../src/game/enginesound/mechpresets.js';
import { ENGINES } from '../src/sim/engines.js';

const src = mechWorkletMain.toString();
assert.equal(src.split('return EngineDSP;').length, 2);
const { EngineDSP, flow, gas, pres, temp, valveWork, stageValves, exhaustValveU, intakeValveM } =
  new Function('return (' + src.replace('return EngineDSP;', 'return {EngineDSP,flow,gas,pres,temp,valveWork,stageValves,exhaustValveU,intakeValveM};') + ')();')();
const R = 287, G = 1.4, CD = 0.62;
const exact = (pu, pd, Tu) => {   // kg/s per m^2
  const r = Math.max(pd / pu, (2 / (G + 1)) ** (G / (G - 1)));
  return pu / Math.sqrt(R * Tu) * Math.sqrt(2 * G / (G - 1) * (r ** (2 / G) - r ** ((G + 1) / G)));
};

// ---- valve flow, both directions, through all three solvers
const A = 1e-4, sr = 48000, dt = 1 / sr, big = 1000;   // big chamber: its state does not move during the step
let worst = 0;
const near = (got, want, what) => { const e = Math.abs(got / want - 1); worst = Math.max(worst, e); assert.ok(e < 1e-3, [what, got, want]); };   // cv is rounded to 718 (R / 0.4 = 717.5): 0.035 % of the flow
for (const r of [0.999, 0.98, 0.9, 0.8, 0.7, 0.6, 0.5283, 0.5, 0.3, 0.1]) for (const [pu, Tc, Tp] of [[5e5, 1800, 900], [1.2e5, 400, 1100]]) {
  const pd = r * pu, w = valveWork(1);
  const solve = (fn, intake, pc, base) => {
    const cy = { g: gas(big, pc, Tc), Aex: A, aIn: A };
    Object.assign(w, { base, T: Tp, sr, dt }); stageValves(w, [cy], intake); fn(0, w, true);
    return (intake ? cy.dmi : cy.dm) * sr / (CD * A);
  };
  near(solve(exhaustValveU, false, pu, pd), exact(pu, pd, Tc), 'exhaust out');
  near(-solve(exhaustValveU, false, pd, pu), exact(pu, pd, Tp), 'exhaust back');
  near(solve(intakeValveM, true, pd, pu), exact(pu, pd, Tp), 'intake in');
  near(-solve(intakeValveM, true, pu, pd), exact(pu, pd, Tc), 'intake back');
  near(flow(gas(big, pu, Tc), null, A, dt, null, { p: pd, T: Tp }) * sr / (CD * A), exact(pu, pd, Tc), 'plain orifice');
}
console.log('PASS valve flow against the isentropic nozzle, worst error', (worst * 100).toFixed(4) + '%');

// ---- a sealed, unfired, uncooled engine only compresses and expands: p V^1.4 must stay put
for (const [rate, rpm] of [[48000, 9000], [24000, 9000]]) {
  const d = new EngineDSP(rate);
  d.setPreset({ ...MECH.I4_NA(), exValveArea: 0, inValveArea: 0, wallLoss: 0, redline: 9000, idle: 1300 });
  const k0 = d.cyl.map(({ g }) => pres(g) * g.V ** G); let drift = 0;
  for (let i = 0; i < rate; i++) { d.tick({ rpm, load: 1, thr: 1, cut: 1, boost: 0, coastRelease: 0 }); d.cyl.forEach(({ g }, c) => { drift = Math.max(drift, Math.abs(pres(g) * g.V ** G / k0[c] - 1)); }); }
  assert.ok(drift < 5e-3, [rate, drift]);
  console.log('PASS sealed cylinder,', rpm / 60, 'revolutions at', rate, 'Hz: p V^1.4 within', (drift * 100).toFixed(3) + '%');
}

// ---- start of the simulation from any crank position, and a preset change on the running engine
for (const [key, make] of Object.entries(MECH)) {
  const E = Object.values(ENGINES).find((e) => e.sound === key) ?? { idle: 1000, redline: 7000 }, P = { ...make(), redline: E.redline, idle: E.idle, levelMax: 24 };
  for (const start of [0, 0.123, 0.5, 0.77]) {
    const d = new EngineDSP(24000); d.theta = start * P.cycle; d.setPreset(P); let peak = 0;
    for (let i = 0; i < 3600; i++) {
      if (i === 2400) d.setPreset(P);
      d.tick({ rpm: E.idle, load: 0.08, thr: 0.02, cut: 0, boost: 0, coastRelease: 0 });
      peak = Math.max(peak, Math.abs(d.out[0]), Math.abs(d.out[1]));
      for (const { g } of d.cyl) { const T = temp(g), p = pres(g); assert.ok(g.m > 1e-6 && T > 150 && T < 5000 && p > 0 && p < 2.5e7, [key, start, i, g.m, T, p]); }
    }
    assert.ok(peak < 1.5 && !d.bad, [key, start, peak]);
  }
}
console.log('PASS', Object.keys(MECH).length, 'engines start inside the physical range from every crank position');
