import assert from 'node:assert/strict';
import {TransientBrush} from './research/brush-transient.mjs';
import {WeakeningBrush} from './research/brush-weakening.mjs';
import {TireModel} from '../src/sim/tire.js';
import {buildSpec} from '../src/sim/carspec.js';
let checks=0,steps=0,maxResidual=0;
function step(b,dt,vx,vy,tread,Ds){
 const E=b.energy(),o=b.step(dt,vx,vy,tread,Ds);
 const res=o.energy-E-dt*(o.fx*(tread-vx)-o.fy*vy);
 assert.ok(Object.values(o).every(Number.isFinite));
 assert.ok(Math.hypot(o.fx,o.fy)<=o.capacity+1e-7);
 assert.ok(o.capacity<=Ds+1e-7&&o.capacity>=b.ratio*Ds-1e-7);
 assert.ok(o.meanZ>=-1e-12&&o.meanZ<=1+1e-12);
 assert.ok(o.plasticPower>=-1e-5);
 assert.ok(res<1e-7,'discrete energy inequality '+res);
 for(const z of b.z)assert.ok(z>=0&&z<=1+1e-12);
 maxResidual=Math.max(maxResidual,res);steps++;
 return o;
}
for(const id of ['NIS_S15','TOY_86','MCL_720S','KAZE_GT']){
 const sp=buildSpec('F','RWD',null,'I6_NA',id),tm=new TireModel(sp.tireRear);
 const D=tm.mu(2500,1)*2500,Cx=tm.Bx*tm.Cx*D*tm.muX,Cy=tm.By*tm.Cy*D;
 // Identical forces and energy if weakening is disabled.
 for(const dt of [.0005,.001,.002]){
  const a=new TransientBrush({Cx,Cy}),b=new WeakeningBrush({Cx,Cy,ratio:1});
  for(let i=0;i<300;i++){
   const vx=15*Math.cos(i*.015),vy=8*Math.sin(i*.02),tread=16*Math.cos(i*.008),load=i<290?D:0;
   const x=a.step(dt,vx,vy,tread,load),y=step(b,dt,vx,vy,tread,load);
   assert.equal(x.fx,y.fx);assert.equal(x.fy,y.fy);assert.equal(x.energy,y.energy);
  }
  checks++;
 }
 for(const dt of [.0005,.001,.002])for(const dir of [-1,1])for(const tau of [.005,.02]){
  const b=new WeakeningBrush({Cx,Cy,ratio:.75,tau,v0:.25});
  let o,peak=0,tailMin=Infinity,tailMax=-Infinity;
  function run(t,vx,vy,tread,load=D,track=false){
   for(let i=0;i<Math.round(t/dt);i++){
    o=step(b,dt,dir*vx,dir*vy,dir*tread,load);
    if(track){peak=Math.max(peak,Math.hypot(o.fx,o.fy));if(i*dt>t-.05){tailMin=Math.min(tailMin,Math.hypot(o.fx,o.fy));tailMax=Math.max(tailMax,Math.hypot(o.fx,o.fy));}}
   }
  }
  run(.05,20,0,20);
  assert.ok(Math.hypot(o.fx,o.fy)<1e-8);
  run(.3,0,20,0,D,true);
  assert.ok(Math.abs(o.fx)<D*1e-6);
  assert.ok(Math.abs(o.fy+dir*.75*D)<D*.002);
  assert.ok(tailMax-tailMin<D*.002);
  const locked=o.fy,lockedZ=o.meanZ;
  // Remove slip without transport: friction capacity recovers, stored force need not vanish.
  // The last weakening update is applied to the next force return. Bound this
  // one-step lag at the end of the settled slide, then test stationary holding.
  run(dt,0,0,0);
  const stopDelta=Math.abs(o.fy-locked);
  assert.ok(stopDelta<D*1e-4,'stop transition '+stopDelta);
  const held=o.fy;run(.3,0,0,0);
  assert.ok(o.meanZ>.999);
  assert.ok(Math.abs(o.fy-held)<1e-6,'stationary force drift '+Math.abs(o.fy-held));
  const recovered=o.meanZ;
  // Reverse sliding; then restore rolling and remove contact.
  run(.3,0,-20,0);assert.ok(Math.abs(o.fy-dir*.75*D)<D*.002);
  run(.1,20,0,20);assert.ok(Math.hypot(o.fx,o.fy)<D*1e-5);
  run(dt,0,0,0,0);assert.equal(o.energy,0);assert.ok(Math.abs(o.meanZ-1)<1e-12);
  if(id==='NIS_S15'&&dir===1)console.log(JSON.stringify({case:'lockRecovery',dt,tau,D,locked,lockedZ,recovered,stopDelta,peak,tailRipple:tailMax-tailMin}));
  checks++;
 }
 // Drive/brake continuously through a triangular tread-slip sweep.
 for(const dt of [.0005,.001,.002]){
  const b=new WeakeningBrush({Cx,Cy,ratio:.75,tau:.005,v0:.25});
  const samples=[];let o,peak=0;
  const duration=1.2,N=Math.round(duration/dt);
  for(let i=0;i<N;i++){
   const t=(i+1)*dt,phase=t/duration,ratio=phase<.5?1-2*phase:2*phase-1;
   o=step(b,dt,20,2*Math.sin(Math.PI*phase),20*ratio,D);
   peak=Math.max(peak,Math.hypot(o.fx,o.fy));
   if(Math.abs(t-.3)<dt*.1||Math.abs(t-.6)<dt*.1||Math.abs(t-.9)<dt*.1||Math.abs(t-1.2)<dt*.1)samples.push({t,fx:o.fx,fy:o.fy,z:o.meanZ});
  }
  if(id==='NIS_S15')console.log(JSON.stringify({case:'rollingRamp',dt,peak,samples}));
  checks++;
 }
}
console.log('PASS '+checks+' local weakening/recovery scenarios, '+steps+' steps; max positive energy residual '+maxResidual);
