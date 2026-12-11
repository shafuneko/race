import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {coupledWheelStep} from './research/wheel-coupling.mjs';
import {fastCoupledWheelStep} from './research/wheel-coupling-fast.mjs';
const make=()=>new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}));
let count=0,evalRef=0,evalFast=0,msRef=0,msFast=0,maxOmega=0,maxForce=0,maxState=0,maxEnergy=0,maxResidual=0,maxEval=0;
for(const dt of [.0005,.001,.002])for(const I of [.5,1.5])for(const dir of [-1,1])for(const lateral of [0,8]){
 const a=make(),b=make(),R=.3;let wa=dir*20/R,wb=wa;
 for(let i=0;i<Math.round(.8/dt);i++){
  const t=i*dt,Vx=dir*(t<.6?20:2),Vy=lateral;
  const T=t<.15?dir*800:0,B=t<.15?0:t<.45?2000:t<.6?0:500;
  const D=t>.3&&t<.4?20:t>.45&&t<.5?0:3500;
  const E=b.energy()+.5*I*wb**2;
  const args={dt,Vx,Vy,R,I,T,B,D};
  let start=performance.now();
  const p=coupledWheelStep(a,{...args,omega:wa});msRef+=performance.now()-start;
  start=performance.now();
  const q=fastCoupledWheelStep(b,{...args,omega:wb});msFast+=performance.now()-start;
  const res=q.energy+.5*I*q.omega**2-E+dt*(q.viscousPower+q.brakeTorque*q.omega-T*q.omega+q.fx*Vx+q.fy*Vy);
  assert.ok(res<1e-6,'energy residual '+res);
  assert.ok(Math.abs(q.angularResidual)<1e-9&&Math.hypot(q.fx,q.fy)<=D+1e-6);
  assert.ok(Math.abs(q.brakeTorque)<=B+1e-5&&q.brakeTorque*q.omega>=-1e-6);
  if(B===0)assert.equal(Math.abs(q.brakeTorque),0);
  const dw=Math.abs(p.omega-q.omega),df=Math.hypot(p.fx-q.fx,p.fy-q.fy);
  assert.ok(dw<1e-7&&df<1e-4,'solver parity '+JSON.stringify({dt,I,dir,lateral,t,dw,df}));
  maxOmega=Math.max(maxOmega,dw);maxForce=Math.max(maxForce,df);
  maxState=Math.max(maxState,Math.abs(a.qx-b.qx),Math.abs(a.qy-b.qy));
  maxEnergy=Math.max(maxEnergy,res);maxResidual=Math.max(maxResidual,Math.abs(q.angularResidual));
  maxEval=Math.max(maxEval,q.evaluations);evalRef+=p.evaluations;evalFast+=q.evaluations;
  wa=p.omega;wb=q.omega;count++;
 }
}
console.log(JSON.stringify({case:'fastWheel',count,meanReference:evalRef/count,meanFast:evalFast/count,maxEval,maxOmega,maxForce,maxState,maxEnergy,maxResidual,msRef,msFast,speedup:msRef/msFast}));
console.log('PASS fast wheel solver parity and physical constraints');
