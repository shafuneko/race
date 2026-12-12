import assert from 'node:assert/strict';
import {huntCrossley,hcStep,hcRestitution} from './research/normal-impact-hc.mjs';
import {stateKV,scalarStateKV} from './research/normal-contact-state.mjs';
const k=220000,c=1800,alpha=c/(k*.015);
let cases=0,steps=0,maxBalance=0,maxResidual=0,maxOnsetRatio=0,maxFineError=0;
for(const m of [45,300])for(const u0 of [.5,1,3])for(const a of [0,alpha]){
 const exact=hcRestitution(a,u0),errors=[];
 for(const dt of [.002,.001,.0005,.00025]){
  let d=-.000317,u=u0,E0=.5*m*u*u,loss=0,numerical=0,hit=false,first=0,peak=0;
  for(let j=0;j<Math.ceil(.6/dt);j++){
   const o=hcStep({dt,k,alpha:a,m,d0:d,u0:u});
   const old=.5*m*u*u+.5*k*Math.max(0,d)**2,ne=.5*m*o.u**2+.5*k*Math.max(0,o.d)**2;
   const dd=o.d-d,du=o.u-u,elastic=k*Math.max(0,o.d);
   const num=.5*m*du*du+elastic*dd-.5*k*(Math.max(0,o.d)**2-Math.max(0,d)**2);
   const balance=ne-old+dt*o.loss+num;
   assert.ok(o.N>=0&&o.loss>=-1e-10&&num>=-1e-9&&Math.abs(balance)<1e-8);
   maxBalance=Math.max(maxBalance,Math.abs(balance));maxResidual=Math.max(maxResidual,Math.abs(o.residual??0));steps++;
   loss+=dt*o.loss;numerical+=num;peak=Math.max(peak,o.N);
   if(o.N>0&&!hit){first=o.N;hit=true;}
   d=o.d;u=o.u;
   if(hit&&d<=0&&u<0)break;
  }
  assert.ok(hit&&d<=0&&u<0&&Math.abs(.5*m*u*u-E0+loss+numerical)<1e-7);
  const e=-u/u0,err=Math.abs(e-exact);errors.push(err);
  console.log(JSON.stringify({case:'hcImpact',m,u0,alpha:a,dt,first,peak,e,exact,err,loss,numerical}));
  cases++;
 }
 assert.ok(errors[3]<errors[0]*.25,JSON.stringify({m,u0,a,errors}));
 maxFineError=Math.max(maxFineError,errors[3]);
}
// Continuous-force limit: at fixed closing speed HC tends to zero with d;
// the classical KV contact-side limit is c*u, not zero.
for(const u of [.5,1,3]){
 const N1=huntCrossley({k,alpha,d:1e-5,u}).N,N2=huntCrossley({k,alpha,d:1e-8,u}).N;
 assert.ok(Math.abs(N2/N1-.001)<1e-12);
 maxOnsetRatio=Math.max(maxOnsetRatio,N2/(c*u));
 // Finite-step stateKV at fixed contact phase d_f=.5*dt*u.
 // With delta0=0 its force remains nonzero as dt->0.
 const dt=1e-8,df=.5*dt*u,s=scalarStateKV({dt,k,c,m:45,df,delta0:0});
 const o=stateKV({dt,k,c,d:s.d,d0:-df,delta0:0});
 assert.ok(Math.abs(o.N/(c*u)-.5)<1e-4);
}
console.log(JSON.stringify({case:'normalImpactHC',cases,steps,maxBalance,maxResidual,maxOnsetRatio,maxFineError}));
console.log('PASS scalar HC onset continuity, energy and restitution convergence');
