import assert from 'node:assert/strict';
import {TransientBrush} from './research/brush-transient.mjs';
import {WeakeningBrush} from './research/brush-weakening.mjs';
import {CarcassBrush} from './research/brush-carcass.mjs';
import {TireModel} from '../src/sim/tire.js';
import {buildSpec} from '../src/sim/carspec.js';
let n=0,steps=0,maxIter=0,totalIter=0,maxResidual=0,maxEnergyResidual=0;
for(const id of ['NIS_S15','TOY_86']){
 const sp=buildSpec('F','RWD',null,'I6_NA',id),tm=new TireModel(sp.tireRear);
 const D=tm.mu(2500,1)*2500,Cx=tm.Bx*tm.Cx*D*tm.muX,Cy=tm.By*tm.Cy*D;
 for(const dt of [.0005,.001,.002])for(const weak of [false,true])for(const stiffness of [1,2]){
  const opts={Cx,Cy,length:.15,cells:16};
  const b=weak?new WeakeningBrush({...opts,ratio:.75,v0:.25,tau:.005}):new TransientBrush(opts);
  const c=new CarcassBrush(b,{Kx:180000*stiffness,Ky:140000*stiffness,Cx:5000,Cy:5000});
  let o;
  function run(t,vx,vy,tread,load=D){
   for(let i=0;i<Math.round(t/dt);i++){
    const before=c.energy();o=c.step(dt,vx,vy,tread,load);
    const work=dt*(o.fx*(tread-vx)-o.fy*vy),res=o.energy-before+dt*o.viscousPower-work;
    assert.ok(Object.values(o).every(Number.isFinite));
    assert.ok(o.residual<1e-7);
    assert.ok(Math.hypot(o.fx,o.fy)<=load*(1+1e-10));
    assert.ok(res<1e-6,'energy residual '+res);
    maxResidual=Math.max(maxResidual,o.residual);
    maxEnergyResidual=Math.max(maxEnergyResidual,res);
    maxIter=Math.max(maxIter,o.iterations);totalIter+=o.iterations;steps++;
   }
   return {fx:o.fx,fy:o.fy,qx:o.qx,qy:o.qy};
  }
  run(.02,20,0,20);assert.ok(Math.hypot(o.fx,o.fy)<1e-8);
  const brake=run(.10,20,0,19.5);
  const lock=run(.30,0,20,0);
  const cap=weak?.75*D:D;
  assert.ok(Math.abs(lock.fx)<D*.001);
  assert.ok(Math.abs(lock.fy+cap)<D*.002);
  const reverse=run(.30,0,-20,0);
  assert.ok(Math.abs(reverse.fx)<D*.001&&Math.abs(reverse.fy-cap)<D*.002);
  const recovery=run(.45,20,0,20);
  assert.ok(Math.hypot(recovery.fx,recovery.fy)<D*.002);
  const unloaded=run(.45,0,0,0,0);
  assert.equal(unloaded.fx,0);assert.equal(unloaded.fy,0);
  assert.ok(c.energy()<1e-6);
  if(id==='NIS_S15'&&stiffness===1)console.log(JSON.stringify({case:'carcass',dt,weak,D,brake,lock,reverse,recovery}));
  n++;
 }
}
console.log(JSON.stringify({case:'coupling',n,steps,maxIter,meanIterations:totalIter/steps,maxResidual,maxEnergyResidual}));
console.log('PASS '+n+' coupled carcass-brush scenarios, '+steps+' integration steps');
