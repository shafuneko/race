import assert from 'node:assert/strict';
import {captureCutTransition,engineAudioCut,makeReplayCutOutput} from '../src/game/enginesound/replay-cut.js';
const base={limiterCut:false,shiftTimer:0,shiftTarget:3,gear:3};
assert.equal(engineAudioCut(base),0);
assert.equal(engineAudioCut({...base,limiterCut:true}),1);
assert.equal(engineAudioCut({...base,shiftTimer:.02,shiftTarget:4}),1);
assert.equal(engineAudioCut({...base,shiftTimer:.02,shiftTarget:2}),0); // blip not an upshift
assert.equal(engineAudioCut({...base,shiftTimer:.02,shiftTarget:3}),0);
assert.equal(engineAudioCut({...base,shiftTimer:0,shiftTarget:4}),0);
const clock=[0, .001, .015, .050, .064, .14, .21, .22, .22];
const states=[0, 1, 0, 1, 0, 1, 0, 1, 0];
const clip=[];
clock.forEach((t,i)=>captureCutTransition(clip,t,states[i]));
assert.deepEqual(clip,[.001,.015,.05,.064,.14,.21]);
function fake() {
 const events=[];
 return {
  events,
  setValueAtTime(value,time) { events.push([value,time]); },
  cancelScheduledValues(t) {
    for(let i=events.length-1;i>=0;i--) if(events[i][1]>=t) events.splice(i,1);
  },
 };
}
for(const hz of [30,60]){
 const scheduler=makeReplayCutOutput(), p=fake(), track=new Float32Array(clip);
 for(let i=0;i<=hz*.4;i++) assert.equal(scheduler.apply(p,{events:track,time:i/hz},1+i/hz),true);
 assert.deepEqual(p.events.map(e=>[e[0],Number(e[1].toFixed(3))]),
  [[0,1],[1,1.001],[0,1.015],[1,1.05],[0,1.064],[1,1.14],[0,1.21]]);
}
const r=makeReplayCutOutput(), p=fake(), track=new Float32Array([.05,.15,.30,.43,.65,.69]);
const approx=()=>p.events.map(e=>[e[0],Number(e[1].toFixed(3))]);
r.apply(p,{events:track,time:0,loop:0},10);
r.apply(p,{events:track,time:.06,loop:0},10.06); // normal advance queues .15 off
r.apply(p,{events:track,time:.09,loop:0},10.4); // that off already rendered, picture still before it
r.apply(p,{events:track,time:.13,loop:0},10.7);
r.apply(p,{events:track,time:.2,loop:0},11);
assert.deepEqual(approx(),[[0,10],[1,10.05],[0,10.15],[0,10.4]]); // never emits old on twice
r.apply(p,{events:track,time:.31,loop:0},11.5); // held cut starts from actual picture
r.apply(p,{events:track,time:.37,loop:0},11.8);
assert.equal(approx().at(-1)[1],11.5); // no impending .43 queued on divergent media
r.apply(p,{events:track,time:.47,loop:0},12.1); // observed off
r.apply(p,{events:track,time:.52,loop:0},12.15);
r.apply(p,{events:track,time:.56,loop:0},12.19); // two steady clocks resume lookahead
assert.deepEqual(approx().slice(-3),[[1,11.5],[0,12.1],[1,12.28]]);
r.apply(p,{events:track,time:0,loop:1},12.20); // cancel old tail, replay from zero
assert.deepEqual(approx().slice(-2),[[0,12.2],[1,12.25]]);
r.stop(12.28); // stream was high, neutral even without a subsequent update
assert.deepEqual(approx().slice(-2),[[1,12.25],[0,12.28]]);
assert.equal(r.apply(p,null,12.29),false);
// Real frame cap: .05s accumulated clock difference permits a speculative
// ON, but its matching OFF is outside the horizon when rendering stalls.
for(const times of [[.34,.42,.63,.82],[.34]]) {
 const stalled=makeReplayCutOutput(), p=fake(), events=new Float32Array(times);
 for(const [time,t] of [[0,1],[.1,1.15],[.2,1.25],[.30,1.65],[.38,1.95],[.49,2.2],[.60,2.45]]) {
   stalled.apply(p,{events,time},t);
 }
 assert.deepEqual(p.events.map(([v,t])=>[v,+t.toFixed(3)]),[[0,1],[1,1.34],[0,1.65]]);
 if(times.length>1) {
   stalled.apply(p,{events,time:.66},2.65);
   stalled.apply(p,{events,time:.85},3.0);
   assert.deepEqual(p.events.slice(-2),[[1,2.65],[0,3.0]]);
 }
}
// Successful clock recovery does not unconsume a previously heard pulse
// if the same loop stalls again before the picture crosses its virtual end.
const twice=makeReplayCutOutput(), pt=fake(), et=new Float32Array([.34]);
for(const [time,t] of [[0,1],[.1,1.15],[.2,1.25],[.3,1.65],[.316,1.666],[.332,1.682],[.38,2.03],[.42,2.4]]) {
 twice.apply(pt,{events:et,time},t);
}
assert.deepEqual(pt.events.map(([v,t])=>[v,+t.toFixed(3)]),[[0,1],[1,1.34],[0,1.65],[0,2.03]]);
twice.apply(pt,{events:et,time:0},3); // backward seek is a new causal segment
twice.apply(pt,{events:et,time:.3},3.3);
assert.deepEqual(pt.events.slice(-2).map(([v,t])=>[v,+t.toFixed(3)]),[[0,3],[1,3.34]]);
twice.apply(pt,{events:et,time:0,loop:1},3.4); // legitimate next repetition
twice.apply(pt,{events:et,time:.3,loop:1},3.7);
assert.deepEqual(pt.events.slice(-2).map(([v,t])=>[v,+t.toFixed(3)]),[[0,3.4],[1,3.74]]);

