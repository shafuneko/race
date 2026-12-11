// Planar four-contact reference: frozen geometry and contact frames per step.
// World axes X,Y; positive yaw is counterclockwise. Each wheel's local x is forward.
// All four contact forces and the body twist are solved at the same end-step velocity.
import {fastCoupledWheelStep} from './wheel-coupling-fast.mjs';
export function coupledPlanarStep(wheels,{dt,m,J,vx,vy,yawRate,Fx=0,Fy=0,M=0}){
 const snapshots=wheels.map(({b})=>({x:b.brush.x.slice(),y:b.brush.y.slice(),z:b.brush.z.slice(),qx:b.qx,qy:b.qy,ux:b.lastUx,uy:b.lastUy,fb:b.fallbacks}));
 const restore=()=>{for(let i=0;i<wheels.length;i++){
  const b=wheels[i].b,s=snapshots[i];b.brush.x.set(s.x);b.brush.y.set(s.y);b.brush.z.set(s.z);b.qx=s.qx;b.qy=s.qy;b.lastUx=s.ux;b.lastUy=s.uy;b.fallbacks=s.fb;
 }};
 const freeX=vx+dt*Fx/m,freeY=vy+dt*Fy/m,freeW=yawRate+dt*M/J;
 let u=freeX,v=freeY,w=freeW,totalEvaluations=0;
 try{
  for(let k=1;k<=80;k++){
   restore();let sx=0,sy=0,sm=0;
   const contacts=wheels.map(a=>{
    const c=Math.cos(a.angle),s=Math.sin(a.angle),px=u-w*a.y,py=v+w*a.x;
    const o=fastCoupledWheelStep(a.b,{dt,Vx:c*px+s*py,Vy:-s*px+c*py,R:a.R,I:a.I,omega:a.omega,T:a.T,B:a.B,D:a.D});
    totalEvaluations+=o.evaluations;
    const x=c*o.fx-s*o.fy,y=s*o.fx+c*o.fy,torque=a.x*y-a.y*x;
    sx+=x;sy+=y;sm+=torque;
    return {...o,worldFx:x,worldFy:y,yawTorque:torque};
   });
   const rx=m*(u-vx)-dt*(Fx+sx),ry=m*(v-vy)-dt*(Fy+sy),rw=J*(w-yawRate)-dt*(M+sm);
   if(Math.hypot(rx,ry)<1e-9&&Math.abs(rw)<1e-9)
    return {vx:u,vy:v,yawRate:w,contacts,linearResidual:Math.hypot(rx,ry),yawResidual:rw,outerIterations:k,totalEvaluations};
   u=freeX+dt*sx/m;v=freeY+dt*sy/m;w=freeW+dt*sm/J;
  }
  throw Error('planar four-contact coupling did not converge');
 }catch(e){restore();throw e;}
}
