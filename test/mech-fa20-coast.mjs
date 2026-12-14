import assert from 'node:assert/strict';
import {mechWorkletMain} from '../src/game/enginesound/mech.js';
import {MECH} from '../src/game/enginesound/mechpresets.js';
import {buildSpec} from '../src/sim/carspec.js';

const spec=buildSpec('F','RWD',null,'FA20','TOY_86');
const p={...MECH[spec.sound](),redline:spec.redline,idle:spec.idleRpm,levelMax:24};
assert(p.stockCoastFuelCut && p.ov.mode==='crackle');
for(const [key,make] of Object.entries(MECH))if(key!==spec.sound)assert(!make().stockCoastFuelCut,key);

let Proc;
globalThis.AudioWorkletProcessor=class { constructor() {this.port={postMessage(){}};} };
globalThis.registerProcessor=(_,cl)=>{Proc=cl;};
const makeLanes=()=>Array.from({length:5},()=>new Float32Array(128));
const schedule=(rpm,thr,load,cut,release = +(thr===0))=>({rpm:[rpm],throttle:[thr],coastRelease:[release],load:[load],cut:[cut],ext:[1],boost:[0]});
const stage=(copy,controls,out)=>copy.process([], [out], controls);

for(const sr of [44100,48000])for(const div of [1,2]){
 globalThis.sampleRate=sr;mechWorkletMain();
 const setup=(flag=true)=>{
  const sim=new Proc({processorOptions:{div}});
  sim.port.onmessage({data:{type:'preset',p:{...p,stockCoastFuelCut:flag}}});
  return sim;
 };
 const A=makeLanes(),B=makeLanes();
 const stat=s=>s.dsp.stockCoastT;
 const C=(r,t,l,c=0,release)=>schedule(r,t,l,c,release);
 // A+B compare before independent positive full-lift coast: normal sub-gate
 // idle, and low nonzero throttle even when within the old overrun window.
 for(const [rpm,pedal,load,cut] of [[950,0,0,0],[4800,.012,0,0],[4800,Number.EPSILON,0,0],[4800,0,0,1],[4300,.55,.42,0]]){
  const a=setup(),b=setup(false),ctl=C(rpm,pedal,load,cut);
  for(let n=0;n<Math.ceil(.58*sr/128);n++){
   stage(a,ctl,A);stage(b,ctl,B);
   assert.deepEqual(A,B,'idle/partial/hard/warm source unchanged');
  }
  assert.equal(stat(a),0);
 }
 const a=setup(),b=setup(false);
 let leftDiff=0,rightDiff=0,pump=0,portPressure=0,oldHeat=0,lateFresh=0,pre=0;
 const nLead=Math.ceil(.38*sr/128), nCoast=Math.ceil(1.7*sr/128);
 for(let n=0;n<nLead+nCoast;n++){
  const low=n>=nLead, time=(n-nLead)*128/sr;
  // A genuine release paired with a nonzero, never-snapped AudioParam.
  const ctl=C(4800,low?.46*Math.exp(-time/.02):.46,low?0:.38,0,+low);
  stage(a,ctl,A);stage(b,ctl,B);
  if(stat(a)<p.ov.time){
   pre++;assert.deepEqual(A,B,'powered-to-lift onset unchanged');
  } else if(stat(a)>0){
   for(let i=0;i<128;i++){leftDiff=Math.max(leftDiff,Math.abs(A[0][i]-B[0][i]));rightDiff=Math.max(rightDiff,Math.abs(A[1][i]-B[1][i]));}
   if(n*128/sr>.92){
    pump+=a.dsp.cyl.reduce((x,c)=>x+c.dmi,0);
    portPressure=Math.max(portPressure,...a.dsp.valves.map(v=>Math.abs(v.p)));
    lateFresh+=a.dsp.cyl.some(c=>c.Q>0 || c.pendingQ>0);
    oldHeat+=b.dsp.cyl.some(c=>c.Q>0);
   }
  }
 }
 assert(pre>0&&stat(a)>=p.ov.time&&leftDiff>.0001&&rightDiff>.0001&&oldHeat>0);
 assert(pump>0&&portPressure>100&&lateFresh===0,'clear pump pressure with no new combustion');
 // Hard flag does not reset a previously committed, still released coast.
 const timer=stat(a);
 for(let n=0;n<16;n++){stage(a,C(4800,0,0,1),A);assert.equal(stat(a),timer);}
 for(let n=0;n<32;n++){
  stage(a,C(4800,0,0),A);
  assert.equal(stat(a),timer);
  assert(a.dsp.cyl.every(c=>c.Q===0&&c.pendingQ===0));
 }
 // Restoring pedal clears immediately, fresh heat resumes. Below the
 // existing RPM threshold at zero pedal, the old idle recovery still runs.
 let re=0;
 for(let n=0;n<48;n++){
  stage(a,C(4700,.17,.14),A);assert.equal(stat(a),0);
  re+=a.dsp.cyl.some(c=>c.Q>0);
 }
 assert(re>0,'new burn after throttle opens');
 for(let n=0;n<Math.ceil(sr*.82/128);n++)stage(a,C(4400,0,0),A);
 assert(stat(a)>=p.ov.time);
 let low=0,wasLow=false;
 for(let n=0;n<72;n++){
  stage(a,C(980,0,0),A);
  if(a.dsp.s.rpm<spec.idleRpm*1.6){
   assert.equal(stat(a),0);wasLow=true;
   low+=a.dsp.cyl.some(c=>c.Q>0);
  }
 }
 assert(wasLow&&low>0,'engine recovers as existing rpm window exits');
 // An open audio clock after the game pauses must neither finish a
 // pending fuel cut nor clear a committed one. Fresh pedal on resume wins.
 const held=setup();
 const blocks=sec=>Math.ceil(sec*sr/128);
 for(let n=0;n<blocks(.41);n++)stage(held,C(4800,.51,.42),A);
 for(let n=0;n<blocks(.12);n++)stage(held,C(4800,0,0),A);
 const beforeHold=stat(held);
 assert(beforeHold>0&&beforeHold<p.ov.time);
 for(let n=0;n<blocks(.90);n++){
  stage(held,C(4800,0,0,0,-1),A);
  assert.equal(stat(held),beforeHold);
 }
 for(let n=0;n<blocks(.55);n++)stage(held,C(4800,0,0),A);
 const later=stat(held);
 assert(later>=p.ov.time);
 for(let n=0;n<blocks(.65);n++){
  stage(held,C(4800,0,0,0,-1),A);
  assert.equal(stat(held),later);
  assert(held.dsp.cyl.every(c=>c.Q===0&&c.pendingQ===0));
 }
 stage(held,C(4800,Number.EPSILON,0),A);
 assert.equal(stat(held),0);
 console.log(sr, div===2?'Lite':'Full',{pre,pump,portPressure,oldHeat,lateFresh,leftDiff,rightDiff,re,low,beforeHold,later});
}
