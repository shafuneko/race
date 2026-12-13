// The compressor source should radiate from the snorkel through the intake duct,
// not bypass its geometry. Input history and noise seed match across variants.
import assert from 'node:assert/strict';
import {mechWorkletMain} from '../src/game/enginesound/mech.js';
import {MECH} from '../src/game/enginesound/mechpresets.js';

function trace(sr, {relief=false, long=false, off=false} = {}) {
  const Engine = new Function('return ('+mechWorkletMain.toString()+')();')();
  const dsp = new Engine(sr), preset = MECH.I4_TURBO(relief ? 'factory-recirculating' : undefined);
  if (long) { preset.itopo.pipes.tb.L *= 1.6; preset.itopo.pipes.ab.d *= 1.5; }
  if (off) preset.surgeSourceScale = 0;
  dsp.setPreset(preset);
  const n = Math.round(sr*.23), signed = new Float32Array(n), pressure = new Float32Array(n), snorkel = new Float32Array(n);
  let reverse=0, wave=0, valve=0, peak=0;
  const t=.6, before=Math.round(sr*t);
  for (let i=0; i<before+n; i++) {
    const on=i<before, throttle=on?.98:.02, b=on?1:Math.exp(-(i-before)/sr/.30);
    dsp.tick({rpm:4800,thr:throttle,load:throttle,boost:b,cut:0});
    if(i<before)continue;
    const k=i-before, tc=dsp.tc;
    signed[k]=tc.phi; pressure[k]=tc.psi; snorkel[k]=dsp.inletProbe.u;
    reverse += tc.phi<0;
    wave=Math.max(wave,Math.abs(tc.surgePa)); valve=Math.max(valve,tc.reliefAir);
    assert(Number.isFinite(dsp.dryOut) && Number.isFinite(dsp.inletOut));
    peak=Math.max(peak,Math.abs(dsp.dryOut + dsp.inletOut));
  }
  assert(peak<.6, 'transient dry peak exceeds margin');
  return { signed,pressure,snorkel,reverse,wave,valve };
}
const delta = (a,b) => Math.sqrt(a.reduce((s,x,j)=>s+(x-b[j])**2,0)/a.length);
for(const sr of [48000,24000]){
  const closed=trace(sr), bypass=trace(sr,{relief:true}), off=trace(sr,{off:true});
  const different=trace(sr,{long:true}), differentOff=trace(sr,{long:true,off:true});
  assert(closed.wave <= 101325 * .05);
  assert(closed.reverse>0 && closed.pressure.some(x=>x>.4) && closed.wave>0 && closed.valve===0);
  assert.equal(bypass.reverse,0);
  assert(bypass.wave > 0 && bypass.wave <= 101325 * .05, "returned flow radiates within linear pressure limit");
  assert(bypass.valve>0);
  assert.deepEqual(closed.signed,off.signed);
  assert.deepEqual(closed.pressure,off.pressure);
  const short=delta(closed.snorkel,off.snorkel), longer=delta(different.snorkel,differentOff.snorkel);
  assert(short>1e-5 && Math.abs(short-longer)>1e-5);
  console.log(sr, 'Hz: reversing samples',closed.reverse,'vs',bypass.reverse,'; isolated flow RMS',short,longer);
}
