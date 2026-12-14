// Compare the independent continuous oracle with the unmodified discrete model.
import assert from 'node:assert/strict';
import { continuousPath, defaultMaterial, geometry, physicalCapacity } from './f25-material-ode.mjs';
import { advance, energy, Kx, Ky, mu } from './material.mjs';
import { createCertificate, subdivideCapacity, capacityGeometry } from './capacity.mjs';
import { arc, shape, exitAt, nodes, A, B, area } from './path.mjs';
import { decode } from './history.mjs';
import { readPijHistory } from './pij-input.mjs';

assert.deepEqual({Kx,Ky,mu},defaultMaterial);
const val=(a,b,e)=>assert.ok(Math.abs(a-b)<=e,a+' vs '+b+' at '+e);
const vec=(a,b,e)=>a.forEach((x,i)=>val(x,b[i],e));
function finite(d,step){
 const n=Math.ceil(d.T/step), s={x:d.initial[0],y:d.initial[1],E:energy(...d.initial),maxExcess:0,Jx:0,Jy:0};
 const sum={I:0,J:[0,0],P:0,W:0}, E0=s.E,cert=createCertificate(.01);
 const geom=d.capacity?null:capacityGeometry(d.U,d.k,d.O);
 let localResidual=0;
 for(let j=0;j<n;j++){
  const t=d.T*j/n,end=d.T*(j+1)/n,m=arc(d.U,d.k,d.O,end-t);
  const a=geometry(d,t),b=geometry(d,end),q=geometry(d,(t+end)/2);
  let r=s;
  if(d.capacity)advance(s,m,d.sx,d.sy,d.O,Math.cos(q.phi),Math.sin(q.phi),q.x,q.y,d.capacity(t,a).C,d.capacity(end,b).C);
  else{
   const N=t=>d.N0+d.Nrate*t;
   r={};
   subdivideCapacity(geom,cert,r,s,m,d.sx,d.sy,a.x,a.y,Math.cos(a.phi),Math.sin(a.phi),q.x,q.y,
    shape(a.x,a.y),shape(q.x,q.y),shape(b.x,b.y),N(t),N(end));
  }
  sum.J[0]+=r.Jx;sum.J[1]+=r.Jy;sum.P+=r.P;sum.W+=r.W;sum.I+=r.I;localResidual+=r.absResidual;
 }
 return {...sum,f:[s.x,s.y],E:s.E,E0,residual:sum.W-sum.P-(s.E-E0),endpointExcess:s.maxExcess,
  n,splits:cert.splits,absoluteLocalResidual:localResidual};
}
function error(a,b){
 const norm=(v,w)=>Math.hypot(...v.map((x,i)=>x-w[i]));
 return {stress_N:norm(a.f,b.f),supportJ_Ns:norm(a.J,b.J),signedI_Nms:a.I-b.I,
  P_J:a.P-b.P,W_J:a.W-b.W,E_J:a.E-b.E,ledger_J:a.residual};
}
function exactConstantCap(C,a,d){
 const s=d.sy,T=d.T,V=Kx-Ky,H=C/(Kx*Ky*s);
 const F=x=>V*Math.sin(x)+Ky*Math.log(1/Math.cos(x)+Math.tan(x));
 const target=F(a)+T/H;
 let lo=a,hi=Math.PI/2;
 for(let i=0;i<52;i++){const x=(lo+hi)/2;if(F(x)<target)lo=x;else hi=x;}
 const b=(lo+hi)/2, U=C*H;
 const J=[U*((Kx+Ky)*(b-a)/2+V*(Math.sin(2*b)-Math.sin(2*a))/4),
  U*(V*(Math.sin(b)**2-Math.sin(a)**2)/2-Ky*Math.log(Math.cos(b)/Math.cos(a)))];
 const lever=t=>-V*Math.cos(t)**3/3-Ky*Math.cos(t);
 const tip=(1/Kx-1/Ky)*C*C*H*(lever(b)-lever(a));
 const f=[C*Math.cos(b),C*Math.sin(b)],Eof=([x,y])=>.5*(x*x/Kx+y*y/Ky);
 const E=Eof(f),E0=Eof(d.initial),W=s*J[1],P=W-(E-E0);
 return {f,J,I:d.x*J[1]-d.y*J[0]+tip,P,W,E,E0,residual:0};
}
const C=1000,theta=Math.PI/9;
const d={T:.001,x:.034,y:.026,phi:0,U:0,k:0,O:0,sx:0,sy:1,
 initial:[C*Math.cos(theta),C*Math.sin(theta)],capacity:()=>({C,Cdot:0})};
const exact=exactConstantCap(C,theta,d),ref=continuousPath(d,d.T/512);
vec(ref.f,exact.f,3e-9);vec(ref.J,exact.J,2e-11);
for(const k of ['I','P','W','E'])val(ref[k],exact[k],2e-10);
assert.equal(ref.events.length,0);assert.ok(ref.seconds.active>=d.T-1e-14);
const opposite=continuousPath({...d,y:-d.y,sy:-d.sy,initial:[d.initial[0],-d.initial[1]]},d.T/512);
vec(opposite.J,[ref.J[0],-ref.J[1]],2e-11);val(opposite.I,-ref.I,2e-11);
for(const k of ['P','W','E'])val(opposite[k],ref[k],2e-11);
const us=[31.25,15.625,7.8125,3.90625,1.953125];
const compare=(d,h)=>us.map(u=>{const a=finite(d,u/1e6);return {us:u,splits:a.splits,...error(a,h)};});
const fixed=compare(d,exact);
for(let i=1;i<fixed.length;i++){
 const order=Math.log2(fixed[i-1].stress_N/fixed[i].stress_N);
 assert.ok(order>.9&&order<1.1);
}
const eventful={T:.003,x:.015,y:.019,phi:.19,U:-8,k:4,O:18,sx:.82,sy:-.29,initial:[0,0],
 capacity:t=>({C:200+330*(1000*t-.75)**2,Cdot:660000*(1000*t-.75)})};
