import assert from 'node:assert/strict';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
import { MECH } from '../src/game/enginesound/mechpresets.js';

function audition(sr, factory) {
  const p = MECH.V8_FLAT_TT();
  assert.equal(p.ov.bov, 'recirc');
  assert.equal(p.comp.inletBuild, 'factory-recirculating');
  if (!factory) { delete p.comp.inletBuild; delete p.comp.returnD; }
  const DSP = mechWorkletMain(), dsp = new DSP(sr);
  dsp.setPreset(p);
  let inlet2 = 0, tail2 = 0, maxReturn = 0, maxWave = 0, bad = 0;
  for (let i = 0; i < sr; i++) {
    const t = i / sr, on = t < 0.7;
    const thr = on ? 0.98 : 0.02, boost = on ? 0.94 : 0.94 * Math.exp(-(t - .7) / .30);
    dsp.tick({ rpm: 4800, thr, load: thr, boost, cut: 0 });
    if (on) continue;
    const values = [dsp.out[0], dsp.out[1], dsp.dryOut, dsp.inletOut];
    bad += values.some(x => !Number.isFinite(x)) ? 1 : 0;
    inlet2 += dsp.inletOut ** 2; tail2 += dsp.out[0] ** 2 + dsp.out[1] ** 2;
    maxReturn = Math.max(maxReturn, dsp.tc.reliefAir);
    maxWave = Math.max(maxWave, Math.abs(dsp.tc.pathPressure));
  }
  assert.equal(bad, 0);
  assert.equal(dsp.bad, 0);
  return { inlet2, tail2, maxReturn, maxWave };
}
for (const sr of [24000, 48000]) {
  const prior = audition(sr, false), fixed = audition(sr, true);
  assert.equal(prior.inlet2, 0);
  assert.equal(fixed.maxReturn, prior.maxReturn, 'acoustic reroute must not alter the boost/relief dynamics');
  assert.equal(fixed.tail2, prior.tail2, 'the isolated outlet observation must not affect the exhaust');
  assert.ok(fixed.inlet2 > 1e-10, 'returned air must radiate from the intake');
  assert.ok(fixed.maxWave > 0 && fixed.maxWave <= 5066.25, 'bounded acoustic pressure');
  console.log(sr, 'Hz; returned-flow radiation', Math.sqrt(fixed.inlet2 / (sr * 0.30)), 'RMS');
}
