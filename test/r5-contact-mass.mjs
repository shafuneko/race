import assert from 'node:assert/strict';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {coupledMassStep} from './research/contact-mass-coupling.mjs';
const make=()=>new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}));
const energy=(b,m,vx,vy,I,omega)=>b.energy()+.5*m*(vx*vx+vy*vy)+.5*I*omega*omega;
let cases=0,count=0,maxEnergy=0,maxLinear=0,maxAngular=0,maxRatio=0,maxOuter=0,totalOuter=0,totalWheel=0,locked=0,zeroLoad=0;
for(const dt of [.0005,.001,.002])for(const m of [25,300])for(const I of [.5,1.5])for(const dir of [-1,1])for(const lateral of [0,8]){
 const b=make(),R=.3;let vx=dir*8,vy=lateral,omega=vx/R,initial=energy(b,m,vx,vy,I,omega),work=0,diss=0;
 for(let i=0;i<Math.round(.8/dt);i++){
  const t=i*dt,T=t<.15?dir*800:0,B=t<.15?0:t<.45?2000:t<.6?0:500;
  const D=t>.3&&t<.4?20:t>.45&&t<.5?0:3500;
  const Fx=t<.15?dir*100:0,Fy=t>.5&&t<.6?-150:0;
  const E=energy(b,m,vx,vy,I,omega);
  const o=coupledMassStep(b,{dt,m,vx,vy,omega,R,I,T,B,D,Fx,Fy});
  const e=energy(b,m,o.vx,o.vy,I,o.omega);
  const w=dt*(Fx*o.vx+Fy*o.vy+T*o.omega),d=dt*(o.viscousPower+o.brakeTorque*o.omega);
  const res=e-E+d-w;work+=w;diss+=d;
  assert.ok(res<1e-6,'energy '+JSON.stringify({dt,m,I,dir,lateral,t,res}));
  assert.ok(o.momentumResidual<1e-9&&Math.abs(o.angularResidual)<1e-9);
  assert.ok(Math.hypot(o.fx,o.fy)<=D+1e-6);
  assert.ok(Math.abs(o.brakeTorque)<=B+1e-5&&o.brakeTorque*o.omega>=-1e-6);
  if(B===0)assert.equal(Math.abs(o.brakeTorque),0);
  if(D===0){assert.equal(o.fx,0);assert.equal(o.fy,0);zeroLoad++;}
  if(o.omega===0&&B>0)locked++;
  maxEnergy=Math.max(maxEnergy,res);maxLinear=Math.max(maxLinear,o.momentumResidual);maxAngular=Math.max(maxAngular,Math.abs(o.angularResidual));
  maxRatio=Math.max(maxRatio,D>0?Math.hypot(o.fx,o.fy)/D:0);maxOuter=Math.max(maxOuter,o.outerIterations);
  totalOuter+=o.outerIterations;totalWheel+=o.wheelEvaluations;
  vx=o.vx;vy=o.vy;omega=o.omega;count++;
 }
 const final=energy(b,m,vx,vy,I,omega);
 assert.ok(final-initial+diss-work<1e-5,'cumulative energy balance');
 cases++;
}
assert.ok(locked>0&&zeroLoad>0);
console.log(JSON.stringify({case:'contactMass',cases,count,maxEnergy,maxLinear,maxAngular,maxRatio,maxOuter,meanOuter:totalOuter/count,meanWheel:totalWheel/count,locked,zeroLoad}));
console.log('PASS free planar mass + wheel + tire energy and momentum checks');
