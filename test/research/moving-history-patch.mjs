// Research: rectangular patch brush with elastic/plastic/weakening history.
// Default first-order upwind. Optional linear remap and path integration.
// Co-rotating local tangent history and fixed patch dimensions are assumptions.
// Carcass translation is supplied separately by the interface solver.
import {dot,cross,mul,transposeMul} from './suspension-jacobian.mjs';
import {add,scale} from './suspension-dynamics-3d.mjs';
import {advanceLinearSubsteps,linearEnergy} from './brush-linear-remap.mjs';
import {facePressure} from './brush-faces.mjs';
import {materialPositions,materialTrial,validateResolution} from './brush-material.mjs';
import {advancePaths} from './brush-paths.mjs';
import {returnMultiplier} from './brush-return-fast.mjs';
const Z=n=>Array(n).fill(0);
export function brushPatch({length=.15,width=.19,nx=16,ny=3,Cx=90000,Cy=75000,ratio=.75,v0=.25,tau=.005,mu=1.1,transport='upwind',substeps=1,weakening='lagged',pressure='cell',resolution}={}){
 if(![length,width,Cx,Cy,v0,tau].every(x=>Number.isFinite(x)&&x>0)||![nx,ny].every(x=>Number.isInteger(x)&&x>0)||!Number.isFinite(mu)||mu<0||!Number.isFinite(ratio)||ratio<=0||ratio>1)throw Error('invalid history patch');
 if(!['upwind','linearRemap','paths','movingPaths','material'].includes(transport)||!Number.isInteger(substeps)||substeps<1||(transport==='upwind'&&substeps!==1))throw Error('invalid transport');
 if(resolution!==undefined)validateResolution({transport,weakening,resolution,n:nx*ny});
 if(transport==='material'){
  if(pressure!=='parabolic'||nx<2||ny<2||!(weakening==='cascade'||weakening==='none'&&ratio===1))
   throw Error('invalid persistent material model');
 }else if(!['lagged','cascade'].includes(weakening)||(weakening==='cascade'&&!['paths','movingPaths'].includes(transport)))throw Error('invalid weakening');
 if(transport!=='material'&&!['cell','faces'].includes(pressure)||(pressure==='faces'&&weakening!=='cascade'))throw Error('invalid pressure law');
 const n=nx*ny,p=[],kx=2*Cx/length,ky=2*Cy/length;
 if(pressure==='faces'){
  const {left,right,mean}=facePressure(nx,ny);
  return {length,width,nx,ny,n,kx,ky,ratio,v0,tau,mu,transport,substeps,weakening,pressure,left,right,p:mean};
 }
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const t=(i+.5)/nx,u=(j+.5)/ny;p.push(36*t*(1-t)*u*(1-u));}
 const sum=p.reduce((s,x)=>s+x,0);return {length,width,nx,ny,n,kx,ky,ratio,v0,tau,mu,transport,substeps,weakening,pressure,...(resolution?{resolution:{...resolution}}:{}),p:p.map(x=>n*x/sum)};
}
const hasSlopes=p=>['linearRemap','paths','movingPaths'].includes(p.transport);
export function freshHistory(p){return {...(p.transport==='material'?materialPositions(p):{}),x:Z(p.n),y:Z(p.n),z:Array(p.n).fill(1),...(p.weakening==='cascade'||p.transport==='material'?{w:Array(p.n).fill(1)}:{}),...(hasSlopes(p)?{bx:Z(p.n),by:Z(p.n)}:{})};}
export function historyEnergy(p,h){if(hasSlopes(p))return linearEnergy(p,h);return h.x.reduce((s,x,i)=>s+.5*(x*x/p.kx+h.y[i]**2/p.ky)/p.n,0);}
export function patchRows(p,wheel,normal){
 const {contact,axle,rotor}=wheel,t=cross(axle,normal),fwd=scale(t,1/Math.hypot(...t)),lat=cross(normal,fwd),rows=[];
 if(p.transport==='material')return {J:contact.J,fwd,lat,axle,angularJ:rotor.J,R:wheel.radius,d0:contact.d0,d1:contact.d1};
 for(let j=0;j<p.ny;j++)for(let i=0;i<p.nx;i++){
  const r=add(scale(fwd,p.length*(.5-(i+.5)/p.nx)),scale(lat,p.width*((j+.5)/p.ny-.5)));
  const J=contact.J.map(a=>a.slice());
  for(let k=0;k<J[0].length;k++){const d=cross(rotor.J.map(a=>a[k]),r);for(let l=0;l<3;l++)J[l][k]+=d[l];}
  rows.push({r,J,x:transposeMul(J,fwd),y:transposeMul(J,lat)});
 }
 return {rows,fwd,lat,axle,angularJ:rotor.J,R:wheel.radius};
}
export function advancePatch(p,h,geometry,v,load,dt,carcassRate=[0,0]){
 if(!Number.isFinite(load)||load<0||!Number.isFinite(dt)||dt<=0)throw Error('invalid patch step');
 if(p.transport==='material')return materialTrial(p,h,geometry,v,load,dt)(carcassRate);
 if(p.transport==='paths'||p.transport==='movingPaths')return advanceLinearSubsteps(p,h,geometry,v,load,dt,carcassRate,advancePaths);
 if(p.transport==='linearRemap')return advanceLinearSubsteps(p,h,geometry,v,load,dt,carcassRate);
 const {nx,ny,n,kx,ky}=p,{rows,fwd,lat,axle,angularJ,R}=geometry;
 const tread=R*dot(axle,mul(angularJ,v)),c=dt*Math.abs(tread)*nx/p.length,he=dt/(1+c);
 const next=freshHistory(p);let Q=Z(v.length),F=Z(3),moment=Z(3),plastic=0,temporal=0,upwind=0,outflow=0,work=0,maxCap=0;
 for(let j=0;j<ny;j++){
  let ux=0,uy=0,uz=1;
  for(let l=0;l<nx;l++){
   const i=j*nx+(tread<0?nx-1-l:l),r=rows[i],sx=-dot(r.x,v)-carcassRate[0],sy=-dot(r.y,v)-carcassRate[1];
   const tx=(h.x[i]+dt*kx*sx+c*ux)/(1+c),ty=(h.y[i]+dt*ky*sy+c*uy)/(1+c),az=(h.z[i]+c*uz)/(1+c);
   const cap=p.mu*load*p.p[i]*(p.ratio+(1-p.ratio)*az);
   let x=tx,y=ty;
   if(cap===0){x=0;y=0;}else if(Math.hypot(x,y)>cap){const a=returnMultiplier(tx,ty,kx,ky,cap);x=tx/(1+a*kx);y=ty/(1+a*ky);}
   const px=(tx-x)/(kx*he),py=(ty-y)/(ky*he),target=1/(1+(Math.hypot(px,py)/p.v0)**2);
   const z=cap===0?1:(az+he/p.tau*target)/(1+he/p.tau);
   plastic+=dt*(x*px+y*py)/n;
   temporal+=.5*((x-h.x[i])**2/kx+(y-h.y[i])**2/ky)/n;
   upwind+=.5*c*((x-ux)**2/kx+(y-uy)**2/ky)/n;
   if(l===nx-1)outflow+=.5*c*(x*x/kx+y*y/ky)/n;
   work+=dt*(x*sx+y*sy)/n;
   maxCap=Math.max(maxCap,Math.hypot(x,y)-cap);
   next.x[i]=ux=x;next.y[i]=uy=y;next.z[i]=uz=z;
   const f=scale(add(scale(fwd,x),scale(lat,y)),1/n);
   F=add(F,f);moment=add(moment,cross(r.r,f));Q=add(Q,scale(add(scale(r.x,x),scale(r.y,y)),1/n));
  }
 }
 const energy=historyEnergy(p,next),balance=energy-historyEnergy(p,h)+plastic+temporal+upwind+outflow-work;
 return {history:next,Q,F,moment,energy,plastic,temporal,upwind,outflow,work,balance,tread,maxCap};
}
