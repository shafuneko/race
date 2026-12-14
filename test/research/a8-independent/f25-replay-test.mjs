import assert from 'node:assert/strict';
import { deserialize,serialize } from 'node:v8';
import { solveWheel } from './solve.mjs';
import { seeds,arc,shape,A } from './path.mjs';
import { advance,Kx,mu } from './material.mjs';

const h=.00003125,dt=.00047,N=2750;
const frames=Array.from({length:9},(_,i)=>({
 t:i*dt,dt,N,load:[[0,N],[.25,N+310],[.75,N-310],[1,N]],
 U:-19+.01*i,k:(i%2?1:-1)*3.5,O:5.3-.11*i,sx:i<4?.097:-.09,sy:.37-.08*i,
}));
const original=solveWheel(frames,16,6,h,.0025,true), seen=[];
const measured=solveWheel(frames,16,6,h,.0025,true,{every:3,checkpoint:q=>seen.push(q.frame)});
const {timing,...rows}=measured;
assert.deepEqual(rows,original);assert.deepEqual(seen,[3,6]);
assert.ok(timing.some(q=>q.splitParents>0)&&timing.some(q=>q.entryCuts>0));
let saved;const failure=new Error('intentional stop at exact birth boundary');
assert.throws(()=>solveWheel(frames,16,6,h,.0025,true,{every:3,checkpoint:q=>{saved=serialize(q);throw failure;}}),e=>e===failure);
const checkpoint=deserialize(saved);
assert.equal(checkpoint.frame,3);
const restored=solveWheel(frames,16,6,h,.0025,true,{resume:checkpoint,every:3});
assert.deepEqual(restored,measured,'checkpoint must not reorder particle sums or lose elastic state');

// A separate exact midpoint-birth integral with a sufficiently large cap.
// There is no yielding in this witness. It isolates influx quadrature from
// the within-ray return map and no F25 force/weight is revised.
const T=.00083,U=-25,N0=1000,slip=.002,beta=-U/(2*A);
const exact=Kx*slip*beta*T**3/6;
const influx=[];
for(const nx of [16,32,64,128]){
 const offsets=new Set();let J=0,flux=0;
 seeds([{U,k:0,dt:T}],nx,6,(_j,t,x,y,w)=>{
  if(x!==A)return;
  offsets.add(t);flux+=w;
  const age=T-t,m=arc(U,0,0,age),C=mu*N0*shape(A+U*age,y);
  assert.ok(C>Kx*slip*age);
  const s={x:0,y:0,E:0,Jx:0,Jy:0,maxExcess:0};
  advance(s,m,slip,0,0,1,0,A+U*age/2,y,0,C);
  assert.equal(s.P,0);assert.equal(s.Jy,0);
  J+=w*s.Jx;
 });
 const n=offsets.size,predicted=Kx*slip*beta*T**3/(24*n*n);
 assert.ok(Math.abs((exact-J)-predicted)<=1e-14);
 assert.ok(Math.abs(flux-beta*T)<2e-15);
 influx.push({nx,birthNodes:n,wholeIncomingJ:J,exact,loss:exact-J,predicted});
}
console.log(JSON.stringify({status:'PASS',
 restart:{frame:checkpoint.frame,bytes:saved.length,frames:restored.rows.length,
  born:restored.stats.born,leaves:restored.stats.updates,splits:restored.capacity.splits,exact:true},
 influx},null,2));
