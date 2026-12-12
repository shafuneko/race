// Conservative piecewise-linear L2 remap on a fixed rectangular patch.
// Stress represented by mean and slope in normalized cell coordinate [-.5,.5].
// First-order operator split: transport, then local BE return. Not an exact
// nonlinear characteristic integrator; source acts for full dt on new inflow.
import {dot,cross,mul} from './suspension-jacobian.mjs';
import {add,scale} from './suspension-dynamics-3d.mjs';
import {returnMultiplier} from './brush-return-fast.mjs';
const G=1/(2*Math.sqrt(3)),Z=n=>Array(n).fill(0);
export function linearEnergy(p,h){let E=0;for(let i=0;i<p.n;i++)E+=.5*((h.x[i]**2+h.bx[i]**2/12)/p.kx+(h.y[i]**2+h.by[i]**2/12)/p.ky)/p.n;return E;}
// Signed shift in units of cell width. Independent squared projection error
// and outflow integrated by two Gauss points on each affine overlap.
export function remapLinear(p,h,shift){
 const {nx,ny,n,kx,ky}=p,a={x:Z(n),y:Z(n),bx:Z(n),by:Z(n),z:Z(n)};
 let remap=0,outflow=0;
 const sample=(j,lo,hi,fn)=>{if(hi<=lo)return;const mid=(lo+hi)/2,d=hi-lo;for(const t of [mid-d*G,mid+d*G])fn(t,d/2);};
 const density=(i,t)=>.5*((h.x[i]+h.bx[i]*t)**2/kx+(h.y[i]+h.by[i]*t)**2/ky);
 for(let j=0;j<ny;j++){
  for(let i=0;i<nx;i++){
   const k=j*nx+i,lo=i-shift,hi=lo+1,overlaps=[];
   const fresh=Math.max(0,Math.min(hi,0)-lo)+Math.max(0,hi-Math.max(lo,nx));
   a.z[k]=Math.min(1,fresh);
   for(let u=Math.max(0,Math.floor(lo));u<Math.min(nx,Math.ceil(hi));u++){
    const l=Math.max(lo,u),r=Math.min(hi,u+1),q=j*nx+u;if(r<=l)continue;
    overlaps.push([q,u,l,r]);a.z[k]+=(r-l)*h.z[q];
    sample(u,l,r,(t,w)=>{const x=h.x[q]+h.bx[q]*(t-u-.5),y=h.y[q]+h.by[q]*(t-u-.5),s=t-lo-.5;a.x[k]+=w*x;a.y[k]+=w*y;a.bx[k]+=12*w*s*x;a.by[k]+=12*w*s*y;});
   }
   // New inflow stress is zero. All overlap and fresh intervals contribute
   // directly to the projection error; no residual-fitting loss.
   const err=(t,w,x,y)=>{const s=t-lo-.5;remap+=.5*w*((x-a.x[k]-a.bx[k]*s)**2/kx+(y-a.y[k]-a.by[k]*s)**2/ky)/n;};
   for(const [q,u,l,r] of overlaps)sample(u,l,r,(t,w)=>err(t,w,h.x[q]+h.bx[q]*(t-u-.5),h.y[q]+h.by[q]*(t-u-.5)));
   sample(0,lo,Math.min(hi,0),(t,w)=>err(t,w,0,0));
   sample(0,Math.max(lo,nx),hi,(t,w)=>err(t,w,0,0));
  }
  for(let i=0;i<nx;i++){
   const q=j*nx+i;
   if(shift>0)sample(i,Math.max(i,nx-shift),i+1,(t,w)=>{outflow+=w*density(q,t-i-.5)/n;});
   if(shift<0)sample(i,i,Math.min(i+1,-shift),(t,w)=>{outflow+=w*density(q,t-i-.5)/n;});
  }
 }
 return {history:a,remap,outflow};
}
export function limitSlope(x,y,bx,by,cap){
  // A linear stress field lies inside the convex circular yield surface if
  // both endpoints do. Limit slopes only, preserving cell mean/wrench/work.
  let theta=1;
  const inside=t=>Math.max(Math.hypot(x-t*bx/2,y-t*by/2),Math.hypot(x+t*bx/2,y+t*by/2))<=cap;
  if(!inside(1)){let lo=0,hi=1;for(let k=0;k<45;k++){const m=(lo+hi)/2;if(inside(m))lo=m;else hi=m;}theta=lo;}
  return theta;
}
export function advanceLinear(p,h,g,v,load,dt,rate){
 const {n,kx,ky}=p,{rows,fwd,lat,axle,angularJ,R}=g;
 const tread=R*dot(axle,mul(angularJ,v)),a=remapLinear(p,h,tread*dt*p.nx/p.length),old=a.history;
 const next={x:Z(n),y:Z(n),bx:Z(n),by:Z(n),z:Z(n)};
 let Q=Z(v.length),F=Z(3),moment=Z(3),plastic=0,temporal=0,limiter=0,work=0,maxCap=0;
 for(let i=0;i<n;i++){
  const r=rows[i],sx=-dot(r.x,v)-rate[0],sy=-dot(r.y,v)-rate[1],cap=p.mu*load*p.p[i]*(p.ratio+(1-p.ratio)*old.z[i]);
  const values=[];
  for(const t of [-G,G]){
   const ox=old.x[i]+t*old.bx[i],oy=old.y[i]+t*old.by[i],tx=ox+dt*kx*sx,ty=oy+dt*ky*sy;
   let x=tx,y=ty;
   if(cap===0){x=0;y=0;}else if(Math.hypot(x,y)>cap){const a=returnMultiplier(tx,ty,kx,ky,cap);x=tx/(1+a*kx);y=ty/(1+a*ky);}
   const px=(tx-x)/(kx*dt),py=(ty-y)/(ky*dt),target=1/(1+(Math.hypot(px,py)/p.v0)**2);
   const z=cap===0?1:(old.z[i]+dt/p.tau*target)/(1+dt/p.tau);
   values.push([x,y,z]);plastic+=.5*dt*(x*px+y*py)/n;
   temporal+=.25*((x-ox)**2/kx+(y-oy)**2/ky)/n;work+=.5*dt*(x*sx+y*sy)/n;
  }
  const [l,u]=values,x=(l[0]+u[0])/2,y=(l[1]+u[1])/2,bx=(u[0]-l[0])/(2*G),by=(u[1]-l[1])/(2*G);
  const theta=limitSlope(x,y,bx,by,cap);
  limiter+=(1-theta*theta)*(bx*bx/kx+by*by/ky)/(24*n);
  next.x[i]=x;next.y[i]=y;next.bx[i]=theta*bx;next.by[i]=theta*by;next.z[i]=(l[2]+u[2])/2;
  maxCap=Math.max(maxCap,Math.hypot(x-theta*bx/2,y-theta*by/2)-cap,Math.hypot(x+theta*bx/2,y+theta*by/2)-cap);
  const f=scale(add(scale(fwd,x),scale(lat,y)),1/n);F=add(F,f);moment=add(moment,cross(r.r,f));Q=add(Q,scale(add(scale(r.x,x),scale(r.y,y)),1/n));
 }
 const energy=linearEnergy(p,next),upwind=a.remap+limiter,balance=energy-linearEnergy(p,h)+plastic+temporal+upwind+a.outflow-work;
 return {history:next,Q,F,moment,energy,plastic,temporal,upwind,remap:a.remap,limiter,outflow:a.outflow,work,balance,tread,maxCap};
}
// Fixed substep count independent of trial velocity, to avoid adding
// discrete iteration-count switches to the nonlinear velocity residual.
// Returned force and wrench are time averages, NOT terminal forces.
export function advanceLinearSubsteps(p,h,g,v,load,dt,rate,advance=advanceLinear){
 const n=p.substeps;if(n===1)return advance(p,h,g,v,load,dt,rate);
 let history=h,Q=Z(v.length),F=Z(3),moment=Z(3),maxCap=0,tread=0;
 const terms={plastic:0,temporal:0,upwind:0,remap:0,limiter:0,outflow:0,work:0};
 if(p.transport==='movingPaths'||p.transport==='paths')Object.assign(terms,{release:0,lateralRemap:0,lateralOutflow:0});
 for(let i=0;i<n;i++){
  const o=advance(p,history,g,v,load,dt/n,rate);history=o.history;tread=o.tread;
  Q=add(Q,scale(o.Q,1/n));F=add(F,scale(o.F,1/n));moment=add(moment,scale(o.moment,1/n));maxCap=Math.max(maxCap,o.maxCap);
  for(const key of Object.keys(terms))terms[key]+=o[key];
 }
 const energy=linearEnergy(p,history),balance=energy-linearEnergy(p,h)+terms.plastic+terms.temporal+(terms.release??0)+terms.upwind+terms.outflow-terms.work;
 return {history,Q,F,moment,energy,...terms,balance,tread,maxCap};
}
