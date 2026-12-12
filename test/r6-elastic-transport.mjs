import assert from 'node:assert/strict';
import {CharacteristicElasticBrush,exactElasticMean} from './research/brush-characteristic-elastic.mjs';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
const length=.15,Cx=90000,Cy=75000;
let cases=0,steps=0,maxIdentity=0,maxRemapNegative=0,maxSteady=0,maxForceError=0;
for(const n of [8,16,32,64])for(const dt of [.00025,.001,.002])for(const speed of [-60,-30,-1,0,1,30,60]){
 const c=new CharacteristicElasticBrush({length,cells:n,Cx,Cy}),u=new FastWeakeningBrush({length,cells:n,Cx,Cy,ratio:1,auditEnergy:true});
 const sx=.025,sy=.035;let oldErr=0,newErr=0,oldUpwind=0,newRemap=0,oldTemporal=0;
 const duration=Math.max(.02,Math.min(.5,3*length/(Math.abs(speed)||1)));
 for(let i=0;i<Math.ceil(duration/dt);i++){
  const before=c.energy(),o=c.step(dt,speed-sx,-sy,speed),p=u.step(dt,speed-sx,-sy,speed,1e12),t=(i+1)*dt;
  const exact=exactElasticMean({length,k:c.kx,slip:sx,t,V:speed});
  const ey=exactElasticMean({length,k:c.ky,slip:sy,t,V:speed});
  const den=Math.max(1e-12,Math.hypot(exact,ey));
  oldErr=Math.max(oldErr,Math.hypot(p.fx-exact,p.fy-ey)/den);newErr=Math.max(newErr,Math.hypot(o.fx-exact,o.fy-ey)/den);
  const residual=o.energy-before+o.outflow+o.remap-o.work;
  maxIdentity=Math.max(maxIdentity,Math.abs(residual));maxRemapNegative=Math.max(maxRemapNegative,-o.remap);
  assert.ok(Math.abs(residual)<1e-8&&o.remap>=-1e-9&&o.outflow>=0);
  oldUpwind+=p.energyAudit.upwind;oldTemporal+=p.energyAudit.temporal;newRemap+=o.remap;steps++;
 }
 if(speed!==0){
  const ex=Cx*sx/Math.abs(speed);
  const f=c.x.reduce((s,x)=>s+x,0)/n;
  if(duration>=2*length/Math.abs(speed)){maxSteady=Math.max(maxSteady,Math.abs(f-ex)/ex);// Measure finite-horizon error; this is not an exact steady-state condition.
   assert.ok(Number.isFinite(f));}
 }
 maxForceError=Math.max(maxForceError,newErr);
 console.log(JSON.stringify({case:'elasticTransport',n,dt,speed,oldErr,newErr,oldUpwind,oldTemporal,newRemap}));
 cases++;
}
// Exact steady state after a whole patch flush and analytic legacy bias.
for(const n of [8,16,32,64])for(const speed of [-30,30]){
 const a=new CharacteristicElasticBrush({length,cells:n,Cx,Cy}),b=new FastWeakeningBrush({length,cells:n,Cx,Cy,ratio:1});
 const sx=.03;
 const o=a.step(.02,speed-sx,0,speed),exact=Cx*sx/Math.abs(speed);
 assert.ok(Math.abs(o.fx-exact)<1e-9);
 for(let i=0;i<100;i++)b.step(.001,speed-sx,0,speed,1e12);
 const legacy=b.x.reduce((s,x)=>s+x,0)/n;
 assert.ok(Math.abs(legacy/exact-(n+1)/n)<1e-9);
}
// Independent discrete steady recurrence. In cell units, shift = m+r.
// For 0<C<1 the exact steady bias of this piecewise-constant remap is
// (1-C)/n. This is a documented limitation, not a relaxed physical target.
let steadyCases=0,maxDiscreteSteadyError=0,maxSteadyBias=0;
for(const n of [8,16,32,64])for(const courant of [.125,.5,1,1.5,3.4,16.5]){
 const V=30,h=length/n,dt=courant*h/V,sx=.03,a=new CharacteristicElasticBrush({length,cells:n,Cx,Cy});
 const m=Math.floor(courant),r=courant-m,values=[];
 for(let j=0;j<n;j++){
  const lo=j,hi=j+1,stop=Math.min(hi,courant);
  const source=(stop>lo?(stop*stop-lo*lo)/2:0)+courant*Math.max(0,hi-Math.max(lo,courant));
  const p=j-m,q=p-1;
  const rhs=source+(p>=0&&p<j?(1-r)*values[p]:0)+(q>=0?r*values[q]:0);
  values.push(rhs/(p===j?r:1));
 }
 const expected=values.reduce((s,x)=>s+x,0)/n*a.kx*sx*h/V,exact=Cx*sx/V;
 for(let i=0;i<Math.ceil(20*n/courant);i++)a.step(dt,V-sx,0,V);
 const measured=a.x.reduce((s,x)=>s+x,0)/n,err=Math.abs(measured-expected)/exact,bias=(expected-exact)/exact;
 assert.ok(err<1e-8,JSON.stringify({n,courant,measured,expected,err}));
 if(courant<1)assert.ok(Math.abs(bias-(1-courant)/n)<1e-12);
 if(Number.isInteger(courant))assert.ok(Math.abs(bias)<1e-12);
 maxDiscreteSteadyError=Math.max(maxDiscreteSteadyError,err);maxSteadyBias=Math.max(maxSteadyBias,Math.abs(bias));steadyCases++;
 console.log(JSON.stringify({case:'characteristicSteady',n,courant,bias,err}));
}
// Nonconstant input, reversal, arbitrary old shear, near-zero and multi-patch Courant.
for(const n of [8,16,32])for(const dt of [.00025,.001,.008]){
 const a=new CharacteristicElasticBrush({length,cells:n,Cx,Cy});
 let sum=0;
 for(let k=0;k<200;k++){
  const tread=[-60,0,30,-.1,1][k%5],vx=tread+Math.sin(k*.17),vy=Math.cos(k*.23);
  const old=a.energy(),o=a.step(dt,vx,vy,tread),r=o.energy-old+o.outflow+o.remap-o.work;
  assert.ok(Math.abs(r)<1e-8&&o.remap>=-1e-9&&o.outflow>=0);
  sum+=r;maxIdentity=Math.max(maxIdentity,Math.abs(r));steps++;
 }
 assert.ok(Math.abs(sum)<1e-7);
}
console.log(JSON.stringify({case:'elasticTransportSummary',cases,steps,maxIdentity,maxRemapNegative,maxSteady,maxForceError,steadyCases,maxDiscreteSteadyError,maxSteadyBias}));
console.log('PASS characteristic elastic transport and independent path-work ledger');
