// Planar rigid body + four tire histories + five-rotor drivetrain.
// Frozen geometry per step, prescribed normal capacities and actuator capacities.
// All accepted tire and rotor forces share one end-step velocity solution.
import {solveRotors} from './drivetrain-rotors.mjs';
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
export function coupledDrivetrainStep(wheels,{dt,m,J,vx,vy,yawRate,inertia,omega,torque,links,Fx=0,Fy=0,M=0}){
 const snap=wheels.map(({b})=>({x:b.brush.x.slice(),y:b.brush.y.slice(),z:b.brush.z.slice(),qx:b.qx,qy:b.qy,ux:b.lastUx,uy:b.lastUy,fb:b.fallbacks}));
 const restore=()=>{for(let i=0;i<4;i++){const b=wheels[i].b,s=snap[i];b.brush.x.set(s.x);b.brush.y.set(s.y);b.brush.z.set(s.z);b.qx=s.qx;b.qy=s.qy;b.lastUx=s.ux;b.lastUy=s.uy;b.fallbacks=s.fb;}};
 let v=[vx,vy,yawRate],w=solveRotors({dt,inertia,omega,torque,links}).omega,evals=0;
 try{
  for(let k=1;k<=100;k++){
   restore();
   let sx=0,sy=0,sm=0;
   const contacts=wheels.map((a,i)=>{
    const c=Math.cos(a.angle),s=Math.sin(a.angle),px=v[0]-v[2]*a.y,py=v[1]+v[2]*a.x;
    const o=a.b.step(dt,c*px+s*py,-s*px+c*py,a.R*w[i+1],a.D);
    const x=c*o.fx-s*o.fy,y=s*o.fx+c*o.fy,mt=a.x*y-a.y*x;
    sx+=x;sy+=y;sm+=mt;evals++;
    return {...o,worldFx:x,worldFy:y,yawTorque:mt};
   });
   const loads=torque.map((t,i)=>i===0?t:t-wheels[i-1].R*contacts[i-1].fx);
   const rot=solveRotors({dt,inertia,omega,torque:loads,links});
   const nv=[vx+dt*(Fx+sx)/m,vy+dt*(Fy+sy)/m,yawRate+dt*(M+sm)/J];
   const linearResidual=Math.hypot(m*(v[0]-vx)-dt*(Fx+sx),m*(v[1]-vy)-dt*(Fy+sy));
   const yawResidual=J*(v[2]-yawRate)-dt*(M+sm);
   // Check reaction impulses at the actual trial velocities, not a different rotor solution.
   const rotorResidual=Math.hypot(...w.map((x,i)=>inertia[i]*(x-omega[i])-dt*loads[i]+rot.impulses.reduce((s,r)=>s+r.a[i]*r.lambda,0)));
   const impulses=rot.impulses.map(r=>({...r,slip:dot(r.a,w)}));
   const frictionResidual=Math.max(0,...impulses.map(r=>{
    const den=r.a.reduce((s,x,i)=>s+x*x/inertia[i],0);
    return Math.abs(Math.max(-r.cap,Math.min(r.cap,r.lambda+r.slip/den))-r.lambda);
   }));
   if(linearResidual<1e-9&&Math.abs(yawResidual)<1e-9&&rotorResidual<1e-9&&frictionResidual<1e-10)
    return {vx:v[0],vy:v[1],yawRate:v[2],omega:w,contacts,impulses,linearResidual,yawResidual,rotorResidual,frictionResidual,iterations:k,evals};
   // Relaxation changes only the nonlinear iteration, never the accepted equations.
   v=nv;w=w.map((x,i)=>x+.7*(rot.omega[i]-x));
  }
  throw Error('drivetrain/tire/body coupling did not converge');
 }catch(e){restore();throw e;}
}
