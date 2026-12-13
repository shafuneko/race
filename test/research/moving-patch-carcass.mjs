// Uniform two-axis carcass translation, co-rotating patch frame.
// End-step brush force = K*q1+C*u, q1=q0+dt*u. No torsional carcass mode.
import {materialTrial} from './brush-material.mjs';
import {advancePatch,historyEnergy} from './moving-history-patch.mjs';
import {dot} from './suspension-jacobian.mjs';
export function carcassPatch(p,{Kx=180000,Ky=140000,Cx=5000,Cy=5000,offset='nominal'}={}){
 if(![Kx,Ky,Cx,Cy].every(x=>Number.isFinite(x)&&x>0))throw Error('invalid carcass');
 if(!['nominal','shear'].includes(offset)||offset==='shear'&&p.resolution?.scheme!=='tread')
   throw Error('invalid shear model');
 return {...p,carcass:{K:[Kx,Ky],C:[Cx,Cy],offset}};
}
export const freshCarcass=h=>({...h,q:[0,0],u:[0,0]});
export function totalPatchEnergy(p,h){return historyEnergy(p,h)+(p.carcass?.K.reduce((s,k,i)=>s+.5*k*h.q[i]**2,0)??0);}
// The midpoint option pairs the average spring force with the same
// translation used to drive the brush in the discrete-gradient reference.
export function advanceCarcass(p,h,g,v,load,dt,midpoint=false){
 if(!p.carcass)return advancePatch(p,h,g,v,load,dt);
 const {K,C}=p.carcass;
 if(![...(h.q??[]),...(h.u??[])].every(Number.isFinite)||h.q?.length!==2||h.u?.length!==2)throw Error('invalid carcass history');
 const prepared=p.transport==='material'?materialTrial(p,h,g,v,load,dt):null;
 const evalAt=u=>{
  const b=prepared?prepared(u):advancePatch(p,h,g,v,load,dt,u),f=[dot(b.F,g.fwd),dot(b.F,g.lat)],q=h.q.map((x,i)=>x+dt*u[i]);
  const r=f.map((x,i)=>x-K[i]*(midpoint?(q[i]+h.q[i])/2:q[i])-C[i]*u[i]);return {b,u,q,f,r,norm:Math.hypot(...r)};
 };
 let a=evalAt(h.u),evaluations=1;
 for(let k=0;k<24;k++){
  if(a.norm<1e-8){
   const carcassDamping=dt*C.reduce((s,c,i)=>s+c*a.u[i]**2,0),carcassTemporal=midpoint?0:.5*dt*dt*K.reduce((s,c,i)=>s+c*a.u[i]**2,0);
   const history={...a.b.history,q:a.q,u:a.u},energy=totalPatchEnergy(p,history),work=a.b.work+dt*dot(a.f,a.u);
   const balance=energy-totalPatchEnergy(p,h)+a.b.plastic+a.b.temporal+(a.b.release??0)+a.b.upwind+a.b.outflow+carcassDamping+carcassTemporal-work;
   return {...a.b,history,energy,work,balance,carcassDamping,carcassTemporal,interfaceResidual:a.norm,interfaceWork:dt*dot(a.r,a.u),evaluations};
  }
  const d=a.u.map(x=>1e-5*Math.max(1,Math.abs(x))),b=evalAt([a.u[0]+d[0],a.u[1]]),c=evalAt([a.u[0],a.u[1]+d[1]]);evaluations+=2;
  const A=(b.r[0]-a.r[0])/d[0],B=(c.r[0]-a.r[0])/d[1],C1=(b.r[1]-a.r[1])/d[0],D=(c.r[1]-a.r[1])/d[1],det=A*D-B*C1;
  if(!Number.isFinite(det)||Math.abs(det)<1e-6)break;
  const du=[(-D*a.r[0]+B*a.r[1])/det,(C1*a.r[0]-A*a.r[1])/det];let accepted=false;
  for(let j=0;j<16;j++){const b=evalAt(a.u.map((x,i)=>x+2**(-j)*du[i]));evaluations++;if(b.norm<a.norm){a=b;accepted=true;break;}}
  if(!accepted)break;
 }
 throw Error('moving carcass interface did not converge: '+a.norm);
}
