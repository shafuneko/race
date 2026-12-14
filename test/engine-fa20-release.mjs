import assert from 'node:assert/strict';
import {CarAudio} from '../src/game/audio.js';
import {buildSpec} from '../src/sim/carspec.js';

const nodes=[];
const param=()=>({value:0,calls:[],
  setValueAtTime(v,t){this.calls.push(['set',v,t]);},
  setTargetAtTime(v,t,tau){this.calls.push(['target',v,t,tau]);}});
const unit=()=>({gain:param(),frequency:param(),Q:param(),delayTime:param(),pan:param(),connect(n){return n;},disconnect(){}});
globalThis.AudioWorkletNode=class{
 constructor(_,name){
  this.name=name;this.port={sent:[],postMessage(p){this.sent.push(p);}};
  const keys=['rpm','load','throttle','cut','ext','boost'];
  if(name==='engine-mech')keys.push('coastRelease');
  this.parameters=new Map(keys.map(k=>[k,param()]));nodes.push(this);
 }
 connect(n){return n;}disconnect(){}
};
const a=new CarAudio();
a.ctx={currentTime:3,state:'running',createGain:unit,createDelay:unit,createBiquadFilter:unit,createConvolver:unit,createChannelSplitter:unit,createChannelMerger:unit,createAnalyser:unit};
a.master=unit();a._mechOK=true;a._driveAudio=true;a._watchdog=()=>{};a.setIR=()=>{};
Object.assign(a,Object.fromEntries('eOsc eOsc2 eSub iAM eLP eGain whOsc whBP whGain iBP iGain sqGain scrGain scrBP sqBP sqBP2 rdGain rdLP cbOsc cbGain grGain wGain refDelay refGain refPan whoGain whoBP whoPan tunGain scGain wLP'.split(' ').map(k=>[k,unit()])));
const toy=buildSpec('F','RWD',null,'FA20','TOY_86'), s15=buildSpec('F','RWD',null,'SR20_TUNED','NIS_S15');
const update=(spec,thr,t)=>{a.ctx.currentTime=t;a.update({spec,rpm:4500,throttleEff:thr,engineT:42,wheels:[],speed:24,gear:3},false);};
const moves=aim=>aim.parameters.get('coastRelease').calls;
a._buildSim(a.ctx);
const first=a.sim;
update(toy,.55,3);
update(toy,0,3.05);
update(toy,0,3.06);
a.muted=true;
// Stable suspended audio time: multiple control edges in one time slice
// must end at the latest state, not a previous render quantum or cached node.
a.ctx.state='suspended';a._resuming=true;
update(toy,Number.MIN_VALUE,3.12);
update(toy,0,3.12);
update(toy,Number.MIN_VALUE,3.12);
update(toy,NaN,3.12);
a.ctx.state='running';
assert.deepEqual(moves(first),[['set',1,3.05],['set',0,3.12],['set',1,3.12],['set',0,3.12]]);
assert.deepEqual(first.parameters.get('throttle').calls.at(-1),['target',0,3.12,.02]);
update(toy,0,3.2);update(s15,0,3.21);update(s15,0,3.22);
assert.deepEqual(moves(first).slice(-2),[['set',1,3.2],['set',0,3.21]]);
// A recorded zero just supplies the same raw effective throttle input;
// changing camera or toggling quiet shouldn't invent a physical pedal edge.
a.listen={dist:7,doppler:1.03,tv:null};a.muted=false;
update(toy,0,3.3);update(toy,0,3.31);
assert.deepEqual(moves(first).at(-1),['set',1,3.3]);
a.setSynth('lite');const second=a.sim;
assert.notEqual(first,second);assert(first.port.sent.some(p=>p.type==='stop'));
assert.deepEqual(moves(second),[]);
update(toy,0,3.32);
assert.deepEqual(moves(second),[['set',1,3.32]],'fresh Worklet receives existing full release');
update(toy,.001,3.35);
assert.deepEqual(moves(second).at(-1),['set',0,3.35]);
a.setSynth('classic');
assert.equal(a.sim.name,'engine-sim');
update(toy,0,3.4);
assert(!a.sim.parameters.has('coastRelease'));
console.log('PASS raw release edge, independent smoothed throttle, pause/mute/frozen clock, replay-like controls, engine and synth swap, Classic fallback');

// Explicit transport state uses the same lane, while pause leaves ordinary
// targets untouched and terrain hold keeps its original unmuted mix.
a.setSynth('mech');const clock=a.sim;const clockMoves=()=>moves(clock);
update(toy,0,4);
const throttleCount=clock.parameters.get('throttle').calls.length;
a.ctx.currentTime=4.1;a.update(null,true);
a.ctx.currentTime=4.12;a.update(null,true);
assert.equal(clock.parameters.get('throttle').calls.length,throttleCount);
assert.deepEqual(clockMoves(),[['set',1,4],['set',-1,4.1]]);
// A previous held state must not override fresh recorded or live input.
update(toy,.18,4.3);
assert.deepEqual(clockMoves().at(-1),['set',0,4.3]);
a.ctx.currentTime=4.4;
a.update({spec:toy,rpm:4500,throttleEff:0,engineT:42,wheels:[],speed:24,gear:3},false,false);
assert.deepEqual(clockMoves().at(-1),['set',-1,4.4]);
assert.ok(a.simGain.gain.calls.at(-1)[1]>0,'terrain hold does not mute the prior mixer');
update(toy,0,4.5);assert.deepEqual(clockMoves().at(-1),['set',1,4.5]);
a.ctx.currentTime=4.6;a.endDrive();a._cancelTitleTail();
assert.deepEqual(clockMoves().at(-1),['set',0,4.6]);
console.log('PASS Pause parks only the stock coast input, explicit terrain hold, fresh resume/replay and cleared Title');

// Source epochs share the existing k-rate lane, including the exit's held
// state. TX exactly once per edge; no camera, TV reset, or ordinary pause
// creates a new source clock.
a._driveAudio=true;
a._tvMode=()=>{};
update(toy,0,5);
a.ctx.currentTime=5.1;a.update(null,true);
a.resetCoastSource(); // new tape
a.listen={dist:0,doppler:1,tv:null};
update(toy,0,5.2);
update(toy,0,5.21);
a.listen={dist:5,doppler:1,tv:{reset:true,cut:true,replayTime:.04}};
update(toy,0,5.3); // receiver reset is deliberately not a source reset
a.resetCoastSource(); // recorded tape loops to sample 0
update(toy,0,5.4);
a.resetCoastSource(); // exit to fresh live source, already during held Pause
a.ctx.currentTime=5.5;a.update(null,true);
a.ctx.currentTime=5.6;a.update(null,true);
a.listen=null;
update(toy,0,5.7);
update(toy,.15,5.8);
assert.deepEqual(clockMoves().slice(-7),[
 ['set',1,5],['set',-1,5.1],['set',3,5.2],['set',5,5.4],
 ['set',-4,5.5],['set',7,5.7],['set',6,5.8]]);
// Packed range and 16-bit carry are exact in Float32.
a._coastEpoch=65535;
update(toy,0,6);
a.ctx.currentTime=6.1;a.update(null,true);
a.resetCoastSource();
update(toy,0,6.2);
assert.deepEqual(clockMoves().slice(-3),[['set',131071,6],['set',-65536,6.1],['set',1,6.2]]);
console.log('PASS new replay, loop, held exit, unaffected receiver reset, exact packing and wrap');
