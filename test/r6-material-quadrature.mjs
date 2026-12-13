// Exhaustively check the ranking against a direct rectangle integral.
// Check a second observable (slip work) even when the moment is accurate.
import assert from 'node:assert/strict';
import {quadrantRule} from './research/material-quadrature.mjs';
import {yawReference} from './research/yaw-reference.mjs';
import {brushPatch,freshHistory,advancePatch} from './research/moving-history-patch.mjs';

function discrepancy(m,a,shift){
  const p=Array.from({length:m},(_,i)=>(a*i+shift)%m);
  if(new Set(p).size<m)return Infinity;
  // Exact integral of (count/m - xy)^2 on rectangles of constant count.
  const edges=[0,...p.map((_,i)=>(i+.5)/m),1];
  let sum=0;
  for(let i=0;i<=m;i++)for(let j=0;j<=m;j++){
    const x=edges[i],u=edges[i+1],y=edges[j],v=edges[j+1];
    const h=p.slice(0,i).filter(k=>k<j).length/m;
    sum+=h*h*(u-x)*(v-y)-h*(u*u-x*x)*(v*v-y*y)/2+(u**3-x**3)*(v**3-y**3)/9;
  }
  return sum;
}
for(const m of [2,3,5,6,8,12,15,24]){
  const {a,shift}=quadrantRule(m);
  const d=discrepancy(m,a,shift);
  assert.ok(Number.isFinite(d));
  for(let b=1;b<m;b++)for(let k=0;k<m;k++)assert.ok(d<=discrepancy(m,b,k)+1e-14);
}
assert.throws(()=>quadrantRule(1));
const opts={transport:'material',pressure:'parabolic',weakening:'none',ratio:1,
  resolution:{layout:'discrepancy',scheme:'tread',load:'continuous',seconds:.000125,angle:.1,travel:.08,alignExits:true}};
assert.throws(()=>brushPatch({...opts,nx:3,ny:5}));
const long=process.argv[2]==='fine';
const n=long?48:12,m=long?512:128;
const ref=yawReference(n,m),space=yawReference(n/2,m),time=yawReference(n,m/2);
console.log(JSON.stringify({ref,space,time}));
for(const other of [space,time]){
  assert.ok(Math.abs(other.impulse-ref.impulse)<.003&&Math.abs(other.plastic-ref.plastic)<.01);
}
assert.ok(Math.abs(ref.balance)<2e-6);
const g={J:[[0],[0],[0]],angularJ:[[0],[0],[1]],R:.3,axle:[0,1,0],
  fwd:[1,0,0],lat:[0,1,0],d0:1,d1:1,N0:30000,N1:30000};
function run(nx,ny,layout,seconds=.000125){
  const p=brushPatch({...opts,nx,ny,resolution:{...opts.resolution,layout,seconds}});
  let h=freshHistory(p);
  const labels=new Set(h.X.map((x,i)=>[x,h.Y[i]].join()));
  assert.equal(labels.size,p.n);
  if(layout==='discrepancy')for(const [i,x] of h.X.entries()){
    assert.ok(labels.has([-x,h.Y[i]].join())&&labels.has([x,-h.Y[i]].join()));
  }
  let plastic=0,impulse=0,force=0,ledger=0,gap=0,cap=0,count=0;
  for(let i=0;i<40;i++){
    const t=advancePatch(p,h,g,[3],30000,.001);
    h=t.history;
    impulse+=.001*t.moment[2];plastic+=t.plastic;
    force=Math.max(force,Math.hypot(...t.F));
    ledger=Math.max(ledger,Math.abs(t.balance),Math.abs(t.work+.003*t.moment[2]));
    gap=Math.max(gap,Math.abs(t.capacityImpulse-33));
    cap=Math.max(cap,t.maxCap);
    count+=t.count;
  }
  const torqueError=Math.abs(impulse/ref.impulse-1),plasticError=Math.abs(plastic/ref.plastic-1);
  console.log(JSON.stringify({nx,ny,layout,seconds,impulse,plastic,torqueError,plasticError,force,ledger,gap,cap,count}));
  assert.ok(force<1e-8&&ledger<1e-9&&cap<1e-8&&gap<1e-9);
  return {torqueError,plasticError};
}
run(16,6,'grid');
const coarse=run(16,6,'discrepancy');
const medium=run(24,8,'discrepancy');
const fine=run(32,12,'discrepancy');
assert.ok(medium.torqueError<.02&&medium.plasticError<.005);
assert.ok(fine.torqueError<.02&&fine.plasticError<coarse.plasticError);
if(long){
  for(const s of [.0005,.00025,.000125,.0000625])run(64,24,'discrepancy',s);
  const high=run(128,48,'discrepancy');
  assert.ok(high.torqueError<.02&&high.plasticError<.005);
}