const inCut=makeReplayCutOutput(), pin=fake(), ein=new Float32Array([.34,.42]);
for(const [time,t] of [[0,1],[.1,1.15],[.2,1.25],[.39,1.65],[.44,2]]) {
 inCut.apply(pin,{events:ein,time},t);
}
assert.deepEqual(pin.events.map(([v,t])=>[v,+t.toFixed(3)]),[[0,1],[1,1.34],[1,1.65],[0,2]]);

const suspended=makeReplayCutOutput(), ps=fake();
suspended.apply(ps,{events:track,time:0},2);
suspended.apply(ps,{events:track,time:0},2); // media and picture both suspended
suspended.apply(ps,{events:track,time:.03},2.03);
assert.deepEqual(ps.events.map(e=>e[0]),[0,1]); // no phantom reset
console.log('PASS logical audio commands, initial + between-frame 14ms cuts at 30/60 Hz, stalled-picture hold/recovery, loop, active-high exit and dual-clock suspend');

import {checkReplayCuts,recordedReplayCuts,readReplayCuts,writeReplayStore} from '../src/game/enginesound/replay-source.js';
const g=new Float32Array(12*8), x=new Float32Array(12*4);
const tape=recordedReplayCuts([.05,.064,.14,.21,.4,.5],'S15',g,x,30);
assert.deepEqual([...tape.events],[.05,.064,.14,.21].map(Math.fround));
const encode=a=>Buffer.from(a.buffer).toString('base64');
const decode=s=>new Float32Array(Uint8Array.from(Buffer.from(s,'base64')).buffer);
assert.deepEqual(readReplayCuts({key:'S15',data:encode(tape.events)},'S15',g,x,30,decode),tape);
assert.equal(checkReplayCuts(tape,'different-model',g,x,30),null);
assert.equal(checkReplayCuts(tape,'S15',new Float32Array(14*8),x,30),null);
for(const values of [[0,0],[.1,.08],[-1],[Infinity],[.70]]) {
 assert.equal(checkReplayCuts({key:'S15',events:new Float32Array(values)},'S15',g,x,30),null);
}
assert.equal(readReplayCuts(null,'S15',g,x,30,decode),null);
assert.equal(readReplayCuts({key:'S15',data:encode(tape.events)},'S15',g,x,30,()=>{throw new Error('bad base64');}),null);
const current={ghost:'g',xr:'x',xc1:{data:'new',savedAt:2}}, prior={ghost:'gg',xr:'xx',xb1:{data:'boost',savedAt:1}};
const store={bests:{current,prior},settings:{preserve:true}};
let attempts=0, successful;
writeReplayStore({setItem(_k,text){if(++attempts===1)throw new DOMException('quota','QuotaExceededError');successful=JSON.parse(text);}}, 'game',store,current);
assert.equal(attempts,2);
assert.deepEqual(successful.bests.current,{ghost:'g',xr:'x'});
assert.ok(successful.bests.prior.xb1);
assert.equal(current.xc1,undefined);
console.log('PASS optional cut tape alignment, corrupt/legacy data and shared quota limit without dropping original telemetry');
