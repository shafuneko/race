import assert from 'node:assert/strict';
import {hcStep} from './research/normal-impact-hc.mjs';
import {stateKV,scalarClippedKV,scalarStateKV} from './research/normal-contact-state.mjs';
import {FastWeakeningBrush} from './research/brush-weakening-fast.mjs';
import {FastCarcassBrush} from './research/brush-carcass-fast.mjs';
import {dot,transposeMul,solveSPD} from './research/suspension-jacobian.mjs';
import {makeSystem} from './research/frozen-3d-coupling.mjs';
import {affineStorage,coupledAffineStep} from './research/affine-3d-coupling.mjs';
let scalarCases=0,missingRoots=0,maxIdentity=0,maxMomentum=0,fullCases=0,oldFailures=0,maxFullResidual=0,maxFullEnergy=0,maxHCResidual=0,maxHCEnergy=0,hcCases=0;
const k=220000,c=1800,m=45;
for(const dt of [.00025,.0005,.001,.002,.004])for(const u of [.1,1,5]){
 let absent=0;
 for(let j=0;j<1000;j++){
  const df=dt*u*(j+.5)/1000,d0=df-dt*u;
  const old=scalarClippedKV({dt,k,c,m,u,df});
  const missing=!old.openValid&&!old.closedValid;
  assert.equal(missing,df<=old.threshold);if(missing){absent++;missingRoots++;}
  const s=scalarStateKV({dt,k,c,m,df,delta0:0}),v=-u+dt*s.N/m;
  const o=stateKV({dt,k,c,d:s.d,d0,delta0:0});
  const err=Math.abs(s.N-o.N),mom=Math.abs(m*(v+u)-dt*o.N);
  assert.ok(err<1e-8&&mom<1e-10&&o.N>=0);
  const identity=.5*k*o.delta**2+dt*o.damping+o.numerical+o.gapWork+dt*o.N*v;
  maxIdentity=Math.max(maxIdentity,Math.abs(identity));maxMomentum=Math.max(maxMomentum,mom);assert.ok(Math.abs(identity)<1e-9);
  scalarCases++;
 }
 console.log(JSON.stringify({case:'scalarOnset',dt,u,absent,expectedFraction:Math.min(1,dt*c/m)}));
}
// Opening, residual compression, recontact, and exact normal storage identity.
let delta0=.012,d0=.012;
for(let j=0;j<300;j++){
 const dt=.001,d=.012*Math.cos(j*.07)-.004,v=(d0-d)/dt,o=stateKV({dt,k,c,d,d0,delta0});
 const identity=.5*k*(o.delta**2-delta0**2)+dt*o.damping+o.numerical+o.gapWork+dt*o.N*v;
 assert.ok(Math.abs(identity)<1e-9&&o.damping>=0&&o.numerical>=0&&o.gapWork>=-1e-10&&o.delta>=Math.max(0,d)-1e-12);
 if(o.N>0)assert.equal(o.delta,d);else assert.ok(Math.abs(o.delta-delta0/(1+k*dt/c))<1e-12);
 maxIdentity=Math.max(maxIdentity,Math.abs(identity));delta0=o.delta;d0=d;
}
function make(){
 const wheels=[1,-1].flatMap(front=>[1,-1].map(side=>({center:[side*.76,-.24,front*1.25],axis:[0,-1,0],n:[0,1,0],fwd:[0,0,1],R:.3,I:1.2,mass:45,b:new FastCarcassBrush(new FastWeakeningBrush({Cx:90000,Cy:75000,cells:16}))})));
 return makeSystem({mass:1120,inertiaWorld:[[1800,0,0],[0,2100,0],[0,0,500]],wheels,engineAxis:[1,0,0],engineI:.28});
}
// Actual 15-velocity model: one normal constraint, no tangent/spring/actuator
// load. Effective contact mass from the full matrix, not assumed wheel mass.
for(const dt of [.0005,.001,.002])for(const u of [.2,1,4]){
 const sys=make(),a=sys.contacts[0],row=transposeMul(a.full,a.n),meff=1/dot(row,solveSPD(sys.M,row));
 const df=.5*Math.min(dt*u,dt*dt*c*u/meff),d0=df-dt*u,v=Array(15).fill(0);v[6]=u;
 const state={v,depth:[d0,-10,-10,-10],travel:[0,0,0,0]};
 const parameters=Array.from({length:4},()=>({tireK:k,tireC:c,hcAlpha:c/(k*.015),springK:0,springC:0,rest:0,mu:0}));
 const opts={dt,parameters,torque:[0,0,0,0,0],links:[]};
 const exact=scalarClippedKV({dt,k,c,m:meff,u,df});assert.ok(!exact.openValid&&!exact.closedValid);
 assert.throws(()=>coupledAffineStep(sys,state,opts),/affine 15 velocity coupling did not converge/);oldFailures++;
 const s={...state,normalDeflection:[0,0,0,0]},E0=affineStorage(sys,s,parameters);
 const o=coupledAffineStep(sys,s,{...opts,normalLaw:'stateKV'});
 const expected=scalarStateKV({dt,k,c,m:meff,df,delta0:0});
 assert.ok(Math.abs(o.loads[0]-expected.N)<1e-6&&Math.abs(o.depth[0]-expected.d)<1e-10);
 const defect=affineStorage(sys,o,parameters)-E0+o.loss-o.externalWork;
 const kineticNumerical=.5*dot(o.v.map((x,i)=>x-v[i]),sys.M.map(r=>dot(r,o.v.map((x,i)=>x-v[i]))));
 const identity=defect+kineticNumerical+o.tire.reduce((s,q)=>s+q.normalNumerical+q.normalGapWork,0);
 assert.ok(Math.abs(identity)<1e-7&&defect<1e-7);
 maxFullEnergy=Math.max(maxFullEnergy,Math.abs(identity));maxFullResidual=Math.max(maxFullResidual,o.residual);fullCases++;
 const initialHC=affineStorage(sys,state,parameters);
 const hc=coupledAffineStep(sys,state,{...opts,normalLaw:'hc',treadMode:'absolute'});
 const exactHC=hcStep({dt,k,alpha:parameters[0].hcAlpha,m:meff,d0,u0:u});
 assert.ok(Math.abs(hc.loads[0]-exactHC.N)<1e-6&&Math.abs(hc.depth[0]-exactHC.d)<1e-10);
 const dv=hc.v.map((x,i)=>x-v[i]);
 const identityHC=affineStorage(sys,hc,parameters)-initialHC+hc.loss-hc.externalWork+.5*dot(dv,sys.M.map(r=>dot(r,dv)))+hc.tire.reduce((s,q)=>s+q.normalNumerical,0);
 assert.ok(Math.abs(identityHC)<1e-7);
 maxHCResidual=Math.max(maxHCResidual,hc.residual);maxHCEnergy=Math.max(maxHCEnergy,Math.abs(identityHC));hcCases++;
}
assert.throws(()=>stateKV({dt:.001,k:-1,c,d:0,d0:0,delta0:0}),/invalid/);
console.log(JSON.stringify({case:'normalStateOnset',scalarCases,missingRoots,maxIdentity,maxMomentum,fullCases,oldFailures,maxFullResidual,maxFullEnergy,hcCases,maxHCResidual,maxHCEnergy}));
console.log('PASS independent scalar no-root proof and actual affine stateKV counterexamples');
