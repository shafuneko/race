// Independent 3D extension of roll-plane reference. Straight body-local guides.
// Sprung rigid body plus four unsprung point masses; no wheel spin/tangential contact.
import {dot,cross,pointJacobian,mul,transposeMul,massMatrix,solveSPD} from './suspension-jacobian.mjs';
export const add=(a,b)=>a.map((x,i)=>x+b[i]),scale=(a,s)=>a.map(x=>x*s),sub=(a,b)=>add(a,scale(b,-1));
const unit=q=>scale(q,1/Math.hypot(...q));
export function rotate(q,v){const u=q.slice(0,3),t=scale(cross(u,v),2);return add(v,add(scale(t,q[3]),cross(u,t)));}
// State: world position 3, quaternion xyzw 4, travel 4, world body v 3,
// world angular velocity 3, travel rate 4, dissipated energy 1.
export function geometry(p,y){
 const pos=y.slice(0,3),q=unit(y.slice(3,7)),s=y.slice(7,11),v=y.slice(11,21),w=v.slice(3,6);
 const basis=[[1,0,0],[0,1,0],[0,0,1]].map(a=>rotate(q,a));
 const inertia=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>basis.reduce((a,b,k)=>a+p.inertia[k]*b[i]*b[j],0)));
 const wheels=p.wheels.map((a,i)=>{
  const axis=rotate(q,a.axis),center=rotate(q,add(a.base,scale(a.axis,s[i])));
  const J=pointJacobian(center,axis,i,4),velocity=mul(J,v);
  const bias=add(cross(w,cross(w,center)),scale(cross(w,axis),2*v[6+i]));
  const depth=p.ground?Math.max(0,a.radius-pos[1]-center[1]):0;
  const Fz=depth>0?Math.max(0,a.tireK*depth-a.tireC*velocity[1]):0;
  return {...a,axis,center,J,velocity,bias,depth,Fz};
 });
 return {pos,q,s,v,w,inertia,wheels};
}
export function evaluate(p,y){
 const g=geometry(p,y),{q,s,v,w,inertia,wheels}=g,gravity=[0,-p.gravity,0];
 const A=massMatrix(p.mass,inertia,wheels);
 let Q=[...scale(gravity,p.mass),...scale(cross(w,mul(inertia,w)),-1),0,0,0,0],loss=0;
 for(let i=0;i<4;i++){
  const a=wheels[i],f=add(scale(sub(gravity,a.bias),a.mass),[0,a.Fz,0]);
  Q=add(Q,transposeMul(a.J,f));Q[6+i]+=-a.k*(s[i]-a.rest)-a.c*v[6+i];
  loss+=a.c*v[6+i]**2;
  if(a.depth>0)loss+=(a.tireK*a.depth-a.Fz)*a.velocity[1];
 }
 const acc=solveSPD(A,Q);
 // Independent continuous energy rate from actual acceleration of each mass.
 let Edot=p.mass*dot(v.slice(0,3),sub(acc.slice(0,3),gravity))+dot(w,mul(inertia,acc.slice(3,6)));
 for(let i=0;i<4;i++){
  const a=wheels[i],pa=add(mul(a.J,acc),a.bias);
  Edot+=a.mass*dot(a.velocity,sub(pa,gravity))+a.k*(s[i]-a.rest)*v[6+i]-a.tireK*a.depth*a.velocity[1];
 }
 const qr=[...scale(add(scale(w,q[3]),cross(w,q.slice(0,3))),.5),-.5*dot(w,q.slice(0,3))];
 return {rate:[...v.slice(0,3),...qr,...v.slice(6),...acc,loss],powerResidual:Edot+loss,forceResidual:Math.hypot(...sub(mul(A,acc),Q)),loss};
}
export function step(p,y,dt){
 const f=z=>evaluate(p,z).rate,a=f(y),b=f(add(y,scale(a,dt/2))),c=f(add(y,scale(b,dt/2))),d=f(add(y,scale(c,dt)));
 const out=add(y,scale(add(add(a,scale(b,2)),add(scale(c,2),d)),dt/6));
 out.splice(3,4,...unit(out.slice(3,7)));return out;
}
export function invariants(p,y){
 const {pos,s,v,w,inertia,wheels}=geometry(p,y),V=v.slice(0,3);
 let E=.5*p.mass*dot(V,V)+.5*dot(w,mul(inertia,w))+p.mass*p.gravity*pos[1];
 let P=scale(V,p.mass),L=add(cross(pos,P),mul(inertia,w));
 for(let i=0;i<4;i++){
  const a=wheels[i],r=add(pos,a.center),pv=scale(a.velocity,a.mass);
  P=add(P,pv);L=add(L,cross(r,pv));
  E+=.5*a.mass*dot(a.velocity,a.velocity)+a.mass*p.gravity*r[1]+.5*a.k*(s[i]-a.rest)**2+.5*a.tireK*a.depth**2;
 }
 return {E,P,L,loss:y[21],minLoad:Math.min(...wheels.map(a=>a.Fz)),maxLoad:Math.max(...wheels.map(a=>a.Fz))};
}
