// Owner-level deterministic tests; the Chromium bundle checks are kept with the PDCA proof.
import assert from 'node:assert/strict';
import { CarAudio } from '../src/game/audio.js';
const flush=async()=>{for(let i=0;i<14;i++)await Promise.resolve();};
const origSet=globalThis.setTimeout,origClear=globalThis.clearTimeout;
const scheduled=new Map();let next=0;
globalThis.setTimeout=(fn,delay)=>{scheduled.set(++next,{fn,delay});return next;};
globalThis.clearTimeout=i=>{scheduled.delete(i);};
const fire=i=>{const x=scheduled.get(i);assert.ok(x);scheduled.delete(i);x.fn();return x;};
const node=()=>({stops:0,detach:0,port:{postMessage(m){if(m.type==='stop')this.owner.stops++;},owner:null},
 disconnect(){this.detach++;}});
const gain=()=>({history:[],detach:0,gain:{setTargetAtTime(...x){this.owner.history.push(x);},owner:null},disconnect(){this.detach++;}});
function fixture(){
 const a=new CarAudio();a.ctx={state:'running',currentTime:3,resume(){this.state='running';return Promise.resolve();}};
 for(const name of ['simGain','whGain','eGain','iGain','sqGain','rdGain','wGain','cbGain','grGain','whoGain','scGain','scrGain','refGain','tunGain']){
   a[name]=gain();a[name].gain.owner=a[name];
 }
 a.sim=node();a.sim.port.owner=a.sim;a.camLP=node();a.conv={};a._wd={rebuilds:2};
 a._simSynth=a.synth;a._driveAudio=true;return a;
}
try {
 const a=fixture(),o=a.sim,g=a.simGain,cam=a.camLP,w=a.wGain;
 a.endDrive();assert.equal(a.sim,o);assert.deepEqual(g.history,[[0,3,.05]]);assert.deepEqual(w.history,[[0,3,.05]]);
 const t=a._titleTail;assert.equal(scheduled.get(t.timer).delay,500);
 a.ctx.currentTime=3.18;fire(t.timer);assert.equal(a.sim,o);assert.ok(scheduled.get(t.timer).delay>=319);
 a.ctx.currentTime=3.51;fire(t.timer);
 assert.equal(a.sim,null);assert.equal(a.camLP,null);assert.equal(a._wd,null);assert.equal(a._titleTail,null);
 assert.equal(a._simRebuilds,2);assert.equal(a.wGain,w);assert.equal(o.stops,1);assert.equal(cam.detach,1);assert.equal(g.detach,1);
 console.log('audio-time ten-constant fade and single retirement pass');

 const q=fixture(), qo=q.sim;
 q.endDrive();const old=q._titleTail.timer, canceled=scheduled.get(old).fn;q.start();
 assert.equal(q.sim,qo);assert.equal(q._titleTail,null);assert.equal(scheduled.has(old),false);
 canceled();assert.equal(q.sim,qo);assert.equal(qo.stops,0);
 q.endDrive();const change=q._titleTail.timer;let builds=0;
 q._buildSim=()=>{builds++;q._retireSim(q.ctx);q.sim={};q._simSynth=q.synth;};
 q.setSynth('lite');assert.equal(builds,0);q.start();
 assert.equal(scheduled.has(change),false);assert.equal(builds,1);assert.equal(q._simSynth,'lite');
 console.log('rapid start cancels stale timer; title mode change rebuilds only on start');

 const paused=fixture(), p0=paused.sim;paused.ctx.state='suspended';let resumes=0;
 const resume=paused.ctx.resume;paused.ctx.resume=function(){resumes++;return resume.call(this);};
 paused.endDrive();paused.update(null,true);paused.update(null,false);
 assert.equal(resumes,0);assert.equal(paused.ctx.state,'suspended');fire(paused._titleTail.timer);
 assert.equal(paused.sim,null);assert.equal(p0.stops,1);assert.equal(paused.ctx.state,'suspended');
 paused.update(null,true);assert.equal(resumes,0);paused.start();assert.equal(resumes,1);assert.equal(paused.ctx.state,'running');
 const warm=fixture(), w0=warm.sim;warm.ctx.state='suspended';warm.update(null,true);
 assert.equal(warm.ctx.state,'running');assert.equal(warm.sim,w0);
 console.log('inactive Title cannot resume; deliberate next Start and warm Pause can');

 const loaded=fixture();loaded.sim=null;loaded._wd=null;let add=0,mp=0;const wait=[];
 globalThis.AudioWorkletNode=class {};
 loaded.ctx.audioWorklet={addModule(){add++;return new Promise(r=>wait.push(r));}};
 loaded._buildSim=()=>{mp++;loaded.sim={};loaded._simSynth=loaded.synth;};
 loaded._startSim(loaded.ctx);assert.equal(add,1);
 loaded.endDrive();wait.shift()();await flush();assert.equal(add,2);
 wait.shift()();await flush();assert.equal(mp,0);
 loaded.start();loaded.start();await flush();assert.equal(add,2);assert.equal(mp,1);assert.equal(loaded._mechOK,true);
 console.log('late modules do not build on title; shared registration creates one fresh owner');

 const unavailable=fixture();unavailable.sim=null;unavailable._wd=null;let failures=0;
 unavailable.ctx.audioWorklet={addModule(){failures++;return Promise.reject(new Error('fake unavailable'))}};
 const warn=console.warn;
 try{
  console.warn=()=>{};
  unavailable.start();await flush();unavailable.endDrive();unavailable.start();await flush();
  assert.equal(failures,1);assert.equal(unavailable.sim,null);
 }finally{console.warn=warn;}
 console.log('unavailable Worklet registration keeps one attempt and additive fallback');

 const called=fixture();const letFinish=[];
 globalThis.window={OfflineAudioContext:class{
  sampleRate=48000;destination={};
  createBuffer(...[_,n]){return{copyToChannel(){},n};}
  createBufferSource(){return{connect(){},start(){}};}
  startRendering(){return new Promise(r=>letFinish.push(r));}
 }};
 called.ctx.sampleRate=48000;const first=called.conv={buffer:null};called.setIR('D');
 const newer=called.conv={buffer:null};called.setIR('D');
 letFinish.shift()({old:1});await flush();assert.equal(first.buffer,null);assert.equal(newer.buffer,null);
 letFinish.shift()({newer:1});await flush();assert.deepEqual(newer.buffer,{newer:1});
 console.log('retired convolver IR cannot write to a current generation');
} finally { globalThis.setTimeout=origSet;globalThis.clearTimeout=origClear; }
