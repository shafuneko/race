import assert from 'node:assert/strict';
import { CarAudio } from '../src/game/audio.js';

function controls(car) {
  const calls = {};
  const param = key => ({setTargetAtTime(...args) { calls[key] = args; }});
  const noop = { setTargetAtTime() {} };
  const silent = Object.fromEntries(['frequency', 'gain','delayTime','pan'].map(k=>[k,noop]));
  const a = new Proxy({
    ctx: { currentTime: 9, state: 'running' }, _driveAudio: true, _setDrive() {}, ext:1,
    whOsc:{frequency:param('mesh')}, whBP:{frequency:param('band')},
    whGain:{gain:param('level')}, eOsc:{frequency:param('engine')},
  }, { get: (o,k) => k==='sim' ? undefined : (k in o ? o[k] : silent) });
  CarAudio.prototype.update.call(a, car, false);
  return calls;
}
const core={rpm:4000,engineT:160,throttleEff:.75,speed:4,gear:1,spec:{wheelRadius:.33},wheels:[]};
const ratio=15, shaftHz=(w,r)=>Math.abs(w)*Math.abs(r)/Math.PI/2*19;
const live={...core,gearRatio:()=>ratio,inputShaft:()=>50};
const v=controls(live), before=controls({...live,inputShaft:undefined});
assert.deepEqual(v.mesh,[shaftHz(50,ratio),9,.03]);
assert.deepEqual(v.band,v.mesh);
assert.deepEqual(v.level,before.level);
assert.notEqual(v.mesh[0],before.mesh[0]);
assert.deepEqual(v.engine,before.engine);
assert.equal(v.engine[0],4000/120);
assert.deepEqual(controls({...live,rpm:1200}).mesh,v.mesh,'crank RPM does not own the gearbox');
assert.deepEqual(controls({...live,speed:50}).mesh,v.mesh,'road speed does not own the gearbox');
assert.deepEqual(controls({...live,inputShaft:()=>-50}).mesh,v.mesh);
assert.deepEqual(controls({...live,gear:2,gearRatio:()=>9}).mesh,[shaftHz(50,9),9,.03]);
assert.deepEqual(controls({...live,inputShaft:()=>1e9}).mesh,[20000,9,.03]);
const zero=controls({...live,gear:0,gearRatio:()=>0});
assert.deepEqual(zero.mesh,[30,9,.03]);assert.deepEqual(zero.band,[200,9,.03]);assert.equal(zero.level[0],0);
assert.equal(controls({...live,gear:-1,gearRatio:()=>-12}).level[0],0);
assert.deepEqual(controls({...live,inputShaft:()=>NaN}),before,'nonfinite shaft only: previous fallback');
const replay={...core,gear:undefined};
const rp=controls(replay);
const replayF=core.speed/core.spec.wheelRadius*10/Math.PI/2*19;
assert.deepEqual(rp.mesh,[replayF,9,.03]);assert.equal(rp.level[0],0);
console.log('PASS gearbox shaft route, exact replay/gain/engine isolation, shift smoothing, neutral/reverse and fallback');
