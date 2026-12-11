import assert from 'node:assert/strict';
import {TransientBrush} from './research/brush-transient.mjs';
import {brushForce} from './research/brush-steady.mjs';
import {TireModel} from '../src/sim/tire.js';
import {buildSpec} from '../src/sim/carspec.js';
let checks=0,steps=0,maxEnergyResidual=0;
function step(b,dt,vx,vy,tread,D){
 const before=b.energy(),o=b.step(dt,vx,vy,tread,D);
 const work=dt*(o.fx*(tread-vx)-o.fy*vy),res=o.energy-before-work;
 assert.ok(Number.isFinite(o.energy)&&Number.isFinite(o.fx)&&Number.isFinite(o.fy));
 assert.ok(Math.hypot(o.fx,o.fy)<=D*(1+1e-10));
 // Discrete passivity: external slip work >= increase in stored elastic energy.
 // Valid with constant stiffness; transient force need not always oppose slip.
 assert.ok(res<1e-7,'energy inequality '+res);
 maxEnergyResidual=Math.max(maxEnergyResidual,res);steps++;
 return o;
}
const D=3000,C=45000;
for(const cells of [16,32,64]){
 for(const q of [.02,.1,.25,.7,1,1.5]){
  const vx=20*(1-q*3*D/C),tread=20;
  const b=new TransientBrush({length:.15,cells,Cx:C,Cy:C});
  let o;for(let i=0;i<300;i++)o=step(b,.001,vx,0,tread,D);
  const s=brushForce(vx,0,tread,C,C,D),err=Math.hypot(o.fx-s.fx,o.fy-s.fy)/D;
  assert.ok(err<2/cells,'isotropic steady discrepancy '+err);
  if(q===.25||q===.7)console.log(JSON.stringify({case:'grid',cells,q,relativeForceError:err}));
  checks++;
 }
}
for(const id of ['NIS_S15','TOY_86','MCL_720S','KAZE_GT']){
 const sp=buildSpec('F','RWD',null,'I6_NA',id),tm=new TireModel(sp.tireRear);
 const D=tm.mu(2500,1)*2500,Cx=tm.Bx*tm.Cx*D*tm.muX,Cy=tm.By*tm.Cy*D;
 for(const dt of [.0005,.001,.002])for(const dir of [-1,1]){
  const b=new TransientBrush({length:.15,cells:32,Cx,Cy});
  let o;
  function run(t,vx,vy,tread,load=D){for(let i=0;i<Math.round(t/dt);i++)o=step(b,dt,dir*vx,dir*vy,dir*tread,load);}
  // Rolling, braking, lateral lock, opposite slide and free rolling recovery.
  run(.1,20,0,20);assert.ok(Math.hypot(o.fx,o.fy)<1e-9);
  run(.1,20,1,18);
  run(.2,0,20,0);
  assert.ok(Math.abs(o.fx)<D*.001&&Math.abs(o.fy+dir*D)<D*.001);
  if(id==='NIS_S15'&&dir===1)console.log(JSON.stringify({case:'sidewaysLock',dt,fx:o.fx,fy:o.fy,D}));
  run(.2,0,-20,0);assert.ok(Math.abs(o.fx)<D*.001&&Math.abs(o.fy-dir*D)<D*.001);
  run(.2,20,0,20);assert.ok(Math.hypot(o.fx,o.fy)<D*1e-5);
  // Stationary elastic memory is allowed, unlike indefinite high-speed sliding memory.
  run(.01,0,.001,0);const held=o.fy;
  assert.ok(Math.abs(held)>0);
  run(.1,0,0,0);assert.ok(Math.abs(o.fy-held)<1e-9);
  run(.001,0,0,0,0);assert.equal(o.fx,0);assert.equal(o.fy,0);assert.equal(o.energy,0);
  checks++;
 }
}
console.log('PASS '+checks+' transient brush scenarios, '+steps+' integration steps; max positive energy residual '+maxEnergyResidual);
