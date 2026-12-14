import assert from 'node:assert/strict';
import { CarAudio } from '../src/game/audio.js';
import { buildSpec } from '../src/sim/carspec.js';

const param=()=>({value:0,calls:[],
  setValueAtTime(v,t){this.value=v;this.calls.push(['value',v,t]);},
  setTargetAtTime(v,t,tau){this.calls.push(['target',v,t,tau]);},
  cancelScheduledValues(t){this.calls.push(['cancel',t]);}});
const node=()=>({gain:param(),frequency:param(),Q:param(),pan:param(),delayTime:param(),connect(x){return x;},disconnect(){}});
globalThis.AudioWorkletNode=class{
 constructor(_,name){this.name=name;this.port={postMessage(){}};this.parameters=new Map(
  ['rpm','load','throttle','cut','ext','boost','coastRelease'].map(k=>[k,param()]));}
 connect(x){return x;} disconnect(){}
};
const a=new CarAudio(),m=()=>a.simGain.gain;
a.ctx={currentTime:0,sampleRate:48000,state:'suspended',resumeCalls:0,resume(){this.resumeCalls++;return Promise.resolve();},
 createGain:node,createDelay:node,createBiquadFilter:node,createConvolver:node,
 createChannelSplitter:node,createChannelMerger:node,createAnalyser:node};
a.master=node();a._driveAudio=true;a._mechOK=true;a.setIR=()=>{};a._watchdog=()=>{};
Object.assign(a,Object.fromEntries('eOsc eOsc2 eSub iAM eLP eGain whOsc whBP whGain iBP iGain sqGain scrGain scrBP sqBP sqBP2 rdGain rdLP cbOsc cbGain grGain wGain refDelay refGain refPan whoGain whoBP whoPan tunGain scGain wLP'.split(' ').map(k=>[k,node()])));
const spec=buildSpec('F','RWD',null,'FA20','TOY_86');
const call=(t,state,rpm,{paused=false,live=true}={})=>{
 a.ctx.currentTime=t;a.ctx.state=state;
 a.update({rpm,spec,gear:5,throttleEff:.1,engineT:20,speed:10,wheels:[]},paused,true,live?.001:0);
};
a._buildSim(a.ctx);
a.muted=true;
// Nothing has played: even a large difference from a default param does
// not create a warm-owner gate or wake a muted native clock.
a.P('rpm').value=6400;
call(0,'suspended',850);call(0,'suspended',850);
assert.equal(a.ctx.resumeCalls,0);
assert.equal(a._liveThaw.at,null);
assert.ok(!m().calls.some(e=>e[0]==='cancel'));
a.muted=false;
call(.020,'running',6400);call(.030,'running',6400);
assert.equal(a._liveThaw.warm,true);
call(.030,'suspended',6390,{paused:true});
assert.equal(a._liveThaw.at,null,'unchanged warm Pause must not re-arm');
await Promise.resolve();
const n=a.ctx.resumeCalls;
call(.030,'suspended',4900);
assert.equal(a.ctx.resumeCalls,n+1);
assert.deepEqual(m().calls.slice(-2),[['cancel',.030],['value',0,.030]]);
assert.equal(a._liveThaw.at,.030);
a.P('rpm').value=4910;
call(.070,'running',4900);
assert.equal(m().calls.at(-1)[0],'value','enforce rendered settle, no wall-time dependence');
call(.084,'running',4900);
assert.deepEqual(m().calls.at(-1),['target',1,.084,.08],'original fade after native rpm convergence');
a.P('rpm').value=6400;
call(.095,'suspended',1800);
call(.205,'running',1800);
assert.equal(a._liveThaw.at,null);
assert.deepEqual(m().calls.at(-1),['target',1,.205,.08],'bound any active divergence; no permanent mute');
a.resetCoastSource();call(.206,'suspended',1300,{live:false});
assert.equal(a._liveThaw.at,null,'replay never arms this live receiver gate');
a.setSynth('classic');assert.equal(a._liveThaw,null);
console.log('PASS cold, real suspended owner, muted no-wake, unchanged Pause, gain-zero-before-wake, bounded recovery, replay and Classic');

// No animation/audio update between the same-frame pit exchange and an
// external thaw; verify gain zero and fresh RPM already set on the native
// timeline. No ordinary live-state check or native resume is needed here.
a.setSynth('mech');a.muted=false;
call(1,'running',6400);call(1.03,'running',6400);call(1.04,'running',6400);
const r=a.P('rpm');
r.value=6400;
const resumes=a.ctx.resumeCalls;
a.ctx.state='suspended';
a.ctx.currentTime=1.05;
a.livePitRestart(6400,6300);
assert.equal(a._liveThaw.at,null,'no gate for immaterial physical change');
a.livePitRestart(6400,815);
assert.equal(a._liveThaw.at,1.05);
assert.deepEqual(m().calls.slice(-2),[['cancel',1.05],['value',0,1.05]]);
assert.deepEqual(r.calls.at(-1),['target',815,1.05,.012]);
assert.equal(a.ctx.resumeCalls,resumes,'arming must not wake the native clock');
a.ctx.state='running';a.ctx.currentTime=1.075;
a.livePitRestart(6400,815);
assert.equal(a._liveThaw.at,1.05,'no live transport rearm');
a.ctx.state='suspended';
a.livePitRestart(815,815);
assert.equal(a._liveThaw.at,1.05,'repeat unchanged pit does not extend media hold');
r.value=815;
call(1.109,'running',815);
assert.deepEqual(m().calls.at(-1),['target',1,1.109,.08]);
a.setSynth('classic');
a.ctx.state='suspended';
a.livePitRestart(6400,815);
a.sim=null;
assert.doesNotThrow(()=>a.livePitRestart(6400,815),'no Worklet present');
assert.equal(a.ctx.resumeCalls,resumes);
console.log('PASS synchronous pit gate during suspended transport, no-frame non-material/Classic/no-Worklet, repeated suspend and existing fade');
