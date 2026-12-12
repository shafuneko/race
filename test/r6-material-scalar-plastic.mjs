import assert from 'node:assert/strict';
import {MaterialScalarPlasticBrush} from './research/brush-material-scalar-plastic.mjs';
const L=.15,C=90000,K=2*C/L;
const make=D=>new MaterialScalarPlasticBrush({length:L,C,D});
let cases=0,steps=0,maxForceError=0,maxStorageError=0,maxBalance=0,maxSemigroupForce=0,maxSemigroupEnergy=0,maxSegments=0,maxCoverage=0,maxCap=0;
function audit(b,o,old){
 const balance=o.energy-old+o.plastic+o.outflow-o.work;
 assert.ok(Math.abs(balance)<1e-8&&o.plastic>=0&&o.outflow>=0,JSON.stringify({balance,o}));
 maxBalance=Math.max(maxBalance,Math.abs(balance));maxSegments=Math.max(maxSegments,o.segments);
 let end=0;
 for(const a of b.segments){
  const gap=Math.abs(a.lo-end),cap=Math.max(Math.abs(a.f),Math.abs(b.value(a,a.hi)))-b.D;
  assert.ok(gap<1e-12&&a.hi>a.lo&&cap<1e-8);
  maxCoverage=Math.max(maxCoverage,gap);maxCap=Math.max(maxCap,cap);end=a.hi;
 }
 assert.ok(Math.abs(end-L)<1e-12);steps++;
}
// Independent exact continuum mean and second moment from zero initial shear:
// |f(x,t)| = min(K*|s|*min(t,x/|V|),D).
for(const dt of [.00025,.001,.004])for(const V of [-60,-5,0,5,60])for(const s of [-.4,.025,.4])for(const D of [0,500,3500]){
 const b=make(D),g=K*Math.abs(s),T=Math.ceil(.04/dt);
 for(let j=0;j<T;j++){
  const old=b.energy(),o=b.step(dt,s,V),t=(j+1)*dt,plateau=Math.min(g*t,D);
  let f=plateau,E=plateau*plateau/(2*K);
  if(V!==0){
   const a=g/Math.abs(V),x=Math.min(L,plateau/a);
   f=(.5*a*x*x+plateau*(L-x))/L;
   E=(a*a*x**3/3+plateau*plateau*(L-x))/(2*K*L);
  }
  f*=Math.sign(s);
  const df=Math.abs(o.force-f),de=Math.abs(o.energy-E);
  assert.ok(df<1e-7&&de<1e-8,JSON.stringify({dt,V,s,D,t,df,de}));
  maxForceError=Math.max(maxForceError,df);maxStorageError=Math.max(maxStorageError,de);audit(b,o,old);
 }
 cases++;
}
// Arbitrary reversal, unloading through zero stress, sticking and renewed yield.
// Split identical constant inputs into thirds: path work and plastic loss
// must be additive (not just equal endpoint stress).
for(const dt of [.00025,.001,.004])for(const D of [500,3500]){
 const a=make(D),b=make(D);
 for(let j=0;j<200;j++){
  const V=[-60,0,30,-.1,1][j%5],s=.5*Math.sin(j*.37);
  let old=a.energy();const p=a.step(dt,s,V);audit(a,p,old);
  let W=0,P=0,O=0;
  for(let i=0;i<3;i++){old=b.energy();const q=b.step(dt/3,s,V);audit(b,q,old);W+=q.work;P+=q.plastic;O+=q.outflow;}
  const df=Math.abs(p.force-b.mean()),de=Math.max(Math.abs(p.energy-b.energy()),Math.abs(W-p.work),Math.abs(P-p.plastic),Math.abs(O-p.outflow));
  assert.ok(df<1e-7&&de<1e-8,JSON.stringify({dt,D,j,df,de}));
  maxSemigroupForce=Math.max(maxSemigroupForce,df);maxSemigroupEnergy=Math.max(maxSemigroupEnergy,de);
 }
 cases++;
}
// Independently derived local reversal: stationary tread, first positive
// yield, then unloading and opposite yield. Work during elastic unloading
// is negative before reaching zero; plastic dissipation never negative.
{
 const b=make(500),s=.4,ty=500/(K*s),dt=3*ty;
 let o=b.step(dt,s,0);
 assert.ok(Math.abs(o.force-500)<1e-9&&Math.abs(o.plastic-500*s*2*ty)<1e-10);
 o=b.step(dt,-s,0);
 assert.ok(Math.abs(o.force+500)<1e-9&&Math.abs(o.plastic-500*s*ty)<1e-10);
}
assert.equal(cases,141);
console.log(JSON.stringify({case:'materialScalarPlastic',cases,steps,maxForceError,maxStorageError,maxBalance,maxSemigroupForce,maxSemigroupEnergy,maxSegments,maxCoverage,maxCap}));
console.log('PASS scalar material transport with exact yield timing and plastic work');
