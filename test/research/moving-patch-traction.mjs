// Diagnostic distributed tangent traction on a nominal planar patch.
// Memoryless capped viscous law; NOT the final transient brush or a calibrated
// tire. The center is the nominal rim support, not a deformed contact surface.
import {dot,cross,mul,transposeMul} from './suspension-jacobian.mjs';
import {add,scale,sub} from './suspension-dynamics-3d.mjs';
export function patchTraction({normal,axle,contact,angularJ,v,load,mu,viscosity,length,width,nx=7,ny=5}){
 if(![load,mu,viscosity,length,width].every(Number.isFinite)||load<0||mu<0||viscosity<0||length<=0||width<=0||![nx,ny].every(n=>Number.isInteger(n)&&n>0))throw Error('invalid diagnostic patch');
 const tangent=cross(axle,normal),norm=Math.hypot(...tangent);
 if(!(norm>1e-8))throw Error('degenerate patch basis');
 const fwd=scale(tangent,1/norm),lat=cross(normal,fwd),omega=mul(angularJ,v),spin=dot(omega,normal);
 const centerVelocity=mul(contact.J,v),tangentVelocity=sub(centerVelocity,scale(normal,dot(normal,centerVelocity)));
 const points=[];let sum=0;
 for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){
  const t=(i+.5)/nx,u=(j+.5)/ny,p=36*t*(1-t)*u*(1-u);
  const offset=add(scale(fwd,length*(t-.5)),scale(lat,width*(u-.5)));
  points.push({offset,p});sum+=p;
 }
 let F=[0,0,0],moment=[0,0,0],loss=0,Q=Array(v.length).fill(0),maxRatio=0;
 for(const point of points){
  const {offset}=point,weight=point.p/sum,cap=mu*load*weight;
  const local=add(tangentVelocity,scale(cross(normal,offset),spin)),speed=Math.hypot(...local);
  const magnitude=Math.min(cap,viscosity*weight*speed),force=speed>0?scale(local,-magnitude/speed):[0,0,0];
  F=add(F,force);moment=add(moment,cross(offset,force));loss-=dot(force,local);
  // Independent per-cell virtual work using the actual angular Jacobian.
  const J=contact.J.map(r=>r.slice());
  for(let j=0;j<v.length;j++){
   const a=angularJ.map(r=>r[j]),shift=cross(a,offset);
   for(let k=0;k<3;k++)J[k][j]+=shift[k];
  }
  Q=add(Q,transposeMul(J,force));
  if(cap>0)maxRatio=Math.max(maxRatio,Math.hypot(...force)/cap);
 }
 return {F,moment,Q,loss,spin,fwd,lat,tangentVelocity,maxRatio};
}
