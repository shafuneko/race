import assert from 'node:assert/strict';
import {solveRotors,drivetrainLinks} from './research/drivetrain-rotors.mjs';
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),E=(I,w)=>.5*I.reduce((s,x,i)=>s+x*w[i]**2,0);
let cases=0,steps=0,maxMomentum=0,maxEnergy=0,maxResidual=0,maxIterations=0,maxNegativeDiss=0,stuck=0,sliding=0;
// Exact unequal inertia lock: legacy average-inertia formula need not equalize.
{
 const inertia=[.3,.6,1.4,1,1],omega=[100,30,10,0,0],torque=[0,0,0,0,0],dt=.001;
 const a=[0,1,-1,0,0],o=solveRotors({dt,inertia,omega,torque,links:[{name:'LSD',a,capacity:1e6}]});
 const expected=(.6*30+1.4*10)/2;
 assert.ok(Math.abs(o.omega[1]-expected)<1e-10&&Math.abs(o.omega[2]-expected)<1e-10);
 cases++;
}
for(const dt of [.0005,.001,.002])for(const split of [0,.4,1])for(const dir of [-1,1])for(const unequal of [false,true]){
 const inertia=unequal?[.28,.75,1.3,1.1,1.65]:[.28,1.2,1.2,1.2,1.2];
 let omega=[250,dir*30,dir*25,dir*28,dir*34],E0=E(inertia,omega),totalWork=0,totalDiss=0;
 for(let k=0;k<Math.round(.5/dt);k++){
  const t=k*dt,gear=t>.2&&t<.25?0:dir*(t<.2?8:4);
  const torque=[t<.15?160:t<.32?-45:0,-dir*10,-dir*25,-dir*40,-dir*8];
  const brakes=t>.32?[500,650,800,900]:[0,0,0,0];
  const links=drivetrainLinks({gear,split,clutch:t<.08?150:500,center:120,front:100,rear:140,brakes});
  const o=solveRotors({dt,inertia,omega,torque,links});
  const momentum=o.omega.map((x,i)=>inertia[i]*(x-omega[i])-dt*torque[i]+o.impulses.reduce((s,r)=>s+r.a[i]*r.lambda,0));
  const error=Math.hypot(...momentum);
  assert.ok(error<1e-8,'rotor momentum '+error);
  let diss=0;
  for(const r of o.impulses){
   const d=r.lambda*r.slip;diss+=d;maxNegativeDiss=Math.max(maxNegativeDiss,-d);
   assert.ok(Math.abs(r.lambda)<=r.cap+1e-12&&d>=-1e-8);
   if(r.cap===0)assert.equal(Math.abs(r.lambda),0);
   else if(Math.abs(r.lambda)<r.cap-1e-8){assert.ok(Math.abs(r.slip)<1e-7);stuck++;}
   else sliding++;
  }
  const work=dt*dot(torque,o.omega),defect=E(inertia,o.omega)-E(inertia,omega)+diss-work;
  // Exact backward Euler quadratic identity, including numerical dissipation.
  const numerical=.5*inertia.reduce((s,x,i)=>s+x*(o.omega[i]-omega[i])**2,0);
  assert.ok(defect<1e-7&&Math.abs(defect+numerical)<1e-7,'energy '+JSON.stringify({dt,split,dir,unequal,t,defect,numerical}));
  maxMomentum=Math.max(maxMomentum,error);maxEnergy=Math.max(maxEnergy,defect);
  maxResidual=Math.max(maxResidual,o.residual);maxIterations=Math.max(maxIterations,o.iterations);
  totalWork+=work;totalDiss+=diss;omega=o.omega;steps++;
 }
 assert.ok(E(inertia,omega)-E0+totalDiss-totalWork<1e-5);
 cases++;
}
assert.ok(stuck>0&&sliding>0);
console.log(JSON.stringify({case:'rotorNetwork',cases,steps,maxMomentum,maxEnergy,maxResidual,maxIterations,maxNegativeDiss,stuck,sliding}));
console.log('PASS simultaneous clutch differential brake rotational network');
