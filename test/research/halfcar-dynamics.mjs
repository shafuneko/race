// Independent roll-plane reference: body lateral/heave/roll + two wheel travels.
// Exact moving-configuration point-mass inertia for straight suspension guide paths.
// SI units; positive roll is CCW in the lateral/up plane.
import {dot,mul,transposeMul,solveSPD} from './suspension-jacobian.mjs';
const g=9.81;
const add=(a,b)=>a.map((x,i)=>x+b[i]),scale=(a,s)=>a.map(x=>x*s);
export function makeHalfCar(slope=0){
 const p={m:600,J:350,mu:40,R:.3,kt:200000,ct:700,ks:30000,cs:1800,arb:6000,s0:.25,track:1.5,slope};
 p.rest=p.s0+p.m*g/(2*p.ks);
 p.y0=p.R-(p.m/2+p.mu)*g/p.kt+p.s0;
 return p;
}
function geometry(p,q,v){
 const c=Math.cos(q[2]),s=Math.sin(q[2]),rot=([x,y])=>[c*x-s*y,s*x+c*y];
 return [1,-1].map((side,i)=>{
  const j=3+i,a=rot([-side*p.slope,-1]),r=rot([side*p.track/2-side*p.slope*q[j],-q[j]]);
  const J=[[1,0,-r[1],0,0],[0,1,r[0],0,0]];J[0][j]=a[0];J[1][j]=a[1];
  const u=mul(J,v),w=v[2],sd=v[j];
  // Jdot*qdot = centripetal + 2*omega cross travel velocity.
  const bias=[-w*w*r[0]-2*w*sd*a[1],-w*w*r[1]+2*w*sd*a[0]];
  return {j,r,J,u,bias,y:q[1]+r[1]};
 });
}
export function evaluate(p,q,v,load=[0,0,0]){
 const wheels=geometry(p,q,v),A=Array.from({length:5},()=>Array(5).fill(0));
 A[0][0]=A[1][1]=p.m;A[2][2]=p.J;
 let Q=[load[0],load[1]-p.m*g,load[2],0,0],C=Array(5).fill(0);
 let U=p.m*g*q[1],K=.5*p.m*(v[0]**2+v[1]**2)+.5*p.J*v[2]**2,diss=0;
 const diff=q[3]-q[4];U+=.5*p.arb*diff*diff;Q[3]-=p.arb*diff;Q[4]+=p.arb*diff;
 const contacts=[];
 for(const w of wheels){
  const {j,J,u,bias,y}=w;
  for(let k=0;k<5;k++)for(let l=0;l<5;l++)for(let a=0;a<2;a++)A[k][l]+=p.mu*J[a][k]*J[a][l];
  const compression=Math.max(0,p.R-y),rate=-u[1];
  const elastic=p.kt*compression,N=compression>0?Math.max(0,elastic+p.ct*rate):0;
  const Fs=p.ks*(p.rest-q[j])-p.cs*v[j];
  Q=add(Q,transposeMul(J,[0,N-p.mu*g]));Q[j]+=Fs;
  C=add(C,transposeMul(J,scale(bias,p.mu)));
  K+=.5*p.mu*dot(u,u);
  U+=p.mu*g*y+.5*p.kt*compression**2+.5*p.ks*(p.rest-q[j])**2;
  // Unilateral normal law: on opening, clamping negative force dissipates
  // the stored spring energy which cannot be returned as tensile work.
  const tireD=compression>0?(N-elastic)*rate:0;
  diss+=tireD+p.cs*v[j]**2;
  contacts.push({N,compression,tireD});
 }
 const rhs=add(Q,scale(C,-1)),a=solveSPD(A,rhs);
 const residual=Math.hypot(...add(mul(A,a),scale(rhs,-1)));
 const power=dot(load,v.slice(0,3));
 // Independent instantaneous energy derivative, using actual particle acceleration.
 let Edot=p.m*(v[0]*a[0]+v[1]*a[1])+p.J*v[2]*a[2]+p.m*g*v[1]+p.arb*diff*(v[3]-v[4]);
 for(let i=0;i<2;i++){
  const w=wheels[i],j=w.j,acc=add(mul(w.J,a),w.bias),c=contacts[i];
  Edot+=p.mu*dot(w.u,acc)+p.mu*g*w.u[1]-p.kt*c.compression*w.u[1]-p.ks*(p.rest-q[j])*v[j];
 }
 return {a,E:K+U,power,diss,contacts,residual,powerResidual:Edot+diss-power};
}
// RK4 reference, including external work and integrated dissipation as states.
// No position/velocity clipping. Not a claim of unconditional stability.
export function step(p,z,t,dt,load){
 const f=(z,t)=>{
  const q=z.slice(0,5),v=z.slice(5,10),o=evaluate(p,q,v,load(t));
  return [...v,...o.a,o.power,o.diss];
 };
 const k1=f(z,t),k2=f(add(z,scale(k1,dt/2)),t+dt/2),k3=f(add(z,scale(k2,dt/2)),t+dt/2),k4=f(add(z,scale(k3,dt)),t+dt);
 return z.map((x,i)=>x+dt*(k1[i]+2*k2[i]+2*k3[i]+k4[i])/6);
}
