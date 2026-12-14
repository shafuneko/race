import assert from 'node:assert/strict';
import { checkReplayBoost, recordedReplayBoost, readReplayBoost, replayBoostAt, writeReplayStore } from '../src/game/enginesound/replay-source.js';
import { CarAudio } from '../src/game/audio.js';
import { buildSpec, layoutCode } from '../src/sim/carspec.js';

const key=layoutCode('F','RWD','I6_NA','NIS_S15');
const legacyKey=layoutCode('F','RWD','I6_NA','MCL_720S');
assert.notEqual(key,legacyKey);
const n=5, pose=new Float32Array(n*8), tele=new Float32Array(n*4);
const chosen=[.85,.761,.681,.609,0];
const history=recordedReplayBoost(chosen,key,pose,tele);
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength).toString('base64');
const decode=x=>{const b=Buffer.from(x,'base64');return new Float32Array(Uint8Array.from(b).buffer);};
const sidecar={key,data:bytes(history.samples)};
const restarted=readReplayBoost(sidecar,key,pose,tele,decode);
assert.deepEqual(restarted,history);
assert.equal(checkReplayBoost(history,legacyKey,pose,tele),null);
assert.equal(readReplayBoost({...sidecar,key:legacyKey},key,pose,tele,decode),null);
assert.equal(readReplayBoost({...sidecar,data:sidecar.data.slice(0,-4)},key,pose,tele,decode),null);
assert.equal(readReplayBoost(sidecar,key,pose,tele,()=>{throw new Error('bad optional bytes')}),null);
assert.equal(readReplayBoost(null,key,pose,tele,decode),null);
assert.equal(recordedReplayBoost([0,NaN,0,0,1],key,pose,tele),null);
assert.equal(recordedReplayBoost([0,2,0,0,1],key,pose,tele),null);
assert.equal(recordedReplayBoost(chosen,key,new Float32Array(6*8),tele),null);
assert.equal(recordedReplayBoost(chosen,key,pose,new Float32Array(6*4)),null);
assert.equal(recordedReplayBoost(null,key,pose,tele),null);
assert.equal(replayBoostAt(history,n-1,0,true,0),0,'no valid interpolation pair');
assert.equal(replayBoostAt({samples:[]},0,0,true,.2),.2);
assert.equal(replayBoostAt({},0,0,true,.2),.2);
assert.equal(replayBoostAt(null,0,0,true,.63),.63,'legacy throttle proxy');
assert.equal(replayBoostAt(null,0,0,true,0),0,'legacy lift preserved exactly');
assert.equal(replayBoostAt(history,0,0,false,.7),0,'NA ignores sidecar');
assert.ok(Math.abs(replayBoostAt(history,1,.5,true,0)-.721)<1e-6);

// Source controls are independent of the listener, even when TV is gone
// but the last Doppler observation is still decaying in a direct view.
function play(boost, mech, view) {
  const a=new CarAudio(), source={};
  const param=()=>({setTargetAtTime(){},setValueAtTime(){}});
  const node=()=>({frequency:param(),gain:param(),pan:param(),delayTime:param()});
  a.ctx={state:'running',currentTime:1};a.sim={};a.mech=mech;a._driveAudio=true;
  a.P=n=>({...param(),setTargetAtTime:(v)=>{source[n]=v;}});
  a.setEngine=()=>{};a._watchdog=()=>{};a._tvMode=tv=>{source.tv=tv??null;};
  const tv={delay:.1},doppler=1.2;
  a.ext=view==='onboard'?.25:1;
  a.listen={...(view==='live'?{}:{doppler}),...(view==='tv'?{tv}:{})};
  for(const name of ['exLP','exG','dryG','cabin','camLP','simGain','eOsc','eOsc2','eSub','iAM','eLP','eGain','whOsc','whBP','whGain','iBP','iGain','sqGain','scrGain','scrBP','sqBP','sqBP2','rdGain','rdLP','cbOsc','cbGain','grGain','wGain','refDelay','refGain','refPan','whoGain','whoBP','whoPan','tunGain','scGain','wLP']) a[name]=node();
  a._setDrive=()=>{};
  const spec=buildSpec('F','RWD',null,'I6_NA','NIS_S15');
  a.update({spec,rpm:5800,throttleEff:0,engineT:0,speed:50,gear:3,wheels:[],boost,replayLoad:.68},false);
  return [source.rpm,source.load,source.boost,source.tv,source.ext];
}
for(let i=0;i<n-1;i++){
  const input=history.samples[i], playback=replayBoostAt(restarted,i,0,true,0);
  assert.deepEqual(play(input,true,'live'),[5800,.68,input,null,1]);
  assert.deepEqual(play(playback,true,'tv'),[5800,.68,input,{delay:.1},1]);
  assert.deepEqual(play(playback,true,'chase'),[5800,.68,input,null,1]);
  assert.deepEqual(play(playback,true,'onboard'),[5800,.68,input,null,.25]);
  // Classic / unavailable mechanism retains the old pitch behavior.
  assert.deepEqual(play(playback,false,'tv'),[6960,.68,input,null,1]);
  assert.deepEqual(play(playback,false,'chase'),[6960,.68,input,null,1]);
}

