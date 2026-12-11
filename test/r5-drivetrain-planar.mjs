import assert from 'node:assert/strict';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {drivetrainLinks} from './research/drivetrain-rotors.mjs';
import {coupledDrivetrainStep} from './research/drivetrain-planar-coupling.mjs';
const m=1300,J=2200,R=.3,inertia=[.28,.75,1.3,1.1,1.65];
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const energy=(wheels,vx,vy,r,omega)=>.5*m*(vx*vx+vy*vy)+.5*J*r*r+.5*inertia.reduce((s,I,i)=>s+I*omega[i]**2,0)+wheels.reduce((s,p)=>s+p.b.energy(),0);
let cases=0,steps=0,maxEnergy=0,maxLinear=0,maxYaw=0,maxRotor=0,maxFriction=0,maxRatio=0,maxIterations=0,totalEval=0,unloaded=0,slipping=0;
for(const dt of [.0005,.001,.002])for(const split of [0,.4,1])for(const dir of [-1,1])for(const scenario of ['straight','splitBrake','steerUnload']){
 let vx=dir*12,vy=0,yawRate=0,yaw=0,omega=[200,vx/R,vx/R,vx/R,vx/R];
 const wheels=[1.25,-1.25].flatMap(x=>[.75,-.75].map(y=>({bx:x,by:y,x,y,angle:0,R,D:3500,b:new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}))})));
 const initial=energy(wheels,vx,vy,yawRate,omega);let work=0,diss=0;
 for(let k=0;k<Math.round(.5/dt);k++){
  const t=k*dt,c=Math.cos(yaw),s=Math.sin(yaw);
  for(const a of wheels){
   a.x=c*a.bx-s*a.by;a.y=s*a.bx+c*a.by;
   a.angle=yaw+(scenario==='steerUnload'&&a.bx>0?.12*Math.min(1,t/.12):0);
   a.D=scenario==='splitBrake'&&a.by>0?900:3500;
   if(scenario==='steerUnload'&&a.bx>0&&a.by>0&&t>.2&&t<.35)a.D=0;
  }
  const gear=t>=.2&&t<.25?0:dir*(t<.2?7:4);
  const torque=[t<.15?140:t<.32?-35:0,0,0,0,0];
  const brakes=t>=.32?[600,600,850,850]:[0,0,0,0];
  const links=drivetrainLinks({gear,split,clutch:t<.08?120:400,center:100,front:90,rear:120,brakes});
  const E=energy(wheels,vx,vy,yawRate,omega);
  const o=coupledDrivetrainStep(wheels,{dt,m,J,vx,vy,yawRate,inertia,omega,torque,links});
  let loss=0;
  for(let i=0;i<4;i++){
   const a=wheels[i],q=o.contacts[i];assert.ok(Math.hypot(q.fx,q.fy)<=a.D+1e-6);
   if(a.D===0){assert.equal(q.fx,0);assert.equal(q.fy,0);unloaded++;}
   maxRatio=Math.max(maxRatio,a.D>0?Math.hypot(q.fx,q.fy)/a.D:0);loss+=dt*q.viscousPower;
  }
  for(const r of o.impulses){
   assert.ok(Math.abs(r.lambda)<=r.cap+1e-12&&r.lambda*r.slip>=-1e-8);
   loss+=r.lambda*r.slip;if(Math.abs(r.slip)>1e-3&&r.cap>0)slipping++;
  }
  const W=dt*dot(torque,o.omega);
  vx=o.vx;vy=o.vy;yawRate=o.yawRate;omega=o.omega;yaw+=dt*yawRate;
  const defect=energy(wheels,vx,vy,yawRate,omega)-E+loss-W;
  assert.ok(defect<1e-6,'energy '+JSON.stringify({dt,split,dir,scenario,t,defect}));
  assert.ok(o.linearResidual<1e-9&&Math.abs(o.yawResidual)<1e-9&&o.rotorResidual<1e-9&&o.frictionResidual<1e-10);
  work+=W;diss+=loss;maxEnergy=Math.max(maxEnergy,defect);maxLinear=Math.max(maxLinear,o.linearResidual);
  maxYaw=Math.max(maxYaw,Math.abs(o.yawResidual));maxRotor=Math.max(maxRotor,o.rotorResidual);maxFriction=Math.max(maxFriction,o.frictionResidual);
  maxIterations=Math.max(maxIterations,o.iterations);totalEval+=o.evals;steps++;
 }
 assert.ok(energy(wheels,vx,vy,yawRate,omega)-initial+diss-work<1e-5,'cumulative energy balance');
 // No straight-line symmetry assertion: deliberately unequal wheel inertias.
 console.log(JSON.stringify({case:'drivetrainPlanarRun',dt,split,dir,scenario,vx,vy,yawRate,omega}));
 cases++;
}
assert.ok(unloaded>0&&slipping>0);
console.log(JSON.stringify({case:'drivetrainPlanar',cases,steps,maxEnergy,maxLinear,maxYaw,maxRotor,maxFriction,maxRatio,maxIterations,meanTireEvaluations:totalEval/steps,unloaded,slipping}));
console.log('PASS planar body, four tire histories and coupled drivetrain energy/momentum');
