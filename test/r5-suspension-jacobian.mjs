import assert from 'node:assert/strict';
import {dot,cross,pointJacobian,mul,transposeMul,massMatrix,solveSPD} from './research/suspension-jacobian.mjs';
const rad=Math.PI/180,add=(a,b)=>a.map((v,i)=>v+b[i]),scale=(a,s)=>a.map(v=>v*s),sub=(a,b)=>add(a,scale(b,-1));
let count=0,maxPower=0,maxForce=0,maxMoment=0,maxKinetic=0,maxImpulse=0,maxEnergy=0,maxFiniteDiff=0;
for(const roll of [-8,0,8])for(const pitch of [-4,0,4])for(const bank of [-10,0,10])for(const link of [false,true])for(const travel of [-.06,0,.06]){
 const cr=Math.cos(roll*rad),sr=Math.sin(roll*rad),cp=Math.cos(pitch*rad),sp=Math.sin(pitch*rad);
 const rot=a=>{const x=cp*a[0]+sp*a[2],y=a[1],z=-sp*a[0]+cp*a[2];return [cr*x-sr*y,sr*x+cr*y,z];};
 // body local x lateral, y up, z forward. Synthetic derivatives, not measured geometry.
 const mass=1120,diag=[1800,2100,500],axes=[[1,0,0],[0,1,0],[0,0,1]].map(rot);
 const I=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>axes.reduce((s,a,k)=>s+diag[k]*a[i]*a[j],0)));
 const normal=[-Math.sin(bank*rad),Math.cos(bank*rad),0];
 const wheels=[1,-1].flatMap(front=>[1,-1].map(side=>{
  const axis=rot(link?[-side*.12,-1,front*.08]:[0,-1,0]);
  const center=add(rot([side*.76,-.24,front*1.25]),scale(axis,travel));
  const contact=sub(center,scale(normal,.30));
  return {center,contact,axis,mass:45,force:add(scale(normal,3000+side*450),[side*600,0,front*900])};
 }));
 const v=[3,.4,15,.2,-.3,.15,.12,-.25,.08,-.18],n=10;
 const A=massMatrix(mass,I,wheels);
 const K=.5*dot(v,mul(A,v));
 const directK=.5*mass*dot(v.slice(0,3),v.slice(0,3))+.5*dot(v.slice(3,6),mul(I,v.slice(3,6)))+wheels.reduce((s,w,i)=>{const u=mul(pointJacobian(w.center,w.axis,i,4),v);return s+.5*w.mass*dot(u,u);},0);
 maxKinetic=Math.max(maxKinetic,Math.abs(K-directK));assert.ok(Math.abs(K-directK)<1e-8);
 let Q=Array(n).fill(0),force=[0,0,0],moment=[0,0,0],power=0;
 for(let i=0;i<4;i++){
  const w=wheels[i],j=pointJacobian(w.contact,w.axis,i,4),u=mul(j,v);
  const direct=add(add(v.slice(0,3),cross(v.slice(3,6),w.contact)),scale(w.axis,v[6+i]));
  assert.ok(Math.hypot(...sub(u,direct))<1e-12);
  const g=transposeMul(j,w.force);
  assert.ok(Math.abs(g[6+i]-dot(w.axis,w.force))<1e-10);
  Q=add(Q,g);force=add(force,w.force);moment=add(moment,cross(w.contact,w.force));power+=dot(w.force,u);
  // Independent finite difference of the instantaneous point trajectory.
  const eps=1e-7,ww=v.slice(3,6),angle=Math.hypot(...ww)*eps,unit=scale(ww,1/Math.hypot(...ww));
  const shifted=add(w.contact,scale(w.axis,eps*v[6+i]));
  const next=add(scale(v.slice(0,3),eps),add(add(scale(shifted,Math.cos(angle)),scale(cross(unit,shifted),Math.sin(angle))),scale(unit,dot(unit,shifted)*(1-Math.cos(angle)))));
  const fd=scale(sub(next,w.contact),1/eps);
  maxFiniteDiff=Math.max(maxFiniteDiff,Math.hypot(...sub(fd,u)));
  assert.ok(Math.hypot(...sub(fd,u))<1e-6);
 }
 const pe=Math.abs(dot(Q,v)-power),fe=Math.hypot(...sub(Q.slice(0,3),force)),me=Math.hypot(...sub(Q.slice(3,6),moment));
 maxPower=Math.max(maxPower,pe);maxForce=Math.max(maxForce,fe);maxMoment=Math.max(maxMoment,me);
 assert.ok(pe<1e-8&&fe<1e-9&&me<1e-9);
 // Frozen configuration impulse: no Coriolis terms or time-varying mass matrix.
 const dt=.001,delta=solveSPD(A,scale(Q,dt)),next=add(v,delta);
 const impulse=Math.hypot(...sub(mul(A,delta),scale(Q,dt)));
 // Exact discrete midpoint work for fixed M and prescribed constant Q.
 const residual=.5*dot(next,mul(A,next))-K-dt*dot(Q,scale(add(v,next),.5));
 maxImpulse=Math.max(maxImpulse,impulse);maxEnergy=Math.max(maxEnergy,Math.abs(residual));
 assert.ok(impulse<1e-9&&Math.abs(residual)<1e-8);
 count++;
}
console.log(JSON.stringify({case:'suspensionJacobian',count,maxPower,maxForce,maxMoment,maxKinetic,maxImpulse,maxEnergy,maxFiniteDiff}));
console.log('PASS suspension Jacobian virtual work, inertia and frozen impulse identity');
