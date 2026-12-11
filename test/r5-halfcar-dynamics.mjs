import assert from 'node:assert/strict';
import {makeHalfCar,evaluate,step} from './research/halfcar-dynamics.mjs';
let count=0,steps=0,maxPower=0,maxResidual=0,maxEnergy=0,maxStatic=0,maxConvergence=0,airborne=0;
for(const slope of [0,.12])for(const scenario of ['heave','roll','landing','combined']){
 const p=makeHalfCar(slope),q0=[0,p.y0,0,p.s0,p.s0],v0=[0,0,0,0,0];
 const staticEval=evaluate(p,q0,v0);
 maxStatic=Math.max(maxStatic,Math.hypot(...staticEval.a));
 assert.ok(Math.hypot(...staticEval.a)<1e-10,'static equilibrium');
 if(scenario==='landing'){q0[1]+=.08;v0[1]=-.8;}
 if(scenario==='combined'){q0[2]=.035;v0[2]=-.4;v0[3]=.2;}
 const load=t=>{const pulse=t<.35?Math.sin(Math.PI*t/.35)**2:0;
  return [0,scenario==='heave'||scenario==='combined'?-2200*pulse:0,scenario==='roll'||scenario==='combined'?1500*pulse:0];};
 const finals=[];
 for(const dt of [.002,.001,.0005,.00025]){
  let z=[...q0,...v0,0,0],E0=evaluate(p,q0,v0).E,maxRunEnergy=0,peakRoll=0;
  for(let i=0;i<Math.round(1.2/dt);i++){
   const t=i*dt;z=step(p,z,t,dt,load);
   const o=evaluate(p,z.slice(0,5),z.slice(5,10),load(t+dt));
   assert.ok(z.every(Number.isFinite));
   assert.ok(o.contacts.every(c=>c.N>=0&&c.tireD>=-1e-9)&&o.diss>=-1e-9);
   assert.ok(Math.abs(o.powerResidual)<1e-7&&o.residual<1e-8);
   const err=o.E-E0+z[11]-z[10];maxRunEnergy=Math.max(maxRunEnergy,Math.abs(err));
   maxPower=Math.max(maxPower,Math.abs(o.powerResidual));maxResidual=Math.max(maxResidual,o.residual);
   peakRoll=Math.max(peakRoll,Math.abs(z[2]));airborne+=o.contacts.filter(c=>c.N===0).length;steps++;
  }
  if(scenario==='heave'||scenario==='landing')assert.ok(Math.abs(z[2])<1e-10&&Math.abs(z[3]-z[4])<1e-10);
  assert.ok(maxRunEnergy<2,'discrete energy balance '+JSON.stringify({slope,scenario,dt,maxRunEnergy}));
  if(dt===.00025)assert.ok(maxRunEnergy<.05,'fine step energy balance '+maxRunEnergy);
  maxEnergy=Math.max(maxEnergy,maxRunEnergy);
  finals.push({dt,z:z.slice(0,10),maxRunEnergy,peakRoll});
  console.log(JSON.stringify({case:'halfcarRun',slope,scenario,dt,maxRunEnergy,peakRoll,final:z.slice(0,10)}));count++;
 }
 const fine=finals[3].z,err=finals.slice(0,3).map(r=>Math.hypot(...r.z.map((x,i)=>x-fine[i])));
 maxConvergence=Math.max(maxConvergence,err[0]);
 assert.ok(err[2]<.002&&err[0]<.02,'step convergence '+JSON.stringify({slope,scenario,err}));
 console.log(JSON.stringify({case:'halfcarConvergence',slope,scenario,err}));
}
assert.ok(airborne>0);
console.log(JSON.stringify({case:'halfcarDynamics',count,steps,maxPower,maxResidual,maxEnergy,maxStatic,maxConvergence,airborne}));
console.log('PASS moving half-car inertia, unilateral contact, energy and timestep checks');
