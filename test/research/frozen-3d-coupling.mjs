// Frozen-configuration 15-velocity reference. No geometry advancement.
// Body twist (6), four guide rates (4), engine and wheel relative spins (5).
// Ideal road-tangent wheel axes; axial rotor inertia includes body rotation.
// Normal force/capacity prescribed. Not a complete moving 3D vehicle.
import {dot,cross,pointJacobian,mul,transposeMul,massMatrix,solveSPD} from './suspension-jacobian.mjs';
import {validateStep,vector} from './coupling-validation.mjs';
import {tireKinematics} from './tire-contact-kinematics.mjs';
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),scale=(a,s)=>a.map(x=>x*s);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function makeSystem({mass,inertiaWorld,wheels,engineAxis,engineI}){
 const M=massMatrix(mass,inertiaWorld,wheels).map(a=>[...a,0,0,0,0,0]);
 for(let i=0;i<5;i++)M.push(Array(15).fill(0));
 const rotors=[{axis:engineAxis,I:engineI},...wheels.map(w=>({axis:cross(w.n,w.fwd),I:w.I}))];
 for(let i=0;i<5;i++){
  const row=Array(15).fill(0);for(let k=0;k<3;k++)row[k+3]=rotors[i].axis[k];row[10+i]=1;
  for(let j=0;j<15;j++)for(let k=0;k<15;k++)M[j][k]+=rotors[i].I*row[j]*row[k];
 }
 const contacts=wheels.map((w,i)=>{
  const axle=rotors[i+1].axis,offset=scale(w.n,-w.R),r=add(w.center,offset);
  const J=pointJacobian(r,w.axis,i,4).map(a=>[...a,0,0,0,0,0]);
  const spin=cross(axle,offset);
  const full=J.map((a,k)=>{const b=a.slice();b[11+i]=spin[k];return b;});
  return {...w,axle,r,J,full};
 });
 return {M,contacts,rotors};
}
// Same box-constrained impulse law as rotor-only reference, now with full SPD M.
export function frictionSolve(M,free,links,dt){
 const v=free.slice(),rows=links.map(l=>{
  const a=[...Array(10).fill(0),...l.a],inv=solveSPD(M,a);
  return {...l,a,inv,den:dot(a,inv),cap:dt*l.capacity,lambda:0};
 });
 for(let k=1;k<=2000;k++){
  for(const r of rows){
   const p=clamp(r.lambda+dot(r.a,v)/r.den,-r.cap,r.cap),d=p-r.lambda;r.lambda=p;
   for(let j=0;j<v.length;j++)v[j]-=d*r.inv[j];
  }
  const res=Math.max(0,...rows.map(r=>Math.abs(clamp(r.lambda+dot(r.a,v)/r.den,-r.cap,r.cap)-r.lambda)));
  if(res<1e-12)return {v,rows};
 }
 throw Error('full mass friction solve did not converge');
}
export function coupledFrozenStep(sys,v0,{dt,normal,capacity,torque,links,external=Array(15).fill(0),treadMode='relative'}){
 const {M,contacts}=sys;
 validateStep({dt,v:v0,torque,external,links});vector(normal,4,'normal',{nonnegative:true});vector(capacity,4,'capacity',{nonnegative:true});
 if(!['relative','absolute'].includes(treadMode))throw Error('unknown tread mode');
 const snapshots=contacts.map(({b})=>({x:b.brush.x.slice(),y:b.brush.y.slice(),z:b.brush.z.slice(),qx:b.qx,qy:b.qy,ux:b.lastUx,uy:b.lastUy,fb:b.fallbacks}));
 const restore=()=>contacts.forEach(({b},i)=>{const s=snapshots[i];b.brush.x.set(s.x);b.brush.y.set(s.y);b.brush.z.set(s.z);b.qx=s.qx;b.qy=s.qy;b.lastUx=s.ux;b.lastUy=s.uy;b.fallbacks=s.fb;});
 const ext=external.slice();for(let i=0;i<5;i++)ext[10+i]+=torque[i];
 for(let i=0;i<4;i++)for(let j=0;j<15;j++)ext[j]+=transposeMul(contacts[i].full,scale(contacts[i].n,normal[i]))[j];
 let v=frictionSolve(M,add(v0,solveSPD(M,scale(ext,dt))),links,dt).v;
 try{
  for(let k=1;k<=150;k++){
   restore();let Q=ext.slice();
   const tire=contacts.map((a,i)=>{
    const kinematics=tireKinematics(a,v,i,treadMode),lat=a.axle;
    const o=a.b.step(dt,kinematics.vx,kinematics.vy,kinematics.tread,capacity[i]);
    const F=add(scale(a.fwd,o.fx),scale(lat,o.fy)),q=transposeMul(a.full,F);
    Q=add(Q,q);
    return {...o,F,q,kinematics,pointVelocity:mul(a.full,v)};
   });
   const rot=frictionSolve(M,add(v0,solveSPD(M,scale(Q,dt))),links,dt);
   const impulses=rot.rows.map(r=>({...r,slip:dot(r.a,v)}));
   let res=sub(mul(M,sub(v,v0)),scale(Q,dt));
   for(const r of impulses)res=add(res,scale(r.a,r.lambda));
   const residual=Math.hypot(...res),frictionResidual=Math.max(0,...impulses.map(r=>Math.abs(clamp(r.lambda+r.slip/r.den,-r.cap,r.cap)-r.lambda)));
   if(residual<1e-9&&frictionResidual<1e-10)return {v,tire,impulses,residual,frictionResidual,iterations:k,externalPower:dot(ext,v)};
   v=add(v,scale(sub(rot.v,v),.65));
  }
  throw Error('frozen 15 velocity coupling did not converge');
 }catch(e){restore();throw e;}
}
