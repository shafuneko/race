import assert from 'node:assert/strict';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {drivetrainLinks} from './research/drivetrain-rotors.mjs';
import {dot,cross,mul,transposeMul} from './research/suspension-jacobian.mjs';
import {makeSystem,coupledFrozenStep} from './research/frozen-3d-coupling.mjs';
const add=(a,b)=>a.map((x,i)=>x+b[i]),scale=(a,s)=>a.map(x=>x*s);
const E=(sys,v)=>.5*dot(v,mul(sys.M,v))+sys.contacts.reduce((s,a)=>s+a.b.energy(),0);
const treadMode=process.argv[2]||'relative';assert.ok(['relative','absolute'].includes(treadMode));
let cases=0,steps=0,maxEnergy=0,maxResidual=0,maxFriction=0,maxPower=0,maxKinetic=0,maxWrench=0,maxIter=0;
for(const dt of [.0005,.001,.002])for(const bank of [-.14,0,.14])for(const split of [0,.4,1]){
 const n=[-Math.sin(bank),Math.cos(bank),0],l=[Math.cos(bank),Math.sin(bank),0],f=[0,0,1];
 const wheels=[1,-1].flatMap(front=>[1,-1].map(side=>{
  const angle=front===1?.12:0,fwd=add(scale(f,Math.cos(angle)),scale(l,Math.sin(angle)));
  return {center:[side*.76,-.24,front*1.25],axis:[-side*.1,-1,front*.05],n,fwd,R:.3,I:1.2,mass:45,b:new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}))};
 }));
 const mass=1120,inertiaWorld=[[1800,0,0],[0,2100,0],[0,0,500]],engineAxis=[1,0,0],engineI=.28;
 const sys=makeSystem({mass,inertiaWorld,wheels,engineAxis,engineI});
 let v=[1,.1,12,.15,-.25,.12,.04,-.03,.05,-.02,200,40,40,40,40];
 // Independent kinetic energy from particle velocities and absolute axial spins.
 const kin=.5*mass*dot(v.slice(0,3),v.slice(0,3))+.5*dot(v.slice(3,6),mul(inertiaWorld,v.slice(3,6)))+wheels.reduce((s,a,i)=>{
  const vel=add(add(v.slice(0,3),cross(v.slice(3,6),a.center)),scale(a.axis,v[6+i]));
  return s+.5*a.mass*dot(vel,vel);
 },0)+sys.rotors.reduce((s,a,i)=>s+.5*a.I*(dot(a.axis,v.slice(3,6))+v[10+i])**2,0);
 const ke=Math.abs(.5*dot(v,mul(sys.M,v))-kin);maxKinetic=Math.max(maxKinetic,ke);assert.ok(ke<1e-8);
 for(let k=0;k<Math.round(.04/dt);k++){
  const t=k*dt,normal=[3200,3400,3000,3100];if(t>=.012&&t<.022)normal[0]=0;
  const capacity=normal.map((N,i)=>N*(i===1?.5:1.1)),torque=[t<.015?120:-30,0,0,0,0];
  const links=drivetrainLinks({gear:t<.02?7:4,split,clutch:250,center:100,front:80,rear:100,brakes:t>=.025?[500,500,700,700]:[0,0,0,0]});
  // Gravity and springs are external prescribed generalized forces in this
  // frozen impulse reference, not time-evolved potential storage.
  const external=[0,-mass*9.81,0,0,0,0,2800,2800,2800,2800,0,0,0,0,0];
  for(let i=0;i<4;i++){
   const a=wheels[i],G=[0,-a.mass*9.81,0],M=cross(a.center,G);
   for(let j=0;j<3;j++){external[j]+=G[j];external[3+j]+=M[j];}external[6+i]+=dot(a.axis,G);
  }
  const old=E(sys,v),o=coupledFrozenStep(sys,v,{dt,normal,capacity,torque,links,external,treadMode});
  let loss=0;
  for(let i=0;i<4;i++){
   const a=sys.contacts[i],q=o.tire[i];
   assert.ok(Math.hypot(q.fx,q.fy)<=capacity[i]+1e-6);loss+=dt*q.viscousPower;
   if(normal[i]===0)assert.equal(Math.hypot(q.fx,q.fy),0);
   // Direct full contact velocity including relative wheel spin.
   const u=add(add(add(o.v.slice(0,3),cross(o.v.slice(3,6),a.r)),scale(a.axis,o.v[6+i])),scale(cross(a.axle,scale(a.n,-a.R)),o.v[11+i]));
   assert.ok(Math.abs(q.kinematics.slipX+dot(a.fwd,u))<1e-10&&Math.abs(q.kinematics.slipY+dot(a.axle,u))<1e-10);
   assert.ok(Math.abs(q.kinematics.tread-a.R*(o.v[11+i]+(treadMode==='absolute'?dot(a.axle,o.v.slice(3,6)):0)))<1e-10);
   const p=Math.abs(dot(q.F,u)-dot(q.q,o.v));maxPower=Math.max(maxPower,p);assert.ok(p<1e-8);
   const wrench=Math.hypot(...q.q.slice(3,6).map((x,j)=>x-cross(a.r,q.F)[j]));
   maxWrench=Math.max(maxWrench,wrench);assert.ok(wrench<1e-9);
   assert.ok(Math.abs(q.q[11+i]+a.R*q.fx)<1e-9);
  }
  for(const r of o.impulses){assert.ok(Math.abs(r.lambda)<=r.cap+1e-12&&r.lambda*r.slip>=-1e-8);loss+=r.lambda*r.slip;}
  // External power reconstructed independently, including prescribed normal work.
  const power=dot(external,o.v)+dot(torque,o.v.slice(10))+sys.contacts.reduce((s,a,i)=>s+normal[i]*dot(a.n,mul(a.full,o.v)),0);
  assert.ok(Math.abs(power-o.externalPower)<1e-8);
  const defect=E(sys,o.v)-old+loss-dt*power;
  assert.ok(defect<1e-6,'energy '+JSON.stringify({dt,bank,split,t,defect}));
  assert.ok(o.residual<1e-9&&o.frictionResidual<1e-10);
  maxEnergy=Math.max(maxEnergy,defect);maxResidual=Math.max(maxResidual,o.residual);maxFriction=Math.max(maxFriction,o.frictionResidual);maxIter=Math.max(maxIter,o.iterations);
  v=o.v;steps++;
 }
 cases++;
}
console.log(JSON.stringify({case:'frozen15',treadMode,cases,steps,maxEnergy,maxResidual,maxFriction,maxPower,maxKinetic,maxWrench,maxIter}));
console.log('PASS frozen 15-velocity full-mass contact and drivetrain coupling');
