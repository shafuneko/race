// Adversarial diagnostic. Report nonconvergence and state corruption separately.
// A green diagnostic job means the audit ran, NOT that all physical cases passed.
import assert from 'node:assert/strict';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {coupledWheelStep} from './research/wheel-coupling.mjs';
import {fastCoupledWheelStep} from './research/wheel-coupling-fast.mjs';
import {drivetrainLinks} from './research/drivetrain-rotors.mjs';
import {coupledDrivetrainStep} from './research/drivetrain-planar-coupling.mjs';
const make=()=>new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}));
const snap=b=>JSON.stringify([Array.from(b.brush.x),Array.from(b.brush.y),Array.from(b.brush.z),b.qx,b.qy,b.lastUx,b.lastUy,b.fallbacks]);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const method=process.argv[2]||'fixed';
assert.ok(['fixed','newton','hybrid'].includes(method));
const args={dt:.001,Vx:12,Vy:2,R:.3,I:1.2,omega:40,T:200,B:0,D:3500};
for(const solve of [coupledWheelStep,fastCoupledWheelStep]){
 const b=make();solve(b,args);const before=snap(b),original=b.step.bind(b);
 b.step=(...a)=>{original(...a);throw Error('injected nested failure after state mutation');};
 let threw=false;try{solve(b,args);}catch(e){assert.match(e.message,/injected nested failure/);threw=true;}
 assert.ok(threw);const rollback=snap(b)===before;console.log(JSON.stringify({case:'wheelFaultInjection',solver:solve.name,rollback}));assert.ok(rollback);
}
let cases=0,passed=0,failed=0,rollbackFailures=0,invalidAccepted=0,maxEnergy=0,maxResidual=0,maxRatio=0,maxOuter=0,steps=0;
const failures=[];
for(const dt of [.0005,.002,.004,.008])for(const scale of [.1,.35,1])for(const cap of [3500,14000])for(const speed of [0,12,-12]){
 const inertia=[.28,.75,1.3,1.1,1.65].map(x=>x*scale),m=1300,J=2200,R=.3;
 let vx=speed,vy=3,r=.3,omega=[200,vx/R,vx/R,vx/R,vx/R];
 const wheels=[1.25,-1.25].flatMap(x=>[.75,-.75].map(y=>({x,y,angle:x>0?.2:0,R,D:cap,b:make()})));
 const E=()=>.5*m*(vx*vx+vy*vy)+.5*J*r*r+.5*inertia.reduce((s,I,i)=>s+I*omega[i]**2,0)+wheels.reduce((s,p)=>s+p.b.energy(),0);
 let issue=null;
 for(let k=0;k<Math.max(6,Math.round(.048/dt));k++){
  const dir=speed<0?-1:1;
  wheels[0].D=k%4===1?0:cap;wheels[1].D=k%4===2?cap*.02:cap;
  const torque=[k%4<2?160:-40,0,0,0,0],links=drivetrainLinks({gear:dir*8,split:.4,clutch:450,center:180,front:140,rear:180,brakes:k%4===3?[1200,1000,1500,1300]:[0,0,0,0]});
  const old=E(),before=wheels.map(a=>snap(a.b));
  let o;
  try{o=coupledDrivetrainStep(wheels,{dt,m,J,vx,vy,yawRate:r,inertia,omega,torque,links,method});}
  catch(e){const rollback=wheels.every((a,i)=>snap(a.b)===before[i]);if(!rollback)rollbackFailures++;issue={kind:'nonconvergence_or_exception',message:e.message,k,rollback};break;}
  vx=o.vx;vy=o.vy;r=o.yawRate;omega=o.omega;
  const loss=dt*o.contacts.reduce((s,q)=>s+q.viscousPower,0)+o.impulses.reduce((s,q)=>s+q.lambda*q.slip,0);
  const defect=E()-old+loss-dt*dot(torque,omega);
  const ratio=Math.max(...o.contacts.map((q,i)=>wheels[i].D>0?Math.hypot(q.fx,q.fy)/wheels[i].D:0));
  const forceViolation=o.contacts.some((q,i)=>Math.hypot(q.fx,q.fy)>wheels[i].D+1e-6);
  const residual=Math.max(o.linearResidual,Math.abs(o.yawResidual),o.rotorResidual,o.frictionResidual);
  const badFriction=o.impulses.some(q=>Math.abs(q.lambda)>q.cap+1e-12||q.lambda*q.slip< -1e-8);
  if(![defect,residual,ratio,...omega,vx,vy,r].every(Number.isFinite)||defect>1e-6||forceViolation||residual>=1e-9||badFriction){invalidAccepted++;issue={kind:'invalid_accepted',k,defect,residual,ratio,badFriction};break;}
  maxEnergy=Math.max(maxEnergy,defect);maxResidual=Math.max(maxResidual,residual);maxRatio=Math.max(maxRatio,ratio);maxOuter=Math.max(maxOuter,o.iterations);steps++;
 }
 cases++;if(issue){failed++;const f={dt,scale,cap,speed,...issue};failures.push(f);console.log(JSON.stringify({case:'stressFailure',method,...f}));}else passed++;
}
assert.equal(cases,72);assert.equal(passed+failed,cases);
console.log(JSON.stringify({case:'adversarialStress',method,cases,passed,failed,steps,rollbackFailures,invalidAccepted,maxEnergy,maxResidual,maxRatio,maxOuter}));
assert.equal(rollbackFailures,0);assert.equal(invalidAccepted,0);
console.log('DIAGNOSTIC COMPLETE: inspect counts; this is not an acceptance gate.');
