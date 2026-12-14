import assert from 'node:assert/strict';
// Continuous material-point oracle. No return-map, model or pressure-certificate imports.
export const defaultMaterial=Object.freeze({Kx:1.2e6,Ky:1e6,mu:1.1});
const add=(z,v,d)=>z.map((x,i)=>x+d*v[i]), dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
export function geometry({x,y,phi=0,U,k},t){
 const g=k*t,c=Math.cos(g),s=Math.sin(g),v=Math.sin(g/2);
 const X=c*x-s*y+(k?U*s/k:U*t),Y=s*x+c*y+(k?U*2*v*v/k:0);
 return {x:X,y:Y,phi:phi+g,dx:U-k*Y,dy:k*X};
}
export function physicalCapacity(d,t,r=geometry(d,t)){
 const m=d.material??defaultMaterial,A=.075,B=.095;
 const x=r.x/A,y=r.y/B,dx=r.dx/A,dy=r.dy/B;
 assert.ok(Math.abs(x)<=1+1e-11&&Math.abs(y)<=1+1e-11,'Path left the rectangle');
 const a=1-x*x,b=1-y*y,N=d.N0+(d.Nrate??0)*t,S=2.25*a*b,dS=-4.5*(x*dx*b+y*dy*a);
 return {C:m.mu*N*S,Cdot:m.mu*((d.Nrate??0)*S+N*dS)};
}
function point(d,t,[fx,fy]){
 const {Kx,Ky}=d.material??defaultMaterial, ex=fx/Kx,ey=fy/Ky,O=d.O;
 const r=geometry(d,t),c=Math.cos(r.phi),s=Math.sin(r.phi),u=d.sx+O*r.y,v=d.sy-O*r.x;
 const drive=[c*u+s*v+O*ey,-s*u+c*v-O*ex],C=d.capacity?d.capacity(t,r):physicalCapacity(d,t,r);
 assert.ok(C.C>0&&Number.isFinite(C.Cdot),'Positive smooth capacity is required');
 const F=[c*fx-s*fy,s*fx+c*fy], I=r.x*F[1]-r.y*F[0]+ex*fy-ey*fx;
 return {...C,F,I,W:d.sx*F[0]+d.sy*F[1]-O*I,drive,E:.5*(fx*ex+fy*ey)};
}
export function continuousPath(d,h){
 const {Kx,Ky}=d.material??defaultMaterial,T=d.T;
 assert.ok(T>0&&h>0&&h<=T);
 const first=point(d,0,d.initial),n0=Math.hypot(...d.initial);
 assert.ok(n0<=first.C+1e-8);
 let evals=0;
 const projected=(t,z)=>{
  const C=(d.capacity??((t,r)=>physicalCapacity(d,t,r)))(t,geometry(d,t)).C;
  return [C*Math.cos(z[0]),C*Math.sin(z[0])];
 };
 function active(t,z){
  const n=[Math.cos(z[0]),Math.sin(z[0])],q=point(d,t,projected(t,z)),b=[Kx*q.drive[0],Ky*q.drive[1]];
  evals++;
  const lambda=(dot(n,b)-q.Cdot)/(Kx*n[0]**2+Ky*n[1]**2);
  const v=[b[0]-Kx*lambda*n[0],b[1]-Ky*lambda*n[1]];
  return {lambda,rhs:[(-n[1]*v[0]+n[0]*v[1])/q.C,0,...q.F,q.I,lambda*q.C,q.W]};
 }
 function elastic(t,z){
  const q=point(d,t,z);evals++;
  return [Kx*q.drive[0],Ky*q.drive[1],...q.F,q.I,0,q.W];
 }
 const rk=(mode,t,z,dt)=>{
  if(dt===0)return z;
  const f=mode==='active'?(t,q)=>active(t,q).rhs:elastic;
  const a=f(t,z),b=f(t+dt/2,add(z,a,dt/2)),c=f(t+dt/2,add(z,b,dt/2)),e=f(t+dt,add(z,c,dt));
  return z.map((v,j)=>v+dt*(a[j]+2*b[j]+2*c[j]+e[j])/6);
 };
 const indicator=(mode,t,z)=>mode==='active'?active(t,z).lambda:point(d,t,z).C-Math.hypot(z[0],z[1]);
 const toActive=z=>[Math.atan2(z[1],z[0]),0,...z.slice(2)];
 const events=[],seconds={elastic:0,active:0};
 let z=[...d.initial,0,0,0,0,0],mode='elastic',t=0,worstUnconstrainedCap=0,maxActiveIdentity=0;
 if(Math.abs(n0-first.C)<=first.C*1e-13&&active(0,toActive(z)).lambda>0){z=toActive(z);mode='active';}
 const panels=Math.ceil(T/h);
 for(let i=0;i<panels;i++){
  const end=(i+1)*T/panels;
  let flips=0;
  while(end-t>1e-16){
   assert.ok(flips++<12,'Unresolved elastic/yield event chatter');
   const dt=end-t,tol=mode==='elastic'?2e-11:3e-11;
   let lo=0,hi=null,trial;
   // A finite four-sample scan is not proof against every hidden transition.
   for(const f of [.25,.5,.75,1]){
    trial=rk(mode,t,z,dt*f);
    if(indicator(mode,t+dt*f,trial)<-tol){hi=dt*f;break;}
    lo=dt*f;
   }
   if(hi===null){
    z=trial;seconds[mode]+=dt;t=end;
    if(mode==='elastic')worstUnconstrainedCap=Math.max(worstUnconstrainedCap,-indicator(mode,t,z));
    else {const f=projected(t,z);maxActiveIdentity=Math.max(maxActiveIdentity,Math.abs(Math.hypot(...f)-point(d,t,f).C));}
    continue;
   }
   for(let n=0;n<45;n++){
    const mid=(lo+hi)/2, q=rk(mode,t,z,mid);
    if(indicator(mode,t+mid,q)<0)hi=mid;
    else lo=mid;
   }
   const hit=(lo+hi)/2;
   z=rk(mode,t,z,hit);seconds[mode]+=hit;t+=hit;
   if(mode==='active'){z=[...projected(t,z),...z.slice(2)];mode='elastic';}
   else{z=toActive(z);mode='active';}
   events.push({t,to:mode});
  }
  t=end;
 }
 const f=mode==='active'?projected(T,z):z.slice(0,2),E=point(d,T,f).E;
 const [Jx,Jy,I,P,W]=z.slice(2);
 assert.ok(P>=-1e-9&&[...f,Jx,Jy,I,P,W,E].every(Number.isFinite));
 return {f,J:[Jx,Jy],I,P,W,E,E0:first.E,residual:W-P-(E-first.E),mode,events,seconds,
  evals,panels,worstUnconstrainedCap,maxActiveIdentity};
}
