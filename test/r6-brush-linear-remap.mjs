import assert from 'node:assert/strict';
import {brushPatch,freshHistory,historyEnergy,advancePatch} from './research/moving-history-patch.mjs';
import {remapLinear} from './research/brush-linear-remap.mjs';
const geom=p=>({fwd:[0,0,1],lat:[1,0,0],axle:[1,0,0],R:1,angularJ:[[0,0,1],[0,0,0],[0,0,0]],rows:Array.from({length:p.n},()=>({r:[0,0,0],x:[1,0,-1],y:[0,1,0]}))});
let remapCases=0,steps=0,maxRemap=0,maxBalance=0,maxCap=0,maxAffine=0;
for(const nx of [8,16,32])for(const ny of [1,3])for(const shift of [-40,-3.25,-1,-.125,0,.125,1,3.25,40]){
 const p=brushPatch({nx,ny,transport:'linearRemap'}),h=freshHistory(p);
 for(let i=0;i<p.n;i++){h.x[i]=1000*Math.sin(i*.17);h.y[i]=500*Math.cos(i*.2);h.bx[i]=90*Math.cos(i);h.by[i]=-40*Math.sin(i);h.z[i]=.5+.4*Math.sin(i);}
 const a=remapLinear(p,h,shift),err=Math.abs(historyEnergy(p,a.history)-historyEnergy(p,h)+a.remap+a.outflow);
 assert.ok(err<1e-10&&a.remap>=0&&a.outflow>=0&&a.history.z.every(z=>z>=-1e-12&&z<=1+1e-12));maxRemap=Math.max(maxRemap,err);remapCases++;
 // Affine field translation is exact away from fresh-inflow boundary.
 for(let i=0;i<p.n;i++){h.x[i]=100+20*(i%nx+.5);h.bx[i]=20;h.y[i]=-20+5*(i%nx+.5);h.by[i]=5;}
 const b=remapLinear(p,h,shift).history;
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)if(i-shift>=0&&i+1-shift<=nx){const k=j*nx+i,e=Math.max(Math.abs(b.x[k]-(100+20*(i+.5-shift))),Math.abs(b.bx[k]-20),Math.abs(b.y[k]-(-20+5*(i+.5-shift))),Math.abs(b.by[k]-5));assert.ok(e<1e-10);maxAffine=Math.max(maxAffine,e);}
}
for(const substeps of [1,4])for(const nx of [8,16,32])for(const dt of [.000125,.0005,.002])for(const V of [-30,-1,0,1,30]){
 const p=brushPatch({nx,ny:3,transport:'linearRemap',substeps});let h=freshHistory(p);
 for(let i=0;i<100;i++){
  const tread=i%20<15?V:-V,v=[tread+.4*Math.sin(i*.2),.3*Math.cos(i*.1),tread],load=i%25<5?0:3500;
  const o=advancePatch(p,h,geom(p),v,load,dt),err=Math.abs(o.balance);
  assert.ok(Math.abs(o.work+dt*o.Q.reduce((s,q,k)=>s+q*v[k],0))<1e-9&&err<1e-9&&o.maxCap<1e-8&&o.plastic>=-1e-10&&o.upwind>=0&&o.outflow>=0&&o.history.z.every(z=>z>=-1e-12&&z<=1+1e-12));maxBalance=Math.max(maxBalance,err);maxCap=Math.max(maxCap,o.maxCap);h=o.history;steps++;
 }
}
// Independent continuum elastic steady force; finite-step source splitting
// is deliberately exposed, not hidden behind a tuned capacity or stiffness.
for(const nx of [8,16,32])for(const C of [.125,.5,1,2]){
 const V=10,dt=C*.15/(nx*V),s=.001,expected=90000*s/V;
 const data={nx,C,dt,expected};
 for(const [transport,substeps,label] of [['upwind',1,'upwind'],['linearRemap',1,'linearRemap'],['linearRemap',4,'linearSub4']]){
  const p=brushPatch({nx,ny:1,transport,substeps});let h=freshHistory(p),o;
  for(let j=0;j<Math.ceil(15*nx/C);j++){o=advancePatch(p,h,geom(p),[V-s,0,V],1e9,dt);h=o.history;}
  data[label]=o.F[2];data[label+'Error']=Math.abs(o.F[2]/expected-1);
 }
 assert.ok(data.linearSub4Error<data.upwindError*.51);
 console.log(JSON.stringify({case:'elasticMesh',...data}));
}
console.log(JSON.stringify({case:'linearRemap',remapCases,steps,maxRemap,maxBalance,maxCap,maxAffine}));
console.log('PASS remap projection, affine transport and nonlinear energy ledger');
