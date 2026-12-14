import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { buildSpec } from '../src/sim/carspec.js';
import { MECH } from '../src/game/enginesound/mechpresets.js';
import { mechWorkletMain } from '../src/game/enginesound/mech.js';
import { audioPeakTorque,engineAudioLoad,checkReplayLoad,recordedReplayLoad,readReplayLoad,replayLoadAt,writeReplayStore } from '../src/game/enginesound/replay-source.js';

const sr=24000, DSP=mechWorkletMain(), actual=new DSP(sr), legacy=new DSP(sr);
const w=new World(buildSpec('F','RWD',null,'R2_ROTARY','KAZE_GT'));
w.quickStart();
const c=w.car, peak=audioPeakTorque(c.spec);
c.auto=false;
c.input.throttle=.65;
for(const e of [actual,legacy]) e.setPreset({...MECH.R2_ROTARY(),redline:c.spec.redline});
const stored=[],poses=[],x=[],cmds=[];
let next=0;
for(let k=1;k<=375;k++){
  w.step();
  const load=engineAudioLoad(c.engineT,peak);
  assert.ok(c.rpm>5500 && load>.45 && load<.5 && c.throttleEff===.65);
  const common={rpm:c.rpm,thr:c.throttleEff,cut:+c.limiterCut,boost:c.boost};
  if((k-1)/1000>=next) {
    stored.push(load);poses.push(0,0,0,0,0,0,1,0);x.push(c.rpm,c.throttleEff,c.speed,0);cmds.push(common);
    next+=1/30;
  }
  for(let i=0;i<sr/1000;i++){
    actual.tick({...common,load});
    legacy.tick({...common,load:engineAudioLoad(c.throttleEff*peak,peak)});
  }
}
const g=new Float32Array(poses),f=new Float32Array(x), key=c.spec.code;
const track=recordedReplayLoad(stored,key,g,f);
const replay=new DSP(sr); replay.setPreset({...MECH.R2_ROTARY(),redline:c.spec.redline});
for(let i=0;i<cmds.length-1;i++) for(let j=0;j<sr/30;j++) {
  const mix=j/(sr/30);
  const blend=(a,b)=>a+(b-a)*mix;
  const [a,b]=[cmds[i],cmds[i+1]];
  replay.tick({rpm:blend(a.rpm,b.rpm),thr:blend(a.thr,b.thr),cut:a.cut,boost:blend(a.boost,b.boost),load:replayLoadAt(track,i,mix)});
}
assert.equal(actual.ssvO,0);assert.equal(replay.ssvO,0);
assert.ok(legacy.ssvO>.88);
assert.equal(actual.bad+legacy.bad+replay.bad,0);
console.log('PASS legal .65-pedal flying start: live/replay secondary runner stays shut, legacy falsely opens',legacy.ssvO.toFixed(6));

const encode=a=>Buffer.from(a.buffer).toString('base64');
const decode=s=>new Float32Array(Uint8Array.from(Buffer.from(s,'base64')).buffer);
assert.deepEqual(readReplayLoad({key,data:encode(track.samples)},key,g,f,decode),track);
assert.equal(checkReplayLoad(track,'stale',g,f),null);
assert.equal(checkReplayLoad(track,key,g,new Float32Array(f.length-4)),null);
assert.equal(replayLoadAt(null,0,0),null);
assert.equal(replayLoadAt(track,track.samples.length-1,0),null);
assert.equal(replayLoadAt(track,0,1.01),null);
assert.equal(replayLoadAt(track,0,0),Math.fround(stored[0]));
const m=replayLoadAt(track,0,.25);
assert.equal(m,track.samples[0]+(track.samples[1]-track.samples[0])*.25);
for(const invalid of [NaN,Infinity,-.001,1.001]) {
 const samples=track.samples.slice();samples[1]=invalid;
 assert.equal(checkReplayLoad({key,samples},key,g,f),null);
}
assert.equal(engineAudioLoad(-200,300),0);
assert.equal(engineAudioLoad(400,300),1);
assert.equal(engineAudioLoad(Infinity,300),0);
assert.equal(engineAudioLoad(200,0),.5);
assert.equal(readReplayLoad({key,data:'*'.repeat(encode(track.samples).length)},key,g,f,()=>{throw Error('invalid');}),null);

const a={ghost:'G',xr:'X',xl1:{data:'load',savedAt:1},xc1:{data:'cut',savedAt:1}};
const b={ghost:'g',xr:'x',xb1:{data:'boost',savedAt:2},xl1:{data:'load',savedAt:2}};
let attempts=0,got;
writeReplayStore({setItem(_key,txt){if(++attempts<3)throw new DOMException('quota','QuotaExceededError');got=JSON.parse(txt);}},'game',{bests:{a,b},settings:{foo:'bar'}},b);
assert.equal(attempts,3);
assert.deepEqual(got,{bests:{a:{ghost:'G',xr:'X'},b:{ghost:'g',xr:'x'}},settings:{foo:'bar'}});
assert.equal(a.xl1,undefined);assert.equal(b.xl1,undefined);
console.log('PASS Float32 load alignment/interpolation, legacy null fallback, invalid-optional handling and three-attempt storage');
