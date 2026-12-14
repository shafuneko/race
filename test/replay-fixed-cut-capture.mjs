import assert from 'node:assert/strict';
import {captureCutTransition, captureReplayCutStep, engineAudioCut, engineCutFlags, makeReplayCutOutput} from '../src/game/enginesound/replay-cut.js';
import {recordedReplayCuts, readReplayCuts, checkReplayCuts} from '../src/game/enginesound/replay-source.js';
import {remainingShiftCut} from '../src/game/enginesound/live-cut.js';
const DT=.001, rate=30, n=31, pose=new Float32Array(n*8), x=new Float32Array(n*4), key='wangan:MCL_720S';
const mark=ms=>ms/1000;
const mk=(a,b)=>new Float32Array([mark(a),mark(b)]);
const eq=(v,w)=>assert.deepEqual(Array.from(v),Array.from(w));
const clip=(t)=>recordedReplayCuts(t,key,pose,x,rate)?.events;
assert.equal(remainingShiftCut(.08,.08,DT),.044);
// Genuine app samples the left fixed-step boundary before all those mechanics
// and the right afterward. Auto starts within tick 211; target gear advances
// at tick 255. A display that next samples at .300 sees neither edge.
const run=(how,limOn,limOff)=>{
 const tape=[], coarse=[];
 for(let m=0;m<700;m++){
  // The automatic command is initiated inside its first physics tick.
  const beforeShift=m>=211&&m<255&&!(how==='auto'&&m===211);
  const afterShift=m>=211&&m<254;
  const beforeLim=limOn!=null&&m>limOn&&m<=limOff,afterLim=limOn!=null&&m>=limOn&&m<limOff;
  captureReplayCutStep(tape,mark(m),mark(m+1),(beforeShift?2:0)|(beforeLim?1:0),(afterShift?2:0)|(afterLim?1:0),true);
  if((m+1)%100===0)captureCutTransition(coarse,mark(m+1),+(afterShift||afterLim));
 }
 return {tape,coarse};
};
for(const how of ['manual','auto']){
 const z=run(how);assert.equal(clip(z.coarse),undefined);eq(clip(z.tape),mk(211,255));
}
// Limiter is an in-step decision. If it ends during shift, no artificial gap.
eq(clip(run('auto',205,249).tape),mk(205,255));
eq(clip(run('auto',240,284).tape),mk(211,284));
eq(clip(run('auto',211,255).tape),mk(211,255));
eq(clip(run('auto',255,286).tape),mk(211,286));
const seam=[];captureReplayCutStep(seam,.041,.042,0,2,false);eq(seam,[.042]);
captureReplayCutStep(seam,.042,.043,2,0,false);eq(seam,[.042,.043]);
// New lap captures the source already high at t=0; old clip's terminal high
// stays owned by that old token and is not appended to the new one.
const newLap=[];captureCutTransition(newLap,0,1);
captureReplayCutStep(newLap,0,.001,2,0,true);eq(clip(newLap),new Float32Array([0,.001]));
const oldLap=[];captureReplayCutStep(oldLap,.949,.950,2,2,true);
captureReplayCutStep(oldLap,.950,.951,2,0,true);
eq(clip(oldLap),new Float32Array([.949,.951]));
const format=clip(run('auto').tape);
const data=Buffer.from(new Uint8Array(format.buffer)).toString('base64');
const decode=s=>{const b=Uint8Array.from(Buffer.from(s,'base64'));return new Float32Array(b.buffer)};
eq(readReplayCuts({key,data},key,pose,x,rate,decode).events,format);
assert.equal(readReplayCuts(undefined,key,pose,x,rate),null);
assert.equal(readReplayCuts({key:'other',data},key,pose,x,rate),null);
assert.equal(checkReplayCuts({key,events:new Float32Array([.31,.3])},key,pose,x,rate),null);
assert.equal(engineAudioCut({limiterCut:true,shiftTarget:0,gear:1}),1);
assert.equal(engineCutFlags({limiterCut:true,shiftTimer:.02,shiftTarget:3,gear:2}),3);
for(const sr of [44100,48000]){
 const events=[],Q=128/sr;
 const p={setValueAtTime(v,t){events.push([v,t]);},cancelScheduledValues(t){for(let i=events.length-1;i>=0;i--)if(events[i][1]>=t)events.splice(i,1);}};
 const clock=makeReplayCutOutput();
 for(let q=0;q<=.6;q+=.1)clock.apply(p,{time:q,events:format,loop:0},10+q);
 const on=events.find(e=>e[0]===1),off=events.find(e=>e[0]===0&&e[1]>on[1]);
 assert.ok(Math.abs((off[1]-on[1])-.044)<1e-7);
 assert.ok(Math.abs((Math.ceil(off[1]/Q)-Math.ceil(on[1]/Q))*Q-.044)<Q+1e-12);
 clock.stop(10.61);assert.deepEqual(events.at(-1),[0,10.61]);
 clock.apply(p,{time:0,events:format,loop:1},12);
 clock.apply(p,{time:.23,events:format,loop:1},12.23);
 clock.apply(p,{time:.08,events:format,loop:1},12.24); // backward seek on same tape
 assert.deepEqual(events.at(-1),[0,12.24]);
}
console.log('PASS physics tape endpoints, real-model 44ms width, limiter OR, reset/lap seams, old binary codec, 44.1/48 playback quantum, restart/seek');
