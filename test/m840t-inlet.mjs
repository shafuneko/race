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
  let inlet2 = 0, tail2 = 0, maxReturn = 0, maxWave = 0, isg2 = 0, bad = 0;
  for (let i = 0; i < sr; i++) {
    const t = i / sr, on = t < 0.7;
    const thr = on ? 0.98 : 0.02, boost = on ? 0.94 : 0.94 * Math.exp(-(t - .7) / .30);
    dsp.tick({ rpm: 4800, thr, load: thr, boost, cut: 0 });
    if (on) {
      if (t > .25) {
        assert.equal(dsp.tc.bov, 0, 'electric bypass stays closed at full throttle');
        isg2 += dsp.isgOut ** 2;
      }
      continue;
    }
    const values = [dsp.out[0], dsp.out[1], dsp.dryOut, dsp.inletOut, dsp.isgOut];
    bad += values.some(x => !Number.isFinite(x)) ? 1 : 0;
    inlet2 += dsp.inletOut ** 2; tail2 += dsp.out[0] ** 2 + dsp.out[1] ** 2;
    maxReturn = Math.max(maxReturn, dsp.tc.reliefAir);
    maxWave = Math.max(maxWave, Math.abs(dsp.tc.pathPressure));
  }
  assert.equal(bad, 0);
  assert.equal(dsp.bad, 0);
  assert.ok(isg2 > 1e-3, 'the separate ISG pressure is audible at boost, before the blow-off event');
  dsp.setPreset(MECH.I4_TURBO());
  for (let i = 0; i < 32; i++) dsp.tick({rpm: 4800, thr: .98, load: .98, boost: .9, cut: 0});
  assert.equal(dsp.isgOut, 0, 'engine switch must not leak previous M840T pressure into S15');
  return { inlet2, tail2, maxReturn, maxWave };
}
for (const sr of [24000, 48000]) {
  const prior = audition(sr, false), fixed = audition(sr, true);
  assert.equal(prior.inlet2, 0);
  assert.equal(fixed.maxReturn, prior.maxReturn, 'acoustic reroute must not alter the boost/relief dynamics');
  assert.ok(Math.abs(fixed.tail2-prior.tail2) < prior.tail2 * 1e-7, 'the isolated outlet observation must not materially affect the exhaust');
  assert.ok(fixed.inlet2 > 1e-10, 'returned air must radiate from the intake');
  assert.ok(fixed.maxWave > 0 && fixed.maxWave <= 5066.25, 'bounded acoustic pressure');
  console.log(sr, 'Hz; returned-flow radiation', Math.sqrt(fixed.inlet2 / (sr * 0.30)), 'RMS');
}
