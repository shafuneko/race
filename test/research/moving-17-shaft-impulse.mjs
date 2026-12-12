// Research: split integration of smooth moving dynamics and shaft friction.
// At each impulse configuration, solve all 17 velocities simultaneously.
// This is not a monolithic contact / friction / geometry time integrator.
import {dot,mul,solveSPD} from './suspension-jacobian.mjs';
import {add,sub,scale} from './suspension-dynamics-3d.mjs';
import {uprightGeometry,uprightStep,uprightInvariants} from './moving-17-upright.mjs';
const Z=n=>Array(n).fill(0),clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
export function shaftImpulse17(p,y,links,dt){
 if(!Number.isFinite(dt)||dt<=0||!Array.isArray(links))throw Error('invalid shaft impulse input');
 const {M,v:before}=uprightGeometry(p,y),o=solveShaftMetric17(M,before,links,dt),out=y.slice();
 out.splice(18,17,...o.v);out[36]+=o.physical+o.numerical;
 return {...o,state:out};
}
export function solveShaftMetric17(M,before,links,dt){
 if(!Number.isFinite(dt)||dt<=0||!Array.isArray(links))throw Error('invalid shaft impulse input');
 const v=before.slice();
 if(!before.every(Number.isFinite))throw Error('invalid shaft velocity');
 const rows=links.map(l=>{
  if(!l||!Array.isArray(l.a)||l.a.length!==5||!Array.from(l.a).every(Number.isFinite)||!l.a.some(x=>x!==0)||!Number.isFinite(l.capacity)||l.capacity<0)throw Error('invalid shaft link');
  const a=[...Z(10),...l.a,0,0],inv=solveSPD(M,a),den=dot(a,inv),cap=dt*l.capacity;
  if(!(den>0&&Number.isFinite(den)&&Number.isFinite(cap)))throw Error('invalid shaft metric');
  return {name:l.name,a,inv,den,cap,lambda:0};
 });
 let residual=Infinity,iterations=0;
 for(let k=1;k<=2000;k++){
  for(const r of rows){
   const next=clamp(r.lambda+dot(r.a,v)/r.den,-r.cap,r.cap),d=next-r.lambda;r.lambda=next;
   for(let j=0;j<17;j++)v[j]-=d*r.inv[j];
  }
  residual=Math.max(0,...rows.map(r=>Math.abs(clamp(r.lambda+dot(r.a,v)/r.den,-r.cap,r.cap)-r.lambda)));
  iterations=k;if(residual<1e-12)break;
 }
 if(!(residual<1e-12))throw Error('shaft impulse did not converge');
 const dv=sub(v,before),momentum=mul(M,dv);
 let eq=momentum.slice(),physical=0;
 for(const r of rows){r.slip=dot(r.a,v);eq=add(eq,scale(r.a,r.lambda));physical+=r.lambda*r.slip;}
 const numerical=.5*dot(dv,momentum);
 // Existing moving state loss accumulates both physical and numerical
 // impulse dissipation; separately return both to the caller.
 return {v,rows,residual,iterations,physical,numerical,momentumResidual:Math.hypot(...eq),kineticChange:.5*dot(v,mul(M,v))-.5*dot(before,mul(M,before))};
}
export function splitShaftStep(p,y,dt,torque,links){
 const smooth=uprightStep(p,y,dt,torque);
 const impulse=shaftImpulse17(p,smooth,links,dt);
 return {...impulse,smooth};
}
