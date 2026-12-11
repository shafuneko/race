import assert from 'node:assert/strict';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {coupledWheelStep} from './research/wheel-coupling.mjs';
let count=0,maxEnergyResidual=0,maxAngularResidual=0,maxForceRatio=0,maxEvals=0,totalEvals=0;
for(const dt of [.0005,.001,.002])for(const I of [.5,1.5])for(const dir of [-1,1])for(const lateral of [0,8]){
 const b=new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}));
 const R=.3;let omega=dir*20/R;
 for(let i=0;i<Math.round(.8/dt);i++){
  const t=i*dt,Vx=dir*(t<.6?20:2),Vy=lateral;
  const T=t<.15?dir*800:0,B=t<.15?0:t<.45?2000:t<.6?0:500;
  const D=t>.3&&t<.4?20:t>.45&&t<.5?0:3500;
  const E=b.energy()+.5*I*omega**2;
  const o=coupledWheelStep(b,{dt,Vx,Vy,R,I,omega,T,B,D});
  const res=o.energy+.5*I*o.omega**2-E+dt*(o.viscousPower+o.brakeTorque*o.omega-T*o.omega+o.fx*Vx+o.fy*Vy);
  assert.ok(res<1e-6,'local energy '+res);
  assert.ok(Math.abs(o.brakeTorque)<=B+1e-5&&o.brakeTorque*o.omega>=-1e-6,'brake dissipation '+JSON.stringify({dt,I,dir,lateral,t,omega,B,brakeTorque:o.brakeTorque,nextOmega:o.omega,angularResidual:o.angularResidual}));
  assert.ok(Math.hypot(o.fx,o.fy)<=D+1e-6,'force bound');
  assert.ok(Math.abs(o.angularResidual)<1e-9,'angular residual '+o.angularResidual);
  if(B===0)assert.equal(Math.abs(o.brakeTorque),0);
  maxEnergyResidual=Math.max(maxEnergyResidual,res);maxAngularResidual=Math.max(maxAngularResidual,Math.abs(o.angularResidual));
  maxForceRatio=Math.max(maxForceRatio,D>0?Math.hypot(o.fx,o.fy)/D:0);
  maxEvals=Math.max(maxEvals,o.evaluations);totalEvals+=o.evaluations;omega=o.omega;count++;
 }
}
console.log(JSON.stringify({case:'coupledWheel',count,maxEnergyResidual,maxAngularResidual,maxForceRatio,maxEvals,meanEvals:totalEvals/count}));
console.log('PASS prescribed-contact implicit wheel energy and friction checks');
