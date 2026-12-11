import assert from 'node:assert/strict';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {drivetrainLinks} from './research/drivetrain-rotors.mjs';
import {coupledDrivetrainStep} from './research/drivetrain-planar-coupling.mjs';
const methods=['fixed','newton','hybrid'],m=1300,J=2200,R=.3,inertia=[.28,.75,1.3,1.1,1.65];
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const make=dir=>({vx:dir*12,vy:0,yawRate:0,yaw:0,omega:[200,dir*12/R,dir*12/R,dir*12/R,dir*12/R],wheels:[1.25,-1.25].flatMap(x=>[.75,-.75].map(y=>({bx:x,by:y,x,y,angle:0,R,D:3500,b:new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}))})))});
const energy=z=>.5*m*(z.vx*z.vx+z.vy*z.vy)+.5*J*z.yawRate*z.yawRate+.5*inertia.reduce((s,I,i)=>s+I*z.omega[i]**2,0)+z.wheels.reduce((s,p)=>s+p.b.energy(),0);
const stats=Object.fromEntries(methods.map(k=>[k,{ms:0,evals:0,iterations:0,maxEnergy:0,maxResidual:0,maxV:0,maxOmega:0,maxForce:0,maxHistory:0,newtonSteps:0}]));
let cases=0,steps=0;
for(const dt of [.0005,.001,.002])for(const split of [0,.4,1])for(const dir of [-1,1])for(const scenario of ['straight','splitBrake','steerUnload']){
 const states=methods.map(()=>make(dir));
 for(let k=0;k<Math.round(.5/dt);k++){
  const t=k*dt,gear=t>=.2&&t<.25?0:dir*(t<.2?7:4),torque=[t<.15?140:t<.32?-35:0,0,0,0,0];
  const brakes=t>=.32?[600,600,850,850]:[0,0,0,0],links=drivetrainLinks({gear,split,clutch:t<.08?120:400,center:100,front:90,rear:120,brakes});
  const outputs=[];
  // Rotate execution order to reduce systematic timing/order bias.
  for(let j=0;j<3;j++){
   const i=(j+k)%3,z=states[i],method=methods[i],stat=stats[method],c=Math.cos(z.yaw),s=Math.sin(z.yaw);
   for(const a of z.wheels){
    a.x=c*a.bx-s*a.by;a.y=s*a.bx+c*a.by;a.angle=z.yaw+(scenario==='steerUnload'&&a.bx>0?.12*Math.min(1,t/.12):0);
    a.D=scenario==='splitBrake'&&a.by>0?900:3500;
    if(scenario==='steerUnload'&&a.bx>0&&a.by>0&&t>.2&&t<.35)a.D=0;
   }
   const E=energy(z),start=performance.now();
   const o=coupledDrivetrainStep(z.wheels,{dt,m,J,vx:z.vx,vy:z.vy,yawRate:z.yawRate,inertia,omega:z.omega,torque,links,method});
   stat.ms+=performance.now()-start;stat.evals+=o.evals;stat.iterations+=o.iterations;if(o.newtonIterations>0)stat.newtonSteps++;
   const loss=dt*o.contacts.reduce((s,q)=>s+q.viscousPower,0)+o.impulses.reduce((s,r)=>s+r.lambda*r.slip,0);
   z.vx=o.vx;z.vy=o.vy;z.yawRate=o.yawRate;z.omega=o.omega;z.yaw+=dt*z.yawRate;
   const defect=energy(z)-E+loss-dt*dot(torque,o.omega);
   assert.ok(defect<1e-6&&o.linearResidual<1e-9&&Math.abs(o.yawResidual)<1e-9&&o.rotorResidual<1e-9&&o.frictionResidual<1e-10);
   assert.ok(o.contacts.every((q,l)=>Math.hypot(q.fx,q.fy)<=z.wheels[l].D+1e-6));
   assert.ok(o.impulses.every(r=>Math.abs(r.lambda)<=r.cap+1e-12&&r.lambda*r.slip>=-1e-8));
   stat.maxEnergy=Math.max(stat.maxEnergy,defect);stat.maxResidual=Math.max(stat.maxResidual,o.linearResidual,Math.abs(o.yawResidual),o.rotorResidual,o.frictionResidual);
   outputs[i]=o;
  }
  const a=states[0];
  for(let i=1;i<3;i++){
   const b=states[i],stat=stats[methods[i]],dv=Math.max(Math.abs(a.vx-b.vx),Math.abs(a.vy-b.vy),1.25*Math.abs(a.yawRate-b.yawRate));
   const dw=Math.max(...a.omega.map((x,j)=>Math.abs(x-b.omega[j])));
   let df=0,dh=0;
   for(let j=0;j<4;j++){
    const p=a.wheels[j].b,q=b.wheels[j].b;
    df=Math.max(df,Math.hypot(outputs[0].contacts[j].fx-outputs[i].contacts[j].fx,outputs[0].contacts[j].fy-outputs[i].contacts[j].fy));
    dh=Math.max(dh,Math.abs(p.qx-q.qx),Math.abs(p.qy-q.qy),...p.brush.x.map((x,l)=>Math.abs(x-q.brush.x[l])/p.brush.kx),...p.brush.y.map((x,l)=>Math.abs(x-q.brush.y[l])/p.brush.ky),...p.brush.z.map((x,l)=>Math.abs(x-q.brush.z[l])));
   }
   stat.maxV=Math.max(stat.maxV,dv);stat.maxOmega=Math.max(stat.maxOmega,dw);stat.maxForce=Math.max(stat.maxForce,df);stat.maxHistory=Math.max(stat.maxHistory,dh);
   assert.ok(dv<1e-7&&dw<1e-6&&df<1e-3&&dh<1e-6,'trajectory parity '+JSON.stringify({method:methods[i],dt,split,dir,scenario,t,dv,dw,df,dh}));
  }
  steps++;
 }
 cases++;
}
for(const method of methods){const s=stats[method];console.log(JSON.stringify({case:'solverParity',method,cases,steps,...s,meanEval:s.evals/steps,meanIterations:s.iterations/steps,relativeTime:s.ms/stats.fixed.ms}));}
console.log('PASS fixed/Newton/hybrid normal trajectories and physical constraints');
