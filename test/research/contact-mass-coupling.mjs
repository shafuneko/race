// Research: one contact, two translational DOFs and wheel rotation.
// Fixed contact frame, constant mass/inertia/radius, prescribed normal capacity.
// No force correction or ground-speed constraint. External force/torque are given.
import {fastCoupledWheelStep} from './wheel-coupling-fast.mjs';
export function coupledMassStep(b,{dt,m,vx,vy,omega,R,I,T,B,D,Fx=0,Fy=0}){
 if(![dt,m,vx,vy,omega,R,I,T,B,D,Fx,Fy].every(Number.isFinite)||!(dt>0&&m>0&&I>0&&R>0&&B>=0&&D>=0))throw Error('invalid contact mass inputs');
 const x=b.brush.x.slice(),y=b.brush.y.slice(),z=b.brush.z.slice();
 const qx=b.qx,qy=b.qy,ux=b.lastUx,uy=b.lastUy,fb=b.fallbacks;
 const restore=()=>{b.brush.x.set(x);b.brush.y.set(y);b.brush.z.set(z);b.qx=qx;b.qy=qy;b.lastUx=ux;b.lastUy=uy;b.fallbacks=fb;};
 const freeX=vx+dt*Fx/m,freeY=vy+dt*Fy/m;
 let u=freeX,v=freeY,evals=0;
 try{
  for(let k=1;k<=60;k++){
   restore();
   const o=fastCoupledWheelStep(b,{dt,Vx:u,Vy:v,R,I,omega,T,B,D});
   evals+=o.evaluations;
   const nx=freeX+dt*o.fx/m,ny=freeY+dt*o.fy/m;
   const rx=m*(u-vx)-dt*(Fx+o.fx),ry=m*(v-vy)-dt*(Fy+o.fy);
   if(Math.hypot(rx,ry)<1e-9)return {...o,vx:u,vy:v,momentumResidual:Math.hypot(rx,ry),outerIterations:k,wheelEvaluations:evals};
   u=nx;v=ny;
  }
  throw Error('contact mass coupling did not converge');
 }catch(e){restore();throw e;}
}