const ea=continuousPath(eventful,eventful.T/1024),eb=continuousPath(eventful,eventful.T/2048);
assert.deepEqual(eb.events.map(x=>x.to),['active','elastic']);
assert.equal(eb.events.length,ea.events.length);
for(const [i,e] of eb.events.entries())val(e.t,ea.events[i].t,2e-12);
vec(eb.f,ea.f,2e-7);vec(eb.J,ea.J,2e-9);
for(const k of ['I','P','W','E'])val(eb[k],ea[k],5e-9);
assert.ok(eb.P>0&&Math.abs(eb.residual)<2e-9);
const e={x:-.0745,y:.03,phi:0,U:-10,k:0,O:0,sx:0,sy:0,N0:1000,Nrate:0};
e.T=exitAt(e.x,e.y,e.x+e.U*.000125,e.y,e.U,0,.000125);
e.initial=[physicalCapacity(e,0).C,0];
const exiting=finite(e,.000125),Jexit=e.T*(e.initial[0]+4*physicalCapacity(e,e.T/2).C)/6,Iexit=-e.y*Jexit;
val(exiting.J[0],Jexit,2e-7);val(exiting.J[1],0,1e-15);val(exiting.I,Iexit,5e-9);
val(exiting.W,0,1e-15);val(exiting.E,0,1e-15);val(exiting.P,energy(...e.initial),1e-12);
assert.ok(exiting.splits>0&&Math.abs(exiting.residual)<1e-12);

function segments(frame,carry,offset){
 const z=[],f=frame.load;let a=carry;
 for(let i=1;i<f.length;i++){
  const [lo,L]=f[i-1],[hi,R]=f[i],t0=lo*frame.dt,end=hi*frame.dt,start=Math.max(t0,offset);
  if(end<=start)continue;
  const Nrate=(R-L)/(end-t0),N0=L+Nrate*(start-t0);
  const q={...a,...frame,N0,Nrate,start,end,T:end-start};
  a={...a,...geometry(q,q.T)};z.push(q);
 }
 return z;
}
function actualRays(input){
 if(!input)return [];
 const {rec}=readPijHistory(input,'F25'),f=rec.map(q=>decode(q,2));
 return [[.636,25,2],[.710,48,2],[.789,70,2],[.710,16,2],[.710,80,2],[.710,48,4],[.710,80,4]].map(([time,iy,age])=>{
  const j=f.findIndex(q=>q.t>=time-1e-12),born=j-age, b=f[born], y=B*(2*nodes(96)[iy]-1);
  assert.ok(Math.abs(f[j].t-time)<1e-11&&born>0);
  const n=Math.ceil((-b.U+Math.abs(b.k)*B)*b.dt*256/(2*A)),offset=(Math.floor(n/2)+.5)*b.dt/n;
  const weight=(b.k*y-b.U)*b.dt*(2*B)/(n*96*area);
  let carry={x:A,y,phi:0,initial:[0,0]};
  for(let i=born;i<j;i++)for(const d of segments(f[i],carry,i===born?offset:0)){
   const s=finite({...d,initial:carry.initial},1.953125e-6);
   carry={...geometry(d,d.T),initial:s.f};
  }
  const d=segments(f[j],carry,0)[0];
  assert.ok(d.T>=1e-4&&Math.min(...[0,.25,.5,.75,1].map(q=>physicalCapacity(d,d.T*q).C))>20);
  const C=physicalCapacity(d,0).C,n0=Math.hypot(...d.initial);
  assert.ok(n0<=C+1e-8);
  const a=continuousPath(d,d.T/1024),b2=continuousPath(d,d.T/2048);
  vec(a.f,b2.f,5e-7);vec(a.J,b2.J,1e-8);val(a.I,b2.I,1e-9);val(a.P,b2.P,1e-8);
  assert.ok(Math.abs(b2.residual)<1e-8);
  const held={...d,capacity:()=>({C,Cdot:0})},heldRef=continuousPath(held,d.T/1024);
  const {fwd,lat}=rec[j].wheels[2].g, oracleWorldJ=fwd.map((v,i)=>v*b2.J[0]+lat[i]*b2.J[1]);
  return {scope:'local nominal material trajectory, calibrated neither to wheel nor candidate',
   time:f[j].t,seed:{frame:born,indexY:iy,offset,weight},condition:d,capacityStart:C,forceNormStart:n0,
   capacityEnd:physicalCapacity(d,d.T).C,oracleWorldJ,oracle:b2,independentStepDelta:error(a,b2),
   compare:compare(d,b2),startFrozenCapIsolation:compare(held,heldRef)};
 });
}
const [input,...other]=process.argv.slice(2);assert.ok(!other.length);
console.log(JSON.stringify({status:'PASS',closedAnisotropicCap:{exact,oracle:ref,opposite,finiteStepDiff:fixed},
 elasticYieldUnload:{oracle:eb,independentStepDelta:error(ea,eb),finiteStepDiff:compare(eventful,eb)},
 analyticContactExit:{result:exiting,exact:{J:[Jexit,0],I:Iexit,P:energy(...e.initial),W:0,E:0}},
 actualRays:actualRays(input)},null,2));
