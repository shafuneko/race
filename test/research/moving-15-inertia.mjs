// Moving 15-velocity inertial reference, no ground contact or steering.
// Body-fixed straight guides and rotor axes. Rotor transverse inertia is
// either omitted or included in the specified body inertia; axial only here.
// World linear/angular velocity, relative shaft spins. Quaternion xyzw.
import {dot,cross,pointJacobian,mul,transposeMul,massMatrix,solveSPD} from './suspension-jacobian.mjs';
import {diskContact} from './moving-disk-contact.mjs';
import {huntCrossley} from './normal-impact-hc.mjs';
import {rotate,add,scale,sub} from './suspension-dynamics-3d.mjs';
const unit=q=>scale(q,1/Math.hypot(...q));
const zeros=n=>Array(n).fill(0);
// y: position 3, quaternion 4, travel 4, shaft angles 5,
// generalized velocity 15, actuator work 1, damping loss 1.
export function movingGeometry(p,y){
 const pos=y.slice(0,3),q=unit(y.slice(3,7)),s=y.slice(7,11),v=y.slice(16,31),V=v.slice(0,3),w=v.slice(3,6);
 const basis=[[1,0,0],[0,1,0],[0,0,1]].map(a=>rotate(q,a));
 const inertia=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>basis.reduce((a,b,k)=>a+p.inertia[k]*b[i]*b[j],0)));
 const wheels=p.wheels.map((a,i)=>{
  const axis=rotate(q,a.axis),center=rotate(q,add(a.base,scale(a.axis,s[i])));
  const J=pointJacobian(center,axis,i,4).map(r=>[...r,...zeros(5)]);
  const velocity=mul(J,v),bias=add(cross(w,cross(w,center)),scale(cross(w,axis),2*v[6+i]));
  return {...a,axis,center,J,velocity,bias};
 });
 const M=massMatrix(p.mass,inertia,wheels).map(r=>[...r,...zeros(5)]);
 for(let i=0;i<5;i++)M.push(zeros(15));
 const rotors=p.rotors.map((a,i)=>{
  const axis=rotate(q,a.axis),row=zeros(15);for(let j=0;j<3;j++)row[3+j]=axis[j];row[10+i]=1;
  const spin=dot(row,v),L=scale(axis,a.I*spin);
  for(let j=0;j<15;j++)for(let k=0;k<15;k++)M[j][k]+=a.I*row[j]*row[k];
  return {...a,axis,row,spin,L};
 });
 const contacts=p.road?wheels.map((a,i)=>{
  const c=diskContact({pos,center:a.center,guide:a.axis,axle:rotors[i+1].axis,radius:a.radius,n:p.road.n,height:p.road.height??0,v,index:i});
  const f=huntCrossley({k:a.tireK,alpha:a.hcAlpha,d:c.depth,u:-c.vn});
  return {...c,N:f.N,loss:f.loss,F:scale(p.road.n,f.N),storage:.5*a.tireK*Math.max(0,c.depth)**2};
 }):[];
 return {pos,q,s,v,V,w,inertia,wheels,rotors,M,contacts};
}
export function evaluateMoving(p,y,torque=zeros(5)){
 const g=movingGeometry(p,y),{pos,q,s,v,V,w,inertia,wheels,rotors,M,contacts}=g,gravity=p.gravity;
 let Q=[...scale(gravity,p.mass),...scale(cross(w,mul(inertia,w)),-1),...zeros(4),...torque],loss=0;
 for(let i=0;i<4;i++){
  const a=wheels[i];Q=add(Q,transposeMul(a.J,scale(sub(gravity,a.bias),a.mass)));
  Q[6+i]+=-a.k*(s[i]-a.rest)-a.c*v[6+i];loss+=a.c*v[6+i]**2;
 }
 // For each rotor, absolute axial spin derivative = row*vdot,
 // because (w cross axis) dot w = 0. Angular momentum derivative
 // additionally contains w cross L; this is the body gyro bias.
 for(const a of rotors){const gyro=cross(w,a.L);for(let j=0;j<3;j++)Q[3+j]-=gyro[j];}
 for(const a of contacts){Q=add(Q,transposeMul(a.J,a.F));loss+=a.loss;}
 const acc=solveSPD(M,Q),A=acc.slice(0,3),aw=acc.slice(3,6);
 const power=dot(torque,v.slice(10));
 // Independent physical derivatives of particle and rotor invariants.
 let Pdot=scale(A,p.mass),Ldot=add(cross(pos,Pdot),add(mul(inertia,aw),cross(w,mul(inertia,w))));
 let Edot=p.mass*dot(V,sub(A,gravity))+dot(w,mul(inertia,aw));
 let gravityForce=scale(gravity,p.mass),gravityMoment=cross(pos,gravityForce);
 for(let i=0;i<4;i++){
  const a=wheels[i],r=add(pos,a.center),pa=add(mul(a.J,acc),a.bias),f=scale(pa,a.mass),gf=scale(gravity,a.mass);
  Pdot=add(Pdot,f);Ldot=add(Ldot,cross(r,f));gravityForce=add(gravityForce,gf);gravityMoment=add(gravityMoment,cross(r,gf));
  Edot+=a.mass*dot(a.velocity,sub(pa,gravity))+a.k*(s[i]-a.rest)*v[6+i];
 }
 for(const a of rotors){
  const spinDot=dot(a.row,acc);Ldot=add(Ldot,add(scale(a.axis,a.I*spinDot),cross(w,a.L)));
  Edot+=a.I*a.spin*spinDot;
 }
 // External contact wrench about world origin, and derivative of normal
 // potential from support geometry (the depth derivative is -vn).
 for(let i=0;i<contacts.length;i++){
  const a=contacts[i];gravityForce=add(gravityForce,a.F);gravityMoment=add(gravityMoment,cross(a.point,a.F));
  Edot-=wheels[i].tireK*Math.max(0,a.depth)*a.vn;
 }
 const qr=[...scale(add(scale(w,q[3]),cross(w,q.slice(0,3))),.5),-.5*dot(w,q.slice(0,3))];
 return {rate:[...V,...qr,...v.slice(6),...acc,power,loss],acc,
  forceResidual:Math.hypot(...sub(mul(M,acc),Q)),
  powerResidual:Edot+loss-power,
  momentumRateResidual:Math.hypot(...sub(Pdot,gravityForce)),
  angularRateResidual:Math.hypot(...sub(Ldot,gravityMoment))};
}
export function movingStep(p,y,dt,torque=zeros(5)){
 const f=z=>evaluateMoving(p,z,torque).rate,a=f(y),b=f(add(y,scale(a,dt/2))),c=f(add(y,scale(b,dt/2))),d=f(add(y,scale(c,dt)));
 const out=add(y,scale(add(add(a,scale(b,2)),add(scale(c,2),d)),dt/6));
 out.splice(3,4,...unit(out.slice(3,7)));return out;
}
export function movingInvariants(p,y){
 const {pos,s,V,w,inertia,wheels,rotors,M,v,contacts}=movingGeometry(p,y);
 let P=scale(V,p.mass),L=add(cross(pos,P),mul(inertia,w)),T=.5*p.mass*dot(V,V)+.5*dot(w,mul(inertia,w)),U=-p.mass*dot(p.gravity,pos);
 for(let i=0;i<4;i++){
  const a=wheels[i],r=add(pos,a.center),pv=scale(a.velocity,a.mass);
  P=add(P,pv);L=add(L,cross(r,pv));T+=.5*a.mass*dot(a.velocity,a.velocity);
  U+=-a.mass*dot(p.gravity,r)+.5*a.k*(s[i]-a.rest)**2;
 }
 for(const a of rotors){L=add(L,a.L);T+=.5*a.I*a.spin*a.spin;}
 for(const a of contacts)U+=a.storage;
 return {P,L,T,U,E:T+U,work:y[31],loss:y[32],kineticError:T-.5*dot(v,mul(M,v))};
}