const previous={time:90,xr:'retain these legacy bytes',xb1:{sentinel:true}};
const saved={time:60,ghost:bytes(pose),xr:bytes(tele),xb1:sidecar};
const store={bests:{previous,[key]:saved},other:{keep:true}};
const written=[];
const normal={setItem:(k,s)=>written.push({k,s})};
writeReplayStore(normal,'test',store,saved);
assert.equal(JSON.parse(written[0].s).bests[key].xb1.data,sidecar.data);
assert.equal(JSON.parse(written[0].s).bests[key].xr,bytes(tele));
let calls=0;
const quota={setItem(k,s){if(++calls===1) throw new DOMException('full','QuotaExceededError'); written.push({k,s});}};
writeReplayStore(quota,'test',store,saved);
const fitted=JSON.parse(written.at(-1).s);
assert.equal(calls,2);
assert.equal(fitted.bests[key].xr,bytes(tele));
assert.equal(fitted.bests[key].ghost,bytes(pose));
assert.equal(fitted.bests[key].xb1,undefined);
assert.deepEqual(fitted.bests.previous,previous);
assert.deepEqual(fitted.other,store.other);
const unrelated={...saved,xb1:sidecar};
assert.throws(()=>writeReplayStore({setItem(){throw new DOMException('denied','SecurityError');}},'test',store,unrelated),{name:'SecurityError'});
assert.equal(unrelated.xb1,sidecar);
console.log('PASS turbo replay sidecar: real CarAudio inputs, format/NA/stale alignment, old fallback, quota-safe retention');

// Previously accepted optional data must not prevent a new NA lap or an
// ordinary preferences save which would fit with just the legacy bytes.
const historyOld={time:90,ghost:'old ghost',xr:'old rows',xb1:{data:'0123456789'.repeat(10), savedAt:1}};
const historyNew={time:80,ghost:'new ghost',xr:'new rows',xb1:{data:'abcdef'.repeat(9), savedAt:2}};
const laterNA={time:70,ghost:'non turbo '+ 'g'.repeat(130),xr:'unchanged NA xr'};
const mandatory=JSON.stringify({bests:{historyOld:{time:90,ghost:'old ghost',xr:'old rows'},historyNew,laterNA},settings:{camera:5}});
let disk='', calls2=0;
const finiteStorage={
 setItem(_k,s) {
  calls2++;
  if(s.length>mandatory.length) throw new DOMException('full','QuotaExceededError');
  disk=s;
 }
};
const later={bests:{historyOld,historyNew},settings:{camera:5}};
writeReplayStore(finiteStorage,'test',later); // both tracks fit at first
assert.ok(historyOld.xb1 && historyNew.xb1 && disk.includes('0123456789'));
later.bests.laterNA=laterNA;
writeReplayStore(finiteStorage,'test',later); // no new sidecar parameter
assert.equal(calls2,3);
assert.equal(disk,mandatory);
assert.equal(historyOld.xb1,undefined);
assert.ok(historyNew.xb1);
assert.deepEqual(JSON.parse(disk).bests.laterNA,laterNA);
const fittedDisk=disk, previousOpt=historyNew.xb1;
later.settings={camera:5,notes:'x'.repeat(500)};
assert.throws(()=>writeReplayStore(finiteStorage,'test',later),{name:'QuotaExceededError'});
assert.equal(disk,fittedDisk,'cannot persist the mandatory payload under this limit');
assert.equal(historyNew.xb1,previousOpt,'no sidecars are removed in memory on failure');
let attempts=0;
assert.throws(()=>writeReplayStore({setItem(){if(++attempts===1)throw new DOMException('full','QuotaExceededError');throw new DOMException('fail','SecurityError');}},'test',later),
  {name:'SecurityError'});
assert.equal(attempts,2);
assert.equal(historyNew.xb1,previousOpt);
console.log('PASS later ordinary/NA quota preserves mandatory bytes, with bounded optional eviction and rollback');

const large={bests:{}}, required={bests:{}};
for(let i=0;i<12;i++){
  const core={time:i+60,ghost:'g'+i,xr:'x'+i};
  required.bests[i]=core;
  large.bests[i]={...core,xb1:{savedAt:i,data:'x'.repeat(128)}};
}
const limit=JSON.stringify(required).length;
let tries=0,durable;
writeReplayStore({setItem(_k,s){tries++;if(s.length>limit)throw new DOMException('full','QuotaExceededError');durable=s;}},
  'test',large);
assert.equal(tries,3,'never increase synchronous retry count with the number of saved laps');
assert.deepEqual(JSON.parse(durable),required);
assert.deepEqual(large,required);
console.log('PASS storage attempts capped at three without dropping any mandatory record');
