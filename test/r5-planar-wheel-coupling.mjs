import assert from 'node:assert/strict';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {coupledPlanarStep} from './research/planar-wheel-coupling.mjs';
const m=1300,J=2200,R=.3,I=1.2;
const storage=(w,vx,vy,r)=>.5*m*(vx*vx+vy*vy)+.5*J*r*r+w.reduce((a,p)=>a+.5*p.I*p.omega*p.omega+p.b.energy(),0);
let cases=0,steps=0,maxEnergy=0,maxLinear=0,maxYaw=0,maxWheel=0,maxRatio=0,maxOuter=0,totalEval=0,locked=0,unloaded=0;
for(const dt of [.0005,.001,.002])for(const dir of [-1,1])for(const scenario of ['straight','steerBrake','splitMu','sideSlide','unload']){
 let vx=dir*15,vy=scenario==='sideSlide'?8:0,yawRate=0,yaw=0;
 const wheels=[1.25,-1.25].flatMap(x=>[.75,-.75].map(y=>({bx:x,by:y,x,y,angle:0,R,I,omega:vx/R,T:0,B:0,D:3500,b:new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}))})));
 const initial=storage(wheels,vx,vy,yawRate);let work=0,diss=0;
 let maxCaseYaw=0,maxCaseBeta=0;
 for(let i=0;i<Math.round(.8/dt);i++){
  const t=i*dt,cy=Math.cos(yaw),sy=Math.sin(yaw);
  const steer=scenario==='steerBrake'?.12*Math.min(1,t/.15):0;
  for(const p of wheels){
   p.x=cy*p.bx-sy*p.by;p.y=sy*p.bx+cy*p.by;p.angle=yaw+(p.bx>0?steer:0);
   p.T=p.bx<0&&t<.15&&scenario!=='sideSlide'?dir*500:0;
   p.B=t<.15?0:t<.55?1300:0;
   p.D=scenario==='splitMu'&&p.by>0?1000:3500;
   if(scenario==='unload'&&p.bx>0&&p.by>0&&t>.25&&t<.45)p.D=0;
   // Steering/geometry are frozen within a step. Brush history remains
   // expressed in local wheel axes; objective transport is a later model task.
  }
  const E=storage(wheels,vx,vy,yawRate);
  const o=coupledPlanarStep(wheels,{dt,m,J,vx,vy,yawRate});
  let w=0,d=0;
  for(let j=0;j<wheels.length;j++){
   const p=wheels[j],q=o.contacts[j];
   assert.ok(Math.abs(q.angularResidual)<1e-9);
   assert.ok(Math.hypot(q.fx,q.fy)<=p.D+1e-6);
   assert.ok(Math.abs(q.brakeTorque)<=p.B+1e-5&&q.brakeTorque*q.omega>=-1e-6);
   if(p.B===0)assert.equal(Math.abs(q.brakeTorque),0);
   if(p.D===0){assert.equal(q.fx,0);assert.equal(q.fy,0);unloaded++;}
   if(q.omega===0&&p.B>0)locked++;
   maxRatio=Math.max(maxRatio,p.D>0?Math.hypot(q.fx,q.fy)/p.D:0);
   maxWheel=Math.max(maxWheel,Math.abs(q.angularResidual));
   w+=dt*p.T*q.omega;d+=dt*(q.viscousPower+q.brakeTorque*q.omega);p.omega=q.omega;
  }
  vx=o.vx;vy=o.vy;yawRate=o.yawRate;yaw+=dt*yawRate;
  const residual=storage(wheels,vx,vy,yawRate)-E+d-w;
  assert.ok(residual<1e-6,'energy '+JSON.stringify({dt,dir,scenario,t,residual}));
  assert.ok(o.linearResidual<1e-9&&Math.abs(o.yawResidual)<1e-9);
  work+=w;diss+=d;
  maxEnergy=Math.max(maxEnergy,residual);maxLinear=Math.max(maxLinear,o.linearResidual);
  maxYaw=Math.max(maxYaw,Math.abs(o.yawResidual));maxOuter=Math.max(maxOuter,o.outerIterations);totalEval+=o.totalEvaluations;
  maxCaseYaw=Math.max(maxCaseYaw,Math.abs(yawRate));maxCaseBeta=Math.max(maxCaseBeta,Math.abs(Math.atan2(vy*dir,vx*dir)-yaw));steps++;
 }
 assert.ok(storage(wheels,vx,vy,yawRate)-initial+diss-work<1e-5);
 if(scenario==='straight'){assert.ok(Math.abs(vy)<1e-8&&maxCaseYaw<1e-8,'left-right symmetry');}
 console.log(JSON.stringify({case:'planarVehicle',dt,dir,scenario,vx,vy,yaw,yawRate,maxCaseYaw,maxCaseBeta}));
 cases++;
}
assert.ok(unloaded>0);
console.log(JSON.stringify({case:'planarCoupling',cases,steps,maxEnergy,maxLinear,maxYaw,maxWheel,maxRatio,maxOuter,meanWheelEvaluations:totalEval/steps,locked,unloaded}));
console.log('PASS four-contact planar rigid-body energy, momentum and symmetry checks');
